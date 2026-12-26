import { useRef, useState } from "react";
import { EIGENSCHAFTEN, HELDENTYPEN, type Eigenschaft, type Heldentyp } from "../../src/modell.js";
import { erfuelltVoraussetzungen } from "../../src/regeln/helden.js";
import { regelwerk, type Preis } from "../../src/regeln/regelwerk.js";
import { parseWurf } from "../../src/regeln/wuerfel.js";
import type { HeldEingabe } from "../../src/spiel/heldenerschaffung.js";
import { schlageNamenVor } from "../../src/spiel/heldennamen.js";
import { gibTonFrei, wuerfelklang } from "./klang.js";
import { EIGENSCHAFT_NAMEN, TYP_NAMEN } from "./namen.js";

const preis = (p?: Preis) =>
  p ? `${p.betrag} ${{ heller: "Heller", silbertaler: "Silbertaler", dukaten: "Dukaten" }[p.einheit]}` : "gratis";
const w6 = (v: string) => (/^[1-6]$/.test(v) ? Number(v) : undefined);

const W6Knopf = ({ fuer, wuerfeln }: { fuer: string; wuerfeln: () => void }) => (
  <button type="button" className="wuerfelknopf" title={`${fuer} würfeln`} aria-label={`${fuer} würfeln`}
    onClick={() => {
      gibTonFrei();
      wuerfeln();
    }}
  >
    🎲
  </button>
);

const LEER: Record<Eigenschaft, string> = { mut: "", klugheit: "", charisma: "", geschicklichkeit: "", koerperkraft: "" };

