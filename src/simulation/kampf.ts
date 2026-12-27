/**
 * Rechnet die Kämpfe eines Abenteuers vielfach durch, ohne Sprachmodell. Gekämpft wird mit
 * demselben Code wie am Tisch (`Spiel.kampfrunde`), nur die Entscheidungen sind fest vorgegeben.
 */
import { nahkampfwaffen } from "../regeln/fernkampf.js";
import type { Abenteuer, Ereignis, Figur, GegnerWerte } from "../modell.js";
import { zustand } from "../regeln/helden.js";
import { Speicher } from "../spiel/speicher.js";
import { Spiel } from "../spiel/spiel.js";
import { mittlererWurf, wuerfleHeld, zufallAus, type Zufall } from "./gruppe.js";

export const TAKTIKEN = ["verteilt", "fokus"] as const;
/** verteilt: jeder Held nimmt sich möglichst einen eigenen Gegner; fokus: alle auf den schwächsten. */
export type Taktik = (typeof TAKTIKEN)[number];

/** Hausregel zum Ausprobieren; das Abenteuer selbst bleibt unverändert. */
export interface Variante {
  name: string;
  /** Geänderte Kampfwerte je NPC-Vorlage. */
  werte?: Record<string, Partial<GegnerWerte>>;
  /** Geänderte Anzahl unbedingt auftretender NPCs je Szene und Vorlage. */
  anzahl?: Record<string, Record<string, number>>;
}

export interface SimulationsPlan {
  /** Bei höchstens so vielen Lebenspunkten gibt eine Vorlage auf, flieht oder fällt aus. */
  aufgabe?: Record<string, number>;
  /** Kampfszenen in der Reihenfolge, in der sie nacheinander ohne Heilung gerechnet werden. */
  kette?: string[];
  varianten?: Variante[];
}

export interface Bilanz {
  kaempfe: number;
  /** Anteile von 0 bis 1. */
  siege: number;
  mitTotem: number;
  mitAusfall: number;
  /** Mittlere Zahl bewusstloser oder toter Helden. */
  ausfaelle: number;
  runden: number;
  /** Restliche Lebensenergie der ganzen Gruppe im Verhältnis zu vorher. */
  restLe: number;
}

/** Vergisst alles: Die Simulation braucht keinen Spielstand, und Schreiben kostet nur Zeit. */
class StummerSpeicher extends Speicher {
  private nr = 0;
  override lies<T>(): T | undefined {
    return undefined;
  }
  override schreibe(): void {}
  override haengeEreignisAn(sichtbarFuer: Ereignis["sichtbarFuer"], inhalt: Parameters<Speicher["haengeEreignisAn"]>[1]): Ereignis {
    return { id: ++this.nr, zeit: "", sichtbarFuer, ...inhalt };
  }
}
const STUMM = new StummerSpeicher();
const HOECHSTRUNDEN = 200;

export function mitVariante(a: Abenteuer, v: Variante): Abenteuer {
  const neu = structuredClone(a);
  for (const [id, werte] of Object.entries(v.werte ?? {})) {
    const npc = neu.npcs.find((n) => n.id === id);
    if (!npc?.werte) throw new Error(`Variante ${v.name}: ${id} hat keine Kampfwerte.`);
    Object.assign(npc.werte, werte);
  }
  for (const [szeneId, je] of Object.entries(v.anzahl ?? {})) {
    for (const [id, anzahl] of Object.entries(je)) {
      const eintrag = neu.szenen.find((s) => s.id === szeneId)?.npcs.find((n) => n.vorlageId === id && !n.bedingung);
      if (!eintrag) throw new Error(`Variante ${v.name}: ${id} tritt in ${szeneId} nicht auf.`);
      eintrag.anzahl = anzahl;
    }
  }
  return neu;
}

export interface Begegnung {
  szeneId: string;
  /** Auch Gegner, die nur unter einer Bedingung dazukommen. */
  mitBedingten: boolean;
}

/** Alle Szenen mit Gegnern, die Kampfwerte haben. */
export function begegnungen(a: Abenteuer): Begegnung[] {
  const kaempft = (id: string) => a.npcs.some((n) => n.id === id && n.werte);
  return a.szenen.flatMap((s) => {
    const gegner = s.npcs.filter((n) => kaempft(n.vorlageId));
    return [
      ...(gegner.some((n) => !n.bedingung) ? [{ szeneId: s.id, mitBedingten: false }] : []),
      ...(gegner.some((n) => n.bedingung) ? [{ szeneId: s.id, mitBedingten: true }] : []),
    ];
  });
}

/** Neu gewürfelt oder fertig aus einem Spielstand übernommen. */
type HeldImTest = { eingabe: ReturnType<typeof wuerfleHeld> | Figur; verlust: number };

function mische<T>(liste: T[], zufall: Zufall): T[] {
  const neu = [...liste];
  for (let i = neu.length - 1; i > 0; i--) {
    const j = zufall(i + 1) - 1;
    [neu[i], neu[j]] = [neu[j] as T, neu[i] as T];
  }
  return neu;
}

