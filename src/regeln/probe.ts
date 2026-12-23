import { pruefeW20 } from "./wuerfel.js";

/**
 * Probe mit 1W20 gegen einen Wert (Eigenschaft, Attacke, Parade).
 * Gelungen, wenn Wurf + Zuschlag <= Wert. Ein positiver Zuschlag erschwert,
 * ein negativer (Abzug) erleichtert die Probe.
 * Eine 19 oder 20 auf dem Würfel scheitert immer, auch bei Minus-Proben.
 * Quelle: Regelbuch 1 "Der Weg ins Abenteuer", S. 12 ("Die Proben").
 */
export interface ProbenErgebnis {
  gelungen: boolean;
  wurf: number;
  wert: number;
  zuschlag: number;
  /** Wie viele Punkte Luft waren (>= 0) bzw. gefehlt haben (< 0). */
  differenz: number;
}

export function werteProbe(wert: number, wurf: number, zuschlag = 0): ProbenErgebnis {
  pruefeW20(wurf);
  const differenz = wert - (wurf + zuschlag);
  return { gelungen: wurf < 19 && differenz >= 0, wurf, wert, zuschlag, differenz };
}
