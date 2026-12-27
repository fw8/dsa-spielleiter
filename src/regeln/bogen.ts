import type { Erinnerung, Figur } from "../modell.js";
import { zauberVon } from "./regelwerk.js";
import { istSchild } from "./schutz.js";

/** Eine Erinnerung in einer Zeile, für den Spielleiter. */
export const erinnerungszeile = (e: Erinnerung): string =>
  `[${e.abenteuer}${e.geheim ? ", geheim" : ""}] ${e.text}${e.lehre ? ` Lehre: ${e.lehre}` : ""}`;

/** Kurze Hinweise unter dem Heldenbogen: Was darf mein Held mit dem, was dort steht? */
export function bogenhinweise(figur: Figur): { waffen: string[]; gepaeck: string[]; zauber: string[] } {
  const waffen: string[] = [];
  if (figur.waffen.some((w) => w.nurFern)) {
    waffen.push("Zum Schießen würfelst du auf Geschicklichkeit; wie hoch du höchstens würfeln darfst, steht auf der Würfelkarte. Mit dem Bogen in der Hand kannst du nicht parieren. Spann ihn, bevor es ernst wird: Sag es einfach an. Ein genaues Ziel musst du nicht nennen, \"auf den, den ich frei vor mir habe\" genügt.");
  }
  if (figur.waffen.some((w) => !w.nurFern)) waffen.push(`Mit jeder ${figur.waffen.some((w) => w.nurFern) ? "deiner anderen" : "dieser"} Waffen kannst du angreifen. Sag einfach an, welche du nimmst.`);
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
          ? "Deine Astralenergie ist aufgebraucht. Bis sie zurückkommt, kannst du nicht zaubern: spätestens nach dem Abenteuer, nach einer Rast nur mit Hausregel."
          : "Du darfst jederzeit von dir aus zaubern, auch außerhalb von Kämpfen: Sag dem Spielleiter Formel und Ziel an."]
      : [],
  };
}
