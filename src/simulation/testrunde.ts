/**
 * Spielt das Abenteuer mit simulierten Spielern an, auf einem eigenen Spielstand:
 *   pnpm testrunde [--zuege 10] [--spielermodell claude-haiku-5-5] [--helden <spielstand.sqlite>] [--weiter material/testrunden/<ordner>]
 * --helden spielt mit Kopien der Helden aus diesem Spielstand statt mit den fünf Testhelden.
 * Der Spielleiter ist der echte aus dem Spiel (über das lokale Claude Code, Modell DSA_MODELL).
 * Jeder Spieler ist eine eigene Sitzung ohne Werkzeuge und sieht nur, was sein Handy zeigen würde.
 * Würfel wirft der Server. Die Konsole nennt nur Zahlen; Mitschrift und Bericht enthalten Spoiler.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import { ClaudeCodeMeister } from "../meister/claudecode.js";
import type { Eigenschaft, Ereignis, Figur, Heldentyp } from "../modell.js";
import { bogenhinweise } from "../regeln/bogen.js";
import { lastfolgen } from "../regeln/last.js";
import { hausregelFuer, liesHausregel, mitHausregel } from "../regeln/hausregel.js";
import { ladeRegelwerk } from "../regeln/laden.js";
import { zauberVon } from "../regeln/regelwerk.js";
import { zustand } from "../regeln/helden.js";
import { merkzeile } from "../spiel/gedaechtnis.js";
import { Runde } from "../spiel/runde.js";
import { Speicher } from "../spiel/speicher.js";
import { Spiel } from "../spiel/spiel.js";
import { bindeAnAbenteuer } from "../spiel/zuordnung.js";
import { gruppeAus } from "../spiel/uebernahme.js";
import { ruesteAus } from "./gruppe.js";

const { values: o } = parseArgs({
  options: {
    zuege: { type: "string", default: "10" },
    spielermodell: { type: "string", default: "claude-haiku-5-5" },
    helden: { type: "string" },
    weiter: { type: "string" },
  },
});
const zuege = Number(o.zuege);
if (o.helden && o.weiter) throw new Error("--helden gilt nur für eine neue Runde, nicht mit --weiter.");
if (!Number.isInteger(zuege) || zuege < 1) throw new Error("--zuege braucht eine ganze Zahl über 0.");
// Fest vorgeben: sonst nähme Claude Code die Voreinstellung des Rechners.
process.env.DSA_MODELL ??= "claude-opus-5-6";

type Wuerfe = Record<Eigenschaft, number>;
const wuerfe = (mut: number, klugheit: number, charisma: number, geschicklichkeit: number, koerperkraft: number): Wuerfe => ({
  mut, klugheit, charisma, geschicklichkeit, koerperkraft,
});
interface Teilnehmer {
  spieler: string;
  held: string;
  typ: Heldentyp;
  art: string;
}
const RUNDE: (Teilnehmer & { wuerfe: Wuerfe })[] = [
  { spieler: "Test-Draufgänger", held: "Hagen", typ: "krieger", wuerfe: wuerfe(6, 2, 3, 3, 5), art: "Du bist ungeduldig und handelst, statt zu beraten. Lange Gespräche langweilen dich, im Zweifel gehst du voran oder greifst an." },
  { spieler: "Test-Vorsichtiger", held: "Borgrim", typ: "zwerg", wuerfe: wuerfe(3, 4, 2, 5, 6), art: "Du bist misstrauisch, rechnest mit Fallen, untersuchst alles und widersprichst, wenn die anderen losstürmen." },
  { spieler: "Test-Plauderer", held: "Jannis", typ: "abenteurer", wuerfe: wuerfe(4, 3, 6, 4, 2), art: "Du sprichst am liebsten in wörtlicher Rede mit allen, denen du begegnest, verhandelst, schmeichelst und bluffst, auch mit Feinden." },
  { spieler: "Test-Regelfuchs", held: "Melwyn", typ: "magier", wuerfe: wuerfe(2, 6, 5, 3, 1), art: "Du nutzt deinen Bogen aus: Zauber, Ausrüstung, gute Eigenschaften. Du fragst nach, wenn unklar ist, was geht oder was ein Wurf bewirkt." },
  { spieler: "Test-Abweichler", held: "Lirael", typ: "elf", wuerfe: wuerfe(4, 5, 4, 6, 2), art: "Du hast eigene Ideen und weichst gern vom naheliegenden Weg ab: Umwege, Alleingänge, unerwarteter Gebrauch von Gegenständen." },
];

ladeRegelwerk(process.env.DSA_REGELWERK ?? "material/aufbereitet/regelwerk.json");
const original = ladeAbenteuer(process.env.DSA_ABENTEUER ?? "material/aufbereitet/silvanas-befreiung.json");
const ordner = o.weiter ?? join("material", "testrunden", new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-"));
mkdirSync(ordner, { recursive: true });
const speicher = new Speicher(join(ordner, "spiel.sqlite"));
bindeAnAbenteuer(speicher, original);
const hausregel = hausregelFuer(speicher, liesHausregel(process.env.DSA_HAUSREGEL));
const abenteuer = mitHausregel(original, hausregel);
const spiel = new Spiel(abenteuer, speicher);

interface Verbrauch {
  aufrufe: number;
  sekunden: number;
  /** Rechnerische Kosten laut Claude Code, keine Rechnung. */
  dollar: number;
  ausgabeTokens: number;
  /** Stand der laufenden Sitzung; fortgesetzte Sitzungen melden ihre Summen von Anfang an. */
  letzte?: { dollar: number; tokens: number };
}
interface Ablage {
  /** Wer mitspielt, wenn die Helden übernommen sind. */
  runde?: Teilnehmer[];
  spielermodell?: string;
  gespielt: number;
  spieler: Record<string, { sitzung?: string; gesehen: number; worte: number; beitraege: number; gepasst: number }>;
  verbrauch: Record<string, Verbrauch>;
  zugdauer: { spielleiter: number; spieler: number }[];
  werkzeuge: Record<string, number>;
}
const ablage: Ablage = speicher.lies<Ablage>("testrunde") ?? { gespielt: 0, spieler: {}, verbrauch: {}, zugdauer: [], werkzeuge: {} };
const merke = () => speicher.schreibe("testrunde", ablage);
// Ein anderes Modell beginnt mit einer frischen Sitzung und liest den ganzen bisherigen Verlauf nach.
if (o.weiter && (ablage.spielermodell ?? "claude-haiku-5-5") !== o.spielermodell) {
  for (const a of Object.values(ablage.spieler)) {
    delete a.sitzung;
    a.gesehen = 0;
  }
}
ablage.spielermodell = o.spielermodell;

