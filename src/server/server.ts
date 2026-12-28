import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { Spielleiter } from "../meister/meister.js";
import { EIGENSCHAFTEN, HELDENTYPEN, type Ereignis } from "../modell.js";
import type { HeldEingabe } from "../spiel/heldenerschaffung.js";
import type { Runde } from "../spiel/runde.js";
import type { Speicher } from "../spiel/speicher.js";
import { Autopilot, MITLAEUFER, type Vertreter } from "../spiel/autopilot.js";
import type { Vorleser } from "../sprache/vorleser.js";
import { regelwerk } from "../regeln/regelwerk.js";
import { sichtbar, type Sicht, type Spiel } from "../spiel/spiel.js";
import { MUSIK_MIME, MUSIKSTUFEN, Musikwahl, type Musikstufe } from "./musik.js";
import type { QrCode, VomClient, VomServer } from "./protokoll.js";

interface Verbindung {
  ws: WebSocket;
  rolle: "spieler" | "tisch" | "leitung";
  spielerId?: string;
  /** Nur Bühne: Sie liest Erzählungen laut vor. */
  vorlesen?: boolean;
  /** Nur Bühne: die jüngste Erzählung, die sie noch nicht zu Ende gelesen hat. */
  liest?: { ereignisId: number; frist: NodeJS.Timeout };
}

/** So lange hält eine Erzählung die Würfelkarten höchstens zurück, falls der Tisch ihr Ende nie meldet. */
const VORLESEFRIST_MS = 120_000;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

export interface ServerTeile {
  spiel: Spiel;
  runde: Runde;
  meister: Spielleiter;
  speicher: Speicher;
  /** Fehlt er, bleibt die Runde stumm. */
  vorleser?: Vorleser;
  /** Spricht für Spieler auf Autopilot; ohne Angabe schließt sich der Held nur an. */
  vertreter?: Vertreter;
  /** Adresse, unter der die Handys den Server erreichen (für QR-Codes), z. B. http://192.168.1.5:3000 */
  basisUrl?: string;
  /** Verzeichnis mit der gebauten Oberfläche. */
  webVerzeichnis: string;
  /** Verzeichnis mit den Bildern zum Abenteuer (`szene-<id>.png`, `npc-<id>.png`). */
  bilderVerzeichnis?: string;
  /** Verzeichnis mit Hintergrundmusik, je Stimmung ein Stück oder mehrere (`kampf.mp3`, `nacht-2.ogg`). Fehlt es, bleibt es still. */
  musikVerzeichnis?: string;
}

/**
 * HTTP für die Oberfläche, WebSocket für das Spiel. Wer welchen Ausschnitt
 * sieht, entscheidet allein der Token im Link: Spieler, Leitung oder (ohne
 * Token) die Bühne, der gemeinsame Bildschirm.
 */
