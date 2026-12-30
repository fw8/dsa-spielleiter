import { request, type ClientRequest } from "node:http";
import { WebSocket } from "ws";
import { koerperRahmen, NUR_JE_VERBINDUNG, type VomHost, type ZumHost } from "./protokoll.js";

export interface AnschlussTeile {
  /** Adresse des Vermittlers, z. B. https://spiel.beispiel.org */
  vermittler: string;
  hostToken: string;
  kuerzel: string;
  /** Port des Spielservers auf diesem Rechner. */
  port: number;
  /** Meldet, wenn die Verbindung steht oder abreißt; `grund` nennt, warum es nicht weitergeht. */
  beiStatus?: (verbunden: boolean, grund?: string) => void;
  /** Kürzeste und längste Pause vor dem nächsten Versuch. */
  pauseMs?: [number, number];
}

export interface Anschluss {
  /** Macht den Bildschirm, der beim Vermittler unter diesem Code wartet, zur Bühne. `false`: Unter dem Code wartet keiner. */
  koppeln(code: string, ziel: string): Promise<boolean>;
  schliesse(): void;
}

/** Ab so viel ungesendeten Daten im Tunnel wird nicht weiter aus Dateien gelesen. */
const STAU_BYTES = 1024 * 1024;

/**
 * Die Host-Seite des Tunnels: verbindet sich nach außen zum Vermittler und spielt jede Anfrage, die von dort
 * kommt, gegen den Spielserver auf diesem Rechner ab. Der Spielserver merkt davon nichts; für ihn sind es
 * gewöhnliche Abrufe von 127.0.0.1. Reißt die Verbindung, wird sie von selbst wieder aufgebaut.
 */
