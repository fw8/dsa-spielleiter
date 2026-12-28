import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ladeWuerfelsatz } from "./laden.js";
import { erfolgschance, ergebniszeile, grundpool, poolzeile, pruefeWuerfelsatz, schwierigkeit, vereine, werteAb, werteAuf, werteAus, wuerfle, type Seite, type Wuerfelsatz } from "./symbolwuerfel.js";

/** Erfundene Würfel, siehe die Datei. */
const SATZ = ladeWuerfelsatz(fileURLToPath(new URL("../../beispiele/symbolregeln.beispiel.json", import.meta.url)));

const wurf = (...seiten: Seite[]) => seiten.map((symbole) => ({ symbole }));
/** Zufall, der die genannten Seiten der Reihe nach liefert. */
const reihe = (...seiten: number[]) => () => seiten.shift() ?? 1;

describe("Symbolwürfel", () => {
  it("hebt Erfolg gegen Fehlschlag und Vorteil gegen Bedrohung auf", () => {
    expect(werteAus(wurf(["erfolg", "erfolg"], ["fehlschlag"], ["vorteil"], ["bedrohung", "bedrohung"]))).toMatchObject({ gelungen: true, erfolge: 1, fehlschlaege: 0, vorteile: 0, bedrohungen: 1 });
    expect(werteAus(wurf(["erfolg"], ["fehlschlag"], ["vorteil", "vorteil"]))).toMatchObject({ gelungen: false, erfolge: 0, fehlschlaege: 0, vorteile: 2 });
    expect(werteAus(wurf(["fehlschlag", "fehlschlag"], ["erfolg"]))).toMatchObject({ gelungen: false, fehlschlaege: 1 });
    expect(werteAus([])).toMatchObject({ gelungen: false, erfolge: 0, vorteile: 0 });
  });

  it("zählt Triumph als Erfolg und Verzweiflung als Fehlschlag, ohne dass sie einander aufheben", () => {
    expect(werteAus(wurf(["triumph"]))).toMatchObject({ gelungen: true, erfolge: 1, triumphe: 1 });
    expect(werteAus(wurf(["triumph"], ["verzweiflung"]))).toMatchObject({ gelungen: false, erfolge: 0, fehlschlaege: 0, triumphe: 1, verzweiflungen: 1 });
    expect(werteAus(wurf(["triumph"], ["fehlschlag", "fehlschlag"]))).toMatchObject({ gelungen: false, fehlschlaege: 1, triumphe: 1 });
    expect(werteAus(wurf(["erfolg", "erfolg"], ["verzweiflung"]))).toMatchObject({ gelungen: true, erfolge: 1, verzweiflungen: 1 });
  });

  it("zählt helle und dunkle Seiten getrennt", () => {
    expect(werteAus(wurf(["hell", "hell"], ["dunkel"]))).toMatchObject({ gelungen: false, hell: 2, dunkel: 1 });
  });

  it("würfelt jeden Würfel des Pools und nennt die Seite", () => {
    const geworfen = wuerfle(SATZ, { gunst: 2, muehe: 1 }, reihe(4, 1, 2));
    expect(geworfen).toEqual([
      { wuerfel: "gunst", seite: 4, symbole: ["erfolg", "vorteil"] },
      { wuerfel: "gunst", seite: 1, symbole: [] },
      { wuerfel: "muehe", seite: 2, symbole: ["fehlschlag"] },
    ]);
    expect(werteAus(geworfen)).toMatchObject({ gelungen: false, erfolge: 0, vorteile: 1 });
    expect(wuerfle(SATZ, {})).toEqual([]);
  });

  it("würfelt ohne festen Zufall nur Seiten, die es gibt", () => {
    for (const w of wuerfle(SATZ, { meisterschaft: 200, schicksal: 200 })) expect(SATZ.wuerfel[w.wuerfel]!.seiten[w.seite - 1]).toBe(w.symbole);
  });

  it("lehnt unbekannte Würfel und krumme Anzahlen ab", () => {
    expect(() => wuerfle(SATZ, { glueck: 1 })).toThrow(/Unbekannter Würfel/);
    expect(() => wuerfle(SATZ, { gunst: -1 })).toThrow(/Anzahl/);
    expect(() => wuerfle(SATZ, { gunst: 1.5 })).toThrow(/Anzahl/);
    expect(() => erfolgschance(SATZ, { glueck: 1 })).toThrow(/Unbekannter Würfel/);
  });

  it("baut den Grundpool aus dem größeren Wert und wertet so viele auf wie der kleinere", () => {
    expect(grundpool(SATZ, "gunst", 3, 1)).toEqual({ gunst: 2, meisterschaft: 1 });
    expect(grundpool(SATZ, "gunst", 1, 3)).toEqual({ gunst: 2, meisterschaft: 1 });
    expect(grundpool(SATZ, "gunst", 2, 0)).toEqual({ gunst: 2 });
    expect(grundpool(SATZ, "gunst", 2, 2)).toEqual({ gunst: 0, meisterschaft: 2 });
    expect(grundpool(SATZ, "muehe", 2, 1)).toEqual({ muehe: 1, verhaengnis: 1 });
    expect(() => grundpool(SATZ, "gunst", -1, 2)).toThrow(/Grundpool/);
  });

  it("legt beim Aufwerten einen Würfel dazu, wenn keiner mehr da ist", () => {
    expect(werteAuf(SATZ, { gunst: 2 }, "gunst")).toEqual({ gunst: 1, meisterschaft: 1 });
    expect(werteAuf(SATZ, { gunst: 1 }, "gunst", 2)).toEqual({ gunst: 1, meisterschaft: 1 });
    expect(werteAuf(SATZ, { gunst: 1 }, "gunst", 3)).toEqual({ gunst: 0, meisterschaft: 2 });
    expect(werteAuf(SATZ, {}, "muehe", 1)).toEqual({ muehe: 1 });
    expect(() => werteAuf(SATZ, { meisterschaft: 1 }, "meisterschaft")).toThrow(/aufwerten/);
  });

  it("wertet ab, solange aufgewertete Würfel da sind", () => {
    expect(werteAb(SATZ, { gunst: 1, meisterschaft: 2 }, "gunst")).toEqual({ gunst: 2, meisterschaft: 1 });
    expect(werteAb(SATZ, { meisterschaft: 1 }, "gunst", 3)).toEqual({ gunst: 1, meisterschaft: 0 });
    expect(werteAb(SATZ, { gunst: 2 }, "gunst")).toEqual({ gunst: 2 });
  });

  it("legt Pools zusammen und kennt die Schwierigkeitsgrade", () => {
    expect(vereine(grundpool(SATZ, "gunst", 2, 1), schwierigkeit(SATZ, "knifflig"), { muehe: 1 })).toEqual({ gunst: 1, meisterschaft: 1, muehe: 3 });
    expect(schwierigkeit(SATZ, "mühelos")).toEqual({ muehe: 0 });
    expect(() => schwierigkeit(SATZ, "unmöglich")).toThrow(/Schwierigkeit/);
  });

  it("rechnet die Erfolgschance genau", () => {
    expect(erfolgschance(SATZ, {})).toBe(0);
    expect(erfolgschance(SATZ, { gunst: 1 })).toBeCloseTo(2 / 4);
    // Meisterwürfel: Erfolg, Doppelerfolg, Erfolg mit Vorteil und Triumph zählen.
    expect(erfolgschance(SATZ, { meisterschaft: 1 })).toBeCloseTo(4 / 6);
    // Gunst +1 mit 2/4, Mühe -1 mit 2/4: gelungen nur bei +1 und 0.
    expect(erfolgschance(SATZ, { gunst: 1, muehe: 1 })).toBeCloseTo(1 / 4);
    expect(erfolgschance(SATZ, { gunst: 2 })).toBeCloseTo(3 / 4);
  });

  it("stimmt mit vielen Würfen überein", () => {
    const pool = { gunst: 2, meisterschaft: 1, muehe: 2, verhaengnis: 1 };
    let gelungen = 0;
    const anzahl = 20000;
    for (let i = 0; i < anzahl; i++) if (werteAus(wuerfle(SATZ, pool)).gelungen) gelungen++;
    expect(gelungen / anzahl).toBeCloseTo(erfolgschance(SATZ, pool), 1);
  });

  it("beschreibt Pool und Ergebnis in Worten", () => {
    expect(poolzeile(SATZ, { gunst: 2, meisterschaft: 0, muehe: 1 })).toBe("2 Gunstwürfel, 1 Mühewürfel");
    expect(poolzeile(SATZ, {})).toBe("keine Würfel");
    expect(ergebniszeile(werteAus(wurf(["erfolg", "erfolg"], ["bedrohung"])))).toBe("Gelungen mit 2 Erfolgen, 1 Bedrohung.");
    expect(ergebniszeile(werteAus(wurf(["triumph"], ["vorteil", "vorteil"])))).toBe("Gelungen mit 1 Erfolg, 2 Vorteile, 1 Triumph.");
    expect(ergebniszeile(werteAus(wurf(["fehlschlag", "fehlschlag"], ["verzweiflung"])))).toBe("Misslungen mit 3 Fehlschlägen, 1 Verzweiflung.");
    expect(ergebniszeile(werteAus(wurf(["erfolg"], ["fehlschlag"])))).toBe("Misslungen.");
    expect(ergebniszeile(werteAus(wurf(["hell", "hell"], ["dunkel"])))).toBe("Misslungen, 2 helle Machtpunkte, 1 dunkler Machtpunkt.");
  });

  it("findet Fehler im Würfelsatz", () => {
    expect(pruefeWuerfelsatz(SATZ)).toEqual([]);
    const mit = (aenderung: object) => pruefeWuerfelsatz({ ...SATZ, ...aenderung } as Wuerfelsatz).join();
    expect(mit({ wuerfel: {} })).toMatch(/Keine Würfel/);
    expect(mit({ wuerfel: { a: { name: "A", seiten: [[], ["glück"]] } } })).toMatch(/unbekanntes Symbol "glück"/);
    expect(mit({ wuerfel: { a: { name: "A", seiten: [[]] } } })).toMatch(/zwei Seiten/);
    expect(mit({ wuerfel: { a: { name: "A", seiten: [[], "erfolg"] } } })).toMatch(/Liste von Symbolen/);
    expect(mit({ wuerfel: { a: { name: "A", seiten: [[], []], aufgewertet: "b" } } })).toMatch(/unbekanntem Würfel "b"/);
    expect(mit({ schwierigkeiten: { wuerfel: "nix", stufen: { leicht: 1.5 } } })).toMatch(/unbekannter Würfel "nix".*ganze Zahl/);
    expect(() => ladeWuerfelsatz("gibt/es/nicht.json")).toThrow(/Würfel fehlen/);
  });
});