/** Ein Kampf bis zur Entscheidung. Der Verlust jedes Helden wird in `helden` fortgeschrieben. */
export function kaempfe(a: Abenteuer, b: Begegnung, helden: HeldImTest[], taktik: Taktik, zufall: Zufall, aufgabe: Record<string, number> = {}) {
  const spiel = new Spiel({ ...a, startSzeneId: b.szeneId }, STUMM, zufall);
  const figuren = helden.map((h, i) => {
    const s = spiel.spielerAnlegen(`Spieler ${i + 1}`);
    const figur = "eigenschaften" in h.eingabe ? spiel.heldUebernehmen(s.id, h.eingabe) : spiel.heldErschaffen(s.id, h.eingabe).figur;
    if (h.verlust) spiel.wertAendern(figur.id, "lebensenergie", -h.verlust, "aus früheren Kämpfen");
    return figur;
  });
  spiel.starten();
  const gegner = spiel.meisterSicht().npcs.filter((n) => n.lebensenergie && (b.mitBedingten || !n.bedingung));
  const vorher = figuren.reduce((s, f) => s + Math.max(0, f.lebensenergie.aktuell), 0);

  let runden = 0;
  let stehend = figuren;
  let feinde = gegner;
  for (; ; runden++) {
    stehend = figuren.filter((f) => zustand(f.lebensenergie.aktuell) === "handlungsfaehig");
    feinde = gegner.filter((n) => (n.lebensenergie?.aktuell ?? 0) > (aufgabe[n.vorlageId] ?? 0));
    if (!stehend.length || !feinde.length || runden >= HOECHSTRUNDEN) break;
    const ziele = [...feinde].sort((x, y) => (x.lebensenergie?.aktuell ?? 0) - (y.lebensenergie?.aktuell ?? 0));
    const opfer = mische(stehend, zufall);
    spiel.kampfrunde(
      stehend.map((f, i) => ({
        figurId: f.id,
        npcId: (taktik === "fokus" ? ziele[0]! : ziele[i % ziele.length]!).id,
        waffe: nahkampfwaffen(f.waffen).reduce((x, y) => (mittlererWurf(y.trefferpunkte) > mittlererWurf(x.trefferpunkte) ? y : x)).name,
      })),
      feinde.flatMap((n, i) => {
        const w = a.npcs.find((v) => v.id === n.vorlageId)?.werte;
        const arten = [...(w?.angriffe ?? [])].sort((x, y) => mittlererWurf(y.trefferpunkte) - mittlererWurf(x.trefferpunkte));
        return Array.from({ length: w?.attacken ?? 1 }, (_, k) => ({ npcId: n.id, figurId: opfer[i % opfer.length]!.id, angriff: arten[k]?.name }));
      }),
    );
    for (const w of [...spiel.offeneAnforderungen]) spiel.wuerfleFuer(w.spielerId, w.id);
    spiel.holePost();
  }
  figuren.forEach((f, i) => (helden[i]!.verlust = f.lebensenergie.max - f.lebensenergie.aktuell));
  const nachher = figuren.reduce((s, f) => s + Math.max(0, f.lebensenergie.aktuell), 0);
  return {
    sieg: !feinde.length && stehend.length > 0,
    tote: figuren.filter((f) => zustand(f.lebensenergie.aktuell) === "tot").length,
    ausfaelle: figuren.length - stehend.length,
    runden,
    restLe: nachher / vorher,
    figuren,
  };
}

export interface Vorgaben {
  helden: number;
  anzahl: number;
  taktik: Taktik;
  startwert?: number;
  aufgabe?: Record<string, number>;
  /** Immer diese Helden statt neu gewürfelter; `helden` zählt dann nicht. */
  gruppe?: Figur[];
}

/** Rechnet eine Folge von Begegnungen `anzahl`-mal, jedes Mal mit neu gewürfelten Helden oder mit `gruppe`. Eine einzelne ist eine Folge der Länge 1. */
export function simuliere(a: Abenteuer, folge: Begegnung[], v: Vorgaben): Bilanz {
  const zufall = zufallAus(v.startwert ?? 1);
  const summe = { siege: 0, mitTotem: 0, mitAusfall: 0, ausfaelle: 0, runden: 0, restLe: 0 };
  for (let i = 0; i < v.anzahl; i++) {
    let helden: HeldImTest[] = v.gruppe
      ? v.gruppe.map((eingabe) => ({ eingabe, verlust: 0 }))
      : Array.from({ length: v.helden }, (_, k) => ({ eingabe: wuerfleHeld(`Held ${k + 1}`, zufall), verlust: 0 }));
    const zahl = helden.length;
    let anteil = 1;
    let tote = 0;
    let sieg = true;
    for (const b of folge) {
      const r = kaempfe(a, b, helden, v.taktik, zufall, v.aufgabe);
      anteil *= r.restLe;
      tote += r.tote;
      summe.runden += r.runden;
      // Wer ausfällt, fehlt in den folgenden Kämpfen.
      helden = helden.filter((_, k) => zustand(r.figuren[k]!.lebensenergie.aktuell) === "handlungsfaehig");
      sieg = r.sieg;
      if (!sieg) break;
    }
    const ausfaelle = zahl - helden.length;
    summe.siege += Number(sieg);
    summe.mitTotem += Number(tote > 0);
    summe.mitAusfall += Number(ausfaelle > 0);
    summe.ausfaelle += ausfaelle;
    summe.restLe += anteil;
  }
  const teile = Object.fromEntries(Object.entries(summe).map(([k, x]) => [k, x / v.anzahl])) as typeof summe;
  return { kaempfe: v.anzahl, ...teile };
}
