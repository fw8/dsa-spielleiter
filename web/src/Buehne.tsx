import qrcode from "qrcode-generator";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Heldentyp } from "../../src/modell.js";
import type { GruppenEintrag, TischSicht } from "../../src/spiel/spiel.js";
import { lebensfarbe, ortsbild, Schluss } from "./App.js";
import { Plan } from "./Plan.js";
import { TYP_NAMEN, ZUSTAND_NAMEN } from "./namen.js";
import type { Verbindung } from "./verbindung.js";
import { useMusik, useVorlesen } from "./vorlesen.js";

/** QR-Code als SVG; die Größe bestimmt das Stylesheet. */
function QrBild({ text }: { text: string }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
  }, [text]);
  return <div className="qrbild" dangerouslySetInnerHTML={{ __html: svg }} />;
}

interface Einblendung {
  bild?: string;
  titel: string;
  text?: string;
}

/**
 * Was neu ins Spiel kommt, steht einen Augenblick groß da: eine Figur, die zum ersten Mal auftritt, ein
 * Handzettel, den der Meister vorlegt. Die Bühne erkennt das am Vergleich mit dem, was sie schon gezeigt hat;
 * was beim Laden der Seite schon da war, gilt als bekannt.
 */
function useEinblendung(sicht: TischSicht): Einblendung | undefined {
  const [ein, setEin] = useState<Einblendung>();
  const bekannt = useRef<Set<string>>(undefined);
  const figuren = sicht.bilder?.figuren;
  const zettel = sicht.handzettel;
  useEffect(() => {
    const jetzt = new Map<string, Einblendung & { dauer: number }>();
    for (const f of figuren ?? []) jetzt.set(`figur:${f.bild}`, { bild: f.bild, titel: f.name, dauer: 9000 });
    for (const z of zettel) jetzt.set(`zettel:${z.id}`, { bild: z.bild, titel: z.titel, text: z.beschreibung, dauer: 20000 });
    const erstesMal = !bekannt.current;
    const alt = (bekannt.current ??= new Set());
    const neu = [...jetzt].filter(([k]) => !alt.has(k));
    for (const [k] of neu) alt.add(k);
    const zeige = neu.at(-1)?.[1];
    if (erstesMal || !zeige) return;
    setEin(zeige);
    const frist = setTimeout(() => setEin((x) => (x === zeige ? undefined : x)), zeige.dauer);
    return () => clearTimeout(frist);
    // Die Sicht kommt bei jeder Änderung neu; verglichen wird deshalb der Inhalt, nicht das Objekt.
  }, [JSON.stringify(figuren?.map((f) => f.bild)), JSON.stringify(zettel.map((z) => z.id))]);
  return ein;
}

function Topf({ name, topf, farbe }: { name: string; topf: { aktuell: number; max: number }; farbe: string }) {
  return (
    <div className="topf" aria-label={`${name} ${topf.aktuell} von ${topf.max}`}>
      <small>{name}</small>
      <div className="spur">
        <div className="fuellung" style={{ width: `${Math.max(0, Math.min(1, topf.aktuell / topf.max)) * 100}%`, background: farbe }} />
      </div>
      <b style={{ color: farbe }}>
        {topf.aktuell}/{topf.max}
      </b>
    </div>
  );
}

/** Ein Held in der Leiste: wie es ihm geht und ob die Runde gerade auf ihn wartet. */
function Held({ g, sicht, meisterDran }: { g: GruppenEintrag; sicht: TischSicht; meisterDran: boolean }) {
  const wurf = sicht.anforderungen.find((a) => a.figurId === g.figurId);
  // Solange der Meister am Zug ist, wartet niemand auf die Spieler: Ihre Reaktionen sind dann schon abgeräumt
  // und stünden sonst alle als "überlegt noch" da.
  const reaktion = meisterDran ? undefined : sicht.reaktionen.find((r) => r.figurId === g.figurId)?.art;
  const lage =
    g.zustand !== "handlungsfaehig"
      ? ZUSTAND_NAMEN[g.zustand]
      : wurf
        ? `würfelt: ${wurf.text}`
        : reaktion
          ? { offen: "überlegt noch …", gesagt: "✓ hat angesagt", keine: "– wartet ab" }[reaktion]
          : "";
  return (
    <li className={`held ${g.zustand}${wurf ? " wuerfelt" : ""}${reaktion === "offen" ? " dran" : ""}`}>
      <div className="wer">
        <b>{g.name}</b>
        <span>
          {TYP_NAMEN[g.heldentyp as Heldentyp]} · {g.spieler}
        </span>
        {g.autopilot && <em>Autopilot</em>}
      </div>
      <Topf name="LE" topf={g.lebensenergie} farbe={lebensfarbe(g.lebensenergie)} />
      {g.astralenergie && <Topf name="AE" topf={g.astralenergie} farbe="var(--blau)" />}
      <div className="lage">{lage}</div>
    </li>
  );
}

/**
 * Der gemeinsame Bildschirm (Fernseher): Bild, Karte, Stimme des Meisters und der Zustand der Helden.
 * Gelesen und bedient wird am Handy; hier gibt es keinen Verlauf und keinen Knopf.
 */
