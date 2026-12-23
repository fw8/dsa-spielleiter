import { useState } from "react";
import { EIGENSCHAFTEN, HELDENTYPEN, type Eigenschaft, type Heldentyp } from "../../src/modell.js";
import { erfuelltVoraussetzungen } from "../../src/regeln/helden.js";
import { regelwerk, type Preis } from "../../src/regeln/regelwerk.js";
import { parseWurf } from "../../src/regeln/wuerfel.js";
import type { HeldEingabe } from "../../src/spiel/heldenerschaffung.js";
import { EIGENSCHAFT_NAMEN, TYP_NAMEN } from "./namen.js";

const preis = (p?: Preis) =>
  p ? `${p.betrag} ${{ heller: "Heller", silbertaler: "Silbertaler", dukaten: "Dukaten" }[p.einheit]}` : "gratis";
const w6 = (v: string) => (/^[1-6]$/.test(v) ? Number(v) : undefined);

/** Der Spieler würfelt am Tisch und trägt die Augen ein; gerechnet wird wie auf dem Server. */
export function Erschaffung({ spielerName, anlegen }: { spielerName: string; anlegen: (e: HeldEingabe) => void }) {
  const [name, setName] = useState("");
  const [wuerfe, setWuerfe] = useState<Record<Eigenschaft, string>>({
    mut: "",
    klugheit: "",
    charisma: "",
    geschicklichkeit: "",
    koerperkraft: "",
  });
  const [geld, setGeld] = useState("");
  const [typ, setTyp] = useState<Heldentyp>("abenteurer");
  const [waffe, setWaffe] = useState("");
  const [ruestung, setRuestung] = useState("");
  const [schild, setSchild] = useState(false);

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
    (r) => r.ruestungsschutz <= daten.maxRuestungsschutz && (!r.nurKrieger || typ === "krieger"),
  );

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
      <p className="leise">Erschaffe deinen Helden. Würfle mit einem echten W6 und trage die Augen ein.</p>

      <label>
        Name des Helden
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
      </label>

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
            <option value="">keine</option>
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
    </form>
  );
}
