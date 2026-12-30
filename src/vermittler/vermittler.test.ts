import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { verbindeMitVermittler } from "./anschluss.js";
import { neuesKuerzel } from "./protokoll.js";
import { erstelleVermittler } from "./vermittler.js";

const HOST_TOKEN = "ein-langer-host-token-zum-testen";
const aufraeumen: (() => void)[] = [];
afterEach(() => aufraeumen.splice(0).forEach((f) => f()));

const lausche = async (server: Server, port = 0): Promise<number> => {
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  aufraeumen.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return (server.address() as AddressInfo).port;
};

/** Ein Spielserver im Kleinen: Seite mit Cookie, große Datei mit Range, WebSocket mit Echo und Abweisung. */
async function spielserver(name: string, port = 0) {
  const gross = Buffer.alloc(3 * 1024 * 1024, name);
  const gesehen: { pfad: string; kopf: Record<string, unknown> }[] = [];
  const server = createServer((req, res) => {
    gesehen.push({ pfad: req.url!, kopf: req.headers });
    if (req.url!.startsWith("/musik/")) {
      const teil = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
      if (teil) res.writeHead(206, { "content-range": `bytes ${teil[1]}-${teil[2]}/${gross.length}` }).end(gross.subarray(Number(teil[1]), Number(teil[2]) + 1));
      else res.writeHead(200, { "content-type": "audio/mpeg", "content-length": gross.length }).end(gross);
      return;
    }
    if (req.url!.startsWith("/fehlt")) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html", "set-cookie": `dsa=${name}; Path=/s/x/` }).end(`Seite von ${name}: ${req.url} ${req.headers.cookie ?? ""}`);
  });
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws, req) => {
    if (req.url!.includes("t=falsch")) return ws.close(4001, "Unbekannter Link");
    ws.send(`hallo von ${name}`);
    ws.on("message", (d) => ws.send(`${name} hört: ${d}`));
  });
  return { port: await lausche(server, port), server, gesehen, gross, wss };
}

async function aufbau() {
  const vermittler = `http://127.0.0.1:${await lausche(erstelleVermittler({ hostToken: HOST_TOKEN, pingMs: 50 }))}`;
  const schliesse = (kuerzel: string, port: number, hostToken = HOST_TOKEN) => {
    const lage: (string | boolean)[] = [];
    const anschluss = verbindeMitVermittler({ vermittler, hostToken, kuerzel, port, pauseMs: [20, 40], beiStatus: (ok, grund) => lage.push(ok || (grund ?? false)) });
    aufraeumen.push(() => anschluss.schliesse());
    return { anschluss, lage };
  };
  const ansicht = async (pfad: string) => {
    const ws = new WebSocket(`${vermittler.replace("http", "ws")}${pfad}`);
    const post: string[] = [];
    ws.on("message", (d) => post.push(String(d)));
    aufraeumen.push(() => ws.terminate());
    const zu = new Promise<number>((ok) => ws.once("close", ok));
    await new Promise((ok) => ws.once("open", ok));
    return { ws, post, zu };
  };
  return { vermittler, schliesse, ansicht, hole: (pfad: string, init?: RequestInit) => fetch(`${vermittler}${pfad}`, { redirect: "manual", ...init }) };
}