export function erstelleServer({ spiel, runde, meister, speicher, vorleser, vertreter = MITLAEUFER, basisUrl, webVerzeichnis, bilderVerzeichnis, musikVerzeichnis }: ServerTeile): {
  server: Server;
  leitungToken: string;
} {
  let leitungToken = speicher.lies<string>("leitung");
  if (!leitungToken) {
    leitungToken = randomBytes(6).toString("hex");
    speicher.schreibe("leitung", leitungToken);
  }

  const musikwahl = new Musikwahl(musikVerzeichnis);
  const gemerkt = speicher.lies<Musikstufe>("musik");
  let musikstufe: Musikstufe = gemerkt && MUSIKSTUFEN.includes(gemerkt) ? gemerkt : "normal";

  const wurzel = resolve(webVerzeichnis);
  const server = createServer((req, res) => {
    const pfad = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const sprache = /^\/sprache\/(\d+)\/(\d+)$/.exec(pfad);
    if (sprache) {
      const ton = vorleser?.hole(Number(sprache[1]), Number(sprache[2]));
      if (!ton) {
        res.writeHead(404).end();
        return;
      }
      ton.then(
        (wav) => res.writeHead(200, { "content-type": "audio/wav", "content-length": wav.length, "cache-control": "no-store" }).end(wav),
        (err) => {
          console.error(`Sprachausgabe: ${err instanceof Error ? err.message : err}`);
          res.writeHead(503).end();
        },
      );
      return;
    }
    // Hintergrundmusik. Safari holt Ton nur in Teilen (Range), deshalb wird das hier bedient.
    const musik = /^\/musik\/([^/]+)$/.exec(pfad);
    if (musik) {
      const datei = musikVerzeichnis && musikwahl.kennt(musik[1]!) ? join(musikVerzeichnis, musik[1]!) : undefined;
      if (!datei || !existsSync(datei)) {
        res.writeHead(404).end();
        return;
      }
      const groesse = statSync(datei).size;
      const kopf = { "content-type": MUSIK_MIME[extname(datei).slice(1).toLowerCase()] ?? "application/octet-stream", "accept-ranges": "bytes", "cache-control": "private, max-age=3600" };
      const teil = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      if (!teil || (!teil[1] && !teil[2])) {
        res.writeHead(200, { ...kopf, "content-length": groesse });
        createReadStream(datei).pipe(res);
        return;
      }
      // "bytes=-500" meint die letzten 500 Bytes.
      const von = teil[1] ? Number(teil[1]) : Math.max(0, groesse - Number(teil[2]));
      const bis = teil[1] && teil[2] ? Math.min(Number(teil[2]), groesse - 1) : groesse - 1;
      if (von > bis || von >= groesse) {
        res.writeHead(416, { "content-range": `bytes */${groesse}` }).end();
        return;
      }
      res.writeHead(206, { ...kopf, "content-range": `bytes ${von}-${bis}/${groesse}`, "content-length": bis - von + 1 });
      createReadStream(datei, { start: von, end: bis }).pipe(res);
      return;
    }
    // Bilder zum Abenteuer: nur, was die Runde schon gesehen hat (siehe `bildErlaubt`).
    const bild = /^\/bilder\/([\w-]+)\.png$/.exec(pfad);
    if (bild) {
      const bilddatei = bilderVerzeichnis && join(bilderVerzeichnis, `${bild[1]}.png`);
      if (!bilddatei || !spiel.bildErlaubt(bild[1]!) || !existsSync(bilddatei)) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "private, max-age=3600" });
      createReadStream(bilddatei).pipe(res);
      return;
    }
    let datei = resolve(join(wurzel, normalize(pfad)));
    if (datei !== wurzel && !datei.startsWith(wurzel + sep)) {
      res.writeHead(403).end();
      return;
    }
    // Unbekannte Pfade ohne Dateiendung sind Seiten der Oberfläche.
    if (!existsSync(datei) || statSync(datei).isDirectory()) {
      if (extname(pfad)) {
        res.writeHead(404).end();
        return;
      }
      datei = join(wurzel, "index.html");
    }
    if (!existsSync(datei)) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("Oberfläche fehlt: erst `pnpm build` ausführen.");
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(datei)] ?? "application/octet-stream" });
    createReadStream(datei).pipe(res);
  });

  const verbindungen = new Set<Verbindung>();
  const sende = (v: Verbindung, n: VomServer) => {
    if (v.ws.readyState === v.ws.OPEN) v.ws.send(JSON.stringify(n));
  };
  const anAlle = (n: VomServer) => verbindungen.forEach((v) => sende(v, n));

  // Der Spielleiter fordert einen Wurf an, bevor er davon erzählt. Spieler und Tisch sehen die Karte
  // deshalb erst, wenn sein Zug zu Ende und die Erzählung vorgelesen ist. Während seines Zugs sind alle
  // offenen Würfe neu, denn er beginnt keinen, solange noch einer offen ist.
  const kartenZurueck = () => runde.beschaeftigt || [...verbindungen].some((v) => v.liest);
  let zurueckgehalten: Ereignis[] = [];
  const gibKartenFrei = () => {
    if (kartenZurueck() || !zurueckgehalten.length) return;
    const frei = zurueckgehalten;
    zurueckgehalten = [];
    for (const v of verbindungen) {
      if (v.rolle === "leitung") continue;
      for (const e of frei) if (sichtbar(e, v.spielerId)) sende(v, { typ: "ereignis", ereignis: e });
      sende(v, { typ: "sicht", sicht: sicht(v) });
    }
  };
  // Der Autopilot würfelt und sagt erst an, wenn auch die Anwesenden ihre Karten sehen.
  const autopilot = new Autopilot(spiel, vertreter, () => !kartenZurueck(), () => void runde.anstossen());
  const fertigGelesen = (v: Verbindung) => {
    clearTimeout(v.liest?.frist);
    v.liest = undefined;
    gibKartenFrei();
    void autopilot.pruefe();
  };

  /** Ob es eine Stimme gibt und ob gerade eine Bühne zuhört, die sie auch spielt. */
  const sprachausgabe = (): Sicht["sprachausgabe"] =>
    !vorleser ? "aus" : [...verbindungen].some((v) => v.rolle === "tisch" && v.vorlesen) ? "an" : "stumm";
  /** Was Spiel und Regeln nicht kennen: ob gesprochen wird und welche Musik zur Lage läuft. */
  const drumherum = () => ({
    sprachausgabe: sprachausgabe(),
    musik: musikwahl.gibtEs ? { stueck: musikwahl.waehle(spiel.musikwunsch()), stufe: musikstufe } : undefined,
  });
  const sicht = (v: Verbindung): Sicht => {
    if (v.rolle === "leitung") return { ...spiel.leitungSicht(), ...drumherum() };
    const s = v.rolle === "spieler" && v.spielerId ? spiel.spielerSicht(v.spielerId) : spiel.tischSicht();
    return { ...s, ...drumherum(), ...(zurueckgehalten.length ? { anforderungen: [] } : {}) };
  };
  const sendeSichten = () => {
    for (const v of verbindungen) sende(v, { typ: "sicht", sicht: sicht(v) });
  };

  // Ein Spieler-Link ist ein Schlüssel zu dessen Geheimnissen. Die Bühne kennt ihn
  // deshalb nur, solange die Leitung ihn dort ausdrücklich zeigen lässt; gespeichert wird das nicht.
  const qrGezeigt = new Set<string>();
  const qrCodes = (): QrCode[] =>
    spiel
      .leitungSicht()
      .spieler.filter((s) => qrGezeigt.has(s.id))
      .map((s) => ({ spielerId: s.id, name: s.name, link: `${basisUrl ?? ""}/?t=${s.token}` }));
  const sendeQr = () => {
    const codes = qrCodes();
    for (const v of verbindungen) if (v.rolle !== "spieler") sende(v, { typ: "qr", codes });
  };

  spiel.beiEreignis = (e) => {
    const zurueck = e.art === "anforderung" && kartenZurueck();
    if (zurueck) zurueckgehalten.push(e);
    for (const v of verbindungen) if (sichtbar(e, v.spielerId) && (!zurueck || v.rolle === "leitung")) sende(v, { typ: "ereignis", ereignis: e });
    // Vorgelesen wird nur, was alle hören dürfen, und nur auf der Bühne.
    if (vorleser && e.art === "erzaehlung" && e.sichtbarFuer === "alle") {
      const saetze = vorleser.bereite(e.id, e.text);
      for (const v of verbindungen) {
        if (v.rolle !== "tisch") continue;
        if (v.vorlesen) {
          clearTimeout(v.liest?.frist);
          v.liest = { ereignisId: e.id, frist: setTimeout(() => fertigGelesen(v), VORLESEFRIST_MS).unref() };
        }
        sende(v, { typ: "sprache", ereignisId: e.id, saetze });
      }
    }
  };
  // Mehrere Änderungen in einem Schritt ergeben eine einzige neue Sicht.
  let sichtGeplant = false;
  spiel.beiAenderung = () => {
    if (sichtGeplant) return;
    sichtGeplant = true;
    setImmediate(() => {
      sichtGeplant = false;
      sendeSichten();
    });
  };
  meister.beiTeil = (text) => anAlle({ typ: "teil", text });
  runde.beiStatus = () => {
    anAlle({ typ: "status", beschaeftigt: runde.beschaeftigt });
    gibKartenFrei();
    void autopilot.pruefe();
  };

  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 64 * 1024 });
  wss.on("connection", (ws, req) => {
    const token = new URL(req.url ?? "/", "http://x").searchParams.get("t");
    const spieler = token ? spiel.spielerMitToken(token) : undefined;
    if (token && token !== leitungToken && !spieler) {
      ws.close(4001, "Unbekannter Link");
      return;
    }
    const v: Verbindung = { ws, rolle: spieler ? "spieler" : token ? "leitung" : "tisch", spielerId: spieler?.id };
    verbindungen.add(v);
    const getrennt = () => {
      if (!verbindungen.delete(v)) return;
      fertigGelesen(v);
      // Ohne zuhörende Bühne bieten die Handys das Vorlesen nicht mehr an.
      if (v.vorlesen) sendeSichten();
    };
    ws.on("close", getrennt);
    ws.on("error", getrennt);
    sende(v, { typ: "regelwerk", regelwerk: regelwerk() });
    sende(v, { typ: "sicht", sicht: sicht(v) });
    sende(v, { typ: "verlauf", ereignisse: spiel.ereignisseFuer(v.spielerId).filter((e) => v.rolle === "leitung" || !zurueckgehalten.some((z) => z.id === e.id)) });
    sende(v, { typ: "status", beschaeftigt: runde.beschaeftigt });
    if (v.rolle !== "spieler") sende(v, { typ: "qr", codes: qrCodes() });
    // Hat der Spieler seinen Link geöffnet, verschwindet der Code vom Tisch.
    else if (v.spielerId && qrGezeigt.delete(v.spielerId)) sendeQr();

    ws.on("message", (daten) => {
      try {
        const hinweis = verarbeite(v, JSON.parse(String(daten)) as VomClient);
        if (hinweis) sende(v, { typ: "hinweis", text: hinweis });
        void runde.anstossen();
        void autopilot.pruefe();
      } catch (err) {
        sende(v, { typ: "fehler", text: err instanceof Error ? err.message : String(err) });
      }
    });
  });

  function verarbeite(v: Verbindung, n: VomClient): string | void {
    if (typeof n !== "object" || n === null) throw new Error("Ungültige Nachricht.");
    // Die Erzählstufe ist kein Geheimnis und keine Regel: Jeder am Tisch darf sie umstellen (die Bühne hat keine Knöpfe).
    if (n.typ === "kampfstil" && v.rolle !== "tisch") return spiel.kampfstilSetzen(n.stil);
    if (n.typ === "musik" && v.rolle !== "tisch") {
      if (!MUSIKSTUFEN.includes(n.stufe)) throw new Error("Unbekannte Lautstärke.");
      musikstufe = n.stufe;
      speicher.schreibe("musik", musikstufe);
      return sendeSichten();
    }
    if (n.typ === "vorlesen" && v.rolle === "tisch") {
      const vorher = sprachausgabe();
      v.vorlesen = n.an === true;
      if (!v.vorlesen) fertigGelesen(v);
      if (sprachausgabe() !== vorher) sendeSichten();
      return;
    }
    if (n.typ === "nochmal_vorlesen" && v.rolle !== "tisch") {
      const id = ganzzahl(n.ereignisId);
      const e = spiel.ereignisseFuer().find((x) => x.id === id);
      if (!vorleser || !e || e.art !== "erzaehlung") throw new Error("Das lässt sich nicht vorlesen.");
      const buehnen = [...verbindungen].filter((x) => x.rolle === "tisch" && x.vorlesen);
      if (!buehnen.length) throw new Error("Gerade hört keine Bühne mit Ton zu.");
      const saetze = vorleser.saetzeVon(id) ?? vorleser.bereite(id, e.text);
      // Würfelkarten hält eine Wiederholung nicht zurück.
      for (const x of buehnen) sende(x, { typ: "sprache", ereignisId: id, saetze });
      return;
    }
    if (n.typ === "vorgelesen" && v.rolle === "tisch") {
      // Eine Meldung zu einer früheren Erzählung kann die nächste überholt haben.
      if (v.liest && ganzzahl(n.ereignisId) >= v.liest.ereignisId) fertigGelesen(v);
      return;
    }
    // Ein Tipp, während der Meister noch erzählt, gälte sonst schon für die nächste Frage.
    if ((n.typ === "nicht_warten" || n.typ === "keine_reaktion") && runde.beschaeftigt) throw new Error("Der Meister ist noch dran.");
    if (n.typ === "nicht_warten" && v.rolle !== "tisch") return spiel.nichtWarten();
    if (n.typ === "autopilot") {
      const wen = v.rolle === "spieler" ? v.spielerId : v.rolle === "leitung" ? text(n.spielerId, 40) : undefined;
      if (!wen) throw new Error("Das ist in dieser Ansicht nicht erlaubt.");
      return spiel.autopilotSetzen(wen, n.an === true);
    }
    if (v.rolle === "spieler" && v.spielerId) {
      // Wer selbst wieder spielt, ist zurück: Der Autopilot gibt den Helden ab.
      if (["aktion", "keine_reaktion", "wurf", "wuerfle_fuer_mich", "kampfwurf"].includes(n.typ)) spiel.autopilotSetzen(v.spielerId, false);
      switch (n.typ) {
        case "aktion":
          return spiel.aktion(v.spielerId, text(n.text, 2000), n.fuerAlle === true);
        case "keine_reaktion":
          return spiel.keineReaktion(v.spielerId);
        case "bewegen": {
          const figur = spiel.figurVon(v.spielerId);
          if (!figur) throw new Error("Du hast noch keinen Helden.");
          return spiel.bewegen(figur.id, { x: ganzzahl(n.x), y: ganzzahl(n.y) }, v.spielerId);
        }
        case "wurf":
          return spiel.wurfEintragen(v.spielerId, ganzzahl(n.anforderungId), ganzzahl(n.ergebnis));
        case "wuerfle_fuer_mich":
          spiel.wuerfleFuer(v.spielerId, ganzzahl(n.anforderungId));
          for (const x of verbindungen) if (x.rolle === "tisch") sende(x, { typ: "wuerfelklang" });
          return;
        case "kampfwurf": {
          const oder = (x: unknown) => (x === undefined || x === null ? undefined : ganzzahl(x));
          return spiel.kampfwurfEintragen(v.spielerId, ganzzahl(n.anforderungId), {
            attacke: oder(n.attacke),
            parade: oder(n.parade),
            trefferpunkte: oder(n.trefferpunkte),
          });
        }
        case "handeln":
          if (n.was !== "kaufen" && n.was !== "verkaufen") throw new Error("Kaufen oder verkaufen?");
          return spiel.handeln(v.spielerId, n.was, text(n.name, 60));
        case "held_erschaffen": {
          const { offen } = spiel.heldErschaffen(v.spielerId, heldEingabe(n.eingabe));
          return offen.length ? `Noch offen: ${offen.join("; ")}.` : undefined;
        }
      }
    }
    if (v.rolle === "leitung") {
      switch (n.typ) {
        case "spieler_anlegen":
          spiel.spielerAnlegen(text(n.name, 40));
          return;
        case "bewegen":
          return spiel.bewegen(text(n.id, 60), { x: ganzzahl(n.x), y: ganzzahl(n.y) });
        case "spieler_entfernen": {
          const id = text(n.spielerId, 40);
          spiel.spielerEntfernen(id);
          if (qrGezeigt.delete(id)) sendeQr();
          // Offene Ansichten dieses Spielers schließen; der Link ist ab jetzt ungültig.
          for (const x of [...verbindungen]) {
            if (x.spielerId !== id) continue;
            verbindungen.delete(x); // sofort, sonst bekäme sie noch eine Sicht für einen Spieler, den es nicht mehr gibt
            x.ws.close(4001, "Entfernt");
          }
          return;
        }
        case "starten":
          return spiel.starten();
        case "anforderung_abbrechen":
          return spiel.anforderungAbbrechen(ganzzahl(n.anforderungId));
        case "qr_zeigen": {
          const alle = spiel.leitungSicht().spieler.map((s) => s.id);
          // Ohne Angabe alle auf einmal (Einchecken), außer wer sein Handy schon verbunden hat.
          const verbunden = new Set([...verbindungen].map((x) => x.spielerId));
          const ids = n.spielerId === undefined ? alle.filter((id) => n.an !== true || !verbunden.has(id)) : [text(n.spielerId, 40)];
          for (const id of ids) {
            if (n.an === true && alle.includes(id)) qrGezeigt.add(id);
            else qrGezeigt.delete(id);
          }
          sendeQr();
          return;
        }
        case "erneut":
          return;
      }
    }
    throw new Error("Das ist in dieser Ansicht nicht erlaubt.");
  }

  return { server, leitungToken };
}

