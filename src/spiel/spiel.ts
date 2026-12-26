import { randomBytes } from "node:crypto";
import { spielersicht } from "../abenteuer/laden.js";
import {
  type Gegenstand,
  EIGENSCHAFTEN,
  type Abenteuer,
  type Eigenschaft,
  type Ereignis,
  type EreignisInhalt,
  type Figur,
  type NpcVorlage,
  type Waffe,
  Szene,
} from "../modell.js";
import { istSchild, schutzAusInventar } from "../regeln/schutz.js";
import { magieAnfaelligkeit, stufeAusAp, zustand, type Zustand } from "../regeln/helden.js";
import { rechne } from "../regeln/formel.js";
import { brauchtZiel, regelwerk, zauberVon, type ZauberDaten, type ZauberRegel } from "../regeln/regelwerk.js";
import { schadenspunkte, werteAngriff } from "../regeln/kampf.js";
import { werteProbe } from "../regeln/probe.js";
import { angriffshinweis, besteZurParade, waffenwerte } from "../regeln/waffen.js";
import { augenverteilung, istMoeglichesErgebnis, parseWurf, wurfBereich } from "../regeln/wuerfel.js";
import { erschaffeHeld, type HeldEingabe } from "./heldenerschaffung.js";
import type { Speicher } from "./speicher.js";
import { schlusstafel, type Schlusstafel } from "./schluss.js";

import { bereiche, feldName, felderVon, freiesFeld, gleich, kartenSicht, parseFeld, uebergang, type Feld, type KartenSicht, type Spielstein } from "./karte.js";

export interface Spieler {
  id: string;
  name: string;
  /** Geheimer Teil des persönlichen Links. */
  token: string;
}

/** Ein NPC im laufenden Spiel; die Kampfwerte stehen in der Vorlage. */
export interface NpcInstanz {
  id: string;
  vorlageId: string;
  name: string;
  szeneId: string;
  lebensenergie?: { aktuell: number; max: number };
  /** Unter welcher Bedingung dieser NPC überhaupt auftritt. */
  bedingung?: string;
  /** Die Runde ist der Figur schon begegnet, auch wenn sie jetzt woanders ist. */
  gesehen?: boolean;
  /** Der Spielleiter hat sie bewusst woanders hingeschickt; sie taucht nicht von selbst wieder auf. */
  versetzt?: boolean;
}

/** Ein Wurf, den ein Spieler mit echten Würfeln machen und eingeben soll. */
export type Anforderung = {
  id: number;
  figurId: string;
  spielerId: string;
  /** Würfelnotation des erwarteten Wurfs. */
  wuerfel: string;
  text: string;
} & (
  | { art: "probe"; wertName: string; wert: number; zuschlag: number }
  | { art: "wurf"; grund: string }
  | { art: "zauber"; zauberId: string; zielId?: string; menge?: number }
  | { art: "attacke"; npcId: string; waffe: Waffe; ohneParade: boolean; attackeWurf?: number; paradeWurf?: number }
  | { art: "parade"; npcId: string }
  /** Alle Würfe eines Helden für eine gebündelte Kampfrunde, auf einmal einzutragen. */
  | { art: "kampf"; attacke?: { npcId: string; waffe: Waffe }; parade: boolean; hinweise?: string[] }
);

/** Die Würfel eines Helden für eine Kampfrunde: nur die Augen, ohne Zuschlag der Waffe. */
export interface Kampfwurf {
  attacke?: number;
  parade?: number;
  trefferpunkte?: number;
}

/** Eine laufende gebündelte Kampfrunde, bis alle Spieler gewürfelt haben. */
interface Kampfrunde {
  helden: { figurId: string; npcId: string; waffe: Waffe }[];
  /** Die Attacken der Gegner würfelt der Server gleich zu Beginn. */
  gegner: { npcId: string; figurId: string; angriff?: string; attackeWurf: number }[];
  wuerfe: Record<string, Kampfwurf>;
  /** Helden und NPCs, die in dieser Runde nicht parieren können. */
  ohneParade?: string[];
}

type OhneZuordnung<T> = T extends unknown ? Omit<T, "id" | "figurId" | "spielerId"> : never;

export const PROBENWERTE = [...EIGENSCHAFTEN, "attacke", "parade"] as const;
export type Probenwert = (typeof PROBENWERTE)[number];

const WERT_NAMEN: Record<Probenwert, string> = {
  mut: "Mut",
  klugheit: "Klugheit",
  charisma: "Charisma",
  geschicklichkeit: "Geschicklichkeit",
  koerperkraft: "Körperkraft",
  attacke: "Attacke",
  parade: "Parade",
};

export const AENDERBARE_FELDER = [
  "lebensenergie",
  "astralenergie",
  "silbertaler",
  "abenteuerpunkte",
  "attacke",
  "parade",
  "ruestungsschutz",
  ...EIGENSCHAFTEN,
] as const;
export type AenderbaresFeld = (typeof AENDERBARE_FELDER)[number];

/** Wie ausführlich der Spielleiter Kampfrunden erzählt; die Runde stellt das am Tisch ein. */
export const KAMPFSTILE = ["knapp", "normal", "episch"] as const;
export type Kampfstil = (typeof KAMPFSTILE)[number];

type Phase = "vorbereitung" | "spiel" | "beendet";

/** Unter dieser Wahrscheinlichkeit warnt der Server vor einem Zauber. */
const KAUM_AUSSICHT = 0.25;

interface Verwahrung {
  figurId: string;
  ort: string;
  waffen: Waffe[];
  inventar: Gegenstand[];
  silbertaler: number;
}

const GELD = "Silbertaler";
const gleichnamig = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const aufzaehlung = (v: Pick<Verwahrung, "waffen" | "inventar" | "silbertaler">) =>
  [
    ...v.waffen.map((w) => w.name),
    ...v.inventar.map((g) => (g.anzahl > 1 ? `${g.anzahl} ${g.name}` : g.name)),
    ...(v.silbertaler ? [`${v.silbertaler} ${GELD}`] : []),
  ].join(", ");

interface Stand {
  phase: Phase;
  spieler: Spieler[];
  figuren: Figur[];
  npcs: NpcInstanz[];
  aktuelleSzeneId: string;
  chronik: string[];
  besucht: string[];
  /** Nicht betretene Szenen, deren NPCs schon im Spiel sind, weil einer davon versetzt wurde. */
  bevoelkert?: string[];
  /** Gefundene verborgene Ausgänge im Format "von>nach". */
  entdeckt: string[];
  anforderungen: Anforderung[];
  /** Was der Spielleiter beim nächsten Zug erfährt. */
  posteingang: string[];
  /** Nur false schaltet ab, dass der Spielleiter auf die Reaktion aller Spieler wartet. */
  abwarten?: boolean;
  /** Wer seit dem letzten Zug des Spielleiters reagiert hat (Schlüssel: Spieler-ID). */
  reaktionen?: Record<string, "gesagt" | "keine">;
  /** Der nächste Zug beginnt, ohne auf die übrigen Spieler zu warten. */
  freigabe?: boolean;
  zaehler: number;
  kampf?: Kampfrunde;
  kampfstil?: Kampfstil;
  /** Aufstellung in der aktuellen Szene: Helden- und NPC-IDs auf Feldern des Plans. Nur Anschauung. */
  positionen?: Record<string, Feld>;
  /** IDs der Handzettel, die die Runde schon bekommen hat. */
  handzettel?: string[];
  /** Der Spielleiter will abschließen; "bereit", sobald die Spieler danach noch einmal zu Wort kamen. */
  schluss?: "vorgemerkt" | "bereit";
  /** Den Helden abgenommene Ausrüstung, die sie zurückbekommen können. */
  verwahrt?: Verwahrung[];
  /** Helden in der Reihenfolge ihrer letzten Gelegenheit (Probe, Zauber oder Hinweis an den Spielleiter), die jüngste zuletzt. */
  gelegenheiten?: string[];
  /** Züge mit Ansagen der Spieler, seit zuletzt ein Spieler würfeln musste. */
  zuegeOhneWurf?: number;
  /** Zauber mit kaum Aussicht, vor denen gewarnt wurde: Schlüssel aus Held, Zauber und Art des Opfers. */
  zauberwarnungen?: Record<string, "gewarnt" | "bestaetigt">;
}

/** Ansage eines Spielers im Posteingang, im Unterschied zu Würfen und Meldungen des Servers. */
export const istAnsage = (post: string): boolean => /^\[[^\]]*, gespielt von /.test(post);

export interface OffeneAnforderung {
  id: number;
  figurId: string;
  figurName: string;
  wuerfel: string;
  text: string;
  /** Gesetzt bei einer Kampfrunde: welche Würfel auf einmal einzutragen sind. */
  kampf?: { attacke: boolean; parade: boolean; trefferpunkte?: string; waffe?: string; ziel?: string; hinweise?: string[] };
}

export interface GruppenEintrag {
  figurId: string;
  name: string;
  heldentyp: string;
  spieler: string;
  zustand: Zustand;
  /** Sieht die ganze Runde: die Treffer stehen ohnehin für alle im Protokoll. */
  lebensenergie: { aktuell: number; max: number };
}

export interface Reaktion {
  figurId: string;
  name: string;
  art: "offen" | "gesagt" | "keine";
}

interface SichtBasis {
  phase: Phase;
  /** Erst nach dem Ende des Abenteuers. */
  schluss?: Schlusstafel;
  /** Wartet der Spielleiter, bis alle Spieler reagiert haben? */
  abwarten: boolean;
  /** Stand der Reaktionen aller handlungsfähigen Helden; leer, wenn nicht abgewartet wird oder noch jemand würfeln muss. */
  reaktionen: Reaktion[];
  kampfstil: Kampfstil;
  abenteuer: string;
  gruppe: GruppenEintrag[];
  szene?: ReturnType<typeof spielersicht>;
  /** Fehlt, solange die Helden keinen Raum mit Grundriss betreten haben. */
  karte?: KartenSicht;
  /** Fehlt, wenn zum Abenteuer keine Bilder vorliegen. */
  bilder?: BilderSicht;
  /** Gezeigte Handzettel; das Bild fehlt, wenn keins vorliegt. */
  handzettel: { id: string; titel: string; beschreibung: string; bild?: string }[];
  anforderungen: OffeneAnforderung[];
}

/** Bilder, die schon gezeigt werden dürfen: betretene Szenen und Figuren, die hier zu sehen sind. */
export interface BilderSicht {
  /** Adresse des Bildes je betretener Szene. */
  szenen: Record<string, string>;
  /** Figuren in der aktuellen Szene, je Vorlage ein Bild. */
  figuren: { name: string; bild: string; anzahl: number; besiegt: boolean }[];
}
export interface SpielerSicht extends SichtBasis {
  rolle: "spieler";
  spieler: { id: string; name: string };
  figur?: Figur;
}
export interface TischSicht extends SichtBasis {
  rolle: "tisch";
}
export interface LeitungSicht extends SichtBasis {
  rolle: "leitung";
  spieler: { id: string; name: string; token: string; held?: string }[];
}
export type Sicht = SpielerSicht | TischSicht | LeitungSicht;

/**
 * Der Spielzustand und alle erlaubten Änderungen daran. Der Spielleiter (LLM)
 * kommt nur über diese Methoden an den Zustand; die Regeln rechnet `src/regeln`.
 */
export class Spiel {
  private stand: Stand;
  beiEreignis?: (e: Ereignis) => void;
  beiAenderung?: () => void;

  constructor(
    readonly abenteuer: Abenteuer,
    private speicher: Speicher,
    /** Würfel des Spielleiters (für NPCs); die Spieler würfeln selbst. */
    private zufall: (seiten: number) => number = (seiten) => 1 + Math.floor(Math.random() * seiten),
  ) {
    this.stand = speicher.lies<Stand>("stand") ?? {
      phase: "vorbereitung",
      spieler: [],
      figuren: [],
      npcs: [],
      aktuelleSzeneId: abenteuer.startSzeneId,
      chronik: [],
      besucht: [],
      entdeckt: [],
      anforderungen: [],
      posteingang: [],
      zaehler: 0,
    };
    // Spielstände aus der Zeit vor der Karte: die Helden einmal aufstellen.
    if (this.stand.phase === "spiel" && !this.stand.figuren.some((f) => this.stand.positionen?.[f.id])) this.stelleHeldenAuf();
  }

  // ---------------------------------------------------------------- Abfragen

  get phase(): Phase {
    return this.stand.phase;
  }
  get offeneAnforderungen(): readonly Anforderung[] {
    return this.stand.anforderungen;
  }
  get hatPost(): boolean {
    return this.stand.posteingang.length > 0;
  }
  get abwarten(): boolean {
    return this.stand.abwarten !== false;
  }

  /**
   * Ist der Spielleiter dran? Würfe, Kampfrunden und Nachrichten der Leitung gehen sofort an ihn. Ansagen der Spieler
   * sammeln sich, bis jeder handlungsfähige Held reagiert hat oder jemand für alle spricht.
   */
  get meisterIstDran(): boolean {
    const post = this.stand.posteingang;
    if (this.stand.freigabe) return true;
    if (!this.abwarten || post.some((p) => !istAnsage(p))) return post.length > 0;
    const hatReaktion = post.length > 0 || Object.keys(this.stand.reaktionen ?? {}).length > 0;
    return hatReaktion && this.reaktionen().every((x) => x.art !== "offen");
  }

  private reaktionen(): Reaktion[] {
    return this.stand.figuren
      .filter((f) => zustand(f.lebensenergie.aktuell) === "handlungsfaehig")
      .map((f) => ({ figurId: f.id, name: f.name, art: this.stand.reaktionen?.[f.spielerId] ?? "offen" }));
  }

  abwartenSetzen(an: boolean): void {
    this.stand.abwarten = an;
    this.speichere();
  }

  /** Der Spieler will gerade nichts tun; auf ihn wird nicht länger gewartet. */
  keineReaktion(spielerId: string): void {
    if (this.stand.phase !== "spiel") throw new Error("Das Spiel läuft gerade nicht.");
    if (!this.figurVon(spielerId)) throw new Error("Erst einen Helden erschaffen.");
    if (this.stand.anforderungen.length) throw new Error("Erst wird noch gewürfelt.");
    this.stand.reaktionen = { [spielerId]: "keine", ...this.stand.reaktionen };
    this.speichere();
  }

