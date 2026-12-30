/**
 * Mehrere Spiele nebeneinander, jedes mit eigenem Abenteuer, Spielstand und Port:
 *   pnpm spiel                               zeigt alle Spiele
 *   pnpm spiel <name>                        spielt weiter
 *   pnpm spiel <name> --abenteuer <datei>    legt ein neues Spiel an und startet es
 * Beim Anlegen wahlweise: --meister api|claude-code|attrappe, --port, --bilder <ordner>,
 * --spielstand <datei.sqlite> (übernimmt einen vorhandenen Spielstand),
 * --helden <name oder datei.sqlite> (Spieler und Helden eines abgeschlossenen Spiels, als Kopie).
 * Bei jedem Start wahlweise: --online <adresse> für Mitspieler von außen über einen Tunnel, oder
 * --vermittler über den eigenen Vermittler im Netz (docs/online.md).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import { Speicher } from "../spiel/speicher.js";
import { Spiel } from "../spiel/spiel.js";
import { gruppeAus, uebernimmGruppe } from "../spiel/uebernahme.js";
import { bindeAnAbenteuer } from "../spiel/zuordnung.js";
import { bilderordner, Spiele } from "./spiele.js";

const wurzel = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
if (existsSync(join(wurzel, ".env"))) process.loadEnvFile(join(wurzel, ".env"));
const spiele = new Spiele(wurzel);

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      abenteuer: { type: "string" },
      spielstand: { type: "string" },
      bilder: { type: "string" },
      port: { type: "string" },
      meister: { type: "string" },
      helden: { type: "string" },
      online: { type: "string" },
      vermittler: { type: "boolean" },
    },
  });
  if (positionals.length > 1) throw new Error("Bitte nur einen Namen angeben.");
  if (positionals[0]) await starte(positionals[0], values);
  else if (Object.keys(values).length) throw new Error("Es fehlt der Name des Spiels: pnpm spiel <name> --abenteuer <datei>");
  else await zeige();
} catch (f) {
  console.error(f instanceof Error ? f.message : f);
  process.exit(1);
}

async function starte(name: string, wunsch: Parameters<Spiele["entwirf"]>[1] & { helden?: string }): Promise<void> {
  const vorhanden = spiele.lies(name);
  if (vorhanden) spiele.pruefeWunsch(name, vorhanden, wunsch);
  if (wunsch.helden && (vorhanden || wunsch.spielstand)) throw new Error("--helden gilt nur beim Anlegen eines neuen Spiels, ohne --spielstand.");
  const e = vorhanden ?? spiele.entwirf(name, { ...wunsch, meister: wunsch.meister ?? process.env.DSA_MEISTER });

  // Erst der Port, dann der Spielstand: Läuft das Spiel schon, wird die Datei nicht angefasst.
  if (await belegt(e.port)) {
    throw new Error(`Port ${e.port} ist belegt.${vorhanden ? ` Läuft "${name}" schon?` : " Wähle mit --port einen anderen."}`);
  }
  const abenteuer = ladeAbenteuer(spiele.absolut(e.abenteuer));
  const db = spiele.absolut(e.spielstand);
  if (vorhanden && !existsSync(db)) throw new Error(`Der Spielstand ${e.spielstand} fehlt. Es wird kein neuer angelegt.`);
  // Erst lesen, dann anlegen: Geht dabei etwas schief, entsteht kein halbes Spiel.
  const gruppe = wunsch.helden ? gruppeAus(spiele.spielstandVon(wunsch.helden)) : undefined;
  if (gruppe) uebernimmGruppe(new Spiel(abenteuer, new Speicher()), gruppe);
  mkdirSync(spiele.ordner, { recursive: true });
  const speicher = new Speicher(db);
  bindeAnAbenteuer(speicher, abenteuer);
  if (gruppe) console.log(`Übernommene Helden: ${uebernimmGruppe(new Spiel(abenteuer, speicher), gruppe).join(", ")}`);
  if (!vorhanden) {
    spiele.lege(name, e);
    console.log(`Neues Spiel "${name}" angelegt. Weiterspielen später mit: pnpm spiel ${name}`);
  }

  if (oberflaecheVeraltet()) {
    const laufend = await laufende();
    if (laufend.length && existsSync(join(wurzel, "web", "dist", "index.html"))) {
      console.log(`Die Oberfläche ist nicht auf dem neuesten Stand; sie wird nicht gebaut, solange "${laufend[0]}" läuft.`);
    } else execFileSync("pnpm", ["build"], { cwd: wurzel, stdio: "inherit" });
  }

  process.env.DSA_ABENTEUER = spiele.absolut(e.abenteuer);
  process.env.DSA_DB = db;
  process.env.DSA_BILDER = e.bilder ? spiele.absolut(e.bilder) : bilderordner(wurzel, abenteuer.id, process.env.DSA_BILDER);
  // Die Angabe `bilder` eines Spiels gilt, wie auch immer der Ordner heißt.
  if (e.bilder) process.env.DSA_BILDER_FEST = process.env.DSA_BILDER;
  process.env.DSA_PORT = String(e.port);
  process.env.DSA_MEISTER = e.meister;
  // Die öffentliche Adresse gehört zum Port und damit zum einzelnen Spiel.
  // Der Vermittler gilt nur auf Wunsch (Angabe am Spiel oder --vermittler); seine Adresse und der Token stehen in der .env.
  const vermittler = !wunsch.online && (wunsch.vermittler ?? e.vermittler ?? false);
  if (wunsch.online && wunsch.vermittler) throw new Error("Entweder --online (fremder Tunnel) oder --vermittler, nicht beides.");
  if (vermittler) process.env.DSA_ONLINE = "vermittler";
  else delete process.env.DSA_ONLINE;
  const online = wunsch.online ?? e.basisUrl ?? process.env.DSA_BASIS_URL;
  if (online && !vermittler) process.env.DSA_BASIS_URL = online;
  // Jedes Spiel startet seinen eigenen Sprachserver; mit gleichem Port kämen sie sich in die Quere.
  process.env.DSA_SPRACHE_PORT = String(e.port + 10000);
  console.log(`Spiel: ${name}`);
  await import("../server/start.js");
}

/** Übersicht ohne Geheimnisse: Titel, Helden und Stand, keine Orte. */
async function zeige(): Promise<void> {
  const namen = spiele.namen();
  if (!namen.length) console.log("Noch keine Spiele. Anlegen: pnpm spiel <name> --abenteuer <datei>");
  for (const name of namen) {
    const e = spiele.lies(name)!;
    const db = spiele.absolut(e.spielstand);
    console.log(`\n${name}${(await belegt(e.port)) ? "  (läuft)" : ""}`);
    if (!existsSync(db)) {
      console.log(`  Der Spielstand ${e.spielstand} fehlt.`);
      continue;
    }
    const s = new Speicher(db);
    const stand = s.lies<{ phase: string; figuren: { name: string }[] }>("stand");
    const zuletzt = s.ereignisse().at(-1)?.zeit;
    console.log(`  Abenteuer: ${s.lies<{ titel: string }>("abenteuer")?.titel ?? e.abenteuer}`);
    console.log(`  Helden:    ${stand?.figuren.map((f) => f.name).join(", ") || "noch keine"}`);
    console.log(`  Stand:     ${stand?.phase ?? "vorbereitung"}${zuletzt ? `, zuletzt ${new Date(zuletzt).toLocaleString("de-DE")}` : ""}`);
    console.log(`  Port:      ${e.port}, Spielleiter: ${e.meister}`);
  }
}

