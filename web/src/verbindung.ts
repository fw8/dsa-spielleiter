import { wuerfelklang } from "./klang.js";
import { setzeRegelwerk } from "../../src/regeln/regelwerk.js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ereignis } from "../../src/modell.js";
import type { QrCode, VomClient, VomServer } from "../../src/server/protokoll.js";
import type { Sicht } from "../../src/spiel/spiel.js";

export interface Verbindung {
  verbunden: boolean;
  /** Der Link ist ungültig; neu verbinden hilft nicht. */
  abgewiesen: boolean;
  sicht?: Sicht;
  ereignisse: Ereignis[];
  /** Erzählung, die der Spielleiter gerade schreibt. */
  teil: string;
  beschaeftigt: boolean;
  /** Spieler-Links, die die Bühne gerade als QR-Code zeigt (nur Bühne und Leitung). */
  qr: QrCode[];
  meldung?: { art: "fehler" | "hinweis"; text: string };
  /** Wird gerufen, wenn eine Erzählung als Ton bereitliegt (nur Bühne); `saetze` ist der Wortlaut je Stück. */
  beiSprache: { current?: (ereignisId: number, saetze: string[]) => void };
  sende: (n: VomClient) => void;
  schliesseMeldung: () => void;
}

/** Hält die Verbindung zum Spielserver und verbindet nach einem Abbruch neu. */
export function useVerbindung(): Verbindung {
  const [verbunden, setVerbunden] = useState(false);
  const [abgewiesen, setAbgewiesen] = useState(false);
  const [sicht, setSicht] = useState<Sicht>();
  const [ereignisse, setEreignisse] = useState<Ereignis[]>([]);
  const [teil, setTeil] = useState("");
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [meldung, setMeldung] = useState<Verbindung["meldung"]>();
  const [qr, setQr] = useState<QrCode[]>([]);
  const ws = useRef<WebSocket | null>(null);
  const beiSprache = useRef<(ereignisId: number, saetze: string[]) => void>(undefined);

  useEffect(() => {
    let beendet = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const verbinde = () => {
      const token = new URLSearchParams(location.search).get("t");
      // Relativ zur Seite: Hinter dem Vermittler liegt das Spiel unter /s/<kürzel>/, nicht an der Wurzel.
      const ziel = new URL("ws", document.baseURI);
      ziel.protocol = ziel.protocol === "https:" ? "wss:" : "ws:";
      ziel.search = token ? `?t=${encodeURIComponent(token)}` : "";
      const url = ziel.href;
      const socket = new WebSocket(url);
      ws.current = socket;
      socket.onopen = () => setVerbunden(true);
      socket.onclose = (e) => {
        setVerbunden(false);
        if (e.code === 4001) setAbgewiesen(true);
        else if (!beendet) timer = setTimeout(verbinde, 1500);
      };
      socket.onmessage = (e) => {
        const n = JSON.parse(String(e.data)) as VomServer;
        switch (n.typ) {
          case "regelwerk":
            return setzeRegelwerk(n.regelwerk);
          case "sicht":
            return setSicht(n.sicht);
          case "verlauf":
            return setEreignisse(n.ereignisse);
          case "ereignis":
            if (n.ereignis.art === "erzaehlung") setTeil("");
            return setEreignisse((alt) => (alt.some((x) => x.id === n.ereignis.id) ? alt : [...alt, n.ereignis]));
          case "teil":
            return setTeil((alt) => (n.text === null ? "" : alt + n.text));
          case "status":
            if (!n.beschaeftigt) setTeil("");
            return setBeschaeftigt(n.beschaeftigt);
          case "qr":
            return setQr(n.codes);
          case "wuerfelklang":
            return wuerfelklang();
          case "sprache":
            return beiSprache.current?.(n.ereignisId, n.saetze);
          case "hinweis":
          case "fehler":
            return setMeldung({ art: n.typ, text: n.text });
        }
      };
    };
    verbinde();
    return () => {
      beendet = true;
      clearTimeout(timer);
      ws.current?.close();
    };
  }, []);

  const sende = useCallback((n: VomClient) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(n));
    else setMeldung({ art: "fehler", text: "Keine Verbindung zum Spielserver." });
  }, []);
  const schliesseMeldung = useCallback(() => setMeldung(undefined), []);

  return { verbunden, abgewiesen, sicht, ereignisse, teil, beschaeftigt, qr, meldung, beiSprache, sende, schliesseMeldung };
}