  /** Der Tisch wartet nicht auf die Übrigen. */
  nichtWarten(): void {
    if (this.stand.phase !== "spiel") throw new Error("Das Spiel läuft gerade nicht.");
    this.stand.freigabe = true;
    this.speichere();
  }
  spielerMitToken(token: string): Spieler | undefined {
    return this.stand.spieler.find((s) => s.token === token);
  }
  figurVon(spielerId: string): Figur | undefined {
    return this.stand.figuren.find((f) => f.spielerId === spielerId);
  }
  ereignisseFuer(spielerId?: string): Ereignis[] {
    return this.speicher.ereignisse().filter((e) => sichtbar(e, spielerId));
  }

  // ------------------------------------------------------------ Vorbereitung

  spielerAnlegen(name: string): Spieler {
    name = name.trim();
    if (!name) throw new Error("Der Spieler braucht einen Namen.");
    const spieler = { id: `spieler_${++this.stand.zaehler}`, name, token: randomBytes(6).toString("hex") };
    this.stand.spieler.push(spieler);
    this.speichere();
    return spieler;
  }

  /** Nimmt einen Spieler samt Held und offenen Würfen aus dem Spiel; sein Link gilt danach nicht mehr. */
  spielerEntfernen(spielerId: string): void {
    const spieler = this.spieler(spielerId);
    const figur = this.figurVon(spielerId);
    this.stand.spieler = this.stand.spieler.filter((s) => s.id !== spielerId);
    this.stand.figuren = this.stand.figuren.filter((f) => f.spielerId !== spielerId);
    if (this.stand.kampf) this.kampfrundeStreichen("Ein Spieler hat die Runde verlassen.");
    this.stand.anforderungen = this.stand.anforderungen.filter((a) => a.spielerId !== spielerId);
    if (figur) {
      this.ereignis("alle", { art: "system", text: `${spieler.name} und ${figur.name} haben die Runde verlassen.` });
      if (this.stand.phase === "spiel") {
        this.stand.posteingang.push(
          `[Gruppe] ${figur.name} (${figur.id}) hat die Gruppe verlassen und nimmt nicht mehr teil; offene Würfe dieser Figur entfallen.`,
        );
      }
    }
    this.speichere();
  }

  heldErschaffen(spielerId: string, eingabe: HeldEingabe): { figur: Figur; offen: string[] } {
    const spieler = this.spieler(spielerId);
    const vorhanden = this.figurVon(spielerId);
    if (vorhanden && this.stand.phase !== "vorbereitung") {
      throw new Error("Im laufenden Spiel kann der Held nicht neu erschaffen werden.");
    }
    const ergebnis = erschaffeHeld(vorhanden?.id ?? `held_${++this.stand.zaehler}`, spielerId, eingabe);
    this.stand.figuren = this.stand.figuren.filter((f) => f.spielerId !== spielerId).concat(ergebnis.figur);
    this.ereignis("alle", {
      art: "system",
      text: `${spieler.name} spielt ${ergebnis.figur.name} (${ergebnis.figur.heldentyp}).`,
    });
    if (this.stand.phase === "spiel") {
      this.stand.posteingang.push(`[Neu in der Gruppe] ${ergebnis.figur.name} (${ergebnis.figur.id}) stößt dazu.`);
    }
    this.speichere();
    return ergebnis;
  }

  /** Beginnt das Abenteuer; der Auftakt landet im Posteingang des Spielleiters. */
  starten(): void {
    if (this.stand.phase !== "vorbereitung") throw new Error("Das Spiel läuft bereits.");
    if (!this.stand.figuren.length) throw new Error("Noch kein Held erschaffen.");
    this.stand.phase = "spiel";
    this.betrete(this.abenteuer.startSzeneId);
    this.stand.posteingang.push(
      `[Spielbeginn] Eröffne das Abenteuer für die Gruppe. Meistersicht der Startszene:\n${JSON.stringify(this.meisterSicht())}`,
    );
    this.ereignis("alle", { art: "system", text: `Das Abenteuer "${this.abenteuer.titel}" beginnt.` });
    this.speichere();
  }

  // ------------------------------------------------------- Eingaben der Spieler

  /** `fuerAlle`: Die Ansage gilt für die ganze Gruppe, auf die anderen Spieler wird nicht gewartet. */
  aktion(spielerId: string, text: string, fuerAlle = false): void {
    text = text.trim();
    if (!text) return;
    if (this.stand.phase !== "spiel") throw new Error("Das Spiel läuft gerade nicht.");
    const spieler = this.spieler(spielerId);
    const figur = this.figurVon(spielerId);
    if (!figur) throw new Error("Erst einen Helden erschaffen.");
    this.ereignis("alle", { art: "aktion", spielerId, name: fuerAlle ? `${figur.name} (für alle)` : figur.name, text });
    this.stand.reaktionen = { ...this.stand.reaktionen, [spielerId]: "gesagt" };
    if (fuerAlle) this.stand.freigabe = true;
    if (this.stand.schluss) this.stand.schluss = "bereit";
    const warnungen = this.stand.zauberwarnungen ?? {};
    for (const k of Object.keys(warnungen)) warnungen[k] = "bestaetigt";
    this.stand.posteingang.push(`[${figur.name} (${figur.id}), gespielt von ${spieler.name}${fuerAlle ? ", für die ganze Gruppe" : ""}]: ${text}${this.zauberauskunft(figur, text)}`);
    this.speichere();
  }

  /** Ein Spieler gibt das Ergebnis eines angeforderten Wurfs ein. */
  /**
   * `augen` ist, was die Würfel zeigen. Einen Zuschlag oder Abzug der Notation
   * (das "+1" in 1W6+1) rechnet der Server dazu, nicht der Spieler.
   */
  wurfEintragen(spielerId: string, anforderungId: number, augen: number): void {
    const a = this.stand.anforderungen.find((x) => x.id === anforderungId);
    if (!a) throw new Error("Dieser Wurf ist nicht mehr offen.");
    if (a.spielerId !== spielerId) throw new Error("Dieser Wurf gehört einem anderen Spieler.");
    if (a.art === "kampf") throw new Error("Für die Kampfrunde bitte alle Würfel zusammen eintragen.");
    const wurf = parseWurf(a.wuerfel);
    const blank = { ...wurf, bonus: 0 };
    if (!istMoeglichesErgebnis(blank, augen)) {
      const { min, max } = wurfBereich(blank);
      throw new Error(`${wurf.anzahl}W${wurf.seiten} zeigt nur ${min} bis ${max} Augen.`);
    }
    const ergebnis = augen + wurf.bonus;
    const figur = this.figur(a.figurId);
    const fertig = (oeffentlich: string, fuerMeister = oeffentlich) => {
      this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.id !== a.id);
      this.ereignis("alle", { art: "wurf", figurId: figur.id, text: oeffentlich });
      this.stand.posteingang.push(`[Wurf] ${fuerMeister}`);
    };

