import { gewichtNachListe } from "../regeln/last.js";
import { describe, expect, it } from "vitest";
import { pruefeAbenteuer } from "../abenteuer/laden.js";
import { antwort } from "../meister/attrappe.js";
import { ClaudeCodeMeister, type Abfrage } from "../meister/claudecode.js";
import { systemprompt, zugvorgabe } from "../meister/prompt.js";
import { bogenhinweise } from "../regeln/bogen.js";
import { regelwerk } from "../regeln/regelwerk.js";
import { Meister, type Llm, type LlmAnfrage } from "../meister/meister.js";
import { fuehreWerkzeugAus } from "../meister/werkzeuge.js";
import type { Abenteuer } from "../modell.js";
import type { HeldEingabe } from "./heldenerschaffung.js";
import { Runde } from "./runde.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";

/** Erfundenes Kleinstabenteuer; die echten liegen außerhalb des Repos. */
const ABENTEUER: Abenteuer = {
  id: "test",
  titel: "Der Keller",
  quelle: "Test",
  hintergrund: "Im Keller rumort es.",
  meisterwissen: ["GEHEIM-HINTERGRUND"],
  startSzeneId: "stube",
  szenen: [
    {
      id: "stube",
      titel: "Stube",
      allgemein: "Eine Stube.",
      speziell: "Ein Teppich liegt schief.",
      meister: ["GEHEIM-FALLTUER unter dem Teppich"],
      npcs: [],
      ausgaenge: [{ nach: "keller", beschreibung: "Falltür unter dem Teppich", art: "falltuer", verborgen: true }],
      schaetze: ["GEHEIM-SCHATZ"],
    },
    {
      id: "keller",
      titel: "Keller",
      allgemein: "Ein feuchter Keller.",
      speziell: "Es stinkt.",
      meister: [],
      npcs: [{ vorlageId: "ratte", anzahl: 2 }],
      ausgaenge: [{ nach: "stube", beschreibung: "Leiter nach oben", art: "leiter", verborgen: false }],
      schaetze: [],
    },
  ],
  npcs: [
    {
      id: "ratte",
      name: "Riesenratte",
      beschreibung: "Groß wie ein Hund.",
      werte: { mut: 8, attacke: 8, parade: 6, ruestungsschutz: 1, lebensenergie: 10, trefferpunkte: "1W6+2", monsterklasse: 5 },
      verhalten: ["GEHEIM-VERHALTEN"],
      wissen: [],
    },
  ],
  abschluss: { bedingung: "Der Keller ist ruhig.", abenteuerpunkteJeHeld: 100, belohnung: "Ein Dank." },
  luecken: [],
};

const HELD: HeldEingabe = {
  name: "Alrik",
  heldentyp: "abenteurer",
  wuerfe: { mut: 4, klugheit: 3, charisma: 2, geschicklichkeit: 5, koerperkraft: 6 },
  startkapitalWurf: 1,
  waffe: "Übungsklinge",
  ruestung: "Wams",
};

/** Spiel mit zwei Spielern; `wuerfe` sind die nächsten Würfe des Servers. */
function aufbau(wuerfe: number[] = [], abenteuer = ABENTEUER) {
  const speicher = new Speicher();
  const spiel = new Spiel(abenteuer, speicher, () => {
    const w = wuerfe.shift();
    if (w === undefined) throw new Error("Unerwarteter Serverwurf");
    return w;
  });
  const anna = spiel.spielerAnlegen("Anna");
  const ben = spiel.spielerAnlegen("Ben");
  const alrik = spiel.heldErschaffen(anna.id, HELD).figur;
  const bela = spiel.heldErschaffen(ben.id, { ...HELD, name: "Bela" }).figur;
  spiel.starten();
  spiel.abwartenSetzen(false); // das Warten auf alle Spieler hat eigene Tests
  spiel.holePost();
  return { speicher, spiel, anna, ben, alrik, bela };
}

describe("Testabenteuer", () => {
  it("ist in sich stimmig", () => expect(pruefeAbenteuer(ABENTEUER)).toEqual([]));
});

describe("Heldenerschaffung", () => {
  it("rechnet Würfe in Werte um und zieht Silbertaler-Preise ab", () => {
    const { alrik } = aufbau();
    expect(alrik.eigenschaften).toEqual({ mut: 11, klugheit: 10, charisma: 9, geschicklichkeit: 12, koerperkraft: 13 });
    expect(alrik).toMatchObject({ attacke: 11, parade: 9, ruestungsschutz: 1, silbertaler: 70 - 35 - 15 });
    expect(alrik.lebensenergie).toEqual({ aktuell: 32, max: 32 });
  });

  it("gibt ohne gekaufte Rüstung die mitgebrachte Kleidung, kostenlos", () => {
    const spiel = new Spiel(ABENTEUER, new Speicher());
    const s = spiel.spielerAnlegen("Cora");
    for (const ruestung of [undefined, "Reisekleidung"]) {
      const { figur } = spiel.heldErschaffen(s.id, { ...HELD, ruestung });
      expect(figur).toMatchObject({ ruestungsschutz: 1, silbertaler: 35, inventar: [{ name: "Reisekleidung" }] });
    }
  });

  it("lehnt Heldentypen ohne die nötigen Eigenschaften ab", () => {
    const spiel = new Spiel(ABENTEUER, new Speicher());
    const s = spiel.spielerAnlegen("Cora");
    expect(() => spiel.heldErschaffen(s.id, { ...HELD, heldentyp: "magier" })).toThrow(/reichen nicht/);
  });

  it("meldet Dukatenpreise als offen, statt sie umzurechnen", () => {
    const spiel = new Spiel(ABENTEUER, new Speicher());
    const s = spiel.spielerAnlegen("Cora");
    const { figur, offen } = spiel.heldErschaffen(s.id, { ...HELD, ruestung: "Prunkharnisch" });
    expect(figur.silbertaler).toBe(35);
    expect(offen).toEqual(["Prunkharnisch: 7 Dukaten von Hand abziehen"]);
  });
});

describe("Würfe der Spieler", () => {
  it("wertet eine Probe aus und meldet sie dem Spielleiter", () => {
    const { spiel, anna, ben, alrik } = aufbau();
    spiel.probeAnfordern(alrik.id, "mut", 2, "Dunkler Gang");
    const [a] = spiel.offeneAnforderungen;
    expect(spiel.spielerSicht(ben.id).anforderungen).toEqual([]);
    expect(() => spiel.wurfEintragen(ben.id, a!.id, 5)).toThrow(/anderen Spieler/);
    expect(() => spiel.wurfEintragen(anna.id, a!.id, 21)).toThrow(/1 bis 20/);
    spiel.wurfEintragen(anna.id, a!.id, 10);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(spiel.holePost()).toEqual(["[Wurf] Alrik: Probe auf Mut 11 +2, Wurf 10: misslungen."]);
  });

  it("führt den Angriff eines Helden über Attacke und Trefferpunkte", () => {
    const { spiel, anna, alrik } = aufbau([20]); // Parade der Ratte misslingt
    spiel.szeneWechseln("keller");
    spiel.attackeAnfordern(alrik.id, "ratte_1");
    const id = spiel.offeneAnforderungen[0]!.id;
    spiel.wurfEintragen(anna.id, id, 7);
    expect(spiel.offeneAnforderungen[0]).toMatchObject({ id, wuerfel: "1W6+2" });
    // Eingetragen werden nur die Augen; die +2 des der Übungsklinge rechnet der Server dazu.
    expect(() => spiel.wurfEintragen(anna.id, id, 7)).toThrow(/1 bis 6 Augen/);
    spiel.wurfEintragen(anna.id, id, 4);
    expect(spiel.meisterSicht().npcs[0]!.lebensenergie!.aktuell).toBe(10 - (6 - 1));
    expect(spiel.holePost().at(-1)).toMatch(/5 Schadenspunkte\. Riesenratte 1 hat noch 5 Lebenspunkte/);
    // Die Lebenspunkte des Gegners stehen nicht im öffentlichen Protokoll.
    expect(JSON.stringify(spiel.ereignisseFuer(anna.id))).not.toMatch(/Lebenspunkte/);
  });

  it("lässt den Spieler den Angriff eines NPC parieren", () => {
    const { spiel, ben, bela } = aufbau([3, 4]); // Attacke der Ratte gelingt, 1W6+2 = 6
    spiel.szeneWechseln("keller");
    expect(spiel.npcAngriff("ratte_2", bela.id)).toMatch(/Parade von Bela angefordert/);
    spiel.wurfEintragen(ben.id, spiel.offeneAnforderungen[0]!.id, 15);
    expect(spiel.figurVon(ben.id)!.lebensenergie.aktuell).toBe(32 - (6 - 1));
  });

  it("lässt Würfe und Schüsse eines NPC nicht parieren", () => {
    const { spiel, ben, bela } = aufbau([3, 4]); // Attacke gelingt, 1W6+2 = 6
    spiel.szeneWechseln("keller");
    const r = fuehreWerkzeugAus(spiel, "npc_angriff", { npc: "ratte_2", held: bela.id, fern: true });
    expect(r.text).toMatch(/wirft oder schießt auf Bela/);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(spiel.figurVon(ben.id)!.lebensenergie.aktuell).toBe(32 - (6 - 1));
  });

  it("verfehlt, wenn der NPC eine 19 würfelt", () => {
    const { spiel, bela } = aufbau([19]);
    spiel.szeneWechseln("keller");
    expect(spiel.npcAngriff("ratte_1", bela.id)).toMatch(/verfehlt/);
    expect(spiel.offeneAnforderungen).toEqual([]);
  });
});

describe("Spoilerschutz", () => {
  it("zeigt Spielern weder Meisterwissen noch verborgene Ausgänge", () => {
    const { spiel, anna } = aufbau();
    const vorher = JSON.stringify([spiel.spielerSicht(anna.id), spiel.tischSicht(), spiel.leitungSicht()]);
    expect(vorher).not.toMatch(/GEHEIM|Falltür/);
    spiel.ausgangEntdecken("keller");
    expect(spiel.spielerSicht(anna.id).szene!.ausgaenge).toHaveLength(1);
    spiel.szeneWechseln("keller");
    expect(JSON.stringify([spiel.spielerSicht(anna.id), spiel.ereignisseFuer(anna.id)])).not.toMatch(/GEHEIM|ratte_/);
  });

  it("stellt private Nachrichten und Wertänderungen nur dem Betroffenen zu", () => {
    const { spiel, anna, ben, alrik } = aufbau();
    spiel.privateNachricht(alrik.id, "Du hörst ein Kratzen.");
    spiel.wertAendern(alrik.id, "lebensenergie", -4, "Sturz");
    const arten = (id?: string) => spiel.ereignisseFuer(id).map((e) => e.art);
    expect(arten(anna.id)).toContain("private_nachricht");
    expect(arten(anna.id)).toContain("wert_geaendert");
    expect(arten(ben.id)).not.toContain("private_nachricht");
    expect(arten(ben.id)).not.toContain("wert_geaendert");
    expect(arten()).not.toContain("private_nachricht");
  });
});

