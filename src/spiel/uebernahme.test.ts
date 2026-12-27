import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import { systemprompt, zugvorgabe } from "../meister/prompt.js";
import type { Figur } from "../modell.js";
import { mitHausregel } from "../regeln/hausregel.js";
import "../regeln/testregelwerk.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";
import { gruppeAus, uebernimmGruppe } from "./uebernahme.js";

const muehle = ladeAbenteuer("beispiele/abenteuer.beispiel.json");
const wuerfe = { mut: 6, klugheit: 6, charisma: 6, geschicklichkeit: 6, koerperkraft: 6 };

function altesSpiel(phase = "beendet") {
  const datei = join(mkdtempSync(join(tmpdir(), "dsa-")), "alt.sqlite");
  const speicher = new Speicher(datei);
  const spiel = new Spiel(muehle, speicher);
  for (const [spieler, name, heldentyp] of [["Anna", "Mira", "magier"], ["Ben", "Bela", "krieger"], ["Cora", "Tote", "krieger"]] as const) {
    spiel.heldErschaffen(spiel.spielerAnlegen(spieler).id, { name, heldentyp, wuerfe, startkapitalWurf: 6 });
  }
  const stand = speicher.lies<{ phase: string; figuren: Figur[] }>("stand")!;
  stand.phase = phase;
  stand.figuren[0]!.abenteuerpunkte = 60;
  stand.figuren[1]!.inventar.push({ name: "Fernrohr", anzahl: 1 });
  stand.figuren[2]!.lebensenergie.aktuell = 0;
  speicher.schreibe("stand", stand);
  return datei;
}

describe("Helden aus einem früheren Abenteuer", () => {
  it("bringt Überlebende mit Spieler, Besitz und Punkten mit und lässt die alte Datei in Ruhe", () => {
    const datei = altesSpiel();
    const vorher = readFileSync(datei);
    const spiel = new Spiel(muehle, new Speicher());
    expect(uebernimmGruppe(spiel, gruppeAus(datei))).toEqual(["Mira", "Bela"]);
    expect(spiel.leitungSicht().spieler.map((s) => s.name)).toEqual(["Anna", "Ben"]);
    const [mira, bela] = spiel.meisterSicht().helden;
    expect(mira).toMatchObject({ name: "Mira", abenteuerpunkte: 60 });
    expect(bela!.inventar).toContainEqual({ name: "Fernrohr", anzahl: 1 });
    spiel.starten();
    expect(spiel.phase).toBe("spiel");
    expect(() => uebernimmGruppe(spiel, gruppeAus(datei))).toThrow(/vor dem Spielbeginn/);
    expect(readFileSync(datei).equals(vorher)).toBe(true);
  });

  it("lehnt ein laufendes Abenteuer und fehlende Dateien ab", () => {
    expect(() => uebernimmGruppe(new Spiel(muehle, new Speicher()), gruppeAus(altesSpiel("spiel")))).toThrow(/noch nicht abgeschlossen/);
    expect(() => gruppeAus("gibt-es-nicht.sqlite")).toThrow(/gibt es nicht/);
  });
});

describe("Erinnerungen", () => {
  it("gehören dem einzelnen Helden, ziehen mit ihm weiter und stehen nur auf seinem Bogen", () => {
    const datei = altesSpiel();
    const eigene = { text: "Bela hat Mira das Fernrohr weggeschnappt.", abenteuer: "Früher" };
    writeFileSync(datei.replace(".sqlite", ".erinnerungen.json"), JSON.stringify({ Mira: [eigene] }));
    const spiel = new Spiel(muehle, new Speicher());
    uebernimmGruppe(spiel, gruppeAus(datei));
    spiel.starten();
    const [mira, bela] = spiel.meisterSicht().helden;
    expect(spiel.erinnerungNotieren([mira!.id], "Mira hat heimlich gelauscht.", "Lauschen lohnt sich.", true)).toBe("Gemerkt für Mira.");
    expect(mira!.erinnerungen).toEqual([eigene]);
    const nachher = spiel.meisterSicht().helden[0]!;
    expect(nachher.erinnerungen).toEqual([eigene, { text: "Mira hat heimlich gelauscht.", lehre: "Lauschen lohnt sich.", abenteuer: muehle.titel, geheim: true }]);

    const [anna, ben] = spiel.leitungSicht().spieler;
    expect(JSON.stringify(spiel.spielerSicht(anna!.id))).toContain("gelauscht");
    for (const sicht of [spiel.spielerSicht(ben!.id), spiel.tischSicht(), spiel.leitungSicht()]) expect(JSON.stringify(sicht)).not.toMatch(/gelauscht|weggeschnappt/);

    // Der Spielleiter bekommt sie zum Auftakt und wenn der Held an der Reihe ist.
    expect(spiel.holePost().join()).toContain("weggeschnappt");
    expect(zugvorgabe(["[Leitung] ..."], nachher)).toMatch(/Woran sich Mira erinnert.*weggeschnappt.*geheim\] Mira hat heimlich gelauscht\. Lehre/);
    expect(zugvorgabe(["[Leitung] ..."], bela)).not.toContain("Woran sich");
  });

  it("nimmt je Abenteuer höchstens sechs an und weist unbekannte Namen zurück", () => {
    const datei = altesSpiel();
    const spiel = new Spiel(muehle, new Speicher());
    uebernimmGruppe(spiel, gruppeAus(datei));
    const id = spiel.meisterSicht().helden[0]!.id;
    for (let i = 0; i < 6; i++) spiel.erinnerungNotieren([id], `Nummer ${i}`);
    expect(spiel.erinnerungNotieren([id], "zu viel")).toContain("mehr werden es nicht");
    expect(spiel.meisterSicht().helden[0]!.erinnerungen).toHaveLength(6);
    writeFileSync(datei.replace(".sqlite", ".erinnerungen.json"), JSON.stringify({ Mirra: [] }));
    expect(() => gruppeAus(datei)).toThrow(/Mirra/);
  });
});

