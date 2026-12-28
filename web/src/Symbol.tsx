import type { Poolwuerfel, Symbolbogen as Bogen } from "../../src/regeln/symbolheld.js";
import type { Kampflage, OffeneAnforderung, SpielerSicht } from "../../src/spiel/spiel.js";
import { gibTonFrei, wuerfelklang } from "./klang.js";

/** Farben der Würfel, nach dem Feld `farbe` der Regeldaten. Unbekanntes bleibt grau. */
const FARBEN: Record<string, string> = {
  gruen: "#4f9a4a",
  gelb: "#e3c22f",
  blau: "#6fb4dc",
  violett: "#7d55a8",
  rot: "#c23b32",
  schwarz: "#1a1a1a",
  weiss: "#efefef",
};

/** Ein Pool als Reihe farbiger Würfel; die Namen stehen für Vorleser und Farbenblinde darunter. */
export function Poolanzeige({ wuerfel }: { wuerfel: Poolwuerfel[] }) {
  if (!wuerfel.length) return <span className="leise">keine Würfel</span>;
  return (
    <span className="pool" aria-label={wuerfel.map((w) => `${w.anzahl} ${w.name}`).join(", ")}>
      {wuerfel.flatMap((w) =>
        Array.from({ length: w.anzahl }, (_, i) => (
          <i key={`${w.name}-${i}`} className="symbolwuerfel" title={w.name} style={{ background: FARBEN[w.farbe ?? ""] ?? "#888" }} />
        )),
      )}
    </span>
  );
}

/** Würfelkarte einer Probe mit Symbolwürfeln: Eintippen lässt sich nichts, der Server würfelt. */
export function Symbolkarte({ a, wuerfeln }: { a: OffeneAnforderung; wuerfeln: () => void }) {
  const s = a.symbol!;
  return (
    <div className="karte wurf">
      <p>
        <b>Du bist dran.</b> {a.text}
      </p>
      <div className="zeile">
        <span>
          <Poolanzeige wuerfel={s.wuerfel} />
          <br />
          <small className="leise">
            {s.wuerfel.map((w) => `${w.anzahl} ${w.name}`).join(", ")} · {s.aussicht}
          </small>
        </span>
        <button
          className="haupt"
          autoFocus
          onClick={() => {
            gibTonFrei();
            wuerfelklang();
            wuerfeln();
          }}
        >
          🎲 Würfeln
        </button>
      </div>
    </div>
  );
}

