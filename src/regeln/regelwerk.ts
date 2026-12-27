/**
 * Die Regeldaten des Spiels: Waffen, Rüstungen, Startwerte der Heldentypen, Zauber.
 *
 * Sie stammen aus dem Regelbuch und sind urheberrechtlich geschützt. Im Repo steht
 * deshalb nur ihr Format; die Werte liegen lokal in einer Datei (siehe README) und
 * werden beim Start geladen. Der Server reicht sie an die Oberfläche weiter.
 */
import { EIGENSCHAFTEN, HELDENTYPEN, type Eigenschaft, type Heldentyp, type Waffe } from "../modell.js";
import { rechne } from "./formel.js";
import { parseWurf } from "./wuerfel.js";

export interface Preis {
  betrag: number;
  einheit: "heller" | "silbertaler" | "dukaten";
}

export interface WaffenDaten {
  name: string;
  /** Trefferpunkte-Notation, z. B. "1W6+4". */
  trefferpunkte: string;
  /** Ohne Preis ist die Waffe nicht käuflich. */
  preis?: Preis;
}

export const ENTFERNUNGEN = ["sehr nah", "nah", "mittel", "weit", "sehr weit"] as const;
export type Entfernung = (typeof ENTFERNUNGEN)[number];
export const ZIELGROESSEN = ["sehr klein", "klein", "mittel", "groß", "sehr groß"] as const;
export type Zielgroesse = (typeof ZIELGROESSEN)[number];

export interface FernwaffenDaten {
  name: string;
  trefferpunkte: string;
  preis?: Preis;
  /** Nur bei Schusswaffen; ohne Munition ist es eine Wurfwaffe. */
  munition?: { name: string; stueck: number; preis: Preis };
  /** Kampfrunden zum Einlegen und Spannen. */
  laden?: number;
  /** Zuschläge auf die Geschicklichkeitsprobe je Entfernung, in der Reihenfolge von ZIELGROESSEN; fehlt eine Entfernung, reicht die Waffe nicht so weit. */
  zuschlaege: Partial<Record<Entfernung, number[]>>;
}

export interface RuestungsDaten {
  name: string;
  ruestungsschutz: number;
  preis: Preis;
  nurKrieger?: boolean;
  /** Kleidung, die jeder Held von zu Hause mitbringt: kostenlos, und getragen, wenn er keine Rüstung kauft. */
  mitgebracht?: boolean;
}

export interface SchildDaten {
  name: string;
  ruestungsschutzBonus: number;
  preis: Preis;
}

export interface HeldentypDaten {
  voraussetzungen: Partial<Record<Eigenschaft, number>>;
  lebensenergie: number;
  astralenergie?: number;
  attacke: number;
  parade: number;
  /** Höchster erlaubter Rüstungsschutz der Rüstung (ohne Schild). */
  maxRuestungsschutz: number;
  /** Höchster erlaubter fester Trefferpunkte-Bonus der Waffe (W+x). */
  maxWaffenbonus?: number;
  /** Waffe, die dieser Heldentyp bei Spielbeginn ohne Kauf besitzt. */
  startwaffe?: Waffe;
  /** Waffen, die dieser Heldentyp nicht zusammen mit einem Schild führt. */
  nichtMitSchild?: string[];
  hinweis?: string;
}

/** Namen, die in den Formeln eines Zaubers vorkommen dürfen. */
export const ZAUBER_NAMEN = [
  "wurf", "gegenwurf", "menge", "stufe", "asp", ...EIGENSCHAFTEN,
  /** Mut und Monsterklasse des Opfers; bei Helden die Magie-Anfälligkeit statt der Monsterklasse. */
  "ziel_mut", "ziel_mk",
  "ziel_fehlende_le",
] as const;

/** Wie der Server einen Zauber auswertet. Formeln siehe `rechne`, Namen siehe `ZAUBER_NAMEN`. */
export interface ZauberRegel {
  /** Was der Spieler würfelt, z. B. "3W6"; "(stufe)W6" nimmt so viele Würfel wie die Stufe des Helden. */
  wurf?: string;
  /** Was der Server für das Opfer würfelt. */
  gegenwurf?: string;
  /** Vergleich; ohne ihn gelingt der Zauber immer. */
  gelingt?: string;
  /** Astralpunkte, aufgerundet. */
  kosten: string;
  /** Eine Zahl, die der Zaubernde vorher festlegt; `max` ist eine Formel. */
  menge?: { was: string; max?: string };
  /** Schadenspunkte am Ziel, ohne Rüstungsschutz. */
  schaden?: string;
  /** Geheilte Lebenspunkte des Ziels. */
  heilung?: string;
  /** Weitere Zahlen für den Spielleiter: Bezeichnung und Formel. */
  werte?: Record<string, string>;
  /** Was der Spielleiter danach selbst erledigen muss. */
  hinweis?: string;
}

export interface ZauberDaten {
  id: string;
  nummer: number;
  formel: string;
  wirkung: string;
  kosten: string;
  reichweite: string;
  dauer: string;
  nurMagier: boolean;
  /** Fehlt sie, entscheidet der Spielleiter mit den allgemeinen Werkzeugen. */
  regel?: ZauberRegel;
}

export interface Regelwerk {
  /** Woher die Werte stammen. */
  quelle: string;
  waffen: WaffenDaten[];
  ruestungen: RuestungsDaten[];
  schild: SchildDaten;
  heldentypen: Record<Heldentyp, HeldentypDaten>;
  zauber: ZauberDaten[];
  fernwaffen?: FernwaffenDaten[];
  /** Gewichte in Unzen nach Bezeichnung, für Waffen, Rüstungen und alles andere. */
  gewichte?: Record<string, number>;
}