describe("Nachtruhe", () => {
  const mitNacht = (nachtruhe?: { ungestoert: number; gestoert: number }) => {
    const spiel = new Spiel({ ...muehle, nachtruhe }, new Speicher());
    uebernimmGruppe(spiel, gruppeAus(altesSpiel()));
    spiel.starten();
    const mira = () => spiel.meisterSicht().helden[0]!;
    return { spiel, mira };
  };

  it("bringt nur nachts etwas, gestört weniger und nie über den Höchstwert", () => {
    const { spiel, mira } = mitNacht({ ungestoert: 10, gestoert: 5 });
    const voll = mira().lebensenergie.max;
    spiel.wertAendern(mira().id, "lebensenergie", -12, "Test");
    expect(() => spiel.nachtruhe()).toThrow(/noch Tag/);
    spiel.tageszeitSetzen("nacht");
    expect(spiel.kurzstand()).toContain("Tageszeit: Nacht");
    spiel.nachtruhe(true);
    expect(mira().lebensenergie.aktuell).toBe(voll - 7);
    expect(() => spiel.nachtruhe()).toThrow(/noch Tag/);
    spiel.tageszeitSetzen("nacht");
    spiel.nachtruhe();
    expect(mira().lebensenergie.aktuell).toBe(voll);
    expect(systemprompt(spiel.abenteuer)).toMatch(/bis zu 10 Lebenspunkte, nach einer gestörten Nacht bis zu 5/);
  });

  it("weckt keine Toten und gilt nur, wo das Abenteuer sie vorsieht", () => {
    const { spiel, mira } = mitNacht({ ungestoert: 10, gestoert: 5 });
    spiel.wertAendern(mira().id, "lebensenergie", -mira().lebensenergie.aktuell, "Test");
    spiel.tageszeitSetzen("nacht");
    spiel.nachtruhe();
    expect(mira().lebensenergie.aktuell).toBe(0);
    const ohne = mitNacht().spiel;
    ohne.tageszeitSetzen("nacht");
    expect(() => ohne.nachtruhe()).toThrow(/nichts zurück/);
  });

  it("liefert nachts das Nachtbild, aber nur für betretene Orte", () => {
    const { spiel } = mitNacht({ ungestoert: 10, gestoert: 5 });
    const hier = muehle.startSzeneId;
    const fern = muehle.szenen.find((s) => s.id !== hier)!.id;
    spiel.setzeBilder([`szene-${hier}`, `szene-${hier}-nacht`, `szene-${fern}-nacht`]);
    spiel.tageszeitSetzen("nacht");
    expect(spiel.tischSicht().nacht).toBe(true);
    expect(Object.keys(spiel.tischSicht().bilder!.szenen)).toEqual([hier, `${hier}-nacht`]);
    expect(spiel.bildErlaubt(`szene-${hier}-nacht`)).toBe(true);
    expect(spiel.bildErlaubt(`szene-${fern}-nacht`)).toBe(false);
  });
});

describe("Rast (Hausregel)", () => {
  const mitMagier = (regeln: Parameters<typeof mitHausregel>[1]) => {
    const spiel = new Spiel(mitHausregel(muehle, regeln), new Speicher());
    uebernimmGruppe(spiel, gruppeAus(altesSpiel()));
    spiel.starten();
    const mira = () => spiel.meisterSicht().helden[0]!;
    return { spiel, mira };
  };

  it("bringt ohne Hausregel nichts", () => {
    const { spiel, mira } = mitMagier([]);
    spiel.wertAendern(mira().id, "astralenergie", -10, "Test");
    expect(() => spiel.rasten()).toThrow(/nichts zurück/);
    expect(spiel.kurzstand()).not.toContain("Rast:");
    expect(systemprompt(muehle)).toContain("Rasten oder Schlafen nichts zurück");
  });

  it("füllt Astralpunkte bis zum Höchstwert, je Szene einmal und höchstens dreimal", () => {
    const { spiel, mira } = mitMagier(["astralrast"]);
    expect(() => spiel.rasten()).toThrow(/fehlen/);
    const voll = mira().astralenergie!.max;
    spiel.wertAendern(mira().id, "astralenergie", -3, "Test");
    expect(spiel.rasten()).toContain("Noch 2 Rasten");
    expect(mira().astralenergie!.aktuell).toBe(voll);
    spiel.wertAendern(mira().id, "astralenergie", -12, "Test");
    expect(() => spiel.rasten()).toThrow(/anderen Ort/);
    expect(spiel.kurzstand()).toMatch(/Rast: noch 2 möglich.*nicht noch einmal in dieser Szene/);
    const andere = muehle.szenen.filter((s) => s.id !== muehle.startSzeneId).map((s) => s.id);
    // Die Szenen direkt setzen: Wege spielen hier keine Rolle.
    const stand = (spiel as unknown as { stand: { aktuelleSzeneId: string } }).stand;
    for (const id of andere.slice(0, 2)) {
      stand.aktuelleSzeneId = id;
      spiel.rasten();
    }
    expect(mira().astralenergie!.aktuell).toBe(voll - 2);
    stand.aktuelleSzeneId = "noch_eine";
    expect(() => spiel.rasten()).toThrow(/3-mal/);
    expect(systemprompt(spiel.abenteuer)).toMatch(/Hausregel.*ruf rasten auf/);
  });
});
