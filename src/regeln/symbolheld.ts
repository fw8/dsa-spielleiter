/**
 * Helden für Regeln mit Symbolwürfeln: Eigenschaften, Fertigkeiten mit Rängen, zwei Leisten (Wunden und Erschöpfung).
 * Wie bei `symbolwuerfel.ts` steht hier nur Format und Mechanik; welche Eigenschaften und Fertigkeiten es gibt und
 * die Werte der Helden kommen aus lokalen Dateien (erfundene Beispiele in `beispiele/`).
 */
import { grundpool, pruefeWuerfelsatz, schwierigkeit, vereine, type Pool, type Wuerfelsatz } from "./symbolwuerfel.js";

export interface Symbolregeln extends Wuerfelsatz {
  /** Der Würfel, aus dem Eigenschaft und Rang den Pool des Handelnden bilden. Die Gegenseite nimmt den der Schwierigkeiten. */
  grundwuerfel: string;
  /** ID und Anzeigename. */
  eigenschaften: Record<string, string>;
  fertigkeiten: Record<string, { name: string; eigenschaft: string; kampf?: boolean }>;
  /** Reichweiten von der nächsten zur fernsten. */
  reichweiten?: string[];
  /** IDs der Würfel, die günstige bzw. ungünstige Umstände in den Pool legen. */
  zusatzwuerfel?: { guenstig?: string; unguenstig?: string };
  /** Ohne diese Angaben gibt es keinen Kampf. */
  kampf?: Kampfregeln;
}

export interface Kampfregeln {
  /** Schwierigkeitsgrad eines Angriffs je Reichweite zum Ziel. Was fehlt, ist nicht hinterlegt. */
  angriff: Record<string, string>;
  /** Abweichend für diese Fertigkeiten, wenn der Angreifer mit dem Ziel in der nächsten Reichweite steht. */
  imNahkampf?: Record<string, string>;
  /** Manöver, die ein Schritt zwischen zwei Reichweiten kostet, z. B. "kurz>mittel": 1. Was fehlt, ist nicht hinterlegt. */
  bewegung: Record<string, number>;
  /** Erschöpfung für ein zweites Manöver neben der Aktion. */
  zweitesManoever: number;
  /** Nach einer Begegnung erholt sich jeder Held um den größeren Wert: diese Eigenschaft oder der Rang dieser Fertigkeit. */
  erholung: { eigenschaft: string; fertigkeit: string };
  /** Folgen der ersten, zweiten ... kritischen Verletzung eines Helden; weitere wirken wie die letzte. */
  kritisch: { erschoepfung?: number; naechsteAktion?: number; alleAktionen?: number; ausserGefecht?: boolean }[];
}

export interface Symbolwaffe {
  name: string;
  /** Name in der Vorlage, falls übersetzt. */
  original?: string;
  fertigkeit: string;
  reichweite: string;
  schaden: number;
  /** Der Schaden geht auf die Erschöpfung statt auf die Wunden. */
  betaeubung?: boolean;
  /** So viele Vorteile kostet eine kritische Verletzung bei einem Treffer. */
  kritisch?: number;
  /** Besonderheiten in Worten, z. B. eine Flächenwirkung. */
  eigenschaften?: string[];
  /** Bei Verbrauchswaffen: wie viele noch da sind. */
  anzahl?: number;
}

export interface Symbolgegenstand {
  name: string;
  original?: string;
  anzahl: number;
  notiz?: string;
  /** Heilmittel: als Manöver angewandt nimmt es so viele Wunden und ist dann verbraucht. */
  heilt?: { wunden: number; nurSpezies?: string[]; nichtSpezies?: string[] };
}

/** Kampfwerte eines Gegners. Ohne Erschöpfungslimit wird Erschöpfung zu Wunden. */
export type Symbolgegner = Pick<Symbolheld, "eigenschaften" | "fertigkeiten" | "absorption" | "wundenlimit" | "waffen"> & { erschoepfungslimit?: number };

export interface Symbolheld {
  id: string;
  name: string;
  spezies: string;
  laufbahn: string;
  eigenschaften: Record<string, number>;
  /** Ränge; was fehlt, hat Rang 0. */
  fertigkeiten: Record<string, number>;
  /** Wird von jedem Schaden abgezogen; die Rüstung ist schon eingerechnet. */
  absorption: number;
  wundenlimit: number;
  erschoepfungslimit: number;
  waffen: Symbolwaffe[];
  ausruestung: Symbolgegenstand[];
  credits: number;
  /** Sonderregeln dieses Helden in Worten. */
  besonderheiten?: { name: string; text: string }[];
}

