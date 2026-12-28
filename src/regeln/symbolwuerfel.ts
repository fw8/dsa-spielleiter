/**
 * Symbolwürfel: Würfel, deren Seiten keine Augen tragen, sondern Symbole, die sich paarweise aufheben.
 * Eine Probe ist ein Pool aus guten und schlechten Würfeln; das Ergebnis hat zwei Achsen (gelungen oder nicht,
 * dazu günstige oder ungünstige Begleitumstände).
 *
 * Hier steht nur die Mechanik. Welche Würfel es gibt und was auf ihren Seiten steht, kommt aus einer lokalen
 * Datei (Format `Wuerfelsatz`, Beispiel mit erfundenen Würfeln in `beispiele/symbolregeln.beispiel.json`).
 * Gewürfelt wird vom Server; die Runde tippt hier keine Ergebnisse ein.
 */

export const WUERFELSYMBOLE = ["erfolg", "fehlschlag", "vorteil", "bedrohung", "triumph", "verzweiflung", "hell", "dunkel"] as const;
export type Wuerfelsymbol = (typeof WUERFELSYMBOLE)[number];

/** Was auf einer Seite steht; eine leere Seite ist `[]`. */
export type Seite = Wuerfelsymbol[];

export interface Symbolwuerfel {
  name: string;
  /** Für die Anzeige, z. B. "gruen". */
  farbe?: string;
  seiten: Seite[];
  /** ID des Würfels, der beim Aufwerten an seine Stelle tritt. */
  aufgewertet?: string;
}

export interface Wuerfelsatz {
  quelle: string;
  wuerfel: Record<string, Symbolwuerfel>;
  /** Schwierigkeitsgrade: Name und Zahl der Würfel, die sie in den Pool legen. */
  schwierigkeiten?: { wuerfel: string; stufen: Record<string, number> };
}

/** Würfel-ID und Anzahl. */
export type Pool = Record<string, number>;

export interface GeworfenerWuerfel {
  wuerfel: string;
  /** Nummer der Seite ab 1, wie in der Tabelle des Regelbuchs. */
  seite: number;
  symbole: Seite;
}

/** Ausgewerteter Wurf: Was nach dem Aufheben übrig ist. Von jedem Paar ist höchstens eine Seite größer als null. */
export interface Poolergebnis {
  gelungen: boolean;
  erfolge: number;
  fehlschlaege: number;
  vorteile: number;
  bedrohungen: number;
  /** Triumph und Verzweiflung heben einander nicht auf und bleiben beide stehen. */
  triumphe: number;
  verzweiflungen: number;
  hell: number;
  dunkel: number;
}

/** Zufallszahl von 1 bis `seiten`, wie `zufall` in `Spiel`. */
export type Zufall = (seiten: number) => number;
const ECHTER_ZUFALL: Zufall = (seiten) => 1 + Math.floor(Math.random() * seiten);

export function pruefeWuerfelsatz(s: Wuerfelsatz): string[] {
  const fehler: string[] = [];
  const ids = Object.keys(s.wuerfel ?? {});
  if (!ids.length) fehler.push("Keine Würfel angegeben.");
  for (const id of ids) {
    const w = s.wuerfel[id]!;
    if (!w.name) fehler.push(`Würfel "${id}": Name fehlt.`);
    if (!Array.isArray(w.seiten) || w.seiten.length < 2) fehler.push(`Würfel "${id}": braucht mindestens zwei Seiten.`);
    for (const [i, seite] of (w.seiten ?? []).entries()) {
      if (!Array.isArray(seite)) fehler.push(`Würfel "${id}", Seite ${i + 1}: muss eine Liste von Symbolen sein (leer: []).`);
      else for (const sym of seite) if (!WUERFELSYMBOLE.includes(sym)) fehler.push(`Würfel "${id}", Seite ${i + 1}: unbekanntes Symbol "${sym}".`);
    }
    if (w.aufgewertet !== undefined && !s.wuerfel[w.aufgewertet]) fehler.push(`Würfel "${id}": aufgewertet zu unbekanntem Würfel "${w.aufgewertet}".`);
    if (w.aufgewertet === id) fehler.push(`Würfel "${id}": kann nicht zu sich selbst aufgewertet werden.`);
  }
  if (s.schwierigkeiten) {
    if (!s.wuerfel[s.schwierigkeiten.wuerfel]) fehler.push(`Schwierigkeiten: unbekannter Würfel "${s.schwierigkeiten.wuerfel}".`);
    for (const [name, n] of Object.entries(s.schwierigkeiten.stufen)) {
      if (!Number.isInteger(n) || n < 0) fehler.push(`Schwierigkeit "${name}": Anzahl muss eine ganze Zahl ab 0 sein.`);
    }
  }
  return fehler;
}

