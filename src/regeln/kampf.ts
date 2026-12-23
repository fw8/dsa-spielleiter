import { werteProbe, type ProbenErgebnis } from "./probe.js";
import { istMoeglichesErgebnis, parseWurf } from "./wuerfel.js";

export interface AngriffEingabe {
  attacke: number;
  attackeWurf: number;
  /** Parade-Wert des Verteidigers; fehlt er, kann nicht pariert werden. */
  parade?: number;
  /** Nur nötig, wenn die Attacke gelingt und pariert werden kann. */
  paradeWurf?: number;
  /** Trefferpunkte-Notation der Waffe, z. B. "1W6+4". */
  trefferpunkte: string;
  /** Gewürfelte Trefferpunkte inklusive Bonus; nur nötig bei einem Treffer. */
  trefferpunkteWurf?: number;
  ruestungsschutz: number;
}

export type AngriffErgebnis =
  | { ausgang: "verfehlt"; attacke: ProbenErgebnis }
  | { ausgang: "pariert"; attacke: ProbenErgebnis; parade: ProbenErgebnis }
  | { ausgang: "paradewurf_fehlt"; attacke: ProbenErgebnis }
  | { ausgang: "trefferpunkte_fehlen"; attacke: ProbenErgebnis; parade?: ProbenErgebnis }
  | {
      ausgang: "treffer";
      attacke: ProbenErgebnis;
      parade?: ProbenErgebnis;
      trefferpunkte: number;
      schadenspunkte: number;
    };

/**
 * Wertet einen Angriff schrittweise aus. Fehlt ein noch nötiger Wurf,
 * sagt das Ergebnis, welcher als Nächstes anzufordern ist.
 */
export function werteAngriff(e: AngriffEingabe): AngriffErgebnis {
  const attacke = werteProbe(e.attacke, e.attackeWurf);
  if (!attacke.gelungen) return { ausgang: "verfehlt", attacke };

  let parade: ProbenErgebnis | undefined;
  if (e.parade !== undefined) {
    if (e.paradeWurf === undefined) return { ausgang: "paradewurf_fehlt", attacke };
    parade = werteProbe(e.parade, e.paradeWurf);
    if (parade.gelungen) return { ausgang: "pariert", attacke, parade };
  }

  if (e.trefferpunkteWurf === undefined) {
    return { ausgang: "trefferpunkte_fehlen", attacke, parade };
  }
  if (!istMoeglichesErgebnis(parseWurf(e.trefferpunkte), e.trefferpunkteWurf)) {
    throw new Error(`${e.trefferpunkteWurf} ist mit ${e.trefferpunkte} nicht möglich`);
  }
  return {
    ausgang: "treffer",
    attacke,
    parade,
    trefferpunkte: e.trefferpunkteWurf,
    schadenspunkte: schadenspunkte(e.trefferpunkteWurf, e.ruestungsschutz),
  };
}

/** Schadenspunkte = Trefferpunkte minus Rüstungsschutz, nie negativ. */
export function schadenspunkte(trefferpunkte: number, ruestungsschutz: number): number {
  return Math.max(0, trefferpunkte - ruestungsschutz);
}