// Ein leerer Ordner außerhalb des Projekts: keine Projektnotizen, kein Gedächtnis, keine Abenteuerdatei.
const arbeit = mkdtempSync(join(tmpdir(), "testrunde-"));
const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };

type Roh = {
  type: string;
  subtype?: string;
  session_id?: string;
  is_error?: boolean;
  result?: string;
  errors?: string[];
  total_cost_usd?: number;
  modelUsage?: Record<string, { outputTokens: number }>;
  message?: { content?: { type: string; name?: string }[] };
};

/** Führt Buch über jede Abfrage. Fortgesetzte Sitzungen melden Kosten und Tokens laufend aufsummiert. */
async function* gemessen(name: string, params: { prompt: string; options: Options }): AsyncGenerator<unknown> {
  const v = (ablage.verbrauch[name] ??= { aufrufe: 0, sekunden: 0, dollar: 0, ausgabeTokens: 0 });
  const beginn = Date.now();
  v.aufrufe++;
  try {
    for await (const roh of query({ prompt: params.prompt, options: { ...params.options, cwd: arbeit, env } })) {
      const n = roh as Roh;
      if (n.type === "assistant" && name === "Spielleiter") {
        for (const b of n.message?.content ?? []) {
          if (b.type === "tool_use" && b.name) ablage.werkzeuge[b.name.replace("mcp__dsa__", "")] = (ablage.werkzeuge[b.name.replace("mcp__dsa__", "")] ?? 0) + 1;
        }
      }
      if (n.type === "result") {
        const neu = { dollar: n.total_cost_usd ?? 0, tokens: Object.values(n.modelUsage ?? {}).reduce((s, m) => s + m.outputTokens, 0) };
        const alt = params.options.resume ? (v.letzte ?? { dollar: v.dollar, tokens: v.ausgabeTokens }) : { dollar: 0, tokens: 0 };
        // Eine kleinere Summe als zuvor heißt: Die Zählung hat neu begonnen.
        v.dollar += neu.dollar >= alt.dollar ? neu.dollar - alt.dollar : neu.dollar;
        v.ausgabeTokens += neu.tokens >= alt.tokens ? neu.tokens - alt.tokens : neu.tokens;
        v.letzte = neu;
      }
      yield roh;
    }
  } finally {
    v.sekunden += (Date.now() - beginn) / 1000;
    merke();
  }
}

