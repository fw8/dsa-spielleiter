import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ladeSymbolhelden, ladeSymbolregeln } from "./laden.js";
import { fertigkeitspool, gegenpool, probenpool, pruefeSymbolheld, pruefeSymbolregeln, type Symbolheld, type Symbolregeln } from "./symbolheld.js";
import { erfolgschance, poolzeile } from "./symbolwuerfel.js";

/** Erfundene Regeln und Helden, siehe die Dateien. */
const beispiel = (name: string) => fileURLToPath(new URL(`../../beispiele/${name}`, import.meta.url));
const REGELN = ladeSymbolregeln(beispiel("symbolregeln.beispiel.json"));
const [MIRA, BROCK] = ladeSymbolhelden(beispiel("symbolhelden.beispiel.json"), REGELN) as [Symbolheld, Symbolheld];

describe("Helden mit Symbolwürfeln", () => {
  it("baut den Pool einer Fertigkeit aus Eigenschaft und Rang", () => {
    // Geschick 3, Schleichen 2
    expect(fertigkeitspool(REGELN, MIRA, "schleichen")).toEqual({ gunst: 1, meisterschaft: 2 });
    // Kraft 2, Klettern 1
    expect(fertigkeitspool(REGELN, MIRA, "klettern")).toEqual({ gunst: 1, meisterschaft: 1 });
    // Ohne Rang zählt nur die Eigenschaft.
    expect(fertigkeitspool(REGELN, MIRA, "tuefteln")).toEqual({ gunst: 2 });
    expect(fertigkeitspool(REGELN, BROCK, "raufen")).toEqual({ gunst: 2, meisterschaft: 2 });
    expect(() => fertigkeitspool(REGELN, MIRA, "zaubern")).toThrow(/Unbekannte Fertigkeit/);
  });

  it("legt Schwierigkeit und Umstände dazu", () => {
    const pool = probenpool(REGELN, MIRA, "schleichen", "knifflig", { schicksal: 1 });
    expect(pool).toEqual({ gunst: 1, meisterschaft: 2, muehe: 2, schicksal: 1 });
    expect(poolzeile(REGELN, pool)).toBe("1 Gunstwürfel, 2 Meisterwürfel, 2 Mühewürfel, 1 Schicksalswürfel");
    expect(() => probenpool(REGELN, MIRA, "schleichen", "unmöglich")).toThrow(/Schwierigkeit/);
  });

  it("macht aus den Werten des Gegenspielers die schlechten Würfel einer vergleichenden Probe", () => {
    // Brock: Verstand 2, Tüfteln 1
    expect(gegenpool(REGELN, BROCK, "tuefteln")).toEqual({ muehe: 1, verhaengnis: 1 });
    const pool = probenpool(REGELN, MIRA, "schleichen", gegenpool(REGELN, BROCK, "tuefteln"));
    expect(pool).toEqual({ gunst: 1, meisterschaft: 2, muehe: 1, verhaengnis: 1 });
    // Leichter als gegen drei Mühewürfel, schwerer als gegen einen.
    const chance = erfolgschance(REGELN, pool);
    expect(chance).toBeLessThan(erfolgschance(REGELN, probenpool(REGELN, MIRA, "schleichen", "leicht")));
    expect(chance).toBeGreaterThan(0);
  });

  it("findet Fehler in den Regeln", () => {
    expect(pruefeSymbolregeln(REGELN)).toEqual([]);
    const mit = (aenderung: Partial<Symbolregeln>) => pruefeSymbolregeln({ ...REGELN, ...aenderung }).join();
    expect(mit({ grundwuerfel: "glueck" })).toMatch(/Grundwürfel "glueck"/);
    expect(mit({ grundwuerfel: "meisterschaft" })).toMatch(/aufgewerteten Würfel/);
    expect(mit({ fertigkeiten: { singen: { name: "Singen", eigenschaft: "stimme" } } })).toMatch(/unbekannte Eigenschaft "stimme"/);
    expect(mit({ eigenschaften: {} })).toMatch(/Keine Eigenschaften/);
    expect(() => ladeSymbolregeln("gibt/es/nicht.json")).toThrow(/Regeldaten fehlen/);
  });

  it("findet Fehler an einem Helden", () => {
    expect(pruefeSymbolheld(REGELN, MIRA)).toEqual([]);
    expect(pruefeSymbolheld(REGELN, BROCK)).toEqual([]);
    const mit = (aenderung: Partial<Symbolheld>) => pruefeSymbolheld(REGELN, { ...MIRA, ...aenderung }).join();
    expect(mit({ eigenschaften: { kraft: 2, geschick: 3 } })).toMatch(/Eigenschaft "verstand" fehlt/);
    expect(mit({ eigenschaften: { ...MIRA.eigenschaften, glueck: 2 } })).toMatch(/unbekannte Eigenschaft "glueck"/);
    expect(mit({ fertigkeiten: { zaubern: 1 } })).toMatch(/unbekannte Fertigkeit "zaubern"/);
    expect(mit({ fertigkeiten: { klettern: -1 } })).toMatch(/Rang in "klettern"/);
    expect(mit({ wundenlimit: 0 })).toMatch(/wundenlimit/);
    expect(mit({ waffen: [{ name: "Bogen", fertigkeit: "schiessen", reichweite: "weit", schaden: 5 }] })).toMatch(/unbekannte Fertigkeit "schiessen".*unbekannte Reichweite "weit"/);
    expect(mit({ ausruestung: [{ name: "Seil", anzahl: 0 }] })).toMatch(/Anzahl ab 1/);
    expect(() => ladeSymbolhelden("gibt/es/nicht.json", REGELN)).toThrow(/Helden fehlen/);
  });
});