describe("Kampfrunde", () => {
  it("bündelt alle Würfe, wertet nach Mut aus und meldet die Runde am Stück", () => {
    // Serverwürfe: Attacke der Ratte auf Bela (gelingt), dann bei der Auswertung Parade der Ratte, Trefferpunkte der Ratte.
    const { spiel, anna, ben, alrik, bela } = aufbau([1, 20, 3]);
    spiel.szeneWechseln("keller");
    spiel.holePost();
    const antwort = fuehreWerkzeugAus(spiel, "kampfrunde", { helden: `${alrik.id}>ratte_1, ${bela.id}>ratte_1`, gegner: `ratte_1>${bela.id}` });
    expect(antwort).toMatchObject({ fehler: false, text: expect.stringContaining("Alrik, Bela") });
    // Nur wer angegriffen wird und getroffen würde, muss parieren.
    expect(spiel.spielerSicht(anna.id).anforderungen[0]!.kampf).toEqual({ attacke: true, parade: false, trefferpunkte: "1W6+2", waffe: "Übungsklinge", ziel: "Riesenratte 1", hinweise: [] });
    expect(spiel.spielerSicht(ben.id).anforderungen[0]!.kampf).toMatchObject({ attacke: true, parade: true });
    const [a1, a2] = spiel.offeneAnforderungen;
    expect(() => spiel.wurfEintragen(anna.id, a1!.id, 5)).toThrow(/zusammen/);
    expect(() => spiel.kampfwurfEintragen(anna.id, a1!.id, { attacke: 5 })).toThrow(/Trefferpunkte/);
    spiel.kampfwurfEintragen(anna.id, a1!.id, { attacke: 5, trefferpunkte: 4 });
    expect(spiel.holePost()).toEqual([]); // der Meister wartet, bis alle gewürfelt haben
    spiel.kampfwurfEintragen(ben.id, a2!.id, { attacke: 19, parade: 20, trefferpunkte: 6 });
    expect(spiel.offeneAnforderungen).toEqual([]);
    const post = spiel.holePost();
    expect(post).toHaveLength(1);
    expect(post[0]).toMatch(/^\[Kampfrunde\]/);
    expect(post[0]).toContain("Alrik -> Riesenratte 1: Treffer mit Übungsklinge, 6 Trefferpunkte, 5 Schadenspunkte");
    expect(post[0]).toContain("Bela -> Riesenratte 1: verfehlt");
    expect(post[0]).toMatch(/Riesenratte 1 trifft Bela/);
    expect(spiel.meisterSicht().npcs[0]!.lebensenergie!.aktuell).toBe(5);
  });

  it("wertet sofort aus, wenn kein Spieler würfeln muss, und lässt Gefallene nicht mehr zuschlagen", () => {
    const { spiel, alrik } = aufbau([20]); // die Ratte verfehlt
    spiel.szeneWechseln("keller");
    const sofort = spiel.kampfrunde([], [{ npcId: "ratte_1", figurId: alrik.id }]);
    expect(sofort).toMatch(/Riesenratte 1 -> Alrik: verfehlt/);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(() => spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }, { figurId: alrik.id, npcId: "ratte_1" }], [])).toThrow(/nur eine Attacke/);
  });

  it("lässt Gegner mit mehreren Attacken mehrmals zuschlagen, der Held pariert nur einmal", () => {
    const a = structuredClone(ABENTEUER);
    Object.assign(a.npcs[0]!.werte!, { attacken: 2, angriffe: [{ name: "Biss", trefferpunkte: "2W6" }, { name: "Schwanz", trefferpunkte: "1W6" }] });
    expect(pruefeAbenteuer(a)).toEqual([]);
    const { spiel, anna, alrik } = aufbau([5, 5, 3], a); // zwei Attacken, dann 1W6 des Schwanzschlags
    spiel.szeneWechseln("keller");
    expect(spiel.kurzstand()).toContain("2 Attacken je Kampfrunde, alle 2 im selben Aufruf von kampfrunde eintragen, nicht mit npc_angriff, verschiedene Arten: Biss, Schwanz");
    const g = (...arten: (string | undefined)[]) => arten.map((angriff) => ({ npcId: "ratte_1", figurId: alrik.id, angriff }));
    expect(() => spiel.kampfrunde([], g("Biss", "Schwanz", undefined))).toThrow(/nur 2 Attacken/);
    expect(() => spiel.kampfrunde([], g("Biss", "Biss"))).toThrow(/nur einmal/);
    expect(() => spiel.kampfrunde([], g("Tritt"))).toThrow(/Vorhanden: Biss, Schwanz/);
    spiel.kampfrunde([], g("Biss", "Schwanz"));
    const [karte] = spiel.spielerSicht(anna.id).anforderungen;
    spiel.kampfwurfEintragen(anna.id, karte!.id, { parade: 1 });
    expect(spiel.holePost()[0]).toMatch(/\(Biss\): pariert[^]*trifft Alrik: 3 Trefferpunkte, 2 Schadenspunkte/);
  });

  it("lässt Wehrlose nicht parieren, Helden wie Gegner", () => {
    const { spiel, anna, ben, alrik, bela } = aufbau([5, 4]); // nur Attacke und Trefferpunkte der Ratte, keine Parade
    spiel.szeneWechseln("keller");
    expect(() => spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], [], ["ratte_9"])).toThrow(/ratte_9/);
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], [{ npcId: "ratte_1", figurId: bela.id }], ["ratte_1", bela.id]);
    expect(spiel.spielerSicht(ben.id).anforderungen).toEqual([]);
    expect(spiel.spielerSicht(anna.id).anforderungen[0]!.kampf!.hinweise).toEqual([expect.stringMatching(/Riesenratte 1 kann .* nicht parieren/)]);
    spiel.kampfwurfEintragen(anna.id, spiel.offeneAnforderungen[0]!.id, { attacke: 5, trefferpunkte: 3 });
    expect(spiel.holePost()[0]).toMatch(/Treffer mit Übungsklinge[\s\S]*trifft Bela: 6 Trefferpunkte/);
  });

  it("lenkt den Schlag auf einen anderen Gegner der Runde, wenn das Ziel schon liegt", () => {
    // Attacke von Ratte 2 verfehlt; Parade von Ratte 1 misslingt, dann die von Ratte 2.
    const { spiel, anna, ben, alrik, bela } = aufbau([20, 20, 20]);
    spiel.szeneWechseln("keller");
    spiel.wertAendern("ratte_1", "lebensenergie", -9, "Test");
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }, { figurId: bela.id, npcId: "ratte_1" }], [{ npcId: "ratte_2", figurId: alrik.id }]);
    const [a1, a2] = spiel.offeneAnforderungen;
    spiel.kampfwurfEintragen(anna.id, a1!.id, { attacke: 5, trefferpunkte: 3 });
    spiel.kampfwurfEintragen(ben.id, a2!.id, { attacke: 5, trefferpunkte: 3 });
    expect(spiel.holePost().at(-1)).toMatch(/Bela -> Riesenratte 2 \(Riesenratte 1 lag schon am Boden\): Treffer/);
    expect(spiel.meisterSicht().npcs.map((n) => n.lebensenergie!.aktuell)).toEqual([-3, 6]);
  });

  it("lässt den Schlag verfallen, wenn kein Gegner der Runde mehr steht", () => {
    const { spiel, anna, ben, alrik, bela } = aufbau([20]);
    spiel.szeneWechseln("keller");
    spiel.wertAendern("ratte_1", "lebensenergie", -9, "Test");
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }, { figurId: bela.id, npcId: "ratte_1" }], []);
    const [a1, a2] = spiel.offeneAnforderungen;
    spiel.kampfwurfEintragen(anna.id, a1!.id, { attacke: 5, trefferpunkte: 3 });
    spiel.kampfwurfEintragen(ben.id, a2!.id, { attacke: 5, trefferpunkte: 3 });
    expect(spiel.holePost().at(-1)).toContain("Bela -> Riesenratte 1: Riesenratte 1 liegt schon am Boden.");
  });

  it("wird als Ganzes gestrichen, wenn die Leitung einen Wurf streicht", () => {
    const { spiel, alrik, bela } = aufbau();
    spiel.szeneWechseln("keller");
    spiel.holePost();
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }, { figurId: bela.id, npcId: "ratte_1" }], []);
    spiel.anforderungAbbrechen(spiel.offeneAnforderungen[0]!.id);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(spiel.holePost()[0]).toMatch(/Gestrichen/);
    expect(spiel.meisterSicht().npcs[0]!.lebensenergie!.aktuell).toBe(10);
  });
});

describe("Würfel-Knopf", () => {
  it("lässt den Server würfeln, zählt sofort und rechnet den Zuschlag der Waffe selbst dazu", () => {
    // Serverwürfe: Attacke 5, Parade der Ratte 20, Trefferpunkte 4 Augen
    const { spiel, anna, ben, alrik } = aufbau([5, 20, 4]);
    spiel.szeneWechseln("keller");
    spiel.attackeAnfordern(alrik.id, "ratte_1");
    const id = spiel.offeneAnforderungen[0]!.id;
    expect(() => spiel.wuerfleFuer(ben.id, id)).toThrow(/anderen Spieler/);
    spiel.wuerfleFuer(anna.id, id);
    expect(spiel.offeneAnforderungen[0]).toMatchObject({ id, wuerfel: "1W6+2" });
    spiel.wuerfleFuer(anna.id, id);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(spiel.holePost().at(-1)).toMatch(/6 Trefferpunkte, 5 Schadenspunkte/);
  });

  it("würfelt in der Kampfrunde alle Würfel der Karte", () => {
    // Serverwürfe: Attacke der Ratte 1 (trifft), dann für Alrik Attacke 5, Parade 20, Schaden 4; Parade der Ratte 20, Trefferpunkte der Ratte 3
    const { spiel, anna, alrik } = aufbau([1, 5, 20, 4, 20, 3]);
    spiel.szeneWechseln("keller");
    spiel.holePost();
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], [{ npcId: "ratte_1", figurId: alrik.id }]);
    spiel.wuerfleFuer(anna.id, spiel.offeneAnforderungen[0]!.id);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(spiel.holePost()[0]).toMatch(/Alrik -> Riesenratte 1: Treffer[\s\S]*Riesenratte 1 trifft Alrik/);
  });
});

