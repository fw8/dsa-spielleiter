import type { Figur, Gegenstand, Waffe } from "../modell.js";
import { alsWaffe } from "./fernkampf.js";
import { regelwerk, type Preis } from "./regelwerk.js";
import { waffenwerte } from "./waffen.js";
import { parseWurf } from "./wuerfel.js";

/** Eigene Festlegung: Das Regelbuch kennt nur Kaufpreise, gebraucht gibt es die Hälfte. */
const ANKAUF = 0.5;

export interface Ware {
  name: string;
  art: "waffe" | "fernwaffe" | "ruestung" | "munition";
  /** Silbertaler. */
  preis: number;
  werte: string;
  /** Warum dieser Held es nicht kaufen kann. */
  gesperrt?: string;
  waffe?: Waffe;
  ding?: Gegenstand;
}

export interface Markt {
  waren: Ware[];
  ankauf: { name: string; preis: number }[];
}

/** 1 Dukaten = 10 Silbertaler = 100 Heller ("Das Buch der Regeln" S. 29). */
export const inSilbertalern = (p: Preis): number => p.betrag * { dukaten: 10, silbertaler: 1, heller: 0.1 }[p.einheit];

/** Was ein Held vor dem Aufbruch zu Listenpreisen kaufen und verkaufen kann. */
export function marktFuer(figur: Figur): Markt {
  const { waffen, ruestungen, schild, fernwaffen = [], heldentypen } = regelwerk();
  const typ = heldentypen[figur.heldentyp];
  const waren: Ware[] = [];
  const biete = (w: Omit<Ware, "gesperrt" | "preis">, preis: Preis | undefined, sperre?: string | false) => {
    if (!preis || waren.some((x) => x.name === w.name)) return;
    const kosten = Math.ceil(inSilbertalern(preis));
    const gesperrt = sperre || (kosten > figur.silbertaler ? "zu teuer" : undefined);
    waren.push({ ...w, preis: kosten, ...(gesperrt ? { gesperrt } : {}) });
  };
  const zuSchwer = (tp: string) => typ.maxWaffenbonus !== undefined && parseWurf(tp).bonus > typ.maxWaffenbonus && "zu schwer für dich";
  for (const f of fernwaffen) {
    const waffe = alsWaffe(f);
    const nah = waffen.some((w) => w.name === f.name);
    if (!nah) biete({ name: f.name, art: "fernwaffe", werte: waffenwerte(waffe), waffe }, f.preis, zuSchwer(f.trefferpunkte));
    if (f.munition) {
      const { name, stueck, preis } = f.munition;
      biete({ name, art: "munition", werte: `${stueck} Stück`, ding: { name, anzahl: stueck } }, preis);
    }
  }
  for (const w of waffen) biete({ name: w.name, art: "waffe", werte: w.trefferpunkte, waffe: { name: w.name, trefferpunkte: w.trefferpunkte } }, w.preis, zuSchwer(w.trefferpunkte));
  for (const r of ruestungen) {
    if (r.mitgebracht || r.ruestungsschutz === 0) continue;
    const notiz = `Rüstungsschutz ${r.ruestungsschutz}`;
    biete({ name: r.name, art: "ruestung", werte: notiz, ding: { name: r.name, anzahl: 1, notiz } }, r.preis, r.nurKrieger && figur.heldentyp !== "krieger" ? "nur für Krieger" : r.ruestungsschutz > typ.maxRuestungsschutz && "zu schwer für dich");
  }
  const notiz = `Rüstungsschutz +${schild.ruestungsschutzBonus}`;
  biete({ name: schild.name, art: "ruestung", werte: notiz, ding: { name: schild.name, anzahl: 1, notiz } }, schild.preis);

  // Angekauft wird, was der Markt auch führt; angebrochene Köcher nicht.
  const besitz = [...figur.waffen, ...figur.inventar].map((x) => x.name);
  const ankauf = [...new Set(besitz)].flatMap((name) => {
    const w = waren.find((x) => x.name === name && x.art !== "munition");
    return w ? [{ name, preis: Math.floor(w.preis * ANKAUF) }] : [];
  });
  return { waren, ankauf };
}
