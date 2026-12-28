import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { fuehreWerkzeugAus, werkzeugeFuer } from "../meister/werkzeuge.js";
import { systemprompt } from "../meister/prompt.js";
import { gestaltungVon, type Abenteuer } from "../modell.js";
import { ladeSymbolhelden, ladeSymbolregeln } from "../regeln/laden.js";
import { setzeSymbolspiel } from "../regeln/symbolheld.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";

const beispiel = (name: string) => fileURLToPath(new URL(`../../beispiele/${name}`, import.meta.url));

const ABENTEUER: Abenteuer = {
  id: "symboltest",
  titel: "Die Schenke",
  quelle: "Test",
  regelsystem: "symbol",
  hintergrund: "Eine Schenke.",
  meisterwissen: [],
  startSzeneId: "schenke",
  szenen: [{ id: "schenke", titel: "Schenke", allgemein: "Eine Schenke.", speziell: "", meister: [], npcs: [], ausgaenge: [], schaetze: [] }],
  npcs: [],
  abschluss: { bedingung: "Ruhe.", abenteuerpunkteJeHeld: 0, belohnung: "Keine." },
  luecken: [],
};

beforeAll(() => {
  const regeln = ladeSymbolregeln(beispiel("symbolregeln.beispiel.json"));
  setzeSymbolspiel({ regeln, helden: ladeSymbolhelden(beispiel("symbolhelden.beispiel.json"), regeln) });
});

/** `seite`: Jeder Würfel zeigt diese Seite (1 ist bei allen Beispielwürfeln leer). */
function aufbau(seite = 1) {
  const spiel = new Spiel(ABENTEUER, new Speicher(":memory:"), () => seite);
  const anna = spiel.spielerAnlegen("Anna");
  const ben = spiel.spielerAnlegen("Ben");
  return { spiel, anna, ben };
}

