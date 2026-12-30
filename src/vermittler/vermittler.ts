import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { CODE_ZEICHEN, KUERZEL, NUR_JE_VERBINDUNG, wuerfle, type VomHost, type ZumHost } from "./protokoll.js";
import { koppelseite, pausenseite } from "./seiten.js";

export interface VermittlerTeile {
  /** Wer sich als Host anmelden darf, weist sich damit aus. */
  hostToken: string;
  /** Wie oft der Vermittler prüft, ob die Hosts noch da sind (Standard 30 s). */
  pingMs?: number;
}

interface Host {
  ws: WebSocket;
  lebt: boolean;
  naechste: number;
  /** Laufende Abrufe und offene WebSockets der Ansichten, je unter ihrer Nummer im Tunnel. */
  abrufe: Map<number, ServerResponse>;
  ansichten: Map<number, WebSocket>;
}

const HOECHSTENS_JE_SPIEL = 64;
const HOECHSTENS_WARTENDE = 200;
const NACHRICHT_HOECHSTENS = 64 * 1024;
/** Was eine Ansicht dem Spielserver mitgeben darf; alles andere bleibt beim Vermittler. */
const durchgereicht = (name: string): boolean => name === "cookie" || name === "range" || name.startsWith("if-") || name.startsWith("accept");

/**
 * Der Vermittler steht im Netz und reicht nur weiter: Unter /s/<kürzel>/ erreicht man das Spiel, dessen Host sich
 * unter diesem Kürzel angemeldet hat. Er kennt weder Spielstand noch Rollen; Links, Token und die Sperre für
 * Bilder und Ton prüft allein der Spielserver auf dem Host. Zustand hält er nur im Speicher, deshalb läuft
 * genau eine Instanz.
 */
