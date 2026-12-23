import { setzeRegelwerk, type Regelwerk } from "./regelwerk.js";

/**
 * Frei erfundene Regeldaten für die Tests. Namen und Zahlen stammen aus keinem
 * Regelbuch; sie sind nur so gewählt, dass jede Regel der Mechanik einmal greift.
 */
export const TESTREGELWERK: Regelwerk = {
  quelle: "Erfunden für die Tests",
  waffen: [
    { name: "Faustkeil", trefferpunkte: "1W6", preis: { betrag: 3, einheit: "silbertaler" } },
    { name: "Übungsklinge", trefferpunkte: "1W6+2", preis: { betrag: 35, einheit: "silbertaler" } },
    { name: "Haumesser", trefferpunkte: "1W6+3", preis: { betrag: 55, einheit: "silbertaler" } },
    { name: "Langaxt", trefferpunkte: "1W6+5", preis: { betrag: 90, einheit: "silbertaler" } },
    { name: "Lehrlingsstock", trefferpunkte: "1W6+1" },
  ],
  ruestungen: [
    { name: "Wams", ruestungsschutz: 1, preis: { betrag: 15, einheit: "silbertaler" } },
    { name: "Prunkharnisch", ruestungsschutz: 3, preis: { betrag: 7, einheit: "dukaten" } },
    { name: "Turnierpanzer", ruestungsschutz: 7, preis: { betrag: 300, einheit: "dukaten" }, nurKrieger: true },
  ],
  schild: { name: "Rundschild", ruestungsschutzBonus: 1, preis: { betrag: 20, einheit: "silbertaler" } },
  heldentypen: {
    abenteurer: { voraussetzungen: {}, lebensenergie: 32, attacke: 11, parade: 9, maxRuestungsschutz: 4 },
    krieger: { voraussetzungen: { mut: 12, koerperkraft: 12 }, lebensenergie: 34, attacke: 12, parade: 9, maxRuestungsschutz: 7 },
    zwerg: {
      voraussetzungen: { koerperkraft: 13, geschicklichkeit: 11 },
      lebensenergie: 36,
      attacke: 11,
      parade: 10,
      maxRuestungsschutz: 4,
      nichtMitSchild: ["Langaxt"],
    },
    elf: { voraussetzungen: { geschicklichkeit: 13 }, lebensenergie: 22, astralenergie: 20, attacke: 11, parade: 7, maxRuestungsschutz: 3 },
    magier: {
      voraussetzungen: { klugheit: 12, charisma: 12 },
      lebensenergie: 18,
      astralenergie: 28,
      attacke: 8,
      parade: 7,
      maxRuestungsschutz: 1,
      maxWaffenbonus: 2,
      startwaffe: { name: "Lehrlingsstock", trefferpunkte: "1W6+1" },
    },
  },
  zauber: [
    { id: "funkenregen", nummer: 1, formel: "Funkenregen!", wirkung: "Ein harmloser Funkenschauer.", kosten: "2 ASP", reichweite: "3 m", dauer: "sofort", nurMagier: false },
  ],
};

setzeRegelwerk(TESTREGELWERK);
