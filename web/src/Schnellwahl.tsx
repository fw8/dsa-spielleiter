import { useState } from "react";
import type { Ereignis, Figur } from "../../src/modell.js";
import { zustand } from "../../src/regeln/helden.js";
import { brauchtZiel, zauberVon, type ZauberDaten } from "../../src/regeln/regelwerk.js";
import type { SpielerSicht } from "../../src/spiel/spiel.js";

/** Für "Wie eben" zählt diese Ansage nicht, dafür gibt es ja den Knopf. */
export const FOLGEN = "Ich folge den anderen.";

/**
 * Knöpfe für häufige Ansagen, passend zur Lage. Angriff und Zauber füllen nur das Textfeld, damit Platz für eigene
 * Einfälle bleibt; der Spielleiter bekommt immer gewöhnlichen Text. Vorschläge des Sprachmodells sind das bewusst
 * nicht: Hier steht nur, was der Held ohnehin kann und wen die Runde schon kennt.
 */
export function Schnellwahl({ sicht, figur, letzteAnsage, gesperrt, fuelle, sende }: {
  sicht: SpielerSicht;
  figur: Figur;
  letzteAnsage?: Ereignis;
  /** Der Held hat schon angesagt oder der Spielleiter ist dran: nichts sofort abschicken. */
  gesperrt: boolean;
  fuelle: (ansage: string) => void;
  sende: (ansage: string) => void;
}) {
  const [offen, setOffen] = useState<"angriff" | "zauber" | ZauberDaten>();
  const [waffe, setWaffe] = useState<string>();
  if (zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") return null;

  const nahkampf = figur.waffen.filter((w) => !w.nurFern);
  const gewaehlt = nahkampf.find((w) => w.name === waffe) ?? nahkampf[0];
  const zauber = figur.astralenergie?.aktuell ? zauberVon(figur.heldentyp) : [];
  const vorhin = sicht.imKampf && letzteAnsage?.art === "aktion" ? letzteAnsage.text : undefined;
  const uebernimm = (ansage: string) => {
    fuelle(ansage);
    setOffen(undefined);
  };
  const schicke = (ansage: string) => {
    sende(ansage);
    setOffen(undefined);
  };
  const greifAn = (ziel?: string) => {
    const mit = gewaehlt ? ` mit ${gewaehlt.name}` : "";
    uebernimm(ziel ? `Ich greife an${mit}. Ziel: ${ziel}.` : `Ich greife an${mit}:`);
  };
  const zaubere = (z: ZauberDaten, ziel?: string) => uebernimm(`Ich zaubere: ${z.formel}${ziel ? ` Ziel: ${ziel}.` : ""}`);
  const waehle = (was: "angriff" | "zauber") => setOffen(offen === was || (was === "zauber" && typeof offen === "object") ? undefined : was);

  return (
    <div className="schnellwahl">
      <div className="chips zeilig" role="group" aria-label="Schnelle Ansagen">
        <button type="button" aria-expanded={offen === "angriff"} className={offen === "angriff" ? "aktiv" : ""} onClick={() => waehle("angriff")}>
          Angriff …
        </button>
        {zauber.length > 0 && (
          <button type="button" aria-expanded={offen === "zauber" || typeof offen === "object"} className={offen === "zauber" || typeof offen === "object" ? "aktiv" : ""} onClick={() => waehle("zauber")}>
            Zaubern …
          </button>
        )}
        <button type="button" disabled={gesperrt} onClick={() => schicke(FOLGEN)}>
          Ich folge den anderen
        </button>
        {vorhin && (
          <button type="button" className="vorhin" disabled={gesperrt} title={vorhin} onClick={() => schicke(vorhin)}>
            Wie eben: „{vorhin}“
          </button>
        )}
      </div>
      {offen === "angriff" && (
        <>
          {nahkampf.length > 1 && (
            <div className="chips" role="group" aria-label="Waffe">
              <span className="leise">Womit?</span>
              {nahkampf.map((w, i) => (
                <button key={i} type="button" aria-pressed={w === gewaehlt} className={w === gewaehlt ? "aktiv" : ""} onClick={() => setWaffe(w.name)}>
                  {w.name}
                </button>
              ))}
            </div>
          )}
          <div className="chips" role="group" aria-label="Ziel des Angriffs">
            <span className="leise">Wen?</span>
            {sicht.figurenHier.map((name) => (
              <button key={name} type="button" onClick={() => greifAn(name)}>
                {name}
              </button>
            ))}
            <button type="button" onClick={() => greifAn()}>Selbst schreiben</button>
          </div>
        </>
      )}
      {offen === "zauber" && (
        <div className="chips" role="group" aria-label="Zauber">
          {zauber.map((z) => (
            <button key={z.id} type="button" title={z.wirkung} onClick={() => (!z.regel || brauchtZiel(z.regel) ? setOffen(z) : zaubere(z))}>
              {z.formel} <span className="leise">{z.kosten}</span>
            </button>
          ))}
        </div>
      )}
      {typeof offen === "object" && (
        <div className="chips" role="group" aria-label={`Ziel für ${offen.formel}`}>
          <span className="leise">{offen.formel} Auf wen?</span>
          {[...sicht.figurenHier, ...sicht.gruppe.map((g) => g.name)].map((name) => (
            <button key={name} type="button" onClick={() => zaubere(offen, name)}>
              {name === figur.name ? "Mich selbst" : name}
            </button>
          ))}
          <button type="button" onClick={() => zaubere(offen)}>Ohne Ziel</button>
        </div>
      )}
    </div>
  );
}
