import type { Ereignis, Figur } from "../modell.js";

/** Länger als so lange ohne ein Ereignis gilt als Pause (Essen, nächster Spielabend) und zählt nicht als Spielzeit. */
const PAUSE_MS = 30 * 60_000;

/** Rückblick auf das beendete Abenteuer; enthält nur, was die Runde ohnehin miterlebt hat. */
export interface Schlusstafel {
  /** Gespielte Minuten vom Beginn des Abenteuers bis zu seinem Ende, ohne lange Pausen. */
  minuten: number;
  /** Orte, an denen die Gruppe war. */
  orte: number;
  gegner: number;
  proben: { gelungen: number; gesamt: number };
  helden: { figurId: string; name: string; heldentyp: string; tot: boolean; stufe: number; abenteuerpunkte: number; ansagen: number; wuerfe: number }[];
}

export function schlusstafel(ereignisse: Ereignis[], figuren: Figur[], zahlen: { orte: number; gegner: number }): Schlusstafel {
  // Vor der ersten Erzählung werden nur Helden erschaffen.
  const verlauf = ereignisse.slice(Math.max(0, ereignisse.findIndex((e) => e.art === "erzaehlung")));
  let dauer = 0;
  for (let i = 1; i < verlauf.length; i++) {
    const abstand = Date.parse(verlauf[i]!.zeit) - Date.parse(verlauf[i - 1]!.zeit);
    if (abstand < PAUSE_MS) dauer += abstand;
  }
  const proben = verlauf.flatMap((e) => (e.art === "wurf" ? [/: Probe auf .*: (gelungen|misslungen)\.$/.exec(e.text)?.[1]] : [])).filter(Boolean);
  return {
    minuten: Math.round(dauer / 60_000),
    ...zahlen,
    proben: { gelungen: proben.filter((p) => p === "gelungen").length, gesamt: proben.length },
    helden: figuren.map((f) => ({
      figurId: f.id,
      name: f.name,
      heldentyp: f.heldentyp,
      tot: f.lebensenergie.aktuell <= 0,
      stufe: f.stufe,
      abenteuerpunkte: f.abenteuerpunkte,
      ansagen: verlauf.filter((e) => e.art === "aktion" && e.spielerId === f.spielerId).length,
      wuerfe: verlauf.filter((e) => e.art === "anforderung" && e.figurId === f.id).length,
    })),
  };
}
