import { useEffect, useRef, useState } from "react";
import { Plan } from "./Plan.js";
import { EIGENSCHAFTEN, type Ereignis, type Figur, type Heldentyp } from "../../src/modell.js";
import type { GruppenEintrag, LeitungSicht, OffeneAnforderung, Sicht, SpielerSicht } from "../../src/spiel/spiel.js";
import { waffenwerte } from "../../src/regeln/waffen.js";
import type { Schlusstafel } from "../../src/spiel/schluss.js";
import { parseWurf, wurfBereich } from "../../src/regeln/wuerfel.js";
import { bogenhinweise } from "../../src/regeln/bogen.js";
import { KILO_JE_UNZE, lastfolgen, type Last } from "../../src/regeln/last.js";
import type { Markt } from "../../src/regeln/markt.js";
import { zauberVon } from "../../src/regeln/regelwerk.js";
import { Erschaffung } from "./Erschaffung.js";
import { FOLGEN, Schnellwahl } from "./Schnellwahl.js";
import { Steigerung } from "./Steigerung.js";
import { EIGENSCHAFT_NAMEN, TYP_NAMEN, ZUSTAND_NAMEN } from "./namen.js";
import { Buehne } from "./Buehne.js";
import { gibTonFrei, wuerfelklang } from "./klang.js";
import { Heldenwahl, Kampflagekarte, Symbolbogen, Symbolkarte, Wurfbild } from "./Symbol.js";
import { useVerbindung, type Verbindung } from "./verbindung.js";
import { useEigenerTon, useMusik, useVorlesen } from "./vorlesen.js";

export function App() {
  const v = useVerbindung();
  const titel = fenstertitel(v.sicht);
  useEffect(() => {
    document.title = titel;
  }, [titel]);
  // Die Gestaltung des Abenteuers gilt der ganzen Seite: Das Stylesheet hängt Farben und Schrift an dieses Merkmal.
  const gestaltung = v.sicht?.gestaltung;
  useEffect(() => {
    const wurzel = document.documentElement;
    if (gestaltung) wurzel.dataset.gestaltung = gestaltung;
    else delete wurzel.dataset.gestaltung;
    const grund = getComputedStyle(wurzel).getPropertyValue("--grund").trim();
    if (grund) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", grund);
  }, [gestaltung]);
  if (v.abgewiesen) return <Hinweisseite text="Dieser Link ist nicht gültig. Bitte die Leitung um deinen persönlichen Link." />;
  if (!v.sicht) return <Hinweisseite text="Verbinde mit dem Spielserver …" />;
  return (
    <>
      {v.sicht.rolle === "spieler" && <SpielerAnsicht v={v} sicht={v.sicht} />}
      {v.sicht.rolle === "tisch" && <Buehne v={v} sicht={v.sicht} />}
      {v.sicht.rolle === "leitung" && <LeitungAnsicht v={v} sicht={v.sicht} />}
      {!v.verbunden && <div className="band">Verbindung unterbrochen, verbinde neu …</div>}
      {v.meldung && (
        <div className={`meldung ${v.meldung.art}`} role="alert">
          <span>{v.meldung.text}</span>
          <button onClick={v.schliesseMeldung}>Ok</button>
        </div>
      )}
    </>
  );
}

/** Titel des Browserfensters: Damit man Leitung, Bühne und die Spieler in Reitern und Fenstern auseinanderhält. */
function fenstertitel(sicht: Sicht | undefined): string {
  if (!sicht) return "Das Schwarze Auge";
  if (sicht.rolle === "leitung") return "DSA Leitung";
  if (sicht.rolle === "tisch") return "DSA Bühne";
  return `DSA ${sicht.figur?.name ?? sicht.spieler.name}`;
}

/** Solange eine Bühne mit Ton zuhört, lässt sich jede Erzählung dort noch einmal vorlesen. */
const nochmal = (v: Verbindung, sicht: Sicht) => (sicht.sprachausgabe === "an" ? (ereignisId: number) => v.sende({ typ: "nochmal_vorlesen", ereignisId }) : undefined);

const Hinweisseite = ({ text }: { text: string }) => <main className="hinweisseite">{text}</main>;

// ------------------------------------------------------------------ Spieler