describe("Waffen des Abenteuers", () => {
  const MIT_WAFFEN: Abenteuer = {
    ...ABENTEUER,
    waffen: [
      { name: "Schwere Hacke", trefferpunkte: "1W6+4", attacke: -3, parade: -2 },
      { name: "Rostklinge", trefferpunkte: "1W6+4", bruchfaktor: 6 },
    ],
  };
  const start = (wuerfe: number[], waffe: string) => {
    const a = aufbau(wuerfe, MIT_WAFFEN);
    a.spiel.szeneWechseln("keller");
    a.spiel.gegenstandBewegen({ gegenstand: "Übungsklinge", von: a.alrik.id, nach: "verbraucht" });
    a.spiel.gegenstandBewegen({ gegenstand: waffe, von: "neu", nach: a.alrik.id });
    a.spiel.holePost();
    return a;
  };

  it("bringen ihre Werte mit und stehen im Auftrag und im Stand", () => {
    const { spiel, anna, alrik } = start([], "Schwere Hacke");
    expect(spiel.figurVon(anna.id)!.waffen).toEqual([MIT_WAFFEN.waffen![0]]);
    expect(spiel.kurzstand()).toContain("Schwere Hacke (1W6+4, AT −3, PA −2)");
    expect(systemprompt(MIT_WAFFEN)).toContain("Rostklinge (1W6+4, kann zerbrechen)");
    expect(pruefeAbenteuer({ ...MIT_WAFFEN, waffen: [{ name: "X", trefferpunkte: "viel", bruchfaktor: 1 }] })).toHaveLength(2);
  });

  it("senken Attacke und Parade in der Kampfrunde", () => {
    // Serverwürfe: Attacke der Ratte 1 (trifft), Trefferpunkte der Ratte 3
    const { spiel, anna, alrik } = start([1, 3], "Schwere Hacke");
    const { attacke, parade } = spiel.figurVon(anna.id)!;
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], [{ npcId: "ratte_1", figurId: alrik.id }]);
    const a = spiel.spielerSicht(anna.id).anforderungen[0]!;
    expect(a.kampf!.hinweise).toEqual([`Schwere Hacke: Attacke ${attacke - 3} statt ${attacke}, Parade ${parade - 2} statt ${parade}.`]);
    // Beide Würfe reichten ohne den Abzug gerade noch.
    spiel.kampfwurfEintragen(anna.id, a.id, { attacke, parade, trefferpunkte: 4 });
    expect(spiel.holePost()[0]).toMatch(/verfehlt[\s\S]*Riesenratte 1 trifft Alrik/);
  });

  it("zerbrechen nach einem parierten Schlag bis zum Bruchfaktor, sonst nicht", () => {
    // Serverwürfe: Parade der Ratte 1 (gelingt), 2W6 = 7: hält. Zweite Runde: Parade 1, 2W6 = 6: zerbricht.
    const { spiel, anna, alrik } = start([1, 3, 4, 1, 3, 3], "Rostklinge");
    for (const bricht of [false, true]) {
      spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], []);
      spiel.kampfwurfEintragen(anna.id, spiel.offeneAnforderungen[0]!.id, { attacke: 2, trefferpunkte: 4 });
      expect(spiel.holePost()[0]!.includes("ZERBRICHT Rostklinge")).toBe(bricht);
      expect(spiel.figurVon(anna.id)!.waffen).toHaveLength(bricht ? 0 : 1);
    }
  });

  it("schlagen nicht mehr zu, wenn sie vorher bei der eigenen Parade zerbrochen sind", () => {
    // Serverwürfe: Attacke der Ratte 1 (trifft), 2W6 = 2: zerbricht
    const { spiel, anna, alrik } = start([1, 1, 1], "Rostklinge");
    spiel.figurVon(anna.id)!.eigenschaften.mut = 1;
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], [{ npcId: "ratte_1", figurId: alrik.id }]);
    spiel.kampfwurfEintragen(anna.id, spiel.offeneAnforderungen[0]!.id, { attacke: 2, parade: 2, trefferpunkte: 4 });
    expect(spiel.holePost()[0]).toMatch(/pariert \(Wurf 2\)\. Dabei ZERBRICHT Rostklinge von Alrik[\s\S]*kein Schlag, Rostklinge ist zerbrochen/);
  });
});

describe("Versetzte Figuren", () => {
  it("finden zurück, auch wenn der Spielleiter ihren alten Ort nennt", () => {
    const { spiel } = aufbau();
    spiel.npcVersetzen("ratte_1", "stube", "keller"); // noch nicht im Spiel, trotzdem mit Nummer
    expect(spiel.npcVersetzen("ratte_1", "keller", "keller")).toContain("ist jetzt in keller");
    spiel.szeneWechseln("keller");
    expect(spiel.meisterSicht().npcs.map((n) => n.id).sort()).toEqual(["ratte_1", "ratte_2"]);
    expect(() => spiel.npcVersetzen("ratte_9", "stube", "stube")).toThrow(/ratte_1 in keller/);
  });
});

describe("Erzählstufe", () => {
  it("lässt sich im Spiel umstellen und steht im Stand für den Spielleiter", () => {
    const { spiel, speicher } = aufbau();
    expect(spiel.kurzstand()).toContain("Erzählstufe: normal");
    spiel.kampfstilSetzen("knapp");
    expect(spiel.kurzstand()).toContain("Erzählstufe: knapp");
    expect(spiel.tischSicht().kampfstil).toBe("knapp");
    expect(new Spiel(ABENTEUER, speicher).kampfstil).toBe("knapp");
    expect(() => spiel.kampfstilSetzen("laut" as never)).toThrow(/erlaubt/);
  });
});

describe("Waffen", () => {
  it("wechseln zwischen Helden den Bogen, und nur der neue Besitzer kann damit angreifen", () => {
    const { spiel, anna, ben, alrik, bela } = aufbau();
    spiel.szeneWechseln("keller");
    expect(fuehreWerkzeugAus(spiel, "gegenstand_bewegen", { gegenstand: "Übungsklinge", von: alrik.id, nach: bela.id }).fehler).toBe(false);
    expect(spiel.figurVon(anna.id)!.waffen).toEqual([]);
    expect(spiel.figurVon(ben.id)!.waffen.map((w) => w.name)).toEqual(["Übungsklinge", "Übungsklinge"]);
    expect(fuehreWerkzeugAus(spiel, "attacke_anfordern", { held: alrik.id, npc: "ratte_1" })).toMatchObject({ fehler: true, text: expect.stringContaining("keine") });
    expect(spiel.kurzstand()).toContain("Alrik (" + alrik.id + "): LE 32/32, handlungsfaehig, Waffen: unbewaffnet");
    expect(fuehreWerkzeugAus(spiel, "gegenstand_bewegen", { gegenstand: "Übungsklinge", von: alrik.id, nach: bela.id }).fehler).toBe(true);
  });

  it("kommen nur aus der Waffenliste und beachten die Grenzen des Heldentyps", () => {
    const { spiel, anna, alrik } = aufbau();
    expect(spiel.gegenstandBewegen({ gegenstand: "Haumesser", von: "neu", nach: alrik.id })).toContain("Haumesser (1W6+3)");
    expect(spiel.ereignisseFuer(alrik.spielerId).at(-1)).toMatchObject({ grund: "Damit kannst du angreifen: 1W6+3" });
    expect(spiel.gegenstandBewegen({ gegenstand: "Zweihänder", von: "neu", nach: alrik.id })).toContain("Als Gepäck gebucht");
    expect(alrik.waffen.map((w) => w.name)).toEqual(["Übungsklinge", "Haumesser"]);
    spiel.gegenstandBewegen({ gegenstand: "Übungsklinge", von: alrik.id, nach: "verbraucht" });
    expect(spiel.figurVon(anna.id)!.waffen.map((w) => w.name)).toEqual(["Haumesser"]);
    const cora = spiel.spielerAnlegen("Cora");
    const magier = spiel.heldErschaffen(cora.id, { ...HELD, name: "Zara", heldentyp: "magier", wuerfe: { ...HELD.wuerfe, klugheit: 5, charisma: 5 }, waffe: undefined }).figur;
    expect(() => spiel.gegenstandBewegen({ gegenstand: "Haumesser", von: alrik.id, nach: magier.id })).toThrow(/zu schwer/);
  });
});

describe("Spieler entfernen", () => {
  it("nimmt Held, Link und offene Würfe mit und sagt dem Spielleiter Bescheid", () => {
    const { spiel, anna, ben, alrik } = aufbau();
    spiel.probeAnfordern(alrik.id, "mut", 0, "Test");
    spiel.spielerEntfernen(anna.id);
    expect(spiel.spielerMitToken(anna.token)).toBeUndefined();
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(spiel.tischSicht().gruppe.map((g) => g.name)).toEqual(["Bela"]);
    expect(spiel.holePost().at(-1)).toMatch(/Alrik .* hat die Gruppe verlassen/);
    expect(() => spiel.spielerSicht(anna.id)).toThrow(/Unbekannter Spieler/);
    expect(spiel.spielerSicht(ben.id).gruppe).toHaveLength(1);
  });
});

describe("Zustand", () => {
  it("übersteht einen Neustart", () => {
    const { speicher, spiel, anna, alrik } = aufbau();
    spiel.wertAendern(alrik.id, "lebensenergie", -27, "Falle");
    spiel.probeAnfordern(alrik.id, "klugheit", 0, "Rätsel");
    const neu = new Spiel(ABENTEUER, speicher);
    expect(neu.phase).toBe("spiel");
    expect(neu.spielerSicht(anna.id).figur!.lebensenergie.aktuell).toBe(5);
    expect(neu.spielerSicht(anna.id).gruppe[0]!.zustand).toBe("bewusstlos");
    expect(neu.offeneAnforderungen).toHaveLength(1);
  });

  it("heilt nicht über das Maximum und lässt keine Schulden zu", () => {
    const { spiel, alrik } = aufbau();
    expect(spiel.wertAendern(alrik.id, "lebensenergie", 5, "Trank")).toMatch(/32 -> 32/);
    expect(() => spiel.wertAendern(alrik.id, "silbertaler", -21, "Zeche")).toThrow(/nicht unter 0/);
    expect(() => spiel.wertAendern(alrik.id, "astralenergie", -1, "Zauber")).toThrow(/keine Astralenergie/);
  });

  it("verteilt beim Abschluss Abenteuerpunkte und hebt die Stufe", () => {
    const { spiel, anna } = aufbau();
    // Erst vorgemerkt: Die Spieler kommen vor dem Ende noch einmal zu Wort.
    expect(spiel.abschliessen()).toMatch(/Noch nicht abgeschlossen[\s\S]*Alrik: 20 Silbertaler/);
    expect(spiel.abschliessen()).toMatch(/Noch nicht abgeschlossen/);
    expect(spiel.phase).toBe("spiel");
    expect(spiel.tischSicht().schluss).toBeUndefined();
    spiel.aktion(anna.id, "Wir teilen gerecht.");
    spiel.abschliessen();
    expect(spiel.figurVon(anna.id)).toMatchObject({ abenteuerpunkte: 100, stufe: 2 });
    expect(spiel.tischSicht().schluss).toMatchObject({ gegner: 0, helden: [{ name: "Alrik", abenteuerpunkte: 100, ansagen: 1 }, { name: "Bela", ansagen: 0 }] });
    expect(spiel.phase).toBe("beendet");
  });

  it("teilt Gruppenpunkte nach der Schlussszene unter den Überlebenden auf", () => {
    const start = ABENTEUER.startSzeneId;
    const mit = (abenteuerpunkteGruppe: Record<string, number>) => ({ ...ABENTEUER, abschluss: { bedingung: "", belohnung: "", abenteuerpunkteGruppe } });
    const { spiel, anna, alrik, bela } = aufbau([], mit({ [start]: 75 }));
    const tot = spiel.heldErschaffen(spiel.spielerAnlegen("Caro").id, { ...HELD, name: "Caro" }).figur;
    spiel.wertAendern(tot.id, "lebensenergie", -tot.lebensenergie.max, "Treffer");
    expect(spiel.abschliessen()).toContain("Die 38 Abenteuerpunkte je Held");
    spiel.aktion(anna.id, "Wir ziehen heim.");
    spiel.abschliessen();
    expect([alrik, bela, tot].map((f) => f.abenteuerpunkte)).toEqual([38, 38, 0]);

    const anderswo = ABENTEUER.szenen.find((s) => s.id !== start)!.id;
    expect(() => aufbau([], mit({ [anderswo]: 75 })).spiel.abschliessen()).toThrow(/keine Schlussszene/);
    expect(pruefeAbenteuer(mit({ [start]: 75 }))).toEqual([]);
    expect(pruefeAbenteuer(mit({ nirgends: 75 }))).toEqual([expect.stringContaining("nirgends")]);
  });

  it("füllt beim Abschluss Lebens- und Astralenergie auf, Tote bleiben tot", () => {
    const { spiel, anna, alrik, bela } = aufbau();
    const caro = spiel.spielerAnlegen("Caro");
    const tot = spiel.heldErschaffen(caro.id, { ...HELD, name: "Caro" }).figur;
    alrik.astralenergie = { aktuell: 0, max: 30 };
    spiel.wertAendern(alrik.id, "lebensenergie", -10, "Treffer");
    spiel.wertAendern(bela.id, "lebensenergie", 3 - bela.lebensenergie.aktuell, "Treffer"); // bewusstlos
    spiel.wertAendern(tot.id, "lebensenergie", -tot.lebensenergie.max, "Treffer");
    spiel.abschliessen();
    expect(alrik.lebensenergie.aktuell).toBe(22); // nur vorgemerkt, noch keine Erholung
    spiel.aktion(anna.id, "Wir ziehen heim.");
    expect(spiel.abschliessen()).toContain("lebensenergie 22 -> 32");
    expect(alrik).toMatchObject({ lebensenergie: { aktuell: 32 }, astralenergie: { aktuell: 30 } });
    expect(bela.lebensenergie.aktuell).toBe(bela.lebensenergie.max);
    expect(tot.lebensenergie.aktuell).toBe(0);
  });
});

