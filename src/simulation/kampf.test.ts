import { describe, expect, it } from "vitest";
import type { Abenteuer } from "../modell.js";
import "../regeln/testregelwerk.js";
import { erschaffeHeld } from "../spiel/heldenerschaffung.js";
import { wuerfleHeld, zufallAus } from "./gruppe.js";
import { begegnungen, mitVariante, simuliere } from "./kampf.js";

const ratte = { mut: 8, attacke: 8, parade: 6, ruestungsschutz: 1, lebensenergie: 10, trefferpunkte: "1W6+2", monsterklasse: 5 };
const ABENTEUER: Abenteuer = {
  id: "test",
  titel: "Der Keller",
  quelle: "Test",
  hintergrund: "",
  meisterwissen: [],
  startSzeneId: "stube",
  szenen: [
    { id: "stube", titel: "Stube", allgemein: "", speziell: "", meister: [], npcs: [{ vorlageId: "wirt", anzahl: 1 }], ausgaenge: [], schaetze: [] },
    {
      id: "keller",
      titel: "Keller",
      allgemein: "",
      speziell: "",
      meister: [],
      npcs: [{ vorlageId: "ratte", anzahl: 3 }, { vorlageId: "ratte", anzahl: 2, bedingung: "Bei Lärm." }],
      ausgaenge: [],
      schaetze: [],
    },
  ],
  npcs: [
    { id: "wirt", name: "Wirt", beschreibung: "", verhalten: [], wissen: [] },
    { id: "ratte", name: "Ratte", beschreibung: "", werte: ratte, verhalten: [], wissen: [] },
  ],
  abschluss: { bedingung: "", abenteuerpunkteJeHeld: 0, belohnung: "" },
  luecken: [],
};
const KELLER = { szeneId: "keller", mitBedingten: false };
const V = { anzahl: 150, taktik: "verteilt" } as const;

describe("Kampfsimulation", () => {
  it("rechnet mit übernommenen Helden, ohne sie zu verändern", () => {
    const { figur } = erschaffeHeld("alt", "alt", wuerfleHeld("Alma", zufallAus(3)));
    const alma = { ...figur, abenteuerpunkte: 60, lebensenergie: { aktuell: 200, max: 200 } };
    const vorher = structuredClone(alma);
    const r = simuliere(ABENTEUER, [KELLER], { ...V, helden: 5, gruppe: [alma] });
    expect(r.siege).toBeGreaterThan(0.9);
    expect(r.ausfaelle).toBeLessThanOrEqual(1);
    expect(alma).toEqual(vorher);
  });

  it("findet nur Szenen mit Kampfwerten, Bedingte getrennt", () => {
    expect(begegnungen(ABENTEUER)).toEqual([KELLER, { szeneId: "keller", mitBedingten: true }]);
  });

  it("würfelt nur Helden, die nach den Regeln erlaubt und bewaffnet sind", () => {
    const zufall = zufallAus(7);
    for (let i = 0; i < 200; i++) {
      const { figur } = erschaffeHeld("h", "s", wuerfleHeld("Held", zufall));
      expect(figur.waffen.length).toBeGreaterThan(0);
      expect(figur.silbertaler).toBeGreaterThanOrEqual(0);
    }
  });

  it("ist mit gleichem Startwert wiederholbar", () => {
    expect(simuliere(ABENTEUER, [KELLER], { ...V, helden: 3 })).toEqual(simuliere(ABENTEUER, [KELLER], { ...V, helden: 3 }));
  });

  it("mehr Helden kommen besser davon, mehr Gegner schaden", () => {
    const zwei = simuliere(ABENTEUER, [KELLER], { ...V, helden: 2 });
    const fuenf = simuliere(ABENTEUER, [KELLER], { ...V, helden: 5 });
    const mehr = simuliere(ABENTEUER, [{ ...KELLER, mitBedingten: true }], { ...V, helden: 5 });
    expect(fuenf.restLe).toBeGreaterThan(zwei.restLe);
    expect(mehr.restLe).toBeLessThan(fuenf.restLe);
  });

  it("wer früher aufgibt, macht den Kampf kürzer", () => {
    const bisZumTod = simuliere(ABENTEUER, [KELLER], { ...V, helden: 4 });
    const gibtAuf = simuliere(ABENTEUER, [KELLER], { ...V, helden: 4, aufgabe: { ratte: 5 } });
    expect(gibtAuf.runden).toBeLessThan(bisZumTod.runden);
  });

  it("schleppt Verluste durch die Kette mit", () => {
    const einmal = simuliere(ABENTEUER, [KELLER], { ...V, helden: 4 });
    const dreimal = simuliere(ABENTEUER, [KELLER, KELLER, KELLER], { ...V, helden: 4 });
    expect(dreimal.restLe).toBeLessThan(einmal.restLe);
    expect(dreimal.siege).toBeLessThanOrEqual(einmal.siege);
  });

  it("Varianten lassen das Original unberührt und melden Tippfehler", () => {
    const v = mitVariante(ABENTEUER, { name: "zäh", werte: { ratte: { lebensenergie: 20 } }, anzahl: { keller: { ratte: 6 } } });
    expect(v.npcs[1]?.werte?.lebensenergie).toBe(20);
    expect(v.szenen[1]?.npcs.map((n) => n.anzahl)).toEqual([6, 2]);
    expect(ABENTEUER.npcs[1]?.werte?.lebensenergie).toBe(10);
    expect(() => mitVariante(ABENTEUER, { name: "x", werte: { rate: {} } })).toThrow("rate");
  });
});
