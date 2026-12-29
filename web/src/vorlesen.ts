// Stimme des Spielleiters und Hintergrundmusik für eine Ansicht: für die Bühne, und für ein Handy, dessen Spieler
// nicht am Tisch sitzt ("Ton an diesem Gerät").
import { useEffect, useRef, useState } from "react";
import type { Sicht } from "../../src/spiel/spiel.js";
import { gibTonFrei, tonKontext } from "./klang.js";
import { beiMusiksperre, spieleMusik } from "./musik.js";
import type { Verbindung } from "./verbindung.js";

/** Pause zwischen zwei gesprochenen Sätzen. */
const SATZPAUSE_MS = 400;

/**
 * Liest Erzählungen satzweise vor. Gespielt wird über Web Audio (`klang.ts`), nicht über ein
 * <audio>-Element: Dessen Freigabe gilt in Safari nur dem einen Element und ging nach jeder Runde verloren,
 * der Tonausgang bleibt dagegen frei, sobald er einmal läuft. Der Server rechnet mit dem Vorlesen, sobald
 * der Ton frei ist; bis dahin gilt die Ansicht ihm als stumm, sonst hielte er die Würfelkarten vergeblich zurück.
 * Die Bühne liest immer vor, ein Handy nur mit "Ton an diesem Gerät" (`an`).
 */
export function useVorlesen(v: Verbindung, an = true) {
  /** Der Tonausgang läuft. */
  const [laeuftTon, setLaeuftTon] = useState(false);
  const frei = an && laeuftTon;
  const [spricht, setSpricht] = useState(false);
  /** Der Wortlaut des Stücks, das gerade zu hören ist. */
  const [satz, setSatz] = useState<string>();
  /** Die jüngste Erzählung, zu der Ton kam. */
  const [gehoert, setGehoert] = useState(0);
  const schlange = useRef<{ url: string; satz: string }[]>([]);
  const laeuft = useRef(false);
  const quelle = useRef<AudioBufferSourceNode | null>(null);
  /** Zählt bei jedem Abbruch weiter; was zu einem älteren Lauf gehört, spielt nicht mehr. */
  const lauf = useRef(0);
  const geladen = useRef(new Map<string, Promise<AudioBuffer>>());
  // Der Server hält die Würfelkarten zurück, bis die jüngste Erzählung als vorgelesen gemeldet ist.
  const juengste = useRef(0);
  const sende = v.sende;
  const meldeFertig = () => {
    if (juengste.current) sende({ typ: "vorgelesen", ereignisId: juengste.current });
  };

  const lade = (url: string): Promise<AudioBuffer> => {
    let ton = geladen.current.get(url);
    if (!ton) {
      ton = fetch(url)
        .then((antwort) => {
          if (!antwort.ok) throw new Error(`Ton fehlt: ${antwort.status}`);
          return antwort.arrayBuffer();
        })
        .then((daten) => tonKontext().decodeAudioData(daten));
      ton.catch(() => undefined);
      geladen.current.set(url, ton);
    }
    return ton;
  };
  const weiter = async (): Promise<void> => {
    const naechstes = schlange.current.shift();
    if (!naechstes) {
      laeuft.current = false;
      quelle.current = null;
      meldeFertig();
      setSatz(undefined);
      return setSpricht(false);
    }
    laeuft.current = true;
    setSpricht(true);
    const meinLauf = lauf.current;
    const ton = lade(naechstes.url);
    // Das folgende Stück schon holen, damit zwischen den Sätzen keine Pause entsteht.
    if (schlange.current[0]) void lade(schlange.current[0].url);
    const puffer = await ton.catch(() => undefined);
    geladen.current.delete(naechstes.url);
    if (meinLauf !== lauf.current) return;
    // Ein Stück, das sich nicht laden lässt, wird übersprungen.
    if (!puffer) return weiter();
    const k = tonKontext();
    const q = k.createBufferSource();
    q.buffer = puffer;
    q.connect(k.destination);
    q.onended = () => {
      // Kurz Luft holen zwischen zwei Sätzen; die Stücke selbst enden ohne Pause.
      const weiterWennDran = () => {
        if (meinLauf === lauf.current) void weiter();
      };
      if (schlange.current.length) setTimeout(weiterWennDran, SATZPAUSE_MS);
      else weiterWennDran();
    };
    quelle.current = q;
    setSatz(naechstes.satz);
    q.start();
  };
  const stumm = () => {
    lauf.current++;
    schlange.current = [];
    geladen.current.clear();
    laeuft.current = false;
    if (quelle.current) {
      quelle.current.onended = null;
      quelle.current.stop();
      quelle.current = null;
    }
    setSatz(undefined);
    setSpricht(false);
    meldeFertig();
  };
  const reihe = (ereignisId: number, saetze: string[]) => {
    // Keine neue Erzählung: Jemand will sie noch einmal hören. Was gerade läuft, bricht dafür ab.
    if (ereignisId <= juengste.current) stumm();
    juengste.current = Math.max(juengste.current, ereignisId);
    setGehoert(juengste.current);
    saetze.forEach((satz, n) => schlange.current.push({ url: `/sprache/${ereignisId}/${n}?${Date.now()}`, satz }));
    if (!laeuft.current) void weiter();
  };

  useEffect(() => {
    v.beiSprache.current = frei ? reihe : undefined;
    return () => {
      v.beiSprache.current = undefined;
    };
  });

  // Auch nach jedem neuen Verbinden: Der Server kennt diese Ansicht dann noch nicht.
  useEffect(() => {
    if (v.verbunden) sende({ typ: "vorlesen", an: frei });
  }, [frei, v.verbunden, sende]);

  // Frei ist der Ton, sobald der Tonausgang läuft. Gleich beim Laden versuchen (manche Browser erlauben es).
  useEffect(() => {
    if (!an) return;
    const k = tonKontext();
    const melde = () => setLaeuftTon(k.state === "running");
    melde();
    k.addEventListener("statechange", melde);
    gibTonFrei();
    return () => {
      k.removeEventListener("statechange", melde);
      // Ausgeschaltet: Was gerade läuft, verstummt.
      stumm();
    };
  }, [an]);

  return { frei, spricht, satz, gehoert };
}

