import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import type { Spielleiter } from "../meister/meister.js";
import { fuehreWerkzeugAus } from "../meister/werkzeuge.js";
import "../regeln/testregelwerk.js";
import { genannte, type Merksatz } from "./gedaechtnis.js";
import { Runde } from "./runde.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";
import { gruppeAus, uebernimmGruppe } from "./uebernahme.js";

const muehle = ladeAbenteuer("beispiele/abenteuer.beispiel.json");
const wuerfe = { mut: 6, klugheit: 6, charisma: 6, geschicklichkeit: 6, koerperkraft: 6 };
const satz = (id: number, ueber: string, auch?: string[]): Merksatz => ({ id, ueber, art: "person", text: "x", abenteuer: "Früher", ...(auch ? { auch } : {}) });

let datei: string;
let speicher: Speicher;
let spiel: Spiel;
let spielerId: string;
beforeEach(() => {
  datei = join(mkdtempSync(join(tmpdir(), "dsa-")), "alt.sqlite");
  speicher = new Speicher(datei);
  spiel = new Spiel(muehle, speicher);
  spielerId = spiel.spielerAnlegen("Anna").id;
  spiel.heldErschaffen(spielerId, { name: "Mira Hagedorn", heldentyp: "krieger", wuerfe, startkapitalWurf: 6 });
});
const ansage = (text: string) => [`[Mira Hagedorn (held_2), gespielt von Anna]: ${text}`];
const ruf = (name: string, eingabe: object) => fuehreWerkzeugAus(spiel, name, eingabe);

describe("Namen im Text", () => {
  const alle = [satz(1, "Graf Odo Rabenfels"), satz(2, "Alrik", ["der Müller"]), satz(3, "Ort"), satz(4, "Graf Wenzel"), satz(5, "Hagedorn")];
  it("findet volle Namen, eindeutige Namensteile, andere Namen und den Genitiv", () => {
    expect([...genannte(alle, "Wo wohnt Rabenfels?")]).toEqual(["Graf Odo Rabenfels"]);
    expect([...genannte(alle, "Das ist Alriks Hut.")]).toEqual(["Alrik"]);
    expect([...genannte(alle, "Ich frage DER MÜLLER, ja?")]).toEqual(["Alrik"]);
  });
  it("lässt sich von Titeln, Wortteilen und Heldennamen nicht täuschen", () => {
    expect([...genannte(alle, "Der Graf kommt sofort.")]).toEqual([]);
    expect([...genannte([satz(1, "Bruder Hagedorn")], "Mira Hagedorn lauscht.", ["Mira Hagedorn"])]).toEqual([]);
  });
});

