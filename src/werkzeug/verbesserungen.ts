/**
 * Zeigt, was dem Spielleiter im Spiel gefehlt hat:
 *   pnpm verbesserungen [spiel.sqlite] [--alles]
 * Abgelehnte Werkzeugaufrufe erscheinen nur als Anzahl, weil ihre Meldungen
 * Geheimnisse des Abenteuers enthalten können; --alles zeigt sie im Wortlaut.
 */
import { existsSync } from "node:fs";
import { Speicher } from "../spiel/speicher.js";

const argumente = process.argv.slice(2);
const alles = argumente.includes("--alles");
const pfad = argumente.find((a) => !a.startsWith("--")) ?? process.env.DSA_DB ?? "spiel.sqlite";
if (!existsSync(pfad)) {
  console.error(`Kein Spielstand unter ${pfad}`);
  process.exit(2);
}

const eintraege = new Speicher(pfad).verbesserungen();
const notizen = eintraege.filter((e) => e.bereich !== "werkzeugfehler");
const fehler = eintraege.filter((e) => e.bereich === "werkzeugfehler");
console.log(`# Verbesserungen aus ${pfad}\n\n${notizen.length} Notizen, ${fehler.length} abgelehnte Werkzeugaufrufe`);

for (const bereich of new Set(notizen.map((e) => e.bereich))) {
  console.log(`\n## ${bereich}\n`);
  for (const e of notizen.filter((x) => x.bereich === bereich)) {
    console.log(`- ${e.gefehlt} (${new Date(e.zeit).toLocaleString("de-DE")}, Szene ${e.szeneId}, Ereignis ${e.ereignisId})`);
    if (e.vorschlag) console.log(`  - Vorschlag: ${e.vorschlag}`);
    if (e.notloesung) console.log(`  - Beholfen: ${e.notloesung}`);
  }
}

if (fehler.length) {
  console.log("\n## Abgelehnte Werkzeugaufrufe\n");
  const zeilen = fehler.map((e) => (alles ? e.gefehlt : e.gefehlt.split(":")[0]!));
  for (const z of new Set(zeilen)) console.log(`- ${zeilen.filter((x) => x === z).length}× ${z}`);
}
