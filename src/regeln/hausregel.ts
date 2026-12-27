import type { Abenteuer } from "../modell.js";
import type { Speicher } from "../spiel/speicher.js";
import { parseWurf } from "./wuerfel.js";

/**
 * Eigene Hausregeln, keine Regeln des Buchs, mehrere mit Komma.
 * "harte-kaempfe" ist für fünf Helden mit der Kampfsimulation ausgesucht: Kämpfe dauern gut halb so lange und sind gefährlicher.
 * "astralrast": Eine Rast bringt Zauberkundigen ein paar Astralpunkte zurück, nach dem Regelbuch gibt es sie erst nach dem Abenteuer.
 */
export const HAUSREGELN = ["harte-kaempfe", "astralrast"] as const;
export type Hausregel = (typeof HAUSREGELN)[number];

const RAST = { astralpunkte: 5, hoechstens: 3 };
const LE_ANTEIL = 0.6;
/** Rechnet Lebenspunkte des Originals um, auch Schwellen, ab denen jemand aufgibt. */
export const gesenkteLe = (le: number) => Math.max(1, Math.round(le * LE_ANTEIL));

/** Liefert eine Kopie, in der die Hausregeln stehen; das Original bleibt, wie es ist. */
export function mitHausregel(a: Abenteuer, regeln: readonly Hausregel[]): Abenteuer {
  if (!regeln.length) return a;
  const neu = structuredClone(a);
  if (regeln.includes("astralrast")) neu.rast = RAST;
  if (!regeln.includes("harte-kaempfe")) return neu;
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

export function liesHausregel(angabe: string | undefined): Hausregel[] {
  if (!angabe || angabe === "aus") return [];
  return angabe.split(",").map((x) => {
    const regel = HAUSREGELN.find((r) => r === x.trim());
    if (!regel) throw new Error(`Unbekannter Wert für DSA_HAUSREGEL: ${x.trim()}. Möglich: aus, ${HAUSREGELN.join(", ")}`);
    return regel;
  });
}

/**
 * Die Hausregeln dieses Spielstands. Sie stehen mit dem Spielbeginn fest: Gegner, die schon aufgetreten sind,
 * tragen ihre Lebensenergie im Spielstand, ein Wechsel mittendrin brächte ihre Werte durcheinander.
 */
export function hausregelFuer(speicher: Speicher, wunsch: readonly Hausregel[]): Hausregel[] {
  const phase = speicher.lies<{ phase: string }>("stand")?.phase ?? "vorbereitung";
  // Abgelegt als Text wie in DSA_HAUSREGEL; ältere Spielstände haben dort null oder genau eine Regel.
  if (phase !== "vorbereitung") return liesHausregel(speicher.lies<string | null>("hausregel") ?? undefined);
  speicher.schreibe("hausregel", wunsch.join(",") || null);
  return [...wunsch];
}
