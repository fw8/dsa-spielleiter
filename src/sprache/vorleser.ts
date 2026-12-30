import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

/** Schreibweise -> Sprechweise für Namen, die die Stimme falsch liest. */
export type Aussprache = [name: string, gesprochen: string][];

/**
 * Liest die Aussprachetabelle (Name<TAB>Sprechweise, # für Kommentare).
 * Fehlt die Datei, bleibt die Tabelle leer.
 */
export function ladeAussprache(pfad: string): Aussprache {
  if (!existsSync(pfad)) return [];
  return readFileSync(pfad, "utf8")
    .split("\n")
    .filter((z) => z.trim() && !z.startsWith("#"))
    .map((z) => z.split("\t").map((s) => s.trim()))
    .filter((z): z is [string, string] => z.length >= 2 && !!z[0] && !!z[1])
    .sort((a, b) => b[0].length - a[0].length);
}

/** Der Text ohne Auszeichnung, wie er als Untertitel auf der Bühne steht. */
const ohneAuszeichnung = (text: string): string => text.replace(/[*_#`]/g, "");

/** Was die Stimme zu lesen bekommt: ohne Auszeichnung, Namen in Sprechweise. Der angezeigte Text bleibt unberührt. */
export function fuerDieStimme(text: string, aussprache: Aussprache = []): string {
  let laut = text.replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim();
  for (const [name, gesprochen] of aussprache) laut = laut.split(name).join(gesprochen);
  // Zur Betonung großgeschriebene Wörter ("ICH") buchstabiert die Stimme sonst als Abkürzung.
  return laut.replace(/(?<![\p{L}\p{N}])\p{Lu}{2,}(?![\p{L}\p{N}])/gu, (wort) => wort[0] + wort.slice(1).toLowerCase());
}

/**
 * Teilt eine Erzählung in Häppchen an Satzgrenzen. So beginnt der Ton nach dem
 * ersten Satz, und der Rest entsteht, während schon vorgelesen wird.
 */
export function teileInSaetze(text: string, mindestens = 60): string[] {
  const saetze = text
    .split(/(?<=[.!?…][“”"«»']?)\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  const teile: string[] = [];
  for (const satz of saetze) {
    const letzter = teile.at(-1);
    // Ein kurzes Stück zieht den nächsten Satz an sich ("Hilfe! So helft doch!", ruft es ...).
    if (letzter !== undefined && letzter.length < mindestens) teile[teile.length - 1] = `${letzter} ${satz}`;
    else teile.push(satz);
  }
  // Ein kurzer Schluss ("Was tut ihr?") hängt am Satz davor, sonst klingt er wie neu angesetzt.
  if (teile.length > 1 && teile.at(-1)!.length < mindestens) {
    const schluss = teile.pop()!;
    teile[teile.length - 1] += ` ${schluss}`;
  }
  return teile;
}

export interface VorleserEinstellung {
  /** Adresse des Sprachservers, z. B. http://127.0.0.1:8791 */
  url: string;
  stimme: string;
  aussprache?: Aussprache;
  /** Wie viele Erzählungen als Ton vorgehalten werden. */
  merke?: number;
  /**
   * Macht den Ton kleiner, bevor er an die Ansichten geht (siehe `alsMp3`). Scheitert es, bleibt es beim WAV
   * des Sprachservers. Ohne Angabe wird nichts gewandelt.
   */
  verkleinere?: (wav: Buffer) => Promise<Buffer>;
}

/**
 * WAV nach MP3 (mono, 64 kbit/s) mit dem `ffmpeg` des Rechners: etwa ein Sechstel der Größe, und jeder Browser
 * spielt es. Das zählt, sobald die Stimme über das Netz zu Mitspielern in der Ferne geht.
 */
export function alsMp3(wav: Buffer, programm = "ffmpeg"): Promise<Buffer> {
  return new Promise((fertig, fehler) => {
    const kind = spawn(programm, ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-ac", "1", "-b:a", "64k", "-f", "mp3", "pipe:1"], { stdio: ["pipe", "pipe", "ignore"] });
    const teile: Buffer[] = [];
    kind.stdout.on("data", (d: Buffer) => teile.push(d));
    kind.on("error", fehler);
    kind.on("close", (code) => (code === 0 && teile.length ? fertig(Buffer.concat(teile)) : fehler(new Error(`ffmpeg endet mit ${code}`))));
    // Bricht ffmpeg früh ab, schlägt das Schreiben fehl; gemeldet wird das über `close`.
    kind.stdin.on("error", () => undefined);
    kind.stdin.end(wav);
  });
}

/** Woran der Browser erkennt, was er bekommt: WAV beginnt mit "RIFF", alles andere hier ist MP3. */
export const tonart = (ton: Buffer): string => (ton.subarray(0, 4).toString("latin1") === "RIFF" ? "audio/wav" : "audio/mpeg");

/**
 * Macht aus Erzählungen des Spielleiters Ton. Die Häppchen werden nacheinander
 * erzeugt (das Modell rechnet ohnehin nur eines zugleich) und im Speicher
 * gehalten, bis die Bühne sie abholt.
 */
export class Vorleser {
  private ton = new Map<number, { saetze: string[]; teile: Promise<Buffer>[] }>();
  private schlange: Promise<unknown> = Promise.resolve();
  private gewarnt = false;

  constructor(private e: VorleserEinstellung) {}

  /**
   * Stößt die Erzeugung an und liefert die Stücke, wie sie zu lesen sind: je Stück ein Ton.
   * Geteilt wird der Anzeigetext; die Sprechweise der Namen bekommt nur die Stimme.
   */
  bereite(ereignisId: number, text: string): string[] {
    const saetze = teileInSaetze(ohneAuszeichnung(text)).map((s) => s.replace(/\s+/g, " "));
    const teile = saetze.map((satz) => {
      const fertig = this.schlange.then(() => this.sprich(fuerDieStimme(satz, this.e.aussprache)));
      this.schlange = fertig.catch(() => undefined);
      // Den Fehler meldet, wer den Ton abholt; danach gilt die Erzählung als nicht vorhanden,
      // damit ein Wiederholen sie neu sprechen lässt.
      fertig.catch(() => this.ton.delete(ereignisId));
      return fertig;
    });
    this.ton.set(ereignisId, { saetze, teile });
    for (const alt of [...this.ton.keys()].slice(0, -(this.e.merke ?? 30))) this.ton.delete(alt);
    return saetze;
  }

  /** Die Stücke, falls der Ton dieser Erzählung noch vorliegt. */
  saetzeVon(ereignisId: number): string[] | undefined {
    return this.ton.get(ereignisId)?.saetze;
  }

  hole(ereignisId: number, teil: number): Promise<Buffer> | undefined {
    return this.ton.get(ereignisId)?.teile[teil];
  }

  private async sprich(text: string): Promise<Buffer> {
    const antwort = await fetch(`${this.e.url}/v1/audio/speech`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: text, voice: this.e.stimme, response_format: "wav" }),
    });
    if (!antwort.ok) throw new Error(`Sprachserver: ${antwort.status} ${await antwort.text()}`);
    const wav = Buffer.from(await antwort.arrayBuffer());
    if (!this.e.verkleinere) return wav;
    try {
      return await this.e.verkleinere(wav);
    } catch (f) {
      // Einmal sagen genügt: Meist fehlt ffmpeg, und das bleibt für alle weiteren Sätze so.
      if (!this.gewarnt) console.error(`Sprachausgabe: Ton bleibt WAV (${f instanceof Error ? f.message : f})`);
      this.gewarnt = true;
      return wav;
    }
  }
}

/**
 * Startet den lokalen Sprachserver (sprache/sprachserver.py) als Kindprozess
 * und beendet ihn mit dem Spielserver. Das Modell lädt einige Sekunden; bis
 * dahin warten die ersten Anfragen einfach nicht, sondern scheitern still.
 */
export function starteSprachserver(python: string, skript: string, port: number): { url: string; bereit: Promise<boolean> } {
  const kind = spawn(python, [skript, "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  const bereit = new Promise<boolean>((ok) => {
    kind.stdout.on("data", (d) => String(d).includes("bereit") && ok(true));
    kind.on("exit", () => ok(false));
    kind.on("error", () => ok(false));
  });
  let fehler = "";
  kind.stderr.on("data", (d) => (fehler = (fehler + String(d)).slice(-2000)));
  kind.on("exit", (code) => code && console.error(`Sprachserver beendet (Code ${code}):\n${fehler}`));
  const beenden = () => void kind.kill();
  process.on("exit", beenden);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      beenden();
      process.exit(0);
    });
  }
  return { url: `http://127.0.0.1:${port}`, bereit };
}
