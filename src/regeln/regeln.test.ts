import { describe, expect, it } from "vitest";
import { schadenspunkte, werteAngriff } from "./kampf.js";
import { regelwerk, setzeRegelwerk, zauberVon } from "./regelwerk.js";
import {
  apFuerStufe,
  eigenschaftswert,
  erfuelltVoraussetzungen,
  ersterSchlag,
  magieAnfaelligkeit,
  startkapital,
  stufeAusAp,
  zustand,
} from "./helden.js";
import { werteProbe } from "./probe.js";
import { istMoeglichesErgebnis, parseWurf, wurfBereich } from "./wuerfel.js";

describe("Würfelnotation", () => {
  it("liest Anzahl, Seiten und Bonus", () => {
    expect(parseWurf("1W6+4")).toEqual({ anzahl: 1, seiten: 6, bonus: 4 });
    expect(parseWurf("W20")).toEqual({ anzahl: 1, seiten: 20, bonus: 0 });
    expect(parseWurf("2w6 - 1")).toEqual({ anzahl: 2, seiten: 6, bonus: -1 });
  });

  it("lehnt Unsinn ab", () => {
    expect(() => parseWurf("Schwert")).toThrow();
    expect(() => parseWurf("0W6")).toThrow();
  });

  it("prüft, ob ein Ergebnis möglich ist", () => {
    const w = parseWurf("1W6+4");
    expect(wurfBereich(w)).toEqual({ min: 5, max: 10 });
    expect(istMoeglichesErgebnis(w, 5)).toBe(true);
    expect(istMoeglichesErgebnis(w, 10)).toBe(true);
    expect(istMoeglichesErgebnis(w, 4)).toBe(false);
    expect(istMoeglichesErgebnis(w, 11)).toBe(false);
  });
});

describe("Probe", () => {
  it("gelingt bei Wurf <= Wert", () => {
    expect(werteProbe(12, 12).gelungen).toBe(true);
    expect(werteProbe(12, 13).gelungen).toBe(false);
  });

  it("Zuschlag erschwert, Abzug erleichtert", () => {
    expect(werteProbe(12, 10, 3).gelungen).toBe(false);
    expect(werteProbe(12, 14, -2).gelungen).toBe(true);
    expect(werteProbe(12, 10, 3).differenz).toBe(-1);
  });

  it("19 und 20 scheitern immer, auch bei Minus-Proben", () => {
    expect(werteProbe(20, 19).gelungen).toBe(false);
    expect(werteProbe(12, 20, -10).gelungen).toBe(false);
    expect(werteProbe(18, 18).gelungen).toBe(true);
  });

  it("Beispiele aus dem Regelbuch (Alrik, KK 12)", () => {
    expect(werteProbe(12, 10).gelungen).toBe(true);
    expect(werteProbe(12, 10, 3).gelungen).toBe(false);
    expect(werteProbe(12, 15, -4).gelungen).toBe(true);
  });

  it("lehnt unmögliche W20-Würfe ab", () => {
    expect(() => werteProbe(12, 0)).toThrow();
    expect(() => werteProbe(12, 21)).toThrow();
    expect(() => werteProbe(12, 3.5)).toThrow();
  });
});

describe("Angriff", () => {
  const basis = { attacke: 11, parade: 9, trefferpunkte: "1W6+4", ruestungsschutz: 3 };

  it("verfehlt bei misslungener Attacke", () => {
    expect(werteAngriff({ ...basis, attackeWurf: 15 }).ausgang).toBe("verfehlt");
  });

  it("fordert den Paradewurf an", () => {
    expect(werteAngriff({ ...basis, attackeWurf: 5 }).ausgang).toBe("paradewurf_fehlt");
  });

  it("wird pariert", () => {
    expect(werteAngriff({ ...basis, attackeWurf: 5, paradeWurf: 9 }).ausgang).toBe("pariert");
  });

  it("fordert die Trefferpunkte an", () => {
    expect(werteAngriff({ ...basis, attackeWurf: 5, paradeWurf: 10 }).ausgang).toBe(
      "trefferpunkte_fehlen",
    );
  });

  it("zieht den Rüstungsschutz ab", () => {
    const r = werteAngriff({ ...basis, attackeWurf: 5, paradeWurf: 10, trefferpunkteWurf: 8 });
    expect(r).toMatchObject({ ausgang: "treffer", trefferpunkte: 8, schadenspunkte: 5 });
  });

  it("trifft ohne Parademöglichkeit direkt", () => {
    const r = werteAngriff({ ...basis, parade: undefined, attackeWurf: 5, trefferpunkteWurf: 6 });
    expect(r).toMatchObject({ ausgang: "treffer", schadenspunkte: 3 });
  });

  it("lehnt unmögliche Trefferpunkte ab", () => {
    expect(() =>
      werteAngriff({ ...basis, attackeWurf: 5, paradeWurf: 10, trefferpunkteWurf: 11 }),
    ).toThrow();
  });

  it("Schaden wird nie negativ", () => {
    expect(schadenspunkte(2, 5)).toBe(0);
  });
});

