import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";

export const MEISTER = ["api", "claude-code", "attrappe"];
const ERSTER_PORT = 3001;

/** Was ein Spiel (eine Gruppe in einem Abenteuer) festlegt; liegt als `spiele/<name>.json` neben dem Spielstand. */
export interface Spieleintrag {
  /** Pfade gelten ab dem Projektordner. */
  abenteuer: string;
  spielstand: string;
  bilder?: string;
  port: number;
  meister: string;
  /** Öffentliche Adresse, wenn dieses Spiel immer über einen Tunnel läuft (siehe docs/online.md); sonst je Start mit --online. */
  basisUrl?: string;
  /** Dieses Spiel läuft immer über den eigenen Vermittler (Adresse und Token in der .env); sonst je Start mit --vermittler. */
  vermittler?: boolean;
}

export interface Wunsch {
  abenteuer?: string;
  spielstand?: string;
  bilder?: string;
  port?: string;
  meister?: string;
  /** Gilt nur für diesen Start und wird nicht gemerkt. */
  online?: string;
  /** Gilt nur für diesen Start: über den eigenen Vermittler. */
  vermittler?: boolean;
}

export class Spiele {
  readonly ordner: string;
  constructor(private wurzel: string) {
    this.ordner = join(wurzel, "spiele");
  }

  /** Dateien mit weiterem Punkt im Namen (`<name>.erinnerungen.json`) sind keine Spiele. */
  namen(): string[] {
    if (!existsSync(this.ordner)) return [];
    return readdirSync(this.ordner).filter((d) => /^[^.]+\.json$/.test(d)).map((d) => d.slice(0, -5)).sort();
  }

  lies(name: string): Spieleintrag | undefined {
    pruefeName(name);
    const datei = join(this.ordner, `${name}.json`);
    return existsSync(datei) ? (JSON.parse(readFileSync(datei, "utf8")) as Spieleintrag) : undefined;
  }

  /** Stellt sicher, dass ein bestehendes Spiel nicht mit abweichenden Angaben gestartet wird. */
  pruefeWunsch(name: string, e: Spieleintrag, w: Wunsch): void {
    const falsch = (was: string, ist: string) => {
      throw new Error(`Das Spiel "${name}" gibt es schon, mit ${was} ${ist}. Zum Weiterspielen genügt: pnpm spiel ${name}\nFür eine andere Gruppe oder ein anderes Abenteuer nimm einen neuen Namen.`);
    };
    if (w.abenteuer && this.pfad(this.findeAbenteuer(w.abenteuer)) !== e.abenteuer) falsch("dem Abenteuer", e.abenteuer);
    if (w.spielstand && this.pfad(resolve(w.spielstand)) !== e.spielstand) falsch("dem Spielstand", e.spielstand);
    if (w.meister && w.meister !== e.meister) falsch("dem Spielleiter", e.meister);
    if (w.port && Number(w.port) !== e.port) falsch("dem Port", String(e.port));
    if (w.bilder && this.pfad(resolve(w.bilder)) !== e.bilder) falsch("dem Bilderordner", e.bilder ?? "(keiner)");
  }