    switch (a.art) {
      case "probe": {
        const p = werteProbe(a.wert, ergebnis, a.zuschlag);
        const zuschlag = a.zuschlag ? ` ${a.zuschlag > 0 ? "+" : "-"}${Math.abs(a.zuschlag)}` : "";
        fertig(
          `${figur.name}: Probe auf ${a.wertName} ${a.wert}${zuschlag}, Wurf ${ergebnis}: ${p.gelungen ? "gelungen" : "misslungen"}.`,
        );
        break;
      }
      case "wurf":
        fertig(`${figur.name} würfelt ${a.wuerfel} (${a.grund}): ${wurf.bonus ? `${augen} gewürfelt, macht ${ergebnis}` : ergebnis}.`);
        break;
      case "zauber": {
        const r = this.werteZauberAus(figur, a.zauberId, a.zielId, a.menge, ergebnis);
        fertig(r.oeffentlich, r.fuerMeister);
        break;
      }
      case "attacke": {
        const npc = this.npc(a.npcId);
        const werte = this.werte(npc);
        const ersterWurf = a.attackeWurf === undefined;
        if (ersterWurf) {
          a.attackeWurf = ergebnis;
          if (!a.ohneParade) a.paradeWurf = this.zufall(20);
        }
        const r = werteAngriff({
          attacke: figur.attacke + (a.waffe.attacke ?? 0),
          attackeWurf: a.attackeWurf as number,
          parade: a.ohneParade ? undefined : werte.parade,
          paradeWurf: a.paradeWurf,
          trefferpunkte: a.waffe.trefferpunkte,
          trefferpunkteWurf: ersterWurf ? undefined : ergebnis,
          ruestungsschutz: werte.ruestungsschutz,
        });
        if (r.ausgang === "verfehlt") {
          fertig(`${figur.name} greift ${npc.name} an (Attacke ${figur.attacke + (a.waffe.attacke ?? 0)}, Wurf ${ergebnis}) und verfehlt.`);
        } else if (r.ausgang === "pariert") {
          fertig(`${figur.name} greift ${npc.name} an (Wurf ${a.attackeWurf}): ${npc.name} pariert.${this.pruefeBruch(figur, a.waffe)}`);
        } else if (r.ausgang === "trefferpunkte_fehlen") {
          a.wuerfel = a.waffe.trefferpunkte;
          a.text = `Treffer! Würfle die Trefferpunkte für ${a.waffe.name} (${a.waffe.trefferpunkte}).`;
          this.ereignis("alle", {
            art: "wurf",
            figurId: figur.id,
            text: `${figur.name} trifft ${npc.name} (Wurf ${a.attackeWurf}). Trefferpunkte folgen.`,
          });
        } else if (r.ausgang === "treffer" && npc.lebensenergie) {
          npc.lebensenergie.aktuell -= r.schadenspunkte;
          const le = npc.lebensenergie.aktuell;
          fertig(
            `${figur.name} trifft ${npc.name} mit ${a.waffe.name}: ${r.trefferpunkte} Trefferpunkte.`,
            `${figur.name} trifft ${npc.name} (${npc.id}) mit ${a.waffe.name}: ${r.trefferpunkte} Trefferpunkte, ${r.schadenspunkte} Schadenspunkte. ${npc.name} hat noch ${le} Lebenspunkte${le <= 0 ? " und ist besiegt" : ""}.`,
          );
        }
        break;
      }
      case "parade": {
        const npc = this.npc(a.npcId);
        const waffe = besteZurParade(figur.waffen);
        const parade = figur.parade + (waffe?.parade ?? 0);
        const p = werteProbe(parade, ergebnis);
        if (p.gelungen) {
          fertig(`${figur.name} pariert den Angriff von ${npc.name} (Parade ${parade}, Wurf ${ergebnis}).${this.pruefeBruch(figur, waffe)}`);
        } else {
          const treffer = this.npcTrifft(npc, figur);
          fertig(`${figur.name} kann nicht parieren (Wurf ${ergebnis}). ${treffer}`);
        }
        break;
      }
    }
    this.speichere();
  }

  /** Der Spieler lässt den Server für sich würfeln; das Ergebnis zählt sofort. */
  wuerfleFuer(spielerId: string, anforderungId: number): void {
    const a = this.stand.anforderungen.find((x) => x.id === anforderungId);
    if (!a) throw new Error("Dieser Wurf ist nicht mehr offen.");
    if (a.spielerId !== spielerId) throw new Error("Dieser Wurf gehört einem anderen Spieler.");
    const augen = (notation: string) => this.wuerfle(notation) - parseWurf(notation).bonus;
    if (a.art === "kampf") {
      this.kampfwurfEintragen(spielerId, a.id, {
        attacke: a.attacke && augen("1W20"),
        parade: a.parade ? augen("1W20") : undefined,
        trefferpunkte: a.attacke && augen(a.attacke.waffe.trefferpunkte),
      });
    } else this.wurfEintragen(spielerId, a.id, augen(a.wuerfel));
  }

  anforderungAbbrechen(anforderungId: number): void {
    const a = this.stand.anforderungen.find((x) => x.id === anforderungId);
    if (!a) return;
    if (a.art === "kampf") return this.kampfrundeStreichen("Die Leitung hat einen Wurf gestrichen.");
    this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.id !== anforderungId);
    this.stand.posteingang.push(`[Wurf] Die Runde hat diesen Wurf gestrichen: ${a.text}`);
    this.ereignis("alle", { art: "system", text: `Wurf gestrichen: ${a.text}` });
    this.speichere();
  }

  /** Übergibt dem Spielleiter alles, was seit seinem letzten Zug geschehen ist. */
  holePost(): string[] {
    const post = this.stand.posteingang;
    // Bei reinen Würfen und Kampfrunden hat niemand auf eine Ansage gewartet.
    const stumm = this.reaktionen().filter((x) => x.art !== "gesagt").map((x) => x.name);
    if (this.abwarten && stumm.length && (this.stand.freigabe || Object.keys(this.stand.reaktionen ?? {}).length) && post.every(istAnsage)) {
      post.push(`[Ohne eigene Ansage] ${stumm.join(", ")}`);
    }
    this.stand.posteingang = [];
    this.stand.reaktionen = {};
    this.stand.freigabe = false;
    this.speichere();
    return post;
  }

  /** Wer am längsten nicht im Mittelpunkt stand und handeln kann; rückt damit selbst ans Ende der Reihe. */
  naechsteGelegenheit(): Figur | undefined {
    const rang = (f: Figur) => this.stand.gelegenheiten?.indexOf(f.id) ?? -1;
    const dran = this.stand.figuren
      .filter((f) => zustand(f.lebensenergie.aktuell) === "handlungsfaehig")
      .reduce<Figur | undefined>((x, y) => (!x || rang(y) < rang(x) ? y : x), undefined);
    if (dran) {
      this.merkeGelegenheit(dran.id);
      this.speichere();
    }
    return dran;
  }

  /** Zählt einen Zug mit Ansagen und sagt, wie viele davor ohne Wurf eines Spielers vergangen sind. */
  zaehleZugOhneWurf(): number {
    const bisher = this.stand.zuegeOhneWurf ?? 0;
    this.stand.zuegeOhneWurf = bisher + 1;
    this.speichere();
    return bisher;
  }

  private merkeGelegenheit(figurId: string): void {
    this.stand.gelegenheiten = [...(this.stand.gelegenheiten ?? []).filter((id) => id !== figurId), figurId];
  }

  // ------------------------------------------------ Werkzeuge des Spielleiters

  erzaehle(text: string): void {
    this.ereignis("alle", { art: "erzaehlung", text });
  }

  systemmeldung(text: string): void {
    this.ereignis("alle", { art: "system", text });
  }

  probeAnfordern(figurId: string, wert: Probenwert, zuschlag: number, grund: string): string {
    const figur = this.figur(figurId);
    const zahl = wert === "attacke" || wert === "parade" ? figur[wert] : figur.eigenschaften[wert];
    const name = WERT_NAMEN[wert];
    this.merkeGelegenheit(figurId);
    const erschwernis = zuschlag ? ` ${zuschlag > 0 ? "+" : "-"}${Math.abs(zuschlag)}` : "";
    this.fordereAn(figur, {
      art: "probe",
      wertName: name,
      wert: zahl,
      zuschlag,
      wuerfel: "1W20",
      text: `${grund}: Probe auf ${name}${erschwernis} mit 1W20`,
    });
    return `Probe auf ${name} (${zahl}) von ${figur.name} angefordert. Das Ergebnis kommt als Nachricht.`;
  }

  wurfAnfordern(figurId: string, wuerfel: string, grund: string): string {
    const figur = this.figur(figurId);
    parseWurf(wuerfel);
    this.fordereAn(figur, { art: "wurf", grund, wuerfel, text: `${grund}: würfle ${wuerfel}` });
    return `Wurf ${wuerfel} von ${figur.name} angefordert. Das Ergebnis kommt als Nachricht.`;
  }

  /**
   * Ein Held zaubert nach der Regel, die zum Zauber hinterlegt ist. Muss der Spieler würfeln,
   * kommt das Ergebnis als Nachricht, sonst wirkt der Zauber sofort. Hat der Zauber kaum Aussicht,
   * wird der Spieler erst gewarnt; gezaubert wird nach seiner nächsten Ansage (eigene Festlegung).
   * `nurPruefen` nennt Kosten und Aussicht, ohne zu zaubern.
   */
  zaubern(figurId: string, zauberId: string, zielId?: string, menge?: number, nurPruefen = false): string {
    const figur = this.figur(figurId);
    if (zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") throw new Error(`${figur.name} ist nicht handlungsfähig.`);
    const { zauber, regel } = this.zauberregel(figur, zauberId);
    if (this.stand.anforderungen.some((a) => a.art === "zauber" && a.figurId === figurId)) {
      throw new Error(`${figur.name} zaubert gerade schon; das Ergebnis kommt als Nachricht.`);
    }
    if (regel.menge && (menge === undefined || menge < 1)) throw new Error(`${zauber.id} braucht eine Menge über 0: ${regel.menge.was}.`);
    if (!regel.menge && menge !== undefined) throw new Error(`${zauber.id} hat keine Menge.`);
    const wurf = regel.wurf?.replace("(stufe)", String(figur.stufe));
    const hoechstens = (notation?: string) => notation && wurfBereich(parseWurf(notation)).max;
    // Vor dem Würfeln muss der teuerste Ausgang bezahlbar sein (eigene Festlegung).
    const werte = this.zauberwerte(figur, regel, zielId, menge, hoechstens(wurf) || undefined, hoechstens(regel.gegenwurf) || undefined);
    if (regel.menge?.max !== undefined && (menge ?? 0) > rechne(regel.menge.max, werte)) {
      throw new Error(`${zauber.id}: höchstens ${rechne(regel.menge.max, werte)} (${regel.menge.was}).`);
    }
    const kosten = Math.ceil(rechne(regel.kosten, werte));
    const asp = figur.astralenergie?.aktuell ?? 0;
    if (asp < Math.max(1, kosten)) throw new Error(`${figur.name} hat nur ${asp} Astralpunkte, nötig sind ${wurf ? "bis zu " : ""}${Math.max(1, kosten)}.`);
    const aussicht = this.zauberaussicht(figur, regel, zielId, menge, wurf);
    const auskunft = `Kosten: ${aussicht.kosten} von ${asp} Astralpunkten, auch wenn er misslingt. ${aussicht.wort ? `Aussicht: ${aussicht.wort}.` : "Er gelingt sicher."}`;
    if (nurPruefen) return `Noch nicht gezaubert. ${zauber.formel} ${auskunft} Sag das dem Spieler in eigenen Worten, ohne Zahlen über das Opfer.`;
    if (aussicht.chance < KAUM_AUSSICHT) {
      const schluessel = this.warnschluessel(figurId, zauberId, zielId);
      const warnungen = (this.stand.zauberwarnungen ??= {});
      if (warnungen[schluessel] !== "bestaetigt") {
        warnungen[schluessel] = "gewarnt";
        this.speichere();
        return `Noch nicht gezaubert, nichts ist abgezogen. ${auskunft} Lass ${figur.name} spüren, wie es steht, ohne Zahlen über das Opfer, und frag, ob es trotzdem sein soll oder etwas anderes. Bleibt der Spieler in seiner nächsten Ansage dabei, rufe zaubern noch einmal auf.`;
      }
    }
    this.merkeGelegenheit(figurId);
    if (wurf) {
      this.fordereAn(figur, { art: "zauber", zauberId, zielId, menge, wuerfel: wurf, text: `${zauber.formel} Würfle ${wurf}${aussicht.wort ? ` (Aussicht: ${aussicht.wort})` : ""}` });
      return `Wurf ${wurf} von ${figur.name} angefordert. Ob der Zauber gelingt, kommt als Nachricht; Astralpunkte und Wirkung rechnet der Server ab.`;
    }
    const r = this.werteZauberAus(figur, zauberId, zielId, menge);
    this.ereignis("alle", { art: "wurf", figurId, text: r.oeffentlich });
    this.speichere();
    return r.fuerMeister;
  }

  private warnschluessel(figurId: string, zauberId: string, zielId?: string): string {
    const art = this.stand.npcs.find((n) => n.id === zielId)?.vorlageId ?? zielId ?? "";
    return `${figurId}|${zauberId}|${art}`;
  }

  /**
   * Nennt ein Zauberkundiger einen seiner Zauber, stehen Kosten und Aussicht gleich in der Nachricht:
   * Von selbst sieht der Spielleiter nicht nach und verspricht sonst zu viel.
   */
  private zauberauskunft(figur: Figur, text: string): string {
    const asp = figur.astralenergie?.aktuell;
    if (asp === undefined) return "";
    const klein = text.toLowerCase();
    const zeilen: string[] = [];
    for (const z of zauberVon(figur.heldentyp)) {
      const { regel } = z;
      if (!regel || regel.menge || !klein.includes(z.formel.split(/[^\p{L}]/u)[0]!.toLowerCase())) continue;
      const zeile = (zielId?: string) => {
        const { wort, kosten, chance } = this.zauberaussicht({ ...figur, astralenergie: { aktuell: Infinity, max: Infinity } }, regel, zielId, undefined, regel.wurf?.replace("(stufe)", String(figur.stufe)));
        // Mit dieser Auskunft gilt der Spieler als gewarnt; seine nächste Ansage genügt dann.
        if (chance < KAUM_AUSSICHT) (this.stand.zauberwarnungen ??= {})[this.warnschluessel(figur.id, z.id, zielId)] ??= "gewarnt";
        return `kostet ${kosten} Astralpunkte (vorhanden: ${asp}), ${wort ? `Aussicht: ${wort}` : "gelingt sicher"}`;
      };
      if (!brauchtZiel(regel)) {
        zeilen.push(`${z.id}: ${zeile()}.`);
        continue;
      }
      const jeArt = new Map(
        this.stand.npcs
          .filter((n) => this.stand.besucht.includes(n.szeneId) && (n.lebensenergie?.aktuell ?? 0) > 0)
          .map((n) => [`${n.vorlageId} ${n.szeneId}`, n]),
      );
      for (const n of jeArt.values()) zeilen.push(`${z.id} gegen ${n.name} in ${n.szeneId}: ${zeile(n.id)}.`);
    }
    if (!zeilen.length) return "";
    return `\n<zauberauskunft>\n${zeilen.join("\n")}\nFragt der Spieler danach oder bietest du den Zauber an, nenne beides, die Aussicht in eigenen Worten (keine, kaum, ungewiss, gut). Versprich keine Wirkung, die noch vom Wurf abhängt.\n</zauberauskunft>`;
  }

  /** Geht alle Würfe durch: Wie wahrscheinlich gelingt der Zauber, und was kostet er? `wort` fehlt, wenn er sicher gelingt. */
  private zauberaussicht(figur: Figur, regel: ZauberRegel, zielId?: string, menge?: number, wurf?: string) {
    const eigene = wurf ? augenverteilung(parseWurf(wurf)) : new Map([[undefined, 1]]);
    const andere = regel.gegenwurf ? augenverteilung(parseWurf(regel.gegenwurf)) : new Map([[undefined, 1]]);
    const asp = figur.astralenergie?.aktuell ?? 0;
    let chance = 0;
    const kosten: number[] = [];
    for (const [w, p] of eigene) {
      for (const [g, q] of andere) {
        const werte = this.zauberwerte(figur, regel, zielId, menge, w, g);
        if (regel.gelingt === undefined || rechne(regel.gelingt, werte) > 0) chance += p * q;
        kosten.push(Math.min(asp, Math.max(0, Math.ceil(rechne(regel.kosten, werte)))));
      }
    }
    const [min, max] = [Math.min(...kosten), Math.max(...kosten)];
    const wort = chance > 0.999 ? undefined : chance <= 0 ? "keine" : chance < KAUM_AUSSICHT ? "kaum" : chance < 0.6 ? "ungewiss" : "gut";
    return { chance, wort, kosten: min === max ? `${min}` : `${min} bis ${max} (je nach Wurf)` };
  }

  private zauberregel(figur: Figur, zauberId: string): { zauber: ZauberDaten; regel: ZauberRegel } {
    const bekannt = zauberVon(figur.heldentyp);
    const zauber = bekannt.find((z) => z.id === zauberId);
    if (!zauber) throw new Error(`${figur.name} beherrscht ${zauberId} nicht. Möglich: ${bekannt.map((z) => z.id).join(", ") || "keine Zauber"}`);
    if (!zauber.regel) throw new Error(`Für ${zauberId} ist keine Regel hinterlegt: entscheide selbst, mit wurf_anfordern und wert_aendern.`);
    return { zauber, regel: zauber.regel };
  }

  private zauberwerte(figur: Figur, regel: ZauberRegel, zielId?: string, menge?: number, wurf?: number, gegenwurf?: number) {
    const werte: Record<string, number | undefined> = {
      ...figur.eigenschaften,
      stufe: figur.stufe,
      asp: figur.astralenergie?.aktuell ?? 0,
      menge,
      wurf,
      gegenwurf,
    };
    if (!brauchtZiel(regel)) return werte;
    if (!zielId) throw new Error("Dieser Zauber braucht ein Ziel (ID eines Helden oder NPC).");
    const held = this.stand.figuren.find((f) => f.id === zielId);
    if (held) {
      werte.ziel_mut = held.eigenschaften.mut;
      werte.ziel_mk = magieAnfaelligkeit(held.eigenschaften.klugheit, held.stufe);
      werte.ziel_fehlende_le = held.lebensenergie.max - held.lebensenergie.aktuell;
      return werte;
    }
    const npc = this.npc(zielId);
    const vorlage = this.vorlage(npc.vorlageId).werte;
    werte.ziel_mut = vorlage?.mut;
    werte.ziel_mk = vorlage?.monsterklasse;
    // Wer keine Lebensenergie führt, nimmt jede Heilung an; sie wirkt nur in der Erzählung.
    werte.ziel_fehlende_le = npc.lebensenergie ? npc.lebensenergie.max - npc.lebensenergie.aktuell : Number.MAX_SAFE_INTEGER;
    if (!vorlage && JSON.stringify(regel).match(/ziel_mut|ziel_mk/)) {
      throw new Error(`${npc.name} hat im Abenteuer keine Kampfwerte, der Zauber lässt sich nicht auswerten: entscheide selbst, mit wurf_anfordern und wert_aendern.`);
    }
    return werte;
  }

  /** Astralpunkte sind auch bei misslungenem Zauber weg (eigene Festlegung, das Regelbuch schweigt). */
  private werteZauberAus(figur: Figur, zauberId: string, zielId?: string, menge?: number, wurf?: number) {
    const { zauber, regel } = this.zauberregel(figur, zauberId);
    const gegenwurf = regel.gegenwurf ? this.wuerfle(regel.gegenwurf) : undefined;
    const werte = this.zauberwerte(figur, regel, zielId, menge, wurf, gegenwurf);
    const ganz = (formel: string) => Math.max(0, Math.ceil(rechne(formel, werte)));
    const gelungen = regel.gelingt === undefined || rechne(regel.gelingt, werte) > 0;
    // Alles ausrechnen, bevor sich Astral- oder Lebensenergie ändern: die Formeln beziehen sich auf den Stand davor.
    const kosten = Math.min(ganz(regel.kosten), figur.astralenergie?.aktuell ?? 0);
    const schaden = gelungen && regel.schaden !== undefined ? ganz(regel.schaden) : 0;
    const heilung = gelungen && regel.heilung !== undefined ? ganz(regel.heilung) : 0;
    const zahlen = Object.entries(gelungen ? (regel.werte ?? {}) : {}).map(([name, f]) => `${name}: ${rechne(f, werte)}`);

    const ziel = this.stand.figuren.find((f) => f.id === zielId) ?? this.stand.npcs.find((n) => n.id === zielId);
    if (kosten) this.wertAendern(figur.id, "astralenergie", -kosten, zauber.formel);
    const folgen: string[] = [];
    if (ziel?.lebensenergie && (schaden || heilung)) {
      folgen.push(this.wertAendern(ziel.id, "lebensenergie", heilung - schaden, zauber.formel));
      if (!("heldentyp" in ziel) && ziel.lebensenergie.aktuell <= 0) folgen.push(`${ziel.name} ist BESIEGT`);
    }
    const kopf = `${figur.name} zaubert ${zauber.formel}${ziel && ziel !== figur ? ` Ziel: ${ziel.name}.` : ""}`;
    const ausgang = `${wurf === undefined ? "" : `Wurf ${wurf}: `}${gelungen ? "gelungen" : "misslungen"}`;
    const wirkung = [schaden && `${schaden} Schadenspunkte`, heilung && `${heilung} Lebenspunkte geheilt`].filter(Boolean).join(", ");
    return {
      oeffentlich: `${kopf} ${ausgang}${wirkung ? `, ${wirkung}` : ""}.`,
      fuerMeister: [
        `${kopf} ${ausgang}, ${kosten} Astralpunkte sind abgezogen${wirkung ? `, ${wirkung}` : ""}.`,
        ...folgen.map((f) => `${f}.`),
        ...(gelungen ? [`Wirkung: ${zauber.wirkung} Dauer: ${zauber.dauer}.`] : ["Der Zauber hat keine Wirkung."]),
        ...zahlen.map((z) => `${z}.`),
        ...(gelungen && regel.hinweis ? [regel.hinweis] : []),
      ].join(" "),
    };
  }

  /** Ein Held greift einen NPC an: der Spieler würfelt Attacke und Trefferpunkte. */
  attackeAnfordern(figurId: string, npcId: string, waffenName?: string, ohneParade = false): string {
    const figur = this.figur(figurId);
    const npc = this.npc(npcId);
    this.werte(npc);
    if (zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") {
      throw new Error(`${figur.name} ist nicht handlungsfähig.`);
    }
    const waffe = waffenName ? figur.waffen.find((w) => w.name === waffenName) : figur.waffen[0];
    if (!waffe) throw new Error(`${figur.name} führt keine solche Waffe. Vorhanden: ${figur.waffen.map((w) => w.name).join(", ") || "keine"}`);
    this.fordereAn(figur, {
      art: "attacke",
      npcId,
      waffe,
      ohneParade,
      wuerfel: "1W20",
      text: `Angriff auf ${npc.name} mit ${waffe.name}: Attacke mit 1W20`,
    });
    return `Attacke von ${figur.name} auf ${npc.name} angefordert. Das Ergebnis kommt als Nachricht.`;
  }

  /** Ein NPC greift einen Helden an: der Server würfelt für den NPC, der Spieler pariert selbst. */
  npcAngriff(npcId: string, figurId: string, ohneParade = false): string {
    const npc = this.npc(npcId);
    const figur = this.figur(figurId);
    const werte = this.werte(npc);
    if ((npc.lebensenergie?.aktuell ?? 1) <= 0) throw new Error(`${npc.name} ist besiegt.`);
    const attacke = werteProbe(werte.attacke, this.zufall(20));
    if (!attacke.gelungen) {
      const text = `${npc.name} greift ${figur.name} an und verfehlt.`;
      this.ereignis("alle", { art: "wurf", figurId, text });
      return text;
    }
    if (ohneParade || zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") {
      const text = `${npc.name} greift ${figur.name} an. ${this.npcTrifft(npc, figur)}`;
      this.ereignis("alle", { art: "wurf", figurId, text });
      this.speichere();
      return text;
    }
    this.fordereAn(figur, {
      art: "parade",
      npcId,
      wuerfel: "1W20",
      text: `${npc.name} greift dich an: Parade mit 1W20`,
    });
    return `Die Attacke von ${npc.name} gelingt. Parade von ${figur.name} angefordert; das Ergebnis kommt als Nachricht.`;
  }

  /**
   * Eine ganze Kampfrunde in einem Schritt. Der Server würfelt zuerst die
   * Attacken der Gegner; danach weiß er, welcher Held überhaupt parieren muss.
   * Jeder beteiligte Spieler bekommt eine einzige Würfelkarte (Attacke, Parade,
   * Trefferpunkte), alle würfeln gleichzeitig, und ausgewertet wird am Stück.
   */
  kampfrunde(helden: { figurId: string; npcId: string; waffe?: string }[], gegner: { npcId: string; figurId: string; angriff?: string }[], ohneParade: string[] = []): string {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    if (this.stand.kampf) throw new Error("Es läuft schon eine Kampfrunde; ihr Ergebnis kommt als Nachricht.");
    if (!helden.length && !gegner.length) throw new Error("Eine Kampfrunde braucht mindestens einen Angriff.");
    const doppelt = (ids: string[]) => ids.find((id, i) => ids.indexOf(id) !== i);
    const zweimal = doppelt(helden.map((h) => h.figurId));
    if (zweimal) throw new Error(`${zweimal} hat je Kampfrunde nur eine Attacke.`);

    for (const id of ohneParade) if (!this.stand.figuren.some((f) => f.id === id)) this.npc(id);
    const runde: Kampfrunde = { helden: [], gegner: [], wuerfe: {}, ohneParade };
    for (const h of helden) {
      const figur = this.figur(h.figurId);
      const npc = this.npc(h.npcId);
      this.werte(npc);
      if (zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") throw new Error(`${figur.name} ist nicht handlungsfähig.`);
      if ((npc.lebensenergie?.aktuell ?? 1) <= 0) throw new Error(`${npc.name} ist besiegt.`);
      const waffe = h.waffe ? figur.waffen.find((w) => w.name === h.waffe) : figur.waffen[0];
      if (!waffe) throw new Error(`${figur.name} führt keine solche Waffe. Vorhanden: ${figur.waffen.map((w) => w.name).join(", ") || "keine"}`);
      runde.helden.push({ figurId: figur.id, npcId: npc.id, waffe });
    }
    for (const g of gegner) {
      const npc = this.npc(g.npcId);
      this.figur(g.figurId);
      this.werte(npc);
      if ((npc.lebensenergie?.aktuell ?? 1) <= 0) throw new Error(`${npc.name} ist besiegt.`);
      const { attacken = 1, angriffe = [] } = this.werte(npc);
      const eigene = gegner.filter((x) => x.npcId === g.npcId);
      if (eigene.length > attacken) throw new Error(`${npc.id} hat je Kampfrunde nur ${attacken === 1 ? "eine Attacke" : `${attacken} Attacken`}.`);
      if (g.angriff && !angriffe.some((x) => x.name === g.angriff)) {
        throw new Error(`${npc.id} kennt die Angriffsart "${g.angriff}" nicht. Vorhanden: ${angriffe.map((x) => x.name).join(", ") || "keine, bitte weglassen"}`);
      }
      const art = doppelt(eigene.flatMap((x) => x.angriff ?? []));
      if (art) throw new Error(`${npc.id} kann "${art}" je Kampfrunde nur einmal einsetzen.`);
    }
    // Erst nach allen Prüfungen würfeln: ein abgelehnter Aufruf verbraucht keine Würfe.
    for (const g of gegner) runde.gegner.push({ ...g, attackeWurf: this.zufall(20) });
    this.stand.kampf = runde;
    for (const paar of [...runde.helden, ...runde.gegner]) this.stelleNpcZu(paar.npcId, paar.figurId);

    const wartend: string[] = [];
    for (const figur of this.stand.figuren) {
      const angriff = runde.helden.find((h) => h.figurId === figur.id);
      const bedroht =
        !ohneParade.includes(figur.id) &&
        zustand(figur.lebensenergie.aktuell) === "handlungsfaehig" &&
        runde.gegner.some((g) => g.figurId === figur.id && werteProbe(this.werte(this.npc(g.npcId)).attacke, g.attackeWurf).gelungen);
      if (!angriff && !bedroht) continue;
      const teile = [
        angriff && `Attacke auf ${this.npc(angriff.npcId).name} (1W20)`,
        bedroht && "Parade (1W20)",
        angriff && `Trefferpunkte ${angriff.waffe.name} (${angriff.waffe.trefferpunkte})`,
      ].filter(Boolean);
      this.fordereAn(figur, {
        art: "kampf",
        attacke: angriff && { npcId: angriff.npcId, waffe: angriff.waffe },
        parade: bedroht,
        hinweise: [
          ...this.waffenHinweis(figur, angriff?.waffe, bedroht),
          ...(angriff && ohneParade.includes(angriff.npcId)
            ? [`${this.npc(angriff.npcId).name} kann in dieser Runde nicht parieren: Gelingt deine Attacke, sitzt der Treffer.`]
            : []),
          ...(ohneParade.includes(figur.id) ? ["Du kannst in dieser Runde nicht parieren."] : []),
        ],
        wuerfel: "1W20",
        text: `Kampfrunde: ${teile.join(", ")}`,
      });
      wartend.push(figur.name);
    }
    if (!wartend.length) return this.werteKampfrundeAus();
    this.speichere();
    return `Kampfrunde läuft, es würfeln: ${wartend.join(", ")}. Das Ergebnis der ganzen Runde kommt als eine Nachricht "[Kampfrunde]". Beende deinen Zug jetzt ohne Text.`;
  }

  /** Ein Spieler trägt alle seine Würfel für die Kampfrunde ein. Sind alle da, wird die Runde ausgewertet. */
  kampfwurfEintragen(spielerId: string, anforderungId: number, wurf: Kampfwurf): void {
    const a = this.stand.anforderungen.find((x) => x.id === anforderungId);
    if (!a || a.art !== "kampf" || !this.stand.kampf) throw new Error("Dieser Wurf ist nicht mehr offen.");
    if (a.spielerId !== spielerId) throw new Error("Dieser Wurf gehört einem anderen Spieler.");
    const augen = (name: string, wert: number | undefined, notation: string): number => {
      const w = { ...parseWurf(notation), bonus: 0 };
      if (wert === undefined || !istMoeglichesErgebnis(w, wert)) {
        const { min, max } = wurfBereich(w);
        throw new Error(`${name}: ${w.anzahl}W${w.seiten} zeigt ${min} bis ${max} Augen.`);
      }
      return wert;
    };
    this.stand.kampf.wuerfe[a.figurId] = {
      attacke: a.attacke && augen("Attacke", wurf.attacke, "1W20"),
      parade: a.parade ? augen("Parade", wurf.parade, "1W20") : undefined,
      trefferpunkte: a.attacke && augen("Trefferpunkte", wurf.trefferpunkte, a.attacke.waffe.trefferpunkte),
    };
    this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.id !== a.id);
    if (this.stand.anforderungen.some((x) => x.art === "kampf")) {
      this.ereignis("alle", { art: "wurf", figurId: a.figurId, text: `${this.figur(a.figurId).name} hat gewürfelt.` });
      this.speichere();
    } else this.werteKampfrundeAus();
  }

  private kampfrundeStreichen(grund: string): void {
    this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.art !== "kampf");
    delete this.stand.kampf;
    this.stand.posteingang.push(`[Kampfrunde] Gestrichen, nichts davon ist geschehen. ${grund}`);
    this.ereignis("alle", { art: "system", text: "Die Kampfrunde wurde gestrichen." });
    this.speichere();
  }

  /**
   * Wertet die Kampfrunde aus. Reihenfolge: höherer Mut schlägt zuerst (Regelbuch);
   * bei gleichem Mut die Helden zuerst (eigene Festlegung, das Regelbuch ist hier nicht geprüft).
   * Wer vorher fällt, schlägt nicht mehr. Jeder Kämpfer pariert höchstens einmal.
   * Liegt das Ziel eines Helden schon am Boden, trifft sein Schlag einen anderen Gegner dieser Runde, zuerst den,
   * der ihn selbst angreift (eigene Festlegung, das Regelbuch sagt dazu nichts).
   */
  private werteKampfrundeAus(): string {
    const runde = this.stand.kampf;
    if (!runde) throw new Error("Es läuft keine Kampfrunde.");
    delete this.stand.kampf;
    const meister: string[] = [];
    const melde = (oeffentlich: string, fuerMeister = oeffentlich, figurId?: string) => {
      this.ereignis("alle", { art: "wurf", figurId, text: oeffentlich });
      meister.push(`- ${fuerMeister}`);
    };
    const hatPariert = new Set<string>(runde.ohneParade);
    const kampffaehig = (f: Figur) => zustand(f.lebensenergie.aktuell) === "handlungsfaehig";
    const steht = (n: NpcInstanz) => (n.lebensenergie?.aktuell ?? 1) > 0;
    const naechstesZiel = (figurId: string) =>
      [...runde.gegner.filter((g) => g.figurId === figurId), ...runde.gegner, ...runde.helden].map((x) => this.npc(x.npcId)).find(steht);

    const zuege = [
      ...runde.helden.map((h) => ({ mut: this.figur(h.figurId).eigenschaften.mut, held: true, h, g: undefined })),
      ...runde.gegner.map((g) => ({ mut: this.werte(this.npc(g.npcId)).mut, held: false, h: undefined, g })),
    ].sort((x, y) => y.mut - x.mut || Number(y.held) - Number(x.held));

    for (const zug of zuege) {
      if (zug.h) {
        const figur = this.figur(zug.h.figurId);
        const angesagt = this.npc(zug.h.npcId);
        const npc = steht(angesagt) ? angesagt : (naechstesZiel(figur.id) ?? angesagt);
        const werte = this.werte(npc);
        const wurf = runde.wuerfe[figur.id] ?? {};
        const kopf = `${figur.name} -> ${npc.name}${npc === angesagt ? "" : ` (${angesagt.name} lag schon am Boden)`}`;
        const waffe = zug.h.waffe;
        if (!kampffaehig(figur)) melde(`${kopf}: kommt nicht mehr zum Schlag.`, undefined, figur.id);
        else if (!figur.waffen.some((w) => w.name === waffe.name)) melde(`${kopf}: kein Schlag, ${waffe.name} ist zerbrochen.`, undefined, figur.id);
        else if (!steht(npc)) melde(`${kopf}: ${npc.name} liegt schon am Boden.`, undefined, figur.id);
        else if (!werteProbe(figur.attacke + (waffe.attacke ?? 0), wurf.attacke ?? 20).gelungen) melde(`${kopf}: verfehlt (Wurf ${wurf.attacke}).`, undefined, figur.id);
        else if (!hatPariert.has(npc.id) && hatPariert.add(npc.id) && werteProbe(werte.parade, this.zufall(20)).gelungen) {
          melde(`${kopf}: pariert.${this.pruefeBruch(figur, waffe)}`, undefined, figur.id);
        } else {
          const tp = (wurf.trefferpunkte ?? 0) + parseWurf(zug.h.waffe.trefferpunkte).bonus;
          const sp = schadenspunkte(tp, werte.ruestungsschutz);
          let rest = "";
          if (npc.lebensenergie) {
            npc.lebensenergie.aktuell -= sp;
            const le = npc.lebensenergie.aktuell;
            rest = `, ${npc.name} (${npc.id}) hat noch ${le} Lebenspunkte${le <= 0 ? " und ist BESIEGT" : ""}`;
          }
          melde(
            `${kopf}: Treffer mit ${zug.h.waffe.name}, ${tp} Trefferpunkte.`,
            `${kopf}: Treffer mit ${zug.h.waffe.name}, ${tp} Trefferpunkte, ${sp} Schadenspunkte${rest}.`,
            figur.id,
          );
        }
      } else if (zug.g) {
        const npc = this.npc(zug.g.npcId);
        const figur = this.figur(zug.g.figurId);
        const kopf = `${npc.name} -> ${figur.name}${zug.g.angriff ? ` (${zug.g.angriff})` : ""}`;
        if (!steht(npc)) melde(`${kopf}: kommt nicht mehr zum Schlag.`, undefined, figur.id);
        else if (zustand(figur.lebensenergie.aktuell) === "tot") melde(`${kopf}: ${figur.name} ist schon tot.`, undefined, figur.id);
        else if (!werteProbe(this.werte(npc).attacke, zug.g.attackeWurf).gelungen) melde(`${kopf}: verfehlt.`, undefined, figur.id);
        else {
          const parade = runde.wuerfe[figur.id]?.parade;
          const angriffswaffe = runde.helden.find((h) => h.figurId === figur.id)?.waffe.name;
          const waffe = figur.waffen.find((w) => w.name === angriffswaffe) ?? besteZurParade(figur.waffen);
          if (kampffaehig(figur) && parade !== undefined && !hatPariert.has(figur.id) && hatPariert.add(figur.id) && werteProbe(figur.parade + (waffe?.parade ?? 0), parade).gelungen) {
            melde(`${kopf}: pariert (Wurf ${parade}).${this.pruefeBruch(figur, waffe)}`, undefined, figur.id);
          } else {
            const vorher = figur.lebensenergie.aktuell;
            const treffer = this.npcTrifft(npc, figur, zug.g.angriff);
            const halb = figur.lebensenergie.max / 2;
            const zusatz = vorher >= halb && figur.lebensenergie.aktuell < halb && kampffaehig(figur) ? ` ${figur.name} ist unter die halbe Lebensenergie gefallen.` : "";
            melde(treffer, treffer + zusatz, figur.id);
          }
        }
      }
    }
    this.speichere();
    const text = `[Kampfrunde] Fertig ausgewertet, in der Reihenfolge des Geschehens:\n${meister.join("\n")}`;
    // Wurde ohne Spielerwürfe sofort ausgewertet, geht das Ergebnis als Werkzeugantwort zurück.
    if (Object.keys(runde.wuerfe).length) this.stand.posteingang.push(text);
    this.speichere();
    return text;
  }

  /** Verdeckter Wurf des Spielleiters, etwa für Zufallsereignisse. */
  meisterwurf(wuerfel: string): string {
    return `${wuerfel}: ${this.wuerfle(wuerfel)}`;
  }

  /** Ändert einen Zahlenwert um `aenderung` (negativ = Abzug). */
  wertAendern(zielId: string, feld: AenderbaresFeld, aenderung: number, grund: string): string {
    if (!Number.isInteger(aenderung)) throw new Error("Die Änderung muss eine ganze Zahl sein.");
    const npc = this.stand.npcs.find((n) => n.id === zielId);
    if (npc) {
      if (feld !== "lebensenergie" || !npc.lebensenergie) throw new Error("Bei NPCs lässt sich nur die Lebensenergie ändern.");
      const alt = npc.lebensenergie.aktuell;
      npc.lebensenergie.aktuell = Math.min(npc.lebensenergie.max, alt + aenderung);
      this.ereignis([], { art: "wert_geaendert", zielId, feld, alt, neu: npc.lebensenergie.aktuell, grund });
      this.speichere();
      return `${npc.name}: Lebensenergie ${alt} -> ${npc.lebensenergie.aktuell}`;
    }
    const figur = this.figur(zielId);
    let alt: number;
    let neu: number;
    let zusatz = "";
    if (feld === "lebensenergie" || feld === "astralenergie") {
      const topf = figur[feld];
      if (!topf) throw new Error(`${figur.name} hat keine Astralenergie.`);
      alt = topf.aktuell;
      neu = Math.min(topf.max, alt + aenderung);
      if (feld === "astralenergie" && neu < 0) throw new Error(`${figur.name} hat nur ${alt} Astralpunkte.`);
      topf.aktuell = neu;
      if (feld === "lebensenergie") zusatz = ` (${zustand(neu)})`;
    } else if ((EIGENSCHAFTEN as readonly string[]).includes(feld)) {
      const e = feld as Eigenschaft;
      alt = figur.eigenschaften[e];
      neu = figur.eigenschaften[e] = alt + aenderung;
    } else {
      const f = feld as "silbertaler" | "abenteuerpunkte" | "attacke" | "parade" | "ruestungsschutz";
      alt = figur[f];
      neu = alt + aenderung;
      if (neu < 0) throw new Error(`${figur.name}: ${feld} kann nicht unter 0 fallen (aktuell ${alt}).`);
      figur[f] = neu;
      if (f === "abenteuerpunkte") {
        const stufe = stufeAusAp(neu);
        if (stufe > figur.stufe) zusatz = ` Stufe ${figur.stufe} -> ${stufe}; die Steigerungen trägt die Runde von Hand ein.`;
        figur.stufe = stufe;
      }
    }
    this.ereignis([figur.spielerId], { art: "wert_geaendert", zielId, feld, alt, neu, grund });
    this.speichere();
    return `${figur.name}: ${feld} ${alt} -> ${neu}${zusatz}`;
  }

  inventarAendern(figurId: string, gegenstand: string, anzahl: number, notiz?: string): string {
    const figur = this.figur(figurId);
    const schutz = schutzAusInventar(figur);
    const eintrag = figur.inventar.find((g) => g.name === gegenstand);
    const neu = (eintrag?.anzahl ?? 0) + anzahl;
    if (neu < 0) throw new Error(`${figur.name} hat nur ${eintrag?.anzahl ?? 0}x ${gegenstand}.`);
    if (eintrag) {
      eintrag.anzahl = neu;
      if (notiz) eintrag.notiz = notiz;
    } else figur.inventar.push({ name: gegenstand, anzahl: neu, ...(notiz ? { notiz } : {}) });
    figur.inventar = figur.inventar.filter((g) => g.anzahl > 0);
    this.ereignis([figur.spielerId], {
      art: "wert_geaendert",
      zielId: figurId,
      feld: `Inventar: ${gegenstand}`,
      alt: eintrag ? neu - anzahl : 0,
      neu,
    });
    const zusatz = this.gleicheSchutzAn(figur, schutz);
    this.speichere();
    return `${figur.name}: ${gegenstand} x${neu}${zusatz}`;
  }

  /** Bucht die Änderung des Rüstungsschutzes, nachdem sich das Inventar geändert hat. Korrekturen von Hand bleiben erhalten. */
  private gleicheSchutzAn(figur: Figur, vorher: number): string {
    const alt = figur.ruestungsschutz;
    const neu = Math.max(0, alt + schutzAusInventar(figur) - vorher);
    if (neu === alt) return "";
    figur.ruestungsschutz = neu;
    this.ereignis([figur.spielerId], { art: "wert_geaendert", zielId: figur.id, feld: "ruestungsschutz", alt, neu, grund: "Rüstung oder Schild" });
    return `, Rüstungsschutz ${alt} -> ${neu} (schon gebucht)`;
  }

  /**
   * Nimmt mehreren Helden auf einmal Waffen, Schilde und Geld ab und merkt sich, wem was gehört.
   * `behalten`: was einem Helden bleibt. `auch`: weitere Gegenstände, die jedem abgenommen werden, der sie hat.
   */
  ausruestungAbnehmen(figurIds: string[], ort: string, behalten: { figurId: string; name: string }[] = [], auch: string[] = []): string {
    const figuren = this.figurenAus(figurIds);
    if (!ort.trim()) throw new Error("Gib an, wo die Sachen bleiben.");
    // Erst alles prüfen, dann ändern: Ein Fehler darf nichts halb abnehmen.
    for (const b of behalten) {
      const f = this.figur(b.figurId);
      const hat = [GELD, ...f.waffen.map((w) => w.name), ...f.inventar.map((g) => g.name)];
      if (!hat.some((n) => gleichnamig(n, b.name))) throw new Error(`${f.name} hat kein "${b.name}". Vorhanden: ${hat.join(", ")}`);
    }
    for (const name of auch) {
      if (!figuren.some((f) => f.inventar.some((g) => gleichnamig(g.name, name)))) throw new Error(`Keiner dieser Helden hat "${name}" im Inventar.`);
    }
    const zeilen = figuren.map((f) => {
      const bleibt = (name: string) => behalten.some((b) => b.figurId === f.id && gleichnamig(b.name, name));
      const weg = (name: string) => !bleibt(name) && (istSchild(name) || auch.some((n) => gleichnamig(n, name)));
      const v: Verwahrung = {
        figurId: f.id,
        ort: ort.trim(),
        waffen: f.waffen.filter((w) => !bleibt(w.name)),
        inventar: f.inventar.filter((g) => weg(g.name)),
        silbertaler: bleibt(GELD) ? 0 : f.silbertaler,
      };
      const liste = aufzaehlung(v);
      if (!liste) return `${f.name}: nichts abzunehmen`;
      const schutz = schutzAusInventar(f);
      f.waffen = f.waffen.filter((w) => bleibt(w.name));
      f.inventar = f.inventar.filter((g) => !weg(g.name));
      f.silbertaler -= v.silbertaler;
      (this.stand.verwahrt ??= []).push(v);
      const rest = aufzaehlung(f) || "nichts";
      this.ereignis([f.spielerId], { art: "system", text: `Dir abgenommen: ${liste}. Du hast noch: ${rest}.` });
      return `${f.name}: ${liste}; behält ${rest}${this.gleicheSchutzAn(f, schutz)}`;
    });
    this.speichere();
    return `Verwahrt (${ort.trim()}):\n${zeilen.join("\n")}\nDie Spieler sehen ihre Liste am Handy. Zurück geht es mit ausruestung_zurueckgeben.`;
  }

  /** Gibt Helden ihre verwahrten Sachen zurück, wahlweise nur von einem Ort oder nur bestimmte Dinge. */
  ausruestungZurueckgeben(figurIds: string[], ort?: string, nur: string[] = []): string {
    const figuren = this.figurenAus(figurIds);
    const alle = this.stand.verwahrt ?? [];
    const orte = [...new Set(alle.map((v) => v.ort))];
    if (ort && !orte.some((o) => gleichnamig(o, ort))) throw new Error(`Bei "${ort}" ist nichts verwahrt. Orte: ${orte.join(", ") || "keine"}`);
    const dabei = (name: string) => !nur.length || nur.some((n) => gleichnamig(n, name));
    const zeilen: string[] = [];
    for (const f of figuren) {
      const zurueck: Pick<Verwahrung, "waffen" | "inventar" | "silbertaler"> = { waffen: [], inventar: [], silbertaler: 0 };
      for (const v of alle) {
        if (v.figurId !== f.id || (ort && !gleichnamig(v.ort, ort))) continue;
        zurueck.waffen.push(...v.waffen.filter((w) => dabei(w.name)));
        zurueck.inventar.push(...v.inventar.filter((g) => dabei(g.name)));
        v.waffen = v.waffen.filter((w) => !dabei(w.name));
        v.inventar = v.inventar.filter((g) => !dabei(g.name));
        if (dabei(GELD)) {
          zurueck.silbertaler += v.silbertaler;
          v.silbertaler = 0;
        }
      }
      const liste = aufzaehlung(zurueck);
      if (!liste) continue;
      const schutz = schutzAusInventar(f);
      f.waffen.push(...zurueck.waffen);
      for (const g of zurueck.inventar) {
        const vorhanden = f.inventar.find((x) => x.name === g.name);
        if (vorhanden) vorhanden.anzahl += g.anzahl;
        else f.inventar.push(g);
      }
      f.silbertaler += zurueck.silbertaler;
      this.ereignis([f.spielerId], { art: "system", text: `Du hast zurück: ${liste}.` });
      zeilen.push(`${f.name}: ${liste}${this.gleicheSchutzAn(f, schutz)}`);
    }
    if (!zeilen.length) throw new Error(`Davon ist nichts verwahrt. ${this.verwahrtZeile() ?? "Es ist gar nichts verwahrt."}`);
    this.stand.verwahrt = alle.filter((v) => aufzaehlung(v));
    this.speichere();
    return `Zurückgegeben:\n${zeilen.join("\n")}\n${this.verwahrtZeile() ?? "Es ist nichts mehr verwahrt."}`;
  }

  private figurenAus(ids: string[]): Figur[] {
    if (!ids.length) throw new Error("Nenne mindestens einen Helden oder alle.");
    if (ids.length === 1 && gleichnamig(ids[0]!, "alle")) return this.stand.figuren;
    return [...new Set(ids)].map((id) => this.figur(id));
  }

  private verwahrtZeile(): string | undefined {
    if (!this.stand.verwahrt?.length) return undefined;
    return `Verwahrte Ausrüstung: ${this.stand.verwahrt.map((v) => `${this.stand.figuren.find((f) => f.id === v.figurId)?.name ?? v.figurId}: ${aufzaehlung(v)} (${v.ort})`).join("; ")}`;
  }

  /** Ein Held gibt einem anderen eine seiner Waffen. */
  waffeUebergeben(vonId: string, anId: string, waffenName: string): string {
    const von = this.figur(vonId);
    const an = this.figur(anId);
    const waffe = von.waffen.find((w) => w.name === waffenName);
    if (!waffe) {
      throw new Error(`${von.name} führt keine Waffe "${waffenName}". Vorhanden: ${von.waffen.map((w) => w.name).join(", ") || "keine"}`);
    }
    this.pruefeWaffe(an, waffe);
    von.waffen.splice(von.waffen.indexOf(waffe), 1);
    an.waffen.push(waffe);
    this.ereignis([von.spielerId], { art: "wert_geaendert", zielId: von.id, feld: `Waffe: ${waffe.name}`, alt: "getragen", neu: `an ${an.name} gegeben` });
    this.ereignis([an.spielerId], { art: "wert_geaendert", zielId: an.id, feld: `Waffe: ${waffe.name}`, alt: "-", neu: `von ${von.name} erhalten`, grund: angriffshinweis(waffe) });
    this.speichere();
    return `${waffe.name} (${waffenwerte(waffe)}) ist jetzt bei ${an.name}. ${von.name} führt noch: ${von.waffen.map((w) => w.name).join(", ") || "keine Waffe"}.`;
  }

  /** Ein Held bekommt eine Waffe des Abenteuers oder der Waffenliste des Regelbuchs (Fund, Kauf, Beute) oder verliert eine. */
  waffeAendern(figurId: string, waffenName: string, aktion: "geben" | "nehmen"): string {
    const figur = this.figur(figurId);
    let grund: string | undefined;
    if (aktion === "nehmen") {
      const i = figur.waffen.findIndex((w) => w.name === waffenName);
      if (i < 0) throw new Error(`${figur.name} führt keine Waffe "${waffenName}".`);
      figur.waffen.splice(i, 1);
    } else {
      const eigene = this.abenteuer.waffen ?? [];
      const allgemeine = regelwerk().waffen;
      const eigen = eigene.find((w) => w.name === waffenName);
      const daten = eigen ?? allgemeine.find((w) => w.name === waffenName);
      if (!daten) throw new Error(`"${waffenName}" steht nicht in der Waffenliste. Bekannt: ${[...new Set([...eigene, ...allgemeine].map((w) => w.name))].join(", ")}`);
      const waffe: Waffe = eigen ? { ...eigen } : { name: daten.name, trefferpunkte: daten.trefferpunkte };
      this.pruefeWaffe(figur, waffe);
      figur.waffen.push(waffe);
      grund = angriffshinweis(waffe);
    }
    this.ereignis([figur.spielerId], {
      art: "wert_geaendert",
      zielId: figur.id,
      feld: `Waffe: ${waffenName}`,
      alt: aktion === "geben" ? "-" : "getragen",
      neu: aktion === "geben" ? "erhalten" : "abgegeben",
      grund,
    });
    this.speichere();
    return `${figur.name} führt jetzt: ${figur.waffen.map((w) => `${w.name} (${waffenwerte(w)})`).join(", ") || "keine Waffe"}.`;
  }

  /** Nachricht der Runde an den Spielleiter, etwa nach einer Korrektur von Hand. */
  meisterHinweis(text: string): void {
    this.stand.posteingang.push(`[Leitung] ${text}`);
    if (this.stand.schluss) this.stand.schluss = "bereit";
    this.speichere();
  }

  privateNachricht(figurId: string, text: string): string {
    const figur = this.figur(figurId);
    this.ereignis([figur.spielerId], { art: "private_nachricht", spielerId: figur.spielerId, text });
    return `Nur ${figur.name} hat die Nachricht erhalten.`;
  }

  /** Legt der Runde einen Handzettel vor. Er bleibt danach jederzeit nachsehbar. */
  handzettelZeigen(id: string): string {
    const alle = this.abenteuer.handzettel ?? [];
    const z = alle.find((x) => x.id === id);
    if (!z) throw new Error(`Unbekannter Handzettel: ${id}. Vorhanden: ${alle.map((x) => x.id).join(", ") || "keine"}`);
    if (this.stand.handzettel?.includes(id)) return `"${z.titel}" liegt der Runde schon vor.`;
    this.stand.handzettel = [...(this.stand.handzettel ?? []), id];
    this.ereignis("alle", { art: "handzettel", zettelId: id, titel: z.titel, text: z.beschreibung });
    this.speichere();
    return `Die Runde sieht jetzt "${z.titel}" mit dieser Beschreibung: ${z.beschreibung}`;
  }

  /** Die Gruppe geht durch einen Ausgang der aktuellen Szene. Liefert die Meistersicht der neuen Szene. */
  /**
   * `mit` nennt die Helden, die wirklich hindurchgehen (ohne Angabe: alle). Wer zurückbleibt
   * oder nur hineinschaut, behält seinen Platz auf der Karte.
   */
  szeneWechseln(nach: string, mit?: string[]): string {
    mit?.forEach((id) => this.figur(id));
    const von = this.szene(this.stand.aktuelleSzeneId);
    const ausgang = von.ausgaenge.find((g) => g.nach === nach);
    if (!ausgang) {
      throw new Error(`Von ${von.id} führt kein Ausgang nach ${nach}. Möglich: ${von.ausgaenge.map((g) => g.nach).join(", ")}`);
    }
    if (ausgang.verborgen) this.merkeEntdeckt(von.id, nach);
    this.betrete(nach, mit);
    this.ereignis("alle", { art: "szenenwechsel", vonSzeneId: von.id, nachSzeneId: nach, titel: this.szene(nach).titel });
    this.speichere();
    return JSON.stringify(this.meisterSicht());
  }

  /**
   * Ein NPC geht in eine andere Szene oder verlässt das Abenteuer (`nach` = "weg"). Die Spieler erfahren
   * davon nichts. `aus` nennt eine noch nicht betretene Szene; dort genügt die ID der Vorlage. Ist die Figur schon
   * im Spiel, zählt ihr wirklicher Ort, auch wenn `aus` etwas anderes sagt.
   */
  npcVersetzen(npcId: string, nach: string, aus?: string): string {
    if (nach !== "weg") this.szene(nach);
    let npc = this.stand.npcs.find((n) => n.id === npcId);
    if (!npc && aus) {
      const dortErwartet = this.szene(aus).npcs.map((n) => n.vorlageId);
      // "goblin_1" aus einer noch nicht betretenen Szene meint die Vorlage "goblin".
      const vorlageId = dortErwartet.includes(npcId) ? npcId : npcId.replace(/_\d+$/, "");
      const passt = (n: NpcInstanz) => n.szeneId === aus && n.vorlageId === vorlageId;
      if (!dortErwartet.includes(vorlageId) && !this.stand.npcs.some(passt)) {
        const wo = this.stand.npcs.filter((n) => n.vorlageId === vorlageId).map((n) => `${n.id} in ${n.szeneId}`);
        throw new Error(`${npcId} ist nicht in ${aus}.${wo.length ? ` Im Spiel: ${wo.join(", ")}.` : ""}`);
      }
      this.bevoelkere(aus);
      const lebt = (n: NpcInstanz) => (n.lebensenergie?.aktuell ?? 1) > 0;
      const dort = this.stand.npcs.filter(passt);
      npc = dort.find((n) => lebt(n) && !n.bedingung) ?? dort.find(lebt);
      if (!npc) {
        const wo = this.stand.npcs.filter((n) => n.vorlageId === vorlageId).map((n) => `${n.id} in ${n.szeneId}`);
        throw new Error(`In ${aus} ist niemand mehr davon. Im Spiel: ${wo.join(", ") || "keiner"}. Nimm die genaue ID.`);
      }
    }
    npc ??= this.npc(npcId);
    if (npc.szeneId === nach) throw new Error(`${npc.name} ist schon in ${nach}.`);
    if (this.stand.kampf && [...this.stand.kampf.helden, ...this.stand.kampf.gegner].some((k) => k.npcId === npc.id)) {
      throw new Error(`${npc.name} steckt in der laufenden Kampfrunde; versetze die Figur nach deren Ergebnis.`);
    }
    if (this.stand.besucht.includes(npc.szeneId)) npc.gesehen = true;
    npc.szeneId = nach;
    npc.versetzt = true;
    // Mit Bedingung erscheint die Figur am neuen Ort erst, wenn der Spielleiter sie aufstellt.
    npc.bedingung = "Vom Spielleiter hierher versetzt; für die Spieler sichtbar, sobald aufgestellt.";
    if (this.stand.positionen) delete this.stand.positionen[npc.id];
    this.speichere();
    return nach === "weg"
      ? `${npc.name} (${npc.id}) ist aus dem Abenteuer verschwunden.`
      : `${npc.name} (${npc.id}) ist jetzt in ${nach}. Die Spieler erfahren davon nur durch deine Erzählung.`;
  }

  /** Die Helden haben einen verborgenen Ausgang der aktuellen Szene gefunden. */
  ausgangEntdecken(nach: string): string {
    const szene = this.szene(this.stand.aktuelleSzeneId);
    if (!szene.ausgaenge.some((g) => g.nach === nach)) throw new Error(`Kein Ausgang von ${szene.id} nach ${nach}.`);
    this.merkeEntdeckt(szene.id, nach);
    this.speichere();
    return `Der Ausgang nach ${nach} ist jetzt für die Spieler sichtbar.`;
  }

  chronikNotiz(text: string): string {
    this.stand.chronik.push(text);
    this.speichere();
    return "Notiert.";
  }

  /** Wer beim Abschluss wie viele Abenteuerpunkte bekommt. Gruppenpunkte teilen sich die Überlebenden, gerundet. */
  private schlusspunkte(): { figuren: Figur[]; punkte: number } {
    const { abenteuerpunkteJeHeld = 0, abenteuerpunkteGruppe: gruppe } = this.abenteuer.abschluss;
    if (!gruppe) return { figuren: this.stand.figuren, punkte: abenteuerpunkteJeHeld };
    const ort = [...this.stand.besucht, this.stand.aktuelleSzeneId].reverse().find((id) => id in gruppe);
    if (!ort) throw new Error(`Die Gruppe hat noch keine Schlussszene erreicht. Wechsle zuerst mit szene_wechseln dorthin: ${Object.keys(gruppe).join(", ")}.`);
    const figuren = this.stand.figuren.filter((f) => zustand(f.lebensenergie.aktuell) !== "tot");
    return { figuren, punkte: Math.round(gruppe[ort]! / Math.max(1, figuren.length)) };
  }

  abschliessen(): string {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    const { belohnung } = this.abenteuer.abschluss;
    const { figuren, punkte } = this.schlusspunkte();
    if (this.stand.schluss !== "bereit") {
      this.stand.schluss = "vorgemerkt";
      this.speichere();
      const besitz = this.stand.figuren.map((f) => `${f.name}: ${f.silbertaler} Silbertaler${f.inventar.map((g) => `, ${g.anzahl} ${g.name}`).join("")}`);
      return `Noch nicht abgeschlossen, nur vorgemerkt: Die Spieler sollen das Ende mitgestalten. Die ${punkte} Abenteuerpunkte je Held für das bestandene Abenteuer bucht der Server beim Abschließen, buche sie nicht selbst. Vergib jetzt die Belohnung (${belohnung}) und erzähle die Schlussszene, ohne sie zu beenden. Frage dann, wie die gemeinsame Beute geteilt wird, falls das noch offen ist, und was die Helden noch tun oder sagen wollen. Buche die Teilung, wenn sie geantwortet haben, und rufe dann abenteuer_abschliessen noch einmal auf.\nBesitz: ${besitz.join("; ")}`;
    }
    const zeilen = figuren.map((f) =>
      this.wertAendern(f.id, "abenteuerpunkte", punkte, "Abenteuer bestanden"),
    );
    // Zwischen zwei Abenteuern erholen sich die Helden vollständig. Tote bleiben tot.
    for (const f of this.stand.figuren) {
      if (zustand(f.lebensenergie.aktuell) === "tot") continue;
      for (const feld of ["lebensenergie", "astralenergie"] as const) {
        const topf = f[feld];
        if (topf && topf.aktuell < topf.max) zeilen.push(this.wertAendern(f.id, feld, topf.max - topf.aktuell, "Erholung nach dem Abenteuer"));
      }
    }
    this.stand.phase = "beendet";
    this.ereignis("alle", {
      art: "system",
      text: `Abenteuer bestanden: ${punkte} Abenteuerpunkte für jeden ${figuren.length < this.stand.figuren.length ? "überlebenden " : ""}Helden. Lebens- und Astralenergie der Überlebenden sind wieder voll.`,
    });
    this.speichere();
    return `${zeilen.join("; ")}. Das Abenteuer ist abgeschlossen; erzähle einen kurzen Ausklang.`;
  }

  /** Alles, was der Spielleiter über die aktuelle Lage wissen darf: auch die Geheimnisse. */
  meisterSicht() {
    const szene = this.szene(this.stand.aktuelleSzeneId);
    const npcs = this.stand.npcs.filter((n) => n.szeneId === szene.id);
    const vorlagen = [...new Set(npcs.map((n) => n.vorlageId))].map((id) => this.vorlage(id));
    return {
      szene,
      entdeckteAusgaenge: this.stand.entdeckt.filter((e) => e.startsWith(`${szene.id}>`)).map((e) => e.split(">")[1]),
      npcs,
      npcVorlagen: vorlagen,
      helden: this.stand.figuren.map((f) => ({ ...f, zustand: zustand(f.lebensenergie.aktuell) })),
      offeneWuerfe: this.stand.anforderungen.map((a) => a.text),
      chronik: this.stand.chronik,
    };
  }

  /** Meistersicht einer anderen Szene, ohne dass sich etwas ändert: niemand geht hin, nichts wird aufgedeckt. */
  szeneNachschlagen(id: string): string {
    const szene = this.szene(id);
    return JSON.stringify({
      szene,
      betreten: this.stand.besucht.includes(id),
      npcs: this.stand.npcs.filter((n) => n.szeneId === id),
      npcVorlagen: [...new Set(szene.npcs.map((n) => n.vorlageId))].map((v) => this.vorlage(v)),
    });
  }

  /** Sieht die Runde gerade eine Karte? */
  get hatKarte(): boolean {
    return !!this.szene(this.stand.aktuelleSzeneId).plan?.length;
  }

  get kampfstil(): Kampfstil {
    const vorgabe = process.env.DSA_KAMPFSTIL as Kampfstil;
    return this.stand.kampfstil ?? (KAMPFSTILE.includes(vorgabe) ? vorgabe : "normal");
  }

  /** Die Runde stellt die Erzählstufe um; der Spielleiter liest sie mit dem nächsten Stand. */
  kampfstilSetzen(stil: Kampfstil): void {
    if (!KAMPFSTILE.includes(stil)) throw new Error(`Erzählstufe: erlaubt sind ${KAMPFSTILE.join(", ")}.`);
    this.stand.kampfstil = stil;
    this.speichere();
  }

  /** Kurzfassung für den Kopf jeder Nachricht an den Spielleiter. */
  kurzstand(): string {
    const helden = this.stand.figuren.map((f) => {
      const asp = f.astralenergie ? `, ASP ${f.astralenergie.aktuell}/${f.astralenergie.max}` : "";
      const waffen = f.waffen.map((w) => (waffenwerte(w) === w.trefferpunkte ? w.name : `${w.name} (${waffenwerte(w)})`)).join(", ") || "unbewaffnet";
      return `${f.name} (${f.id}): LE ${f.lebensenergie.aktuell}/${f.lebensenergie.max}${asp}, ${zustand(f.lebensenergie.aktuell)}, Waffen: ${waffen}`;
    });
    const npcs = this.stand.npcs
      .filter((n) => n.szeneId === this.stand.aktuelleSzeneId)
      .map((n) => {
        const { attacken = 1, angriffe } = this.abenteuer.npcs.find((v) => v.id === n.vorlageId)?.werte ?? {};
        const arten = angriffe?.length ? `, verschiedene Arten: ${angriffe.map((x) => x.name).join(", ")}` : "";
        const mehrfach = attacken > 1 ? `, ${attacken} Attacken je Kampfrunde, alle ${attacken} im selben Aufruf von kampfrunde eintragen, nicht mit npc_angriff${arten}` : "";
        return `${n.name} (${n.id})${n.lebensenergie ? `: LE ${n.lebensenergie.aktuell}` : ""}${mehrfach}`;
      });
    return [
      `Szene: ${this.stand.aktuelleSzeneId}`,
      `Helden: ${helden.join("; ")}`,
      `NPCs hier: ${npcs.join("; ") || "keine"}`,
      ...this.aufstellungsZeilen(),
      ...(this.stand.verwahrt?.length ? [this.verwahrtZeile()!] : []),
      ...(this.abenteuer.handzettel?.length ? [`Gezeigte Handzettel: ${this.stand.handzettel?.join(", ") || "keine"}`] : []),
      `Erzählstufe: ${this.kampfstil}`,
    ].join("\n");
  }

  // ------------------------------------------------------------------- Karte

  /**
   * Der Spielleiter stellt Helden oder NPCs der aktuellen Szene auf Felder des Plans.
   * Nur Anschauung für die Runde: Bewegung und Reichweite haben keine Regelfolgen.
   * Was nicht geht, wird einzeln abgelehnt und verwirft die übrigen Zuordnungen nicht.
   * Mit `nebenraeume` dürfen Helden auch einen Raum neben einem schon betretenen betreten,
   * ohne dass die Szene wechselt: So stimmt die Karte, wenn sich die Gruppe aufteilt.
   */
  aufstellen(zuordnungen: { id: string; feld: string }[], nebenraeume = true): string {
    const szene = this.szene(this.stand.aktuelleSzeneId);
    if (!szene.plan?.length) throw new Error(`Für ${szene.id} gibt es keinen Grundriss; hier wird nichts aufgestellt.`);
    const alt = this.stand.positionen ?? {};
    const neu = { ...alt };
    const abgelehnt: string[] = [];
    const gestellt = new Set<string>();
    const raumVon = (feld: Feld, szenen: Szene[]) => szenen.find((s) => felderVon(s).some((f) => gleich(f, feld)));
    const fuerHelden = this.abenteuer.szenen.filter((s) => this.stand.besucht.includes(s.id) || (nebenraeume && this.istNebenan(s.id)));
    for (const z of zuordnungen) {
      try {
        const feld = parseFeld(z.feld);
        this.pruefeStein(z.id);
        // Helden dürfen auch in anderen Räumen stehen: so lässt sich eine getrennte Gruppe zeigen.
        const istHeld = this.stand.figuren.some((f) => f.id === z.id);
        if (!raumVon(feld, istHeld ? fuerHelden : [szene])) {
          throw new Error(
            istHeld
              ? `${feldName(feld)} liegt in keinem Raum, den die Helden schon betreten haben${nebenraeume ? " oder der gleich daneben liegt" : ""}. Felder dieser Szene: ${bereiche(szene)}`
              : `${feldName(feld)} gehört nicht zu ${szene.id}. Felder dieser Szene: ${bereiche(szene)}`,
          );
        }
        neu[z.id] = feld;
        gestellt.add(z.id);
      } catch (err) {
        abgelehnt.push(err instanceof Error ? err.message : String(err));
      }
    }
    // Erst am Ende prüfen: So können zwei in einem Aufruf die Plätze tauschen. Wer weichen muss, kann
    // dadurch einem anderen im Weg stehen, deshalb von vorn, bis alles passt. Wer zuerst genannt ist, hat Vorrang.
    for (let konflikt = true; konflikt; ) {
      konflikt = false;
      for (const id of [...gestellt].reverse()) {
        const dort = Object.keys(neu).find((x) => x !== id && gleich(neu[x]!, neu[id]!) && this.stehtHier(x) && !this.liegt(x) && !this.liegt(id));
        if (!dort) continue;
        abgelehnt.push(`Auf ${feldName(neu[id]!)} steht schon ${dort}.`);
        gestellt.delete(id);
        if (alt[id]) neu[id] = alt[id];
        else delete neu[id];
        konflikt = true;
        break;
      }
    }
    if (!gestellt.size && abgelehnt.length) throw new Error(abgelehnt.join(" "));
    this.stand.positionen = neu;
    const betreten = [...gestellt].flatMap((id) => {
      const raum = this.stand.figuren.some((f) => f.id === id) ? raumVon(neu[id]!, fuerHelden) : undefined;
      return raum && !this.stand.besucht.includes(raum.id) ? [raum.id] : [];
    });
    for (const id of new Set(betreten)) this.erschliesse(id);
    this.speichere();
    return [
      ...this.aufstellungsZeilen(),
      ...[...new Set(betreten)].map((id) => `${id} ist damit betreten und auf der Karte zu sehen; die Beschreibung liefert szene_nachschlagen.`),
      ...(abgelehnt.length ? [`Nicht umgestellt: ${abgelehnt.join(" ")}`] : []),
    ].join("\n");
  }

  /** Führt aus einem betretenen Raum ein offener oder entdeckter Ausgang dorthin? */
  private istNebenan(szeneId: string): boolean {
    return this.stand.besucht.some((id) =>
      this.szene(id).ausgaenge.some((g) => g.nach === szeneId && (!g.verborgen || this.stand.entdeckt.includes(`${id}>${szeneId}`))),
    );
  }

  /** Besiegte und Tote liegen am Boden und versperren ihr Feld nicht. */
  private liegt(id: string): boolean {
    const wer = this.stand.figuren.find((f) => f.id === id) ?? this.stand.npcs.find((n) => n.id === id);
    return (wer?.lebensenergie?.aktuell ?? 1) <= 0;
  }

  /** Jemand am Tisch schiebt einen Spielstein: Spieler nur den eigenen Helden, die Leitung jeden. Neue Räume öffnet das nicht. */
  bewegen(id: string, feld: Feld, spielerId?: string): void {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    if (spielerId !== undefined && this.figurVon(spielerId)?.id !== id) throw new Error("Du kannst nur deinen eigenen Helden bewegen.");
    this.aufstellen([{ id, feld: feldName(feld) }], false);
  }

  private pruefeStein(id: string): void {
    if (this.stand.figuren.some((f) => f.id === id)) return;
    const npc = this.npc(id);
    if (npc.szeneId !== this.stand.aktuelleSzeneId) throw new Error(`${npc.name} ist nicht in dieser Szene.`);
  }

  private stehtHier(id: string): boolean {
    return this.stand.figuren.some((f) => f.id === id) || this.stand.npcs.some((n) => n.id === id && n.szeneId === this.stand.aktuelleSzeneId);
  }

  private belegteFelder(): Feld[] {
    return Object.entries(this.stand.positionen ?? {}).filter(([id]) => this.stehtHier(id)).map(([, f]) => f);
  }

  /** Stellt die Helden an den Eingang, durch den sie kommen; ohne Grundriss stehen sie nirgends. */
  private stelleHeldenAuf(vonSzeneId?: string, nur?: string[]): void {
    const szene = this.szene(this.stand.aktuelleSzeneId);
    const positionen = { ...this.stand.positionen };
    // Ohne Grundriss am Ziel steht niemand mehr auf der Karte, auch die Zurückgebliebenen nicht: sie erscheint dort gar nicht.
    // Ohne Angabe gehen alle, die nicht schon im Zielraum stehen: wer dort gewartet hat, bleibt an seinem Platz.
    const stehtImZiel = (id: string) => {
      const feld = positionen[id];
      return !!feld && felderVon(szene).some((f) => gleich(f, feld));
    };
    const gehen = this.stand.figuren.filter((f) => !szene.plan?.length || (nur ? nur.includes(f.id) : !stehtImZiel(f.id)));
    for (const f of gehen) delete positionen[f.id];
    this.stand.positionen = positionen;
    if (!szene.plan?.length) return;
    const eingang = vonSzeneId ? uebergang(szene, this.szene(vonSzeneId))?.innen : undefined;
    for (const f of gehen) {
      const feld = freiesFeld(szene, this.belegteFelder(), eingang);
      if (feld) positionen[f.id] = feld;
    }
  }

  /** Ein NPC ohne Platz tritt neben seinen Gegner, sobald er in eine Kampfrunde gerät. */
  private stelleNpcZu(npcId: string, figurId: string): void {
    const szene = this.szene(this.stand.aktuelleSzeneId);
    const npc = this.npc(npcId);
    if (!szene.plan?.length || npc.szeneId !== szene.id || this.stand.positionen?.[npcId]) return;
    const feld = freiesFeld(szene, this.belegteFelder(), this.stand.positionen?.[figurId]);
    if (feld) this.stand.positionen = { ...this.stand.positionen, [npcId]: feld };
  }

  private steine(): Spielstein[] {
    const pos = this.stand.positionen ?? {};
    const steine: Spielstein[] = [];
    for (const f of this.stand.figuren) {
      const feld = pos[f.id];
      if (feld) steine.push({ id: f.id, name: f.name, art: "held", x: feld.x, y: feld.y, besiegt: zustand(f.lebensenergie.aktuell) !== "handlungsfaehig" });
    }
    for (const n of this.stand.npcs) {
      const feld = pos[n.id];
      if (feld && n.szeneId === this.stand.aktuelleSzeneId) {
        steine.push({ id: n.id, name: n.name, art: "npc", x: feld.x, y: feld.y, besiegt: (n.lebensenergie?.aktuell ?? 1) <= 0 });
      }
    }
    // Wer liegt, wird zuerst gezeichnet: Steht jemand auf demselben Feld, bleibt der sichtbar.
    return steine.sort((a, b) => Number(b.besiegt) - Number(a.besiegt));
  }

  private aufstellungsZeilen(): string[] {
    const szene = this.szene(this.stand.aktuelleSzeneId);
    if (!szene.plan?.length) return [];
    // Wer woanders steht, bekommt seinen Raum dazu: So fällt auf, wenn die Erzählung ihn längst weitergeführt hat.
    const steine = this.steine().map((s) => {
      const raum = this.abenteuer.szenen.find((x) => this.stand.besucht.includes(x.id) && felderVon(x).some((f) => gleich(f, s)));
      return `${s.id} ${feldName(s)}${raum && raum.id !== szene.id ? ` (in ${raum.id})` : ""}`;
    });
    const ausgaenge = szene.ausgaenge.flatMap((g) => {
      const u = uebergang(szene, this.szene(g.nach));
      return u ? [`nach ${g.nach} bei ${feldName(u.innen)} (dort ${bereiche(this.szene(g.nach))})`] : [];
    });
    return [
      `Karte: Felder dieser Szene ${bereiche(szene)}. Ausgänge: ${ausgaenge.join(", ") || "keine auf der Karte"}. Aufstellung: ${steine.join(", ") || "niemand"}`,
    ];
  }

  // ------------------------------------------------------------------ Verbesserungen

  /** Hält fest, was dem Spielleiter gefehlt hat. Ändert nichts am Spiel, und niemand am Tisch sieht es. */
  verbesserungNotieren(bereich: string, gefehlt: string, vorschlag?: string, notloesung?: string): string {
    this.speicher.haengeVerbesserungAn({ szeneId: this.stand.aktuelleSzeneId, bereich, gefehlt, vorschlag, notloesung });
    return "Notiert. Spiel weiter, die Spieler sehen davon nichts.";
  }

  // ------------------------------------------------------------------ Bilder

  private bilder = new Set<string>();

  /** Nennt die vorhandenen Bilder (Dateinamen ohne Endung): `szene-<szeneId>`, `npc-<vorlageId>`, `zettel-<id>`. */
  setzeBilder(namen: Iterable<string>): void {
    this.bilder = new Set(namen);
  }

  /** Ein Bild geht erst hinaus, wenn die Helden die Szene betreten haben oder die Figur dort aufgetreten ist. */
  bildErlaubt(name: string): boolean {
    if (!this.bilder.has(name)) return false;
    if (name.startsWith("szene-")) return this.stand.besucht.includes(name.slice(6));
    if (name.startsWith("npc-")) return this.stand.npcs.some((n) => n.vorlageId === name.slice(4) && (n.gesehen || this.stand.besucht.includes(n.szeneId)));
    if (name.startsWith("zettel-")) return !!this.stand.handzettel?.includes(name.slice(7));
    return false;
  }

  private bilderSicht(): BilderSicht | undefined {
    if (this.bilder.size === 0) return undefined;
    const szenen: Record<string, string> = {};
    for (const id of this.stand.besucht) if (this.bilder.has(`szene-${id}`)) szenen[id] = `/bilder/szene-${id}.png`;
    // Zu sehen ist, wer ohne Bedingung in der Szene ist oder vom Spielleiter auf die Karte gestellt wurde.
    const hier = this.stand.npcs.filter(
      (n) => n.szeneId === this.stand.aktuelleSzeneId && (!n.bedingung || this.stand.positionen?.[n.id] !== undefined),
    );
    const figuren: BilderSicht["figuren"] = [];
    for (const vorlageId of new Set(hier.map((n) => n.vorlageId))) {
      if (!this.bilder.has(`npc-${vorlageId}`)) continue;
      const gleiche = hier.filter((n) => n.vorlageId === vorlageId);
      figuren.push({
        name: this.vorlage(vorlageId).name,
        bild: `/bilder/npc-${vorlageId}.png`,
        anzahl: gleiche.length,
        besiegt: gleiche.every((n) => n.lebensenergie !== undefined && n.lebensenergie.aktuell <= 0),
      });
    }
    return { szenen, figuren };
  }

  // ------------------------------------------------------------------ Sichten

  spielerSicht(spielerId: string): SpielerSicht {
    const s = this.spieler(spielerId);
    return {
      ...this.sichtBasis((a) => a.spielerId === spielerId),
      rolle: "spieler",
      spieler: { id: s.id, name: s.name },
      figur: this.figurVon(spielerId),
    };
  }

  tischSicht(): TischSicht {
    return { ...this.sichtBasis(() => true), rolle: "tisch" };
  }

  leitungSicht(): LeitungSicht {
    return {
      ...this.sichtBasis(() => true),
      rolle: "leitung",
      spieler: this.stand.spieler.map((s) => ({ ...s, held: this.figurVon(s.id)?.name })),
    };
  }

  // ------------------------------------------------------------------ Intern

  private schlusstafel(): Schlusstafel {
    const besiegt = this.stand.npcs.filter((n) => n.lebensenergie && n.lebensenergie.aktuell <= 0);
    return schlusstafel(this.speicher.ereignisse(), this.stand.figuren, { orte: new Set(this.stand.besucht).size, gegner: besiegt.length });
  }

  private sichtBasis(zeige: (a: Anforderung) => boolean): SichtBasis {
    const laeuft = this.stand.phase !== "vorbereitung";
    return {
      phase: this.stand.phase,
      schluss: this.stand.phase === "beendet" ? this.schlusstafel() : undefined,
      abenteuer: this.abenteuer.titel,
      kampfstil: this.kampfstil,
      abwarten: this.abwarten,
      reaktionen: this.abwarten && this.stand.phase === "spiel" && !this.stand.anforderungen.length ? this.reaktionen() : [],
      gruppe: this.stand.figuren.map((f) => ({
        figurId: f.id,
        name: f.name,
        heldentyp: f.heldentyp,
        spieler: this.spieler(f.spielerId).name,
        zustand: zustand(f.lebensenergie.aktuell),
        lebensenergie: { ...f.lebensenergie },
      })),
      szene: laeuft
        ? spielersicht(this.abenteuer, this.stand.aktuelleSzeneId, new Set(this.stand.entdeckt))
        : undefined,
      karte: laeuft
        ? kartenSicht(this.abenteuer, this.stand.besucht, this.stand.entdeckt, this.stand.aktuelleSzeneId, this.steine())
        : undefined,
      bilder: laeuft ? this.bilderSicht() : undefined,
      handzettel: (this.abenteuer.handzettel ?? [])
        .filter((z) => this.stand.handzettel?.includes(z.id))
        .map(({ id, titel, beschreibung }) => ({
          id,
          titel,
          beschreibung,
          bild: this.bilder.has(`zettel-${id}`) ? `/bilder/zettel-${id}.png` : undefined,
        })),
      anforderungen: this.stand.anforderungen.filter(zeige).map((a) => ({
        id: a.id,
        figurId: a.figurId,
        figurName: this.figur(a.figurId).name,
        wuerfel: a.wuerfel,
        text: a.text,
        kampf:
          a.art === "kampf"
            ? { attacke: !!a.attacke, parade: a.parade, trefferpunkte: a.attacke?.waffe.trefferpunkte, waffe: a.attacke?.waffe.name, ziel: a.attacke && this.npc(a.attacke.npcId).name, hinweise: a.hinweise }
            : undefined,
      })),
    };
  }

  private fordereAn(figur: Figur, a: OhneZuordnung<Anforderung>): void {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    const anforderung = { ...a, id: ++this.stand.zaehler, figurId: figur.id, spielerId: figur.spielerId } as Anforderung;
    this.stand.zuegeOhneWurf = 0;
    this.stand.anforderungen.push(anforderung);
    this.ereignis("alle", {
      art: "anforderung",
      anforderungId: anforderung.id,
      figurId: figur.id,
      text: `${figur.name}: ${a.text}`,
    });
    this.speichere();
  }

  /** Der Treffer eines NPC sitzt: Trefferpunkte würfeln, Rüstung abziehen, Lebensenergie senken. */
  private npcTrifft(npc: NpcInstanz, figur: Figur, angriff?: string): string {
    const werte = this.werte(npc);
    const tp = this.wuerfle(werte.angriffe?.find((x) => x.name === angriff)?.trefferpunkte ?? werte.trefferpunkte);
    const sp = schadenspunkte(tp, figur.ruestungsschutz);
    figur.lebensenergie.aktuell -= sp;
    const le = figur.lebensenergie.aktuell;
    const folge = { handlungsfaehig: "", bewusstlos: ` ${figur.name} wird bewusstlos.`, tot: ` ${figur.name} stirbt.` }[zustand(le)];
    return `${npc.name} trifft ${figur.name}: ${tp} Trefferpunkte, ${sp} Schadenspunkte, noch ${le} Lebenspunkte.${folge}`;
  }

  /**
   * Nach einem parierten Schlag kann die Waffe des Helden zerbrechen ("Das Buch der Regeln", Waffentabelle).
   * Der Server würfelt das selbst, damit die Kampfrunde nicht auf einen weiteren Wurf wartet. Nur Waffen, für die das
   * Abenteuer einen Bruchfaktor nennt. Liefert den Zusatz für die Meldung.
   */
  private pruefeBruch(figur: Figur, waffe: Waffe | undefined): string {
    if (!waffe?.bruchfaktor || this.zufall(6) + this.zufall(6) > waffe.bruchfaktor) return "";
    const i = figur.waffen.findIndex((w) => w.name === waffe.name);
    if (i >= 0) figur.waffen.splice(i, 1);
    this.ereignis([figur.spielerId], { art: "wert_geaendert", zielId: figur.id, feld: `Waffe: ${waffe.name}`, alt: "getragen", neu: "zerbrochen" });
    return ` Dabei ZERBRICHT ${waffe.name} von ${figur.name}.`;
  }

  /** Sagt dem Spieler auf der Würfelkarte, mit welchen Werten er in dieser Runde würfelt. */
  private waffenHinweis(figur: Figur, angriff: Waffe | undefined, pariert: boolean): string[] {
    const waffe = angriff ?? besteZurParade(figur.waffen);
    const werte = [
      angriff?.attacke && `Attacke ${figur.attacke + angriff.attacke} statt ${figur.attacke}`,
      pariert && waffe?.parade && `Parade ${figur.parade + waffe.parade} statt ${figur.parade}`,
    ].filter(Boolean);
    return waffe && werte.length ? [`${waffe.name}: ${werte.join(", ")}.`] : [];
  }

  private pruefeWaffe(figur: Figur, waffe: Waffe): void {
    const max = regelwerk().heldentypen[figur.heldentyp].maxWaffenbonus;
    if (max !== undefined && parseWurf(waffe.trefferpunkte).bonus > max) {
      throw new Error(`${waffe.name} ist für ${figur.name} (${figur.heldentyp}) zu schwer: höchstens W+${max}.`);
    }
  }

  private wuerfle(notation: string): number {
    const w = parseWurf(notation);
    let summe = w.bonus;
    for (let i = 0; i < w.anzahl; i++) summe += this.zufall(w.seiten);
    return summe;
  }

  private betrete(szeneId: string, mit?: string[]): void {
    const von = this.stand.aktuelleSzeneId;
    this.stand.aktuelleSzeneId = szeneId;
    this.stelleHeldenAuf(von === szeneId ? undefined : von, mit);
    this.erschliesse(szeneId);
  }

  /** Zum ersten Mal in einem Raum: Er kommt auf die Karte, und wer dort wartet, ist im Spiel. */
  private erschliesse(szeneId: string): void {
    if (this.stand.besucht.includes(szeneId)) return;
    this.bevoelkere(szeneId);
    for (const eintrag of this.szene(szeneId).npcs) {
      const npc = this.einmalige(eintrag.vorlageId);
      if (!npc || npc.versetzt || npc.szeneId === szeneId) continue;
      if (this.stand.besucht.includes(npc.szeneId)) npc.gesehen = true;
      npc.szeneId = szeneId;
      npc.bedingung = eintrag.bedingung;
      if (this.stand.positionen) delete this.stand.positionen[npc.id];
    }
    this.stand.besucht.push(szeneId);
  }

  /** Die schon aufgetretene Figur, falls es sie nur einmal gibt. */
  private einmalige(vorlageId: string): NpcInstanz | undefined {
    const v = this.vorlage(vorlageId);
    return (v.einmalig ?? !v.werte) ? this.stand.npcs.find((n) => n.vorlageId === vorlageId) : undefined;
  }

  /** Setzt die NPCs einer Szene einmal ins Spiel: beim Betreten oder wenn vorher einer von dort fortgeht. */
  private bevoelkere(szeneId: string): void {
    if (this.stand.besucht.includes(szeneId) || this.stand.bevoelkert?.includes(szeneId)) return;
    this.stand.bevoelkert = [...(this.stand.bevoelkert ?? []), szeneId];
    // Wer schon hierher versetzt wurde, ist der bedingte Auftritt ("nur wenn er fliehen konnte") und kommt nicht doppelt.
    const schonDa = this.stand.npcs.filter((n) => n.szeneId === szeneId).map((n) => n.vorlageId);
    for (const eintrag of this.szene(szeneId).npcs) {
      if (this.einmalige(eintrag.vorlageId)) continue;
      const vorlage = this.vorlage(eintrag.vorlageId);
      const fehlen = eintrag.bedingung ? eintrag.anzahl - schonDa.filter((v) => v === vorlage.id).length : eintrag.anzahl;
      for (let i = 1; i <= fehlen; i++) {
        const nummer = this.stand.npcs.filter((n) => n.vorlageId === vorlage.id).length + 1;
        this.stand.npcs.push({
          id: `${vorlage.id}_${nummer}`,
          vorlageId: vorlage.id,
          name: eintrag.anzahl > 1 ? `${vorlage.name} ${i}` : vorlage.name,
          szeneId,
          ...(vorlage.werte
            ? { lebensenergie: { aktuell: vorlage.werte.lebensenergie, max: vorlage.werte.lebensenergie } }
            : {}),
          ...(eintrag.bedingung ? { bedingung: eintrag.bedingung } : {}),
        });
      }
    }
  }

  private merkeEntdeckt(von: string, nach: string): void {
    const schluessel = `${von}>${nach}`;
    if (!this.stand.entdeckt.includes(schluessel)) this.stand.entdeckt.push(schluessel);
  }

  private werte(npc: NpcInstanz) {
    const werte = this.vorlage(npc.vorlageId).werte;
    if (!werte) throw new Error(`${npc.name} hat im Abenteuer keine Kampfwerte.`);
    return werte;
  }

  private spieler(id: string): Spieler {
    const s = this.stand.spieler.find((x) => x.id === id);
    if (!s) throw new Error(`Unbekannter Spieler: ${id}`);
    return s;
  }

  private figur(id: string): Figur {
    const f = this.stand.figuren.find((x) => x.id === id);
    if (!f) {
      throw new Error(`Unbekannter Held: ${id}. Vorhanden: ${this.stand.figuren.map((x) => x.id).join(", ")}`);
    }
    return f;
  }

  private npc(id: string): NpcInstanz {
    const n = this.stand.npcs.find((x) => x.id === id);
    if (!n) {
      const hier = this.stand.npcs.filter((x) => x.szeneId === this.stand.aktuelleSzeneId).map((x) => x.id);
      throw new Error(`Unbekannter NPC: ${id}. In dieser Szene: ${hier.join(", ") || "keine"}`);
    }
    return n;
  }

  private vorlage(id: string): NpcVorlage {
    const v = this.abenteuer.npcs.find((x) => x.id === id);
    if (!v) throw new Error(`Unbekannte NPC-Vorlage: ${id}`);
    return v;
  }

  private szene(id: string) {
    const s = this.abenteuer.szenen.find((x) => x.id === id);
    if (!s) throw new Error(`Unbekannte Szene: ${id}`);
    return s;
  }

  private ereignis(sichtbarFuer: Ereignis["sichtbarFuer"], inhalt: EreignisInhalt): void {
    // Erst speichern: bei `?.()` ohne Zuhörer würde das Argument gar nicht ausgewertet.
    const e = this.speicher.haengeEreignisAn(sichtbarFuer, inhalt);
    this.beiEreignis?.(e);
  }

  private speichere(): void {
    this.speicher.schreibe("stand", this.stand);
    this.beiAenderung?.();
  }
}

export function sichtbar(e: Ereignis, spielerId?: string): boolean {
  return e.sichtbarFuer === "alle" || (spielerId !== undefined && e.sichtbarFuer.includes(spielerId));
}