/** Vor dem Spielbeginn: einen der fertigen Helden nehmen. */
export function Heldenwahl({ sicht, waehlen }: { sicht: SpielerSicht; waehlen: (heldId: string) => void }) {
  const meiner = sicht.figur?.symbol?.held.id;
  return (
    <section className="karte">
      <h2>{meiner ? "Dein Held" : `Willkommen, ${sicht.spieler.name}`}</h2>
      <p className="leise">{meiner ? "Bis zum Spielbeginn kannst du noch tauschen." : "Such dir einen Helden aus. Jeden gibt es nur einmal."}</p>
      <div className="heldenwahl">
        {(sicht.heldenwahl ?? []).map((h) => {
          const vergeben = h.spieler !== undefined && h.id !== meiner;
          return (
            <button key={h.id} className={h.id === meiner ? "aktiv" : ""} disabled={vergeben || h.id === meiner} onClick={() => waehlen(h.id)}>
              <b>{h.name}</b>
              <small>
                {h.spezies} · {h.laufbahn}
                {vergeben ? ` · spielt ${h.spieler}` : ""}
              </small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Limit({ name, topf }: { name: string; topf: { aktuell: number; max: number } }) {
  const anteil = Math.max(0, Math.min(1, topf.aktuell / topf.max));
  return (
    <div className="balken">
      <div className="zeile">
        <span>{name}</span>
        <b>
          {topf.aktuell} / {topf.max}
        </b>
      </div>
      <div className="spur">
        <div className={anteil >= 0.75 ? "fuellung knapp" : "fuellung"} style={{ width: `${anteil * 100}%` }} />
      </div>
    </div>
  );
}

/** Heldenbogen mit Symbolwürfeln: zu jeder Fertigkeit die Würfel, die der Held dafür wirft. */
export function Symbolbogen({ name, bogen }: { name: string; bogen: Bogen }) {
  const liste = (kampf: boolean) =>
    bogen.fertigkeiten
      .filter((f) => f.kampf === kampf)
      .sort((a, b) => a.name.localeCompare(b.name, "de"))
      .map((f) => (
        <li key={f.id} className={f.rang ? "geuebt" : ""}>
          <span>
            {f.name} <small className="leise">{f.eigenschaft}</small>
          </span>
          <Poolanzeige wuerfel={f.wuerfel} />
        </li>
      ));
  return (
    <section className="bogen">
      <div className="karte">
        <h2>{name}</h2>
        <p className="leise">
          {bogen.spezies} · {bogen.laufbahn} · Absorption {bogen.absorption}
        </p>
        <Limit name="Wunden" topf={bogen.wunden} />
        <Limit name="Erschöpfung" topf={bogen.erschoepfung} />
        {bogen.kritisch > 0 && (
          <p>
            <b>Kritische Verletzungen: {bogen.kritisch}</b>
          </p>
        )}
        <p className="leise">Steigt eines von beiden über sein Limit, bist du außer Gefecht.</p>
      </div>
      <div className="karte raster">
        {bogen.eigenschaften.map((e) => (
          <div key={e.name} className="wertfeld">
            <b>{e.wert}</b>
            <span>{e.name}</span>
          </div>
        ))}
      </div>
      <div className="karte">
        <h3>Fertigkeiten</h3>
        <ul className="fertigkeiten">{liste(false)}</ul>
        <h3>Kampf</h3>
        <ul className="fertigkeiten">{liste(true)}</ul>
      </div>
      {bogen.besonderheiten.length > 0 && (
        <div className="karte">
          <h3>Besonderheiten</h3>
          {bogen.besonderheiten.map((b) => (
            <p key={b.name}>
              <b>{b.name}.</b> {b.text}
            </p>
          ))}
        </div>
      )}
      <div className="karte">
        <h3>Waffen</h3>
        <ul>
          {bogen.waffen.map((w) => (
            <li key={w.name}>
              {w.anzahl !== undefined ? `${w.anzahl} × ` : ""}
              {w.name}: Schaden {w.schaden}
              {w.betaeubung ? " (Betäubung)" : ""}, Reichweite {w.reichweite}
              {w.kritisch !== undefined ? `, kritisch ab ${w.kritisch}` : ""}
              {w.eigenschaften?.length ? `, ${w.eigenschaften.join(", ")}` : ""}
            </li>
          ))}
        </ul>
        <h3>Ausrüstung</h3>
        <ul>
          {bogen.ausruestung.map((g) => (
            <li key={g.name}>
              {g.anzahl > 1 ? `${g.anzahl} × ` : ""}
              {g.name}
              {g.notiz ? <small className="leise"> {g.notiz}</small> : null}
            </li>
          ))}
          <li>{bogen.credits} Credits</li>
        </ul>
      </div>
    </section>
  );
}

/** Im Kampf: wie weit die Gegner vom eigenen Helden weg sind und welche Waffe so weit reicht. */
export function Kampflagekarte({ lage }: { lage: Kampflage }) {
  const stehen = lage.gegner.filter((g) => !g.besiegt);
  return (
    <div className="karte kampflage">
      <p>
        <b>Kampf, Runde {lage.runde}.</b> {lage.dran ? "Du kannst in dieser Runde noch handeln." : "Dein Zug in dieser Runde ist gemacht oder angesagt."}
        {lage.deckung ? " Du bist in Deckung." : ""}
      </p>
      <ul className="fertigkeiten">
        {stehen.map((g) => (
          <li key={g.name}>
            <span>
              {g.name}
              {g.deckung ? <small className="leise"> in Deckung</small> : null}
            </span>
            <span>{g.entfernung}</span>
          </li>
        ))}
      </ul>
      <p className="leise">
        {lage.waffen.map((w) => `${w.name} bis ${w.reichweite}`).join(" · ")}
        <br />
        Je Zug eine Aktion und ein Manöver: bewegen, zielen, Deckung, Heilmittel.
      </p>
    </div>
  );
}

/** Eigene Zeichen für die Symbole, bewusst schlicht; was sie heißen, steht in der Zeile darunter. */
const ZEICHEN: Record<string, { zeichen: string; name: string }> = {
  erfolg: { zeichen: "✹", name: "Erfolg" },
  fehlschlag: { zeichen: "✕", name: "Fehlschlag" },
  vorteil: { zeichen: "▲", name: "Vorteil" },
  bedrohung: { zeichen: "▼", name: "Bedrohung" },
  triumph: { zeichen: "★", name: "Triumph" },
  verzweiflung: { zeichen: "☠", name: "Verzweiflung" },
  hell: { zeichen: "○", name: "hell" },
  dunkel: { zeichen: "●", name: "dunkel" },
};
const HELLE_WUERFEL = new Set(["gelb", "weiss", "blau"]);

/** Die geworfenen Würfel eines Wurfs: je Würfel ein Feld in seiner Farbe mit dem, was oben liegt. */
export function Wurfbild({ wuerfel }: { wuerfel: { name: string; farbe?: string; symbole: string[] }[] }) {
  const vorhanden = [...new Set(wuerfel.flatMap((w) => w.symbole))].filter((x) => ZEICHEN[x]);
  return (
    <>
      <span className="wurfbild">
        {wuerfel.map((w, i) => (
          <i
            key={i}
            className={`${HELLE_WUERFEL.has(w.farbe ?? "") ? "hell" : ""}${w.symbole.length ? "" : " leer"}`}
            title={`${w.name}: ${w.symbole.map((x) => ZEICHEN[x]?.name ?? x).join(", ") || "nichts"}`}
            style={{ background: FARBEN[w.farbe ?? ""] ?? "#888" }}
          >
            {w.symbole.map((x) => ZEICHEN[x]?.zeichen ?? "?").join("")}
          </i>
        ))}
      </span>
      {vorhanden.length > 0 && <small className="wurflegende">{vorhanden.map((x) => `${ZEICHEN[x]!.zeichen} ${ZEICHEN[x]!.name}`).join(" · ")}</small>}
    </>
  );
}