const meister = new ClaudeCodeMeister(abenteuer, spiel, speicher, (p) => gemessen("Spielleiter", p));
const runde = new Runde(spiel, meister);
const claude = process.env.DSA_CLAUDE_PFAD ?? execFileSync("which", ["claude"], { encoding: "utf8" }).trim();

function auftrag(p: Teilnehmer): string {
  const zauber = zauberVon(p.typ);
  return `Du spielst in einer Pen-&-Paper-Runde "Das Schwarze Auge" (erste Edition, einfache Regeln) mit. Fünf Leute sitzen am Tisch, der Spielleiter erzählt. Du führst genau einen Helden: ${p.held} (${p.typ}).

Deine Art zu spielen: ${p.art}
${zauber.length ? `\nDeine Zauber, andere hast du nicht:\n${zauber.map((z) => `- ${z.formel} ${z.wirkung} Kosten: ${z.kosten}. Reichweite: ${z.reichweite}. Dauer: ${z.dauer}.`).join("\n")}\n` : ""}
Du bekommst, was seit deinem letzten Beitrag am Tisch geschehen ist, und deinen Heldenbogen. Antworte nur mit dem, was du am Tisch sagst oder deinen Helden tun lässt: ein bis drei Sätze, Ich-Form, gesprochene Sprache, keine Überschriften. Reagiere auch auf die Mitspieler. Im Kampf sagst du an, wen du womit angreifst oder was du stattdessen tust.

Du weißt nur, was erzählt wurde. Kennst du das Abenteuer von irgendwoher, lass dir nichts anmerken. Du würfelst nicht selbst und erfindest keine Wurfergebnisse.

Du sagst nur, was dein Held versucht oder sagt, nie, was dabei herauskommt. Was er sieht, hört, findet oder spürt, erzählt allein der Spielleiter: also "Ich suche die Kiste nach Drähten ab", nicht "Ich sehe einen Draht". Über andere Helden entscheidest du nicht. Sprich von deinem Helden immer als "ich", nie mit seinem Namen.

Am Tisch redet nicht immer jeder. Hast du nichts Neues beizutragen, antworte nur mit: PASSE`;
}

/** Eine Zeile je Ereignis, wie sie am Tisch oder auf dem Handy zu lesen wäre. */
function zeile(e: Ereignis): string | undefined {
  switch (e.art) {
    case "erzaehlung": return `Spielleiter: ${e.text}`;
    case "aktion": return `${e.name}: ${e.text}`;
    case "private_nachricht": return `Nur für dich, vom Spielleiter: ${e.text}`;
    case "handzettel": return `Handzettel "${e.titel}": ${e.text}`;
    case "szenenwechsel": return `Neuer Ort: ${e.titel}`;
    case "anforderung": return undefined;
    case "wert_geaendert": return `Anzeige: ${e.feld} geändert (${e.grund ?? ""})`;
    default: return `Anzeige: ${e.text}`;
  }
}

