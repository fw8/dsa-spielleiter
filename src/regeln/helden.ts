import type { Eigenschaft, Figur, Heldentyp } from "../modell.js";
import { regelwerk } from "./regelwerk.js";

/**
 * Heldenerschaffung, Zustand und Stufen.
 * Quelle: Regelbuch 1 "Der Weg ins Abenteuer", S. 11-12 und 15-17.
 */

/** Eigenschaftswert aus einem W6-Wurf: 1 -> 8 ... 6 -> 13. */
export function eigenschaftswert(w6: number): number {
  if (!Number.isInteger(w6) || w6 < 1 || w6 > 6) throw new Error(`Kein gültiger W6-Wurf: ${w6}`);
  return w6 + 7;
}

/** Startkapital in Silbertalern: (W6 + 6) x 10, also 70 bis 120. */
export function startkapital(w6: number): number {
  return (eigenschaftswert(w6) - 1) * 10;
}

export function erfuelltVoraussetzungen(
  typ: Heldentyp,
  eigenschaften: Record<Eigenschaft, number>,
): boolean {
  return Object.entries(regelwerk().heldentypen[typ].voraussetzungen).every(
    ([e, min]) => eigenschaften[e as Eigenschaft] >= min,
  );
}

export type Zustand = "handlungsfaehig" | "bewusstlos" | "tot";

/** Bei 5 oder weniger Lebenspunkten bewusstlos, bei 0 oder weniger tot. */
export function zustand(lebensenergie: number): Zustand {
  if (lebensenergie <= 0) return "tot";
  if (lebensenergie <= 5) return "bewusstlos";
  return "handlungsfaehig";
}

export const MAX_STUFE = 21;

/** Abenteuerpunkte, ab denen eine Stufe erreicht ist: 0, 100, 300, 600 ... 21000. */
export function apFuerStufe(stufe: number): number {
  if (!Number.isInteger(stufe) || stufe < 1 || stufe > MAX_STUFE) {
    throw new Error(`Ungültige Stufe: ${stufe}`);
  }
  return 50 * stufe * (stufe - 1);
}

export function stufeAusAp(ap: number): number {
  let stufe = 1;
  while (stufe < MAX_STUFE && ap >= apFuerStufe(stufe + 1)) stufe++;
  return stufe;
}

/** Obergrenzen beim Steigern. */
export const MAX_EIGENSCHAFT = 20;
export const MAX_ATTACKE = 18;
export const MAX_PARADE = 17;

/** Was der Spieler bei einem Stufenanstieg wählt. */
export interface Steigerungswahl {
  eigenschaft?: Eigenschaft;
  kampfwert?: "attacke" | "parade";
  /** Nur Magier und Elfen dürfen den Wurf auf die Astralenergie legen. */
  energie: "lebensenergie" | "astralenergie";
}

type Steigernder = Pick<Figur, "stufe" | "gesteigert" | "eigenschaften" | "attacke" | "parade" | "lebensenergie" | "astralenergie" | "waffengefecht" | "steigerungOhneKampf">;

/** Stufenanstiege, deren Steigerungen noch nicht eingetragen sind. */
export function offeneSteigerungen(f: Pick<Figur, "stufe" | "gesteigert">): number {
  return Math.max(0, f.stufe - 1 - (f.gesteigert ?? 0));
}

/**
 * Was beim nächsten offenen Stufenanstieg zur Wahl steht ("Das Buch der Regeln" S. 27/28, Magier und Elfen S. 49/50):
 * eine Eigenschaft um 1 (bis 20), Attacke oder Parade um 1 (bis 18 bzw. 17, nur nach einem Waffengefecht seit der
 * letzten Stufe), dazu 1W6 auf die Lebensenergie, bei Zauberkundigen wahlweise auf die Astralenergie.
 * Nicht umgesetzt, weil das Spiel auch bei der Erschaffung nicht damit rechnet: der Zuschlag auf Attacke und Parade
 * bei Geschicklichkeit 8 auf 9 und 12 auf 13, der zusätzliche Trefferpunkt je Körperkraft über 12.
 */