/** Der Spieler würfelt am Tisch und trägt die Augen ein; gerechnet wird wie auf dem Server. */
export function Erschaffung({ spielerName, anlegen, abbrechen }: { spielerName: string; anlegen: (e: HeldEingabe) => void; abbrechen?: () => void }) {
  const [name, setName] = useState("");
  const [wuerfe, setWuerfe] = useState(LEER);
  const [geld, setGeld] = useState("");
  const [typ, setTyp] = useState<Heldentyp>("abenteurer");
  const [waffe, setWaffe] = useState("");
  const [ruestung, setRuestung] = useState("");
  const [schild, setSchild] = useState(false);

  /**
   * Würfelknopf: Ein leeres Feld bekommt seinen Wurf. Ein zweiter Wurf auf ein gefülltes Feld beginnt einen neuen Satz,
   * alle anderen Felder sind wieder offen; sonst ließe sich jedes Feld einzeln bis zur 6 würfeln.
   */
  const letzterWurf = useRef(0);
  const wuerfle = (feld: Eigenschaft | "geld") => {
    // Ein versehentlicher Doppeltipp soll nicht alles löschen.
    if (Date.now() - letzterWurf.current < 500 && (feld === "geld" ? geld : wuerfe[feld])) return;
    letzterWurf.current = Date.now();
    wuerfelklang();
    const augen = String(1 + Math.floor(Math.random() * 6));
    if (feld === "geld") {
      if (geld) setWuerfe(LEER);
      setGeld(augen);
    } else {
      if (wuerfe[feld]) setGeld("");
      setWuerfe({ ...(wuerfe[feld] ? LEER : wuerfe), [feld]: augen });
    }
  };

  const vollstaendig = EIGENSCHAFTEN.every((e) => w6(wuerfe[e]) !== undefined);
  const werte = Object.fromEntries(EIGENSCHAFTEN.map((e) => [e, (w6(wuerfe[e]) ?? 0) + 7])) as Record<Eigenschaft, number>;
  const moeglich = (t: Heldentyp) => vollstaendig && erfuelltVoraussetzungen(t, werte);
  const { waffen: WAFFEN, ruestungen: RUESTUNGEN, schild: SCHILD, heldentypen } = regelwerk();
  const daten = heldentypen[typ];
  const kapital = w6(geld) !== undefined ? (w6(geld)! + 6) * 10 : undefined;
  const fertig = name.trim() !== "" && vollstaendig && moeglich(typ) && kapital !== undefined;

  const waffen = WAFFEN.filter(
    (w) => w.preis && (daten.maxWaffenbonus === undefined || parseWurf(w.trefferpunkte).bonus <= daten.maxWaffenbonus),
  );
  const ruestungen = RUESTUNGEN.filter(
    (r) => !r.mitgebracht && r.ruestungsschutz <= daten.maxRuestungsschutz && (!r.nurKrieger || typ === "krieger"),
  );

  const kleidung = RUESTUNGEN.find((r) => r.mitgebracht);

  const waehleTyp = (t: Heldentyp) => {
    setTyp(t);
    setWaffe("");
    setRuestung("");
  };

  return (
    <form
      className="karte erschaffung"
      onSubmit={(e) => {
        e.preventDefault();
        if (!fertig) return;
        anlegen({
          name,
          heldentyp: typ,
          wuerfe: Object.fromEntries(EIGENSCHAFTEN.map((k) => [k, w6(wuerfe[k])!])) as Record<Eigenschaft, number>,
          startkapitalWurf: w6(geld)!,
          waffe: waffe || undefined,
          ruestung: ruestung || undefined,
          schild,
        });
      }}
    >
      <h2>Willkommen, {spielerName}</h2>
      <p className="leise">Erschaffe deinen Helden. Würfle mit einem echten W6 und trage die Augen ein, oder tippe auf den Würfel. Würfelst du ein Feld damit ein zweites Mal, sind alle anderen Würfe wieder offen.</p>
      {abbrechen && <p>Dein bisheriger Held bleibt, bis du unten den neuen erschaffst.</p>}

      <label>
        Name des Helden
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
      </label>
      <button type="button" onClick={() => setName(schlageNamenVor(typ, name))}>
        Namen vorschlagen
      </button>

      <fieldset>
        <legend>Eigenschaften: je ein W6, dazu kommen 7</legend>
        {EIGENSCHAFTEN.map((e) => (
          <label key={e} className="zeile">
            <span>{EIGENSCHAFT_NAMEN[e]}</span>
            <input
              className="wuerfel"
              inputMode="numeric"
              placeholder="W6"
              value={wuerfe[e]}
              onChange={(ev) => setWuerfe({ ...wuerfe, [e]: ev.target.value.replace(/[^1-6]/g, "").slice(-1) })}
            />
            <W6Knopf fuer={EIGENSCHAFT_NAMEN[e]} wuerfeln={() => wuerfle(e)} />
            <b className="wert">{w6(wuerfe[e]) !== undefined ? werte[e] : "–"}</b>
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>Heldentyp</legend>
        <div className="auswahl">
          {HELDENTYPEN.map((t) => (
            <button type="button" key={t} disabled={!moeglich(t)} className={t === typ ? "aktiv" : ""} onClick={() => waehleTyp(t)}>
              {TYP_NAMEN[t]}
            </button>
          ))}
        </div>
        <p className="leise">
          Lebensenergie {daten.lebensenergie}
          {daten.astralenergie ? `, Astralenergie ${daten.astralenergie}` : ""}, Attacke {daten.attacke}, Parade {daten.parade}.{" "}
          {Object.entries(daten.voraussetzungen)
            .map(([e, min]) => `${EIGENSCHAFT_NAMEN[e as Eigenschaft]} mindestens ${min}`)
            .join(", ")}
          {daten.hinweis ? ` ${daten.hinweis}` : ""}
        </p>
      </fieldset>

      <fieldset>
        <legend>Ausrüstung</legend>
        <label className="zeile">
          <span>Startkapital: W6</span>
          <input
            className="wuerfel"
            inputMode="numeric"
            placeholder="W6"
            value={geld}
            onChange={(e) => setGeld(e.target.value.replace(/[^1-6]/g, "").slice(-1))}
          />
          <W6Knopf fuer="Startkapital" wuerfeln={() => wuerfle("geld")} />
          <b className="wert">{kapital ?? "–"}</b>
        </label>
        <label>
          Waffe{typ === "magier" ? " (den Zauberstab hat jeder Magier ohnehin)" : ""}
          <select value={waffe} onChange={(e) => setWaffe(e.target.value)}>
            <option value="">keine</option>
            {waffen.map((w) => (
              <option key={w.name} value={w.name}>
                {w.name} · {w.trefferpunkte} · {preis(w.preis)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Rüstung
          <select value={ruestung} onChange={(e) => setRuestung(e.target.value)}>
            <option value="">{kleidung ? `${kleidung.name} · Schutz ${kleidung.ruestungsschutz} · mitgebracht` : "keine"}</option>
            {ruestungen.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name} · Schutz {r.ruestungsschutz} · {preis(r.preis)}
              </option>
            ))}
          </select>
        </label>
        <label className="haken">
          <input type="checkbox" checked={schild} onChange={(e) => setSchild(e.target.checked)} />
          Schild · Schutz +{SCHILD.ruestungsschutzBonus} · {preis(SCHILD.preis)}
        </label>
        <p className="leise">
          Preise in Silbertalern zieht der Server ab. Wie viele Silbertaler ein Dukaten ist, steht nicht im Regelbuch 1: Solche
          Preise rechnet ihr am Tisch selbst.
        </p>
      </fieldset>

      <button className="haupt" disabled={!fertig}>
        Held erschaffen
      </button>
      {abbrechen && (
        <button type="button" onClick={abbrechen}>
          Bisherigen Helden behalten
        </button>
      )}
    </form>
  );
}