/**
 * Spielt die Musik zur Lage in Schleife; solange der Meister spricht, tritt sie zurück. `gesperrt`: Der Browser
 * lehnt sie ab, bis die Seite einmal bedient wird.
 */
export function useMusik(musik: Sicht["musik"], spricht: boolean, an = true) {
  const stueck = an && musik?.stufe !== "aus" ? musik?.stueck : undefined;
  // Die Stücke sind auf gleiche Lautheit gebracht (-20 LUFS, `material/musik/angleichen.sh`), darauf sind die Stufen abgestimmt.
  const pegel = (musik?.stufe === "leise" ? 0.2 : 0.7) * (spricht ? 0.3 : 1);
  useEffect(() => spieleMusik(stueck, pegel), [stueck, pegel]);
  const [gesperrt, setGesperrt] = useState(false);
  useEffect(() => {
    beiMusiksperre(setGesperrt);
    return () => {
      beiMusiksperre(undefined);
      spieleMusik(undefined, 0);
    };
  }, []);
  return { stueck, gesperrt };
}

const MERKER = "dsa-ton";
/** Ob dieses Gerät selbst Stimme und Musik spielt; gemerkt je Gerät, ohne Angabe aus (am Tisch spricht die Bühne). */
export function useEigenerTon(): [boolean, (an: boolean) => void] {
  const [an, setAn] = useState(() => {
    try {
      return localStorage.getItem(MERKER) === "an";
    } catch {
      return false; // privates Fenster ohne Speicher
    }
  });
  const setze = (neu: boolean) => {
    setAn(neu);
    try {
      localStorage.setItem(MERKER, neu ? "an" : "aus");
    } catch {
      // dann gilt es nur, bis die Seite neu geladen wird
    }
  };
  return [an, setze];
}
