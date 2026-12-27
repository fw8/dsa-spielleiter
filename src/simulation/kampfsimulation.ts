/**
 * Balance der Kämpfe:
 *   pnpm kampfsimulation [--anzahl 1000] [--helden 3,4,5] [--gruppe <spielstand.sqlite>] [--namen]
 * --gruppe rechnet mit den Helden dieses Spielstands statt mit neu gewürfelten.
 * Die Konsole nennt die Begegnungen nur mit Buchstaben, damit Mitspieler sie lesen können;
 * der volle Bericht (mit Geheimnissen) liegt in material/simulation/. Aufgabeschwellen,
 * Reihenfolge und Hausregel-Varianten stehen in material/aufbereitet/simulation.json (SimulationsPlan).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import { gesenkteLe, liesHausregel, mitHausregel } from "../regeln/hausregel.js";
import { ladeRegelwerk } from "../regeln/laden.js";
import { heldenAus } from "./gruppe.js";
import { begegnungen, mitVariante, simuliere, TAKTIKEN, type Begegnung, type SimulationsPlan } from "./kampf.js";

const { values: o } = parseArgs({
  options: {
    anzahl: { type: "string", default: "1000" },
    helden: { type: "string", default: "3,4,5" },
    gruppe: { type: "string" },
    namen: { type: "boolean", default: false },
  },
});
const anzahl = Number(o.anzahl);
const gruppe = o.gruppe ? heldenAus(o.gruppe) : undefined;
const groessen = gruppe ? [gruppe.length] : o.helden.split(",").map(Number);
if (![anzahl, ...groessen].every((n) => Number.isInteger(n) && n > 0)) throw new Error("--anzahl und --helden brauchen ganze Zahlen über 0.");

ladeRegelwerk(process.env.DSA_REGELWERK ?? "material/aufbereitet/regelwerk.json");
const hausregel = liesHausregel(process.env.DSA_HAUSREGEL);
const abenteuer = mitHausregel(ladeAbenteuer(process.env.DSA_ABENTEUER ?? "material/aufbereitet/silvanas-befreiung.json"), hausregel);
const planPfad = process.env.DSA_SIMULATION ?? "material/aufbereitet/simulation.json";
const plan: SimulationsPlan = existsSync(planPfad) ? JSON.parse(readFileSync(planPfad, "utf8")) : {};
if (hausregel.includes("harte-kaempfe")) for (const [id, le] of Object.entries(plan.aufgabe ?? {})) plan.aufgabe![id] = gesenkteLe(le);

const kopf = "| Begegnung | Helden | Taktik | Siege | Ausfall | Tote | Ausfälle im Mittel | Runden | Rest-LE |\n|---|---|---|---|---|---|---|---|---|";
const prozent = (x: number) => `${Math.round(x * 100)} %`;
const offen: string[] = [];
const voll: string[] = [];

const einzeln = begegnungen(abenteuer);
const folgen: { name: string; folge: Begegnung[] }[] = einzeln.map((b) => ({
  name: `${abenteuer.szenen.find((s) => s.id === b.szeneId)?.titel}${b.mitBedingten ? " (mit bedingten Gegnern)" : ""}`,
  folge: [b],
}));
if (plan.kette) folgen.push({ name: "Alle nacheinander ohne Heilung", folge: plan.kette.map((szeneId) => ({ szeneId, mitBedingten: false })) });

for (const variante of [{ name: hausregel.length ? `Hausregel ${hausregel.join(", ")}` : "Original" }, ...(plan.varianten ?? [])]) {
  const a = mitVariante(abenteuer, variante);
  offen.push(`\n## ${variante.name}\n`, kopf);
  voll.push(`\n## ${variante.name}\n`, kopf);
  folgen.forEach(({ name, folge }, i) => {
    for (const helden of groessen) {
      for (const taktik of TAKTIKEN) {
        const r = simuliere(a, folge, { helden, anzahl, taktik, aufgabe: plan.aufgabe, gruppe });
        const rest = `| ${helden} | ${taktik} | ${prozent(r.siege)} | ${prozent(r.mitAusfall)} | ${prozent(r.mitTotem)} | ${r.ausfaelle.toFixed(1)} | ${r.runden.toFixed(1)} | ${prozent(r.restLe)} |`;
        voll.push(`| ${name} ${rest}`);
        offen.push(`| ${folge.length > 1 ? "Alle nacheinander" : String.fromCharCode(65 + i)} ${rest}`);
      }
    }
  });
}
const erklaerung = `${anzahl} Durchläufe je Zeile, ${gruppe ? `immer dieselben Helden: ${gruppe.map((f) => f.name).join(", ")}` : "Helden der Stufe 1 jedes Mal neu gewürfelt, Ausrüstung nur gegen Silbertaler"}.
Ausfall: mindestens ein Held bewusstlos oder tot. Tote: mindestens ein Held tot. Nicht gerechnet: Zauber, Flucht der Helden, Heilung.`;
mkdirSync("material/simulation", { recursive: true });
const datei = `material/simulation/kampf-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.md`;
writeFileSync(datei, `# Kampfsimulation: ${abenteuer.titel}\n\n**Achtung, Spoiler.** ${erklaerung}\n${voll.join("\n")}\n`);
console.log(`${erklaerung}\n${(o.namen ? voll : offen).join("\n")}\n\nVoller Bericht (Spoiler): ${datei}`);