function SpielerAnsicht({ v, sicht }: { v: Verbindung; sicht: SpielerSicht }) {
  const [reiter, setReiter] = useState<"geschehen" | "held" | "karte" | "buehne">("geschehen");
  const [ganzeKarte, setGanzeKarte] = useState(false);
  const [text, setText] = useState("");
  const eingabe = useRef<HTMLTextAreaElement>(null);
  const bildschau = useBildschau();
  // Wer nicht am Tisch sitzt, hört Meister und Musik am eigenen Gerät.
  const [eigenerTon, setEigenerTon] = useEigenerTon();
  const vorlesen = useVorlesen(v, eigenerTon);
  useMusik(sicht.musik, vorlesen.spricht, eigenerTon);
  const mitTon = (!!sicht.sprachausgabe && sicht.sprachausgabe !== "aus") || !!sicht.musik;
  const figur = sicht.figur;
  // Der alte Held beim Öffnen des Formulars: Es bleibt offen, bis der Server einen neuen geliefert hat.
  const [ersetze, setErsetze] = useState<string>();
  const wuerfeltNeu = sicht.phase === "vorbereitung" && ersetze !== undefined && ersetze === JSON.stringify(figur);

  // Abenteuer mit fertigen Helden: wählen statt erschaffen, bis zum Spielbeginn auch tauschen.
  if (sicht.heldenwahl && (!figur || sicht.phase === "vorbereitung")) {
    return (
      <main className="spieler">
        <Heldenwahl sicht={sicht} waehlen={(heldId) => v.sende({ typ: "held_waehlen", heldId })} />
        {sicht.symbolbogen && figur && <Symbolbogen name={figur.name} bogen={sicht.symbolbogen} />}
      </main>
    );
  }
  if (!figur || wuerfeltNeu) {
    return (
      <main className="spieler">
        <Erschaffung spielerName={sicht.spieler.name} anlegen={(eingabe) => v.sende({ typ: "held_erschaffen", eingabe })} abbrechen={wuerfeltNeu ? () => setErsetze(undefined) : undefined} />
      </main>
    );
  }
  const abschicken = (fuerAlle = false) => {
    if (!text.trim()) return;
    v.sende({ typ: "aktion", text, fuerAlle });
    setText("");
  };
  const meine = sicht.reaktionen.find((x) => x.figurId === figur.id)?.art;
  // Der Reiter "Bühne" lohnt nur, wenn dort etwas zu stellen ist.
  const mitBuehne = sicht.phase === "spiel" || mitTon;

  return (
    <main className="spieler">
      <header className="kopf">
        <div>
          <b>{figur.name}</b>
          <span className="leise"> · {sicht.szene?.titel ?? sicht.abenteuer}</span>
        </div>
        <nav className="reiter">
          <button className={reiter === "geschehen" ? "aktiv" : ""} onClick={() => setReiter("geschehen")}>
            Geschehen
          </button>
          <button className={reiter === "held" ? "aktiv" : ""} onClick={() => setReiter("held")}>
            Held
          </button>
          {sicht.karte && (
            <button className={reiter === "karte" ? "aktiv" : ""} onClick={() => setReiter("karte")}>
              Karte
            </button>
          )}
          {mitBuehne && (
            <button className={reiter === "buehne" ? "aktiv" : ""} title="Was für die ganze Runde und die Bühne gilt" onClick={() => setReiter("buehne")}>
              Bühne
            </button>
          )}
        </nav>
        {/* Die Werte, die man im Spiel ständig braucht, bleiben immer im Blick. */}
        <div className="leiste" aria-label="Wichtigste Werte">
          {sicht.symbolbogen ? (
            <>
              <Kurzwert name="Wunden" wert={`${sicht.symbolbogen.wunden.aktuell}/${sicht.symbolbogen.wunden.max}`} />
              <Kurzwert name="Erschöpfung" wert={`${sicht.symbolbogen.erschoepfung.aktuell}/${sicht.symbolbogen.erschoepfung.max}`} />
              <Kurzwert name="Absorption" wert={sicht.symbolbogen.absorption} />
            </>
          ) : (
            <>
          <Kurzwert name="LE" wert={`${figur.lebensenergie.aktuell}/${figur.lebensenergie.max}`} farbe={lebensfarbe(figur.lebensenergie)} />
          {figur.astralenergie && <Kurzwert name="AE" wert={`${figur.astralenergie.aktuell}/${figur.astralenergie.max}`} />}
          <Kurzwert name="AT" wert={figur.attacke} />
          <Kurzwert name="PA" wert={figur.parade} />
          <Kurzwert name="RS" wert={figur.ruestungsschutz} />
          <span className="kurzwaffe">
            {figur.waffen.length ? figur.waffen.map((w) => `${w.name} ${waffenwerte(w)}`).join(" · ") : "unbewaffnet"}
          </span>
            </>
          )}
        </div>
      </header>

      {reiter === "buehne" && mitBuehne ? (
        /* Was früher am gemeinsamen Bildschirm umzustellen war; die Bühne selbst hat keine Knöpfe. */
        <div className="karte buehnenwahl">
          {sicht.phase === "spiel" && (
            <>
              <h3>Der Meister</h3>
              {sicht.abwarten && (
                <>
                  <p className="leise">Er antwortet, sobald jeder angesagt hat oder abwartet.</p>
                  <Wartestand v={v} sicht={sicht} />
                  <button disabled={v.beschaeftigt || sicht.reaktionen.length === 0} onClick={() => v.sende({ typ: "nicht_warten" })}>
                    Weiter, ohne zu warten
                  </button>
                </>
              )}
              <div className="zeile">
                <span>Kampf erzählen</span>
                <div className="stufen" role="group" aria-label="Erzählstufe im Kampf" title="Wie ausführlich der Meister Kampfrunden erzählt">
                  {(["knapp", "normal", "episch"] as const).map((stil) => (
                    <button key={stil} className={sicht.kampfstil === stil ? "aktiv" : ""} aria-pressed={sicht.kampfstil === stil} onClick={() => v.sende({ typ: "kampfstil", stil })}>
                      {stil}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <h3>Kurz weg?</h3>
          <p className="leise">Auf Autopilot spielt eine KI {figur.name} zurückhaltend in deinem Sinn weiter und würfelt für dich, bis du wieder da bist.</p>
          <button className={sicht.autopilot ? "aktiv" : ""} aria-pressed={sicht.autopilot} onClick={() => v.sende({ typ: "autopilot", an: !sicht.autopilot })}>
            {sicht.autopilot ? "Autopilot ausschalten" : "Autopilot einschalten"}
          </button>
          {sicht.musik && (
            <>
              <h3>Musik</h3>
              <div className="zeile">
                <span>Lautstärke für alle</span>
                <div className="stufen" role="group" aria-label="Lautstärke der Hintergrundmusik, auf der Bühne und an jedem Gerät mit Ton">
                  {(["aus", "leise", "normal"] as const).map((stufe) => (
                    <button key={stufe} className={sicht.musik?.stufe === stufe ? "aktiv" : ""} aria-pressed={sicht.musik?.stufe === stufe} onClick={() => v.sende({ typ: "musik", stufe })}>
                      {stufe}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {mitTon && (
            <>
              <h3>Nicht am Tisch?</h3>
              <p className="leise">Dann spielt dieses Gerät die Stimme des Meisters und die Musik selbst. Am Tisch mit Bühne besser aus lassen, sonst hallt es.</p>
              <button className={eigenerTon ? "aktiv" : ""} aria-pressed={eigenerTon} onClick={() => setEigenerTon(!eigenerTon)}>
                {eigenerTon ? "Ton an diesem Gerät ausschalten" : "Ton an diesem Gerät einschalten"}
              </button>
              {eigenerTon && !vorlesen.frei && <p className="leise">Der Browser hält den Ton noch zurück: einmal irgendwo tippen.</p>}
            </>
          )}
          {sicht.sprachausgabe === "an" && <p className="leise">Noch einmal hören: „▶ vorlesen“ an der Erzählung unter „Geschehen“.</p>}
        </div>
      ) : reiter === "held" ? (
        <>
          {sicht.symbolbogen ? <Symbolbogen name={figur.name} bogen={sicht.symbolbogen} /> : <Heldenbogen figur={figur} last={sicht.last} />}
          <Handzettelkarte sicht={sicht} beiBild={bildschau.zeige} />
          {bildschau.schau}
        </>
      ) : reiter === "karte" && sicht.karte ? (
        <div className="karte">
          <Plan
            karte={sicht.karte}
            ausschnitt={ganzeKarte ? "alles" : "szene"}
            eigener={figur.id}
            beweglich={sicht.karte.steine.some((s) => s.id === figur.id) ? [figur.id] : []}
            beiZug={(_, x, y) => v.sende({ typ: "bewegen", x, y })}
          />
          <div className="zeile">
            <span className="leise">Tippe auf ein Feld, um {figur.name} dorthin zu stellen.</span>
            <button onClick={() => setGanzeKarte(!ganzeKarte)}>{ganzeKarte ? "Nur dieser Raum" : "Ganze Karte"}</button>
          </div>
        </div>
      ) : (
        <>
          {sicht.phase === "vorbereitung" && (
            <div className="karte">
              <p className="leise">Dein Held steht bereit. Das Abenteuer beginnt, sobald die Leitung es startet.</p>
              <button
                onClick={() => {
                  if (confirm(`${figur.name} durch einen neu gewürfelten Helden ersetzen?`)) setErsetze(JSON.stringify(figur));
                }}
              >
                Held neu auswürfeln
              </button>
            </div>
          )}
          {sicht.markt && <Marktstand markt={sicht.markt} silbertaler={figur.silbertaler} handeln={(was, name) => v.sende({ typ: "handeln", was, name })} />}
          <Protokoll v={v} ich={sicht.spieler.id} vorlesen={nochmal(v, sicht)} bilder={sicht.bilder?.szenen} zettel={sicht.handzettel} beiBild={bildschau.zeige} schluss={sicht.schluss && <Schluss tafel={sicht.schluss} titel={sicht.abenteuer} eigener={figur.id} />} />
          {bildschau.schau}
        </>
      )}

      {/* Unten angeheftet, direkt über der Eingabe: so ist der Wurf ohne Scrollen erreichbar. */}
      <div className="fuss">
        {/* Ein offener Stufenanstieg bleibt hier stehen, bis er eingetragen ist, auch nach dem Abschluss. */}
        <Steigerung figur={figur} sende={v.sende} />
        {sicht.autopilot && (
          <div className="karte autopilot" role="status">
            <span>
              <b>Autopilot</b> spielt {figur.name} für dich.
            </span>
            <button className="haupt" onClick={() => v.sende({ typ: "autopilot", an: false })}>
              Ich bin wieder da
            </button>
          </div>
        )}
        {sicht.kampflage && reiter === "geschehen" && <Kampflagekarte lage={sicht.kampflage} />}
        {!sicht.autopilot && sicht.anforderungen.map((a) =>
          a.symbol ? (
            <Symbolkarte key={a.id} a={a} wuerfeln={() => v.sende({ typ: "wuerfle_fuer_mich", anforderungId: a.id })} />
          ) : a.kampf ? (
            <Kampfkarte key={a.id} a={a} wuerfeln={() => v.sende({ typ: "wuerfle_fuer_mich", anforderungId: a.id })} eintragen={(w) => v.sende({ typ: "kampfwurf", anforderungId: a.id, ...w })} />
          ) : (
            <Wurfkarte key={`${a.id}-${a.wuerfel}`} a={a} wuerfeln={() => v.sende({ typ: "wuerfle_fuer_mich", anforderungId: a.id })} eintragen={(ergebnis) => v.sende({ typ: "wurf", anforderungId: a.id, ergebnis })} />
          ),
        )}
        {reiter === "geschehen" && <Wartestand v={v} sicht={sicht} />}
        {reiter === "geschehen" && sicht.phase === "spiel" && !sicht.autopilot && (
          <form
            className="eingabe"
            onSubmit={(e) => {
              e.preventDefault();
              abschicken();
            }}
          >
            <Schnellwahl
              sicht={sicht}
              figur={figur}
              letzteAnsage={v.ereignisse.findLast((e) => e.art === "aktion" && e.spielerId === sicht.spieler.id && e.text !== FOLGEN)}
              gesperrt={v.beschaeftigt || (sicht.abwarten && meine !== "offen")}
              fuelle={(ansage) => {
                setText((alt) => (alt.trim() ? `${alt.trim()} ${ansage} ` : `${ansage} `));
                eingabe.current?.focus();
              }}
              sende={(ansage) => v.sende({ typ: "aktion", text: ansage })}
            />
            <textarea
              ref={eingabe}
              rows={2}
              value={text}
              placeholder={`Was tut ${figur.name}?`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  abschicken();
                }
              }}
            />
            <div className="eingabeknoepfe">
              <button className="haupt" disabled={!text.trim()}>
                Senden
              </button>
              {sicht.abwarten && (
                <>
                  <button type="button" disabled={!text.trim()} title="Gilt für die ganze Gruppe, der Meister antwortet sofort" onClick={() => abschicken(true)}>
                    Für alle senden
                  </button>
                  <button type="button" disabled={meine !== "offen" || v.beschaeftigt} onClick={() => v.sende({ typ: "keine_reaktion" })}>
                    Abwarten
                  </button>
                </>
              )}
            </div>
          </form>
        )}
      </div>
    </main>
  );
}

/** Zeigt, wer schon reagiert hat und auf wen der Meister noch wartet. */
function Wartestand({ v, sicht }: { v: Verbindung; sicht: Sicht }) {
  if (!sicht.reaktionen.length || v.beschaeftigt) return null;
  return (
    <ul className="wartestand" aria-label="Wer schon reagiert hat">
      {sicht.reaktionen.map((x) => (
        <li key={x.figurId} className={x.art} aria-label={`${x.name}: ${{ offen: "überlegt noch", gesagt: "hat angesagt", keine: "wartet ab" }[x.art]}`}>
          {{ offen: "…", gesagt: "✓", keine: "–" }[x.art]} {x.name}
        </li>
      ))}
    </ul>
  );
}

/** Lässt den Server würfeln. Das Ergebnis zählt sofort, ein zweiter Versuch ist nicht möglich. */
function Wuerfelknopf({ wuerfeln }: { wuerfeln: () => void }) {
  return (
    <button type="button" className="wuerfelknopf" title="Für mich würfeln, das Ergebnis zählt sofort" aria-label="Für mich würfeln, das Ergebnis zählt sofort"
      onClick={() => {
        gibTonFrei();
        wuerfelklang();
        wuerfeln();
      }}
    >
      🎲
    </button>
  );
}

/** Würfelkarte für eine ganze Kampfrunde: alle Würfel auf einmal, nur die Augen. */
/** Vor dem Aufbruch kaufen und verkaufen; Gesperrtes bleibt sichtbar, damit klar ist, warum. */
function Marktstand({ markt, silbertaler, handeln }: { markt: Markt; silbertaler: number; handeln: (was: "kaufen" | "verkaufen", name: string) => void }) {
  const gruppen = [
    ["Schießen und Werfen", ["fernwaffe", "munition"]],
    ["Waffen", ["waffe"]],
    ["Rüstung", ["ruestung"]],
  ] as const;
  return (
    <div className="karte">
      <h3>Markt</h3>
      <p className="leise">Vor dem Aufbruch kannst du einkaufen. Du hast {silbertaler} Silbertaler.</p>
      {gruppen.map(([titel, arten]) => {
        const waren = markt.waren.filter((w) => (arten as readonly string[]).includes(w.art));
        return waren.length ? (
          <details key={titel} open={titel === "Schießen und Werfen"}>
            <summary>{titel}</summary>
            {waren.map((w) => (
              <div key={w.name} className="zeile ware">
                <span>
                  {w.name} <span className="leise">{w.werte}{w.gesperrt ? ` · ${w.gesperrt}` : ""}</span>
                </span>
                <button disabled={!!w.gesperrt} onClick={() => handeln("kaufen", w.name)}>Für {w.preis} kaufen</button>
              </div>
            ))}
          </details>
        ) : null;
      })}
      {markt.ankauf.length > 0 && (
        <details open>
          <summary>Verkaufen (halber Preis)</summary>
          {markt.ankauf.map((a) => (
            <div key={a.name} className="zeile ware">
              <span>{a.name}</span>
              <button onClick={() => confirm(`${a.name} für ${a.preis} Silbertaler verkaufen?`) && handeln("verkaufen", a.name)}>Für {a.preis} verkaufen</button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function Kampfkarte({ a, eintragen, wuerfeln }: { a: OffeneAnforderung; wuerfeln: () => void; eintragen: (w: { attacke?: number; parade?: number; trefferpunkte?: number }) => void }) {
  const k = a.kampf!;
  const tp = k.trefferpunkte ? parseWurf(k.trefferpunkte) : undefined;
  const felder = [
    k.attacke && { name: "attacke" as const, titel: k.schuss ? "Schuss" : "Attacke", hinweis: "W20", max: 20, min: 1 },
    k.parade && { name: "parade" as const, titel: "Parade", hinweis: "W20", max: 20, min: 1 },
    tp && {
      name: "trefferpunkte" as const,
      titel: "Schaden",
      hinweis: `${tp.anzahl > 1 ? tp.anzahl : ""}W${tp.seiten}`,
      min: tp.anzahl,
      max: tp.anzahl * tp.seiten,
    },
  ].filter((f) => !!f);
  const [werte, setWerte] = useState<Record<string, string>>({});
  const zahl = (n: string) => Number(werte[n]);
  const gueltig = felder.every((f) => werte[f.name] && zahl(f.name) >= f.min && zahl(f.name) <= f.max);
  return (
    <form
      className="karte wurf"
      onSubmit={(e) => {
        e.preventDefault();
        if (gueltig) eintragen(Object.fromEntries(felder.map((f) => [f.name, zahl(f.name)])));
      }}
    >
      <p>
        <b>Kampfrunde.</b> {k.ziel ? `Ziel: ${k.ziel}. ` : ""}Würfle alles auf einmal{k.waffe ? ` (${k.waffe})` : ""}.
      </p>
      {k.hinweise?.map((h) => <p key={h}>{h}</p>)}
      <div className="zeile kampfwuerfe">
        {felder.map((f, i) => (
          <label key={f.name}>
            {f.titel} <small>{f.hinweis}</small>
            <input
              className="wuerfel gross"
              inputMode="numeric"
              autoFocus={i === 0}
              placeholder={`${f.min}–${f.max}`}
              value={werte[f.name] ?? ""}
              onChange={(e) => setWerte({ ...werte, [f.name]: e.target.value.replace(/\D/g, "").slice(0, 2) })}
            />
          </label>
        ))}
        <Wuerfelknopf wuerfeln={wuerfeln} />
        <button className="haupt" disabled={!gueltig}>
          Eintragen
        </button>
      </div>
      {tp && tp.bonus !== 0 && <p className="leise">Beim Schaden nur die Augen eintragen, den Zuschlag der Waffe rechne ich dazu.</p>}
    </form>
  );
}

function Wurfkarte({ a, eintragen, wuerfeln }: { a: OffeneAnforderung; wuerfeln: () => void; eintragen: (ergebnis: number) => void }) {
  const [wert, setWert] = useState("");
  // Eingetragen wird nur, was die Würfel zeigen; Zuschlag oder Abzug rechnet der Server.
  const wurf = parseWurf(a.wuerfel);
  const { min, max } = wurfBereich({ ...wurf, bonus: 0 });
  const zahl = Number(wert);
  const gueltig = wert !== "" && Number.isInteger(zahl) && zahl >= min && zahl <= max;
  return (
    <form
      className="karte wurf"
      onSubmit={(e) => {
        e.preventDefault();
        if (gueltig) eintragen(zahl);
      }}
    >
      <p>
        <b>Du bist dran.</b> {a.text}
      </p>
      <div className="zeile">
        <input
          className="wuerfel gross"
          inputMode="numeric"
          autoFocus
          placeholder={`${min}–${max}`}
          value={wert}
          onChange={(e) => setWert(e.target.value.replace(/\D/g, "").slice(0, 3))}
        />
        <Wuerfelknopf wuerfeln={wuerfeln} />
        {wurf.bonus !== 0 && (
          <span className="leise">
            {wurf.bonus > 0 ? "+" : "−"} {Math.abs(wurf.bonus)}
            {gueltig && <b className="summe"> = {zahl + wurf.bonus}</b>}
          </span>
        )}
        <button className="haupt" disabled={!gueltig}>
          Eintragen
        </button>
      </div>
      {wurf.bonus !== 0 && <p className="leise">Nur die Augen der Würfel eintragen, den Rest rechne ich dazu.</p>}
    </form>
  );
}

/**
 * Farbe für die Lebensenergie: grün bei voller Kraft, über Gelb und Orange nach Rot.
 * Ab 5 Lebenspunkten (bewusstlos) ist sie ganz rot.
 */
export function lebensfarbe(topf: { aktuell: number; max: number }): string {
  const anteil = Math.max(0, Math.min(1, (topf.aktuell - 5) / Math.max(1, topf.max - 5)));
  return `hsl(${Math.round(anteil * 120)} 62% 52%)`;
}

function Balken({ name, topf, leben }: { name: string; topf: { aktuell: number; max: number }; leben?: boolean }) {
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
        <div
          className={!leben && anteil <= 0.25 ? "fuellung knapp" : "fuellung"}
          style={{ width: `${anteil * 100}%`, background: leben ? lebensfarbe(topf) : undefined }}
        />
      </div>
    </div>
  );
}

function Kurzwert({ name, wert, farbe }: { name: string; wert: string | number; farbe?: string }) {
  return (
    <span className="kurzwert" style={farbe ? { color: farbe, fontWeight: 600 } : undefined}>
      <small>{name}</small> {wert}
    </span>
  );
}

const kilo = (unzen: number) => (unzen * KILO_JE_UNZE).toLocaleString("de-DE", { maximumFractionDigits: 1 });

function Heldenbogen({ figur, last }: { figur: Figur; last?: Last }) {
  const zauber = zauberVon(figur.heldentyp);
  const hinweise = bogenhinweise(figur);
  return (
    <section className="bogen">
      <div className="karte">
        <h2>{figur.name}</h2>
        <p className="leise">
          {TYP_NAMEN[figur.heldentyp]} · Stufe {figur.stufe} · {figur.abenteuerpunkte} Abenteuerpunkte
        </p>
        <Balken name="Lebensenergie" topf={figur.lebensenergie} leben />
        {figur.astralenergie && <Balken name="Astralenergie" topf={figur.astralenergie} />}
      </div>
      <div className="karte raster">
        {EIGENSCHAFTEN.map((e) => (
          <Wert key={e} name={EIGENSCHAFT_NAMEN[e]} wert={figur.eigenschaften[e]} />
        ))}
        <Wert name="Attacke" wert={figur.attacke} />
        <Wert name="Parade" wert={figur.parade} />
        <Wert name="Rüstungsschutz" wert={figur.ruestungsschutz} />
        <Wert name="Silbertaler" wert={figur.silbertaler} />
      </div>
      <div className="karte">
        <h3>Waffen</h3>
        {figur.waffen.length ? (
          <ul>
            {figur.waffen.map((w) => (
              <li key={w.name}>
                {w.name} <span className="leise">{waffenwerte(w)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="leise">unbewaffnet</p>
        )}
        {hinweise.waffen.map((h) => (
          <p key={h} className="leise">{h}</p>
        ))}
        <h3>Gepäck</h3>
        {figur.inventar.length ? (
          <ul>
            {figur.inventar.map((g) => (
              <li key={g.name}>
                {g.anzahl > 1 ? `${g.anzahl}× ` : ""}
                {g.name} {g.anwendungen ? `(noch ${g.anwendungen}×) ` : ""}{g.notiz && <span className="leise">{g.notiz}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="leise">leer</p>
        )}
        {last && (
          <p className="leise">
            Last: {kilo(last.unzen)} von {kilo(last.tragkraft)} kg, die du ohne Mühe trägst
          </p>
        )}
        {last && lastfolgen(last).map((h) => <p key={h}>{h}</p>)}
        {hinweise.gepaeck.map((h) => (
          <p key={h} className="leise">{h}</p>
        ))}
      </div>
      {zauber.length > 0 && (
        <div className="karte">
          <h3>Zauber</h3>
          {hinweise.zauber.map((h) => (
            <p key={h} className="leise">{h}</p>
          ))}
          {zauber.map((z) => (
            <details key={z.id}>
              <summary>{z.formel}</summary>
              <p>{z.wirkung}</p>
              <p className="leise">
                Kosten: {z.kosten} · Reichweite: {z.reichweite} · Dauer: {z.dauer}
              </p>
            </details>
          ))}
        </div>
      )}
      {!!figur.erinnerungen?.length && (
        <div className="karte">
          <h3>Erinnerungen</h3>
          <ul>
            {figur.erinnerungen.map((e) => (
              <li key={e.text}>
                {e.text}{" "}
                <span className="leise">
                  {e.lehre} ({e.abenteuer}{e.geheim ? ", das weißt nur du" : ""})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const Wert = ({ name, wert }: { name: string; wert: number }) => (
  <div className="wertfeld">
    <b>{wert}</b>
    <span>{name}</span>
  </div>
);

// ------------------------------------------------------------- Schlusstafel

const spielzeit = (minuten: number) => (minuten < 60 ? `${minuten} min` : `${Math.floor(minuten / 60)} h ${minuten % 60} min`);

/** Rückblick nach dem Ende: am Handy steht der eigene Held oben, am Tisch sind alle gleich. */
export function Schluss({ tafel, titel, eigener }: { tafel: Schlusstafel; titel: string; eigener?: string }) {
  const ich = tafel.helden.find((h) => h.figurId === eigener);
  const zahlen: [wert: string | number, name: string][] = [
    [spielzeit(tafel.minuten), "gespielt"],
    [tafel.orte, "Orte besucht"],
    [tafel.gegner, "Gegner besiegt"],
    [`${tafel.proben.gelungen} von ${tafel.proben.gesamt}`, "Proben gelungen"],
  ];
  return (
    <section className="karte schluss" aria-label="Abenteuer bestanden">
      <p className="leise">{titel}</p>
      <h1>Abenteuer bestanden</h1>
      {ich && (
        <p className="schlussich">
          <b>{ich.name}</b>
          {ich.tot ? "ist im Abenteuer gefallen" : `hat jetzt ${ich.abenteuerpunkte} Abenteuerpunkte (Stufe ${ich.stufe})`}
        </p>
      )}
      <dl>
        {zahlen.map(([wert, name]) => (
          <div key={name}>
            <dd>{wert}</dd>
            <dt>{name}</dt>
          </div>
        ))}
      </dl>
      <table>
        <thead>
          <tr>
            <th>Held</th>
            <th>Punkte</th>
            <th>Ansagen</th>
            <th>Gewürfelt</th>
          </tr>
        </thead>
        <tbody>
          {tafel.helden.map((h) => (
            <tr key={h.figurId} className={h.figurId === eigener ? "eigener" : ""}>
              <td>
                <b>{h.name}</b>
                <span className="leise">
                  {TYP_NAMEN[h.heldentyp as Heldentyp] ?? h.heldentyp}
                  {h.tot ? " · gefallen" : ""}
                </span>
              </td>
              <td>{h.abenteuerpunkte}</td>
              <td>{h.ansagen}</td>
              <td>{h.wuerfe}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// ---------------------------------------------------------------- Protokoll

function Protokoll({
  v,
  ich,
  ruhig,
  vorlesen,
  bilder,
  zettel,
  beiBild,
  schluss,
}: {
  v: Verbindung;
  /** Steht nach dem letzten Eintrag, sobald der Meister ausgeredet hat. */
  schluss?: React.ReactNode;
  ich?: string;
  ruhig?: boolean;
  /** Ist es gesetzt, bekommt jede Erzählung einen Knopf: Die Bühne liest sie noch einmal vor. */
  vorlesen?: (ereignisId: number) => void;
  /** Bilder der betretenen Szenen; sie erscheinen im Text an der Stelle, an der die Gruppe den Ort betritt. */
  bilder?: Record<string, string>;
  zettel?: Sicht["handzettel"];
  beiBild?: (adresse: string) => void;
}) {
  const ende = useRef<HTMLDivElement>(null);
  const zeigeSchluss = !!schluss && !v.beschaeftigt && !v.teil;
  // Dem Geschehen folgen; in der Leitung bleibt die Seite stehen.
  useEffect(() => {
    if (!ruhig) ende.current?.scrollIntoView({ block: "end" });
  }, [v.ereignisse.length, v.teil, ruhig, zeigeSchluss]);

  // Ein Szenenbild steht nur dort im Text, wo die Gruppe den Ort zum ersten Mal betritt.
  const gesehen = new Set<string>();
  const erstmals = new Set<number>();
  for (const e of v.ereignisse) {
    if (e.art === "szenenwechsel" && !gesehen.has(e.nachSzeneId)) {
      gesehen.add(e.nachSzeneId);
      erstmals.add(e.id);
    }
  }

  return (
    <section className="protokoll" aria-live="polite">
      {v.ereignisse.map((e) => (
        <Eintrag key={e.id} e={e} ich={ich} vorlesen={vorlesen} bilder={erstmals.has(e.id) ? bilder : undefined} zettel={zettel} beiBild={beiBild} />
      ))}
      {v.teil && <p className="erzaehlung entsteht">{v.teil}</p>}
      {v.beschaeftigt && !v.teil && <p className="leise denkt">Der Meister überlegt …</p>}
      {zeigeSchluss && schluss}
      <div ref={ende} className="ende" />
    </section>
  );
}

function Eintrag({
  e,
  ich,
  vorlesen,
  bilder,
  zettel,
  beiBild,
}: {
  e: Ereignis;
  ich?: string;
  vorlesen?: (ereignisId: number) => void;
  bilder?: Record<string, string>;
  zettel?: Sicht["handzettel"];
  beiBild?: (adresse: string) => void;
}) {
  switch (e.art) {
    case "erzaehlung":
      return (
        <p className="erzaehlung">
          {e.text}
          {vorlesen && e.sichtbarFuer === "alle" && (
            <button className="nochmal" title="Diesen Text noch einmal vorlesen: am eigenen Gerät, wenn es Ton hat, sonst auf der Bühne" aria-label="Diesen Text noch einmal vorlesen lassen" onClick={() => vorlesen(e.id)}>
              ▶ vorlesen
            </button>
          )}
        </p>
      );
    case "aktion":
      return (
        <p className={e.spielerId === ich ? "aktion eigene" : "aktion"}>
          <b>{e.name}</b> {e.text}
        </p>
      );
    case "private_nachricht":
      return (
        <p className="privat">
          <b>Nur für dich</b> {e.text}
        </p>
      );
    case "anforderung":
      return <p className="wurfzeile">{e.text}</p>;
    case "wurf":
      return (
        <div className="wurfzeile">
          {e.text}
          {e.symbole && <Wurfbild wuerfel={e.symbole} />}
        </div>
      );
    case "wert_geaendert":
      return (
        <p className="wurfzeile">
          {FELD_NAMEN[e.feld] ?? e.feld}: {String(e.alt)} → {String(e.neu)}
          {e.grund ? ` (${e.grund})` : ""}
        </p>
      );
    case "szenenwechsel":
      return (
        <>
          <h3 className="ort">{e.titel}</h3>
          {ortsbild(bilder, e.nachSzeneId, e.nacht) && <Bild adresse={ortsbild(bilder, e.nachSzeneId, e.nacht)!} text={e.titel} klasse="imtext" beiBild={beiBild} />}
        </>
      );
    case "handzettel": {
      const bild = zettel?.find((z) => z.id === e.zettelId)?.bild;
      return (
        <figure className="handzettel">
          {bild && <Bild adresse={bild} text={e.titel} klasse="zettel" beiBild={beiBild} />}
          <figcaption>
            <b>{e.titel}</b> {e.text}
          </figcaption>
        </figure>
      );
    }
    case "system":
      return <p className="system">{e.text}</p>;
  }
}

const FELD_NAMEN: Record<string, string> = {
  ...EIGENSCHAFT_NAMEN,
  lebensenergie: "Lebensenergie",
  astralenergie: "Astralenergie",
  silbertaler: "Silbertaler",
  abenteuerpunkte: "Abenteuerpunkte",
  attacke: "Attacke",
  parade: "Parade",
  ruestungsschutz: "Rüstungsschutz",
};

// ------------------------------------------------------- Seitenleiste (Leitung)

function Gruppe({ gruppe }: { gruppe: GruppenEintrag[] }) {
  if (!gruppe.length) return <p className="leise">Noch keine Helden.</p>;
  return (
    <ul className="gruppe">
      {gruppe.map((g) => (
        <li key={g.figurId} className={g.zustand}>
          <b>{g.name}</b>
          <span className="leise">
            {TYP_NAMEN[g.heldentyp as Heldentyp] ?? g.heldentyp} · {g.spieler}
          </span>
          {g.zustand !== "handlungsfaehig" ? <em>{ZUSTAND_NAMEN[g.zustand]}</em> : g.autopilot && <em className="auto">Autopilot</em>}
          {/* Fehlt bei einer Sicht von einem älteren Server; dann bleibt die Zeile ohne Balken. */}
          {g.lebensenergie && (
            <div className="leben" title={`Lebensenergie ${g.lebensenergie.aktuell} von ${g.lebensenergie.max}`}>
              <div className="spur">
                <div
                  className="fuellung"
                  style={{
                    width: `${Math.max(0, Math.min(1, g.lebensenergie.aktuell / g.lebensenergie.max)) * 100}%`,
                    background: lebensfarbe(g.lebensenergie),
                  }}
                />
              </div>
              <b style={{ color: lebensfarbe(g.lebensenergie) }}>
                <small>LE</small> {g.lebensenergie.aktuell}/{g.lebensenergie.max}
              </b>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Ein Bild zum Abenteuer; ein Tipp darauf zeigt es groß. */
function Bild({ adresse, text, klasse, beiBild }: { adresse: string; text: string; klasse: string; beiBild?: (adresse: string) => void }) {
  return (
    <img
      className={`bild ${klasse}`}
      src={adresse}
      alt={text}
      loading="lazy"
      onClick={beiBild && (() => beiBild(adresse))}
      style={beiBild ? { cursor: "zoom-in" } : undefined}
    />
  );
}

/** Das groß gezeigte Bild liegt über allem; ein Tipp schließt es. */
function useBildschau() {
  const [adresse, setAdresse] = useState<string>();
  const schau = adresse && (
    <div className="bildschau" role="dialog" aria-label="Bild groß" onClick={() => setAdresse(undefined)}>
      <img src={adresse} alt="" />
    </div>
  );
  return { zeige: setAdresse, schau };
}

/** Nachts das Nachtbild des Ortes, wenn es eins gibt, sonst das gewöhnliche. */
export const ortsbild = (bilder: Record<string, string> | undefined, id: string, nacht?: boolean): string | undefined =>
  (nacht ? bilder?.[`${id}-nacht`] : undefined) ?? bilder?.[id];

/** Wer in der Szene zu sehen ist, als kleine Bilder. */
function Figurenbilder({ sicht, beiBild }: { sicht: Sicht; beiBild?: (adresse: string) => void }) {
  const figuren = sicht.bilder?.figuren ?? [];
  if (figuren.length === 0) return null;
  return (
    <ul className="figurenbilder">
      {figuren.map((f) => (
        <li key={f.name} className={f.besiegt ? "besiegt" : ""}>
          {f.bild && <Bild adresse={f.bild} text={f.name} klasse="figur" beiBild={beiBild} />}
          <span>
            {f.name}
            {f.anzahl > 1 ? ` ×${f.anzahl}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Was die Runde schon in der Hand hatte, zum Nachsehen und Vergleichen. */
function Handzettelkarte({ sicht, beiBild }: { sicht: Sicht; beiBild?: (adresse: string) => void }) {
  if (sicht.handzettel.length === 0) return null;
  return (
    <div className="karte">
      <h3>Zum Nachsehen</h3>
      {sicht.handzettel.map((z) => (
        <details key={z.id}>
          <summary>{z.titel}</summary>
          {z.bild && <Bild adresse={z.bild} text={z.titel} klasse="zettel" beiBild={beiBild} />}
          <p>{z.beschreibung}</p>
        </details>
      ))}
    </div>
  );
}

function Seitenleiste({
  sicht,
  titel,
  plan,
  beiBild,
  children,
}: {
  sicht: Sicht;
  titel?: string;
  plan?: React.ReactNode;
  beiBild?: (adresse: string) => void;
  children?: React.ReactNode;
}) {
  const szenenbild = sicht.szene && ortsbild(sicht.bilder?.szenen, sicht.szene.id, sicht.nacht);
  return (
    <aside className="seite">
      {titel && <h1>{titel}</h1>}
      {sicht.szene && (
        <div className="karte">
          {szenenbild && <Bild adresse={szenenbild} text={sicht.szene.titel} klasse="szenenbild" beiBild={beiBild} />}
          <h2>{sicht.szene.titel}</h2>
          <p>{sicht.szene.allgemein}</p>
          {sicht.szene.ausgaenge.length > 0 && (
            <ul className="leise">
              {sicht.szene.ausgaenge.map((a) => (
                <li key={a.nach}>{a.beschreibung}</li>
              ))}
            </ul>
          )}
          <Figurenbilder sicht={sicht} beiBild={beiBild} />
        </div>
      )}
      <Handzettelkarte sicht={sicht} beiBild={beiBild} />
      {plan}
      <div className="karte">
        <h3>Die Gruppe</h3>
        <Gruppe gruppe={sicht.gruppe} />
      </div>
      {children}
    </aside>
  );
}

// ------------------------------------------------------------------ Leitung

function LeitungAnsicht({ v, sicht }: { v: Verbindung; sicht: LeitungSicht }) {
  const [name, setName] = useState("");
  const bildschau = useBildschau();
  const [kopiert, setKopiert] = useState("");
  // Die Adresse, unter der die Runde den Server erreicht (online die öffentliche), nicht die, unter der die Leitung ihn gerade offen hat.
  const basis = sicht.links?.basis || location.origin;
  const link = (token: string) => `${basis}/?t=${token}`;
  const buehne = sicht.links?.basis ? sicht.links.buehne : `${location.origin}/`;
  const bereit = sicht.spieler.some((s) => s.held);

  return (
    <main className="tisch">
      <div className="buehne">
        <h1>Leitung · {sicht.abenteuer}</h1>
        <div className="karte">
          <h3>Spieler</h3>
          {sicht.spieler.length === 0 && <p className="leise">Lege für jeden Mitspieler einen Eintrag an und gib ihm seinen Link.</p>}
          <ul className="spielerliste">
            {sicht.spieler.map((s) => (
              <li key={s.id}>
                <div>
                  <b>{s.name}</b> <span className="leise">{s.held ? `spielt ${s.held}` : "noch ohne Held"}</span>
                  <a className="link" href={link(s.token)} target="_blank" rel="noreferrer">
                    {link(s.token)}
                  </a>
                </div>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(link(s.token));
                    setKopiert(s.id);
                  }}
                >
                  {kopiert === s.id ? "Kopiert" : "Link kopieren"}
                </button>
                {(() => {
                  const gezeigt = v.qr.some((c) => c.spielerId === s.id);
                  return (
                    <button
                      className={gezeigt ? "aktiv" : ""}
                      aria-pressed={gezeigt}
                      title="Zeigt den Link dieses Spielers als QR-Code auf der Bühne, bis er ihn geöffnet hat"
                      onClick={() => v.sende({ typ: "qr_zeigen", spielerId: s.id, an: !gezeigt })}
                    >
                      {gezeigt ? "QR ausblenden" : "QR auf die Bühne"}
                    </button>
                  );
                })()}
                {s.held && (
                  <button
                    className={s.autopilot ? "aktiv" : ""}
                    aria-pressed={!!s.autopilot}
                    title="Eine KI spielt den Helden zurückhaltend weiter, solange der Spieler kurz weg ist"
                    onClick={() => v.sende({ typ: "autopilot", spielerId: s.id, an: !s.autopilot })}
                  >
                    {s.autopilot ? "Autopilot aus" : "Autopilot"}
                  </button>
                )}
                <button
                  onClick={() => {
                    const frage = s.held
                      ? `${s.name} mit dem Helden ${s.held} wirklich entfernen? Der Held geht verloren.`
                      : `${s.name} entfernen?`;
                    if (confirm(frage)) v.sende({ typ: "spieler_entfernen", spielerId: s.id });
                  }}
                >
                  Entfernen
                </button>
              </li>
            ))}
          </ul>
          <form
            className="zeile"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              v.sende({ typ: "spieler_anlegen", name });
              setName("");
            }}
          >
            <input value={name} placeholder="Name des Spielers" maxLength={40} onChange={(e) => setName(e.target.value)} />
            <button disabled={!name.trim()}>Spieler anlegen</button>
          </form>
          <div className="zeile">
            <span className="leise">
              Bühne für den Fernseher, oder als zweiter Bildschirm für Mitspieler in der Ferne:{" "}
              <a className="link" href={buehne} target="_blank" rel="noreferrer">
                {buehne}
              </a>
            </span>
            <button
              onClick={() => {
                void navigator.clipboard?.writeText(buehne);
                setKopiert("buehne");
              }}
            >
              {kopiert === "buehne" ? "Kopiert" : "Link kopieren"}
            </button>
          </div>
          {sicht.spieler.length > 0 && (
            <div className="zeile">
              <span className="leise">Zum Einchecken: Die Bühne zeigt die Codes aller, die ihr Handy noch nicht verbunden haben.</span>
              <button className={v.qr.length ? "aktiv" : ""} aria-pressed={v.qr.length > 0} onClick={() => v.sende({ typ: "qr_zeigen", an: v.qr.length === 0 })}>
                {v.qr.length ? "Alle Codes ausblenden" : "Alle Codes auf die Bühne"}
              </button>
            </div>
          )}
        </div>

        <div className="karte zeile">
          {sicht.phase === "vorbereitung" ? (
            <>
              <span className="leise">{bereit
                  ? `${sicht.spieler.filter((x) => x.held).length} von ${sicht.spieler.length} Helden sind bereit. Wer noch keinen hat, kann später dazustoßen.`
                  : "Starten geht, sobald ein Held erschaffen ist: Jeder Spieler öffnet seinen Link und erschafft dort seinen Helden."}</span>
              <button className="haupt" disabled={!bereit} onClick={() => v.sende({ typ: "starten" })}>
                Abenteuer starten
              </button>
            </>
          ) : (
            <>
              <span className="leise">
                {sicht.phase === "beendet" ? "Das Abenteuer ist beendet." : v.beschaeftigt ? "Der Meister ist am Zug." : "Das Spiel läuft."}
              </span>
              <button disabled={v.beschaeftigt || sicht.phase !== "spiel"} onClick={() => v.sende({ typ: "erneut" })}>
                Meister erneut anstoßen
              </button>
            </>
          )}
        </div>
        <Protokoll v={v} ruhig vorlesen={nochmal(v, sicht)} bilder={sicht.bilder?.szenen} zettel={sicht.handzettel} beiBild={bildschau.zeige} schluss={sicht.schluss && <Schluss tafel={sicht.schluss} titel={sicht.abenteuer} />} />
        {bildschau.schau}
      </div>
      <Seitenleiste
        sicht={sicht}
        beiBild={bildschau.zeige}
        plan={
          sicht.karte && (
            <div className="karte plankarte">
              <Plan
                karte={sicht.karte}
                ausschnitt="szene"
                beweglich={sicht.karte.steine.map((s) => s.id)}
                beiZug={(id, x, y) => v.sende({ typ: "bewegen", id, x, y })}
              />
              {sicht.karte.steine.length > 0 && <span className="leise">Stein antippen, dann das Zielfeld.</span>}
            </div>
          )
        }
      >
        {sicht.anforderungen.length > 0 && (
          <div className="karte wurf">
            <h3>Offene Würfe</h3>
            <ul className="spielerliste">
              {sicht.anforderungen.map((a) => (
                <li key={a.id}>
                  <span>
                    <b>{a.figurName}</b> {a.text}
                  </span>
                  <button onClick={() => v.sende({ typ: "anforderung_abbrechen", anforderungId: a.id })}>Streichen</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Seitenleiste>
    </main>
  );
}
