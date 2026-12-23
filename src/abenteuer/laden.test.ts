import { describe, expect, it } from "vitest";
import { ladeAbenteuer, pruefeAbenteuer, spielersicht } from "./laden.js";

// Echte Abenteuer liegen nur lokal vor (Urheberrecht). Geprüft wird am erfundenen Beispiel.
describe("Beispielabenteuer", () => {
  const a = ladeAbenteuer("beispiele/abenteuer.beispiel.json");

  it("ist in sich stimmig", () => {
    expect(pruefeAbenteuer(a)).toEqual([]);
    expect(a.szenen).toHaveLength(4);
  });

  it("Spielersicht verrät weder verborgene Ausgänge noch Meisterwissen", () => {
    const keller = spielersicht(a, "vorratskeller");
    expect(keller.ausgaenge.map((g) => g.nach)).toEqual(["treppe"]);
    expect(JSON.stringify(keller)).not.toMatch(/Durchbruch|hohl/);
    expect(keller).not.toHaveProperty("meister");
    expect(keller).not.toHaveProperty("schaetze");

    const entdeckt = spielersicht(a, "vorratskeller", new Set(["vorratskeller>stollen"]));
    expect(entdeckt.ausgaenge.map((g) => g.nach)).toEqual(["treppe", "stollen"]);
    expect(entdeckt.ausgaenge[1]).not.toHaveProperty("hinweis");
  });
});

describe("pruefeAbenteuer", () => {
  it("meldet kaputte Verweise", () => {
    const fehler = pruefeAbenteuer({
      id: "x", titel: "x", quelle: "", hintergrund: "", meisterwissen: [], startSzeneId: "a",
      szenen: [
        { id: "a", titel: "", allgemein: "", speziell: "", meister: [], schaetze: [],
          npcs: [{ vorlageId: "geist", anzahl: 1 }],
          ausgaenge: [{ nach: "b", beschreibung: "", art: "tuer", verborgen: false }, { nach: "z", beschreibung: "", art: "tuer", verborgen: false }] },
        { id: "b", titel: "", allgemein: "", speziell: "", meister: [], schaetze: [], npcs: [], ausgaenge: [] },
        { id: "c", titel: "", allgemein: "", speziell: "", meister: [], schaetze: [], npcs: [], ausgaenge: [] },
      ],
      npcs: [], abschluss: { bedingung: "", abenteuerpunkteJeHeld: 0, belohnung: "" }, luecken: [],
    });
    expect(fehler).toEqual([
      "Szene a: Ausgang nach unbekannter Szene z",
      "Szene a: unbekannter NPC geist",
      "Kein Rückweg von b nach a",
      "Szene nicht erreichbar: c",
    ]);
  });
});
