import type { Figur, Gegenstand } from "../modell.js";
import { regelwerk } from "./regelwerk.js";

export const istSchild = (name: string) => name === regelwerk().schild.name || /schild$/i.test(name);

/** Klingt nach Körperrüstung; ein Schild zählt eigens. */
export const klingtNachRuestung = (text: string) => /harnisch|rüstung(?!sschutz)|kettenhemd|waffenrock|panzer|helm/i.test(text);

const listenwert = (g: Pick<Gegenstand, "name">) => regelwerk().ruestungen.find((x) => x.name.toLowerCase() === g.name.toLowerCase());

/** Steht die Rüstung in der Liste, gelten deren Werte, sonst der eingetragene. */
export const schutzwert = (g: Pick<Gegenstand, "name" | "ruestungsschutz">): number | undefined => listenwert(g)?.ruestungsschutz ?? g.ruestungsschutz;

/** Darf und kann dieser Heldentyp die Rüstung tragen? */
export const darfTragen = (heldentyp: Figur["heldentyp"], g: Pick<Gegenstand, "name" | "ruestungsschutz">): boolean =>
  (schutzwert(g) ?? 0) <= regelwerk().heldentypen[heldentyp].maxRuestungsschutz && (!listenwert(g)?.nurKrieger || heldentyp === "krieger");

/**
 * Rüstungsschutz aus dem, was der Held bei sich hat: die beste Rüstung, die sein Heldentyp tragen darf,
 * dazu höchstens ein Schild. Rüstungen außerhalb der Rüstungsliste zählen nur mit eingetragenem Wert.
 */
export function schutzAusInventar(figur: Pick<Figur, "heldentyp" | "inventar">): number {
  const { schild } = regelwerk();
  const werte = figur.inventar.flatMap((g) => (!istSchild(g.name) && darfTragen(figur.heldentyp, g) ? [schutzwert(g) ?? 0] : []));
  return Math.max(0, ...werte) + (figur.inventar.some((g) => istSchild(g.name)) ? schild.ruestungsschutzBonus : 0);
}
