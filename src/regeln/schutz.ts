import type { Figur } from "../modell.js";
import { regelwerk } from "./regelwerk.js";

export const istSchild = (name: string) => name === regelwerk().schild.name || /schild$/i.test(name);

/**
 * Rüstungsschutz aus dem, was der Held bei sich hat: die beste Rüstung, die sein Heldentyp tragen darf,
 * dazu höchstens ein Schild. Rüstungen, die nicht in der Rüstungsliste stehen, zählen nicht.
 */
export function schutzAusInventar(figur: Pick<Figur, "heldentyp" | "inventar">): number {
  const { ruestungen, schild, heldentypen } = regelwerk();
  const max = heldentypen[figur.heldentyp].maxRuestungsschutz;
  const werte = figur.inventar.flatMap((g) => {
    const r = ruestungen.find((x) => x.name === g.name);
    return r && r.ruestungsschutz <= max && (!r.nurKrieger || figur.heldentyp === "krieger") ? [r.ruestungsschutz] : [];
  });
  return Math.max(0, ...werte) + (figur.inventar.some((g) => istSchild(g.name)) ? schild.ruestungsschutzBonus : 0);
}
