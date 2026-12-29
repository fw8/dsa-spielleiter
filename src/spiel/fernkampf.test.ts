import { describe, expect, it } from "vitest";
import "../regeln/testregelwerk.js";
import { fuehreWerkzeugAus } from "../meister/werkzeuge.js";
import type { Abenteuer } from "../modell.js";
import { schusszuschlag, fernwaffe } from "../regeln/fernkampf.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";

const HOF: Abenteuer = {
  id: "hof", titel: "Der Hof", quelle: "Test", hintergrund: "", meisterwissen: [], startSzeneId: "hof",
  szenen: [{ id: "hof", titel: "Hof", allgemein: "Ein Hof.", speziell: "", meister: [], npcs: [{ vorlageId: "wolf", anzahl: 2 }], ausgaenge: [], schaetze: [] }],
  npcs: [{ id: "wolf", name: "Wolf", beschreibung: "", werte: { mut: 5, attacke: 10, parade: 18, ruestungsschutz: 1, lebensenergie: 20, trefferpunkte: "1W6", monsterklasse: 5 }, verhalten: [], wissen: [] }],
  abschluss: { bedingung: "", abenteuerpunkteJeHeld: 1, belohnung: "" }, luecken: [],
};

function aufbau(wuerfe: number[] = []) {
  const spiel = new Spiel(HOF, new Speicher(), () => {
    const w = wuerfe.shift();
    if (w === undefined) throw new Error("Unerwarteter Serverwurf");
    return w;
  });
  const anna = spiel.spielerAnlegen("Anna");
  spiel.heldErschaffen(anna.id, {
    name: "Alrik", heldentyp: "abenteurer", wuerfe: { mut: 4, klugheit: 3, charisma: 2, geschicklichkeit: 5, koerperkraft: 6 }, startkapitalWurf: 1, waffe: "Übungsklinge",
  });
  const held = () => spiel.figurVon(anna.id)!;
  const los = () => {
    spiel.starten();
    spiel.abwartenSetzen(false);
    spiel.holePost();
  };
  const ruf = (name: string, e: object) => fuehreWerkzeugAus(spiel, name, e);
  return { spiel, anna, held, los, ruf };
}

describe("Markt vor dem Aufbruch", () => {
  it("verkauft zum halben Preis, verkauft Bogen und Pfeile und schließt mit dem Spielbeginn", () => {
    const { spiel, anna, held, los } = aufbau();
    expect(held().silbertaler).toBe(35);
    expect(spiel.handeln(anna.id, "verkaufen", "Übungsklinge")).toContain("für 17 Silbertaler");
    spiel.handeln(anna.id, "kaufen", "Haselbogen");
    spiel.handeln(anna.id, "kaufen", "Haselpfeile");
    spiel.handeln(anna.id, "kaufen", "Haselpfeile");
    expect(held()).toMatchObject({ silbertaler: 35 + 17 - 12 - 4, waffen: [{ name: "Haselbogen", nurFern: true }] });
    expect(held().inventar).toContainEqual({ name: "Haselpfeile", anzahl: 20 });
    spiel.handeln(anna.id, "kaufen", "Rundschild");
    expect(held().ruestungsschutz).toBe(2);
    spiel.handeln(anna.id, "verkaufen", "Rundschild");
    expect(held()).toMatchObject({ ruestungsschutz: 1, silbertaler: 26 });

    const markt = spiel.spielerSicht(anna.id).markt!;
    expect(markt.waren.find((w) => w.name === "Turnierpanzer")?.gesperrt).toContain("Krieger");
    expect(markt.waren.find((w) => w.name === "Prunkharnisch")).toMatchObject({ preis: 70, gesperrt: "zu teuer" });
    expect(markt.ankauf).toEqual([{ name: "Haselbogen", preis: 6 }]);
    for (const [was, name] of [["kaufen", "Prunkharnisch"], ["kaufen", "Kanone"], ["verkaufen", "Reisekleidung"]] as const) expect(() => spiel.handeln(anna.id, was, name)).toThrow();
    los();
    expect(spiel.spielerSicht(anna.id).markt).toBeUndefined();
    expect(() => spiel.handeln(anna.id, "kaufen", "Haselbogen")).toThrow(/vor dem Aufbruch/);
  });
});

