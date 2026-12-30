import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
async function aufbau({ online = false, basis = "https://spiel.example", koppeln }: { online?: boolean; basis?: string; koppeln?: (code: string, ziel: string) => Promise<boolean> } = {}) {
  // Oberfläche, ein Szenenbild und ein Musikstück, damit auch die Abrufe über HTTP etwas finden.
  const ordner = mkdtempSync(join(tmpdir(), "dsa-server-"));
  aufraeumen.push(() => rmSync(ordner, { recursive: true, force: true }));
  for (const [datei, inhalt] of [["web/index.html", "<!doctype html>"], ["bilder/szene-hof.png", "png"], ["musik/erkunden.mp3", "mp3"]] as const) {
    mkdirSync(join(ordner, datei, ".."), { recursive: true });
    writeFileSync(join(ordner, datei), inhalt);
  }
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
  spiel.setzeBilder(["szene-hof"]);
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
  const vorleser = { bereite: () => ["Vor dir gähnt ein Graben."], saetzeVon: () => undefined, hole: () => Promise.resolve(Buffer.from("wav")) } as unknown as Vorleser;
  const runde = new Runde(spiel, meister);
  const { server, leitungToken, buehnenPfad } = erstelleServer({
    spiel,
    runde,
    meister,
    speicher,
    vorleser,
    online,
    basisUrl: online ? basis : undefined,
    koppeln,
    webVerzeichnis: join(ordner, "web"),
    bilderVerzeichnis: join(ordner, "bilder"),
    musikVerzeichnis: join(ordner, "musik"),
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  aufraeumen.push(() => server.close());
  const port = (server.address() as AddressInfo).port;
  const buehnenToken = new URLSearchParams(buehnenPfad.slice(2)).get("t") ?? undefined;

  const verbinde = async (token?: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${token ? `?t=${token}` : ""}`);
    const post: VomServer[] = [];
    ws.on("message", (d) => post.push(JSON.parse(String(d)) as VomServer));
    aufraeumen.push(() => ws.terminate());
    const zu = new Promise<number>((ok) => ws.once("close", ok));
    await new Promise((ok) => ws.once("open", ok));
    return {
      ws,
      sende: (n: VomClient) => ws.send(JSON.stringify(n)),
      karten: () => post.flatMap((n) => (n.typ === "sicht" ? [n.sicht.anforderungen.length] : [])).at(-1),
      arten: () => post.flatMap((n) => (n.typ === "ereignis" ? [n.ereignis.art] : [])),
      erzaehlung: () => post.flatMap((n) => (n.typ === "sprache" ? [n.ereignisId] : [])).at(-1),
      post,
      /** Der Code, mit dem der Server die Verbindung geschlossen hat. */
      zu,
    };
  };
  return {
    anna: await verbinde(spieler.token),
    tisch: await verbinde(buehnenToken),
    istAngefordert,
    erzaehle: () => erzaehle(),
    spiel,
    spieler,
    leitung: () => verbinde(leitungToken),
    verbinde,
    hole: (pfad: string, cookie?: string) => fetch(`http://127.0.0.1:${port}${pfad}`, cookie ? { headers: { cookie } } : undefined),
    leitungToken,
    buehnenToken,
  };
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

  it("die Nacht bleibt auf der Bühne, bis der Zug des Spielleiters zu Ende ist", async () => {
    const { anna, tisch, istAngefordert, erzaehle, spiel } = await aufbau();
    const nacht = () => tisch.post.flatMap((n) => (n.typ === "sicht" ? [n.sicht.nacht ?? false] : [])).at(-1);
    anna.sende({ typ: "aktion", text: "Ich lege mich schlafen." });
    await istAngefordert;
    spiel.tageszeitSetzen("nacht");
    await kurz();
    spiel.tageszeitSetzen("tag");
    await kurz();
    expect(nacht()).toBe(true);

    erzaehle();
    await expect.poll(nacht).toBe(false);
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

    // Ohne Ton, hier wie auf der Bühne, gibt es nichts zu wiederholen.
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

describe("Ton am eigenen Gerät", () => {
  const letzte = <T extends VomServer["typ"]>(post: VomServer[], typ: T) => post.findLast((n): n is Extract<VomServer, { typ: T }> => n.typ === typ);

  it("ein Handy mit Ton bekommt die Erzählung und hält die Würfelkarten zurück, bis es fertig ist", async () => {
    const { anna, tisch, istAngefordert, erzaehle } = await aufbau();
    anna.sende({ typ: "vorlesen", an: true });
    await expect.poll(() => letzte(anna.post, "sicht")?.sicht.sprachausgabe).toBe("an");
    // Für den Tisch bleibt es dabei: Dort hört keine Bühne zu.
    expect(letzte(tisch.post, "sicht")?.sicht.sprachausgabe).toBe("stumm");

    anna.sende({ typ: "aktion", text: "Ich springe." });
    await istAngefordert;
    erzaehle();
    await expect.poll(() => anna.erzaehlung()).toBeDefined();
    expect(letzte(anna.post, "sprache")?.saetze).toEqual(["Vor dir gähnt ein Graben."]);
    expect(tisch.erzaehlung()).toBeUndefined();
    await kurz();
    expect([anna.karten(), tisch.karten()]).toEqual([0, 0]);

    anna.sende({ typ: "vorgelesen", ereignisId: anna.erzaehlung()! });
    await expect.poll(() => [anna.karten(), tisch.karten()]).toEqual([1, 1]);
  });

  it("wer selbst Ton hat, hört die Wiederholung nur bei sich", async () => {
    const { anna, tisch, istAngefordert, erzaehle } = await aufbau();
    tisch.sende({ typ: "vorlesen", an: true });
    anna.sende({ typ: "vorlesen", an: true });
    await kurz();
    anna.sende({ typ: "aktion", text: "Ich springe." });
    await istAngefordert;
    erzaehle();
    await expect.poll(() => [anna.erzaehlung(), tisch.erzaehlung()].every((id) => id !== undefined)).toBe(true);
    const zahl = (post: VomServer[]) => post.filter((n) => n.typ === "sprache").length;
    expect([zahl(anna.post), zahl(tisch.post)]).toEqual([1, 1]);

    anna.sende({ typ: "nochmal_vorlesen", ereignisId: anna.erzaehlung()! });
    await expect.poll(() => zahl(anna.post)).toBe(2);
    await kurz();
    expect(zahl(tisch.post)).toBe(1);
  });
});

describe("Online über einen Tunnel", () => {
  const letzte = <T extends VomServer["typ"]>(post: VomServer[], typ: T) => post.findLast((n): n is Extract<VomServer, { typ: T }> => n.typ === typ);

  it("im WLAN bleibt alles offen wie bisher", async () => {
    const { hole, buehnenToken } = await aufbau();
    expect(buehnenToken).toBeUndefined();
    for (const pfad of ["/bilder/szene-hof.png", "/musik/erkunden.mp3", "/sprache/1/0"]) expect((await hole(pfad)).status, pfad).toBe(200);
    const seite = await hole("/");
    expect(seite.headers.get("set-cookie")).toBeNull();
  });

  it("weist die Bühne ohne Token ab und nimmt sie mit ihrem eigenen an", async () => {
    const { tisch, verbinde, buehnenToken, spieler, leitungToken } = await aufbau({ online: true });
    expect(buehnenToken).toMatch(/^[0-9a-f]{32}$/);
    expect(buehnenToken).not.toBe(leitungToken);
    expect(spieler.token).toMatch(/^[0-9a-f]{32}$/);
    expect(letzte(tisch.post, "sicht")?.sicht.rolle).toBe("tisch");
    expect(await (await verbinde()).zu).toBe(4001);
    expect(await (await verbinde("falsch")).zu).toBe(4001);
  });

  it("gibt Bilder, Stimme und Musik nur heraus, wenn die Seite mit einem gültigen Link geöffnet wurde", async () => {
    const { hole, spieler, spiel, leitung, buehnenToken } = await aufbau({ online: true });
    const pfade = ["/bilder/szene-hof.png", "/musik/erkunden.mp3", "/sprache/1/0"];
    for (const pfad of pfade) expect((await hole(pfad)).status, pfad).toBe(404);
    // Die Seite selbst verrät nichts und kommt immer; ein Cookie gibt es nur zu einem gültigen Link.
    expect((await hole("/")).headers.get("set-cookie")).toBeNull();
    expect((await hole("/?t=falsch")).headers.get("set-cookie")).toBeNull();

    for (const token of [spieler.token, buehnenToken!]) {
      const gesetzt = (await hole(`/?t=${token}`)).headers.get("set-cookie")!;
      expect(gesetzt).toMatch(/; HttpOnly; SameSite=Lax; Secure$/);
      const cookie = gesetzt.split(";")[0]!;
      for (const pfad of pfade) expect((await hole(pfad, cookie)).status, pfad).toBe(200);
    }
    expect((await hole(pfade[0]!, "dsa_00000000=falsch")).status).toBe(404);

    // Wird der Spieler entfernt, gilt auch sein Cookie nicht mehr.
    const cookie = (await hole(`/?t=${spieler.token}`)).headers.get("set-cookie")!.split(";")[0]!;
    const l = await leitung();
    l.sende({ typ: "spieler_entfernen", spielerId: spieler.id });
    await expect.poll(() => spiel.spielerMitToken(spieler.token)).toBeUndefined();
    expect((await hole(pfade[0]!, cookie)).status).toBe(404);

    // Die Leitung bekommt die Links mit der öffentlichen Adresse.
    const sicht = letzte(l.post, "sicht")!.sicht;
    expect(sicht.rolle === "leitung" && sicht.links).toEqual({ basis: "https://spiel.example", buehne: `https://spiel.example/?t=${buehnenToken}` });
  });

  it("hinter dem Vermittler gilt das Cookie nur für den Pfad des Spiels, und die Leitung koppelt die Bühne", async () => {
    const gekoppelt: string[] = [];
    const { hole, spieler, leitung, anna, buehnenToken } = await aufbau({
      online: true,
      basis: "https://spiel.example/s/k7mqab",
      koppeln: async (code, ziel) => (gekoppelt.push(`${code} ${ziel}`), code === "ABCD"),
    });
    expect((await hole(`/?t=${spieler.token}`)).headers.get("set-cookie")).toMatch(/; Path=\/s\/k7mqab\/; HttpOnly/);

    const l = await leitung();
    const sicht = letzte(l.post, "sicht")!.sicht;
    expect(sicht.rolle === "leitung" && sicht.links).toEqual({ basis: "https://spiel.example/s/k7mqab", buehne: `https://spiel.example/s/k7mqab/?t=${buehnenToken}`, koppeln: true });
    l.sende({ typ: "buehne_koppeln", code: "abcd" });
    await expect.poll(() => letzte(l.post, "hinweis")?.text).toMatch(/zeigt jetzt die Bühne/);
    expect(gekoppelt).toEqual([`ABCD /?t=${buehnenToken}`]);
    l.sende({ typ: "buehne_koppeln", code: "WXYZ" });
    await expect.poll(() => letzte(l.post, "fehler")?.text).toMatch(/WXYZ wartet gerade kein Bildschirm/);
    // Spieler koppeln nichts.
    anna.sende({ typ: "buehne_koppeln", code: "ABCD" });
    await expect.poll(() => letzte(anna.post, "fehler")?.text).toMatch(/nicht erlaubt/);
    expect(gekoppelt).toHaveLength(2);
  });
});