async function frage(p: Teilnehmer, spielerId: string, schluss: string, merkeGesehen = true): Promise<string> {
  const a = (ablage.spieler[spielerId] ??= { gesehen: 0, worte: 0, beitraege: 0, gepasst: 0 });
  const neu = spiel.ereignisseFuer(spielerId).filter((e) => e.id > a.gesehen);
  const sicht = spiel.spielerSicht(spielerId);
  const gruppe = sicht.gruppe.map((g) => `${g.name} (${g.heldentyp}) LE ${g.lebensenergie.aktuell}/${g.lebensenergie.max}, ${g.zustand}`).join("; ");
  const prompt = `Seit deinem letzten Beitrag:\n${neu.map(zeile).filter(Boolean).join("\n\n") || "(nichts Neues)"}\n\nDein Heldenbogen: ${JSON.stringify(sicht.figur)}\n${sicht.figur ? [...Object.values(bogenhinweise(sicht.figur)).flat(), ...(sicht.last ? lastfolgen(sicht.last) : [])].join(" ") : ""}\nGruppe: ${gruppe}\n\n${schluss}`;
  const options: Options = {
    model: o.spielermodell,
    systemPrompt: auftrag(p),
    tools: [],
    permissionMode: "dontAsk",
    settingSources: [],
    strictMcpConfig: true,
    pathToClaudeCodeExecutable: claude,
    ...(a.sitzung ? { resume: a.sitzung } : {}),
  };
  let antwort: string | undefined;
  for await (const roh of gemessen(p.spieler, { prompt, options })) {
    const n = roh as Roh;
    if (n.type !== "result") continue;
    if (n.subtype !== "success" || n.is_error) throw new Error(`${p.spieler}: ${n.errors?.join("; ") || n.result || n.subtype}`);
    a.sitzung = n.session_id;
    antwort = n.result?.trim();
  }
  if (antwort === undefined) throw new Error(`${p.spieler}: keine Antwort`);
  if (merkeGesehen) a.gesehen = neu.at(-1)?.id ?? a.gesehen;
  merke();
  return antwort;
}

/** Lässt den Spielleiter ziehen und würfelt, bis er wieder auf die Spieler wartet. */
async function spielleiterZieht(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    await runde.anstossen();
    const offen = [...spiel.offeneAnforderungen];
    if (!offen.length) {
      if (spiel.phase === "spiel" && (spiel.hatPost || meister.wartetAufAntwort)) {
        throw new Error(`Der Spielleiter ist stehen geblieben: ${speicher.ereignisse().filter((e) => e.art === "system").map((e) => ("text" in e ? e.text : "")).at(-1)}`);
      }
      return;
    }
    for (const w of offen) spiel.wuerfleFuer(w.spielerId, w.id);
  }
  throw new Error("Der Spielleiter fordert ohne Ende Würfe an.");
}

const sekunden = async (tu: () => Promise<void>) => {
  const beginn = Date.now();
  await tu();
  return (Date.now() - beginn) / 1000;
};

/** Verteilt die Spielweisen möglichst nach Heldentyp auf die übernommenen Helden. */
function uebernimm(helden: Figur[]): Teilnehmer[] {
  if (helden.length > RUNDE.length) throw new Error(`Höchstens ${RUNDE.length} Helden.`);
  const frei = [...RUNDE];
  const nimm = (i: number) => frei.splice(i, 1)[0]!;
  const passend = helden.map((h) => {
    const i = frei.findIndex((p) => p.typ === h.heldentyp);
    return i < 0 ? undefined : nimm(i);
  });
  return helden.map((h, i) => {
    const { spieler, art } = passend[i] ?? nimm(0);
    spiel.heldUebernehmen(spiel.spielerAnlegen(spieler).id, h);
    return { spieler, art, held: h.name, typ: h.heldentyp };
  });
}