/** Sprachmodell, das vorgegebene Antworten abspielt und die Anfragen mitschreibt. */
class Drehbuch implements Llm {
  anfragen: LlmAnfrage[] = [];
  constructor(private antworten: (ReturnType<typeof antwort> | Error)[]) {}
  async antworte(anfrage: LlmAnfrage, beiText: (delta: string) => void) {
    this.anfragen.push(structuredClone(anfrage));
    const a = this.antworten.shift();
    if (!a) throw new Error("Drehbuch zu Ende");
    if (a instanceof Error) throw a;
    for (const b of a.content) if (b.type === "text") beiText(b.text);
    return a;
  }
}

describe("Spielleiter", () => {
  it("fordert einen Wurf an, wartet auf den Spieler und erzählt dann weiter", async () => {
    const { speicher, spiel, anna, alrik } = aufbau();
    const llm = new Drehbuch([
      antwort([{ type: "tool_use", id: "t1", name: "probe_anfordern", input: { held: alrik.id, wert: "mut", zuschlag: 0, grund: "Knarren" } }], "tool_use"),
      antwort([{ type: "text", text: "Würfle!" }]),
      antwort([{ type: "text", text: "Alrik bleibt standhaft." }]),
    ]);
    const meister = new Meister(ABENTEUER, spiel, speicher, llm);
    const runde = new Runde(spiel, meister);

    spiel.aktion(anna.id, "Ich lausche an der Tür.");
    await runde.anstossen();
    expect(llm.anfragen).toHaveLength(2);
    expect(llm.anfragen[0]!.system).toContain("GEHEIM-HINTERGRUND");
    expect(llm.anfragen[0]!.messages[0]!.content).toMatch(/<stand>[\s\S]*Alrik \(held_\d+\): LE 32\/32[\s\S]*Ich lausche/);
    expect(spiel.offeneAnforderungen).toHaveLength(1);

    spiel.wurfEintragen(anna.id, spiel.offeneAnforderungen[0]!.id, 4);
    await runde.anstossen();
    expect(llm.anfragen).toHaveLength(3);
    const verlauf = llm.anfragen[2]!.messages;
    expect(verlauf.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(verlauf[2]!.content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: expect.stringContaining("angefordert"), is_error: false },
    ]);
    expect(verlauf[4]!.content).toContain("[Wurf] Alrik: Probe auf Mut 11, Wurf 4: gelungen.");
    const erzaehlt = spiel.ereignisseFuer().flatMap((e) => (e.art === "erzaehlung" ? [e.text] : []));
    expect(erzaehlt).toEqual(["Würfle!", "Alrik bleibt standhaft."]);
    // Der Verlauf liegt in der Datenbank und wird nach einem Neustart fortgesetzt.
    expect(speicher.verlauf()).toHaveLength(6);
  });

  it("gibt Fehler in Werkzeugaufrufen an das Modell zurück", () => {
    const { spiel, alrik } = aufbau();
    expect(fuehreWerkzeugAus(spiel, "probe_anfordern", { held: alrik.id, wert: "glueck", zuschlag: 0, grund: "x" })).toMatchObject({ fehler: true, text: expect.stringContaining("erlaubt sind") });
    expect(fuehreWerkzeugAus(spiel, "szene_wechseln", { nach: "mond", helden: "alle" })).toMatchObject({ fehler: true, text: expect.stringContaining("Möglich: keller") });
    expect(fuehreWerkzeugAus(spiel, "wert_aendern", { ziel: alrik.id, feld: "silbertaler", aenderung: "5", grund: "x" }).fehler).toBe(true);
    expect(fuehreWerkzeugAus(spiel, "attacke_anfordern", { held: alrik.id, npc: "ratte_1" }).fehler).toBe(true); // Ratte ist nicht hier
    expect(spiel.offeneAnforderungen).toEqual([]);
  });

  it("führt abgeschnittene Werkzeugaufrufe nicht aus", async () => {
    const { speicher, spiel, anna, alrik } = aufbau();
    const llm = new Drehbuch([
      antwort([{ type: "tool_use", id: "t1", name: "wert_aendern", input: { ziel: alrik.id, feld: "silbertaler", aenderung: 5, grund: "x" } }], "max_tokens"),
    ]);
    const runde = new Runde(spiel, new Meister(ABENTEUER, spiel, speicher, llm));
    spiel.aktion(anna.id, "Ich suche Geld.");
    await runde.anstossen();
    expect(spiel.figurVon(anna.id)!.silbertaler).toBe(20);
    expect(speicher.verlauf<{ role: string }>().at(-1)!.role).toBe("assistant");
  });

  it("meldet einen Ausfall am Tisch und setzt danach denselben Zug fort", async () => {
    const { speicher, spiel, anna } = aufbau();
    const llm = new Drehbuch([new Error("kaputt"), new Error("kaputt"), new Error("kaputt"), antwort([{ type: "text", text: "Weiter geht es." }])]);
    const runde = new Runde(spiel, new Meister(ABENTEUER, spiel, speicher, llm));
    spiel.aktion(anna.id, "Hallo?");
    await runde.anstossen();
    expect(spiel.ereignisseFuer().at(-1)).toMatchObject({ art: "system", text: expect.stringContaining("antwortet nicht") });
    await runde.anstossen();
    expect(spiel.ereignisseFuer().at(-1)).toMatchObject({ art: "erzaehlung", text: "Weiter geht es." });
    expect(llm.anfragen[3]!.messages).toHaveLength(1);
  });
});

describe("Spielleiter über Claude Code", () => {
  const erzaehlt = (spiel: Spiel) => spiel.ereignisseFuer().flatMap((e) => (e.art === "erzaehlung" ? [e.text] : []));
  const text = (t: string) => ({ type: "assistant", session_id: "s1", parent_tool_use_id: null, message: { content: [{ type: "text", text: t }] } });
  const ende = { type: "result", subtype: "success", is_error: false, session_id: "s1" };

  it("gibt nur die Spielwerkzeuge frei und setzt die Sitzung beim nächsten Zug fort", async () => {
    const { speicher, spiel, anna } = aufbau();
    const aufrufe: Parameters<Abfrage>[0][] = [];
    const abfrage: Abfrage = async function* (p) {
      aufrufe.push(p);
      yield { type: "system", subtype: "init", session_id: "s1" };
      yield text(`Antwort ${aufrufe.length}`);
      yield ende;
    };
    const runde = new Runde(spiel, new ClaudeCodeMeister(ABENTEUER, spiel, speicher, abfrage));
    spiel.aktion(anna.id, "Ich sehe mich um.");
    await runde.anstossen();
    spiel.aktion(anna.id, "Und weiter?");
    await runde.anstossen();

    expect(erzaehlt(spiel)).toEqual(["Antwort 1", "Antwort 2"]);
    const o = aufrufe[0]!.options;
    expect(o).toMatchObject({ tools: [], permissionMode: "dontAsk", settingSources: [], strictMcpConfig: true });
    expect(o.allowedTools).toContain("mcp__dsa__probe_anfordern");
    expect(o.allowedTools!.every((t) => t.startsWith("mcp__dsa__"))).toBe(true);
    expect(o.systemPrompt).toContain("GEHEIM-HINTERGRUND");
    expect(o.resume).toBeUndefined();
    expect(aufrufe[1]!.options.resume).toBe("s1");
    expect(aufrufe[1]!.prompt).toContain("Und weiter?");
  });

  it("lässt Bemerkungen vor Werkzeugaufrufen weg, aber keine längere Erzählung", async () => {
    const { speicher, spiel, anna } = aufbau();
    const lang = "Knarrend öffnet sich die Tür. ".repeat(6).trim();
    const werkzeug = { type: "assistant", session_id: "s1", parent_tool_use_id: null, message: { content: [{ type: "tool_use" }] } };
    const abfrage: Abfrage = async function* () {
      for (const t of ["Regular round then.", lang]) {
        yield text(t);
        yield werkzeug;
      }
      yield text("Was tut ihr?");
      yield ende;
    };
    const meister = new ClaudeCodeMeister(ABENTEUER, spiel, speicher, abfrage);
    const verworfen: unknown[] = [];
    meister.beiTeil = (t) => verworfen.push(t);
    spiel.aktion(anna.id, "Ich öffne die Tür.");
    await new Runde(spiel, meister).anstossen();
    expect(erzaehlt(spiel)).toEqual([lang, "Was tut ihr?"]);
    expect(verworfen).toEqual([null]);
  });

  it("erzählt nichts, wenn der Text nur aus unsichtbaren Zeichen besteht", async () => {
    const { speicher, spiel, anna } = aufbau();
    const abfrage: Abfrage = async function* () {
      yield text("\u200b");
      yield ende;
    };
    const meister = new ClaudeCodeMeister(ABENTEUER, spiel, speicher, abfrage);
    const verworfen: unknown[] = [];
    meister.beiTeil = (t) => verworfen.push(t);
    spiel.aktion(anna.id, "Ich greife an.");
    await new Runde(spiel, meister).anstossen();
    expect(erzaehlt(spiel)).toEqual([]);
    expect(verworfen).toEqual([null]);
  });

  it("wiederholt nach einem Abbruch mitten im Zug nicht die Eingabe, sondern setzt fort", async () => {
    const { speicher, spiel, anna } = aufbau();
    const prompts: string[] = [];
    const abfrage: Abfrage = async function* (p) {
      prompts.push(p.prompt);
      if (prompts.length === 1) throw new Error("nicht angemeldet");
      yield text("Halb");
      if (prompts.length === 2) throw new Error("Verbindung weg");
      yield ende;
    };
    const runde = new Runde(spiel, new ClaudeCodeMeister(ABENTEUER, spiel, speicher, abfrage));
    spiel.aktion(anna.id, "Ich klopfe.");
    await runde.anstossen(); // scheitert vor jeder Antwort
    await runde.anstossen(); // scheitert nach der ersten Antwort
    // Neustart des Servers: der offene Zug steht in der Datenbank.
    const neu = new Runde(spiel, new ClaudeCodeMeister(ABENTEUER, spiel, speicher, abfrage));
    await neu.anstossen();
    expect(prompts[1]).toBe(prompts[0]);
    expect(prompts[0]).toContain("Ich klopfe.");
    expect(prompts[2]).toMatch(/unterbrochen/);
    expect(spiel.ereignisseFuer().filter((e) => e.art === "system" && e.text.includes("antwortet nicht"))).toHaveLength(2);
    await neu.anstossen();
    expect(prompts).toHaveLength(3);
  });
});