let geladen: Regelwerk | undefined;

/** Das geladene Regelwerk. Ohne Regeldaten läuft weder Heldenerschaffung noch Spielleiter. */
export function regelwerk(): Regelwerk {
  if (!geladen) throw new Error("Es sind keine Regeldaten geladen (setzeRegelwerk).");
  return geladen;
}

export function setzeRegelwerk(r: Regelwerk): void {
  const fehler = pruefeRegelwerk(r);
  if (fehler.length) throw new Error(`Regeldaten unvollständig:\n- ${fehler.join("\n- ")}`);
  geladen = r;
}

/** Die Zauber, die ein Heldentyp beherrscht: Magier alle, Elfen alle außer den reinen Magierzaubern. */
export function zauberVon(typ: Heldentyp): ZauberDaten[] {
  if (typ !== "magier" && typ !== "elf") return [];
  return regelwerk().zauber.filter((z) => typ === "magier" || !z.nurMagier);
}

const formelnVon = (r: ZauberRegel): string[] =>
  [r.kosten, r.gelingt, r.schaden, r.heilung, r.menge?.max, ...Object.values(r.werte ?? {})].filter((f) => f !== undefined);

/** Braucht der Zauber ein Ziel mit Werten? */
export const brauchtZiel = (r: ZauberRegel): boolean =>
  r.schaden !== undefined || r.heilung !== undefined || formelnVon(r).some((f) => f.includes("ziel_"));

/** Listet, was an den Regeldaten fehlt oder nicht stimmen kann. */
export function pruefeRegelwerk(r: Regelwerk): string[] {
  const fehler: string[] = [];
  const zahl = (wert: unknown, was: string) => {
    if (typeof wert !== "number" || !Number.isFinite(wert)) fehler.push(`${was}: Zahl fehlt`);
  };
  const wurf = (notation: unknown, was: string) => {
    try {
      parseWurf(String(notation));
    } catch {
      fehler.push(`${was}: "${String(notation)}" ist keine Würfelnotation`);
    }
  };
  if (!Array.isArray(r?.waffen) || !Array.isArray(r?.ruestungen) || !r?.schild || !r?.heldentypen || !Array.isArray(r?.zauber)) {
    return ["Erwartet werden die Felder waffen, ruestungen, schild, heldentypen und zauber."];
  }
  for (const w of r.waffen) wurf(w.trefferpunkte, `Waffe ${w.name}`);
  for (const f of r.fernwaffen ?? []) {
    wurf(f.trefferpunkte, `Fernwaffe ${f.name}`);
    const zeilen = Object.entries(f.zuschlaege ?? {});
    if (!zeilen.length) fehler.push(`Fernwaffe ${f.name}: zuschlaege fehlen`);
    for (const [e, z] of zeilen) {
      if (!ENTFERNUNGEN.includes(e as Entfernung) || z.length !== ZIELGROESSEN.length || z.some((x) => !Number.isInteger(x))) {
        fehler.push(`Fernwaffe ${f.name}, "${e}": erwartet werden ${ZIELGROESSEN.length} ganze Zahlen zu einer der Entfernungen ${ENTFERNUNGEN.join(", ")}`);
      }
    }
  }
  for (const x of r.ruestungen) zahl(x.ruestungsschutz, `Rüstung ${x.name}`);
  if (r.ruestungen.filter((x) => x.mitgebracht).length > 1) fehler.push("Höchstens eine Rüstung darf mitgebracht sein.");
  zahl(r.schild.ruestungsschutzBonus, "Schild");
  for (const [name, g] of Object.entries(r.gewichte ?? {})) zahl(g, `Gewicht ${name}`);
  for (const z of r.zauber) {
    if (!z.regel) continue;
    const { wurf: w, gegenwurf, menge } = z.regel;
    if (w !== undefined) wurf(w.replace("(stufe)", "1"), `Zauber ${z.id}, wurf`);
    if (gegenwurf !== undefined) wurf(gegenwurf, `Zauber ${z.id}, gegenwurf`);
    if (z.regel.kosten === undefined) fehler.push(`Zauber ${z.id}: Formel für kosten fehlt`);
    // Probelauf mit den Namen, die dieser Zauber wirklich hat: ein Tippfehler fällt hier auf, nicht im Spiel.
    const fehlt = new Set([...(w ? [] : ["wurf"]), ...(gegenwurf ? [] : ["gegenwurf"]), ...(menge ? [] : ["menge"])]);
    const probe = Object.fromEntries(ZAUBER_NAMEN.filter((n) => !fehlt.has(n)).map((n) => [n, 1]));
    for (const f of formelnVon(z.regel)) {
      try {
        rechne(f, probe);
      } catch (e) {
        fehler.push(`Zauber ${z.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  for (const typ of HELDENTYPEN) {
    const d = r.heldentypen[typ];
    if (!d) {
      fehler.push(`Heldentyp ${typ} fehlt`);
      continue;
    }
    for (const feld of ["lebensenergie", "attacke", "parade", "maxRuestungsschutz"] as const) zahl(d[feld], `${typ}.${feld}`);
    for (const e of Object.keys(d.voraussetzungen ?? {})) {
      if (!EIGENSCHAFTEN.includes(e as Eigenschaft)) fehler.push(`${typ}: unbekannte Eigenschaft ${e}`);
    }
    if (d.startwaffe) wurf(d.startwaffe.trefferpunkte, `${typ}.startwaffe`);
  }
  return fehler;
}