export function steigerungsangebot(f: Steigernder) {
  const ohneKampf = (f.steigerungOhneKampf ?? 0) > 0;
  const kampfwerte: ("attacke" | "parade")[] = ohneKampf ? [] : [...(f.attacke < MAX_ATTACKE ? (["attacke"] as const) : []), ...(f.parade < MAX_PARADE ? (["parade"] as const) : [])];
  return {
    /** Die Stufe, deren Steigerungen als Nächstes einzutragen sind. */
    stufe: (f.gesteigert ?? 0) + 2,
    eigenschaften: (Object.keys(f.eigenschaften) as Eigenschaft[]).filter((e) => f.eigenschaften[e] < MAX_EIGENSCHAFT),
    kampfwerte,
    ohneKampf,
    energien: ["lebensenergie", ...(f.astralenergie ? (["astralenergie"] as const) : [])] as Steigerungswahl["energie"][],
  };
}

/** Trägt einen Stufenanstieg ein; `w6` ist der Wurf für die Lebens- oder Astralenergie. Liefert, was sich geändert hat. */
export function steigere(f: Steigernder, wahl: Steigerungswahl, w6: number): string[] {
  if (!offeneSteigerungen(f)) throw new Error("Es ist kein Stufenanstieg offen.");
  if (!Number.isInteger(w6) || w6 < 1 || w6 > 6) throw new Error(`Kein gültiger W6-Wurf: ${w6}`);
  const angebot = steigerungsangebot(f);
  if (angebot.eigenschaften.length ? !wahl.eigenschaft || !angebot.eigenschaften.includes(wahl.eigenschaft) : wahl.eigenschaft) {
    throw new Error("Wähle eine Eigenschaft, die noch unter 20 liegt.");
  }
  if (angebot.kampfwerte.length ? !wahl.kampfwert || !angebot.kampfwerte.includes(wahl.kampfwert) : wahl.kampfwert) {
    throw new Error(angebot.ohneKampf ? "Ohne Waffengefecht seit der letzten Stufe steigen weder Attacke noch Parade." : "Wähle Attacke oder Parade, soweit sie noch steigen dürfen.");
  }
  const topf = f[wahl.energie];
  if (!topf) throw new Error("Dieser Held hat keine Astralenergie.");

  const neu: string[] = [];
  if (wahl.eigenschaft) neu.push(`${wahl.eigenschaft} ${++f.eigenschaften[wahl.eigenschaft]}`);
  if (wahl.kampfwert) neu.push(`${wahl.kampfwert} ${++f[wahl.kampfwert]}`);
  // Auch mitten im Abenteuer kommen die Punkte sofort zum derzeitigen Stand dazu.
  topf.max += w6;
  topf.aktuell += w6;
  neu.push(`${wahl.energie} +${w6}`);
  f.gesteigert = (f.gesteigert ?? 0) + 1;
  if (angebot.ohneKampf) f.steigerungOhneKampf = (f.steigerungOhneKampf ?? 1) - 1;
  return neu;
}

/** Magie-Anfälligkeit ersetzt bei Helden die Monsterklasse: Klugheit + Stufe x 2. */
export function magieAnfaelligkeit(klugheit: number, stufe: number): number {
  return klugheit + stufe * 2;
}

/**
 * Wer schlägt zuerst? Höchster Mut beginnt. Bei Gleichstand wird mit W6
 * gestochen; die Funktion liefert dann alle Gleichstehenden zurück.
 */
export function ersterSchlag<T extends { id: string; mut: number }>(kaempfer: T[]): T[] {
  const max = Math.max(...kaempfer.map((k) => k.mut));
  return kaempfer.filter((k) => k.mut === max);
}