describe("Schnellwahl", () => {
  const mitWaechter = (bedingung?: string): Abenteuer => ({
    ...ABENTEUER,
    szenen: ABENTEUER.szenen.map((s) => (s.id === "keller" ? { ...s, npcs: s.npcs.map((n) => ({ ...n, bedingung })) } : s)),
  });

  it("nennt Figuren erst, wenn die Runde von ihnen gehört hat, und zuerst ohne ihre Zahl", () => {
    const { spiel, anna } = aufbau();
    const ziele = () => spiel.spielerSicht(anna.id).figurenHier;
    spiel.szeneWechseln("keller");
    expect(ziele()).toEqual([]);
    spiel.aktion(anna.id, "Ist hier eine Riesenratte?"); // Raten verrät nichts
    spiel.erzaehle("Ein Riesenrattenfell liegt hier.");
    expect(ziele()).toEqual([]);
    spiel.erzaehle("Zwei Augenpaare: Riesenratten!");
    expect(ziele()).toEqual(["Riesenratte"]);
    spiel.erzaehle("Riesenratte 2 faucht.");
    expect(ziele()).toEqual(["Riesenratte", "Riesenratte 2"]);
    spiel.szeneWechseln("stube");
    expect(ziele()).toEqual([]);
  });

  it("verrät Figuren nicht, die nur unter einer Bedingung auftreten", () => {
    const { spiel, anna } = aufbau([], mitWaechter("GEHEIM: nur bei Lärm"));
    spiel.szeneWechseln("keller");
    spiel.erzaehle("Von einer Riesenratte keine Spur.");
    expect(spiel.spielerSicht(anna.id).figurenHier).toEqual([]);
  });

  it("meldet einen Kampf, solange ein Gegner steht und die Gruppe dort ist", () => {
    const { spiel, anna, alrik } = aufbau([19, 19]);
    spiel.szeneWechseln("keller");
    expect(spiel.spielerSicht(anna.id).imKampf).toBe(false);
    spiel.kampfrunde([], [{ npcId: "ratte_1", figurId: alrik.id }]);
    expect(spiel.spielerSicht(anna.id)).toMatchObject({ imKampf: true, figurenHier: expect.arrayContaining(["Riesenratte 1"]) });
    spiel.szeneWechseln("stube");
    expect(spiel.spielerSicht(anna.id).imKampf).toBe(false);
  });
});

describe("Bilder", () => {
  it("zeigt Szenen erst nach dem Betreten und Figuren erst dort, wo sie sind", () => {
    const { spiel } = aufbau();
    spiel.setzeBilder(["szene-stube", "szene-keller", "npc-ratte"]);
    expect(spiel.tischSicht().bilder).toEqual({ szenen: { stube: "/bilder/szene-stube.png" }, figuren: [] });
    expect(spiel.bildErlaubt("szene-stube")).toBe(true);
    expect(spiel.bildErlaubt("szene-keller")).toBe(false);
    expect(spiel.bildErlaubt("npc-ratte")).toBe(false);

    spiel.szeneWechseln("keller");
    const bilder = spiel.tischSicht().bilder!;
    expect(Object.keys(bilder.szenen)).toEqual(["stube", "keller"]);
    expect(bilder.figuren).toEqual([{ name: "Riesenratte", bild: "/bilder/npc-ratte.png", anzahl: 2, besiegt: false }]);
    expect(spiel.bildErlaubt("szene-keller")).toBe(true);
    expect(spiel.bildErlaubt("npc-ratte")).toBe(true);
    expect(spiel.bildErlaubt("npc-drache")).toBe(false);
  });

  it("bleibt weg, wenn es zum Abenteuer keine Bilder gibt", () => {
    expect(aufbau().spiel.tischSicht().bilder).toBeUndefined();
  });
});

describe("Verbesserungen", () => {
  it("hält Notizen des Spielleiters fest, ohne dass die Runde etwas davon sieht", () => {
    const { spiel, speicher } = aufbau();
    const vorher = spiel.ereignisseFuer().length;
    const r = fuehreWerkzeugAus(spiel, "verbesserung_notieren", { bereich: "stand", gefehlt: "Tageszeit unbekannt", vorschlag: "Uhrzeit im Stand" });
    expect(r.fehler).toBe(false);
    expect(speicher.verbesserungen()).toMatchObject([{ szeneId: "stube", bereich: "stand", gefehlt: "Tageszeit unbekannt", vorschlag: "Uhrzeit im Stand" }]);
    expect(speicher.verbesserungen()[0]!.ereignisId).toBe(speicher.ereignisse().at(-1)!.id);
    expect(spiel.ereignisseFuer()).toHaveLength(vorher);
    expect(JSON.stringify([spiel.tischSicht(), spiel.leitungSicht()])).not.toContain("Tageszeit");
  });

  it("schreibt abgelehnte Werkzeugaufrufe von selbst mit", () => {
    const { spiel, speicher } = aufbau();
    expect(fuehreWerkzeugAus(spiel, "teleportieren", {}).fehler).toBe(true);
    expect(speicher.verbesserungen()).toMatchObject([{ bereich: "werkzeugfehler", gefehlt: "teleportieren: Unbekanntes Werkzeug: teleportieren" }]);
  });
});

describe("Handzettel", () => {
  const mitZettel: Abenteuer = {
    ...ABENTEUER,
    handzettel: [{ id: "brief", titel: "Ein Brief", beschreibung: "Hüte dich vor der Ratte.", wann: "GEHEIM-WANN" }],
  };

  it("zeigt Text und Bild erst, wenn der Spielleiter ihn vorlegt, und behält ihn", () => {
    const speicher = new Speicher();
    const spiel = new Spiel(mitZettel, speicher);
    spiel.setzeBilder(["zettel-brief"]);
    expect(spiel.tischSicht().handzettel).toEqual([]);
    expect(spiel.bildErlaubt("zettel-brief")).toBe(false);

    expect(fuehreWerkzeugAus(spiel, "handzettel_zeigen", { id: "brief" }).fehler).toBe(false);
    fuehreWerkzeugAus(spiel, "handzettel_zeigen", { id: "brief" });
    expect(spiel.ereignisseFuer().filter((e) => e.art === "handzettel")).toHaveLength(1);
    expect(spiel.bildErlaubt("zettel-brief")).toBe(true);
    expect(JSON.stringify([spiel.tischSicht(), spiel.ereignisseFuer()])).not.toContain("GEHEIM");

    const danach = new Spiel(mitZettel, speicher);
    expect(danach.tischSicht().handzettel).toEqual([{ id: "brief", titel: "Ein Brief", beschreibung: "Hüte dich vor der Ratte.", bild: undefined }]);
  });

  it("verlangt eine Beschreibung, damit er ohne Bild genügt", () => {
    const ohne = { ...mitZettel, handzettel: [{ ...mitZettel.handzettel![0]!, beschreibung: "" }] };
    expect(pruefeAbenteuer(ohne)).toContainEqual(expect.stringContaining("Beschreibung fehlt"));
  });
});

it("nennt dem Spielleiter die Waffen aus den geladenen Regeldaten", () => {
  expect(systemprompt(ABENTEUER)).toContain(regelwerk().waffen.map((w) => w.name).join(", "));
});

it("lässt den Spielleiter eine Szene nachschlagen, ohne sie aufzudecken", () => {
  const { spiel, speicher } = aufbau();
  spiel.setzeBilder(["szene-keller", "npc-ratte"]);
  const vorher = [spiel.tischSicht(), speicher.ereignisse().length];
  const r = fuehreWerkzeugAus(spiel, "szene_nachschlagen", { id: "keller" });
  expect(r).toMatchObject({ fehler: false, text: expect.stringContaining("Riesenratte") });
  expect([spiel.tischSicht(), speicher.ereignisse().length]).toEqual(vorher);
  expect(spiel.bildErlaubt("szene-keller")).toBe(false);
});

