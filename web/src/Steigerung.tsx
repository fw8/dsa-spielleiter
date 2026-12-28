import { useState } from "react";
import type { Eigenschaft, Figur } from "../../src/modell.js";
import { offeneSteigerungen, steigerungsangebot, type Steigerungswahl } from "../../src/regeln/helden.js";
import type { VomClient } from "../../src/server/protokoll.js";
import { gibTonFrei, wuerfelklang } from "./klang.js";
import { EIGENSCHAFT_NAMEN } from "./namen.js";

const KAMPFWERT_NAMEN = { attacke: "Attacke", parade: "Parade" } as const;
const ENERGIE_NAMEN = { lebensenergie: "Lebensenergie", astralenergie: "Astralenergie" } as const;

/**
 * Stufenanstieg am Handy: Der Spieler wählt, was besser wird, und würfelt den W6 selbst (oder lässt würfeln).
 * Steht da, solange ein Anstieg offen ist, auch nach dem Abschluss des Abenteuers.
 */
export function Steigerung({ figur, sende }: { figur: Figur; sende: (n: VomClient) => void }) {
  const [eigenschaft, setEigenschaft] = useState<Eigenschaft>();
  const [kampfwert, setKampfwert] = useState<"attacke" | "parade">();
  const [energie, setEnergie] = useState<Steigerungswahl["energie"]>();
  const [wurf, setWurf] = useState("");
  // Zugeklappt nur eine Zeile: Mitten im Spiel soll die Karte das Geschehen nicht verdecken.
  const [aufgeklappt, setAufgeklappt] = useState(false);
  const offen = offeneSteigerungen(figur);
  if (!offen || figur.symbol || figur.lebensenergie.aktuell <= 0) return null;

  const angebot = steigerungsangebot(figur);
  const topf = angebot.energien.length === 1 ? angebot.energien[0] : energie;
  const zahl = Number(wurf);
  const gewuerfelt = wurf !== "" && zahl >= 1 && zahl <= 6;
  const gewaehlt = (!angebot.eigenschaften.length || eigenschaft) && (!angebot.kampfwerte.length || kampfwert) && topf;
  const trage = (w6?: number) => {
    if (!gewaehlt || !topf) return;
    sende({ typ: "steigern", eigenschaft, kampfwert, energie: topf, wurf: w6 });
    setEigenschaft(undefined);
    setKampfwert(undefined);
    setEnergie(undefined);
    setWurf("");
  };

  if (!aufgeklappt) {
    return (
      <div className="karte wurf zeile">
        <span>
          <b>Stufe {angebot.stufe} erreicht!</b> {figur.name} wird besser.
        </span>
        <button className="haupt" onClick={() => setAufgeklappt(true)}>
          Steigern
        </button>
      </div>
    );
  }
  return (
    <form
      className="karte wurf steigerung"
      onSubmit={(e) => {
        e.preventDefault();
        if (gewuerfelt) trage(zahl);
      }}
    >
      <p>
        <b>{figur.name} hat Stufe {angebot.stufe} erreicht!</b> Wähle, was besser wird.
        {offen > 1 && <span className="leise"> Danach folgt noch Stufe {angebot.stufe + 1}.</span>}
      </p>

      {angebot.eigenschaften.length > 0 && (
        <>
          <p className="leise">Eine Eigenschaft um 1</p>
          <div className="auswahl" role="group" aria-label="Eigenschaft steigern">
            {angebot.eigenschaften.map((e) => (
              <button type="button" key={e} className={eigenschaft === e ? "aktiv" : ""} aria-pressed={eigenschaft === e} onClick={() => setEigenschaft(e)}>
                {EIGENSCHAFT_NAMEN[e]} {figur.eigenschaften[e]} → {figur.eigenschaften[e] + 1}
              </button>
            ))}
          </div>
        </>
      )}

      <p className="leise">Attacke oder Parade um 1</p>
      {angebot.kampfwerte.length > 0 ? (
        <div className="auswahl" role="group" aria-label="Attacke oder Parade steigern">
          {angebot.kampfwerte.map((k) => (
            <button type="button" key={k} className={kampfwert === k ? "aktiv" : ""} aria-pressed={kampfwert === k} onClick={() => setKampfwert(k)}>
              {KAMPFWERT_NAMEN[k]} {figur[k]} → {figur[k] + 1}
            </button>
          ))}
        </div>
      ) : (
        <p>{angebot.ohneKampf ? "Diesmal nicht: Seit der letzten Stufe hat dein Held nicht mit der Waffe in der Hand gekämpft." : "Beide Werte sind schon am Höchstwert."}</p>
      )}

      <p className="leise">{angebot.energien.length > 1 ? "1W6 Punkte dazu, auf Lebens- oder Astralenergie" : "1W6 Lebenspunkte dazu"}</p>
      {angebot.energien.length > 1 && (
        <div className="auswahl" role="group" aria-label="Lebens- oder Astralenergie steigern">
          {angebot.energien.map((t) => (
            <button type="button" key={t} className={topf === t ? "aktiv" : ""} aria-pressed={topf === t} onClick={() => setEnergie(t)}>
              {ENERGIE_NAMEN[t]} (jetzt {figur[t]?.max})
            </button>
          ))}
        </div>
      )}
      <div className="zeile">
        <input className="wuerfel gross" inputMode="numeric" placeholder="1–6" aria-label="Dein Wurf mit einem W6" value={wurf} onChange={(e) => setWurf(e.target.value.replace(/[^1-6]/g, "").slice(-1))} />
        <button
          type="button"
          className="wuerfelknopf"
          disabled={!gewaehlt}
          title="Für mich würfeln, das Ergebnis zählt sofort"
          aria-label="Für mich würfeln, das Ergebnis zählt sofort"
          onClick={() => {
            gibTonFrei();
            wuerfelklang();
            trage();
          }}
        >
          🎲
        </button>
        <button className="haupt" disabled={!gewaehlt || !gewuerfelt}>
          Eintragen
        </button>
      </div>
      <p className="leise">Würfle einen W6 und trag ihn ein, oder lass mit 🎲 würfeln.</p>
      <button type="button" onClick={() => setAufgeklappt(false)}>
        Später
      </button>
    </form>
  );
}
