import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Wie laut die Bühne Musik spielt; stellt jeder am Handy um. */
export const MUSIKSTUFEN = ["aus", "leise", "normal"] as const;
export type Musikstufe = (typeof MUSIKSTUFEN)[number];

const DATEI = /^([\p{L}\p{N}]+)(?:-[\p{L}\p{N}-]+)?\.(mp3|m4a|aac|ogg|opus|wav|flac)$/u;

export const MUSIK_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
};

/**
 * Die Stücke im Musikordner, nach Stimmung: `kampf.mp3`, `kampf-2.mp3`, `nacht-regen.ogg` ...
 * Der Dateiname bis zum ersten Bindestrich ist die Stimmung. Fehlt der Ordner, gibt es keine Musik.
 *
 * `ordner` nennt Unterordner vom Besonderen zum Allgemeinen, "" ist der Musikordner selbst: etwa erst der des
 * Abenteuers, dann der des Regelsystems. Je Stimmung gelten die Stücke des ersten Ordners, der welche dafür hat;
 * sie heißen dann "<ordner>/<datei>".
 */
export function musikstuecke(verzeichnis: string | undefined, ordner: readonly string[] = [""]): Map<string, string[]> {
  const stuecke = new Map<string, string[]>();
  if (!verzeichnis) return stuecke;
  for (const unter of ordner) {
    // Ein Ordnername kommt aus dem Abenteuer: nichts, was aus dem Musikordner hinausführt.
    if (unter && !/^[\w-]+$/.test(unter)) continue;
    const pfad = unter ? join(verzeichnis, unter) : verzeichnis;
    if (!existsSync(pfad)) continue;
    const hier = new Map<string, string[]>();
    for (const datei of readdirSync(pfad).sort()) {
      const stimmung = DATEI.exec(datei)?.[1]?.toLowerCase();
      if (stimmung) hier.set(stimmung, [...(hier.get(stimmung) ?? []), unter ? `${unter}/${datei}` : datei]);
    }
    for (const [stimmung, dateien] of hier) if (!stuecke.has(stimmung)) stuecke.set(stimmung, dateien);
  }
  return stuecke;
}

/**
 * Sucht zur Lage ein Stück aus: die erste gewünschte Stimmung, zu der es eines gibt. Solange die
 * Stimmung bleibt, bleibt auch das Stück; bei mehreren zur selben Stimmung entscheidet der Zufall.
 */
export class Musikwahl {
  private jetzt?: { stimmung: string; datei: string };

  constructor(
    private verzeichnis: string | undefined,
    private zufall: () => number = Math.random,
    private ordner: readonly string[] = [""],
  ) {}

  get gibtEs(): boolean {
    return musikstuecke(this.verzeichnis, this.ordner).size > 0;
  }

  /** Die Datei, wie sie unter /musik/<datei> zu holen ist; aus einem Unterordner als "<ordner>/<datei>". */
  waehle(wunsch: string[]): string | undefined {
    // Jedes Mal neu nachsehen: So lassen sich Stücke nachlegen, während das Spiel läuft.
    const stuecke = musikstuecke(this.verzeichnis, this.ordner);
    const stimmung = wunsch.map((w) => w.toLowerCase()).find((w) => stuecke.has(w));
    if (!stimmung) return (this.jetzt = undefined);
    const auswahl = stuecke.get(stimmung)!;
    if (this.jetzt?.stimmung !== stimmung || !auswahl.includes(this.jetzt.datei)) {
      this.jetzt = { stimmung, datei: auswahl[Math.floor(this.zufall() * auswahl.length)] ?? auswahl[0]! };
    }
    return this.jetzt.datei;
  }

  /** Nur Dateien, die als Musik erkannt sind, werden ausgeliefert. */
  kennt(datei: string): boolean {
    return [...musikstuecke(this.verzeichnis, this.ordner).values()].some((d) => d.includes(datei));
  }
}