describe("Zaubern", () => {
  const mitMagier = (wuerfe: number[] = []) => {
    const a = aufbau(wuerfe);
    const cora = a.spiel.spielerAnlegen("Cora");
    const mira = a.spiel.heldErschaffen(cora.id, {
      name: "Mira", heldentyp: "magier", wuerfe: { mut: 1, klugheit: 5, charisma: 5, geschicklichkeit: 1, koerperkraft: 1 }, startkapitalWurf: 1,
    }).figur;
    a.spiel.szeneWechseln("keller");
    a.spiel.holePost();
    const wuerfle = (augen: number) => a.spiel.wurfEintragen(cora.id, a.spiel.offeneAnforderungen[0]!.id, augen);
    return { ...a, cora, mira, wuerfle };
  };

  it("lässt den Spieler würfeln, würfelt für das Opfer und zieht die Kosten auch beim Misslingen ab", () => {
    const { spiel, mira, wuerfle } = mitMagier([5, 6, 4, 6]); // Klugheit 12, Ratte: Monsterklasse 5
    spiel.zaubern(mira.id, "schlummerwort", "ratte_1");
    expect(spiel.offeneAnforderungen[0]).toMatchObject({ art: "zauber", wuerfel: "1W6" });
    expect(() => spiel.zaubern(mira.id, "schlummerwort", "ratte_1")).toThrow(/gerade schon/);
    wuerfle(4); // 5+6+5 = 16 gegen 16: nicht niedriger
    expect(spiel.holePost()[0]).toMatch(/misslungen, 4 Astralpunkte/);
    expect(mira.astralenergie?.aktuell).toBe(24);
    spiel.zaubern(mira.id, "schlummerwort", "ratte_1");
    wuerfle(4); // 4+6+5 = 15 gegen 16
    expect(spiel.holePost()[0]).toMatch(/gelungen, 4 Astralpunkte.*döst ein/);
  });

  it("warnt vor einem Zauber mit kaum Aussicht und zaubert erst nach der nächsten Ansage am Tisch", () => {
    const { spiel, ben, mira } = mitMagier();
    mira.eigenschaften.klugheit = 6; // 2W6 + 5 < 1W6 + 6 gelingt in 20 von 216 Fällen
    expect(spiel.zaubern(mira.id, "schlummerwort", "ratte_1", undefined, true)).toMatch(/Noch nicht gezaubert.*Kosten: 4 von 28.*Aussicht: kaum/);
    for (let i = 0; i < 2; i++) expect(spiel.zaubern(mira.id, "schlummerwort", "ratte_1")).toMatch(/nichts ist abgezogen.*Aussicht: kaum/);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(mira.astralenergie?.aktuell).toBe(28);
    spiel.aktion(ben.id, "Wir bleiben dabei, Mira soll zaubern.");
    spiel.zaubern(mira.id, "schlummerwort", "ratte_1");
    expect(spiel.offeneAnforderungen[0]?.text).toMatch(/Aussicht: kaum/);
  });

  it("hängt Kosten und Aussicht an die Nachricht, wenn ein Zauberkundiger seinen Zauber nennt", () => {
    const { spiel, cora, ben } = mitMagier();
    spiel.aktion(cora.id, "Was kostet mich Schlummerwort gegen die Ratte?");
    expect(spiel.holePost()[0]).toMatch(/schlummerwort gegen .* in keller: kostet 4 Astralpunkte \(vorhanden: 28\), Aussicht: gut/);
    spiel.aktion(cora.id, "Ich sehe mich um.");
    spiel.aktion(ben.id, "Kann Mira nicht Schlummerwort sprechen?");
    expect(spiel.holePost().join()).not.toContain("zauberauskunft");
    expect(JSON.stringify(spiel.ereignisseFuer(ben.id))).not.toContain("zauberauskunft");
  });

  it("warnt nach der Auskunft in der Nachricht nicht ein zweites Mal", () => {
    const { spiel, cora, mira } = mitMagier();
    mira.eigenschaften.klugheit = 6;
    spiel.aktion(cora.id, "Schlummerwort auf die Ratte!"); // Der Spielleiter warnt selbst, ohne Werkzeug
    spiel.aktion(cora.id, "Ja, trotzdem Schlummerwort!");
    spiel.zaubern(mira.id, "schlummerwort", "ratte_1");
    expect(spiel.offeneAnforderungen).toHaveLength(1);
  });

  it("nennt Kosten und Aussicht, ohne zu zaubern", () => {
    const { spiel, mira } = mitMagier();
    expect(spiel.zaubern(mira.id, "schlummerwort", "ratte_1", undefined, true)).toMatch(/Aussicht: gut/); // 2W6 + 5 < 1W6 + 12
    expect(spiel.zaubern(mira.id, "funkenstoss", "ratte_1", undefined, true)).toMatch(/Kosten: 3 bis 13 \(je nach Wurf\) von 28.*gelingt sicher/);
    expect(spiel.offeneAnforderungen).toEqual([]);
    expect(mira.astralenergie?.aktuell).toBe(28);
  });

  it("verbucht Schaden ohne Rüstungsschutz und verrät der Runde nichts über das Opfer", () => {
    const { spiel, ben, mira, wuerfle } = mitMagier();
    spiel.zaubern(mira.id, "funkenstoss", "ratte_1");
    wuerfle(10);
    expect(mira.astralenergie?.aktuell).toBe(28 - 11);
    expect(spiel.meisterSicht().npcs[0]?.lebensenergie?.aktuell).toBe(-1);
    expect(spiel.holePost()[0]).toMatch(/BESIEGT/);
    const gesehen = JSON.stringify(spiel.ereignisseFuer(ben.id));
    expect(gesehen).toMatch(/11 Schadenspunkte/);
    expect(gesehen).not.toMatch(/BESIEGT|Lebensenergie 10/);
  });

  it("heilt sofort, höchstens was fehlt, und nur in den Grenzen der Regel", () => {
    const { spiel, mira, alrik } = mitMagier();
    spiel.wertAendern(alrik.id, "lebensenergie", -3, "Sturz");
    expect(() => spiel.zaubern(mira.id, "pflasterspruch", alrik.id)).toThrow(/Menge/);
    expect(() => spiel.zaubern(mira.id, "pflasterspruch", undefined, 2)).toThrow(/Ziel/);
    expect(() => spiel.zaubern(mira.id, "pflasterspruch", alrik.id, 11)).toThrow(/höchstens 10/);
    expect(spiel.zaubern(mira.id, "pflasterspruch", alrik.id, 5)).toMatch(/6 Astralpunkte.*3 Lebenspunkte geheilt/);
    expect(alrik.lebensenergie.aktuell).toBe(32);
    expect(spiel.offeneAnforderungen).toEqual([]);
  });

  it("lehnt ab, was der Held nicht kann, nicht bezahlen kann oder wozu die Regel fehlt", () => {
    const { spiel, mira, alrik } = mitMagier();
    expect(() => spiel.zaubern(alrik.id, "schlummerwort", "ratte_1")).toThrow(/beherrscht/);
    expect(() => spiel.zaubern(mira.id, "funkenregen")).toThrow(/keine Regel/);
    spiel.wertAendern(mira.id, "astralenergie", -25, "Test");
    expect(() => spiel.zaubern(mira.id, "schlummerwort", "ratte_1")).toThrow(/nur 3 Astralpunkte/);
    expect(mira.astralenergie?.aktuell).toBe(3);
  });

  it("steht als Werkzeug bereit, und der Auftrag nennt die IDs", () => {
    const { spiel, mira } = mitMagier();
    expect(fuehreWerkzeugAus(spiel, "zaubern", { held: mira.id, zauber: "schlummerwort", ziel: "ratte_1" }).fehler).toBe(false);
    expect(systemprompt(ABENTEUER)).toMatch(/- pflasterspruch: .*Menge: zu heilende/);
  });
});

describe("NPCs versetzen", () => {
  it("nimmt eine Figur aus einer noch nicht betretenen Szene und verrät nichts davon", () => {
    const { spiel, anna } = aufbau();
    spiel.setzeBilder(["npc-ratte"]);
    const vorher = JSON.stringify([spiel.spielerSicht(anna.id), spiel.ereignisseFuer(anna.id)]);
    spiel.npcVersetzen("ratte", "stube", "keller");
    expect(spiel.meisterSicht().npcs.map((n) => n.id)).toEqual(["ratte_1"]);
    // Die Stube ist betreten: die Ratte zeigt sich dort erst, wenn der Spielleiter sie zeigt.
    expect(JSON.stringify([spiel.spielerSicht(anna.id), spiel.ereignisseFuer(anna.id)])).toBe(vorher);
    spiel.szeneWechseln("keller");
    expect(spiel.meisterSicht().npcs.map((n) => n.id)).toEqual(["ratte_2"]);
  });

  it("lässt Figuren verschwinden und zeigt ihr Bild weiter, wenn die Runde sie kannte", () => {
    const { spiel } = aufbau();
    spiel.setzeBilder(["npc-ratte"]);
    expect(spiel.bildErlaubt("npc-ratte")).toBe(false);
    spiel.szeneWechseln("keller");
    spiel.npcVersetzen("ratte_1", "weg");
    spiel.npcVersetzen("ratte_2", "weg");
    expect(spiel.meisterSicht().npcs).toEqual([]);
    expect(spiel.bildErlaubt("npc-ratte")).toBe(true);
    expect(() => spiel.npcVersetzen("ratte_1", "dachboden")).toThrow(/Unbekannte Szene/);
  });

  it("nimmt einmalige Figuren in die nächste Szene mit, es sei denn, der Spielleiter hat sie weggeschickt", () => {
    const start = () => {
      const a = structuredClone(ABENTEUER);
      a.npcs.push({ id: "wirtin", name: "Wirtin", beschreibung: "", verhalten: [], wissen: [] });
      for (const s of a.szenen) s.npcs = [{ vorlageId: "wirtin", anzahl: 1 }];
      const spiel = new Spiel(a, new Speicher());
      spiel.heldErschaffen(spiel.spielerAnlegen("Anna").id, HELD);
      spiel.starten();
      return spiel;
    };
    const mit = start();
    mit.szeneWechseln("keller");
    expect(mit.meisterSicht().npcs.map((n) => n.id)).toEqual(["wirtin_1"]);
    const ohne = start();
    ohne.npcVersetzen("wirtin_1", "weg");
    ohne.szeneWechseln("keller");
    expect(ohne.meisterSicht().npcs).toEqual([]);
  });

  it("zählt den Geflohenen als bedingten Auftritt, statt ihn zu verdoppeln", () => {
    const a = structuredClone(ABENTEUER);
    a.szenen[0]!.npcs = [{ vorlageId: "ratte", anzahl: 1 }];
    a.szenen[1]!.npcs.push({ vorlageId: "ratte", anzahl: 1, bedingung: "Nur wenn sie aus der Stube floh." });
    const spiel = new Spiel(a, new Speicher());
    spiel.heldErschaffen(spiel.spielerAnlegen("Anna").id, HELD);
    spiel.starten();
    spiel.npcVersetzen("ratte_1", "keller");
    spiel.szeneWechseln("keller");
    expect(spiel.meisterSicht().npcs).toHaveLength(3);
  });
});