describe("Schießen und Werfen", () => {
  const mitBogen = (wuerfe: number[] = []) => {
    const a = aufbau(wuerfe);
    a.spiel.handeln(a.anna.id, "kaufen", "Haselbogen");
    a.spiel.handeln(a.anna.id, "kaufen", "Haselpfeile");
    a.los();
    return a;
  };
  const karte = (spiel: Spiel, id: string) => spiel.spielerSicht(id).anforderungen[0]!;

  it("liest den Zuschlag aus der Tabelle und kennt die Reichweite", () => {
    const bogen = fernwaffe("haselbogen")!;
    expect(schusszuschlag(bogen, { entfernung: "nah", groesse: "klein" })).toBe(4);
    expect(() => schusszuschlag(bogen, { entfernung: "weit", groesse: "mittel" })).toThrow(/sehr nah, nah, mittel/);
  });

  it("lädt zwei Kampfrunden, trifft ohne Parade des Gegners und verbraucht einen Pfeil", () => {
    // Runde 1: Attacke des Wolfs gelingt, Alrik pariert mit dem Bogen in der Hand nicht. Runde 2: keine Serverwürfe.
    const { spiel, anna, held, ruf } = mitBogen([5, 4]);
    const id = held().id;
    const fern = `${id}>wolf_1:Haselbogen:nah:klein`;
    const erste = ruf("kampfrunde", { fern, gegner: `wolf_1>${id}` });
    expect(erste.text).toContain("lädt Haselbogen (Kampfrunde 1 von 2)");
    expect(held().lebensenergie.aktuell).toBe(32 - 3);
    expect(spiel.kurzstand()).toContain("10 Haselpfeile, Haselbogen in der Hand (geladen 1 von 2 Kampfrunden), keine Parade");

    ruf("kampfrunde", { fern });
    // Geschicklichkeit 12, Zuschlag 4
    expect(karte(spiel, anna.id).kampf).toMatchObject({ schuss: true, parade: false, ziel: "Wolf 1", hinweise: expect.arrayContaining([expect.stringContaining("höchstens 8")]) });
    spiel.kampfwurfEintragen(anna.id, karte(spiel, anna.id).id, { attacke: 8, trefferpunkte: 2 });
    expect(spiel.holePost().join()).toContain("Treffer mit Haselbogen, 5 Trefferpunkte, 4 Schadenspunkte");
    expect(held().inventar).toContainEqual({ name: "Haselpfeile", anzahl: 9 });

    // Danach ist der Bogen leer, und wer zur Klinge greift, verliert eine Runde.
    expect(ruf("kampfrunde", { fern }).text).toContain("Kampfrunde 1 von 2");
    expect(ruf("kampfrunde", { helden: `${id}>wolf_1` }).text).toContain("greift zu Übungsklinge: in dieser Runde weder Angriff noch Parade");
    ruf("kampfrunde", { helden: `${id}>wolf_1` });
    expect(karte(spiel, anna.id).kampf).toMatchObject({ waffe: "Übungsklinge", attacke: true });
  });

  it("schießt sofort, wenn der Bogen gespannt war, und verfehlt über dem Höchstwurf", () => {
    const { spiel, anna, held, ruf } = mitBogen();
    expect(spiel.spielerSicht(anna.id).schusswaffe).toBeUndefined();
    expect(ruf("waffe_bereithalten", { held: held().id, waffe: "Haselbogen" }).fehler).toBe(false);
    expect(spiel.spielerSicht(anna.id).schusswaffe).toEqual({ waffe: "Haselbogen", bereit: true });
    ruf("kampfrunde", { fern: `${held().id}>wolf_1:Haselbogen:nah:klein` });
    spiel.kampfwurfEintragen(anna.id, karte(spiel, anna.id).id, { attacke: 9, trefferpunkte: 6 });
    // Nach dem Schuss ist der Bogen noch in der Hand, aber leer.
    expect(spiel.spielerSicht(anna.id).schusswaffe).toEqual({ waffe: "Haselbogen", bereit: false });
    expect(spiel.holePost().join()).toContain("Haselbogen verfehlt (Wurf 9, höchstens 8)");
  });

  it("lässt Geworfenes beim Ziel liegen, auch im Einzelangriff", () => {
    const { spiel, anna, held, ruf } = aufbau();
    spiel.handeln(anna.id, "kaufen", "Faustkeil");
    spiel.starten();
    spiel.abwartenSetzen(false);
    ruf("attacke_anfordern", { held: held().id, npc: "wolf_1", waffe: "Faustkeil", entfernung: "sehr nah", zielgroesse: "klein" });
    expect(karte(spiel, anna.id).text).toContain("höchstens 8");
    spiel.wurfEintragen(anna.id, karte(spiel, anna.id).id, 8);
    spiel.wurfEintragen(anna.id, karte(spiel, anna.id).id, 4);
    expect(held().waffen.map((w) => w.name)).toEqual(["Übungsklinge"]);
    expect(spiel.kurzstand()).toContain("Abgelegt in hof: Faustkeil [von Alrik auf Wolf 1 geworfen]");
    expect(spiel.meisterSicht().npcs[0]!.lebensenergie!.aktuell).toBe(17);
  });

  it("lehnt Unmögliches ab, ohne etwas zu ändern", () => {
    const { spiel, held, ruf } = mitBogen();
    const vorher = spiel.kurzstand();
    const id = held().id;
    for (const e of [
      { fern: `${id}>wolf_1:Haselbogen:weit:mittel` },
      { fern: `${id}>wolf_1:Übungsklinge:nah:mittel` },
      { fern: `${id}>wolf_1:Haselbogen:nebenan` },
      { helden: `${id}>wolf_1:Haselbogen` },
    ]) expect(ruf("kampfrunde", e).fehler).toBe(true);
    expect(spiel.kurzstand()).toBe(vorher);
  });
});