describe("Abenteuer mit Symbolwürfeln", () => {
  it("lässt jeden einen fertigen Helden wählen, jeden nur einmal", () => {
    const { spiel, anna, ben } = aufbau();
    expect(spiel.spielerSicht(anna.id).heldenwahl?.map((h) => h.id)).toEqual(["mira", "brock"]);
    spiel.heldWaehlen(anna.id, "mira");
    expect(() => spiel.heldWaehlen(ben.id, "mira")).toThrow(/spielt schon Anna/);
    expect(() => spiel.heldErschaffen(ben.id, {} as never)).toThrow(/fertigen Helden/);
    spiel.heldWaehlen(anna.id, "brock");
    spiel.heldWaehlen(ben.id, "mira");
    const sicht = spiel.spielerSicht(anna.id);
    expect(sicht.figur?.name).toBe("Brock");
    expect(sicht.symbolbogen?.fertigkeiten.find((f) => f.id === "raufen")?.rang).toBe(2);
    expect(sicht.markt).toBeUndefined();
    expect(spiel.tischSicht().gruppe.map((g) => g.heldentyp)).toEqual(["Hüne, Schmied", "Mensch, Kundschafterin"]);
  });

  it("würfelt die Probe im Server und bucht Vorteile und Bedrohungen als Erschöpfung", () => {
    // Seite 3: Gunstwürfel zeigen einen Vorteil, der Mühewürfel eine Bedrohung, Meisterwürfel zwei Erfolge.
    const { spiel, anna } = aufbau(3);
    const held = spiel.heldWaehlen(anna.id, "brock");
    spiel.starten();
    spiel.holePost();
    expect(spiel.belastungAendern(held.id, "erschoepfung", 2, "Hitze")).toMatch(/Erschöpfung 0 → 2/);
    expect(spiel.symbolprobeAnfordern(held.id, "klettern", "leicht", "Hinauf")).toMatch(/Aussicht \d+ %/);
    const karte = spiel.spielerSicht(anna.id).anforderungen[0]!;
    expect(karte.symbol?.wuerfel.reduce((n, w) => n + w.anzahl, 0)).toBeGreaterThan(1);
    expect(() => spiel.wurfEintragen(anna.id, karte.id, 3)).toThrow(/wirft der Server/);
    spiel.wuerfleFuer(anna.id, karte.id);
    expect(spiel.offeneAnforderungen).toHaveLength(0);
    const post = spiel.holePost().join("\n");
    expect(post).toMatch(/\[Wurf\] Brock: Probe auf .* \(leicht\)/);
    const { erschoepfung } = spiel.spielerSicht(anna.id).symbolbogen!;
    expect(post).toContain(`Erschöpfung 2 → ${erschoepfung.aktuell}`);
    expect(erschoepfung.aktuell).toBeLessThan(2);
    // Der Verlauf zeigt die geworfenen Würfel: je Würfel Farbe und was oben liegt.
    const wurf = spiel.ereignisseFuer(anna.id).findLast((e) => e.art === "wurf");
    const bild = wurf?.art === "wurf" ? wurf.symbole : undefined;
    expect(bild?.length).toBe(karte.symbol!.wuerfel.reduce((n, w) => n + w.anzahl, 0));
    expect(bild?.every((w) => w.name && w.farbe)).toBe(true);
    expect(bild?.flatMap((w) => w.symbole)).toContain("vorteil");
  });

  it("gibt den Ansichten die Gestaltung des Abenteuers, sonst die des Regelsystems", () => {
    expect(gestaltungVon({ regelsystem: "symbol" })).toBe("weltraum");
    expect(gestaltungVon({ regelsystem: "symbol", gestaltung: "eigene" })).toBe("eigene");
    expect(gestaltungVon({})).toBeUndefined();
    const { spiel, anna } = aufbau(1);
    expect(spiel.spielerSicht(anna.id).gestaltung).toBe("weltraum");
    expect(spiel.tischSicht().gestaltung).toBe("weltraum");
  });

  it("lässt Vorteile ungebucht, wenn der Spielleiter sie selbst deutet, und kennt günstige Umstände", () => {
    const { spiel, anna } = aufbau(3);
    const held = spiel.heldWaehlen(anna.id, "brock");
    spiel.starten();
    spiel.holePost();
    spiel.symbolprobeAnfordern(held.id, "klettern", "knifflig", "Hinauf", { guenstig: 1, frei: true });
    expect(spiel.spielerSicht(anna.id).anforderungen[0]!.symbol?.wuerfel.map((w) => w.name)).toContain("Rückenwindwürfel");
    spiel.wuerfleFuer(anna.id, spiel.offeneAnforderungen[0]!.id);
    expect(spiel.spielerSicht(anna.id).symbolbogen?.erschoepfung.aktuell).toBe(0);
    expect(() => spiel.symbolprobeAnfordern(held.id, "fliegen", "leicht", "x")).toThrow(/Unbekannte Fertigkeit/);
    expect(() => spiel.symbolprobeAnfordern(held.id, "klettern", "unmöglich", "x")).toThrow();
  });

  it("wer über dem Limit ist, ist außer Gefecht und für den Kern nicht mehr handlungsfähig", () => {
    const { spiel, anna } = aufbau();
    const held = spiel.heldWaehlen(anna.id, "mira");
    spiel.starten();
    const limit = spiel.spielerSicht(anna.id).symbolbogen!.erschoepfung.max;
    expect(spiel.belastungAendern(held.id, "erschoepfung", limit + 1, "Hitze")).toMatch(/außer Gefecht/);
    expect(spiel.tischSicht().gruppe[0]!.zustand).toBe("bewusstlos");
    expect(() => spiel.symbolprobeAnfordern(held.id, "schleichen", "leicht", "x")).toThrow(/außer Gefecht/);
    spiel.belastungAendern(held.id, "erschoepfung", -3, "Verschnaufen");
    expect(spiel.tischSicht().gruppe[0]!.zustand).toBe("handlungsfaehig");
    expect(spiel.kurzstand()).toMatch(/Mira Feldwebel \(held_\d+\), Mensch, Kundschafterin: Wunden 0\//);
  });

  it("gibt dem Spielleiter die passenden Werkzeuge und einen eigenen Auftrag", () => {
    const namen = werkzeugeFuer(ABENTEUER).map((w) => w.name);
    expect(namen).toContain("symbolprobe_anfordern");
    expect(namen).toContain("szene_wechseln");
    expect(namen).not.toContain("probe_anfordern");
    expect(namen).not.toContain("kampfrunde");
    expect(werkzeugeFuer({}).map((w) => w.name)).not.toContain("symbolprobe_anfordern");
    const auftrag = systemprompt(ABENTEUER);
    expect(auftrag).toContain("- schleichen: ");
    expect(auftrag).toContain("leicht (1)");
    expect(auftrag).not.toContain("Schwarze Auge");

    const { spiel, anna } = aufbau();
    const held = spiel.heldWaehlen(anna.id, "mira");
    spiel.starten();
    expect(fuehreWerkzeugAus(spiel, "probe_anfordern", { held: held.id, wert: "mut", zuschlag: 0, grund: "x" }).fehler).toBe(true);
    expect(fuehreWerkzeugAus(spiel, "symbolprobe_anfordern", { held: held.id, fertigkeit: "schleichen", schwierigkeit: "leicht", grund: "x" }).fehler).toBe(false);
  });
});

/** Ein Raufbold nach den erfundenen Beispielregeln: schlägt nur hautnah zu. */
const MIT_GEGNERN: Abenteuer = {
  ...ABENTEUER,
  szenen: [{ ...ABENTEUER.szenen[0]!, npcs: [{ vorlageId: "raufbold", anzahl: 1, jeHeld: true }] }],
  npcs: [
    {
      id: "raufbold",
      name: "Raufbold",
      beschreibung: "Sucht Streit.",
      verhalten: [],
      wissen: [],
      symbol: {
        eigenschaften: { kraft: 2, geschick: 1, verstand: 1 },
        fertigkeiten: { raufen: 1 },
        absorption: 1,
        wundenlimit: 3,
        waffen: [{ name: "Knüppel", fertigkeit: "raufen", reichweite: "hautnah", schaden: 3, kritisch: 3 }],
      },
    },
  ],
};

describe("Kampf mit Symbolwürfeln", () => {
  /** `seite` wie oben; 2 heißt: Gunst- und Meisterwürfel zeigen einen Erfolg, Mühewürfel einen Fehlschlag. */
  function kampf(seite: number, plaetze: ("helden" | "gegner")[] = ["helden", "gegner", "helden"]) {
    const spiel = new Spiel(MIT_GEGNERN, new Speicher(":memory:"), () => seite);
    const anna = spiel.spielerAnlegen("Anna");
    const ben = spiel.spielerAnlegen("Ben");
    const mira = spiel.heldWaehlen(anna.id, "mira");
    const brock = spiel.heldWaehlen(ben.id, "brock");
    spiel.starten();
    spiel.holePost();
    const lage = spiel.kampfBeginnen(["raufbold_1", "raufbold_2"], plaetze, "nah", { [brock.id]: "hautnah" });
    return { spiel, anna, ben, mira, brock, lage };
  }

  it("stellt so viele Gegner wie Helden und nennt dem Spielleiter die Lage", () => {
    const { spiel, lage, mira } = kampf(1);
    expect(lage).toContain("Kampf, Runde 1");
    expect(lage).toContain("Jetzt dran: ein Platz der Helden");
    expect(spiel.kurzstand()).toMatch(/Raufbold 1 \(raufbold_1\): Wunden 0\/3/);
    expect(spiel.kurzstand()).toContain("Mira Feldwebel: Raufbold 1 nah, Raufbold 2 nah");
    const sicht = spiel.spielerSicht(spiel.tischSicht().gruppe.length ? "spieler_1" : "");
    expect(sicht.kampflage).toMatchObject({ runde: 1, dran: true });
    expect(sicht.kampflage?.gegner.map((g) => g.entfernung)).toEqual(["nah", "nah"]);
    expect(spiel.tischSicht().imKampf).toBe(true);
    expect(mira.id).toBe("held_3");
  });

  it("hält die Zugfolge ein: Plätze gehören einer Seite, jeder hat einen Zug je Runde", () => {
    const { spiel, mira, brock } = kampf(1);
    expect(() => spiel.kampfzug("raufbold_1", { aktion: "keine" })).toThrow(/nicht dran.*Helden/s);
    spiel.kampfzug(mira.id, { aktion: "keine", vorher: "deckung" });
    expect(() => spiel.kampfzug(brock.id, { aktion: "keine" })).toThrow(/Gegnern/);
    // Zwei Gegner teilen sich den einen Platz.
    spiel.kampfzug("raufbold_1", { aktion: "keine" });
    spiel.kampfzug("raufbold_2", { aktion: "keine" });
    expect(() => spiel.kampfzug(mira.id, { aktion: "keine" })).toThrow(/nicht dran/);
    spiel.kampfzug(brock.id, { aktion: "keine" });
    // Neue Runde, wieder die Helden.
    expect(spiel.kampfzug(brock.id, { aktion: "keine" })).toContain("Runde 2");
  });

  it("prüft Reichweite und bewegt um eine Reichweite", () => {
    const { spiel, mira, brock } = kampf(1, ["helden", "helden", "gegner"]);
    // Brocks Hammer reicht nur hautnah, er steht aber schon dort; Miras Fäuste nicht.
    expect(() => spiel.kampfzug(mira.id, { aktion: "angriff", ziel: "raufbold_1", waffe: "Fäuste" })).toThrow(/zu weit weg/);
    // Der abgelehnte Zug hat nichts verbraucht.
    const text = spiel.kampfzug(mira.id, { aktion: "angriff", ziel: "raufbold_1", waffe: "Fäuste", vorher: "naeher", vorherZiel: "raufbold_1" });
    expect(text).toContain("jetzt hautnah");
    expect(spiel.kurzstand()).toContain("Mira Feldwebel: Raufbold 1 hautnah, Raufbold 2 hautnah");
    expect(spiel.offeneAnforderungen).toHaveLength(1);
    expect(spiel.spielerSicht("spieler_1").anforderungen[0]!.symbol?.wuerfel.length).toBeGreaterThan(0);
    spiel.kampfzug(brock.id, { aktion: "keine" });
  });

  it("wertet die Runde in der Zugfolge aus, sobald gewürfelt ist: Schaden minus Absorption, Besiegte fallen aus", () => {
    const { spiel, anna, ben, brock, mira } = kampf(2);
    // Brock: Schmiedehammer 6 Schaden, steht hautnah. Jeder Würfel zeigt Seite 2.
    spiel.kampfzug(brock.id, { aktion: "angriff", ziel: "raufbold_1" });
    const gegner = spiel.kampfzug("raufbold_1", { aktion: "angriff", ziel: brock.id });
    expect(gegner).toContain("angesagt");
    spiel.kampfzug("raufbold_2", { aktion: "keine", vorher: "naeher", vorherZiel: mira.id });
    spiel.kampfzug(mira.id, { aktion: "angriff", ziel: "raufbold_1", waffe: "Steinschleuder", vorher: "zielen" });
    expect(spiel.holePost().join("")).not.toContain("[Kampfrunde]");
    // Mira würfelt zuerst, ausgewertet wird trotzdem erst, wenn Brock vor ihr gewürfelt hat.
    spiel.wuerfleFuer(anna.id, spiel.spielerSicht(anna.id).anforderungen[0]!.id);
    expect(spiel.holePost().join("")).not.toContain("[Kampfrunde]");
    spiel.wuerfleFuer(ben.id, spiel.spielerSicht(ben.id).anforderungen[0]!.id);
    const post = spiel.holePost().join("\n");
    expect(post).toContain("[Kampfrunde]");
    expect(post).toMatch(/Brock greift Raufbold 1 mit Schmiedehammer an.*Treffer: \d+ Schaden, nach Absorption \d+ Wunden\. Raufbold 1 ist besiegt\./);
    expect(post).toContain("Raufbold 1 kommt nicht mehr zum Angriff.");
    // Miras Ziel liegt schon: Der Schuss geht auf den anderen Gegner in gleicher Entfernung oder verfällt.
    expect(post).toMatch(/Mira Feldwebel (greift Raufbold 2|findet kein Ziel mehr)/);
    expect(spiel.kurzstand()).toMatch(/Raufbold 1 \(raufbold_1\): Wunden \d+\/3, besiegt/);
    expect(spiel.spielerSicht(ben.id).symbolbogen?.wunden.aktuell).toBe(0);
  });

  it("Gegner treffen Helden: Wunden, und nach dem Kampf erholt sich die Erschöpfung", () => {
    // Seite 3: Der Meisterwürfel zeigt zwei Erfolge, die Mühewürfel nur Bedrohungen.
    const { spiel, brock, mira } = kampf(3, ["gegner", "helden"]);
    spiel.belastungAendern(brock.id, "erschoepfung", 3, "Hitze");
    const text = spiel.kampfzug("raufbold_1", { aktion: "angriff", ziel: brock.id });
    // Ohne offene Würfelkarte kommt das Ergebnis gleich als Antwort.
    expect(text).toMatch(/Raufbold 1 greift Brock mit Knüppel an.*Treffer/);
    expect(() => spiel.kampfzug("raufbold_2", { aktion: "angriff", ziel: mira.id })).toThrow(/zu weit weg/);
    const ende = spiel.kampfBeenden();
    expect(ende).toMatch(/Brock erholt sich: Erschöpfung 3 → \d/);
    expect(spiel.kurzstand()).not.toContain("Kampf, Runde");
    expect(() => spiel.kampfzug(brock.id, { aktion: "keine" })).toThrow(/kein Kampf/);
  });

  it("ein Heilmittel nimmt Wunden und ist danach verbraucht", () => {
    const { spiel, mira } = kampf(1);
    spiel.belastungAendern(mira.id, "wunden", 5, "Sturz");
    const vorher = spiel.spielerSicht("spieler_1").symbolbogen!;
    const mittel = vorher.ausruestung.find((g) => g.heilt);
    if (!mittel) return expect(() => spiel.kampfzug(mira.id, { aktion: "keine", vorher: "heilmittel" })).toThrow(/kein Heilmittel/);
    expect(spiel.kampfzug(mira.id, { aktion: "keine", vorher: "heilmittel" })).toContain(`Noch ${mittel.anzahl - 1} übrig`);
    expect(spiel.spielerSicht("spieler_1").symbolbogen!.wunden.aktuell).toBe(Math.max(0, 5 - mittel.heilt!.wunden));
  });
});
