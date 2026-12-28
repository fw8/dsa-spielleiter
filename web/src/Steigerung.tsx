import { useState } from "react";
import type { Eigenschaft, Figur } from "../../src/modell.js";
import { offeneSteigerungen, steigerungsangebot, type Steigerungswahl } from "../../src/regeln/helden.js";
import type { VomClient } from "../../src/server/protokoll.js";
import { gibTonFrei, wuerfelklang } from "./klang.js";
import { EIGENSCHAFT_NAMEN } from "./namen.js";

const KAMPFWERT_NAMEN = { attacke: "Attacke", parade: "Parade" } as const;
const ENERGIE_NAMEN = { lebensenergie: "Lebensenergie", astralenergie: "Astralenergie" } as const;

/**
 * Stufenanstieg am Handy: Der Spieler wählt, was besser wird; den W6 würfelt der Server.
 * Steht da, solange ein Anstieg offen ist, auch nach dem Abschluss des Abenteuers.
 */
export function Steigerung({ figur, sende }: { figur: Figur; sende: (n: VomClient) => void }) {
  const [eigenschaft, setEigenschaft] = useState<Eigenschaft>();
  const [kampfwert, setKampfwert] = useState<"attacke" | "parade">();
  const [energie, setEnergie] = useState<Steigerungswahl["energie"]>();
  // Zugeklappt nur eine Zeile: Mitten im Spiel soll die Karte das Geschehen nicht verdecken.
  const [aufgeklappt, setAufgeklappt] = useState(false);
  const offen = offeneSteigerungen(figur);
  if (!offen || figur.symbol || figur.lebensenergie.aktuell <= 0) return null;

  const angebot = steigerungsangebot(figur);
  const topf = angebot.energien.length === 1 ? angebot.energien[0] : energie;
  const gewaehlt = (!angebot.eigenschaften.length || eigenschaft) && (!angebot.kampfwerte.length || kampfwert) && topf;
  const trage = () => {
    if (!gewaehlt || !topf) return;
    sende({ typ: "steigern", eigenschaft, kampfwert, energie: topf });
    setEigenschaft(undefined);
    setKampfwert(undefined);
    setEnergie(undefined);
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
    <div className="karte wurf steigerung">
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
        <span className="leise">Den W6 würfelt der Server.</span>
        <button
          type="button"
          className="haupt"
          disabled={!gewaehlt}
          onClick={() => {
            gibTonFrei();
            wuerfelklang();
            trage();
          }}
        >
          🎲 Würfeln und eintragen
        </button>
      </div>
      <button type="button" onClick={() => setAufgeklappt(false)}>
        Später
      </button>
    </div>
  );
}
