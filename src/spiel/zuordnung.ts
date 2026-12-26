import type { Abenteuer } from "../modell.js";
import type { Speicher } from "./speicher.js";

interface Zuordnung {
  id: string;
  titel: string;
}

/**
 * Bindet einen Spielstand an sein Abenteuer und bricht ab, wenn er zu einem anderen gehört. Vor allem anderen
 * aufrufen, was den Spielstand ändert. Spielstände aus der Zeit vor dieser Prüfung werden an ihren Szenen erkannt.
 */
export function bindeAnAbenteuer(speicher: Speicher, abenteuer: Abenteuer): void {
  const stand = speicher.lies<{ aktuelleSzeneId: string; besucht?: string[] }>("stand");
  const bisher = speicher.lies<Zuordnung>("abenteuer");
  // Ohne Stand ist noch nichts gespielt oder angelegt, dann darf das Abenteuer noch wechseln.
  if (stand && bisher && bisher.id !== abenteuer.id) {
    throw new Error(`Dieser Spielstand gehört zu "${bisher.titel}", gestartet werden soll "${abenteuer.titel}". Es wurde nichts verändert.`);
  }
  if (stand && !bisher) {
    const szenen = new Set(abenteuer.szenen.map((s) => s.id));
    // Keine Szenennamen in die Meldung: Wer den Server startet, spielt vielleicht mit.
    if ([stand.aktuelleSzeneId, ...(stand.besucht ?? [])].some((id) => !szenen.has(id))) {
      throw new Error(`Dieser Spielstand passt nicht zu "${abenteuer.titel}": Er kennt Orte, die es dort nicht gibt. Es wurde nichts verändert.`);
    }
  }
  if (bisher?.id !== abenteuer.id) speicher.schreibe("abenteuer", { id: abenteuer.id, titel: abenteuer.titel } satisfies Zuordnung);
}