describe("Vermittler", () => {
  it("reicht Seiten, Dateien und Teilabrufe an den Host durch und hält zwei Spiele auseinander", async () => {
    const { schliesse, hole } = await aufbau();
    const a = await spielserver("anna");
    const b = await spielserver("bela");
    const { lage } = schliesse("aaaa22", a.port);
    schliesse("bbbb33", b.port);
    await expect.poll(() => lage).toEqual([true]);

    const seite = await hole("/s/aaaa22/?t=abc", { headers: { cookie: "dsa=1", "x-geheim": "nein", authorization: "Bearer x" } });
    expect(await seite.text()).toBe("Seite von anna: /?t=abc dsa=1");
    expect(seite.headers.get("set-cookie")).toBe("dsa=anna; Path=/s/x/");
    // Nur was der Spielserver braucht, geht durch den Tunnel.
    expect(Object.keys(a.gesehen[0]!.kopf)).not.toContain("x-geheim");
    expect(Object.keys(a.gesehen[0]!.kopf)).not.toContain("authorization");
    await expect.poll(async () => (await hole("/s/bbbb33/")).text()).toBe("Seite von bela: / ");

    const ganz = await hole("/s/aaaa22/musik/stueck.mp3");
    expect(ganz.headers.get("content-type")).toBe("audio/mpeg");
    expect(Buffer.from(await ganz.arrayBuffer()).equals(a.gross)).toBe(true);
    const teil = await hole("/s/aaaa22/musik/stueck.mp3", { headers: { range: "bytes=10-19" } });
    expect(teil.status).toBe(206);
    expect(teil.headers.get("content-range")).toBe(`bytes 10-19/${a.gross.length}`);
    expect((await teil.arrayBuffer()).byteLength).toBe(10);
    expect((await hole("/s/aaaa22/fehlt.png")).status).toBe(404);

    // Ohne Schrägstrich am Ende gingen die relativen Adressen der Oberfläche ins Leere.
    const um = await hole("/s/aaaa22?t=abc");
    expect([um.status, um.headers.get("location")]).toEqual([308, "/s/aaaa22/?t=abc"]);
    expect((await hole("/s/aaaa22/", { method: "POST" })).status).toBe(405);
    expect((await hole("/anderswo")).status).toBe(404);
    expect((await hole("/s/../etc")).status).toBe(404);
  });

  it("verbindet die Ansichten in beide Richtungen und gibt die Abweisung des Spielservers weiter", async () => {
    const { schliesse, ansicht } = await aufbau();
    const a = await spielserver("anna");
    const { lage } = schliesse("aaaa22", a.port);
    await expect.poll(() => lage).toEqual([true]);

    const handy = await ansicht("/s/aaaa22/ws?t=abc");
    // Schon abgeschickt, bevor der Host seine Verbindung zum Spielserver offen hat: geht nicht verloren.
    handy.ws.send("ich würfle");
    await expect.poll(() => handy.post).toEqual(["hallo von anna", "anna hört: ich würfle"]);
    expect(await (await ansicht("/s/aaaa22/ws?t=falsch")).zu).toBe(4001);
    // Ein Spiel, das es nicht gibt: später wieder versuchen.
    expect(await (await ansicht("/s/zzzz99/ws")).zu).toBe(1013);

    handy.ws.close();
    await expect.poll(() => a.wss.clients.size).toBe(0);
  });

  it("zeigt die Pausenseite, solange der Host weg ist, und macht danach weiter", async () => {
    const { schliesse, hole, ansicht } = await aufbau();
    const a = await spielserver("anna");
    const erster = schliesse("aaaa22", a.port);
    await expect.poll(() => erster.lage).toEqual([true]);
    const handy = await ansicht("/s/aaaa22/ws");

    erster.anschluss.schliesse();
    expect(await handy.zu).toBe(1013);
    const pause = await hole("/s/aaaa22/?t=abc");
    expect(pause.status).toBe(503);
    expect(await pause.text()).toMatch(/kurz unterbrochen/);
    // Bilder und Ton bekommen keine Seite untergeschoben.
    expect(await (await hole("/s/aaaa22/bilder/szene-hof.png")).text()).toBe("");

    const zweiter = schliesse("aaaa22", a.port);
    await expect.poll(() => zweiter.lage).toEqual([true]);
    expect(await (await hole("/s/aaaa22/")).text()).toBe("Seite von anna: / ");
    const wieder = await ansicht("/s/aaaa22/ws");
    await expect.poll(() => wieder.post).toEqual(["hallo von anna"]);
  });

  it("verbindet von selbst neu, wenn der Vermittler die Verbindung verliert", async () => {
    const a = await spielserver("anna");
    const erster = erstelleVermittler({ hostToken: HOST_TOKEN });
    const port = await lausche(erster);
    const lage: boolean[] = [];
    const anschluss = verbindeMitVermittler({ vermittler: `http://127.0.0.1:${port}`, hostToken: HOST_TOKEN, kuerzel: "aaaa22", port: a.port, pauseMs: [20, 40], beiStatus: (ok) => lage.push(ok) });
    aufraeumen.push(() => anschluss.schliesse());
    await expect.poll(() => lage).toEqual([true]);
    erster.closeAllConnections();
    await new Promise((ok) => erster.close(ok));
    await expect.poll(() => lage.at(-1)).toBe(false);
    await lausche(erstelleVermittler({ hostToken: HOST_TOKEN }), port);
    await expect.poll(() => lage.at(-1)).toBe(true);
    expect(await (await fetch(`http://127.0.0.1:${port}/s/aaaa22/`)).text()).toBe("Seite von anna: / ");
  });

  it("lässt nur Hosts mit dem richtigen Token zu und je Kürzel nur einen", async () => {
    const { schliesse, hole } = await aufbau();
    const a = await spielserver("anna");
    const fremd = schliesse("aaaa22", a.port, "ein-anderer-token-der-nicht-stimmt");
    await expect.poll(() => fremd.lage[0]).toMatch(/nimmt den Host-Token nicht an/);
    expect((await hole("/s/aaaa22/")).status).toBe(503);

    const echt = schliesse("aaaa22", a.port);
    await expect.poll(() => echt.lage).toEqual([true]);
    const doppelt = schliesse("aaaa22", a.port);
    await expect.poll(() => doppelt.lage[0]).toMatch(/schon ein Host angemeldet/);
    const schief = schliesse("Nicht Erlaubt", a.port);
    await expect.poll(() => schief.lage[0]).toMatch(/400/);
    expect(() => erstelleVermittler({ hostToken: "kurz" })).toThrow(/zu kurz/);
  });

  it("koppelt einen wartenden Bildschirm als Bühne an das Spiel der Leitung", async () => {
    const { schliesse, ansicht, hole } = await aufbau();
    const a = await spielserver("anna");
    const { anschluss, lage } = schliesse("aaaa22", a.port);
    await expect.poll(() => lage).toEqual([true]);
    expect(await (await hole("/")).text()).toMatch(/Bühne koppeln/);

    const fernseher = await ansicht("/koppeln");
    await expect.poll(() => fernseher.post.length).toBe(1);
    const { code } = JSON.parse(fernseher.post[0]!) as { code: string };
    expect(code).toMatch(/^[A-Z]{4}$/);
    expect(await anschluss.koppeln("QQQQ" === code ? "RRRR" : "QQQQ", "/?t=abc")).toBe(false);
    expect(fernseher.post).toHaveLength(1);
    expect(await anschluss.koppeln(code, "/?t=abc")).toBe(true);
    await expect.poll(() => fernseher.post[1]).toBe(JSON.stringify({ ziel: "/s/aaaa22/?t=abc" }));
    expect(await fernseher.zu).toBe(1000);
    // Der Code ist damit verbraucht.
    expect(await anschluss.koppeln(code, "/?t=abc")).toBe(false);
  });

  it("würfelt Kürzel ohne verwechselbare Zeichen", () => {
    let n = 0;
    const kuerzel = neuesKuerzel((laenge) => Uint8Array.from({ length: laenge }, () => (n += 37) % 256));
    expect(kuerzel).toMatch(/^[a-hjkmnp-z2-9]{6}$/);
  });
});