function belegt(port: number): Promise<boolean> {
  return new Promise((ok, fehler) => {
    const s = createServer();
    s.once("error", (f: NodeJS.ErrnoException) => (f.code === "EADDRINUSE" ? ok(true) : fehler(f)));
    s.listen(port, "0.0.0.0", () => s.close(() => ok(false)));
  });
}

async function laufende(): Promise<string[]> {
  const ergebnis: string[] = [];
  if (await belegt(3000)) ergebnis.push("pnpm start");
  for (const n of spiele.namen()) if (await belegt(spiele.lies(n)!.port)) ergebnis.push(n);
  return ergebnis;
}

function oberflaecheVeraltet(): boolean {
  const fertig = join(wurzel, "web", "dist", "index.html");
  if (!existsSync(fertig)) return true;
  const gebaut = statSync(fertig).mtimeMs;
  // Die Oberfläche teilt Typen und Regeln mit src/.
  return ["web/src", "web/index.html", "src/regeln", "src/spiel", "src/server", "src/modell.ts"].some((p) => {
    const pfad = join(wurzel, p);
    if (!existsSync(pfad)) return false;
    const dateien = statSync(pfad).isDirectory() ? (readdirSync(pfad, { recursive: true }) as string[]).map((d) => join(pfad, d)) : [pfad];
    return dateien.some((d) => !d.endsWith(".test.ts") && statSync(d).mtimeMs > gebaut);
  });
}