function text(wert: unknown, hoechstens: number): string {
  if (typeof wert !== "string") throw new Error("Text erwartet.");
  return wert.slice(0, hoechstens);
}

function ganzzahl(wert: unknown): number {
  if (typeof wert !== "number" || !Number.isInteger(wert)) throw new Error("Ganze Zahl erwartet.");
  return wert;
}

/** Eingaben aus dem Browser sind ungeprüft; hier werden sie in Form gebracht. */
function heldEingabe(e: unknown): HeldEingabe {
  if (typeof e !== "object" || e === null) throw new Error("Ungültige Heldendaten.");
  const r = e as Record<string, unknown>;
  const typ = HELDENTYPEN.find((t) => t === r.heldentyp);
  if (!typ) throw new Error("Unbekannter Heldentyp.");
  const w = (typeof r.wuerfe === "object" && r.wuerfe !== null ? r.wuerfe : {}) as Record<string, unknown>;
  const wuerfe = Object.fromEntries(EIGENSCHAFTEN.map((k) => [k, ganzzahl(w[k])])) as HeldEingabe["wuerfe"];
  return {
    name: text(r.name, 40),
    heldentyp: typ,
    wuerfe,
    startkapitalWurf: ganzzahl(r.startkapitalWurf),
    waffe: r.waffe ? text(r.waffe, 40) : undefined,
    ruestung: r.ruestung ? text(r.ruestung, 40) : undefined,
    schild: r.schild === true,
  };
}