describe("Vorgabe je Zug", () => {
  it("steht bei Ansagen und Würfen, nicht bei reinen Kampfrunden", () => {
    expect(zugvorgabe(["[Alrik (held_1), gespielt von A]: Ich schleiche."])).toContain("120 Wörtern");
    expect(zugvorgabe(["[Kampfrunde] ...", "[Leitung] ..."])).toContain("Probe");
    expect(zugvorgabe(["[Kampfrunde] ..."])).toBe("");
  });

  it("nennt reihum, wer am längsten keine Gelegenheit hatte", () => {
    const { spiel, alrik, bela } = aufbau();
    spiel.probeAnfordern(alrik.id, "mut", 0, "Test");
    expect(spiel.naechsteGelegenheit()?.id).toBe(bela.id);
    expect(spiel.naechsteGelegenheit()?.id).toBe(alrik.id);
    spiel.wertAendern(bela.id, "lebensenergie", -999, "Test");
    expect(spiel.naechsteGelegenheit()?.id).toBe(alrik.id);
    expect(zugvorgabe(["[Leitung] ..."], alrik)).toContain("jetzt Alrik (abenteurer)");
  });

  it("lässt einen Spieler für die ganze Gruppe sprechen", () => {
    expect(zugvorgabe(["[Alrik (held_1), gespielt von Anna]: Wir gehen weiter."])).toContain('Bei "wir" oder "alle" handelt die ganze Gruppe');
  });

  it("erinnert nach vier Zügen ohne Wurf an Proben, ein Wurf setzt zurück", () => {
    const { spiel, alrik } = aufbau();
    expect([0, 1, 2, 3, 4].map(() => spiel.zaehleZugOhneWurf())).toEqual([0, 1, 2, 3, 4]);
    expect(zugvorgabe(["[Leitung] ..."])).not.toContain("aufstellen");
    expect(zugvorgabe(["[Leitung] ..."], undefined, 0, true)).toContain("aufstellen");
    expect(zugvorgabe(["[Leitung] ..."], undefined, 3)).not.toContain("kein Spieler gewürfelt");
    expect(zugvorgabe(["[Leitung] ..."], undefined, 4)).toContain("Seit 4 Zügen hat kein Spieler gewürfelt");
    spiel.probeAnfordern(alrik.id, "mut", 0, "Test");
    expect(spiel.zaehleZugOhneWurf()).toBe(0);
  });
});

describe("Hinweise auf dem Heldenbogen", () => {
  it("erklären Waffen, Schild und Zauber nur, wo es sie gibt", () => {
    const { alrik } = aufbau();
    expect(bogenhinweise(alrik)).toMatchObject({ waffen: [expect.stringContaining("angreifen")], gepaeck: [], zauber: [] });
    const mehr = { ...alrik, heldentyp: "magier" as const, waffen: [], inventar: [{ name: "Holzschild", anzahl: 1 }] };
    const h = bogenhinweise(mehr);
    expect([h.waffen.length, h.gepaeck.length, h.zauber.length]).toEqual([0, 1, 1]);
    expect(bogenhinweise({ ...mehr, astralenergie: { aktuell: 0, max: 30 } }).zauber[0]).toContain("aufgebraucht");
  });
});

describe("Ausrüstung abnehmen und zurückgeben", () => {
  const ruf = (spiel: Spiel, name: string, eingabe: object) => fuehreWerkzeugAus(spiel, name, eingabe);

  it("nimmt allen auf einmal ab, bucht den Rüstungsschutz mit und gibt jedem sein Eigentum zurück", () => {
    const { spiel, speicher, anna, ben, alrik, bela } = aufbau();
    expect(spiel.gegenstandBewegen({ gegenstand: "Rundschild", von: "neu", nach: alrik.id })).toContain("Rüstungsschutz 1 -> 2 (schon gebucht)");
    spiel.gegenstandBewegen({ gegenstand: "Seil", von: "neu", nach: alrik.id });
    spiel.gegenstandBewegen({ gegenstand: "Faustkeil", von: "neu", nach: bela.id });
    const vorher = structuredClone([alrik, bela]);

    const { text, fehler } = ruf(spiel, "ausruestung_abnehmen", { helden: "alle", ort: "Wachstube", behalten: `${bela.id}:faustkeil`, auch: "Seil" });
    expect(fehler).toBe(false);
    expect(text).toContain("Alrik: Übungsklinge, Rundschild, Seil, 20 Silbertaler");
    expect(alrik).toMatchObject({ waffen: [], silbertaler: 0, ruestungsschutz: 1 });
    expect(alrik.inventar.map((g) => g.name)).not.toContain("Rundschild");
    expect(bela.waffen.map((w) => w.name)).toEqual(["Faustkeil"]);
    expect(spiel.kurzstand()).toContain("Alrik: Übungsklinge, Rundschild, Seil, 20 Silbertaler (Wachstube)");

    // Jeder Spieler sieht nur seine eigene Liste, der Ort bleibt geheim.
    const zeilen = (id: string) => spiel.ereignisseFuer(id).flatMap((e) => (e.art === "system" && e.text.startsWith("Dir abgenommen") ? [e.text] : []));
    expect(zeilen(anna.id)).toHaveLength(1);
    expect(zeilen(ben.id)[0]).toContain("Du hast noch: Faustkeil");
    expect(JSON.stringify([spiel.spielerSicht(anna.id), zeilen(anna.id)])).not.toContain("Wachstube");

    // Übersteht einen Neustart; erst nur das Geld, dann der Rest.
    const neu = new Spiel(ABENTEUER, speicher);
    expect(ruf(neu, "ausruestung_zurueckgeben", { helden: "alle", nur: "Silbertaler" }).text).toContain("Alrik: 20 Silbertaler");
    expect(neu.figurVon(anna.id)!.waffen).toEqual([]);
    expect(ruf(neu, "ausruestung_zurueckgeben", { helden: "alle", ort: "wachstube" }).text).toContain("nichts mehr verwahrt");
    const [a, b] = [neu.figurVon(anna.id)!, neu.figurVon(ben.id)!];
    expect(a).toMatchObject({ waffen: vorher[0]!.waffen, silbertaler: vorher[0]!.silbertaler, ruestungsschutz: 2 });
    expect(a.inventar).toEqual(expect.arrayContaining(vorher[0]!.inventar));
    expect(b.waffen).toHaveLength(vorher[1]!.waffen.length);
    expect(ruf(neu, "ausruestung_zurueckgeben", { helden: "alle" }).fehler).toBe(true);
  });

  it("ändert bei einem Fehler gar nichts", () => {
    const { spiel, alrik, bela } = aufbau();
    const vorher = structuredClone([alrik, bela]);
    for (const e of [{ behalten: `${bela.id}:Zauberstab` }, { behalten: "Dolch" }, { auch: "Kanone" }, { helden: "held_99" }]) {
      expect(ruf(spiel, "ausruestung_abnehmen", { helden: "alle", ort: "Turm", ...e }).fehler).toBe(true);
    }
    expect([alrik, bela]).toEqual(vorher);
    expect(spiel.kurzstand()).not.toContain("Verwahrt");
  });

  it("zählt nur die beste erlaubte Rüstung und einen Schild", () => {
    const { spiel, alrik } = aufbau();
    spiel.gegenstandBewegen({ gegenstand: "Rundschild", von: "neu", nach: alrik.id });
    spiel.gegenstandBewegen({ gegenstand: "Alter Holzschild", von: "neu", nach: alrik.id });
    expect(alrik.ruestungsschutz).toBe(2);
    spiel.gegenstandBewegen({ gegenstand: "Prunkharnisch", von: "neu", nach: alrik.id });
    expect(alrik.ruestungsschutz).toBe(4);
    spiel.gegenstandBewegen({ gegenstand: "Turnierpanzer", von: "neu", nach: alrik.id }); // nur für Krieger
    expect(alrik.ruestungsschutz).toBe(4);
    spiel.wertAendern(alrik.id, "ruestungsschutz", 1, "Korrektur von Hand");
    spiel.gegenstandBewegen({ gegenstand: "Prunkharnisch", von: alrik.id, nach: "verbraucht" });
    expect(alrik.ruestungsschutz).toBe(3);
  });

  it("verrechnet Rüstungen außerhalb der Liste mit eingetragenem Wert und nie zusätzlich zur getragenen", () => {
    const { spiel, alrik } = aufbau();
    const gib = (e: object) => ruf(spiel, "gegenstand_bewegen", { gegenstand: "Rostiger Harnisch", von: "neu", nach: alrik.id, ...e });
    expect(gib({}).text).toContain("steht nicht in der Rüstungsliste");
    expect(alrik.ruestungsschutz).toBe(1);
    expect(gib({ von: alrik.id, ruestungsschutz: 3 }).text).toContain("Rüstungsschutz 1 -> 3");
    expect(alrik.ruestungsschutz).toBe(3); // das Wams mit 1 zählt nicht dazu
    expect(gib({ gegenstand: "Riesenpanzer", ruestungsschutz: 7 }).text).toContain("nur als Gepäck");
    expect(gib({ gegenstand: "Hut", ruestungsschutz: 9 }).fehler).toBe(true);
    expect(alrik.ruestungsschutz).toBe(3);
    const wert = (grund: string) => ruf(spiel, "wert_aendern", { ziel: alrik.id, feld: "ruestungsschutz", aenderung: 1, grund });
    expect(wert("Harnisch über dem Wams").fehler).toBe(true);
    expect(wert("Schutzzauber").fehler).toBe(false);
    expect(gib({ von: alrik.id, nach: "hier" }).text).toContain("Rüstungsschutz 4 -> 2");
  });
});

describe("Abwarten, bis alle reagiert haben", () => {
  const los = () => {
    const a = aufbau();
    a.spiel.abwartenSetzen(true);
    const eingaben: (string | undefined)[] = [];
    const meister = { wartetAufAntwort: false, zug: async (e?: string) => void eingaben.push(e) };
    return { ...a, eingaben, meister, runde: new Runde(a.spiel, meister) };
  };

  it("sammelt die Ansagen und übergibt sie gemeinsam", async () => {
    const { spiel, anna, ben, runde, eingaben } = los();
    spiel.aktion(anna.id, "Ich lausche.");
    await runde.anstossen();
    expect(eingaben).toEqual([]);
    expect(spiel.tischSicht().reaktionen.map((x) => x.art)).toEqual(["gesagt", "offen"]);
    spiel.aktion(ben.id, "Ich halte die Fackel.");
    await runde.anstossen();
    expect(eingaben).toHaveLength(1);
    expect(eingaben[0]).toMatch(/Ich lausche[\s\S]*Ich halte die Fackel/);
    expect(eingaben[0]).not.toContain("Ohne eigene Ansage");
    expect(spiel.tischSicht().reaktionen.map((x) => x.art)).toEqual(["offen", "offen"]);
  });

  it("nimmt \"keine Reaktion\" als Antwort, auch wenn alle passen", async () => {
    const { spiel, anna, ben, runde, eingaben } = los();
    spiel.keineReaktion(ben.id);
    await runde.anstossen();
    expect(eingaben).toEqual([]);
    spiel.aktion(anna.id, "Ich lausche.");
    await runde.anstossen();
    expect(eingaben[0]).toContain("[Ohne eigene Ansage] Bela");
    spiel.keineReaktion(anna.id);
    spiel.keineReaktion(ben.id);
    await runde.anstossen();
    expect(eingaben[1]).toContain("[Ohne eigene Ansage] Alrik, Bela");
    expect(eingaben).toHaveLength(2);
  });

  it("wartet nicht, wenn einer für alle spricht oder der Tisch weiterwill", async () => {
    const { spiel, anna, runde, eingaben } = los();
    spiel.aktion(anna.id, "Wir folgen der Alten.", true);
    await runde.anstossen();
    expect(eingaben[0]).toMatch(/, für die ganze Gruppe\]: Wir folgen/);
    spiel.nichtWarten();
    await runde.anstossen();
    expect(eingaben).toHaveLength(2);
    await runde.anstossen();
    expect(eingaben).toHaveLength(2);
  });

  it("wartet nicht auf Bewusstlose und nicht nach Würfen", async () => {
    const { spiel, anna, alrik, bela, runde, eingaben } = los();
    spiel.probeAnfordern(alrik.id, "mut", 0, "Test");
    spiel.wurfEintragen(anna.id, spiel.offeneAnforderungen[0]!.id, 4);
    await runde.anstossen();
    expect(eingaben[0]).toContain("[Wurf]");
    expect(eingaben[0]).not.toContain("Ohne eigene Ansage");
    spiel.wertAendern(bela.id, "lebensenergie", 3 - bela.lebensenergie.aktuell, "Test");
    spiel.aktion(anna.id, "Ich helfe Bela.");
    await runde.anstossen();
    expect(eingaben).toHaveLength(2);
  });

  it("wiederholt einen gescheiterten Zug, ohne halb gesammelte Ansagen mitzunehmen", async () => {
    const { spiel, anna, ben, runde, eingaben, meister } = los();
    meister.wartetAufAntwort = true;
    meister.zug = async (e) => { eingaben.push(e); meister.wartetAufAntwort = false; };
    spiel.aktion(anna.id, "Ich lausche.");
    await runde.anstossen();
    expect(eingaben).toEqual([undefined]);
    spiel.keineReaktion(ben.id);
    await runde.anstossen();
    expect(eingaben[1]).toContain("Ich lausche.");
  });
});

