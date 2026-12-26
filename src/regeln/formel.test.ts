import { describe, expect, it } from "vitest";
import { rechne } from "./formel.js";
import { pruefeRegelwerk } from "./regelwerk.js";
import { TESTREGELWERK } from "./testregelwerk.js";

describe("Formeln", () => {
  it("rechnet Punkt vor Strich, mit Klammern, min, max und Vergleichen", () => {
    const w = { a: 3, b: 4 };
    expect(rechne("a + b * 2", w)).toBe(11);
    expect(rechne("(a + b) * 2 - 1", w)).toBe(13);
    expect(rechne("10 - 3 - 2", w)).toBe(5);
    expect(rechne("min(a, b, 9) + max(a, b)", w)).toBe(7);
    expect(rechne("-a + 5", w)).toBe(2);
    expect([rechne("a < b", w), rechne("a + 1 < b", w), rechne("a + 1 <= b", w), rechne("a > b", w), rechne("b >= 4", w)]).toEqual([1, 0, 1, 0, 1]);
  });

  it("lehnt Unbekanntes und Kaputtes ab", () => {
    for (const f of ["a + c", "a +", "(a", "a b", "a; b", "constructor", "min(a", ""]) expect(() => rechne(f, { a: 1, b: 1 }), f).toThrow(/Formel/);
  });

  it("findet Fehler in Zauberregeln schon beim Laden", () => {
    expect(pruefeRegelwerk(TESTREGELWERK)).toEqual([]);
    const [z] = TESTREGELWERK.zauber;
    const mit = (regel: object) => pruefeRegelwerk({ ...TESTREGELWERK, zauber: [{ ...z!, regel: regel as never }] }).join();
    expect(mit({ kosten: "wurf" })).toMatch(/wurf/);
    expect(mit({ kosten: "2 * stuffe" })).toMatch(/stuffe/);
    expect(mit({})).toMatch(/kosten/);
    expect(mit({ wurf: "drei", kosten: "1" })).toMatch(/Würfelnotation/);
  });
});
