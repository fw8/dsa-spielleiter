/**
 * Prüft aufbereitetes Material, ohne den Server zu starten:
 *   pnpm pruefe material/aufbereitet/mein-abenteuer.json
 *   pnpm pruefe material/aufbereitet/regelwerk.json
 * Erkennt am Inhalt, ob es ein Abenteuer oder Regeldaten sind.
 */
import { readFileSync } from "node:fs";
import { pruefeAbenteuer } from "../abenteuer/laden.js";
import type { Abenteuer } from "../modell.js";
import { pruefeRegelwerk, type Regelwerk } from "../regeln/regelwerk.js";
import { bereiche } from "../spiel/karte.js";

const pfade = process.argv.slice(2);
if (!pfade.length) {
  console.error("Aufruf: pnpm pruefe <datei.json> [weitere.json]");
  process.exit(2);
}

let fehlerhaft = false;
for (const pfad of pfade) {
  let daten: unknown;
  try {
    daten = JSON.parse(readFileSync(pfad, "utf8"));
  } catch (e) {
    console.error(`${pfad}: nicht lesbar (${e instanceof Error ? e.message : String(e)})`);
    fehlerhaft = true;
    continue;
  }
  const istAbenteuer = typeof daten === "object" && daten !== null && "szenen" in daten;
  const fehler = istAbenteuer ? pruefeAbenteuer(daten as Abenteuer) : pruefeRegelwerk(daten as Regelwerk);
  if (fehler.length) {
    fehlerhaft = true;
    console.error(`${pfad}: ${fehler.length} Fehler\n- ${fehler.join("\n- ")}`);
    continue;
  }
  if (istAbenteuer) {
    const a = daten as Abenteuer;
    const mitPlan = a.szenen.filter((s) => s.plan?.length);
    const ohneWerte = a.npcs.filter((n) => !n.werte).map((n) => n.id);
    console.log(`${pfad}: Abenteuer "${a.titel}" in Ordnung.`);
    console.log(`  ${a.szenen.length} Szenen, davon ${mitPlan.length} mit Grundriss; ${a.npcs.length} Figuren, ${a.luecken.length} notierte Lücken.`);
    if (ohneWerte.length) console.log(`  Ohne Kampfwerte (können nicht kämpfen): ${ohneWerte.join(", ")}`);
    for (const s of mitPlan) console.log(`  ${s.id}: ${bereiche(s)}`);
  } else {
    const r = daten as Regelwerk;
    console.log(`${pfad}: Regeldaten in Ordnung.`);
    console.log(`  ${r.waffen.length} Waffen, ${r.ruestungen.length} Rüstungen, ${Object.keys(r.heldentypen).length} Heldentypen, ${r.zauber.length} Zauber.`);
  }
}
process.exit(fehlerhaft ? 1 : 0);