function wuerfelVon(s: Wuerfelsatz, id: string): Symbolwuerfel {
  const w = s.wuerfel[id];
  if (!w) throw new Error(`Unbekannter Würfel: "${id}"`);
  return w;
}

function pruefePool(s: Wuerfelsatz, pool: Pool): [string, number][] {
  return Object.entries(pool).map(([id, n]) => {
    wuerfelVon(s, id);
    if (!Number.isInteger(n) || n < 0) throw new Error(`Ungültige Anzahl für Würfel "${id}": ${n}`);
    return [id, n] as [string, number];
  });
}

/** Legt zwei Pools zusammen, etwa die Würfel des Helden und die der Schwierigkeit. */
export function vereine(...pools: Pool[]): Pool {
  const summe: Pool = {};
  for (const p of pools) for (const [id, n] of Object.entries(p)) summe[id] = (summe[id] ?? 0) + n;
  return summe;
}

/**
 * Grundpool aus zwei Werten (Eigenschaft und Fertigkeitsrang): so viele Würfel wie der größere Wert, davon so viele
 * aufgewertet wie der kleinere. Für die Gegenseite einer vergleichenden Probe dieselbe Rechnung mit deren Würfel.
 */
export function grundpool(s: Wuerfelsatz, wuerfel: string, a: number, b: number): Pool {
  for (const wert of [a, b]) if (!Number.isInteger(wert) || wert < 0) throw new Error(`Ungültiger Wert für den Grundpool: ${wert}`);
  return werteAuf(s, { [wuerfel]: Math.max(a, b) }, wuerfel, Math.min(a, b));
}

/** Der Pool, den ein Schwierigkeitsgrad beisteuert. */
export function schwierigkeit(s: Wuerfelsatz, stufe: string): Pool {
  const anzahl = s.schwierigkeiten?.stufen[stufe];
  if (!s.schwierigkeiten || anzahl === undefined) throw new Error(`Unbekannte Schwierigkeit: "${stufe}"`);
  return { [s.schwierigkeiten.wuerfel]: anzahl };
}

/**
 * Wertet Würfel der Art `wuerfel` auf. Ist keiner mehr da, legt eine Aufwertung einen neuen dazu, den die nächste
 * dann aufwertet.
 */
export function werteAuf(s: Wuerfelsatz, pool: Pool, wuerfel: string, anzahl = 1): Pool {
  const ziel = wuerfelVon(s, wuerfel).aufgewertet;
  if (!ziel) throw new Error(`Würfel "${wuerfel}" lässt sich nicht aufwerten.`);
  if (!Number.isInteger(anzahl) || anzahl < 0) throw new Error(`Ungültige Zahl von Aufwertungen: ${anzahl}`);
  const neu = { ...pool };
  for (let i = 0; i < anzahl; i++) {
    if ((neu[wuerfel] ?? 0) > 0) {
      neu[wuerfel]!--;
      neu[ziel] = (neu[ziel] ?? 0) + 1;
    } else neu[wuerfel] = 1;
  }
  return neu;
}

/** Wertet aufgewertete Würfel wieder zu `wuerfel` ab. Was darüber hinausgeht, verfällt. */
export function werteAb(s: Wuerfelsatz, pool: Pool, wuerfel: string, anzahl = 1): Pool {
  const von = wuerfelVon(s, wuerfel).aufgewertet;
  if (!von) throw new Error(`Zu Würfel "${wuerfel}" gibt es keinen aufgewerteten.`);
  if (!Number.isInteger(anzahl) || anzahl < 0) throw new Error(`Ungültige Zahl von Abwertungen: ${anzahl}`);
  const n = Math.min(anzahl, pool[von] ?? 0);
  return n ? { ...pool, [von]: pool[von]! - n, [wuerfel]: (pool[wuerfel] ?? 0) + n } : { ...pool };
}

