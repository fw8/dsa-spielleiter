import { describe, expect, it } from "vitest";
import { fuehreWerkzeugAus } from "../meister/werkzeuge.js";
import type { Abenteuer } from "../modell.js";
import type { HeldEingabe } from "./heldenerschaffung.js";
import { bereiche, feldName, parseFeld, uebergang } from "./karte.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";

const szene = (id: string, plan: Abenteuer["szenen"][number]["plan"], rest: Partial<Abenteuer["szenen"][number]> = {}) => ({
  id,
  titel: id,
  allgemein: "",
  speziell: "",
  meister: [],
  npcs: [],
  ausgaenge: [],
  schaetze: [],
  plan,
  ...rest,
});

// Hof (ohne Plan) -> Gang (C1-C3) -> Kammer (A4-E6) -> verborgen: Gruft (C7-C8)
const ABENTEUER: Abenteuer = {
  id: "test",
  titel: "Die Kammer",
  quelle: "Test",
  hintergrund: "",
  meisterwissen: [],
  startSzeneId: "hof",
  szenen: [
    szene("hof", undefined, { ausgaenge: [{ nach: "gang", beschreibung: "Tor", art: "tuer", verborgen: false }] }),
    szene("gang", [{ x: 1, y: 3, breite: 3, hoehe: 1 }], {
      ausgaenge: [
        { nach: "hof", beschreibung: "Tor", art: "tuer", verborgen: false },
        { nach: "kammer", beschreibung: "Tür", art: "tuer", verborgen: false },
      ],
    }),
    szene("kammer", [{ x: 4, y: 1, breite: 3, hoehe: 5 }], {
      npcs: [{ vorlageId: "ratte", anzahl: 1 }],
      ausgaenge: [
        { nach: "gang", beschreibung: "Tür", art: "tuer", verborgen: false },
        { nach: "gruft", beschreibung: "Geheimtür", art: "geheimtuer", verborgen: true },
      ],
    }),
    szene("gruft", [{ x: 7, y: 3, breite: 2, hoehe: 1 }], {
      ausgaenge: [{ nach: "kammer", beschreibung: "Geheimtür", art: "geheimtuer", verborgen: false }],
    }),
  ],
  npcs: [
    {
      id: "ratte",
      name: "Riesenratte",
      beschreibung: "",
      werte: { mut: 8, attacke: 8, parade: 6, ruestungsschutz: 1, lebensenergie: 10, trefferpunkte: "1W6+2", monsterklasse: 5 },
      verhalten: [],
      wissen: [],
    },
  ],
  abschluss: { bedingung: "", abenteuerpunkteJeHeld: 0, belohnung: "" },
  luecken: [],
};

const HELD: HeldEingabe = {
  name: "Alrik",
  heldentyp: "abenteurer",
  wuerfe: { mut: 4, klugheit: 3, charisma: 2, geschicklichkeit: 5, koerperkraft: 6 },
  startkapitalWurf: 1,
  waffe: "Übungsklinge",
  ruestung: "Wams",
};

function aufbau() {
  const speicher = new Speicher();
  const spiel = new Spiel(ABENTEUER, speicher, () => 1);
  const anna = spiel.spielerAnlegen("Anna");
  const ben = spiel.spielerAnlegen("Ben");
  const alrik = spiel.heldErschaffen(anna.id, HELD).figur;
  const bela = spiel.heldErschaffen(ben.id, { ...HELD, name: "Bela" }).figur;
  spiel.starten();
  return { speicher, spiel, anna, ben, alrik, bela };
}

const ort = (spiel: Spiel, id: string) => {
  const s = spiel.tischSicht().karte?.steine.find((x) => x.id === id);
  return s && feldName(s);
};

describe("Felder", () => {
  it("liest und schreibt Feldnamen als Zeile und Spalte", () => {
    expect(parseFeld("c4")).toEqual({ x: 4, y: 3 });
    expect(feldName({ x: 12, y: 11 })).toBe("K12");
    expect(feldName({ x: 144, y: 26 })).toBe("Z144");
    expect(feldName({ x: 144, y: 27 })).toBe("AA144");
    expect(feldName({ x: 5, y: 104 })).toBe("CZ5");
    expect(parseFeld("cz 5")).toEqual({ x: 5, y: 104 });
    expect(parseFeld("AA144")).toEqual({ x: 144, y: 27 });
    expect(() => parseFeld("4C")).toThrow(/kein Feld/);
  });

  it("findet den Übergang zwischen zwei Räumen und nennt die Felder einer Szene", () => {
    const [, gang, kammer] = ABENTEUER.szenen;
    expect(uebergang(kammer!, gang!)).toEqual({ innen: { x: 4, y: 3 }, aussen: { x: 3, y: 3 } });
    expect(uebergang(gang!, ABENTEUER.szenen[3]!)).toBeUndefined();
    expect(bereiche(kammer!)).toBe("A4-E6");
  });
});