describe("Gegenstände und Lasten", () => {
  const bewege = (spiel: Spiel, e: object) => fuehreWerkzeugAus(spiel, "gegenstand_bewegen", e);

  it("merkt sich, was wo liegt, was schon weg ist und was ein NPC hat", () => {
    const { spiel, speicher, anna, alrik, bela } = aufbau();
    // Fund aus der Vorlage, danach ist er dort weg.
    expect(bewege(spiel, { gegenstand: "Silberring", von: "hier", nach: alrik.id }).fehler).toBe(false);
    expect(bewege(spiel, { gegenstand: "Silberring", von: "hier", nach: bela.id }).text).toContain("schon einmal genommen (Alrik)");
    bewege(spiel, { gegenstand: "Übungsklinge", von: alrik.id, nach: "hier", stelle: "hinter dem Ofen" });
    bewege(spiel, { gegenstand: "Silbertaler", anzahl: 5, von: alrik.id, nach: "hier" });
    expect(alrik).toMatchObject({ waffen: [], silbertaler: 15 });
    expect(spiel.kurzstand()).toContain("Abgelegt in stube: Übungsklinge [hinter dem Ofen], 5 Silbertaler");
    expect(spiel.kurzstand()).toContain("Aus stube schon mitgenommen, dort nicht mehr zu finden: Silberring (Alrik), Silberring (Bela)");

    // Anderswo ist davon nichts zu sehen, bei der Rückkehr und nach einem Neustart schon.
    spiel.szeneWechseln("keller");
    bewege(spiel, { gegenstand: "Silberring", von: alrik.id, nach: "ratte_1" });
    expect(spiel.kurzstand()).not.toContain("Abgelegt");
    expect(spiel.kurzstand()).toMatch(/ratte_1\): LE 10, hat bekommen: Silberring/);
    expect(JSON.parse(spiel.szeneNachschlagen("stube")).gegenstaende.liegt).toContain("Übungsklinge");
    const neu = new Spiel(ABENTEUER, speicher);
    neu.szeneWechseln("stube");
    const zurueck = bewege(neu, { gegenstand: "übungsklinge", von: "hier", nach: bela.id });
    expect(zurueck.text).toContain("Übungsklinge (1W6+2): Stube -> Bela");
    expect(neu.kurzstand()).toContain("Abgelegt in stube: 5 Silbertaler");
    // Die Spieler sehen nur den eigenen Besitz.
    expect(JSON.stringify([neu.spielerSicht(anna.id), neu.tischSicht()])).not.toMatch(/hinter dem Ofen|entnommen|ablagen/);
  });

  it("zählt Anwendungen und ändert bei einem Fehler nichts", () => {
    const { spiel, alrik, bela } = aufbau();
    bewege(spiel, { gegenstand: "Kräutertrank", von: "neu", nach: alrik.id, anwendungen: 2 });
    expect(bewege(spiel, { gegenstand: "Kräutertrank", von: alrik.id, nach: "verbraucht" }).text).toContain("noch 1 Anwendungen");
    expect(alrik.inventar.at(-1)).toMatchObject({ name: "Kräutertrank", anzahl: 1, anwendungen: 1 });
    bewege(spiel, { gegenstand: "Kräutertrank", von: alrik.id, nach: "verbraucht" });
    expect(alrik.inventar.map((g) => g.name)).toEqual(["Wams"]);

    const vorher = [structuredClone([alrik, bela]), spiel.kurzstand()];
    for (const e of [
      { gegenstand: "Seil", von: alrik.id, nach: bela.id },
      { gegenstand: "Silbertaler", anzahl: 500, von: alrik.id, nach: bela.id },
      { gegenstand: "Amboss", von: "hier", nach: alrik.id, gewicht: 9000 },
      { gegenstand: "Seil", von: "hier", nach: "nirgendwo" },
      { gegenstand: "Übungsklinge", von: alrik.id, nach: alrik.id },
    ]) expect(bewege(spiel, e).fehler).toBe(true);
    expect([[alrik, bela], spiel.kurzstand()]).toEqual(vorher);
  });

  it("rechnet die Last, teilt sie beim gemeinsamen Tragen und macht zum Kampf die Hände frei", () => {
    const { spiel, anna, ben, alrik, bela } = aufbau([15]);
    spiel.szeneWechseln("keller");
    expect(spiel.spielerSicht(anna.id).last).toEqual({ unzen: 74, tragkraft: 1300, stufe: "frei", haende: [] });
    expect(bewege(spiel, { gegenstand: "Kiste", von: "hier", nach: alrik.id, gewicht: 1400 }).text).toContain("Alrik: Beide Hände voll (Kiste)");
    expect(spiel.kurzstand()).toMatch(/Alrik .*Rennen und Springen gehen nicht/);
    expect(bewege(spiel, { gegenstand: "Kiste", von: alrik.id, nach: alrik.id, mit: bela.id }).fehler).toBe(false);
    expect(spiel.spielerSicht(anna.id).last).toMatchObject({ unzen: 774, stufe: "frei", haende: ["Kiste"] });
    expect(spiel.spielerSicht(ben.id).last).toMatchObject({ unzen: 774, haende: ["Kiste"] });

    // Bela kämpft: Die Kiste steht wieder am Boden, für alle sichtbar.
    const text = spiel.kampfrunde([{ figurId: bela.id, npcId: "ratte_1" }], [{ npcId: "ratte_1", figurId: bela.id }]);
    expect(text).toContain("Für den Kampf abgesetzt: Alrik: Kiste.");
    expect(spiel.ereignisseFuer(ben.id).some((e) => e.art === "system" && e.text === "Alrik setzt ab: Kiste.")).toBe(true);
    expect(spiel.kurzstand()).toContain("Abgelegt in keller: Kiste [abgesetzt von Alrik]");
    expect(spiel.spielerSicht(ben.id).last!.haende).toEqual([]);
  });

  it("findet Gewichte über das Grundwort", () => {
    expect(gewichtNachListe("Rostige Handsäge")).toBe(50);
    expect(gewichtNachListe("Kleine Kiste")).toBe(220);
    expect(gewichtNachListe("Schlüssel zur Kiste")).toBeUndefined();
    expect(gewichtNachListe("Kistenschlüssel")).toBeUndefined();
  });
});

describe("Stufenanstieg", () => {
  it("lässt den Spieler Eigenschaft, Attacke oder Parade und 1W6 Lebenspunkte eintragen, wenn er gekämpft hat", () => {
    const { spiel, anna, ben, alrik, bela } = aufbau();
    spiel.szeneWechseln("keller");
    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], [], ["ratte_1"]);
    spiel.kampfwurfEintragen(anna.id, spiel.offeneAnforderungen[0]!.id, { attacke: 20, trefferpunkte: 1 });
    spiel.wertAendern(alrik.id, "lebensenergie", -10, "Biss");
    expect(spiel.wertAendern(alrik.id, "abenteuerpunkte", 100, "Sieg")).toMatch(/Stufe 1 -> 2; die Steigerungen wählt der Spieler selbst/);
    expect(() => spiel.steigern(anna.id, { eigenschaft: "mut", energie: "lebensenergie" }, 3)).toThrow(/Attacke oder Parade/);
    expect(() => spiel.steigern(anna.id, { eigenschaft: "mut", kampfwert: "attacke", energie: "astralenergie" }, 3)).toThrow(/keine Astralenergie/);
    expect(() => spiel.steigern(anna.id, { eigenschaft: "mut", kampfwert: "attacke", energie: "lebensenergie" }, 7)).toThrow(/W6/);
    expect(spiel.steigern(anna.id, { eigenschaft: "mut", kampfwert: "parade", energie: "lebensenergie" }, 3)).toBe("Alrik, Stufe 2: Mut 12, Parade 10, Lebensenergie +3.");
    expect(spiel.figurVon(anna.id)).toMatchObject({ attacke: 11, parade: 10, lebensenergie: { aktuell: 25, max: 35 }, gesteigert: 1 });
    expect(() => spiel.steigern(anna.id, { eigenschaft: "mut", kampfwert: "parade", energie: "lebensenergie" }, 3)).toThrow(/kein Stufenanstieg offen/);

    // Bela hat nie zur Waffe gegriffen: keine Attacke, keine Parade. Ohne eigenen Wurf würfelt der Server.
    spiel.wertAendern(bela.id, "abenteuerpunkte", 100, "Rätsel");
    expect(() => spiel.steigern(ben.id, { eigenschaft: "klugheit", kampfwert: "attacke", energie: "lebensenergie" }, 2)).toThrow(/Ohne Waffengefecht/);
    const { spiel: s2, ben: ben2, bela: bela2 } = aufbau([4]);
    s2.wertAendern(bela2.id, "abenteuerpunkte", 100, "Rätsel");
    expect(s2.steigern(ben2.id, { eigenschaft: "klugheit", energie: "lebensenergie" })).toBe("Bela, Stufe 2: Klugheit 11, Lebensenergie +4.");
    expect(s2.figurVon(ben2.id)).toMatchObject({ attacke: 11, parade: 9, lebensenergie: { aktuell: 36, max: 36 } });
  });

  it("holt bei Helden aus älteren Spielständen nach, was noch nicht eingetragen ist", () => {
    const { spiel, anna, alrik } = aufbau();
    // So liegen sie im Spielstand: Stufe 2, aber ohne die neuen Felder.
    Object.assign(spiel.figurVon(anna.id)!, { stufe: 2, abenteuerpunkte: 110, waffengefecht: undefined });
    expect(spiel.steigern(anna.id, { eigenschaft: "koerperkraft", kampfwert: "attacke", energie: "lebensenergie" }, 6)).toMatch(/Körperkraft 14, Attacke 12, Lebensenergie \+6/);
    expect(alrik.id).toBe(spiel.figurVon(anna.id)!.id);
  });
});
