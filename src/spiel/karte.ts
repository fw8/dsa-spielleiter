/**
 * Karte und Kampfraster: welche Räume die Runde schon kennt, wo Türen liegen und
 * wer auf welchem Feld steht. Reine Funktionen über dem Grundriss des Abenteuers.
 *
 * Die Aufstellung dient nur der Anschauung. Regeln für Bewegung und Reichweite
 * sind nicht gegen das Regelbuch geprüft und deshalb nicht umgesetzt.
 */
import type { Abenteuer, Ausgang, Szene } from "../modell.js";

/** Ein Feld des Plans: x = Spalte ab 1, y = Zeile ab 1 (A), Norden oben. */
export interface Feld {
  x: number;
  y: number;
}

export interface KartenRaum {
  id: string;
  titel: string;
  rechtecke: { x: number; y: number; breite: number; hoehe: number }[];
  aktuell: boolean;
}

/** Eine Tür als Strecke auf einer Feldkante, in Rasterkoordinaten (0 = linker bzw. oberer Rand von Feld 1). */
export interface KartenTuer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  art: Ausgang["art"];
}

export interface Spielstein {
  id: string;
  name: string;
  art: "held" | "npc";
  x: number;
  y: number;
  /** Bewusstlos, tot oder besiegt. */
  besiegt: boolean;
}

/** Was eine Ansicht von der Karte sieht: nur Besuchtes, nur aufgestellte Figuren der aktuellen Szene. Es gibt immer genau einen aktuellen Raum. */
export interface KartenSicht {
  raeume: KartenRaum[];
  tueren: KartenTuer[];
  steine: Spielstein[];
}

const ZEILEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** "K7": Zeile K, Spalte 7. Nach Z geht es wie in Tabellen mit AA, AB weiter. */
export function feldName(f: Feld): string {
  const zeile = f.y - 1;
  const vorn = zeile >= 26 ? ZEILEN[Math.floor(zeile / 26) - 1] : "";
  return `${vorn ?? "?"}${ZEILEN[zeile % 26] ?? "?"}${f.x}`;
}

export function parseFeld(text: string): Feld {
  const m = /^\s*([A-Za-z]{1,2})\s*(\d{1,3})\s*$/.exec(text);
  if (!m?.[1]) throw new Error(`"${text}" ist kein Feld. Erwartet: Zeilenbuchstabe und Spalte, z. B. K7.`);
  const y = [...m[1].toUpperCase()].reduce((summe, z) => summe * 26 + ZEILEN.indexOf(z) + 1, 0);
  return { x: Number(m[2]), y };
}

export function felderVon(szene: Pick<Szene, "plan">): Feld[] {
  const felder = new Map<string, Feld>();
  for (const r of szene.plan ?? []) {
    for (let y = r.y; y < r.y + r.hoehe; y++) {
      for (let x = r.x; x < r.x + r.breite; x++) felder.set(`${x},${y}`, { x, y });
    }
  }
  return [...felder.values()];
}

export const gleich = (a: Feld, b: Feld) => a.x === b.x && a.y === b.y;
const abstand = (a: Feld, b: Feld) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) + (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) / 100;

/** Für den Spielleiter: die Felder einer Szene als Bereiche, z. B. "K7-M9". */
export function bereiche(szene: Pick<Szene, "plan">): string {
  return (szene.plan ?? [])
    .map((r) => {
      const von = feldName(r);
      const bis = feldName({ x: r.x + r.breite - 1, y: r.y + r.hoehe - 1 });
      return von === bis ? von : `${von}-${bis}`;
    })
    .join(", ");
}

/**
 * Das Feldpaar, an dem zwei Szenen aneinanderstoßen: `innen` liegt in `a`, `aussen` in `b`.
 * Stoßen sie auf mehreren Feldern aneinander, gilt das mittlere. Der Plan nennt die
 * genaue Lage der Türen nicht.
 */
export function uebergang(a: Pick<Szene, "plan">, b: Pick<Szene, "plan">): { innen: Feld; aussen: Feld } | undefined {
  const drueben = new Set(felderVon(b).map((f) => `${f.x},${f.y}`));
  const paare: { innen: Feld; aussen: Feld }[] = [];
  for (const innen of felderVon(a)) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
      const aussen = { x: innen.x + dx, y: innen.y + dy };
      if (drueben.has(`${aussen.x},${aussen.y}`)) paare.push({ innen, aussen });
    }
  }
  paare.sort((p, q) => p.innen.y - q.innen.y || p.innen.x - q.innen.x);
  return paare[Math.floor((paare.length - 1) / 2)];
}

/** Das freie Feld der Szene, das `ziel` am nächsten liegt. */
export function freiesFeld(szene: Pick<Szene, "plan">, belegt: Feld[], ziel?: Feld): Feld | undefined {
  const frei = felderVon(szene).filter((f) => !belegt.some((b) => gleich(b, f)));
  if (!ziel) return frei[0];
  return frei.sort((a, b) => abstand(a, ziel) - abstand(b, ziel))[0];
}

/**
 * Baut die Karte für die Runde. Gezeichnet wird nur, was die Helden betreten haben;
 * Türen nur von besuchten Räumen aus, verborgene erst nach ihrer Entdeckung.
 */
export function kartenSicht(
  abenteuer: Abenteuer,
  besucht: string[],
  entdeckt: string[],
  aktuelleSzeneId: string,
  steine: Spielstein[],
): KartenSicht | undefined {
  const bekannt = abenteuer.szenen.filter((s) => besucht.includes(s.id) && s.plan?.length);
  // In Orten ohne Grundriss (Stadt, Gasse) wird rein erzählt: dort erscheint gar keine Karte.
  if (!bekannt.some((s) => s.id === aktuelleSzeneId)) return undefined;
  const tueren = new Map<string, KartenTuer>();
  for (const szene of bekannt) {
    for (const ausgang of szene.ausgaenge) {
      const offenbar =
        !ausgang.verborgen ||
        entdeckt.includes(`${szene.id}>${ausgang.nach}`) ||
        entdeckt.includes(`${ausgang.nach}>${szene.id}`) ||
        besucht.includes(ausgang.nach);
      const ziel = abenteuer.szenen.find((s) => s.id === ausgang.nach);
      const u = offenbar && ziel && uebergang(szene, ziel);
      if (!u) continue;
      const { innen: i, aussen: a } = u;
      const tuer: KartenTuer =
        i.x !== a.x
          ? { x1: Math.max(i.x, a.x) - 1, y1: i.y - 1, x2: Math.max(i.x, a.x) - 1, y2: i.y, art: ausgang.art }
          : { x1: i.x - 1, y1: Math.max(i.y, a.y) - 1, x2: i.x, y2: Math.max(i.y, a.y) - 1, art: ausgang.art };
      tueren.set(`${tuer.x1},${tuer.y1},${tuer.x2},${tuer.y2}`, tuer);
    }
  }
  return {
    raeume: bekannt.map((s) => ({ id: s.id, titel: s.titel, rechtecke: s.plan!, aktuell: s.id === aktuelleSzeneId })),
    tueren: [...tueren.values()],
    steine,
  };
}
