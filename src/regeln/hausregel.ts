import type { Abenteuer } from "../modell.js";
import type { Speicher } from "../spiel/speicher.js";
import { parseWurf } from "./wuerfel.js";

/**
 * Eigene Hausregeln, keine Regeln des Buchs. "harte-kaempfe" ist für fünf Helden mit der Kampfsimulation
 * ausgesucht: Kämpfe dauern gut halb so lange und sind gefährlicher.
 */
export const HAUSREGELN = ["harte-kaempfe"] as const;
export type Hausregel = (typeof HAUSREGELN)[number];

const LE_ANTEIL = 0.6;
/** Rechnet Lebenspunkte des Originals um, auch Schwellen, ab denen jemand aufgibt. */
export const gesenkteLe = (le: number) => Math.max(1, Math.round(le * LE_ANTEIL));

/** Liefert eine Kopie mit geänderten Gegnerwerten; das Original bleibt, wie es ist. */
export function mitHausregel(a: Abenteuer, regel: Hausregel | undefined): Abenteuer {
  if (!regel) return a;
  const neu = structuredClone(a);
  for (const npc of neu.npcs) {
    if (!npc.werte) continue;
    const w = npc.werte;
    const haerter = (notation: string) => {
      const tp = parseWurf(notation);
      const bonus = tp.bonus + 2;
      return `${tp.anzahl}W${tp.seiten}${bonus < 0 ? bonus : bonus > 0 ? `+${bonus}` : ""}`;
    };
    const le = gesenkteLe(w.lebensenergie);
    npc.verhalten.push(
      `Hausregel: Die Lebensenergie ist auf ${le} statt ${w.lebensenergie} gesenkt, die übrigen Kampfwerte sind schon angepasst. Nennt die Vorlage bei dieser Figur Lebenspunkte (etwa, ab wann sie aufgibt oder flieht), gelten davon 60 Prozent.`,
    );
    npc.werte = {
      ...w,
      lebensenergie: le,
      attacke: Math.max(w.attacke, Math.min(18, w.attacke + 4)),
      parade: Math.min(w.parade, Math.max(1, w.parade - 2)),
      trefferpunkte: haerter(w.trefferpunkte),
      ...(w.angriffe ? { angriffe: w.angriffe.map((x) => ({ ...x, trefferpunkte: haerter(x.trefferpunkte) })) } : {}),
    };
  }
  return neu;
}

export function liesHausregel(name: string | undefined): Hausregel | undefined {
  if (!name || name === "aus") return undefined;
  const regel = HAUSREGELN.find((r) => r === name);
  if (!regel) throw new Error(`Unbekannter Wert für DSA_HAUSREGEL: ${name}. Möglich: aus, ${HAUSREGELN.join(", ")}`);
  return regel;
}

/**
 * Die Hausregel dieses Spielstands. Sie steht mit dem Spielbeginn fest: Gegner, die schon aufgetreten sind,
 * tragen ihre Lebensenergie im Spielstand, ein Wechsel mittendrin brächte ihre Werte durcheinander.
 */
export function hausregelFuer(speicher: Speicher, wunsch: Hausregel | undefined): Hausregel | undefined {
  const phase = speicher.lies<{ phase: string }>("stand")?.phase ?? "vorbereitung";
  if (phase !== "vorbereitung") return speicher.lies<Hausregel | null>("hausregel") ?? undefined;
  speicher.schreibe("hausregel", wunsch ?? null);
  return wunsch;
}