describe("Kampagnengedächtnis", () => {
  it("legt Genanntes von selbst vor, Offenes zuerst, und wiederholt es nicht in jedem Zug", () => {
    spiel.gedaechtnisUebernehmen([
      { ueber: "Alrik", art: "person", text: "Alrik verkauft Rüben.", abenteuer: "Früher" },
      { ueber: "Alrik", art: "person", zu: "Mira Hagedorn", offen: true, text: "Alrik schuldet Mira ein Pferd.", abenteuer: "Früher" },
      { ueber: "Bosper", art: "person", text: "Bosper ist tot.", abenteuer: "Früher" },
    ]);
    expect(spiel.gedaechtnisFuer(ansage("Ich gehe weiter."))).toBe("");
    const block = spiel.gedaechtnisFuer(ansage("Ich suche Alrik."));
    expect(block.indexOf("Pferd")).toBeGreaterThan(0);
    expect(block.indexOf("Pferd")).toBeLessThan(block.indexOf("Rüben"));
    expect(block).not.toContain("Bosper");
    expect(spiel.gedaechtnisFuer(ansage("Ich suche Alrik."))).toBe("");
    for (let i = 0; i < 14; i++) spiel.gedaechtnisFuer(ansage("Weiter."));
    expect(spiel.gedaechtnisFuer(ansage("Ich suche Alrik."))).toContain("Pferd");
  });

  it("begrenzt die Menge je Zug und holt den Rest beim nächsten Mal nach", () => {
    spiel.gedaechtnisUebernehmen(Array.from({ length: 8 }, (_, i) => ({ ueber: "Alrik", art: "person" as const, text: `Satz ${i}.`, abenteuer: "Früher" })));
    expect(spiel.gedaechtnisFuer(ansage("Alrik!")).match(/Satz/g)).toHaveLength(6);
    expect(spiel.gedaechtnisFuer(ansage("Alrik!")).match(/Satz/g)).toHaveLength(2);
  });

  it("löst Überholtes ab, hält einen Namen zusammen und weist Helden und falsche Nummern zurück", () => {
    expect(ruf("gedaechtnis_notieren", { ueber: "Alrik", art: "person", text: "Mira verspricht Alrik ein Fass.", auch: "der Müller", offen: true })).toEqual({ text: "Gemerkt als Nr. 1.", fehler: false });
    expect(ruf("gedaechtnis_notieren", { ueber: "der müller", art: "person", text: "Mira hat das Fass gebracht.", ersetzt: "1" }).text).toBe("Gemerkt als Nr. 2, Nr. 1 gilt nicht mehr.");
    expect(speicher.gedaechtnis()).toMatchObject([{ id: 2, ueber: "Alrik", text: "Mira hat das Fass gebracht." }]);
    expect(ruf("gedaechtnis_notieren", { ueber: "Alrik", art: "person", text: "Mira hat das Fass gebracht." }).text).toContain("Steht schon");
    expect(ruf("gedaechtnis_notieren", { ueber: "Mira Hagedorn", art: "person", text: "x" })).toMatchObject({ fehler: true });
    expect(ruf("gedaechtnis_notieren", { ueber: "Alrik", art: "person", text: "y", ersetzt: "99" })).toMatchObject({ fehler: true });
    expect(speicher.gedaechtnis()).toHaveLength(1);
  });

  it("zeigt vor dem Merken, was schon dasteht, auch unter anderem Namen, und fasst Doppeltes zusammen", () => {
    const merke = (e: object) => ruf("gedaechtnis_notieren", { ueber: "Alrik", art: "person", ...e });
    merke({ text: "Alrik reist mit Mira.", auch: "der Müller" });
    const text = "Miras Pferd steht noch im Stall von Bosper.";
    expect(merke({ ueber: "Stall", art: "ort", text }).text).toBe("Gemerkt als Nr. 2.");

    const frage = merke({ text: "Alrik holte das Pferd aus dem Stall." });
    expect(frage.fehler).toBe(false);
    expect(frage.text).toMatch(/Noch nicht gemerkt[^]*Nr\. 1, Alrik[^]*Nr\. 2, Stall/);
    expect(speicher.gedaechtnis()).toHaveLength(2);
    expect(merke({ text: "Alrik reist mit Mira und holte ihr Pferd aus dem Stall.", ersetzt: "Nr. 1, 2" }).text).toBe("Gemerkt als Nr. 3, Nr. 1, 2 gilt nicht mehr.");
    expect(speicher.gedaechtnis()).toMatchObject([{ id: 3, auch: ["der Müller"] }]);

    expect(merke({ ueber: "der Müller", text: "Alrik fürchtet Gewitter.", geprueft: true }).text).toBe("Gemerkt als Nr. 4.");
    for (let i = 0; i < 15; i++) spiel.gedaechtnisFuer(ansage("Weiter."));
    const vorschnell = { text: "Alrik hat eine Schwester.", geprueft: true };
    expect(merke(vorschnell).text).toContain("Noch nicht gemerkt");
    expect(merke({ ...vorschnell, ersetzt: "4" }).text).toContain("Nr. 4 gilt nicht mehr");
    expect(merke({ text: "z", ersetzt: "3, 99" }).fehler).toBe(true);
    expect(speicher.gedaechtnis()).toHaveLength(2);
  });

  it("findet beim Nachschlagen Namen und Stichworte und nennt sonst, was bekannt ist", () => {
    ruf("gedaechtnis_notieren", { ueber: "Alrik", art: "person", text: "Alrik fürchtet Gewitter.", geheim: true });
    expect(ruf("gedaechtnis_nachschlagen", { suche: "gewitter" }).text).toMatch(/geheim.*Alrik fürchtet Gewitter/);
    expect(ruf("gedaechtnis_nachschlagen", { suche: "Drache" }).text).toContain("Bekannt sind: Alrik");
  });

  it("zieht mit der Gruppe um, steht im Auftakt und erreicht den Spielleiter über die Runde, nie die Spieler", async () => {
    ruf("gedaechtnis_notieren", { ueber: "Alrik", art: "person", text: "Alrik sinnt auf Rache.", offen: true, geheim: true });
    const stand = speicher.lies<{ phase: string }>("stand")!;
    speicher.schreibe("stand", { ...stand, phase: "beendet" });
    writeFileSync(datei.replace(".sqlite", ".gedaechtnis.json"), JSON.stringify([{ ueber: "Bosper", art: "person", text: "Bosper ist tot.", abenteuer: "Noch früher" }]));
    const neu = new Spiel(muehle, new Speicher());
    uebernimmGruppe(neu, gruppeAus(datei));
    neu.abwartenSetzen(false);
    neu.starten();

    const nachrichten: string[] = [];
    const meister = { wartetAufAntwort: false, zug: async (n?: string) => void nachrichten.push(n ?? "") } as unknown as Spielleiter;
    await new Runde(neu, meister).anstossen();
    expect(nachrichten[0]).toContain("bekannt: Bosper, Alrik");
    expect(nachrichten[0]).toContain("Rache");
    expect(nachrichten[0]!.match(/<gedaechtnis>/g)).toHaveLength(1);
    const { id } = neu.leitungSicht().spieler[0]!;
    neu.aktion(id, "Lebt Bosper noch?");
    await new Runde(neu, meister).anstossen();
    expect(nachrichten[1]).toMatch(/<gedaechtnis>\n.*Bosper ist tot\. \(Noch früher\)/);
    for (const sicht of [neu.spielerSicht(id), neu.tischSicht(), neu.leitungSicht()]) expect(JSON.stringify(sicht)).not.toMatch(/Rache|Bosper ist tot/);
    expect(JSON.stringify(neu.ereignisseFuer(id))).not.toMatch(/Rache|Bosper ist tot/);
  });

  it("weist eine fehlerhafte Nachtragsdatei zurück", () => {
    writeFileSync(datei.replace(".sqlite", ".gedaechtnis.json"), JSON.stringify([{ ueber: "Bosper", art: "tier", text: "x", abenteuer: "y" }]));
    expect(() => gruppeAus(datei)).toThrow(/Eintrag 1/);
  });
});
