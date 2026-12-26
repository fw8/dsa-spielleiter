/**
 * Die Regeldaten des Spiels: Waffen, Rüstungen, Startwerte der Heldentypen, Zauber.
 *
 * Sie stammen aus dem Regelbuch und sind urheberrechtlich geschützt. Im Repo steht
 * deshalb nur ihr Format; die Werte liegen lokal in einer Datei (siehe README) und
 * werden beim Start geladen. Der Server reicht sie an die Oberfläche weiter.
 */
import { EIGENSCHAFTEN, HELDENTYPEN, type Eigenschaft, type Heldentyp, type Waffe } from "../modell.js";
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

export interface RuestungsDaten {
  name: string;
  ruestungsschutz: number;
  preis: Preis;
  nurKrieger?: boolean;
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

export interface ZauberDaten {
  id: string;
  nummer: number;
  formel: string;
  wirkung: string;
  kosten: string;
  reichweite: string;
  dauer: string;
  nurMagier: boolean;
}

export interface Regelwerk {
  /** Woher die Werte stammen. */
  quelle: string;
  waffen: WaffenDaten[];
  ruestungen: RuestungsDaten[];
  schild: SchildDaten;
  heldentypen: Record<Heldentyp, HeldentypDaten>;
  zauber: ZauberDaten[];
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
  for (const x of r.ruestungen) zahl(x.ruestungsschutz, `Rüstung ${x.name}`);
  zahl(r.schild.ruestungsschutzBonus, "Schild");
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