export function pruefeSymbolregeln(r: Symbolregeln): string[] {
  const fehler = pruefeWuerfelsatz(r);
  if (!r.wuerfel?.[r.grundwuerfel]) fehler.push(`Grundwürfel "${r.grundwuerfel}" ist kein Würfel des Satzes.`);
  else if (!r.wuerfel[r.grundwuerfel]!.aufgewertet) fehler.push(`Grundwürfel "${r.grundwuerfel}" braucht einen aufgewerteten Würfel.`);
  if (!Object.keys(r.eigenschaften ?? {}).length) fehler.push("Keine Eigenschaften angegeben.");
  if (!Object.keys(r.fertigkeiten ?? {}).length) fehler.push("Keine Fertigkeiten angegeben.");
  for (const [id, f] of Object.entries(r.fertigkeiten ?? {})) {
    if (!f.name) fehler.push(`Fertigkeit "${id}": Name fehlt.`);
    if (!r.eigenschaften?.[f.eigenschaft]) fehler.push(`Fertigkeit "${id}": unbekannte Eigenschaft "${f.eigenschaft}".`);
  }
  return fehler;
}

const istZahlAb = (wert: unknown, ab: number): boolean => Number.isInteger(wert) && (wert as number) >= ab;

export function pruefeSymbolheld(r: Symbolregeln, h: Symbolheld): string[] {
  const fehler: string[] = [];
  const wer = `Held "${h.name ?? h.id}"`;
  for (const feld of ["id", "name", "spezies", "laufbahn"] as const) if (!h[feld]) fehler.push(`${wer}: ${feld} fehlt.`);
  for (const id of Object.keys(r.eigenschaften)) if (!istZahlAb(h.eigenschaften?.[id], 1)) fehler.push(`${wer}: Eigenschaft "${id}" fehlt oder ist kleiner als 1.`);
  for (const id of Object.keys(h.eigenschaften ?? {})) if (!r.eigenschaften[id]) fehler.push(`${wer}: unbekannte Eigenschaft "${id}".`);
  for (const [id, rang] of Object.entries(h.fertigkeiten ?? {})) {
    if (!r.fertigkeiten[id]) fehler.push(`${wer}: unbekannte Fertigkeit "${id}".`);
    if (!istZahlAb(rang, 0)) fehler.push(`${wer}: Rang in "${id}" muss eine ganze Zahl ab 0 sein.`);
  }
  for (const feld of ["absorption", "credits"] as const) if (!istZahlAb(h[feld], 0)) fehler.push(`${wer}: ${feld} muss eine ganze Zahl ab 0 sein.`);
  for (const feld of ["wundenlimit", "erschoepfungslimit"] as const) if (!istZahlAb(h[feld], 1)) fehler.push(`${wer}: ${feld} muss eine ganze Zahl ab 1 sein.`);
  for (const w of h.waffen ?? []) {
    if (!r.fertigkeiten[w.fertigkeit]) fehler.push(`${wer}, Waffe "${w.name}": unbekannte Fertigkeit "${w.fertigkeit}".`);
    if (r.reichweiten && !r.reichweiten.includes(w.reichweite)) fehler.push(`${wer}, Waffe "${w.name}": unbekannte Reichweite "${w.reichweite}".`);
    if (!istZahlAb(w.schaden, 0)) fehler.push(`${wer}, Waffe "${w.name}": Schaden muss eine ganze Zahl ab 0 sein.`);
  }
  for (const g of h.ausruestung ?? []) if (!g.name || !istZahlAb(g.anzahl, 1)) fehler.push(`${wer}: Gegenstand "${g.name}" braucht Namen und Anzahl ab 1.`);
  return fehler;
}

/** Die Würfel, die der Held für eine Fertigkeit mitbringt: Eigenschaft und Rang, der kleinere Wert aufgewertet. */
export function fertigkeitspool(r: Symbolregeln, h: Pick<Symbolheld, "eigenschaften" | "fertigkeiten">, fertigkeit: string): Pool {
  const f = r.fertigkeiten[fertigkeit];
  if (!f) throw new Error(`Unbekannte Fertigkeit: "${fertigkeit}"`);
  const eigenschaft = h.eigenschaften[f.eigenschaft];
  if (eigenschaft === undefined) throw new Error(`Eigenschaft "${f.eigenschaft}" fehlt für die Fertigkeit "${fertigkeit}".`);
  return grundpool(r, r.grundwuerfel, eigenschaft, h.fertigkeiten[fertigkeit] ?? 0);
}

/** Die schlechten Würfel, die ein Gegenspieler mit seiner Fertigkeit in eine vergleichende Probe legt. */
export function gegenpool(r: Symbolregeln, gegner: Pick<Symbolheld, "eigenschaften" | "fertigkeiten">, fertigkeit: string): Pool {
  const f = r.fertigkeiten[fertigkeit];
  if (!f) throw new Error(`Unbekannte Fertigkeit: "${fertigkeit}"`);
  if (!r.schwierigkeiten) throw new Error("Die Regeln nennen keinen Würfel für die Gegenseite.");
  const eigenschaft = gegner.eigenschaften[f.eigenschaft];
  if (eigenschaft === undefined) throw new Error(`Eigenschaft "${f.eigenschaft}" fehlt für die Fertigkeit "${fertigkeit}".`);
  return grundpool(r, r.schwierigkeiten.wuerfel, eigenschaft, gegner.fertigkeiten[fertigkeit] ?? 0);
}

