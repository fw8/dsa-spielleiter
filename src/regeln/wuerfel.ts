/**
 * Würfelnotation wie "1W20", "2W6+4", "1W6-1".
 * Gewürfelt wird von den Spielern mit echten Würfeln; der Code prüft nur,
 * ob ein eingegebenes Ergebnis zur Notation passen kann.
 */
export interface Wurf {
  anzahl: number;
  seiten: number;
  bonus: number;
}

export function parseWurf(notation: string): Wurf {
  const m = /^\s*(\d*)\s*[WwDd]\s*(\d+)\s*(?:([+-])\s*(\d+))?\s*$/.exec(notation);
  if (!m) throw new Error(`Ungültige Würfelnotation: "${notation}"`);
  const anzahl = m[1] ? Number(m[1]) : 1;
  const seiten = Number(m[2]);
  const bonus = m[4] ? Number(m[4]) * (m[3] === "-" ? -1 : 1) : 0;
  if (anzahl < 1 || seiten < 2) throw new Error(`Ungültige Würfelnotation: "${notation}"`);
  return { anzahl, seiten, bonus };
}

export function wurfBereich(w: Wurf): { min: number; max: number } {
  return { min: w.anzahl + w.bonus, max: w.anzahl * w.seiten + w.bonus };
}

/** Kann `ergebnis` (inklusive Bonus) mit diesem Wurf erzielt worden sein? */
export function istMoeglichesErgebnis(w: Wurf, ergebnis: number): boolean {
  const { min, max } = wurfBereich(w);
  return Number.isInteger(ergebnis) && ergebnis >= min && ergebnis <= max;
}

export function pruefeW20(wurf: number): void {
  if (!Number.isInteger(wurf) || wurf < 1 || wurf > 20) {
    throw new Error(`Kein gültiger W20-Wurf: ${wurf}`);
  }
}