export function erstelleVermittler({ hostToken, pingMs = 30_000 }: VermittlerTeile): Server {
  if (hostToken.length < 16) throw new Error("Der Host-Token ist zu kurz (mindestens 16 Zeichen).");
  const hosts = new Map<string, Host>();
  /** Bildschirme, die unter einem Code darauf warten, einem Spiel als Bühne zugeteilt zu werden. */
  const wartende = new Map<string, WebSocket>();
  const soll = createHash("sha256").update(hostToken).digest();
  const darfHosten = (kopf: string | undefined): boolean => {
    const token = /^Bearer (.+)$/.exec(kopf ?? "")?.[1];
    return !!token && timingSafeEqual(createHash("sha256").update(token).digest(), soll);
  };
  const anHost = (h: Host, n: ZumHost) => {
    if (h.ws.readyState === h.ws.OPEN) h.ws.send(JSON.stringify(n));
  };
  /** Zerlegt /s/<kürzel>/rest in Kürzel und Rest (mit führendem Schrägstrich); ohne Schrägstrich nach dem Kürzel ist der Rest leer. */
  const spielpfad = (pfad: string): { kuerzel: string; rest: string } | undefined => {
    const m = /^\/s\/([^/]+)(\/.*)?$/.exec(pfad);
    return m && KUERZEL.test(m[1]!) ? { kuerzel: m[1]!, rest: m[2] ?? "" } : undefined;
  };

  const server = createServer((req, res) => {
    const adresse = new URL(req.url ?? "/", "http://x");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }
    if (adresse.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" }).end("ok");
      return;
    }
    if (adresse.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(koppelseite);
      return;
    }
    const ziel = spielpfad(adresse.pathname);
    if (!ziel) {
      res.writeHead(404).end();
      return;
    }
    if (!ziel.rest) {
      // Ohne Schrägstrich am Ende gingen die relativen Adressen der Oberfläche ins Leere.
      res.writeHead(308, { location: `/s/${ziel.kuerzel}/${adresse.search}` }).end();
      return;
    }
    const host = hosts.get(ziel.kuerzel);
    if (!host) {
      // Seiten warten und laden neu; Bilder und Ton scheitern schlicht.
      const seite = !/\.\w+$/.test(ziel.rest);
      res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "5" }).end(seite ? pausenseite : "");
      return;
    }
    if (host.abrufe.size + host.ansichten.size >= HOECHSTENS_JE_SPIEL * 4) {
      res.writeHead(503).end();
      return;
    }
    const id = host.naechste++;
    host.abrufe.set(id, res);
    const kopf: Record<string, string> = {};
    for (const [name, wert] of Object.entries(req.headers)) if (typeof wert === "string" && durchgereicht(name)) kopf[name] = wert;
    anHost(host, { typ: "anfrage", id, pfad: ziel.rest + adresse.search, kopf });
    res.on("close", () => {
      if (host.abrufe.delete(id)) anHost(host, { typ: "abbruch", id });
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: NACHRICHT_HOECHSTENS });
  // Der Tunnel trägt auch Musikdateien; die Stücke kommen in Rahmen von höchstens einigen hundert kB.
  const wssHost = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const weise = (socket: Duplex, status: number, text: string) => {
    socket.end(`HTTP/1.1 ${status} ${text}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
  };

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, kopf: Buffer) => {
    const adresse = new URL(req.url ?? "/", "http://x");
    if (adresse.pathname === "/host") {
      const kuerzel = adresse.searchParams.get("k") ?? "";
      if (!darfHosten(req.headers.authorization)) return weise(socket, 401, "Unauthorized");
      if (!KUERZEL.test(kuerzel)) return weise(socket, 400, "Bad Request");
      if (hosts.has(kuerzel)) return weise(socket, 409, "Conflict");
      wssHost.handleUpgrade(req, socket, kopf, (ws) => meldeHostAn(kuerzel, ws));
      return;
    }
    if (adresse.pathname === "/koppeln") {
      if (wartende.size >= HOECHSTENS_WARTENDE) return weise(socket, 503, "Service Unavailable");
      wss.handleUpgrade(req, socket, kopf, warte);
      return;
    }
    const ziel = spielpfad(adresse.pathname);
    if (!ziel || ziel.rest !== "/ws") return weise(socket, 404, "Not Found");
    wss.handleUpgrade(req, socket, kopf, (ws) => {
      const host = hosts.get(ziel.kuerzel);
      // 1013: später wieder versuchen. Die Oberfläche verbindet von selbst neu.
      if (!host || host.ansichten.size >= HOECHSTENS_JE_SPIEL) return ws.close(1013, "Das Spiel ist gerade nicht erreichbar");
      const id = host.naechste++;
      host.ansichten.set(id, ws);
      anHost(host, { typ: "ws_auf", id, pfad: ziel.rest + adresse.search });
      ws.on("message", (daten, binaer) => {
        if (!binaer) anHost(host, { typ: "ws_text", id, text: String(daten) });
      });
      const zu = () => {
        if (host.ansichten.delete(id)) anHost(host, { typ: "ws_zu", id });
      };
      ws.on("close", zu);
      ws.on("error", zu);
    });
  });

  function meldeHostAn(kuerzel: string, ws: WebSocket): void {
    const host: Host = { ws, lebt: true, naechste: 1, abrufe: new Map(), ansichten: new Map() };
    hosts.set(kuerzel, host);
    ws.on("pong", () => (host.lebt = true));
    ws.on("message", (daten: Buffer, binaer) => {
      if (binaer) {
        host.abrufe.get(daten.readUInt32BE(0))?.write(daten.subarray(4));
        return;
      }
      let n: VomHost;
      try {
        n = JSON.parse(String(daten)) as VomHost;
      } catch {
        return;
      }
      switch (n.typ) {
        case "antwort": {
          const res = host.abrufe.get(n.id);
          if (!res || res.headersSent) return;
          const kopf: Record<string, string | string[]> = {};
          for (const [name, wert] of Object.entries(n.kopf)) if (!NUR_JE_VERBINDUNG.has(name.toLowerCase())) kopf[name] = wert;
          res.writeHead(n.status, kopf);
          return;
        }
        case "ende": {
          const res = host.abrufe.get(n.id);
          host.abrufe.delete(n.id);
          res?.end();
          return;
        }
        case "abbruch": {
          const res = host.abrufe.get(n.id);
          host.abrufe.delete(n.id);
          if (res && !res.headersSent) res.writeHead(502).end();
          else res?.destroy();
          return;
        }
        case "ws_text": {
          const ansicht = host.ansichten.get(n.id);
          if (ansicht?.readyState === ansicht?.OPEN) ansicht?.send(n.text);
          return;
        }
        case "ws_zu": {
          const ansicht = host.ansichten.get(n.id);
          host.ansichten.delete(n.id);
          // Nur Codes, die eine Anwendung senden darf; alles andere wird "später wieder versuchen".
          ansicht?.close(n.code === 1000 || (n.code >= 4000 && n.code < 5000) ? n.code : 1013);
          return;
        }
        case "koppeln": {
          const bildschirm = wartende.get(String(n.code).toUpperCase());
          const ok = !!bildschirm && typeof n.ziel === "string" && n.ziel.startsWith("/");
          if (ok) {
            bildschirm.send(JSON.stringify({ ziel: `/s/${kuerzel}${n.ziel}` }));
            bildschirm.close(1000);
          }
          anHost(host, { typ: "gekoppelt", code: n.code, ok });
          return;
        }
      }
    });
    const weg = () => {
      if (hosts.get(kuerzel) !== host) return;
      hosts.delete(kuerzel);
      for (const res of host.abrufe.values()) {
        if (!res.headersSent) res.writeHead(503).end();
        else res.destroy();
      }
      host.abrufe.clear();
      for (const ansicht of host.ansichten.values()) ansicht.close(1013, "Das Spiel ist gerade nicht erreichbar");
      host.ansichten.clear();
    };
    ws.on("close", weg);
    ws.on("error", weg);
  }

  /** Ein Bildschirm ohne Spiel: bekommt einen Code, den die Leitung eintippt. Der Code gilt, solange die Seite offen ist. */
  function warte(ws: WebSocket): void {
    let code: string;
    do code = wuerfle(CODE_ZEICHEN, 4, (n) => randomBytes(n));
    while (wartende.has(code));
    wartende.set(code, ws);
    ws.send(JSON.stringify({ code }));
    const weg = () => {
      if (wartende.get(code) === ws) wartende.delete(code);
    };
    ws.on("close", weg);
    ws.on("error", weg);
  }

  // Stille Tunnel trennt mancher Ingress; der Ping hält sie offen und findet tote Hosts.
  const ping = setInterval(() => {
    for (const host of hosts.values()) {
      if (!host.lebt) {
        host.ws.terminate();
        continue;
      }
      host.lebt = false;
      host.ws.ping();
    }
    for (const ws of wartende.values()) ws.ping();
  }, pingMs);
  ping.unref();
  // Ein WebSocket hält den Server sonst offen: Beim Schließen werden Tunnel und Ansichten getrennt.
  const schliesse = server.close.bind(server);
  server.close = (fertig?: (f?: Error) => void) => {
    clearInterval(ping);
    for (const kreis of [wss, wssHost]) for (const ws of kreis.clients) ws.terminate();
    return schliesse(fertig);
  };
  return server;
}