  /** Stellt den Eintrag für ein neues Spiel zusammen, ohne ihn schon abzulegen. */
  entwirf(name: string, w: Wunsch): Spieleintrag {
    pruefeName(name);
    if (!w.abenteuer) throw new Error(`Das Spiel "${name}" gibt es noch nicht. Neu anlegen: pnpm spiel ${name} --abenteuer <datei>`);
    const andere = this.namen().map((n) => ({ name: n, ...this.lies(n)! }));
    const spielstand = this.pfad(w.spielstand ? resolve(w.spielstand) : join(this.ordner, `${name}.sqlite`));
    if (w.spielstand && !existsSync(this.absolut(spielstand))) throw new Error(`Kein Spielstand unter ${spielstand}`);
    // Liegt schon eine Datei da, zu der die Beschreibung fehlt, soll niemand sie versehentlich weiterspielen.
    if (!w.spielstand && existsSync(this.absolut(spielstand))) {
      throw new Error(`${spielstand} gibt es schon. Soll das Spiel sie übernehmen, gib --spielstand ${spielstand} an.`);
    }
    const doppelt = andere.find((a) => a.spielstand === spielstand);
    if (doppelt) throw new Error(`Der Spielstand ${spielstand} gehört schon zum Spiel "${doppelt.name}".`);

    const port = w.port ? Number(w.port) : Math.max(ERSTER_PORT - 1, ...andere.map((a) => a.port)) + 1;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`Ungültiger Port: ${w.port}`);
    const belegt = andere.find((a) => a.port === port);
    if (belegt) throw new Error(`Port ${port} gehört schon zum Spiel "${belegt.name}".`);

    const meister = w.meister ?? "api";
    if (!MEISTER.includes(meister)) throw new Error(`Unbekannter Spielleiter: ${meister}. Möglich: ${MEISTER.join(", ")}`);
    if (w.bilder && !existsSync(resolve(w.bilder))) throw new Error(`Kein Bilderordner unter ${w.bilder}`);
    return {
      abenteuer: this.pfad(this.findeAbenteuer(w.abenteuer)),
      spielstand,
      ...(w.bilder ? { bilder: this.pfad(resolve(w.bilder)) } : {}),
      port,
      meister,
    };
  }

  lege(name: string, e: Spieleintrag): void {
    mkdirSync(this.ordner, { recursive: true });
    writeFileSync(join(this.ordner, `${name}.json`), JSON.stringify(e, null, 2) + "\n", { flag: "wx" });
  }

  absolut(pfad: string): string {
    return isAbsolute(pfad) ? pfad : join(this.wurzel, pfad);
  }

  /** Der Spielstand zu einem Spielnamen oder einer Datei. */
  spielstandVon(angabe: string): string {
    if (existsSync(resolve(angabe))) return resolve(angabe);
    const e = angabe.endsWith(".sqlite") ? undefined : this.lies(angabe);
    if (!e) throw new Error(`Weder ein Spiel noch ein Spielstand: ${angabe}. Vorhandene Spiele: ${this.namen().join(", ") || "keine"}`);
    return this.absolut(e.spielstand);
  }

  private pfad(absolut: string): string {
    const r = relative(this.wurzel, absolut);
    return r.startsWith("..") ? absolut : r;
  }

  /** Ein Pfad oder nur der Dateiname eines aufbereiteten Abenteuers. */
  private findeAbenteuer(angabe: string): string {
    const kandidaten = [resolve(angabe), join(this.wurzel, "material", "aufbereitet", `${basename(angabe, ".json")}.json`)];
    const gefunden = kandidaten.find((k) => k.endsWith(".json") && existsSync(k));
    if (!gefunden) throw new Error(`Kein Abenteuer gefunden: ${angabe}`);
    return gefunden;
  }
}

/**
 * Der Bilderordner eines Abenteuers. DSA_BILDER aus der .env gilt für alle Spiele und zählt deshalb nur,
 * wenn der Ordner nach diesem Abenteuer heißt ("<id>" oder "<id>-…").
 */
export function bilderordner(wurzel: string, abenteuerId: string, eingestellt: string | undefined): string {
  const name = eingestellt ? basename(eingestellt) : "";
  if (eingestellt && (name === abenteuerId || name.startsWith(`${abenteuerId}-`))) return eingestellt;
  return join(wurzel, "material", "bilder", abenteuerId);
}

function pruefeName(name: string): void {
  if (!/^[a-z0-9äöüß][a-z0-9äöüß_-]*$/i.test(name)) throw new Error(`Ungültiger Name: "${name}". Erlaubt sind Buchstaben, Ziffern, - und _.`);
}