export function Buehne({ v, sicht }: { v: Verbindung; sicht: TischSicht }) {
  const vorlesen = useVorlesen(v);
  const ein = useEinblendung(sicht);
  // Die Schlusstafel wartet das Vorlesen des Ausklangs ab und bleibt dann stehen, auch wenn später etwas wiederholt wird.
  const [schlussZeigen, setSchlussZeigen] = useState(false);
  useEffect(() => {
    if (sicht.schluss && !v.beschaeftigt && !vorlesen.spricht) setSchlussZeigen(true);
  }, [sicht.schluss, v.beschaeftigt, vorlesen.spricht]);

  // Hintergrundmusik zur Lage; solange der Meister spricht, tritt sie zurück. Lehnt der Browser sie ab, obwohl der
  // Tonausgang läuft, hilft nur ein Tipp auf die Bühne: Das muss dastehen.
  const { stueck: musik, gesperrt: musiksperre } = useMusik(sicht.musik, vorlesen.spricht);

  const stimme = sicht.sprachausgabe !== undefined && sicht.sprachausgabe !== "aus";
  const hoert = stimme && vorlesen.frei;
  const letzte = v.ereignisse.findLast((e) => e.art === "erzaehlung");
  // Mit Stimme steht nur der Satz da, der gerade zu hören ist. Was (noch) keinen Ton hat, steht als Text da.
  const untertitel: { text: string; art: string } | undefined = vorlesen.satz
    ? { text: vorlesen.satz, art: "satz" }
    : vorlesen.spricht
      ? undefined
      : v.teil && !hoert
        ? { text: v.teil, art: "entsteht" }
        : letzte && !v.teil && letzte.id > vorlesen.gehoert
          ? { text: letzte.text.replace(/[*_#`]/g, ""), art: "ganz" }
          : undefined;

  const szene = sicht.szene;
  const bild = szene && ortsbild(sicht.bilder?.szenen, szene.id, sicht.nacht);
  const figuren = sicht.bilder?.figuren ?? [];
  const tafel = schlussZeigen && sicht.schluss;

  return (
    <main className="schirm">
      <section className={`flaeche${sicht.karte ? (sicht.imKampf ? " kampf" : " mitkarte") : ""}`}>
        {tafel ? (
          <div className="mitte">
            <Schluss tafel={tafel} titel={sicht.abenteuer} />
          </div>
        ) : !szene ? (
          <div className="mitte einchecken">
            <h1>{sicht.abenteuer}</h1>
            {v.qr.length > 0 ? (
              <>
                <p>Jeder scannt seinen Code mit der Handykamera und erschafft dort seinen Helden.</p>
                <ul className="codes">
                  {v.qr.map((c) => (
                    <li key={c.spielerId}>
                      <QrBild text={c.link.startsWith("/") ? location.origin + c.link : c.link} />
                      <b>{c.name}</b>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{sicht.gruppe.length ? "Die Helden stehen bereit. Das Abenteuer beginnt, sobald die Leitung es startet." : "Die Helden werden erschaffen. Jeder Spieler öffnet seinen Link am Handy."}</p>
            )}
          </div>
        ) : (
          <>
            <div className="schauplatz">
              {bild ? (
                <>
                  {/* Das Bild noch einmal unscharf dahinter füllt die Ränder, ohne dass vom Bild etwas abgeschnitten wird. */}
                  <img className="hinten" src={bild} alt="" />
                  <img className="vorn" src={bild} alt={szene.titel} />
                  <h2 className="ortstitel">{szene.titel}</h2>
                </>
              ) : (
                <div className="ohnebild">
                  <span>{sicht.abenteuer}</span>
                  <h1>{szene.titel}</h1>
                  <p>{szene.allgemein}</p>
                </div>
              )}
              {figuren.length > 0 && (
                <ul className="auftritt">
                  {figuren.map((f) => (
                    <li key={f.bild} className={f.besiegt ? "besiegt" : ""}>
                      <img src={f.bild} alt="" />
                      <span>
                        {f.name}
                        {f.anzahl > 1 ? ` ×${f.anzahl}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {sicht.karte && (
              <div className="grundriss">
                <Plan karte={sicht.karte} ausschnitt={sicht.imKampf ? "szene" : "alles"} />
              </div>
            )}
          </>
        )}

        {szene && !tafel && v.qr.length > 0 && (
          <ul className="codes nachzuegler">
            {v.qr.map((c) => (
              <li key={c.spielerId}>
                <QrBild text={c.link.startsWith("/") ? location.origin + c.link : c.link} />
                <b>{c.name}</b>
              </li>
            ))}
          </ul>
        )}
        {ein && !tafel && (
          <figure className="einblendung" key={ein.titel}>
            {ein.bild && <img src={ein.bild} alt="" />}
            <figcaption>
              <b>{ein.titel}</b>
              {ein.text && <p>{ein.text}</p>}
            </figcaption>
          </figure>
        )}
        {untertitel && !tafel && (
          <p className={`untertitel ${untertitel.art}`} aria-live="polite">
            <span>{untertitel.text}</span>
          </p>
        )}
        {(((stimme || musik) && !vorlesen.frei) || (musik && musiksperre)) && !tafel && (
          <p className="tonhinweis">{stimme && !vorlesen.frei ? "Einmal OK drücken oder tippen, dann spricht der Meister." : "Einmal OK drücken oder tippen, dann spielt die Musik."}</p>
        )}
      </section>

      <footer className="helden">
        <ul>
          {sicht.gruppe.map((g) => (
            <Held key={g.figurId} g={g} sicht={sicht} meisterDran={v.beschaeftigt} />
          ))}
        </ul>
        {v.beschaeftigt && <span className="denkt">{vorlesen.spricht ? "Der Meister erzählt …" : "Der Meister überlegt …"}</span>}
      </footer>
    </main>
  );
}
