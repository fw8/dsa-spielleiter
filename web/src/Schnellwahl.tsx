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

  // Zur Auswahl steht jede Waffe. Wer eine Schusswaffe in der Hand hält, schießt zuerst damit; sonst die erste Nahkampfwaffe.
  const haelt = figur.waffen.find((w) => w.nurFern && w.name === sicht.schusswaffe?.waffe);
  const gewaehlt = figur.waffen.find((w) => w.name === waffe) ?? haelt ?? figur.waffen.find((w) => !w.nurFern) ?? figur.waffen[0];
  const schiesst = !!gewaehlt?.nurFern;
  const inDerHand = schiesst && gewaehlt === haelt;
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
    if (schiesst) return uebernimm(ziel ? `Ich schieße mit ${gewaehlt!.name}. Ziel: ${ziel}.` : `Ich schieße mit ${gewaehlt!.name}:`);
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
          {figur.waffen.length > 1 && (
            <div className="chips" role="group" aria-label="Waffe">
              <span className="leise">Womit?</span>
              {figur.waffen.map((w, i) => (
                <button key={i} type="button" aria-pressed={w === gewaehlt} className={w === gewaehlt ? "aktiv" : ""} onClick={() => setWaffe(w.name)}>
                  {w.name}
                </button>
              ))}
            </div>
          )}
          {schiesst && (
            <div className="chips" role="group" aria-label="Schusswaffe">
              <span className="leise">
                {!inDerHand ? `${gewaehlt!.name} ist nicht in der Hand.` : sicht.schusswaffe!.bereit ? "Schussbereit." : "In der Hand, noch nicht schussbereit."}
              </span>
              {!(inDerHand && sicht.schusswaffe!.bereit) && (
                <button type="button" onClick={() => uebernimm(`Ich mache ${gewaehlt!.name} schussbereit.`)}>
                  Schussbereit machen
                </button>
              )}
              {inDerHand && (
                <button type="button" onClick={() => uebernimm(`Ich stecke ${gewaehlt!.name} weg und habe die Hände wieder frei.`)}>
                  Wegstecken
                </button>
              )}
            </div>
          )}
          <div className="chips" role="group" aria-label="Ziel des Angriffs">
            <span className="leise">Wen?</span>
            {sicht.figurenHier.map((name) => (
              <button key={name} type="button" onClick={() => greifAn(name)}>
                {name}
              </button>
            ))}
            {schiesst && (
              <button type="button" onClick={() => uebernimm(`Ich schieße mit ${gewaehlt!.name} auf den, den ich frei vor mir habe.`)}>
                Wen ich frei vor mir habe
              </button>
            )}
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