export function verbindeMitVermittler({ vermittler, hostToken, kuerzel, port, beiStatus, pauseMs = [1000, 30_000] }: AnschlussTeile): Anschluss {
  const ziel = new URL(vermittler);
  ziel.protocol = ziel.protocol === "https:" ? "wss:" : "ws:";
  ziel.pathname = "/host";
  ziel.search = `?k=${kuerzel}`;
  let tunnel: WebSocket | undefined;
  let beendet = false;
  let pause = pauseMs[0];
  let timer: NodeJS.Timeout | undefined;
  const kopplungen = new Map<string, (ok: boolean) => void>();

  const verbinde = () => {
    const ws = new WebSocket(ziel, { headers: { authorization: `Bearer ${hostToken}` }, maxPayload: 256 * 1024 });
    tunnel = ws;
    const abrufe = new Map<number, ClientRequest>();
    const ansichten = new Map<number, { ws: WebSocket; vorab: string[] }>();
    const sende = (n: VomHost) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(n));
    };
    let grund: string | undefined;
    // Stirbt der Vermittler ohne Abschied, käme sonst nie ein Ende: Sein Ping muss regelmäßig eintreffen.
    let still: NodeJS.Timeout | undefined;
    const lebt = () => {
      clearTimeout(still);
      still = setTimeout(() => ws.terminate(), 90_000).unref();
    };

    ws.on("open", () => {
      pause = pauseMs[0];
      lebt();
      beiStatus?.(true);
    });
    ws.on("ping", lebt);
    ws.on("unexpected-response", (_req, res) => {
      grund =
        res.statusCode === 401
          ? "Der Vermittler nimmt den Host-Token nicht an."
          : res.statusCode === 409
            ? `Unter dem Kürzel ${kuerzel} ist schon ein Host angemeldet. Läuft das Spiel doppelt?`
            : `Der Vermittler antwortet mit ${res.statusCode}.`;
      res.resume();
      ws.terminate();
    });
    ws.on("error", (f) => (grund ??= f.message));
    ws.on("close", () => {
      clearTimeout(still);
      for (const a of abrufe.values()) a.destroy();
      for (const a of ansichten.values()) a.ws.close();
      for (const fertig of kopplungen.values()) fertig(false);
      kopplungen.clear();
      if (tunnel === ws) tunnel = undefined;
      beiStatus?.(false, grund);
      if (beendet) return;
      timer = setTimeout(verbinde, pause);
      pause = Math.min(pause * 2, pauseMs[1]);
    });

    ws.on("message", (daten, binaer) => {
      if (binaer) return;
      let n: ZumHost;
      try {
        n = JSON.parse(String(daten)) as ZumHost;
      } catch {
        return;
      }
      switch (n.typ) {
        case "anfrage": {
          const { id } = n;
          const abruf = request({ host: "127.0.0.1", port, method: "GET", path: n.pfad, headers: n.kopf }, (antwort) => {
            const kopf: Record<string, string | string[]> = {};
            for (const [name, wert] of Object.entries(antwort.headers)) if (wert !== undefined && !NUR_JE_VERBINDUNG.has(name)) kopf[name] = wert;
            sende({ typ: "antwort", id, status: antwort.statusCode ?? 502, kopf });
            antwort.on("data", (stueck: Buffer) => {
              if (ws.readyState !== ws.OPEN) return;
              ws.send(koerperRahmen(id, stueck));
              if (ws.bufferedAmount < STAU_BYTES) return;
              // Gegendruck: Der Tunnel ist langsamer als die Platte, also erst weiterlesen, wenn er abgeflossen ist.
              antwort.pause();
              const warte = setInterval(() => {
                if (ws.readyState === ws.OPEN && ws.bufferedAmount >= STAU_BYTES / 2) return;
                clearInterval(warte);
                antwort.resume();
              }, 25);
            });
            antwort.on("end", () => {
              if (abrufe.delete(id)) sende({ typ: "ende", id });
            });
          });
          abruf.on("error", () => {
            if (abrufe.delete(id)) sende({ typ: "abbruch", id });
          });
          abrufe.set(id, abruf);
          abruf.end();
          return;
        }
        case "abbruch": {
          const abruf = abrufe.get(n.id);
          abrufe.delete(n.id);
          abruf?.destroy();
          return;
        }
        case "ws_auf": {
          const { id } = n;
          const ansicht = { ws: new WebSocket(`ws://127.0.0.1:${port}${n.pfad}`), vorab: [] as string[] };
          ansichten.set(id, ansicht);
          ansicht.ws.on("open", () => {
            for (const text of ansicht.vorab.splice(0)) ansicht.ws.send(text);
          });
          ansicht.ws.on("message", (text, bin) => {
            if (!bin) sende({ typ: "ws_text", id, text: String(text) });
          });
          const zu = (code: number) => {
            if (ansichten.delete(id)) sende({ typ: "ws_zu", id, code });
          };
          ansicht.ws.on("close", (code) => zu(code));
          ansicht.ws.on("error", () => zu(1013));
          return;
        }
        case "ws_text": {
          const ansicht = ansichten.get(n.id);
          if (!ansicht) return;
          if (ansicht.ws.readyState === ansicht.ws.OPEN) ansicht.ws.send(n.text);
          else ansicht.vorab.push(n.text);
          return;
        }
        case "ws_zu": {
          const ansicht = ansichten.get(n.id);
          ansichten.delete(n.id);
          ansicht?.ws.close();
          return;
        }
        case "gekoppelt": {
          kopplungen.get(n.code)?.(n.ok);
          kopplungen.delete(n.code);
          return;
        }
      }
    });
  };
  verbinde();

  return {
    koppeln(code, wohin) {
      const ws = tunnel;
      if (!ws || ws.readyState !== ws.OPEN) return Promise.resolve(false);
      return new Promise<boolean>((fertig) => {
        kopplungen.get(code)?.(false);
        kopplungen.set(code, fertig);
        ws.send(JSON.stringify({ typ: "koppeln", code, ziel: wohin } satisfies VomHost));
        setTimeout(() => {
          if (kopplungen.get(code) !== fertig) return;
          kopplungen.delete(code);
          fertig(false);
        }, 5000).unref();
      });
    },
    schliesse() {
      beendet = true;
      clearTimeout(timer);
      tunnel?.close();
    },
  };
}