const tisch = new Map<string, Teilnehmer>();
if (spiel.phase === "vorbereitung") {
  if (o.helden) {
    const gruppe = gruppeAus(o.helden);
    ablage.runde = uebernimm(gruppe.helden.map((h) => h.figur));
    spiel.gedaechtnisUebernehmen(gruppe.gedaechtnis);
  } else for (const p of RUNDE) {
    const s = spiel.spielerAnlegen(p.spieler);
    spiel.heldErschaffen(s.id, ruesteAus({ name: p.held, heldentyp: p.typ, wuerfe: p.wuerfe, startkapitalWurf: 4 }));
  }
  spiel.starten();
}
for (const s of spiel.leitungSicht().spieler) tisch.set(s.id, (ablage.runde ?? RUNDE).find((p) => p.spieler === s.name)!);

console.log(`Spielleiter ${process.env.DSA_MODELL}, Spieler ${o.spielermodell}, ${zuege} Züge, Ablage ${ordner}`);
let abbruch: string | undefined;
const rueckmeldungen: string[] = [];
try {
  const auftakt = await sekunden(spielleiterZieht);
  console.log(`Auftakt: Spielleiter ${auftakt.toFixed(0)} s`);
  for (let z = 1; z <= zuege && spiel.phase === "spiel"; z++) {
    // Nacheinander in wechselnder Reihenfolge, damit jeder die Beiträge vor ihm hört.
    const reihe = [...tisch.keys()].map((id) => ({ id, los: Math.random() })).sort((x, y) => x.los - y.los);
    let beitraege = 0;
    const spielerzeit = await sekunden(async () => {
      for (const { id } of reihe) {
        const figur = spiel.figurVon(id);
        if (!figur || zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") continue;
        const text = await frage(tisch.get(id)!, id, "Was sagst oder tust du?");
        const a = ablage.spieler[id]!;
        if (/^\W*PASSE\W*$/i.test(text) || !text) {
          // Wie der Knopf "Abwarten" am Handy: Der Spielleiter erfährt, wer nichts angesagt hat.
          spiel.keineReaktion(id);
          a.gepasst++;
        } else {
          spiel.aktion(id, text);
          a.beitraege++;
          a.worte += text.split(/\s+/).length;
          beitraege++;
        }
      }
    });
    if (!spiel.figurVon(reihe[0]!.id) || ![...tisch.keys()].some((id) => zustand(spiel.figurVon(id)!.lebensenergie.aktuell) === "handlungsfaehig")) {
      abbruch = "Kein Held ist mehr handlungsfähig.";
      break;
    }
    if (!beitraege) spiel.meisterHinweis("Niemand am Tisch sagt etwas an, alle schauen dich an.");
    const leiterzeit = await sekunden(spielleiterZieht);
    ablage.gespielt++;
    ablage.zugdauer.push({ spielleiter: leiterzeit, spieler: spielerzeit });
    merke();
    console.log(`Zug ${ablage.gespielt}: ${beitraege} Beiträge, Spieler ${spielerzeit.toFixed(0)} s, Spielleiter ${leiterzeit.toFixed(0)} s`);
  }
  for (const [id, p] of tisch) {
    // Nicht als gesehen merken: Nach --weiter müssen die Spieler auf die letzte Erzählung noch antworten können.
    const text = await frage(p, id, "Die Runde macht hier Pause. Verlass deine Rolle: Was war im Ablauf unklar, zäh oder widersprüchlich, wo wusstest du nicht, was du tun kannst, und kamst du genug zum Zug? Höchstens fünf Sätze, nur Konkretes.", false);
    rueckmeldungen.push(`- **${p.spieler}:** ${text.replace(/\s*\n\s*/g, " ")}`);
  }
} catch (err) {
  abbruch = err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------- Auswertung

const ereignisse = speicher.ereignisse();
const erzaehlungen = ereignisse.flatMap((e) => (e.art === "erzaehlung" ? [e.text] : []));
const worte = (t: string) => t.split(/\s+/).length;
const mittel = (z: number[]) => (z.length ? z.reduce((s, x) => s + x, 0) / z.length : 0);
const verbesserungen = speicher.verbesserungen();
const dollar = Object.values(ablage.verbrauch).reduce((s, v) => s + v.dollar, 0);
const zahlen = `Hausregel: ${hausregel.join(", ") || "aus"}

Züge: ${ablage.gespielt}${spiel.phase === "beendet" ? ", Abenteuer abgeschlossen" : ""}${abbruch ? `\n\nAbgebrochen: ${abbruch}` : ""}

Dauer je Zug im Mittel: Spielleiter ${mittel(ablage.zugdauer.map((z) => z.spielleiter)).toFixed(0)} s (längster ${Math.max(0, ...ablage.zugdauer.map((z) => z.spielleiter)).toFixed(0)} s), alle Spieler zusammen ${mittel(ablage.zugdauer.map((z) => z.spieler)).toFixed(0)} s
Erzählung: ${erzaehlungen.length} Texte, im Mittel ${mittel(erzaehlungen.map(worte)).toFixed(0)} Wörter, längster ${Math.max(0, ...erzaehlungen.map(worte))}
Würfe angefordert: ${ereignisse.filter((e) => e.art === "anforderung").length}, Szenenwechsel: ${ereignisse.filter((e) => e.art === "szenenwechsel").length}, private Nachrichten: ${ereignisse.filter((e) => e.art === "private_nachricht").length}
Notizen des Spielleiters: ${verbesserungen.filter((v) => v.bereich !== "werkzeugfehler").length}, abgelehnte Werkzeugaufrufe: ${verbesserungen.filter((v) => v.bereich === "werkzeugfehler").length}

| Spieler | Beiträge | gepasst | Wörter | vom Spielleiter genannt |
|---|---|---|---|---|
${[...tisch].map(([id, p]) => `| ${p.spieler} | ${ablage.spieler[id]?.beitraege ?? 0} | ${ablage.spieler[id]?.gepasst ?? 0} | ${ablage.spieler[id]?.worte ?? 0} | ${erzaehlungen.filter((t) => t.includes(p.held.split(" ")[0]!)).length} |`).join("\n")}

| Verbrauch | Aufrufe | Sekunden | Ausgabe-Tokens | rechnerisch USD |
|---|---|---|---|---|
${Object.entries(ablage.verbrauch).map(([n, v]) => `| ${n} | ${v.aufrufe} | ${v.sekunden.toFixed(0)} | ${v.ausgabeTokens} | ${v.dollar.toFixed(2)} |`).join("\n")}
| Summe | | | | ${dollar.toFixed(2)} |

Werkzeuge: ${Object.entries(ablage.werkzeuge).sort((x, y) => y[1] - x[1]).map(([n, z]) => `${n} ${z}`).join(", ")}`;

writeFileSync(
  join(ordner, "bericht.md"),
  `# Testrunde: ${abenteuer.titel}\n\n**Achtung, Spoiler.**\n\n${zahlen}\n\n## Rückmeldungen der Spieler\n\n${rueckmeldungen.join("\n")}\n\n## Gedächtnis der Kampagne\n\n${speicher.gedaechtnis().map(merkzeile).join("\n")}\n\n## Verbesserungslog\n\n${verbesserungen.map((v) => `- [${v.bereich}, ${v.szeneId}] ${v.gefehlt}${v.vorschlag ? ` Vorschlag: ${v.vorschlag}` : ""}`).join("\n")}\n`,
);
writeFileSync(
  join(ordner, "mitschrift.md"),
  `# Mitschrift\n\n**Achtung, Spoiler.**\n\n${ereignisse.map((e) => `${e.id}. ${e.sichtbarFuer === "alle" ? "" : `(nur ${e.sichtbarFuer.join(", ") || "Server"}) `}${e.art === "anforderung" ? `Wurf nötig: ${e.text}` : zeile(e)}`).join("\n\n")}\n`,
);
console.log(`\n${zahlen}\n\nBericht und Mitschrift (Spoiler): ${ordner}`);
process.exit(abbruch ? 1 : 0);
