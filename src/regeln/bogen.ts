import type { Figur } from "../modell.js";
import { zauberVon } from "./regelwerk.js";
import { istSchild } from "./schutz.js";

/** Kurze Hinweise unter dem Heldenbogen: Was darf mein Held mit dem, was dort steht? */
export function bogenhinweise(figur: Figur): { waffen: string[]; gepaeck: string[]; zauber: string[] } {
  const waffen: string[] = [];
  if (figur.waffen.length) waffen.push("Mit jeder dieser Waffen kannst du angreifen. Sag einfach an, welche du nimmst.");
  if (figur.waffen.some((w) => w.attacke || w.parade)) {
    waffen.push("AT und PA hinter einer Waffe ändern deine Attacke und Parade, solange du sie benutzt. Das steht dann auch auf der Würfelkarte.");
  }
  return {
    waffen,
    gepaeck: figur.inventar.some((g) => istSchild(g.name))
      ? ["Ein Schild schützt dich von selbst, über deinen Rüstungsschutz. Zum Angreifen brauchst du eine Waffe."]
      : [],
    zauber: zauberVon(figur.heldentyp).length
      ? [figur.astralenergie?.aktuell === 0
          ? "Deine Astralenergie ist aufgebraucht. Sie kommt erst nach dem Abenteuer zurück, bis dahin kannst du nicht zaubern."
          : "Du darfst jederzeit von dir aus zaubern, auch außerhalb von Kämpfen: Sag dem Spielleiter Formel und Ziel an."]
      : [],
  };
}