describe("Karte", () => {
  it("zeigt nur betretene Räume und verborgene Türen erst nach der Entdeckung", () => {
    const { spiel } = aufbau();
    expect(spiel.tischSicht().karte).toBeUndefined(); // der Hof hat keinen Grundriss
    spiel.szeneWechseln("gang");
    let karte = spiel.tischSicht().karte!;
    expect(karte.raeume.map((r) => r.id)).toEqual(["gang"]);
    expect(karte.tueren).toEqual([{ x1: 3, y1: 2, x2: 3, y2: 3, art: "tuer" }]); // die Tür zur Kammer, nicht die Kammer selbst
    spiel.szeneWechseln("kammer");
    karte = spiel.tischSicht().karte!;
    expect(karte.raeume.map((r) => [r.id, r.aktuell])).toEqual([["gang", false], ["kammer", true]]);
    expect(karte.tueren).toHaveLength(1);
    spiel.ausgangEntdecken("gruft");
    expect(spiel.tischSicht().karte!.tueren).toContainEqual({ x1: 6, y1: 2, x2: 6, y2: 3, art: "geheimtuer" });
    expect(JSON.stringify(spiel.tischSicht().karte)).not.toContain("gruft");
    spiel.szeneWechseln("gang");
    spiel.szeneWechseln("hof");
    expect(spiel.tischSicht().karte).toBeUndefined(); // draußen wird nur erzählt
    expect(spiel.kurzstand()).not.toContain("Karte:");
  });

  it("stellt die Helden an den Eingang und NPCs erst, wenn der Spielleiter es tut", () => {
    const { spiel, alrik, bela } = aufbau();
    spiel.szeneWechseln("gang");
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C1", "C2"]); // kein Übergang vom Hof: die ersten Felder
    spiel.szeneWechseln("kammer");
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C4", "B4"]);
    expect(ort(spiel, "ratte_1")).toBeUndefined();
    expect(spiel.kurzstand()).toContain(`Karte: Felder dieser Szene A4-E6. Ausgänge: nach gang bei C4 (dort C1-C3), nach gruft bei C6 (dort C7-C8). Aufstellung: ${alrik.id} C4, ${bela.id} B4`);

    expect(fuehreWerkzeugAus(spiel, "aufstellen", { wer: "ratte_1:E6" })).toMatchObject({ fehler: false });
    expect(ort(spiel, "ratte_1")).toBe("E6");
    expect(fuehreWerkzeugAus(spiel, "aufstellen", { wer: "ratte_1:C4" })).toMatchObject({ fehler: true, text: expect.stringContaining("steht schon") });
    expect(fuehreWerkzeugAus(spiel, "aufstellen", { wer: "ratte_1:C3" })).toMatchObject({ fehler: true, text: expect.stringContaining("A4-E6") });

    // Zwei tauschen in einem Aufruf die Plätze; zu zweit auf einem Feld geht weiterhin nicht.
    spiel.aufstellen([{ id: alrik.id, feld: "B4" }, { id: bela.id, feld: "C4" }]);
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["B4", "C4"]);
    expect(spiel.aufstellen([{ id: alrik.id, feld: "D5" }, { id: bela.id, feld: "D5" }])).toContain("Nicht umgestellt: Auf D5 steht schon");
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["D5", "C4"]);

    // Zurück im Gang bleibt die Ratte in der Kammer und steht dort noch, wenn die Helden wiederkommen.
    spiel.szeneWechseln("gang");
    expect(ort(spiel, "ratte_1")).toBeUndefined();
    expect(ort(spiel, alrik.id)).toBe("C3");
    spiel.szeneWechseln("kammer");
    expect(ort(spiel, "ratte_1")).toBe("E6");
  });

  it("lässt Zurückgebliebene stehen, wenn nur ein Teil der Gruppe weitergeht oder jemand bloß hineinschaut", () => {
    const { spiel, alrik, bela } = aufbau();
    spiel.szeneWechseln("gang");
    expect(fuehreWerkzeugAus(spiel, "szene_wechseln", { nach: "kammer", helden: "keiner" })).toMatchObject({ fehler: false });
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C1", "C2"]);
    expect(fuehreWerkzeugAus(spiel, "szene_wechseln", { nach: "gang", helden: alrik.id })).toMatchObject({ fehler: false });
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C3", "C2"]);
    expect(fuehreWerkzeugAus(spiel, "szene_wechseln", { nach: "kammer", helden: "held_99" })).toMatchObject({ fehler: true });
    spiel.szeneWechseln("kammer");
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C4", "B4"]);
    // Alrik geht allein zurück in den Gang und kommt wieder: Bela hat in der Kammer gewartet und bleibt, wo er steht.
    spiel.bewegen(bela.id, { x: 6, y: 1 });
    spiel.szeneWechseln("gang", [alrik.id]);
    spiel.szeneWechseln("kammer");
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C4", "A6"]);
  });

  it("zeigt eine aufgeteilte Gruppe auch in Nebenräumen, die noch keine Szene waren", () => {
    const { spiel, anna, alrik, bela } = aufbau();
    spiel.szeneWechseln("gang");
    // Spieler und Leitung öffnen durch Schieben keinen neuen Raum, der Spielleiter schon.
    expect(() => spiel.bewegen(alrik.id, { x: 5, y: 2 }, anna.id)).toThrow(/keinem Raum/);
    // Die Gruft liegt hinter einer unentdeckten Geheimtür: Das wird abgelehnt, der Rest gilt trotzdem.
    const antwort = spiel.aufstellen([{ id: alrik.id, feld: "B5" }, { id: bela.id, feld: "C7" }]);
    expect(antwort).toMatch(new RegExp(`${alrik.id} B5 \\(in kammer\\)[\\s\\S]*kammer ist damit betreten[\\s\\S]*Nicht umgestellt: C7`));
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["B5", "C2"]);
    expect(spiel.tischSicht().szene!.id).toBe("gang");
    expect(spiel.meisterSicht().npcs).toEqual([]); // die Ratte wartet in der Kammer
    spiel.szeneWechseln("kammer", [bela.id]);
    expect(ort(spiel, alrik.id)).toBe("B5");
    expect(spiel.meisterSicht().npcs.map((n) => n.id)).toEqual(["ratte_1"]);
  });

  it("lässt Helden über Besiegte steigen und verwirft nur unmögliche Zuordnungen", () => {
    const { spiel, alrik, bela } = aufbau();
    spiel.szeneWechseln("gang");
    spiel.szeneWechseln("kammer");
    spiel.aufstellen([{ id: "ratte_1", feld: "D5" }]);
    // Alrik darf nicht auf das Feld der Ratte und bleibt stehen; Bela, der auf Alriks Platz wollte, deshalb auch.
    expect(() => spiel.aufstellen([{ id: alrik.id, feld: "D5" }, { id: bela.id, feld: "C4" }])).toThrow(/steht schon ratte_1.*steht schon/);
    expect([ort(spiel, alrik.id), ort(spiel, bela.id)]).toEqual(["C4", "B4"]);
    spiel.wertAendern("ratte_1", "lebensenergie", -10, "Treffer");
    spiel.aufstellen([{ id: alrik.id, feld: "D5" }]);
    expect(ort(spiel, alrik.id)).toBe("D5");
    expect(spiel.tischSicht().karte!.steine[0]!.id).toBe("ratte_1"); // zuerst gezeichnet, liegt also unten
  });

  it("lässt Spieler nur den eigenen Helden schieben und stellt Gegner in der Kampfrunde dazu", () => {
    const { spiel, speicher, anna, alrik, bela } = aufbau();
    spiel.szeneWechseln("gang");
    spiel.szeneWechseln("kammer");
    spiel.bewegen(alrik.id, { x: 6, y: 5 }, anna.id);
    expect(ort(spiel, alrik.id)).toBe("E6");
    expect(() => spiel.bewegen(bela.id, { x: 5, y: 5 }, anna.id)).toThrow(/eigenen Helden/);
    spiel.bewegen(alrik.id, { x: 1, y: 3 }, anna.id); // zurück in den schon betretenen Gang: die Gruppe trennt sich
    expect(ort(spiel, alrik.id)).toBe("C1");
    expect(() => spiel.bewegen(alrik.id, { x: 7, y: 3 }, anna.id)).toThrow(/keinem Raum/); // die Gruft kennt noch niemand
    expect(() => spiel.aufstellen([{ id: "ratte_1", feld: "C1" }])).toThrow(/gehört nicht/);
    spiel.bewegen(alrik.id, { x: 6, y: 5 }, anna.id);
    spiel.bewegen(bela.id, { x: 5, y: 1 }); // die Leitung darf jeden Stein schieben

    spiel.kampfrunde([{ figurId: alrik.id, npcId: "ratte_1" }], []);
    expect(ort(spiel, "ratte_1")).toBe("D6"); // neben Alrik
    expect(ort(new Spiel(ABENTEUER, speicher), "ratte_1")).toBe("D6"); // übersteht einen Neustart
  });
});