/**
 * Der ganze Pool einer Probe: die Würfel des Helden, dazu ein Schwierigkeitsgrad (Name) oder die Würfel eines
 * Gegenspielers, und was die Umstände sonst hineinlegen.
 */
export function probenpool(r: Symbolregeln, h: Pick<Symbolheld, "eigenschaften" | "fertigkeiten">, fertigkeit: string, gegen: string | Pool, umstaende: Pool = {}): Pool {
  return vereine(fertigkeitspool(r, h, fertigkeit), typeof gegen === "string" ? schwierigkeit(r, gegen) : gegen, umstaende);
}

/** Was ein Spiel mit Symbolwürfeln zusätzlich zum Abenteuer braucht: die Regeln und die Helden, aus denen die Spieler wählen. */
export interface Symbolspiel {
  regeln: Symbolregeln;
  helden: Symbolheld[];
}

let geladen: Symbolspiel | undefined;

export function setzeSymbolspiel(s: Symbolspiel): void {
  geladen = s;
}

export function symbolspiel(): Symbolspiel {
  if (!geladen) throw new Error("Es sind keine Regeln mit Symbolwürfeln geladen (setzeSymbolspiel).");
  return geladen;
}

/** Ein Held im laufenden Spiel: die Vorlage und was er gerade einstecken musste. */
export interface Symbolstand {
  held: Symbolheld;
  wunden: number;
  erschoepfung: number;
  /** Zahl der ungeheilten kritischen Verletzungen. */
  kritisch?: number;
  /** Eine kritische Verletzung hat den Helden außer Gefecht gesetzt. */
  kampfunfaehig?: boolean;
}

/** Außer Gefecht ist, wer mehr Wunden oder Erschöpfung hat, als sein Limit erlaubt. */
export function ausserGefecht(s: Symbolstand): boolean {
  return !!s.kampfunfaehig || s.wunden > s.held.wundenlimit || s.erschoepfung > s.held.erschoepfungslimit;
}

/** Ein Würfel eines Pools für die Anzeige. */
export interface Poolwuerfel {
  name: string;
  farbe?: string;
  anzahl: number;
}

export function poolwuerfel(r: Symbolregeln, pool: Pool): Poolwuerfel[] {
  return Object.entries(pool)
    .filter(([, n]) => n > 0)
    .map(([id, anzahl]) => ({ name: r.wuerfel[id]?.name ?? id, farbe: r.wuerfel[id]?.farbe, anzahl }));
}

/** Der Heldenbogen, wie das Handy ihn zeigt: Namen statt Kennungen, zu jeder Fertigkeit die Würfel. */
export interface Symbolbogen {
  spezies: string;
  laufbahn: string;
  absorption: number;
  wunden: { aktuell: number; max: number };
  erschoepfung: { aktuell: number; max: number };
  kritisch: number;
  eigenschaften: { name: string; wert: number }[];
  fertigkeiten: { id: string; name: string; eigenschaft: string; rang: number; kampf: boolean; wuerfel: Poolwuerfel[] }[];
  waffen: Symbolwaffe[];
  ausruestung: Symbolgegenstand[];
  credits: number;
  besonderheiten: { name: string; text: string }[];
}

export function symbolbogen(r: Symbolregeln, s: Symbolstand): Symbolbogen {
  const h = s.held;
  return {
    spezies: h.spezies,
    laufbahn: h.laufbahn,
    absorption: h.absorption,
    wunden: { aktuell: s.wunden, max: h.wundenlimit },
    erschoepfung: { aktuell: s.erschoepfung, max: h.erschoepfungslimit },
    kritisch: s.kritisch ?? 0,
    eigenschaften: Object.entries(r.eigenschaften).map(([id, name]) => ({ name, wert: h.eigenschaften[id] ?? 0 })),
    fertigkeiten: Object.entries(r.fertigkeiten).map(([id, f]) => ({
      id,
      name: f.name,
      eigenschaft: r.eigenschaften[f.eigenschaft] ?? f.eigenschaft,
      rang: h.fertigkeiten[id] ?? 0,
      kampf: !!f.kampf,
      wuerfel: poolwuerfel(r, fertigkeitspool(r, h, id)),
    })),
    waffen: h.waffen,
    ausruestung: h.ausruestung,
    credits: h.credits,
    besonderheiten: h.besonderheiten ?? [],
  };
}
