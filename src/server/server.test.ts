import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { Spielleiter } from "../meister/meister.js";
import type { Abenteuer } from "../modell.js";
import { Runde } from "../spiel/runde.js";
import { Speicher } from "../spiel/speicher.js";
import { Spiel } from "../spiel/spiel.js";
import type { Vorleser } from "../sprache/vorleser.js";
import type { VomClient, VomServer } from "./protokoll.js";
import { erstelleServer } from "./server.js";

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

const aufraeumen: (() => void)[] = [];
afterEach(() => aufraeumen.splice(0).forEach((f) => f()));

/** Ein Spieler, ein Tisch und ein Spielleiter, der wie der echte erst den Wurf anfordert und dann erzählt. */
async function aufbau() {
  const speicher = new Speicher(":memory:");
  const spiel = new Spiel(ABENTEUER, speicher);
  const spieler = spiel.spielerAnlegen("Anna");
  spiel.heldErschaffen(spieler.id, {
    name: "Alrik",
    heldentyp: "abenteurer",
    wuerfe: { mut: 3, klugheit: 3, charisma: 3, geschicklichkeit: 3, koerperkraft: 3 },
    startkapitalWurf: 3,
    schild: false,
  });
  spiel.abwartenSetzen(false);
  spiel.starten();
  spiel.holePost();
  const held = spiel.figurVon(spieler.id)!;

  let erzaehle = () => {};
  let angefordert = () => {};
  const istAngefordert = new Promise<void>((ok) => (angefordert = ok));
  const meister: Spielleiter = {
    wartetAufAntwort: false,
    async zug() {
      spiel.probeAnfordern(held.id, "mut", 0, "Sprung");
      angefordert();
      await new Promise<void>((ok) => (erzaehle = ok));
      spiel.erzaehle("Vor dir gähnt ein Graben.");
    },
  };
  const vorleser = { bereite: () => ["Vor dir gähnt ein Graben."], saetzeVon: () => undefined } as unknown as Vorleser;
  const runde = new Runde(spiel, meister);
  const { server, leitungToken } = erstelleServer({ spiel, runde, meister, speicher, vorleser, webVerzeichnis: "gibt-es-nicht" });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  aufraeumen.push(() => server.close());

  const verbinde = async (token?: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws${token ? `?t=${token}` : ""}`);
    const post: VomServer[] = [];
    ws.on("message", (d) => post.push(JSON.parse(String(d)) as VomServer));
    aufraeumen.push(() => ws.terminate());
    await new Promise((ok) => ws.once("open", ok));
    return {
      ws,
      sende: (n: VomClient) => ws.send(JSON.stringify(n)),
      karten: () => post.flatMap((n) => (n.typ === "sicht" ? [n.sicht.anforderungen.length] : [])).at(-1),
      arten: () => post.flatMap((n) => (n.typ === "ereignis" ? [n.ereignis.art] : [])),
      erzaehlung: () => post.flatMap((n) => (n.typ === "sprache" ? [n.ereignisId] : [])).at(-1),
      post,
    };
  };
  return { anna: await verbinde(spieler.token), tisch: await verbinde(), istAngefordert, erzaehle: () => erzaehle(), spiel, spieler, leitung: () => verbinde(leitungToken) };
}

const kurz = () => new Promise((ok) => setTimeout(ok, 60));

describe("Würfelkarten kommen nach der Erzählung", () => {
  it("ohne Vorlesen, sobald der Zug des Spielleiters zu Ende ist", async () => {
    const { anna, tisch, istAngefordert, erzaehle } = await aufbau();
    anna.sende({ typ: "aktion", text: "Ich springe." });
    await istAngefordert;
    await kurz();
    expect([anna.karten(), tisch.karten()]).toEqual([0, 0]);
    expect(anna.arten()).toEqual(["aktion"]);

    erzaehle();
    await expect.poll(() => [anna.karten(), tisch.karten()]).toEqual([1, 1]);
    expect(anna.arten()).toEqual(["aktion", "erzaehlung", "anforderung"]);
  });

  it("mit Vorlesen erst, wenn der Tisch fertig gelesen hat", async () => {
    const { anna, tisch, istAngefordert, erzaehle } = await aufbau();
    tisch.sende({ typ: "vorlesen", an: true });
    await kurz();
    anna.sende({ typ: "aktion", text: "Ich springe." });
    await istAngefordert;
    erzaehle();
    await expect.poll(() => tisch.erzaehlung()).toBeDefined();
    // Die Meldung zu einer früheren Erzählung gibt nichts frei.
    tisch.sende({ typ: "vorgelesen", ereignisId: tisch.erzaehlung()! - 1 });
    await kurz();
    expect(anna.karten()).toBe(0);

    tisch.sende({ typ: "vorgelesen", ereignisId: tisch.erzaehlung()! });
    await expect.poll(() => anna.karten()).toBe(1);
  });

  it("auch wenn der vorlesende Tisch verschwindet oder das Vorlesen ausschaltet", async () => {
    for (const ende of ["weg", "aus"]) {
      const { anna, tisch, istAngefordert, erzaehle } = await aufbau();
      tisch.sende({ typ: "vorlesen", an: true });
      await kurz();
      anna.sende({ typ: "aktion", text: "Ich springe." });
      await istAngefordert;
      erzaehle();
      await kurz();
      expect(anna.karten()).toBe(0);
      if (ende === "weg") tisch.ws.close();
      else tisch.sende({ typ: "vorlesen", an: false });
      await expect.poll(() => anna.karten()).toBe(1);
    }
  });
});

describe("Bühne ohne Knöpfe", () => {
  const letzte = <T extends VomServer["typ"]>(post: VomServer[], typ: T) => post.findLast((n): n is Extract<VomServer, { typ: T }> => n.typ === typ);

  it("die Erzählstufe stellt jedes Handy um, die Bühne selbst nicht", async () => {
    const { anna, tisch, spiel } = await aufbau();
    anna.sende({ typ: "kampfstil", stil: "episch" });
    await expect.poll(() => spiel.tischSicht().kampfstil).toBe("episch");
    tisch.sende({ typ: "kampfstil", stil: "knapp" });
    await expect.poll(() => letzte(tisch.post, "fehler")).toBeDefined();
    expect(spiel.tischSicht().kampfstil).toBe("episch");
  });

  it("sagt den Handys, ob eine Bühne zuhört, und liest ihr auf Wunsch noch einmal vor", async () => {
    const { anna, tisch, istAngefordert, erzaehle } = await aufbau();
    expect(letzte(anna.post, "sicht")?.sicht.sprachausgabe).toBe("stumm");
    anna.sende({ typ: "aktion", text: "Ich springe." });
    await istAngefordert;
    erzaehle();
    await expect.poll(() => anna.arten()).toContain("erzaehlung");
    const erzaehlung = anna.post.flatMap((n) => (n.typ === "ereignis" && n.ereignis.art === "erzaehlung" ? [n.ereignis.id] : [])).at(-1)!;

    // Ohne Bühne mit Ton gibt es nichts zu wiederholen.
    anna.sende({ typ: "nochmal_vorlesen", ereignisId: erzaehlung });
    await expect.poll(() => letzte(anna.post, "fehler")?.text).toMatch(/Bühne/);

    tisch.sende({ typ: "vorlesen", an: true });
    await expect.poll(() => letzte(anna.post, "sicht")?.sicht.sprachausgabe).toBe("an");
    const vorher = tisch.post.filter((n) => n.typ === "sprache").length;
    anna.sende({ typ: "nochmal_vorlesen", ereignisId: erzaehlung });
    await expect.poll(() => tisch.post.filter((n) => n.typ === "sprache").length).toBe(vorher + 1);
    expect(letzte(tisch.post, "sprache")).toMatchObject({ ereignisId: erzaehlung, saetze: ["Vor dir gähnt ein Graben."] });
    expect(anna.post.some((n) => n.typ === "sprache")).toBe(false);

    tisch.ws.close();
    await expect.poll(() => letzte(anna.post, "sicht")?.sicht.sprachausgabe).toBe("stumm");
  });

  it("zeigt zum Einchecken die Codes aller, die noch kein Handy verbunden haben", async () => {
    const { tisch, spiel, spieler, leitung } = await aufbau();
    const bert = spiel.spielerAnlegen("Bert");
    const l = await leitung();
    l.sende({ typ: "qr_zeigen", an: true });
    // Anna ist schon verbunden, ihr Code bleibt weg.
    await expect.poll(() => letzte(tisch.post, "qr")?.codes.map((c) => c.spielerId)).toEqual([bert.id]);
    expect(letzte(tisch.post, "qr")?.codes[0]?.link).toContain(bert.token);
    expect(JSON.stringify(tisch.post)).not.toContain(spieler.token);
    l.sende({ typ: "qr_zeigen", an: false });
    await expect.poll(() => letzte(tisch.post, "qr")?.codes).toEqual([]);
  });
});