describe("Helden", () => {
  it("Eigenschaften und Startkapital aus W6", () => {
    expect(eigenschaftswert(1)).toBe(8);
    expect(eigenschaftswert(6)).toBe(13);
    expect(startkapital(1)).toBe(70);
    expect(startkapital(6)).toBe(120);
  });

  it("prüft Voraussetzungen der Heldentypen", () => {
    const e = { mut: 12, klugheit: 10, charisma: 13, geschicklichkeit: 9, koerperkraft: 12 };
    expect(erfuelltVoraussetzungen("abenteurer", e)).toBe(true);
    expect(erfuelltVoraussetzungen("krieger", e)).toBe(true);
    expect(erfuelltVoraussetzungen("zwerg", e)).toBe(false);
    expect(erfuelltVoraussetzungen("magier", e)).toBe(false);
  });

  it("bewusstlos ab 5, tot ab 0 Lebenspunkten", () => {
    expect(zustand(6)).toBe("handlungsfaehig");
    expect(zustand(5)).toBe("bewusstlos");
    expect(zustand(1)).toBe("bewusstlos");
    expect(zustand(0)).toBe("tot");
    expect(zustand(-3)).toBe("tot");
  });

  it("Stufenleiter wie im Regelbuch", () => {
    const tabelle = [
      0, 100, 300, 600, 1000, 1500, 2100, 2800, 3600, 4500, 5500, 6600, 7800, 9100, 10500, 12000,
      13600, 15300, 17100, 19000, 21000,
    ];
    tabelle.forEach((ap, i) => expect(apFuerStufe(i + 1)).toBe(ap));
    expect(stufeAusAp(0)).toBe(1);
    expect(stufeAusAp(99)).toBe(1);
    expect(stufeAusAp(100)).toBe(2);
    expect(stufeAusAp(299)).toBe(2);
    expect(stufeAusAp(50000)).toBe(21);
  });

  it("Magie-Anfälligkeit (Rufus: KL 10, Stufe 3)", () => {
    expect(magieAnfaelligkeit(10, 3)).toBe(16);
  });

  it("höchster Mut schlägt zuerst, Gleichstand bleibt offen", () => {
    const a = { id: "a", mut: 12 };
    const b = { id: "b", mut: 8 };
    const c = { id: "c", mut: 12 };
    expect(ersterSchlag([a, b])).toEqual([a]);
    expect(ersterSchlag([a, b, c])).toEqual([a, c]);
  });

  it("liest die Spanne der Trefferpunkte aus der Waffenliste", () => {
    const haumesser = regelwerk().waffen.find((w) => w.name === "Haumesser")!;
    expect(wurfBereich(parseWurf(haumesser.trefferpunkte))).toEqual({ min: 4, max: 9 });
  });

  it("nennt je Heldentyp nur die Zauber, die er beherrscht", () => {
    const vorher = regelwerk();
    const [z] = vorher.zauber;
    setzeRegelwerk({ ...vorher, zauber: [z!, { ...z!, id: "nur_magier", nurMagier: true }] });
    try {
      expect(zauberVon("magier")).toHaveLength(2);
      expect(zauberVon("elf").map((x) => x.id)).toEqual([z!.id]);
      expect(zauberVon("krieger")).toEqual([]);
    } finally {
      setzeRegelwerk(vorher);
    }
  });
});