export function wuerfle(s: Wuerfelsatz, pool: Pool, zufall: Zufall = ECHTER_ZUFALL): GeworfenerWuerfel[] {
  const wurf: GeworfenerWuerfel[] = [];
  for (const [id, n] of pruefePool(s, pool)) {
    const { seiten } = wuerfelVon(s, id);
    for (let i = 0; i < n; i++) {
      const seite = zufall(seiten.length);
      const symbole = seiten[seite - 1];
      if (!symbole) throw new Error(`Würfel "${id}" hat keine Seite ${seite}.`);
      wurf.push({ wuerfel: id, seite, symbole });
    }
  }
  return wurf;
}

/**
 * Rechnet die Symbole gegeneinander auf: Fehlschlag hebt Erfolg auf, Bedrohung hebt Vorteil auf. Ein Triumph zählt
 * zusätzlich als Erfolg, eine Verzweiflung zusätzlich als Fehlschlag. Gelungen ist die Probe mit mindestens einem
 * übrigen Erfolg.
 */
export function werteAus(wurf: readonly Pick<GeworfenerWuerfel, "symbole">[]): Poolergebnis {
  const z = Object.fromEntries(WUERFELSYMBOLE.map((s) => [s, 0])) as Record<Wuerfelsymbol, number>;
  for (const w of wurf) for (const sym of w.symbole) z[sym]++;
  const erfolge = z.erfolg + z.triumph - z.fehlschlag - z.verzweiflung;
  const vorteile = z.vorteil - z.bedrohung;
  return {
    gelungen: erfolge > 0,
    erfolge: Math.max(erfolge, 0),
    fehlschlaege: Math.max(-erfolge, 0),
    vorteile: Math.max(vorteile, 0),
    bedrohungen: Math.max(-vorteile, 0),
    triumphe: z.triumph,
    verzweiflungen: z.verzweiflung,
    hell: z.hell,
    dunkel: z.dunkel,
  };
}

/** Wie wahrscheinlich die Probe mit diesem Pool gelingt, genau gerechnet. */
export function erfolgschance(s: Wuerfelsatz, pool: Pool): number {
  let verteilung = new Map([[0, 1]]);
  for (const [id, n] of pruefePool(s, pool)) {
    const { seiten } = wuerfelVon(s, id);
    const netto = seiten.map((seite) => werteAus([{ symbole: seite }])).map((e) => e.erfolge - e.fehlschlaege);
    for (let i = 0; i < n; i++) {
      const naechste = new Map<number, number>();
      for (const [summe, p] of verteilung) for (const d of netto) naechste.set(summe + d, (naechste.get(summe + d) ?? 0) + p / netto.length);
      verteilung = naechste;
    }
  }
  let chance = 0;
  for (const [summe, p] of verteilung) if (summe > 0) chance += p;
  return chance;
}

const mal = (n: number, einzahl: string, mehrzahl: string): string => `${n} ${n === 1 ? einzahl : mehrzahl}`;

/** Der Pool in Worten, z. B. "2 Begabungswürfel, 1 Schwierigkeitswürfel". */
export function poolzeile(s: Wuerfelsatz, pool: Pool): string {
  const teile = pruefePool(s, pool)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => `${n} ${wuerfelVon(s, id).name}`);
  return teile.join(", ") || "keine Würfel";
}

/** Das Ergebnis in Worten, so wie es im Verlauf steht und an den Spielleiter geht. */
export function ergebniszeile(e: Poolergebnis): string {
  const teile = [e.gelungen ? `Gelungen mit ${mal(e.erfolge, "Erfolg", "Erfolgen")}` : e.fehlschlaege ? `Misslungen mit ${mal(e.fehlschlaege, "Fehlschlag", "Fehlschlägen")}` : "Misslungen"];
  if (e.vorteile) teile.push(mal(e.vorteile, "Vorteil", "Vorteile"));
  if (e.bedrohungen) teile.push(mal(e.bedrohungen, "Bedrohung", "Bedrohungen"));
  if (e.triumphe) teile.push(mal(e.triumphe, "Triumph", "Triumphe"));
  if (e.verzweiflungen) teile.push(mal(e.verzweiflungen, "Verzweiflung", "Verzweiflungen"));
  if (e.hell) teile.push(mal(e.hell, "heller Machtpunkt", "helle Machtpunkte"));
  if (e.dunkel) teile.push(mal(e.dunkel, "dunkler Machtpunkt", "dunkle Machtpunkte"));
  return `${teile.join(", ")}.`;
}
