import { HELDENTYPEN, type Eigenschaft, type Figur, type Heldentyp } from "../modell.js";
import { eigenschaftswert, erfuelltVoraussetzungen } from "../regeln/helden.js";
import { regelwerk } from "../regeln/regelwerk.js";
import { parseWurf, wurfBereich } from "../regeln/wuerfel.js";
import { erschaffeHeld, type HeldEingabe } from "../spiel/heldenerschaffung.js";
import { gruppeAus } from "../spiel/uebernahme.js";

export type Zufall = (seiten: number) => number;

/** Wiederholbarer Zufall (mulberry32): gleicher Startwert, gleiche Würfel. */
export function zufallAus(startwert: number): Zufall {
  let a = startwert >>> 0;
  return (seiten) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return 1 + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * seiten);
  };
}

/** Die Helden eines Spielstands, auch eines noch laufenden Spiels. */
export const heldenAus = (spielstand: string): Figur[] => gruppeAus(spielstand).helden.map((h) => h.figur);

export const mittlererWurf = (notation: string): number => {
  const { min, max } = wurfBereich(parseWurf(notation));
  return (min + max) / 2;
};

/**
 * Kauft vom Startkapital die Ausrüstung mit der besten Summe aus Schaden und Rüstungsschutz.
 * Nur Preise in Silbertalern: Die Umrechnung der übrigen Münzen ist nicht hinterlegt.
 */
export function ruesteAus(basis: Omit<HeldEingabe, "waffe" | "ruestung" | "schild">): HeldEingabe {
  const { waffen, ruestungen, schild } = regelwerk();
  const inSilber = (x: { preis?: { einheit: string } }) => x.preis?.einheit === "silbertaler";
  let beste: { wert: number; eingabe: HeldEingabe } | undefined;
  for (const waffe of [undefined, ...waffen.filter(inSilber).map((w) => w.name)]) {
    for (const ruestung of [undefined, ...ruestungen.filter(inSilber).map((r) => r.name)]) {
      for (const mitSchild of inSilber(schild) ? [false, true] : [false]) {
        const eingabe = { ...basis, waffe, ruestung, schild: mitSchild };
        try {
          const { figur } = erschaffeHeld("probe", "probe", eingabe);
          if (!figur.waffen.length) continue;
          const wert = Math.max(...figur.waffen.map((w) => mittlererWurf(w.trefferpunkte))) + figur.ruestungsschutz;
          if (!beste || wert > beste.wert) beste = { wert, eingabe };
        } catch {
          // Für diesen Helden nicht erlaubt oder zu teuer.
        }
      }
    }
  }
  if (!beste) throw new Error(`Für ${basis.name} ist keine Waffe bezahlbar.`);
  return beste.eingabe;
}

/** Ein Held, wie er am Tisch entsteht: Eigenschaften würfeln, einen möglichen Typ wählen, einkaufen. */
export function wuerfleHeld(name: string, zufall: Zufall): HeldEingabe {
  const wuerfe: Record<Eigenschaft, number> = {
    mut: zufall(6),
    klugheit: zufall(6),
    charisma: zufall(6),
    geschicklichkeit: zufall(6),
    koerperkraft: zufall(6),
  };
  const werte = Object.fromEntries(Object.entries(wuerfe).map(([k, w]) => [k, eigenschaftswert(w)])) as Record<Eigenschaft, number>;
  const moeglich = HELDENTYPEN.filter((t) => erfuelltVoraussetzungen(t, werte));
  const heldentyp = moeglich[zufall(moeglich.length) - 1] as Heldentyp;
  return ruesteAus({ name, heldentyp, wuerfe, startkapitalWurf: zufall(6) });
}
