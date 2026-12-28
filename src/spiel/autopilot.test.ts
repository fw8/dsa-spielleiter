import { describe, expect, it } from "vitest";
import type { Abenteuer } from "../modell.js";
import { Autopilot, vertretungslage, type Vertreter } from "./autopilot.js";
import { Speicher } from "./speicher.js";
import { Spiel } from "./spiel.js";

const ABENTEUER: Abenteuer = {
  id: "test",
  titel: "Der Hof",
  quelle: "Test",
  hintergrund: "Ein Hof.",
  meisterwissen: [],
  startSzeneId: "hof",
  szenen: [{ id: "hof", titel: "Hof", allgemein: "Ein Hof.", speziell: "", meister: [], npcs: [], ausgaenge: [], schaetze: [] }],
  npcs: [],
  abschluss: { bedingung: "Ruhe.", abenteuerpunkteJeHeld: 1, belohnung: "Dank." },
  luecken: [],
};
const HELD = { heldentyp: "abenteurer" as const, wuerfe: { mut: 3, klugheit: 3, charisma: 3, geschicklichkeit: 3, koerperkraft: 3 }, startkapitalWurf: 3, schild: false };

function aufbau(antwort: string | (() => Promise<string>) = "Ich halte mich an Alrik.") {
  const spiel = new Spiel(ABENTEUER, new Speicher(":memory:"), () => 1);
  const [anna, ben, cora] = ["Anna", "Ben", "Cora"].map((n) => spiel.spielerAnlegen(n));
  spiel.heldErschaffen(anna!.id, { ...HELD, name: "Alrik" });
  spiel.heldErschaffen(ben!.id, { ...HELD, name: "Bela" });
  spiel.heldErschaffen(cora!.id, { ...HELD, name: "Cuno" });
  spiel.starten();
  spiel.holePost();
  const gefragt: { auftrag: string; lage: string }[] = [];
  const vertreter: Vertreter = {
    async ansage(auftrag, lage) {
      gefragt.push({ auftrag, lage });
      return typeof antwort === "string" ? antwort : antwort();
    },
  };
  let beitraege = 0;
  const autopilot = new Autopilot(spiel, vertreter, () => true, () => beitraege++);
  const reaktion = (name: string) => spiel.tischSicht().reaktionen.find((r) => r.name === name)?.art;
  return { spiel, anna: anna!, ben: ben!, cora: cora!, autopilot, gefragt, reaktion, beitraege: () => beitraege };
}

describe("Autopilot", () => {
  it("spricht zuletzt: erst wenn alle Anwesenden reagiert haben, und im Sinn des Spielers", async () => {
    const { spiel, anna, ben, cora, autopilot, gefragt, reaktion, beitraege } = aufbau();
    spiel.aktion(ben.id, "Ich klopfe erst höflich an, bevor wir eintreten.");
    spiel.holePost();
    spiel.erzaehle("Niemand öffnet.");
    spiel.autopilotSetzen(ben.id, true);
    expect(spiel.tischSicht().gruppe.map((g) => !!g.autopilot)).toEqual([false, true, false]);

    spiel.aktion(anna.id, "Ich drücke die Tür auf.");
    await autopilot.pruefe();
    // Cora überlegt noch: Der Autopilot wartet.
    expect(gefragt).toHaveLength(0);
    expect(spiel.meisterIstDran).toBe(false);

    spiel.keineReaktion(cora.id);
    await autopilot.pruefe();
    expect(gefragt).toHaveLength(1);
    expect(gefragt[0]!.auftrag).toContain("Bela");
    // Die Vertretung sieht, wie Ben bisher gespielt hat, und was eben am Tisch geschah.
    expect(gefragt[0]!.lage).toContain("- Ich klopfe erst höflich an");
    expect(gefragt[0]!.lage).toContain("Alrik: Ich drücke die Tür auf.");
    expect(reaktion("Bela")).toBe("gesagt");
    expect(spiel.meisterIstDran).toBe(true);
    expect(beitraege()).toBe(1);
    const post = spiel.holePost();
    expect(post.find((p) => p.startsWith("[Bela"))).toMatch(/^\[Bela \(.*\), gespielt von Ben \(kurz weg, es spricht der Autopilot\)\]: Ich halte mich an Alrik\.$/);
    expect(spiel.ereignisseFuer().at(-1)).toMatchObject({ art: "aktion", name: "Bela (Autopilot)" });
    // Was der Autopilot sagte, zählt nicht als Spielweise des Spielers.
    expect(vertretungslage(spiel, ben.id)).not.toContain("- Ich halte mich an Alrik.");
  });

  it("wartet nur ab, wenn die Anwesenden abwarten oder die Vertretung passt, und fragt dann kein Modell", async () => {
    const { spiel, anna, ben, cora, autopilot, gefragt, reaktion } = aufbau("PASSE");
    spiel.autopilotSetzen(ben.id, true);
    spiel.keineReaktion(anna.id);
    spiel.keineReaktion(cora.id);
    await autopilot.pruefe();
    expect(gefragt).toHaveLength(0);
    expect(reaktion("Bela")).toBe("keine");

    spiel.erzaehle("Weiter.");
    spiel.aktion(anna.id, "Ich gehe voran.", true);
    spiel.holePost();
    spiel.aktion(anna.id, "Ich sehe mich um.");
    spiel.keineReaktion(cora.id);
    await autopilot.pruefe();
    expect(gefragt).toHaveLength(1);
    expect(reaktion("Bela")).toBe("keine");
  });

  it("spielt nicht allein weiter, wenn niemand mehr selbst am Tisch sitzt", async () => {
    const { spiel, anna, ben, cora, autopilot, gefragt } = aufbau();
    for (const s of [anna, ben, cora]) spiel.autopilotSetzen(s.id, true);
    await autopilot.pruefe();
    expect(gefragt).toHaveLength(0);
    expect(spiel.meisterIstDran).toBe(false);
  });

  it("würfelt für den Abwesenden, aber erst wenn die Karten frei sind", async () => {
    const { spiel, ben } = aufbau();
    let frei = false;
    const autopilot = new Autopilot(spiel, { ansage: async () => "PASSE" }, () => frei);
    spiel.autopilotSetzen(ben.id, true);
    spiel.probeAnfordern(spiel.figurVon(ben.id)!.id, "mut", 0, "Sprung");
    await autopilot.pruefe();
    expect(spiel.offeneAnforderungen).toHaveLength(1);
    frei = true;
    await autopilot.pruefe();
    expect(spiel.offeneAnforderungen).toHaveLength(0);
  });

  it("verwirft die Antwort, wenn der Spieler inzwischen zurück ist", async () => {
    let komme = () => {};
    const { spiel, anna, ben, cora, autopilot } = aufbau(() => new Promise((ok) => (komme = () => ok("Ich stürme los."))));
    spiel.autopilotSetzen(ben.id, true);
    spiel.aktion(anna.id, "Ich warte am Tor.");
    spiel.keineReaktion(cora.id);
    const fertig = autopilot.pruefe();
    await new Promise((r) => setTimeout(r, 5));
    spiel.autopilotSetzen(ben.id, false);
    komme();
    await fertig;
    expect(spiel.ereignisseFuer().some((e) => e.art === "aktion" && e.text === "Ich stürme los.")).toBe(false);
    expect(spiel.spielerSicht(ben.id).autopilot).toBe(false);
  });
});
