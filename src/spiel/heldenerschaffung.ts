import { EIGENSCHAFTEN, type Eigenschaft, type Figur, type Gegenstand, type Heldentyp, type Waffe } from "../modell.js";
import { eigenschaftswert, erfuelltVoraussetzungen, startkapital } from "../regeln/helden.js";
import { regelwerk, type Preis } from "../regeln/regelwerk.js";
import { parseWurf } from "../regeln/wuerfel.js";

/** Was ein Spieler bei der Erschaffung eingibt; alle Würfe stammen von echten Würfeln. */
export interface HeldEingabe {
  name: string;
  heldentyp: Heldentyp;
  /** Je Eigenschaft ein W6-Wurf. */
  wuerfe: Record<Eigenschaft, number>;
  /** W6-Wurf für das Startkapital. */
  startkapitalWurf: number;
  waffe?: string;
  ruestung?: string;
  schild?: boolean;
}

/**
 * Baut aus den Würfen einen Helden der Stufe 1.
 * Preise in Silbertalern werden vom Startkapital abgezogen. Preise in Heller
 * oder Dukaten stehen in `offen`: die Umrechnung ist nicht hinterlegt.
 */
export function erschaffeHeld(id: string, spielerId: string, e: HeldEingabe): { figur: Figur; offen: string[] } {
  const name = e.name.trim();
  if (!name) throw new Error("Der Held braucht einen Namen.");
  const { waffen: WAFFEN, ruestungen: RUESTUNGEN, schild: SCHILD, heldentypen } = regelwerk();
  const daten = heldentypen[e.heldentyp];
  if (!daten) throw new Error(`Unbekannter Heldentyp: ${e.heldentyp}`);

  const eigenschaften = Object.fromEntries(
    EIGENSCHAFTEN.map((k) => [k, eigenschaftswert(e.wuerfe[k])]),
  ) as Record<Eigenschaft, number>;
  if (!erfuelltVoraussetzungen(e.heldentyp, eigenschaften)) {
    throw new Error(`Die Eigenschaften reichen nicht für den Heldentyp ${e.heldentyp}.`);
  }

  let silbertaler = startkapital(e.startkapitalWurf);
  const offen: string[] = [];
  const inventar: Gegenstand[] = [];
  const zahle = (was: string, preis: Preis | undefined) => {
    if (!preis) return;
    if (preis.einheit === "silbertaler") silbertaler -= preis.betrag;
    else offen.push(`${was}: ${preis.betrag} ${preis.einheit === "dukaten" ? "Dukaten" : "Heller"} von Hand abziehen`);
  };

  const waffen: Waffe[] = [];
  if (daten.startwaffe) waffen.push({ ...daten.startwaffe });
  if (e.waffe && e.waffe !== daten.startwaffe?.name) {
    const w = WAFFEN.find((x) => x.name === e.waffe);
    if (!w) throw new Error(`Unbekannte Waffe: ${e.waffe}`);
    if (!w.preis) throw new Error(`${w.name} ist nicht käuflich.`);
    if (daten.maxWaffenbonus !== undefined && parseWurf(w.trefferpunkte).bonus > daten.maxWaffenbonus) {
      throw new Error(`${w.name} ist für diesen Heldentyp zu schwer.`);
    }
    if (e.schild && daten.nichtMitSchild?.includes(w.name)) {
      throw new Error(`${w.name} führt dieser Heldentyp zweihändig, also ohne Schild.`);
    }
    waffen.push({ name: w.name, trefferpunkte: w.trefferpunkte });
    zahle(w.name, w.preis);
  }

  let ruestungsschutz = 0;
  // Ohne gekaufte Rüstung trägt der Held, was er von zu Hause mitbringt.
  const getragen = e.ruestung || RUESTUNGEN.find((x) => x.mitgebracht)?.name;
  if (getragen) {
    const r = RUESTUNGEN.find((x) => x.name === getragen);
    if (!r) throw new Error(`Unbekannte Rüstung: ${e.ruestung}`);
    if (r.nurKrieger && e.heldentyp !== "krieger") throw new Error(`${r.name} dürfen nur Krieger tragen.`);
    if (r.ruestungsschutz > daten.maxRuestungsschutz) {
      throw new Error(`${r.name} ist für diesen Heldentyp zu schwer.`);
    }
    ruestungsschutz = r.ruestungsschutz;
    inventar.push({ name: r.name, anzahl: 1, notiz: `Rüstungsschutz ${r.ruestungsschutz}` });
    if (!r.mitgebracht) zahle(r.name, r.preis);
  }
  if (e.schild) {
    ruestungsschutz += SCHILD.ruestungsschutzBonus;
    inventar.push({ name: SCHILD.name, anzahl: 1, notiz: `Rüstungsschutz +${SCHILD.ruestungsschutzBonus}` });
    zahle(SCHILD.name, SCHILD.preis);
  }
  if (silbertaler < 0) throw new Error(`Das Startkapital reicht nicht: es fehlen ${-silbertaler} Silbertaler.`);

  const figur: Figur = {
    id,
    spielerId,
    name,
    heldentyp: e.heldentyp,
    stufe: 1,
    abenteuerpunkte: 0,
    eigenschaften,
    attacke: daten.attacke,
    parade: daten.parade,
    ruestungsschutz,
    lebensenergie: { aktuell: daten.lebensenergie, max: daten.lebensenergie },
    ...(daten.astralenergie !== undefined
      ? { astralenergie: { aktuell: daten.astralenergie, max: daten.astralenergie } }
      : {}),
    waffen,
    inventar,
    silbertaler,
    waffengefecht: false,
  };
  return { figur, offen };
}
