import type { Figur, Waffe } from "../modell.js";
import { ENTFERNUNGEN, ZIELGROESSEN, regelwerk, type Entfernung, type FernwaffenDaten, type Zielgroesse } from "./regelwerk.js";

/** Schuss- und Wurfwaffen nach "Das Buch der Regeln" S. 40/41 (dort eine freiwillige Zusatzregel). Die Tabellen liegen in den Regeldaten. */
export interface Schuss {
  entfernung: Entfernung;
  groesse: Zielgroesse;
}

export const fernwaffe = (name: string): FernwaffenDaten | undefined => regelwerk().fernwaffen?.find((f) => f.name.toLowerCase() === name.toLowerCase());

/** So kommt eine Fernwaffe auf den Heldenbogen. Wurfwaffen taugen auch im Handgemenge, Schusswaffen nicht. */
export const alsWaffe = (f: FernwaffenDaten): Waffe => ({ name: f.name, trefferpunkte: f.trefferpunkte, ...(f.munition ? { nurFern: true } : {}) });

export const nahkampfwaffen = (waffen: readonly Waffe[]): Waffe[] => waffen.filter((w) => !w.nurFern);

/** Zuschlag auf die Probe; wirft, wenn das Ziel außer Reichweite ist. */
export function schusszuschlag(f: FernwaffenDaten, s: Schuss): number {
  const zeile = f.zuschlaege[s.entfernung];
  if (!zeile) throw new Error(`${f.name}: "${s.entfernung}" ist außer Reichweite. Möglich: ${ENTFERNUNGEN.filter((e) => f.zuschlaege[e]).join(", ")}.`);
  return zeile[ZIELGROESSEN.indexOf(s.groesse)]!;
}

/** Was der W20 höchstens zeigen darf; eine 19 oder 20 misslingt immer. */
export const hoechsterWurf = (figur: Figur, zuschlag: number): number => Math.max(0, Math.min(18, figur.eigenschaften.geschicklichkeit - zuschlag));

export const munitionVon = (figur: Figur, f: FernwaffenDaten): number =>
  f.munition ? figur.inventar.filter((g) => g.name.toLowerCase() === f.munition!.name.toLowerCase()).reduce((s, g) => s + g.anzahl, 0) : 0;
