import type { Figur, Gegenstand, Waffe } from "../modell.js";
import { regelwerk } from "./regelwerk.js";

/** 5 Silbertaler wiegen eine Unze, eine Unze sind 25 g ("Das Buch der Regeln" S. 32). */
const SILBERTALER_JE_UNZE = 5;
export const KILO_JE_UNZE = 0.025;
/** Eigene Festlegungen, das Regelbuch nennt keine Zahlen: ab wann ein Stück beide Hände braucht, was "deutlich" über der Tragkraft ist und was niemand hebt. */
const BEIDHAENDIG_AB = 200;
const DEUTLICH = 1.5;
const ZU_SCHWER = 3;

/**
 * Gewicht nach der lokalen Liste, in Unzen. Es zählt das Grundwort: "Kleine Handsäge" findet "Säge",
 * "Schlüssel zur Truhe" findet nicht "Truhe". Die längste passende Bezeichnung gewinnt.
 */
export function gewichtNachListe(name: string): number | undefined {
  const liste = Object.entries(regelwerk().gewichte ?? {});
  const klein = name.toLowerCase().trim();
  const genau = liste.find(([n]) => n.toLowerCase() === klein);
  if (genau) return genau[1];
  const grundwort = klein.split(/[,(]| (?:zur|zum|für|von|vom|aus|mit|des|der|im|in|am|an|auf|voll|voller) /)[0]!.trim();
  return liste.filter(([n]) => grundwort.endsWith(n.toLowerCase())).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
}

/** Auch eine Rüstung außerhalb der Liste, sobald ihr Schutz eingetragen ist: Getragen belegt sie keine Hand. */
const istRuestung = (g: Pick<Gegenstand, "name" | "ruestungsschutz">) => !!g.ruestungsschutz || regelwerk().ruestungen.some((r) => r.name === g.name);

/** Eigene Festlegung: Eine Rüstung ohne bekanntes Gewicht wiegt so viel wie die der Liste mit gleichem Schutz, sonst wie die nächstschwächere. */
function gewichtNachSchutz(schutz: number | undefined): number | undefined {
  if (!schutz) return undefined;
  const passend = regelwerk()
    .ruestungen.filter((r) => r.ruestungsschutz <= schutz && gewichtNachListe(r.name) !== undefined)
    .sort((a, b) => b.ruestungsschutz - a.ruestungsschutz)[0];
  return passend && gewichtNachListe(passend.name);
}

export const stueckgewicht = (g: Pick<Gegenstand, "name" | "gewicht" | "ruestungsschutz">): number | undefined =>
  g.gewicht ?? gewichtNachListe(g.name) ?? gewichtNachSchutz(g.ruestungsschutz);

/** Braucht das Tragen beide Hände? Wer so etwas trägt, kann nicht kämpfen. */
export const istSperrig = (g: Gegenstand): boolean => g.sperrig ?? (!istRuestung(g) && (stueckgewicht(g) ?? 0) >= BEIDHAENDIG_AB);

export interface Last {
  /** Mitgeführte Last und Tragkraft in Unzen. */
  unzen: number;
  tragkraft: number;
  stufe: "frei" | "beladen" | "ueberladen" | "zu_schwer";
  /** Was der Held gerade in beiden Händen hält, auch zusammen mit anderen. */
  haende: string[];
}

/** Tragkraft ist Körperkraft mal 100 ("Das Buch der Regeln" S. 32). Gemeinsam Getragenes zählt anteilig; ohne bekanntes Gewicht zählt ein Stück nicht. */
export function lastVon(figur: Figur, gruppe: readonly Figur[] = [figur]): Last {
  const anteil = (g: Gegenstand) => ((stueckgewicht(g) ?? 0) * g.anzahl) / (1 + (g.mit?.length ?? 0));
  const angefasst = gruppe.flatMap((f) => (f.id === figur.id ? [] : f.inventar.filter((g) => g.mit?.includes(figur.id))));
  const unzen =
    figur.waffen.reduce((s, w: Waffe) => s + (gewichtNachListe(w.name) ?? 0), 0) +
    [...figur.inventar, ...angefasst].reduce((s, g) => s + anteil(g), 0) +
    figur.silbertaler / SILBERTALER_JE_UNZE;
  const tragkraft = figur.eigenschaften.koerperkraft * 100;
  const voll = unzen / tragkraft;
  return {
    unzen: Math.round(unzen),
    tragkraft,
    stufe: voll > ZU_SCHWER ? "zu_schwer" : voll > DEUTLICH ? "ueberladen" : voll > 1 ? "beladen" : "frei",
    haende: [...figur.inventar.filter(istSperrig), ...angefasst].map((g) => g.name),
  };
}

/** Was die Last bedeutet, für Spieler und Spielleiter gleich formuliert. */
export function lastfolgen(l: Last): string[] {
  return [
    ...(l.haende.length ? [`Beide Hände voll (${l.haende.join(", ")}): kein Kampf, solange das nicht abgesetzt ist.`] : []),
    ...(l.stufe !== "frei" ? ["Zu schwer beladen: Rennen und Springen gehen nicht."] : []),
    ...(l.stufe === "ueberladen" || l.stufe === "zu_schwer" ? ["Nach je vier Spielrunden muss eine Spielrunde verschnauft werden."] : []),
  ];
}
