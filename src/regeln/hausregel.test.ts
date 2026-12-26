import { describe, expect, it } from "vitest";
import type { Abenteuer } from "../modell.js";
import { Speicher } from "../spiel/speicher.js";
import { hausregelFuer, liesHausregel, mitHausregel } from "./hausregel.js";

const werte = { mut: 8, attacke: 8, parade: 6, ruestungsschutz: 1, lebensenergie: 10, trefferpunkte: "2W6-1", monsterklasse: 5 };
const ABENTEUER = {
  npcs: [
    { id: "ratte", name: "Ratte", beschreibung: "", werte, verhalten: ["Flieht bei 5 Lebenspunkten."], wissen: [] },
    { id: "riese", name: "Riese", beschreibung: "", werte: { ...werte, attacke: 17, parade: 2, trefferpunkte: "W6" }, verhalten: [], wissen: [] },
    { id: "wirt", name: "Wirt", beschreibung: "", verhalten: [], wissen: [] },
  ],
} as unknown as Abenteuer;

describe("Hausregel", () => {
  it("ändert nur Kampfwerte, in einer Kopie, und sagt es dem Spielleiter", () => {
    const vorher = structuredClone(ABENTEUER);
    const [ratte, riese, wirt] = mitHausregel(ABENTEUER, "harte-kaempfe").npcs;
    expect(ratte!.werte).toEqual({ ...werte, lebensenergie: 6, attacke: 12, parade: 4, trefferpunkte: "2W6+1" });
    expect(ratte!.verhalten[1]).toMatch(/6 statt 10.*60 Prozent/);
    expect(riese!.werte).toMatchObject({ attacke: 18, parade: 1, trefferpunkte: "1W6+2" });
    expect(wirt).toEqual(vorher.npcs[2]);
    expect(ABENTEUER).toEqual(vorher);
    expect(mitHausregel(ABENTEUER, undefined)).toBe(ABENTEUER);
  });

  it("steht mit dem Spielbeginn fest", () => {
    const neu = new Speicher();
    expect(hausregelFuer(neu, "harte-kaempfe")).toBe("harte-kaempfe");
    neu.schreibe("stand", { phase: "vorbereitung" });
    expect(hausregelFuer(neu, undefined)).toBeUndefined();
    expect(hausregelFuer(neu, "harte-kaempfe")).toBe("harte-kaempfe");
    neu.schreibe("stand", { phase: "spiel" });
    expect(hausregelFuer(neu, undefined)).toBe("harte-kaempfe");

    const alt = new Speicher();
    alt.schreibe("stand", { phase: "spiel" });
    expect(hausregelFuer(alt, "harte-kaempfe")).toBeUndefined();
  });

  it("ist ohne Angabe aus und weist Tippfehler zurück", () => {
    expect([liesHausregel(undefined), liesHausregel("aus"), liesHausregel("")]).toEqual([undefined, undefined, undefined]);
    expect(() => liesHausregel("harte-kämpfe")).toThrow(/harte-kaempfe/);
  });
});
