import type { Eigenschaft, Heldentyp } from "../modell.js";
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
