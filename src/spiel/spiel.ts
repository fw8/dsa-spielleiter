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
  type Wurfbild,
  gestaltungVon,
  Szene,
} from "../modell.js";
import { alsWaffe, fernwaffe, hoechsterWurf, munitionVon, nahkampfwaffen, schusszuschlag, type Schuss } from "../regeln/fernkampf.js";
import { marktFuer, type Markt } from "../regeln/markt.js";
import { istSperrig, lastfolgen, lastVon, stueckgewicht, type Last } from "../regeln/last.js";
import { darfTragen, istSchild, klingtNachRuestung, schutzAusInventar, schutzwert } from "../regeln/schutz.js";
import { magieAnfaelligkeit, offeneSteigerungen, steigere, stufeAusAp, zustand, type Steigerungswahl, type Zustand } from "../regeln/helden.js";
import { rechne } from "../regeln/formel.js";
import { brauchtZiel, regelwerk, zauberVon, type ZauberDaten, type ZauberRegel } from "../regeln/regelwerk.js";
import { schadenspunkte, werteAngriff } from "../regeln/kampf.js";
import { werteProbe } from "../regeln/probe.js";
import { ausserGefecht, poolwuerfel, probenpool, symbolbogen, symbolspiel, type Poolwuerfel, type Symbolbogen } from "../regeln/symbolheld.js";
import { amZug, angriffspool, arbeiteAb, entfernung, erholung, fuehreManoeverAus, kampfregeln, kampfstand, leide, MANOEVER, nimmZug, waffeVon, type Kaempfer, type Manoever, type Seite, type Symbolkampf } from "../regeln/symbolkampf.js";
import { erfolgschance, ergebniszeile, poolzeile, vereine, werteAuf, werteAus, wuerfle, type GeworfenerWuerfel, type Pool, type Wuerfelsatz } from "../regeln/symbolwuerfel.js";
import { angriffshinweis, besteZurParade, waffenwerte } from "../regeln/waffen.js";
import { augenverteilung, istMoeglichesErgebnis, parseWurf, wurfBereich } from "../regeln/wuerfel.js";
import { erschaffeHeld, type HeldEingabe } from "./heldenerschaffung.js";
import { genannte, merkzeile, saetzeUeber, type Merkart, type Merksatz } from "./gedaechtnis.js";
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
  /** Nur mit Symbolwürfeln: erlittene Wunden. Die Lebensenergie zeigt dem Kern dann nur, ob die Figur noch steht. */
  wunden?: number;
  /** Unter welcher Bedingung dieser NPC überhaupt auftritt. */
  bedingung?: string;
  /** Die Runde ist der Figur schon begegnet, auch wenn sie jetzt woanders ist. */
  gesehen?: boolean;
  /** Der Spielleiter hat sie bewusst woanders hingeschickt; sie taucht nicht von selbst wieder auf. */
  versetzt?: boolean;
}

/** Ein Wurf, der einem Spieler zusteht: Er löst ihn an seiner Karte aus, der Server würfelt (`wuerfleFuer`). */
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
  | { art: "attacke"; npcId: string; waffe: Waffe; fern?: number; ohneParade: boolean; attackeWurf?: number; paradeWurf?: number }
  | { art: "parade"; npcId: string }
  /** Probe mit Symbolwürfeln; die wirft immer der Server. `frei`: Vorteile und Bedrohungen deutet der Spielleiter. */
  | { art: "symbolprobe"; fertigkeit: string; stufe: string; pool: Pool; frei: boolean }
  /** Angriff in einem Kampf mit Symbolwürfeln; der Pool steht in der Schlange des Kampfes. */
  | { art: "symbolangriff" }
  /** Alle Würfe eines Helden für eine gebündelte Kampfrunde, auf einmal einzutragen. */
  | { art: "kampf"; attacke?: { npcId: string; waffe: Waffe; fern?: number }; parade: boolean; hinweise?: string[] }
);

/** Die Würfel eines Helden für eine Kampfrunde: nur die Augen, ohne Zuschlag der Waffe. */
export interface Kampfwurf {
  attacke?: number;
  parade?: number;
  trefferpunkte?: number;
}

/** Eine laufende gebündelte Kampfrunde, bis alle Spieler gewürfelt haben. */
interface Kampfrunde {
  /** `fern`: Zuschlag auf die Geschicklichkeitsprobe, wenn geschossen oder geworfen wird. */
  helden: { figurId: string; npcId: string; waffe: Waffe; fern?: number }[];
  /** Wer in dieser Runde lädt oder die Waffe wechselt, als fertiger Satz. */
  vorbereitung?: string[];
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
/** Platzhalter in der Lebensenergie eines Helden mit Symbolwürfeln: `zustand()` liest daraus handlungsfähig oder bewusstlos. */
const SYMBOL_WOHLAUF = 100;
const SYMBOL_AUSSER_GEFECHT = 1;
/** Wie die Würfelkarte die Aussicht einer Probe nennt: grob, wie bei den Zaubern. */
const aussichtInWorten = (chance: number): string => (chance < KAUM_AUSSICHT ? "kaum Aussicht" : chance < 0.6 ? "ungewiss" : "gute Aussicht");
const ERINNERUNGEN_JE_ABENTEUER = 6;
/** So viele Sätze aus dem Gedächtnis hängt der Server höchstens an eine Nachricht an den Spielleiter. */
const MERKSAETZE_JE_ZUG = 6;
const MERKSAETZE_ZUM_AUFTAKT = 15;
/** So viele bestehende Sätze zeigt er höchstens, bevor ein neuer dazukommt. */
const MERKSAETZE_ZUR_PRUEFUNG = 8;
/** Erst nach so vielen Zügen legt er denselben Satz wieder vor. */
const MERKPAUSE = 15;

interface Verwahrung {
  figurId: string;
  ort: string;
  waffen: Waffe[];
  inventar: Gegenstand[];
  silbertaler: number;
}

/** Was an einem Ort liegt oder ein NPC bekommen hat; `ort` ist die ID der Szene oder des NPC. */
interface Ablage extends Pick<Verwahrung, "ort" | "waffen" | "inventar" | "silbertaler"> {
  /** Genauere Stelle je Bezeichnung, etwa "hinter dem Fass". */
  stellen?: Record<string, string>;
}

interface Platz {
  id: string;
  name: string;
  figur?: Figur;
}

export interface Bewegung {
  gegenstand: string;
  von: string;
  nach: string;
  anzahl?: number;
  notiz?: string;
  stelle?: string;
  gewicht?: number;
  sperrig?: boolean;
  ruestungsschutz?: number;
  anwendungen?: number;
  /** IDs weiterer Helden, die mit anfassen. */
  mit?: string[];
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
  /** Spieler, die gerade nicht am Tisch sind: Ihren Helden spielt der Autopilot (Spieler-IDs). */
  autopilot?: string[];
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
  /** Wer Bogen oder Armbrust in der Hand hat und wie viele Kampfrunden er schon lädt. */
  schuetzen?: Record<string, { waffe: string; runden: number }>;
  /** Durch das Spiel bewegte Gegenstände, die gerade kein Held hat. */
  ablagen?: Ablage[];
  /** Was die Helden aus Szenen und von NPCs der Vorlage schon genommen haben. */
  entnommen?: { ort: string; was: string; an: string }[];
  /** Helden in der Reihenfolge ihrer letzten Gelegenheit (Probe, Zauber oder Hinweis an den Spielleiter), die jüngste zuletzt. */
  gelegenheiten?: string[];
  /** Züge mit Ansagen der Spieler, seit zuletzt ein Spieler würfeln musste. */
  zuegeOhneWurf?: number;
  /** Szenen, in denen die Gruppe gerastet hat (Hausregel "astralrast"). */
  rasten?: string[];
  /** Es ist Nacht; ohne Angabe Tag. Wählt das Szenenbild und ist Voraussetzung der Nachtruhe. */
  nacht?: boolean;
  /** Gezählte Züge und wann welcher Satz des Gedächtnisses zuletzt beim Spielleiter war. */
  vorgelegt?: { zug: number; saetze: Record<number, number> };
  /** Zauber mit kaum Aussicht, vor denen gewarnt wurde: Schlüssel aus Held, Zauber und Art des Opfers. */
  zauberwarnungen?: Record<string, "gewarnt" | "bestaetigt">;
  /**
   * Figuren, von denen die Runde an diesem Ort schon gehört hat (Schlüssel: NPC-ID). `einzeln`: mit eigenem Namen
   * ("Goblin 2"), sonst nur mit dem der Art; dann bleibt auch ihre Zahl offen.
   */
  genannt?: Record<string, { szeneId: string; einzeln: boolean }>;
  /** Die Gegner der jüngsten Kampfrunde. */
  letzteRunde?: { szeneId: string; npcs: string[] };
  /** Laufender Kampf in einem Abenteuer mit Symbolwürfeln. */
  symbolkampf?: Symbolkampf;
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
  kampf?: { schuss?: boolean; attacke: boolean; parade: boolean; trefferpunkte?: string; waffe?: string; ziel?: string; hinweise?: string[] };
  /** Gesetzt bei einer Probe mit Symbolwürfeln: der Pool. Eintippen lässt sich hier nichts, der Server würfelt. */
  symbol?: { wuerfel: Poolwuerfel[]; aussicht: string };
}

export interface Kampflage {
  runde: number;
  /** Ein Platz der Helden ist dran, und dieser Held hatte in der Runde noch keinen Zug. */
  dran: boolean;
  deckung: boolean;
  gegner: { name: string; entfernung: string; besiegt: boolean; deckung: boolean }[];
  waffen: { name: string; reichweite: string }[];
}

export interface GruppenEintrag {
  figurId: string;
  name: string;
  heldentyp: string;
  spieler: string;
  zustand: Zustand;
  /** Sieht die ganze Runde: die Treffer stehen ohnehin für alle im Protokoll. */
  lebensenergie: { aktuell: number; max: number };
  /** Nur bei Zauberkundigen; steht auf der Bühne neben der Lebensenergie. */
  astralenergie?: { aktuell: number; max: number };
  /** Der Spieler ist gerade weg, eine KI spielt den Helden in seinem Sinn weiter. */
  autopilot?: boolean;
  /** Nur mit Symbolwürfeln: Wunden und Erschöpfung statt Lebens- und Astralenergie. */
  symbol?: { wunden: { aktuell: number; max: number }; erschoepfung: { aktuell: number; max: number } };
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
  nacht?: boolean;
  bilder?: BilderSicht;
  /** Gezeigte Handzettel; das Bild fehlt, wenn keins vorliegt. */
  handzettel: { id: string; titel: string; beschreibung: string; bild?: string }[];
  anforderungen: OffeneAnforderung[];
  /** Hier wurde gekämpft, und von den Gegnern steht noch jemand. */
  imKampf: boolean;
  /**
   * Trägt der Server ein, nicht das Spiel: "aus" ohne Stimme, "stumm" solange weder eine Bühne zuhört, die sie spielt,
   * noch diese Ansicht selbst. Fehlt bei Sichten, die nicht über den Server gehen.
   */
  sprachausgabe?: "aus" | "stumm" | "an";
  /** Trägt der Server ein, wenn es Musik gibt: das Stück zur Lage (unter /musik/<stueck>) und wie laut es gespielt wird. */
  musik?: { stueck?: string; stufe: "aus" | "leise" | "normal" };
  /** Aussehen der Oberfläche, wenn es vom gewohnten abweicht (`gestaltungVon`). */
  gestaltung?: string;
}

/** Bilder, die schon gezeigt werden dürfen: betretene Szenen und Figuren, die hier zu sehen sind. */
export interface BilderSicht {
  /** Adresse des Bildes je betretener Szene; ein eigenes Nachtbild steht unter `<id>-nacht`. */
  szenen: Record<string, string>;
  /** Figuren in der aktuellen Szene, je Vorlage ein Bild. */
  /** `bild` fehlt, wenn es zu dieser Figur keines gibt: Sie steht dann nur mit Namen da. */
  figuren: { name: string; bild?: string; anzahl: number; besiegt: boolean }[];
}
export interface SpielerSicht extends SichtBasis {
  rolle: "spieler";
  spieler: { id: string; name: string };
  figur?: Figur;
  last?: Last;
  /** Nur vor dem Spielbeginn. */
  markt?: Markt;
  /** Für die Schnellwahl: Namen der Figuren hier, die die Runde schon kennt. Ob jemand feindlich ist, steht nicht dabei. */
  figurenHier: string[];
  /** Für die Schnellwahl: die Schusswaffe, die der Held gerade in der Hand hält, und ob sie geladen und gespannt ist. */
  schusswaffe?: { waffe: string; bereit: boolean };
  /** Der Autopilot spielt gerade diesen Helden. */
  autopilot: boolean;
  /** Nur mit Symbolwürfeln und vor dem Spielbeginn: die fertigen Helden zur Auswahl; `spieler` nennt, wer ihn schon hat. */
  heldenwahl?: { id: string; name: string; spezies: string; laufbahn: string; spieler?: string }[];
  /** Nur mit Symbolwürfeln: der eigene Heldenbogen. */
  symbolbogen?: Symbolbogen;
  /** Nur in einem Kampf mit Symbolwürfeln: was der eigene Held davon sieht. */
  kampflage?: Kampflage;
}
export interface TischSicht extends SichtBasis {
  rolle: "tisch";
}
export interface LeitungSicht extends SichtBasis {
  rolle: "leitung";
  spieler: { id: string; name: string; token: string; held?: string; autopilot?: boolean }[];
  /** Trägt der Server ein: die Adresse, unter der die Runde ihn erreicht, und der Link der Bühne (online mit Token). */
  /** `koppeln`: Der Server hängt an einem Vermittler, ein Bildschirm lässt sich dort per Code zur Bühne machen. */
  links?: { basis: string; buehne: string; koppeln?: boolean };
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

  // --------------------------------------------------------------- Autopilot

  istAutopilot(spielerId: string): boolean {
    return this.stand.autopilot?.includes(spielerId) ?? false;
  }

  /** Der Spieler ist kurz weg (oder wieder da): Solange spielt eine KI seinen Helden zurückhaltend weiter. */
  autopilotSetzen(spielerId: string, an: boolean): void {
    const spieler = this.spieler(spielerId);
    const figur = this.figurVon(spielerId);
    if (!figur) throw new Error("Erst einen Helden erschaffen.");
    if (this.istAutopilot(spielerId) === an) return;
    this.stand.autopilot = an ? [...(this.stand.autopilot ?? []), spielerId] : this.stand.autopilot!.filter((id) => id !== spielerId);
    this.ereignis("alle", { art: "system", text: an ? `${spieler.name} ist kurz weg: ${figur.name} spielt auf Autopilot.` : `${spieler.name} ist wieder da und spielt ${figur.name} selbst.` });
    this.speichere();
  }

  /** Offene Würfe vertretener Spieler: Für sie würfelt der Server. */
  autopilotWuerfe(): { spielerId: string; anforderungId: number }[] {
    return this.stand.anforderungen.filter((a) => this.istAutopilot(a.spielerId)).map((a) => ({ spielerId: a.spielerId, anforderungId: a.id }));
  }

  /**
   * Vertretene Spieler, deren Ansage jetzt fällig ist. Der Autopilot spricht zuletzt: erst wenn jeder, der
   * selbst am Tisch sitzt, reagiert hat. So kann er sich anschließen, statt die Richtung vorzugeben. Sitzt
   * niemand mehr selbst am Tisch, sagt er nichts; allein spielt die KI das Abenteuer nicht weiter.
   * `folgen`: Von den Anwesenden hat keiner etwas angesagt, dann wartet auch der Autopilot nur ab.
   */
  autopilotDran(): { spielerIds: string[]; folgen: boolean } {
    const nichts = { spielerIds: [], folgen: false };
    if (this.stand.phase !== "spiel" || this.stand.anforderungen.length || this.stand.freigabe || !this.abwarten) return nichts;
    const dabei = this.stand.figuren.filter((f) => zustand(f.lebensenergie.aktuell) === "handlungsfaehig");
    const art = (f: Figur) => this.stand.reaktionen?.[f.spielerId] ?? "offen";
    const selbst = dabei.filter((f) => !this.istAutopilot(f.spielerId));
    if (!selbst.length || selbst.some((f) => art(f) === "offen")) return nichts;
    return {
      spielerIds: dabei.filter((f) => this.istAutopilot(f.spielerId) && art(f) === "offen").map((f) => f.spielerId),
      folgen: selbst.some((f) => art(f) === "gesagt"),
    };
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
    const spieler = { id: `spieler_${++this.stand.zaehler}`, name, token: randomBytes(16).toString("hex") };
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
    this.stand.autopilot = this.stand.autopilot?.filter((id) => id !== spielerId);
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
    if (this.mitSymbolen) throw new Error("In diesem Abenteuer wählt jeder einen der fertigen Helden.");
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

  /** Abenteuer mit Symbolwürfeln: Der Spieler nimmt einen der fertigen Helden; jeden gibt es nur einmal. */
  heldWaehlen(spielerId: string, heldId: string): Figur {
    const spieler = this.spieler(spielerId);
    if (!this.mitSymbolen) throw new Error("In diesem Abenteuer erschafft jeder seinen Helden selbst.");
    if (this.stand.phase !== "vorbereitung") throw new Error("Helden lassen sich nur vor dem Spielbeginn wählen.");
    const held = symbolspiel().helden.find((h) => h.id === heldId);
    if (!held) throw new Error(`Unbekannter Held: ${heldId}`);
    const vergeben = this.stand.figuren.find((f) => f.symbol?.held.id === heldId && f.spielerId !== spielerId);
    if (vergeben) throw new Error(`${held.name} spielt schon ${this.spieler(vergeben.spielerId).name}.`);
    const figur: Figur = {
      id: this.figurVon(spielerId)?.id ?? `held_${++this.stand.zaehler}`,
      spielerId,
      name: held.name,
      symbol: { held: structuredClone(held), wunden: 0, erschoepfung: 0 },
      // Platzhalter des Basis-Spiels, damit der Kern (Abwarten, Bühne, Karte) den Helden führen kann.
      heldentyp: "abenteurer",
      stufe: 1,
      abenteuerpunkte: 0,
      eigenschaften: { mut: 10, klugheit: 10, charisma: 10, geschicklichkeit: 10, koerperkraft: 10 },
      attacke: 0,
      parade: 0,
      ruestungsschutz: 0,
      lebensenergie: { aktuell: SYMBOL_WOHLAUF, max: SYMBOL_WOHLAUF },
      waffen: [],
      inventar: [],
      silbertaler: 0,
    };
    this.stand.figuren = this.stand.figuren.filter((f) => f.spielerId !== spielerId).concat(figur);
    this.ereignis("alle", { art: "system", text: `${spieler.name} spielt ${held.name} (${held.spezies}, ${held.laufbahn}).` });
    this.speichere();
    return figur;
  }

  get mitSymbolen(): boolean {
    return this.abenteuer.regelsystem === "symbol";
  }

  /**
   * Probe mit Symbolwürfeln: Der Server baut den Pool aus Eigenschaft, Rang und Schwierigkeitsgrad und würfelt, sobald
   * der Spieler die Karte antippt. `frei`: Vorteile und Bedrohungen bucht nicht der Server, der Spielleiter deutet sie.
   */
  symbolprobeAnfordern(figurId: string, fertigkeit: string, stufe: string, grund: string, umstaende: { guenstig?: number; unguenstig?: number; aufwerten?: number; frei?: boolean } = {}): string {
    const figur = this.figur(figurId);
    const { regeln } = symbolspiel();
    if (!figur.symbol) throw new Error(`${figur.name} ist kein Held dieses Regelsystems.`);
    if (ausserGefecht(figur.symbol)) throw new Error(`${figur.name} ist außer Gefecht.`);
    const f = regeln.fertigkeiten[fertigkeit];
    if (!f) throw new Error(`Unbekannte Fertigkeit "${fertigkeit}": erlaubt sind ${Object.keys(regeln.fertigkeiten).join(", ")}.`);
    const zahl = (n: number | undefined, was: string) => {
      if (n !== undefined && (n < 0 || n > 5)) throw new Error(`${was}: erlaubt sind 0 bis 5.`);
      return n ?? 0;
    };
    const zusatz = regeln.zusatzwuerfel ?? {};
    const brauche = (id: string | undefined, n: number, was: string): Pool => {
      if (n && !id) throw new Error(`Die Regeldaten nennen keinen Würfel für ${was} (zusatzwuerfel).`);
      return n && id ? { [id]: n } : {};
    };
    const umstand = vereine(
      brauche(zusatz.guenstig, zahl(umstaende.guenstig, "Günstige Umstände"), "günstige Umstände"),
      brauche(zusatz.unguenstig, zahl(umstaende.unguenstig, "Ungünstige Umstände"), "ungünstige Umstände"),
    );
    let pool = probenpool(regeln, figur.symbol.held, fertigkeit, stufe, umstand);
    const auf = zahl(umstaende.aufwerten, "Aufwerten der Schwierigkeit");
    if (auf) pool = werteAuf(regeln, pool, regeln.schwierigkeiten!.wuerfel, auf);
    this.merkeGelegenheit(figurId);
    this.fordereAn(figur, {
      art: "symbolprobe",
      fertigkeit,
      stufe,
      pool,
      frei: !!umstaende.frei,
      wuerfel: poolzeile(regeln, pool),
      text: `${grund}: Probe auf ${f.name} (${stufe})`,
    });
    return `Probe auf ${f.name} (${stufe}) von ${figur.name} angefordert: ${poolzeile(regeln, pool)}, Aussicht ${Math.round(erfolgschance(regeln, pool) * 100)} %. Der Server würfelt, sobald der Spieler die Karte antippt; das Ergebnis kommt als Nachricht.`;
  }

  private werteSymbolprobeAus(a: Extract<Anforderung, { art: "symbolprobe" }>): void {
    const figur = this.figur(a.figurId);
    const { regeln } = symbolspiel();
    const wurf = wuerfle(regeln, a.pool, this.zufall);
    const e = werteAus(wurf);
    const kopf = `${figur.name}: Probe auf ${regeln.fertigkeiten[a.fertigkeit]!.name} (${a.stufe}), ${poolzeile(regeln, a.pool)}. ${ergebniszeile(e)}`;
    // Grundverwendung nach dem Einsteigerset: je Vorteil 1 Erschöpfung weniger, je Bedrohung 1 mehr.
    let folge = "";
    let fuerMeister = "";
    if (a.frei) {
      if (e.vorteile || e.bedrohungen) fuerMeister = " Vorteile und Bedrohungen sind nicht gebucht: Deute sie in der Erzählung.";
    } else if (e.vorteile || e.bedrohungen) {
      const s = figur.symbol!;
      const alt = s.erschoepfung;
      s.erschoepfung = Math.max(0, alt + e.bedrohungen - e.vorteile);
      if (s.erschoepfung !== alt) {
        folge = ` Erschöpfung ${alt} → ${s.erschoepfung} von ${s.held.erschoepfungslimit}.`;
        this.gleicheSymbolAb(figur);
        if (ausserGefecht(s)) folge += ` ${figur.name} bricht zusammen.`;
      }
    }
    if (e.triumphe || e.verzweiflungen) fuerMeister += " Triumph und Verzweiflung deutest du in der Erzählung: eine unverhoffte Wendung zum Guten bzw. zum Schlechten.";
    this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.id !== a.id);
    this.ereignis("alle", { art: "wurf", figurId: figur.id, text: kopf + folge, symbole: wurfbild(regeln, wurf) });
    this.stand.posteingang.push(`[Wurf] ${kopf}${folge}${fuerMeister}`);
    this.speichere();
  }

  /** Der Spielleiter bucht Wunden oder Erschöpfung eines Helden; `um` ist positiv, wenn es schlimmer wird. */
  belastungAendern(figurId: string, feld: "wunden" | "erschoepfung", um: number, grund: string): string {
    const figur = this.figur(figurId);
    const s = figur.symbol;
    if (!s) throw new Error(`${figur.name} ist kein Held dieses Regelsystems.`);
    const alt = s[feld];
    s[feld] = Math.max(0, alt + um);
    this.gleicheSymbolAb(figur);
    const name = feld === "wunden" ? "Wunden" : "Erschöpfung";
    this.ereignis("alle", { art: "wert_geaendert", zielId: figur.id, feld: name, alt, neu: s[feld], grund });
    this.speichere();
    const limit = feld === "wunden" ? s.held.wundenlimit : s.held.erschoepfungslimit;
    return `${figur.name}: ${name} ${alt} → ${s[feld]} von ${limit}${ausserGefecht(s) ? ", außer Gefecht" : ""}.`;
  }

  // ------------------------------------------------- Kampf mit Symbolwürfeln

  /** Alle am Kampf Beteiligten als Kopien für die Regeln; `zurueck` schreibt ihre Änderungen in den Spielstand. */
  private kaempfer(): { alle: Kaempfer[]; zurueck: () => void } {
    const k = this.stand.symbolkampf;
    if (!k) throw new Error("Es läuft kein Kampf. Beginne ihn mit kampf_beginnen.");
    const helden = this.stand.figuren.filter((f) => f.symbol && k.teilnehmer.includes(f.id));
    const npcs = this.stand.npcs.filter((n) => k.teilnehmer.includes(n.id));
    const alle: Kaempfer[] = [
      ...helden.map((f): Kaempfer => {
        const s = f.symbol!;
        const held = structuredClone(s.held);
        return { id: f.id, name: f.name, seite: "helden", spezies: held.spezies, werte: held, ausruestung: held.ausruestung, wunden: s.wunden, erschoepfung: s.erschoepfung, kritisch: s.kritisch ?? 0, besiegt: ausserGefecht(s) };
      }),
      ...npcs.map((n): Kaempfer => {
        const werte = structuredClone(this.vorlage(n.vorlageId).symbol!);
        return { id: n.id, name: n.name, seite: "gegner", werte, ausruestung: [], wunden: n.wunden ?? 0, erschoepfung: 0, kritisch: 0, besiegt: (n.lebensenergie?.aktuell ?? 1) <= 0 };
      }),
    ];
    const zurueck = () => {
      for (const x of alle) {
        const figur = helden.find((f) => f.id === x.id);
        if (figur) {
          const s = figur.symbol!;
          Object.assign(s, { wunden: x.wunden, erschoepfung: x.erschoepfung, kritisch: x.kritisch });
          s.held.waffen = x.werte.waffen;
          s.held.ausruestung = x.ausruestung;
          // Über dem Limit ist er ohnehin außer Gefecht; sonst liegt es an einer kritischen Verletzung.
          s.kampfunfaehig = false;
          s.kampfunfaehig = x.besiegt && !ausserGefecht(s);
          this.gleicheSymbolAb(figur);
        } else {
          const npc = npcs.find((n) => n.id === x.id)!;
          npc.wunden = x.wunden;
          npc.lebensenergie = { aktuell: x.besiegt ? 0 : x.werte.wundenlimit + 1 - Math.min(x.wunden, x.werte.wundenlimit), max: x.werte.wundenlimit + 1 };
        }
      }
    };
    return { alle, zurueck };
  }

  /**
   * Beginnt einen Kampf. `plaetze` ist die Zugfolge: Jeder Platz gehört einer Seite. `entfernungen` nennt je Held, wie
   * weit die Gegner weg sind; wer fehlt, steht in `standard`.
   */
  kampfBeginnen(gegnerIds: string[], plaetze: Seite[], standard: string, entfernungen: Record<string, string> = {}): string {
    if (!this.mitSymbolen) throw new Error("Dieses Abenteuer kämpft in Kampfrunden (kampfrunde).");
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    if (this.stand.symbolkampf) throw new Error("Es läuft schon ein Kampf. Beende ihn mit kampf_beenden.");
    const { regeln } = symbolspiel();
    kampfregeln(regeln);
    const weiten = regeln.reichweiten!;
    const gegner = [...new Set(gegnerIds)].map((id) => this.npc(id));
    if (!gegner.length) throw new Error("Zum Kampf gehört mindestens ein Gegner.");
    for (const n of gegner) {
      if (!this.vorlage(n.vorlageId).symbol) throw new Error(`${n.name} hat im Abenteuer keine Kampfwerte.`);
      if (n.szeneId !== this.stand.aktuelleSzeneId) throw new Error(`${n.name} ist nicht hier.`);
    }
    const helden = this.stand.figuren.filter((f) => f.symbol);
    if (!plaetze.includes("helden") || !plaetze.includes("gegner")) throw new Error("Die Zugfolge braucht Plätze für beide Seiten.");
    const pruefe = (weite: string) => {
      if (!weiten.includes(weite)) throw new Error(`Unbekannte Entfernung "${weite}": erlaubt sind ${weiten.join(", ")}.`);
      return weite;
    };
    pruefe(standard);
    const entfernung: Record<string, string> = {};
    for (const h of helden) for (const n of gegner) entfernung[`${h.id}|${n.id}`] = pruefe(entfernungen[h.id] ?? standard);
    for (const id of Object.keys(entfernungen)) this.figur(id);
    this.stand.symbolkampf = { szeneId: this.stand.aktuelleSzeneId, plaetze, runde: 1, platz: 0, imPlatz: 0, dran: [], teilnehmer: [...helden.map((h) => h.id), ...gegner.map((n) => n.id)], entfernung, zielt: [], deckung: [], abzug: {}, schlange: [], bericht: [] };
    for (const n of gegner) delete n.bedingung;
    this.stand.letzteRunde = { szeneId: this.stand.aktuelleSzeneId, npcs: gegner.map((n) => n.id) };
    this.ereignis("alle", { art: "system", text: `Der Kampf beginnt: ${gegner.map((n) => n.name).join(", ")}.` });
    this.speichere();
    return this.symbolkampfZeilen().join("\n");
  }

  /**
   * Der Zug eines Helden oder Gegners: höchstens zwei Manöver und eine Aktion. Manöver wirken sofort, ein Angriff wartet
   * auf seine Würfel; die Angriffe einer Runde werden in der Reihenfolge der Ansage ausgewertet.
   */
  kampfzug(
    werId: string,
    o: { vorher?: Manoever; vorherZiel?: string; nachher?: Manoever; nachherZiel?: string; aktion: "angriff" | "andere" | "keine"; ziel?: string; waffe?: string; guenstig?: number; unguenstig?: number; schadenBonus?: number },
  ): string {
    const sicherung = structuredClone(this.stand.symbolkampf);
    try {
      const k = this.stand.symbolkampf;
      const { alle, zurueck } = this.kaempfer();
      const { regeln } = symbolspiel();
      const kampf = kampfregeln(regeln);
      const finde = (id: string | undefined, wozu: string) => {
        const x = alle.find((y) => y.id === id);
        if (!x) throw new Error(`${wozu}: "${id ?? ""}" nimmt am Kampf nicht teil. Dabei sind ${alle.map((y) => y.id).join(", ")}.`);
        return x;
      };
      const wer = finde(werId, "Wer am Zug ist");
      for (const art of [o.vorher, o.nachher]) if (art && !MANOEVER.includes(art)) throw new Error(`Unbekanntes Manöver "${art}": erlaubt sind ${MANOEVER.join(", ")}.`);
      for (const n of [o.guenstig, o.unguenstig, o.schadenBonus]) if (n !== undefined && (n < 0 || n > 4)) throw new Error("guenstig, unguenstig und schaden_bonus: 0 bis 4.");
      nimmZug(k!, alle, wer);
      const zeilen: string[] = [];
      const manoever = (art: Manoever | undefined, zielId: string | undefined) => {
        if (!art) return;
        const text = fuehreManoeverAus(regeln, k!, alle, wer, art, zielId ? finde(zielId, "Ziel des Manövers") : undefined);
        if (text) zeilen.push(text);
      };
      if (o.vorher && o.nachher && o.aktion !== "keine" && kampf.zweitesManoever) {
        zeilen.push(`${wer.name} nimmt für ein zweites Manöver ${kampf.zweitesManoever} Erschöpfung in Kauf.${leide(kampf, k!, wer, { erschoepfung: kampf.zweitesManoever })}`);
      }
      manoever(o.vorher, o.vorherZiel);
      let karte: { ziel: Kaempfer; waffe: string; pool: Pool } | undefined;
      if (o.aktion === "angriff" && !wer.besiegt) {
        const ziel = finde(o.ziel, "Ziel des Angriffs");
        if (ziel.seite === wer.seite) throw new Error("Angegriffen wird die andere Seite.");
        if (ziel.besiegt) throw new Error(`${ziel.name} ist schon besiegt.`);
        const waffe = this.waffeInReichweite(regeln, k!, wer, ziel, o.waffe);
        const pool = angriffspool(regeln, k!, wer, ziel, waffe, { guenstig: o.guenstig, unguenstig: o.unguenstig });
        karte = { ziel, waffe: waffe.name, pool };
      }
      manoever(o.nachher, o.nachherZiel);
      zurueck();
      for (const text of zeilen) this.ereignis("alle", { art: "wurf", figurId: wer.seite === "helden" ? wer.id : undefined, text });
      if (karte) {
        let anforderungId: number | undefined;
        if (wer.seite === "helden") {
          const figur = this.figur(wer.id);
          this.fordereAn(figur, { art: "symbolangriff", wuerfel: poolzeile(regeln, karte.pool), text: `Angriff auf ${karte.ziel.name} mit ${karte.waffe}` });
          anforderungId = this.stand.anforderungen.at(-1)!.id;
        }
        k!.schlange.push({ wer: wer.id, ziel: karte.ziel.id, waffe: karte.waffe, pool: karte.pool, bonus: o.schadenBonus ?? 0, anforderungId });
      }
      const ergebnis = this.arbeiteSymbolkampfAb(true);
      this.speichere();
      const angesagt = karte && this.stand.symbolkampf!.schlange.length ? [`Angriff von ${wer.name} auf ${karte.ziel.name} mit ${karte.waffe} angesagt (${poolzeile(regeln, karte.pool)}); ausgewertet wird, sobald alle davor gewürfelt haben.`] : [];
      return [...zeilen, ...angesagt, ergebnis, ...this.symbolkampfZeilen().slice(0, 2)].filter(Boolean).join("\n") || `${wer.name} hat seinen Zug gemacht.`;
    } catch (fehler) {
      this.stand.symbolkampf = sicherung;
      throw fehler;
    }
  }

  /** Die genannte Waffe oder, ohne Angabe, die erste, die bis zum Ziel reicht. */
  private waffeInReichweite(regeln: ReturnType<typeof symbolspiel>["regeln"], k: Symbolkampf, wer: Kaempfer, ziel: Kaempfer, name?: string) {
    if (name) return waffeVon(wer, name);
    const weiten = regeln.reichweiten!;
    const weite = weiten.indexOf(entfernung(k, wer, ziel));
    return wer.werte.waffen.find((w) => weiten.indexOf(w.reichweite) >= weite && (w.anzahl === undefined || w.anzahl > 0)) ?? waffeVon(wer);
  }

  private wuerfleSymbolangriff(anforderungId: number): void {
    const a = this.stand.symbolkampf?.schlange.find((x) => x.anforderungId === anforderungId);
    this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.id !== anforderungId);
    if (a) {
      a.wurf = wuerfle(symbolspiel().regeln, a.pool, this.zufall);
      this.arbeiteSymbolkampfAb(false);
    }
    this.speichere();
  }

  /**
   * Wertet aus, was gewürfelt ist. Im Aufruf des Spielleiters kommt das Ergebnis als Antwort zurück, sonst als Nachricht,
   * sobald die Schlange leer ist.
   */
  private arbeiteSymbolkampfAb(imAufruf: boolean): string {
    const k = this.stand.symbolkampf;
    if (!k) return "";
    const { regeln } = symbolspiel();
    const { alle, zurueck } = this.kaempfer();
    const vorher = k.bericht.length;
    const { fertig, verfallen } = arbeiteAb(regeln, k, alle, (pool) => wuerfle(regeln, pool, this.zufall));
    zurueck();
    this.stand.anforderungen = this.stand.anforderungen.filter((a) => !verfallen.includes(a.id));
    for (const zeile of k.bericht.slice(vorher)) this.ereignis("alle", { art: "wurf", text: zeile.oeffentlich, ...(zeile.wurf ? { symbole: wurfbild(regeln, zeile.wurf) } : {}) });
    if (!fertig || !k.bericht.length) return "";
    const zeilen = k.bericht.map((z) => `${z.oeffentlich}${z.meister ? ` [Nur für dich: ${z.meister}]` : ""}`);
    k.bericht = [];
    const steht = (seite: Seite) => alle.some((x) => x.seite === seite && !x.besiegt);
    const ende = !steht("gegner") ? "Alle Gegner sind besiegt: Rufe kampf_beenden auf." : !steht("helden") ? "Alle Helden sind außer Gefecht: Rufe kampf_beenden auf." : "";
    const text = [...zeilen, ende].filter(Boolean).join("\n");
    if (imAufruf) return text;
    this.stand.posteingang.push(`[Kampfrunde] Ausgewertet, in der Reihenfolge des Geschehens:\n${text}`);
    return "";
  }

  /** Beendet den Kampf; die Helden erholen sich von einem Teil ihrer Erschöpfung. */
  kampfBeenden(): string {
    const k = this.stand.symbolkampf;
    const { alle, zurueck } = this.kaempfer();
    const kampf = kampfregeln(symbolspiel().regeln);
    const offen = k!.schlange.flatMap((a) => (a.anforderungId === undefined ? [] : [a.anforderungId]));
    this.stand.anforderungen = this.stand.anforderungen.filter((a) => !offen.includes(a.id));
    const zeilen: string[] = [];
    for (const h of alle.filter((x) => x.seite === "helden")) {
      const um = Math.min(h.erschoepfung, erholung(kampf, h));
      if (!um) continue;
      h.erschoepfung -= um;
      if (h.besiegt && h.wunden <= h.werte.wundenlimit && h.erschoepfung <= (h.werte.erschoepfungslimit ?? Infinity) && h.kritisch < kampf.kritisch.length) h.besiegt = false;
      zeilen.push(`${h.name} erholt sich: Erschöpfung ${h.erschoepfung + um} → ${h.erschoepfung}.`);
    }
    zurueck();
    this.stand.symbolkampf = undefined;
    for (const text of ["Der Kampf ist vorbei.", ...zeilen]) this.ereignis("alle", { art: "system", text });
    this.speichere();
    const liegen = alle.filter((x) => x.seite === "helden" && x.besiegt).map((x) => x.name);
    return `Der Kampf ist beendet. ${zeilen.join(" ")}${liegen.length ? ` Noch außer Gefecht: ${liegen.join(", ")}. Wer bewusstlos ist, bleibt es, bis jemand ihn behandelt (belastung_aendern).` : ""}`;
  }

  private symbolkampfZeilen(): string[] {
    if (!this.stand.symbolkampf) return [];
    return kampfstand(symbolspiel().regeln, this.stand.symbolkampf, this.kaempfer().alle);
  }

  private kampflageVon(figur: Figur): Kampflage | undefined {
    const k = this.stand.symbolkampf;
    if (!k || !k.teilnehmer.includes(figur.id)) return undefined;
    const { alle } = this.kaempfer();
    const ich = alle.find((x) => x.id === figur.id)!;
    // Nur ansehen: Das Vorrücken über leere Plätze gehört dem Kampf selbst.
    const lage = amZug(structuredClone(k), alle);
    return {
      runde: k.runde,
      dran: !!lage && lage.seite === "helden" && lage.offen.some((x) => x.id === figur.id),
      deckung: k.deckung.includes(figur.id),
      gegner: alle.filter((x) => x.seite === "gegner").map((g) => ({ name: g.name, entfernung: entfernung(k, ich, g), besiegt: g.besiegt, deckung: k.deckung.includes(g.id) })),
      waffen: ich.werte.waffen.filter((w) => w.anzahl === undefined || w.anzahl > 0).map((w) => ({ name: w.name, reichweite: w.reichweite })),
    };
  }

  private poolsicht(pool: Pool): NonNullable<OffeneAnforderung["symbol"]> {
    const { regeln } = symbolspiel();
    return { wuerfel: poolwuerfel(regeln, pool), aussicht: aussichtInWorten(erfolgschance(regeln, pool)) };
  }

  /** Der Kern liest den Zustand eines Helden an der Lebensenergie ab: Wer außer Gefecht ist, gilt dort als bewusstlos. */
  private gleicheSymbolAb(figur: Figur): void {
    if (figur.symbol) figur.lebensenergie.aktuell = ausserGefecht(figur.symbol) ? SYMBOL_AUSSER_GEFECHT : SYMBOL_WOHLAUF;
  }

  /** Übernimmt eine Kopie eines Helden aus einem früheren Abenteuer, mit allem, was er besitzt und gelernt hat. */
  heldUebernehmen(spielerId: string, held: Figur): Figur {
    const spieler = this.spieler(spielerId);
    if (this.stand.phase !== "vorbereitung") throw new Error("Helden lassen sich nur vor dem Spielbeginn übernehmen.");
    if (zustand(held.lebensenergie.aktuell) === "tot") throw new Error(`${held.name} ist tot.`);
    const figur: Figur = { ...structuredClone(held), id: this.figurVon(spielerId)?.id ?? `held_${++this.stand.zaehler}`, spielerId };
    // Wer im alten Spiel mit angefasst hat, zählt hier nicht mehr.
    for (const g of figur.inventar) delete g.mit;
    this.stand.figuren = this.stand.figuren.filter((f) => f.spielerId !== spielerId).concat(figur);
    this.ereignis("alle", { art: "system", text: `${spieler.name} spielt ${figur.name} (${figur.heldentyp}).` });
    this.speichere();
    return figur;
  }

  /**
   * Der Spieler trägt einen Stufenanstieg ein (`steigere` in `src/regeln/helden.ts`). Den W6 würfelt der Server
   * (`wurf` nur für Tests). Geht jederzeit, auch nach dem Abschluss und vor dem nächsten Aufbruch.
   */
  steigern(spielerId: string, wahl: Steigerungswahl, wurf?: number): string {
    const figur = this.figurVon(spielerId);
    if (!figur) throw new Error("Du hast noch keinen Helden.");
    if (this.mitSymbolen) throw new Error("In diesem Abenteuer gibt es keine Stufen.");
    if (zustand(figur.lebensenergie.aktuell) === "tot") throw new Error(`${figur.name} ist tot.`);
    const stufe = (figur.gesteigert ?? 0) + 2;
    const neu = steigere(figur, wahl, wurf ?? this.zufall(6));
    const text = `${figur.name}, Stufe ${stufe}: ${neu.map((n) => n.replace(/^[a-z]+/, (f) => ({ ...WERT_NAMEN, lebensenergie: "Lebensenergie", astralenergie: "Astralenergie" })[f as Probenwert] ?? f)).join(", ")}.`;
    this.ereignis("alle", { art: "system", text });
    this.speichere();
    return text;
  }

  /** Einkauf zu Listenpreisen vor dem Aufbruch, danach handelt der Spielleiter. */
  handeln(spielerId: string, was: "kaufen" | "verkaufen", name: string): string {
    if (this.stand.phase !== "vorbereitung") throw new Error("Der Markt ist nur vor dem Aufbruch offen. Sag dem Spielleiter, was du kaufen oder verkaufen willst.");
    const figur = this.figurVon(spielerId);
    if (!figur) throw new Error("Du hast noch keinen Helden.");
    const markt = marktFuer(figur);
    const schutz = schutzAusInventar(figur);
    let text: string;
    if (was === "kaufen") {
      const ware = markt.waren.find((w) => w.name === name);
      if (!ware) throw new Error(`${name} gibt es hier nicht.`);
      if (ware.gesperrt) throw new Error(`${name}: ${ware.gesperrt}.`);
      if (ware.waffe) figur.waffen.push({ ...ware.waffe });
      const da = ware.ding && figur.inventar.find((g) => g.name === ware.name);
      if (da) da.anzahl += ware.ding!.anzahl;
      else if (ware.ding) figur.inventar.push({ ...ware.ding });
      figur.silbertaler -= ware.preis;
      text = `${figur.name} kauft ${name} für ${ware.preis} Silbertaler.`;
    } else {
      const angebot = markt.ankauf.find((a) => a.name === name);
      if (!angebot) throw new Error(`${name} kauft hier niemand.`);
      const w = figur.waffen.findIndex((x) => x.name === name);
      if (w >= 0) figur.waffen.splice(w, 1);
      else {
        figur.inventar.find((g) => g.name === name)!.anzahl--;
        figur.inventar = figur.inventar.filter((g) => g.anzahl > 0);
      }
      figur.silbertaler += angebot.preis;
      text = `${figur.name} verkauft ${name} für ${angebot.preis} Silbertaler.`;
    }
    this.gleicheSchutzAn(figur, schutz);
    this.ereignis("alle", { art: "system", text });
    this.speichere();
    return text;
  }

  starten(): void {
    if (this.stand.phase !== "vorbereitung") throw new Error("Das Spiel läuft bereits.");
    if (!this.stand.figuren.length) throw new Error("Noch kein Held erschaffen.");
    this.stand.phase = "spiel";
    this.betrete(this.abenteuer.startSzeneId);
    this.stand.posteingang.push(
      `[Spielbeginn] Eröffne das Abenteuer für die Gruppe. Meistersicht der Startszene:\n${JSON.stringify(this.meisterSicht())}${this.gedaechtnisZumAuftakt()}`,
    );
    this.ereignis("alle", { art: "system", text: `Das Abenteuer "${this.abenteuer.titel}" beginnt.` });
    this.speichere();
  }

  // ------------------------------------------------------- Eingaben der Spieler

  /** `fuerAlle`: Die Ansage gilt für die ganze Gruppe, auf die anderen Spieler wird nicht gewartet. */
  aktion(spielerId: string, text: string, fuerAlle = false, autopilot = false): void {
    text = text.trim();
    if (!text) return;
    if (this.stand.phase !== "spiel") throw new Error("Das Spiel läuft gerade nicht.");
    const spieler = this.spieler(spielerId);
    const figur = this.figurVon(spielerId);
    if (!figur) throw new Error("Erst einen Helden erschaffen.");
    this.ereignis("alle", { art: "aktion", spielerId, name: fuerAlle ? `${figur.name} (für alle)` : autopilot ? `${figur.name} (Autopilot)` : figur.name, text });
    this.stand.reaktionen = { ...this.stand.reaktionen, [spielerId]: "gesagt" };
    if (fuerAlle) this.stand.freigabe = true;
    if (this.stand.schluss) this.stand.schluss = "bereit";
    const warnungen = this.stand.zauberwarnungen ?? {};
    for (const k of Object.keys(warnungen)) warnungen[k] = "bestaetigt";
    const wer = `gespielt von ${spieler.name}${autopilot ? " (kurz weg, es spricht der Autopilot)" : ""}`;
    this.stand.posteingang.push(`[${figur.name} (${figur.id}), ${wer}${fuerAlle ? ", für die ganze Gruppe" : ""}]: ${text}${this.zauberauskunft(figur, text)}`);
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
    if (a.art === "symbolprobe" || a.art === "symbolangriff") throw new Error("Diese Würfel wirft der Server: Tippe auf Würfeln.");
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
        if (a.fern === undefined) figur.waffengefecht = true;
        const angriffswert = a.fern === undefined ? figur.attacke + (a.waffe.attacke ?? 0) : figur.eigenschaften.geschicklichkeit - a.fern;
        if (ersterWurf) {
          a.attackeWurf = ergebnis;
          if (a.fern !== undefined) this.verschiesse(figur, a.waffe, npc);
          if (!a.ohneParade) a.paradeWurf = this.zufall(20);
        }
        const r = werteAngriff({
          attacke: angriffswert,
          attackeWurf: a.attackeWurf as number,
          parade: a.ohneParade ? undefined : werte.parade,
          paradeWurf: a.paradeWurf,
          trefferpunkte: a.waffe.trefferpunkte,
          trefferpunkteWurf: ersterWurf ? undefined : ergebnis,
          ruestungsschutz: werte.ruestungsschutz,
        });
        if (r.ausgang === "verfehlt") {
          fertig(`${figur.name} greift ${npc.name} an (${a.fern === undefined ? "Attacke" : `${a.waffe.name}, höchstens`} ${angriffswert}, Wurf ${ergebnis}) und verfehlt.`);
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
        if (waffe) figur.waffengefecht = true;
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
    if (a.art === "symbolprobe") return this.werteSymbolprobeAus(a);
    if (a.art === "symbolangriff") return this.wuerfleSymbolangriff(a.id);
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
    if (a.art === "symbolangriff" && this.stand.symbolkampf) this.stand.symbolkampf.schlange = this.stand.symbolkampf.schlange.filter((x) => x.anforderungId !== a.id);
    this.stand.anforderungen = this.stand.anforderungen.filter((x) => x.id !== anforderungId);
    this.stand.posteingang.push(`[Wurf] Die Runde hat diesen Wurf gestrichen: ${a.text}`);
    this.ereignis("alle", { art: "system", text: `Wurf gestrichen: ${a.text}` });
    if (a.art === "symbolangriff") this.arbeiteSymbolkampfAb(false);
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
    this.speichere();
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

  /** Hausregel "astralrast": Die Gruppe ruht sich aus, Zauberkundige bekommen Astralpunkte zurück. */
  rasten(): string {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    const regel = this.abenteuer.rast;
    if (!regel) throw new Error("Eine Rast bringt in diesem Spiel nichts zurück: Astralenergie erholt sich erst nach dem Abenteuer.");
    if (this.stand.anforderungen.length) throw new Error("Es wird noch gewürfelt; gerastet wird erst danach.");
    const bisher = this.stand.rasten ?? [];
    if (bisher.length >= regel.hoechstens) throw new Error(`Die Gruppe hat schon ${bisher.length}-mal gerastet, mehr bringt in diesem Abenteuer nichts zurück.`);
    if (bisher.includes(this.stand.aktuelleSzeneId)) throw new Error("Hier hat die Gruppe schon gerastet; eine weitere Rast zählt nur an einem anderen Ort.");
    const muede = this.stand.figuren.filter((f) => f.astralenergie && f.astralenergie.aktuell < f.astralenergie.max && zustand(f.lebensenergie.aktuell) !== "tot");
    if (!muede.length) throw new Error("Niemandem fehlen Astralpunkte; die Rast bleibt aufgespart.");
    this.stand.rasten = [...bisher, this.stand.aktuelleSzeneId];
    const zeilen = muede.map((f) => this.wertAendern(f.id, "astralenergie", Math.min(regel.astralpunkte, f.astralenergie!.max - f.astralenergie!.aktuell), "Rast"));
    this.ereignis("alle", { art: "system", text: "Die Gruppe rastet. Zauberkundige schöpfen neue Astralkraft." });
    this.speichere();
    return `${zeilen.join("; ")}. Lebensenergie kommt durch die Rast nicht zurück. Noch ${regel.hoechstens - this.stand.rasten.length} Rasten möglich.`;
  }

  tageszeitSetzen(zeit: string): string {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    if (zeit !== "tag" && zeit !== "nacht") throw new Error("Tageszeit: erlaubt sind tag, nacht.");
    this.stand.nacht = zeit === "nacht";
    this.speichere();
    return `Es ist jetzt ${this.stand.nacht ? "Nacht" : "Tag"}.`;
  }

  /** Die Gruppe hat die Nacht geschlafen: Lebenspunkte zurück, danach ist es Tag. Nur wenn das Abenteuer es vorsieht. */
  nachtruhe(gestoert = false): string {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    const regel = this.abenteuer.nachtruhe;
    if (!regel) throw new Error("Eine Nachtruhe bringt in diesem Abenteuer nichts zurück: Lebensenergie erholt sich erst danach.");
    if (!this.stand.nacht) throw new Error("Es ist noch Tag. Setze erst die Tageszeit auf nacht, erzähle den Abend und ruf nachtruhe auf, wenn die Nacht vorbei ist.");
    if (this.stand.kampf || this.stand.anforderungen.length) throw new Error("Es wird noch gewürfelt oder gekämpft; die Nacht endet erst danach.");
    const punkte = gestoert ? regel.gestoert : regel.ungestoert;
    const zeilen = this.stand.figuren
      .filter((f) => f.lebensenergie.aktuell < f.lebensenergie.max && zustand(f.lebensenergie.aktuell) !== "tot")
      .map((f) => this.wertAendern(f.id, "lebensenergie", Math.min(punkte, f.lebensenergie.max - f.lebensenergie.aktuell), gestoert ? "Gestörte Nachtruhe" : "Nachtruhe"));
    this.stand.nacht = false;
    this.ereignis("alle", { art: "system", text: gestoert ? "Die unruhige Nacht ist vorbei. Die Helden haben sich etwas erholt." : "Die Nacht ist vorbei. Die Helden haben sich erholt." });
    this.speichere();
    return `${zeilen.join("; ") || "Niemand war verletzt"}. Es ist jetzt Tag. Astralenergie kommt durch den Schlaf nicht zurück.`;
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
  attackeAnfordern(figurId: string, npcId: string, waffenName?: string, ohneParade = false, schuss?: Schuss): string {
    const figur = this.figur(figurId);
    const npc = this.npc(npcId);
    this.werte(npc);
    if (zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") {
      throw new Error(`${figur.name} ist nicht handlungsfähig.`);
    }
    const waffe = this.waehleWaffe(figur, waffenName, !!schuss);
    const fern = schuss && this.pruefeSchuss(figur, waffe, schuss);
    const abgesetzt = this.macheHaendeFrei([figurId]);
    this.fordereAn(figur, {
      art: "attacke",
      npcId,
      waffe,
      fern,
      ohneParade: ohneParade || fern !== undefined,
      wuerfel: "1W20",
      text: fern === undefined ? `Angriff auf ${npc.name} mit ${waffe.name}: Attacke mit 1W20` : `${waffe.name} auf ${npc.name}: ${this.schusshinweis(figur, fern)}`,
    });
    return `${abgesetzt}Attacke von ${figur.name} auf ${npc.name} angefordert. Das Ergebnis kommt als Nachricht.`;
  }

  /** Ein NPC greift einen Helden an: der Server würfelt für den NPC, der Spieler pariert selbst. */
  npcAngriff(npcId: string, figurId: string, ohneParade = false, fern = false): string {
    const npc = this.npc(npcId);
    const figur = this.figur(figurId);
    const werte = this.werte(npc);
    if ((npc.lebensenergie?.aktuell ?? 1) <= 0) throw new Error(`${npc.name} ist besiegt.`);
    // Schüsse und Würfe lassen sich nicht parieren (eigene Festlegung, wie bei den Fernwaffen der Helden).
    if (fern || this.haeltSchusswaffe(figur)) ohneParade = true;
    const greiftAn = fern ? `${npc.name} wirft oder schießt auf ${figur.name}` : `${npc.name} greift ${figur.name} an`;
    this.macheHaendeFrei([figurId]);
    const attacke = werteProbe(werte.attacke, this.zufall(20));
    if (!attacke.gelungen) {
      const text = `${greiftAn} und verfehlt.`;
      this.ereignis("alle", { art: "wurf", figurId, text });
      return text;
    }
    if (ohneParade || zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") {
      const text = `${greiftAn}. ${this.npcTrifft(npc, figur)}`;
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
  private waehleWaffe(figur: Figur, name: string | undefined, schuss: boolean): Waffe {
    const waffe = name ? figur.waffen.find((w) => gleichnamig(w.name, name)) : schuss ? undefined : nahkampfwaffen(figur.waffen)[0];
    if (!waffe) throw new Error(`${figur.name} führt keine solche Waffe. Vorhanden: ${figur.waffen.map((w) => w.name).join(", ") || "keine"}`);
    if (!schuss && waffe.nurFern) throw new Error(`Mit ${waffe.name} kann ${figur.name} nur schießen; dazu gehört die Entfernung.`);
    return waffe;
  }

  /** Reichweite und Munition; liefert den Zuschlag auf die Geschicklichkeitsprobe. */
  private pruefeSchuss(figur: Figur, waffe: Waffe, schuss: Schuss): number {
    const daten = fernwaffe(waffe.name);
    if (!daten) throw new Error(`${waffe.name} ist weder Schuss- noch Wurfwaffe der Regeln.`);
    if (daten.munition && !munitionVon(figur, daten)) throw new Error(`${figur.name} hat keine ${daten.munition.name} mehr.`);
    return schusszuschlag(daten, schuss);
  }

  private schusshinweis(figur: Figur, zuschlag: number): string {
    return `Geschicklichkeitsprobe mit 1W20, du triffst mit höchstens ${hoechsterWurf(figur, zuschlag)}`;
  }

  private haeltSchusswaffe(figur: Figur): boolean {
    const s = this.stand.schuetzen?.[figur.id];
    return !!s && figur.waffen.some((w) => w.name === s.waffe);
  }

  private schusswaffeVon(figur: Figur): { waffe: string; bereit: boolean } | undefined {
    if (!this.haeltSchusswaffe(figur)) return undefined;
    const s = this.stand.schuetzen![figur.id]!;
    return { waffe: s.waffe, bereit: s.runden >= (fernwaffe(s.waffe)?.laden ?? 1) };
  }

  /** Nach dem Schuss fehlt ein Pfeil und der Bogen ist leer; eine geworfene Waffe liegt beim Ziel. */
  private verschiesse(figur: Figur, waffe: Waffe, npc: NpcInstanz): void {
    const munition = fernwaffe(waffe.name)?.munition;
    if (munition) {
      const vorrat = figur.inventar.find((g) => gleichnamig(g.name, munition.name));
      if (vorrat) {
        vorrat.anzahl--;
        this.meldeBesitz(figur, vorrat.name, vorrat.anzahl + 1, vorrat.anzahl);
        figur.inventar = figur.inventar.filter((g) => g.anzahl > 0);
      }
      (this.stand.schuetzen ??= {})[figur.id] = { waffe: waffe.name, runden: 0 };
    } else {
      const ort = this.abenteuer.szenen.some((s) => s.id === npc.szeneId) ? npc.szeneId : this.ortVon(figur);
      this.gegenstandBewegen({ gegenstand: waffe.name, von: figur.id, nach: ort, stelle: `von ${figur.name} auf ${npc.name} geworfen` });
    }
  }

  /** Vor einem Kampf in Ruhe geladen und gespannt, oder wieder weggesteckt. */
  waffeBereithalten(figurId: string, waffenName: string, bereit = true): string {
    const figur = this.figur(figurId);
    if (this.stand.kampf) throw new Error("Es läuft eine Kampfrunde; das Laden im Kampf zählt kampfrunde selbst.");
    if (!bereit) {
      delete this.stand.schuetzen?.[figurId];
      this.speichere();
      return `${figur.name} hat die Hände wieder frei.`;
    }
    const waffe = this.waehleWaffe(figur, waffenName, true);
    const daten = fernwaffe(waffe.name);
    if (!daten?.munition) throw new Error(`${waffe.name} muss man nicht laden.`);
    if (!munitionVon(figur, daten)) throw new Error(`${figur.name} hat keine ${daten.munition.name}.`);
    (this.stand.schuetzen ??= {})[figurId] = { waffe: waffe.name, runden: daten.laden ?? 1 };
    this.speichere();
    return `${figur.name} hält ${waffe.name} schussbereit, kann damit aber nicht parieren.`;
  }

  kampfrunde(helden: { figurId: string; npcId: string; waffe?: string; schuss?: Schuss }[], gegner: { npcId: string; figurId: string; angriff?: string }[], ohneParade: string[] = []): string {
    if (this.stand.phase !== "spiel") throw new Error("Es läuft kein Spiel.");
    if (this.stand.kampf) throw new Error("Es läuft schon eine Kampfrunde; ihr Ergebnis kommt als Nachricht.");
    if (!helden.length && !gegner.length) throw new Error("Eine Kampfrunde braucht mindestens einen Angriff.");
    const doppelt = (ids: string[]) => ids.find((id, i) => ids.indexOf(id) !== i);
    const zweimal = doppelt(helden.map((h) => h.figurId));
    if (zweimal) throw new Error(`${zweimal} hat je Kampfrunde nur eine Attacke.`);

    for (const id of ohneParade) if (!this.stand.figuren.some((f) => f.id === id)) this.npc(id);
    const runde: Kampfrunde = { helden: [], gegner: [], wuerfe: {}, ohneParade, vorbereitung: [] };
    // Mit Bogen oder Armbrust in der Hand pariert niemand; wer das Schwert zieht, braucht dafür die ganze Runde (S. 41).
    const schuetzen = { ...this.stand.schuetzen };
    const mitBogen = new Set(this.stand.figuren.filter((f) => this.haeltSchusswaffe(f)).map((f) => f.id));
    for (const h of helden) {
      const figur = this.figur(h.figurId);
      const npc = this.npc(h.npcId);
      this.werte(npc);
      if (zustand(figur.lebensenergie.aktuell) !== "handlungsfaehig") throw new Error(`${figur.name} ist nicht handlungsfähig.`);
      if ((npc.lebensenergie?.aktuell ?? 1) <= 0) throw new Error(`${npc.name} ist besiegt.`);
      const waffe = this.waehleWaffe(figur, h.waffe, !!h.schuss);
      const fern = h.schuss && this.pruefeSchuss(figur, waffe, h.schuss);
      if (fern !== undefined && waffe.nurFern) {
        const laden = fernwaffe(waffe.name)!.laden ?? 1;
        // Eigene Festlegung: In der letzten Laderunde fällt der Schuss schon.
        const runden = Math.min(laden, (schuetzen[figur.id]?.waffe === waffe.name ? schuetzen[figur.id]!.runden : 0) + 1);
        schuetzen[figur.id] = { waffe: waffe.name, runden };
        mitBogen.add(figur.id);
        if (runden < laden) {
          runde.vorbereitung!.push(`${figur.name} lädt ${waffe.name} (Kampfrunde ${runden} von ${laden}), noch kein Schuss.`);
          continue;
        }
      } else if (mitBogen.has(figur.id)) {
        delete schuetzen[figur.id];
        runde.vorbereitung!.push(`${figur.name} lässt ${this.stand.schuetzen![figur.id]!.waffe} sinken und greift zu ${waffe.name}: in dieser Runde weder Angriff noch Parade.`);
        continue;
      }
      runde.helden.push({ figurId: figur.id, npcId: npc.id, waffe, fern });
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
    ohneParade = runde.ohneParade = [...new Set([...ohneParade, ...mitBogen])];
    this.stand.schuetzen = schuetzen;
    const abgesetzt = this.macheHaendeFrei([...helden, ...gegner].map((x) => x.figurId));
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
        angriff && `${angriff.fern === undefined ? "Attacke auf" : angriff.waffe.nurFern ? "Schuss auf" : "Wurf auf"} ${this.npc(angriff.npcId).name} (1W20)`,
        bedroht && "Parade (1W20)",
        angriff && `Trefferpunkte ${angriff.waffe.name} (${angriff.waffe.trefferpunkte})`,
      ].filter(Boolean);
      this.fordereAn(figur, {
        art: "kampf",
        attacke: angriff && { npcId: angriff.npcId, waffe: angriff.waffe, fern: angriff.fern },
        parade: bedroht,
        hinweise: [
          ...(angriff?.fern !== undefined ? [`${angriff.waffe.name}: ${this.schusshinweis(figur, angriff.fern)}. Parieren lässt sich das nicht.`] : []),
          ...this.waffenHinweis(figur, angriff?.fern === undefined ? angriff?.waffe : undefined, bedroht),
          ...(angriff && angriff.fern === undefined && ohneParade.includes(angriff.npcId)
            ? [`${this.npc(angriff.npcId).name} kann in dieser Runde nicht parieren: Gelingt deine Attacke, sitzt der Treffer.`]
            : []),
          ...(ohneParade.includes(figur.id) ? ["Du kannst in dieser Runde nicht parieren."] : []),
        ],
        wuerfel: "1W20",
        text: `Kampfrunde: ${teile.join(", ")}`,
      });
      wartend.push(figur.name);
    }
    if (!wartend.length) return abgesetzt + this.werteKampfrundeAus();
    this.speichere();
    return `${abgesetzt}Kampfrunde läuft, es würfeln: ${wartend.join(", ")}. Das Ergebnis der ganzen Runde kommt als eine Nachricht "[Kampfrunde]". Beende deinen Zug jetzt ohne Text.`;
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
    this.stand.letzteRunde = { szeneId: this.stand.aktuelleSzeneId, npcs: [...new Set([...runde.helden, ...runde.gegner].map((x) => x.npcId))] };
    const meister: string[] = [];
    const melde = (oeffentlich: string, fuerMeister = oeffentlich, figurId?: string) => {
      this.ereignis("alle", { art: "wurf", figurId, text: oeffentlich });
      meister.push(`- ${fuerMeister}`);
    };
    for (const satz of runde.vorbereitung ?? []) melde(satz);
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
        const fern = zug.h.fern;
        // Der Zuschlag gilt nur für das angesagte Ziel; liegt es schon, bleibt der Pfeil auf der Sehne.
        const npc = steht(angesagt) || fern !== undefined ? angesagt : (naechstesZiel(figur.id) ?? angesagt);
        const werte = this.werte(npc);
        const wurf = runde.wuerfe[figur.id] ?? {};
        const kopf = `${figur.name} -> ${npc.name}${npc === angesagt ? "" : ` (${angesagt.name} lag schon am Boden)`}`;
        const waffe = zug.h.waffe;
        // Als Waffengefecht (für Attacke oder Parade beim Stufenanstieg) zählt nur, wer im Nahkampf wirklich zuschlägt.
        if (fern === undefined && kampffaehig(figur) && steht(npc) && figur.waffen.some((w) => w.name === waffe.name)) figur.waffengefecht = true;
        if (!kampffaehig(figur)) melde(`${kopf}: kommt nicht mehr zum Schlag.`, undefined, figur.id);
        else if (!figur.waffen.some((w) => w.name === waffe.name)) melde(`${kopf}: kein Schlag, ${waffe.name} ist zerbrochen.`, undefined, figur.id);
        else if (!steht(npc)) melde(`${kopf}: ${npc.name} liegt schon am Boden.`, undefined, figur.id);
        else if (fern !== undefined && (this.verschiesse(figur, waffe, npc), !werteProbe(figur.eigenschaften.geschicklichkeit, wurf.attacke ?? 20, fern).gelungen)) {
          melde(`${kopf}: ${waffe.name} verfehlt (Wurf ${wurf.attacke}, höchstens ${hoechsterWurf(figur, fern)}).`, undefined, figur.id);
        } else if (fern === undefined && !werteProbe(figur.attacke + (waffe.attacke ?? 0), wurf.attacke ?? 20).gelungen) melde(`${kopf}: verfehlt (Wurf ${wurf.attacke}).`, undefined, figur.id);
        else if (fern === undefined && !hatPariert.has(npc.id) && hatPariert.add(npc.id) && werteProbe(werte.parade, this.zufall(20)).gelungen) {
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
          if (kampffaehig(figur) && parade !== undefined && waffe) figur.waffengefecht = true;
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
        if (stufe > figur.stufe) {
          zusatz = ` Stufe ${figur.stufe} -> ${stufe}; die Steigerungen wählt der Spieler selbst am Handy, buche sie nicht.`;
          // Wer seit der letzten Stufe nicht mit der Waffe gekämpft hat, steigert weder Attacke noch Parade.
          if (figur.waffengefecht === false) figur.steigerungOhneKampf = (figur.steigerungOhneKampf ?? 0) + stufe - figur.stufe;
          figur.waffengefecht = false;
          this.ereignis("alle", { art: "system", text: `${figur.name} erreicht Stufe ${stufe}.` });
        }
        figur.stufe = stufe;
      }
    }
    this.ereignis([figur.spielerId], { art: "wert_geaendert", zielId, feld, alt, neu, grund });
    this.speichere();
    return `${figur.name}: ${feld} ${alt} -> ${neu}${zusatz}`;
  }

  /**
   * Der einzige Weg für Besitz: Ein Gegenstand, eine Waffe oder Geld wechselt den Platz. `von` und `nach` sind Helden, NPCs
   * oder Szenen ("hier" ist die aktuelle), dazu `von` "neu" (hergestellt, gekauft) und `nach` "verbraucht".
   * Was an einem Ort oder bei einem NPC noch nicht im Spiel war, stammt aus der Vorlage; das merkt sich `entnommen`.
   */
  gegenstandBewegen(e: Bewegung): string {
    const anzahl = e.anzahl ?? 1;
    if (!Number.isInteger(anzahl) || anzahl < 1) throw new Error("Die Anzahl muss mindestens 1 sein.");
    if (!e.gegenstand.trim()) throw new Error("Nenne den Gegenstand.");
    const von = e.von === "neu" ? undefined : this.platz(e.von);
    const nach = e.nach === "verbraucht" ? undefined : this.platz(e.nach);
    if (!von && !nach) throw new Error("Neu und gleich verbraucht: Dafür ist kein Aufruf nötig.");
    const mit = (e.mit ?? []).map((id) => this.figur(id).id).filter((id) => id !== nach?.figur?.id);
    if (von && nach && von.id === nach.id && !(von.figur && (mit.length || e.anwendungen !== undefined || e.gewicht !== undefined || e.sperrig !== undefined || e.ruestungsschutz !== undefined || e.notiz))) {
      throw new Error(`${e.gegenstand} ist schon dort.`);
    }
    if (e.ruestungsschutz !== undefined && !(Number.isInteger(e.ruestungsschutz) && e.ruestungsschutz >= 0 && e.ruestungsschutz <= 7)) {
      throw new Error("Der Rüstungsschutz ist eine ganze Zahl von 0 bis 7.");
    }
    if (mit.length && !nach?.figur) throw new Error("Mit anfassen können andere nur bei etwas, das ein Held trägt.");

    // Alles auf einer Kopie, damit ein abgelehnter Aufruf nichts halb ändert.
    const vorher = structuredClone({ figuren: this.stand.figuren, ablagen: this.stand.ablagen, entnommen: this.stand.entnommen });
    try {
      return this.fuehreBewegungAus(e, anzahl, mit, von, nach);
    } catch (fehler) {
      vorher.figuren.forEach((f, i) => Object.assign(this.stand.figuren[i]!, f));
      this.stand.ablagen = vorher.ablagen;
      this.stand.entnommen = vorher.entnommen;
      throw fehler;
    }
  }

  private fuehreBewegungAus(e: Bewegung, anzahl: number, mit: string[], von?: Platz, nach?: Platz): string {
    const hinweise: string[] = [];
    const schutz = new Map([von, nach].flatMap((p) => (p?.figur ? [[p.figur, schutzAusInventar(p.figur)] as const] : [])));
    const name = e.gegenstand.trim();
    const quelle = von && this.besitzVon(von);
    const ort = (p?: Platz) => p?.name ?? "neu";

    if (gleichnamig(name, GELD)) {
      if (quelle && quelle.silbertaler >= anzahl) quelle.silbertaler -= anzahl;
      else if (von?.figur || quelle?.silbertaler) throw new Error(`${ort(von)}: nur ${quelle?.silbertaler ?? 0} ${GELD}.`);
      else if (von) hinweise.push(...this.merkeEntnahme(von, `${anzahl} ${GELD}`, nach));
      if (nach) this.besitzVon(nach).silbertaler += anzahl;
      for (const [p, vz] of [[von, -1], [nach, 1]] as const) {
        if (p?.figur) this.meldeBesitz(p.figur, "silbertaler", p.figur.silbertaler - vz * anzahl, p.figur.silbertaler);
      }
      return this.schliesseBewegungAb(`${anzahl} ${GELD}: ${ort(von)} -> ${nach?.name ?? "ausgegeben"}`, hinweise, schutz, nach);
    }

    let waffe: Waffe | undefined;
    let ding: Gegenstand | undefined;
    const alteWaffe = quelle?.waffen.find((w) => gleichnamig(w.name, name));
    const altesDing = quelle?.inventar.find((g) => gleichnamig(g.name, name));
    if (alteWaffe) {
      if (anzahl > 1) throw new Error("Waffen bitte einzeln bewegen.");
      quelle!.waffen.splice(quelle!.waffen.indexOf(alteWaffe), 1);
      waffe = alteWaffe;
    } else if (altesDing) {
      if (altesDing.anzahl < anzahl) throw new Error(`${ort(von)}: nur ${altesDing.anzahl}x ${altesDing.name}.`);
      if (!nach && altesDing.anwendungen && altesDing.anwendungen > anzahl) {
        altesDing.anwendungen -= anzahl;
        if (von?.figur) this.meldeBesitz(von.figur, `${altesDing.name}, Anwendungen`, altesDing.anwendungen + anzahl, altesDing.anwendungen);
        return this.schliesseBewegungAb(`${altesDing.name} benutzt, noch ${altesDing.anwendungen} Anwendungen bei ${ort(von)}`, hinweise, schutz);
      }
      if (!nach && altesDing.anwendungen && anzahl > altesDing.anwendungen) throw new Error(`${altesDing.name}: nur noch ${altesDing.anwendungen} Anwendungen.`);
      altesDing.anzahl -= anzahl;
      ding = { ...altesDing, anzahl };
      delete ding.mit;
      quelle!.inventar = quelle!.inventar.filter((g) => g.anzahl > 0);
    } else if (von?.figur) {
      const hat = [...von.figur.waffen, ...von.figur.inventar].map((x) => x.name);
      throw new Error(`${von.name} hat kein "${name}". Vorhanden: ${hat.join(", ") || "nichts"}`);
    } else {
      const fernkampf = fernwaffe(name);
      const daten = this.abenteuer.waffen?.find((w) => gleichnamig(w.name, name)) ?? regelwerk().waffen.find((w) => gleichnamig(w.name, name)) ?? (fernkampf && alsWaffe(fernkampf));
      if (daten && anzahl > 1) throw new Error("Waffen bitte einzeln bewegen.");
      if (daten) {
        const { preis: _, ...werte } = daten as Waffe & { preis?: unknown };
        waffe = { ...werte };
      } else {
        ding = { name, anzahl };
        if (nach) hinweise.push("Als Gepäck gebucht. Soll jemand damit angreifen, nimm einen Namen aus der Waffenliste deines Auftrags.");
      }
      if (von) {
        const dort = aufzaehlung(quelle!);
        if (dort) hinweise.push(`Unter dem Abgelegten (${dort}) war es nicht, es zählt deshalb als Fund aus der Vorlage.`);
        hinweise.push(...this.merkeEntnahme(von, anzahl > 1 ? `${anzahl} ${name}` : name, nach));
      }
    }

    if (ding) {
      if (e.notiz) ding.notiz = e.notiz;
      if (e.gewicht !== undefined) ding.gewicht = e.gewicht;
      if (e.sperrig !== undefined) ding.sperrig = e.sperrig;
      if (e.anwendungen !== undefined) ding.anwendungen = e.anwendungen;
      if (e.ruestungsschutz !== undefined) ding.ruestungsschutz = e.ruestungsschutz;
      if (mit.length) ding.mit = mit;
      if (nach?.figur && !istSchild(ding.name)) {
        const wert = schutzwert(ding);
        if (wert === undefined && klingtNachRuestung(ding.name)) {
          hinweise.push(`${ding.name} steht nicht in der Rüstungsliste und schützt deshalb nicht. Ist es eine Körperrüstung, die ${nach.name} trägt, trag ihren Wert nach (von und nach ${nach.id}, ruestungsschutz), gemessen an der Liste: ${regelwerk().ruestungen.map((r) => `${r.name} ${r.ruestungsschutz}`).join(", ")}. Ein Helm allein ist keine.`);
        } else if (wert && !darfTragen(nach.figur.heldentyp, ding)) hinweise.push(`${nach.name} kann ${ding.name} nicht als Rüstung tragen, es zählt nur als Gepäck.`);
        else if (wert) hinweise.push("Getragen wird immer nur eine Rüstung, die beste zählt; der Server hat das schon verrechnet.");
      }
      if (nach && !altesDing && stueckgewicht(ding) === undefined) hinweise.push("Gewicht unbekannt, es zählt als leicht. Ist es schwer, nenne künftig gewicht.");
    }
    const bezeichnung = waffe?.name ?? ding!.name;
    const feld = waffe ? `Waffe: ${bezeichnung}` : `Inventar: ${bezeichnung}`;
    const zahl = (f: Figur) => f.inventar.filter((g) => g.name === bezeichnung).reduce((s, g) => s + g.anzahl, 0);
    if (nach) {
      const ziel = this.besitzVon(nach);
      if (waffe) {
        if (nach.figur) this.pruefeWaffe(nach.figur, waffe);
        ziel.waffen.push(waffe);
      } else {
        // Zusammengelegt wird nur Gleiches: Angebrochenes und gemeinsam Getragenes bleibt für sich.
        const gleich = ziel.inventar.find((g) => g.name === ding!.name && !g.anwendungen && !ding!.anwendungen && !g.mit && !ding!.mit && g.gewicht === ding!.gewicht && g.sperrig === ding!.sperrig && g.ruestungsschutz === ding!.ruestungsschutz);
        if (gleich) gleich.anzahl += anzahl;
        else ziel.inventar.push(ding!);
        if (gleich && ding!.notiz) gleich.notiz = ding!.notiz;
      }
      if (!nach.figur && e.stelle?.trim()) (this.ablageVon(nach).stellen ??= {})[bezeichnung] = e.stelle.trim();
      for (const f of [nach.figur, ...mit.map((id) => this.figur(id))]) {
        if (f && lastVon(f, this.stand.figuren).stufe === "zu_schwer") {
          throw new Error(`Das bekommt ${f.name} nicht hoch (Tragkraft ${f.eigenschaften.koerperkraft * 100} Unzen). Mit mehreren (mit) oder in Teilen geht es vielleicht; sonst lässt es sich höchstens schieben, dann bleibt es am Ort.`);
        }
      }
    }
    const bleibt = von && von.id === nach?.id;
    if (von?.figur && !bleibt) {
      if (waffe) this.ereignis([von.figur.spielerId], { art: "wert_geaendert", zielId: von.figur.id, feld, alt: "getragen", neu: nach?.figur ? `an ${nach.name} gegeben` : "abgegeben" });
      else this.meldeBesitz(von.figur, feld, zahl(von.figur) + anzahl, zahl(von.figur));
    }
    if (nach?.figur && !bleibt) {
      if (waffe) this.ereignis([nach.figur.spielerId], { art: "wert_geaendert", zielId: nach.figur.id, feld, alt: "-", neu: von?.figur ? `von ${von.name} erhalten` : "erhalten", grund: angriffshinweis(waffe) });
      else this.meldeBesitz(nach.figur, feld, zahl(nach.figur) - anzahl, zahl(nach.figur));
    }
    const was = waffe ? `${waffe.name} (${waffenwerte(waffe)})` : `${anzahl > 1 ? `${anzahl} ` : ""}${bezeichnung}`;
    return this.schliesseBewegungAb(`${was}: ${ort(von)} -> ${nach?.name ?? "verbraucht"}`, hinweise, schutz, nach, mit);
  }

  private schliesseBewegungAb(text: string, hinweise: string[], schutz: Map<Figur, number>, nach?: Platz, mit: string[] = []): string {
    this.stand.ablagen = this.stand.ablagen?.filter((a) => aufzaehlung(a));
    const ruestung = [...schutz].map(([f, alt]) => this.gleicheSchutzAn(f, alt).replace(/^, /, `${f.name}: `)).filter(Boolean);
    const last = [nach?.figur, ...mit.map((id) => this.figur(id))].flatMap((f) => (f ? lastfolgen(lastVon(f, this.stand.figuren)).map((x) => `${f.name}: ${x}`) : []));
    this.speichere();
    return [text, ...ruestung, ...last, ...hinweise].join("\n");
  }

  private meldeBesitz(figur: Figur, feld: string, alt: number, neu: number): void {
    this.ereignis([figur.spielerId], { art: "wert_geaendert", zielId: figur.id, feld, alt, neu });
  }

  private platz(id: string): Platz {
    if (gleichnamig(id, "hier")) id = this.stand.aktuelleSzeneId;
    const figur = this.stand.figuren.find((f) => f.id === id);
    if (figur) return { id, name: figur.name, figur };
    const npc = this.stand.npcs.find((n) => n.id === id);
    if (npc) return { id, name: npc.name };
    const szene = this.abenteuer.szenen.find((s) => s.id === id);
    if (szene) return { id, name: szene.titel };
    throw new Error(`"${id}" ist weder Held noch NPC noch Szene. Möglich: IDs aus dem Stand, "hier", als Herkunft "neu", als Ziel "verbraucht".`);
  }

  private ablageVon(p: Platz): Ablage {
    const liste = (this.stand.ablagen ??= []);
    let a = liste.find((x) => x.ort === p.id);
    if (!a) liste.push((a = { ort: p.id, waffen: [], inventar: [], silbertaler: 0 }));
    return a;
  }

  private besitzVon = (p: Platz): Pick<Ablage, "waffen" | "inventar" | "silbertaler"> => p.figur ?? this.ablageVon(p);

  private merkeEntnahme(von: Platz, was: string, nach?: Platz): string[] {
    const liste = (this.stand.entnommen ??= []);
    const frueher = liste.find((x) => x.ort === von.id && gleichnamig(x.was, was));
    liste.push({ ort: von.id, was, an: nach?.name ?? "verbraucht" });
    return frueher ? [`Achtung: ${was} wurde von dort schon einmal genommen (${frueher.an}). War es dasselbe Stück, mach es rückgängig.`] : [];
  }

  /** Was an einem Ort oder bei einem NPC abgelegt ist und was von dort schon weg ist. */
  private besitzstand(ort: string): { liegt?: string; weg?: string } {
    const a = this.stand.ablagen?.find((x) => x.ort === ort);
    const stelle = (n: string) => (a?.stellen?.[n] ? ` [${a.stellen[n]}]` : "");
    const liegt = a && [
      ...a.waffen.map((w) => w.name + stelle(w.name)),
      ...a.inventar.map((g) => `${g.anzahl > 1 ? `${g.anzahl} ` : ""}${g.name}${g.anwendungen ? ` (${g.anwendungen} Anwendungen)` : ""}${stelle(g.name)}`),
      ...(a.silbertaler ? [`${a.silbertaler} ${GELD}${stelle(GELD)}`] : []),
    ].join(", ");
    const weg = this.stand.entnommen?.filter((x) => x.ort === ort).map((x) => `${x.was} (${x.an})`).join(", ");
    return { ...(liegt ? { liegt } : {}), ...(weg ? { weg } : {}) };
  }

  /** Orte, an denen gerade Helden sind: die aktuelle Szene und Nebenräume einer aufgeteilten Gruppe. */
  private ortVon(figur: Figur): string {
    const feld = this.stand.positionen?.[figur.id];
    const aktuell = this.szene(this.stand.aktuelleSzeneId);
    if (!feld || felderVon(aktuell).some((f) => gleich(f, feld))) return aktuell.id;
    return this.abenteuer.szenen.find((s) => this.stand.besucht.includes(s.id) && felderVon(s).some((f) => gleich(f, feld)))?.id ?? aktuell.id;
  }

  private besitzZeilen(): string[] {
    const orte = [...new Set([this.stand.aktuelleSzeneId, ...this.stand.figuren.map((f) => this.ortVon(f))])];
    return orte.flatMap((id) => {
      const { liegt, weg } = this.besitzstand(id);
      return [...(liegt ? [`Abgelegt in ${id}: ${liegt}`] : []), ...(weg ? [`Aus ${id} schon mitgenommen, dort nicht mehr zu finden: ${weg}`] : [])];
    });
  }

  /** Wer kämpft, braucht freie Hände: Sperriges bleibt liegen, wo der Held steht, ohne weitere Folgen (eigene Festlegung). */
  private macheHaendeFrei(figurIds: string[]): string {
    const abgesetzt: string[] = [];
    for (const f of this.stand.figuren) {
      for (const g of f.inventar.filter((x) => istSperrig(x) && [f.id, ...(x.mit ?? [])].some((id) => figurIds.includes(id)))) {
        const platz = this.platz(this.ortVon(f));
        this.gegenstandBewegen({ gegenstand: g.name, anzahl: g.anzahl, von: f.id, nach: platz.id, stelle: `abgesetzt von ${f.name}` });
        this.ereignis("alle", { art: "system", text: `${f.name} setzt ab: ${g.name}.` });
        abgesetzt.push(`${f.name}: ${g.name}`);
      }
    }
    return abgesetzt.length ? `Für den Kampf abgesetzt: ${abgesetzt.join(", ")}. ` : "";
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
      const munition = (name: string) => regelwerk().fernwaffen?.some((x) => x.munition && gleichnamig(x.munition.name, name));
      const weg = (name: string) => !bleibt(name) && (istSchild(name) || munition(name) || auch.some((n) => gleichnamig(n, name)));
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
    this.ereignis("alle", { art: "szenenwechsel", vonSzeneId: von.id, nachSzeneId: nach, titel: this.szene(nach).titel, ...(this.stand.nacht ? { nacht: true } : {}) });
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

  /** Nur bei denen, die dabei waren: Die Erinnerung gehört dem einzelnen Helden und zieht mit ihm weiter. */
  erinnerungNotieren(figurIds: string[], text: string, lehre?: string, geheim = false): string {
    if (!text.trim()) throw new Error("Die Erinnerung ist leer.");
    if (!figurIds.length) throw new Error("Nenne mindestens einen Helden, der es selbst erlebt hat.");
    const abenteuer = this.abenteuer.titel;
    const figuren = figurIds.map((id) => this.figur(id));
    const gemerkt: string[] = [];
    const voll: string[] = [];
    for (const f of figuren) {
      if ((f.erinnerungen ?? []).filter((e) => e.abenteuer === abenteuer).length >= ERINNERUNGEN_JE_ABENTEUER) {
        voll.push(f.name);
        continue;
      }
      f.erinnerungen = [...(f.erinnerungen ?? []), { text: text.trim(), ...(lehre?.trim() ? { lehre: lehre.trim() } : {}), abenteuer, ...(geheim ? { geheim } : {}) }];
      gemerkt.push(f.name);
    }
    this.speichere();
    return [
      gemerkt.length ? `Gemerkt für ${gemerkt.join(", ")}.` : "",
      voll.length ? `${voll.join(", ")}: schon ${ERINNERUNGEN_JE_ABENTEUER} Erinnerungen aus diesem Abenteuer, mehr werden es nicht.` : "",
    ].filter(Boolean).join(" ");
  }

  /** Hält eine Tatsache über Leute, Orte oder Gruppen fest, die auch im nächsten Abenteuer noch gilt. */
  gedaechtnisNotieren(e: { ueber: string; art: Merkart; text: string; auch?: string[]; zu?: string; offen?: boolean; geheim?: boolean; ersetzt?: number[]; geprueft?: boolean }): string {
    const text = e.text.trim();
    const wunsch = e.ueber.trim();
    if (!text || !wunsch) throw new Error("Es fehlt der Name oder der Text.");
    const alle = this.speicher.gedaechtnis();
    const alt = [...new Set(e.ersetzt ?? [])].map((nr) => {
      const s = alle.find((x) => x.id === nr);
      if (!s) throw new Error(`Einen Satz Nr. ${nr} gibt es im Gedächtnis nicht.`);
      return s;
    });
    // Dieselbe Schreibweise wie bisher, sonst zerfällt eine Person in zwei.
    const bekannt = (name: string) => alle.find((s) => [s.ueber, ...(s.auch ?? [])].some((n) => gleichnamig(n, name)))?.ueber ?? name;
    const ueber = bekannt(wunsch);
    if (this.stand.figuren.some((f) => gleichnamig(f.name, ueber))) throw new Error(`${ueber} ist ein Held. Was Helden erleben, gehört in erinnerung_notieren; ein Verhältnis zu jemandem notierst du über diese Person, mit zu: ${ueber}.`);
    if (alle.some((s) => s.ueber === ueber && gleichnamig(s.text, text))) return "Steht schon im Gedächtnis.";
    if (!alt.length) {
      // Der Spielleiter denkt nicht von selbst daran, was er früher notiert hat; erst sehen, dann entscheiden.
      const beruehrt = saetzeUeber(alle, new Set([ueber, ...genannte(alle, [ueber, ...(e.auch ?? []), text].join(" . "), this.heldennamen())])).sort((a, b) => Number(b.ueber === ueber) - Number(a.ueber === ueber)).slice(0, MERKSAETZE_ZUR_PRUEFUNG);
      // "Geprüft" gilt nur, wenn er sie wirklich vor sich hatte; er setzt es sonst auch auf Verdacht.
      const v = this.stand.vorgelegt;
      const gesehen = (s: Merksatz) => v?.saetze[s.id] !== undefined && v.zug - v.saetze[s.id]! < MERKPAUSE;
      if (beruehrt.length && !(e.geprueft && beruehrt.every(gesehen))) {
        this.legeVor(beruehrt.map((s) => s.id));
        this.speichere();
        return `Noch nicht gemerkt, denn dazu steht schon:\n${beruehrt.map(merkzeile).join("\n")}\nIst damit alles gesagt, lass es dabei. Sagt dein Satz dasselbe genauer oder stimmt etwas davon nicht mehr, ruf noch einmal auf mit ersetzt und allen betroffenen Nummern; was daraus weiter gilt, gehört in deinen Satz. Ist es wirklich etwas Neues und alles Bisherige gilt weiter, ruf noch einmal auf mit geprueft: true.`;
      }
    }
    // Andere Namen eines abgelösten Satzes gelten weiter, sonst findet man die Person darunter nicht mehr.
    const auch = [...new Set([...(e.auch ?? []), ...(ueber !== wunsch ? [wunsch] : []), ...alt.flatMap((s) => (s.ueber === ueber ? (s.auch ?? []) : []))].map((n) => n.trim()))].filter((n) => n && n !== ueber);
    const id = this.speicher.merke({
      ueber,
      art: e.art,
      text,
      abenteuer: this.abenteuer.titel,
      ...(auch.length ? { auch } : {}),
      ...(e.zu?.trim() ? { zu: bekannt(e.zu.trim()) } : {}),
      ...(e.offen ? { offen: true } : {}),
      ...(e.geheim ? { geheim: true } : {}),
    });
    for (const s of alt) this.speicher.verwerfe(s.id);
    this.legeVor([id]);
    this.speichere();
    return `Gemerkt als Nr. ${id}${alt.length ? `, Nr. ${alt.map((s) => s.id).join(", ")} gilt nicht mehr` : ""}.`;
  }

  gedaechtnisNachschlagen(suche: string): string {
    const alle = this.speicher.gedaechtnis();
    if (!alle.length) return "Das Gedächtnis ist noch leer.";
    const namen = genannte(alle, suche, this.heldennamen());
    const treffer = saetzeUeber(alle, namen);
    const begriff = suche.trim().toLocaleLowerCase("de");
    if (begriff) treffer.push(...alle.filter((s) => !treffer.includes(s) && `${s.ueber} ${s.zu ?? ""} ${s.text}`.toLocaleLowerCase("de").includes(begriff)));
    if (!treffer.length) return `Dazu steht nichts im Gedächtnis. Bekannt sind: ${[...new Set(alle.map((s) => s.ueber))].join(", ")}.`;
    this.legeVor(treffer.map((s) => s.id));
    this.speichere();
    return treffer.map(merkzeile).join("\n");
  }

  /** Übernimmt das Gedächtnis eines früheren Spiels, bevor dieses beginnt. */
  gedaechtnisUebernehmen(saetze: readonly Omit<Merksatz, "id">[]): void {
    if (this.stand.phase !== "vorbereitung") throw new Error("Das Gedächtnis lässt sich nur vor dem Spielbeginn übernehmen.");
    for (const satz of saetze) this.speicher.merke({ ...satz, id: undefined } as Omit<Merksatz, "id">);
  }

  private heldennamen = (): string[] => this.stand.figuren.map((f) => f.name);

  private legeVor(ids: number[]): void {
    const v = (this.stand.vorgelegt ??= { zug: 0, saetze: {} });
    for (const id of ids) v.saetze[id] = v.zug;
  }

  /**
   * Was der Spielleiter zu den Ansagen, zum Ort und zu den Anwesenden wissen sollte. Der Server legt es ihm von selbst
   * vor: Ein Werkzeug, an das er erst denken müsste, bliebe im Eifer des Spiels liegen.
   */
  gedaechtnisFuer(post: readonly string[]): string {
    const alle = this.speicher.gedaechtnis();
    if (!alle.length) return "";
    const v = (this.stand.vorgelegt ??= { zug: 0, saetze: {} });
    v.zug++;
    const hier = this.stand.npcs.filter((n) => n.szeneId === this.stand.aktuelleSzeneId).map((n) => n.name);
    // Der Auftakt enthält die ganze Meistersicht samt Gedächtnis und braucht nichts mehr.
    const text = [...post.filter((p) => !p.startsWith("[Spielbeginn]")), this.szene(this.stand.aktuelleSzeneId).titel, ...hier].join(" . ");
    const dran = saetzeUeber(alle, genannte(alle, text, this.heldennamen()))
      .filter((s) => v.saetze[s.id] === undefined || v.zug - v.saetze[s.id]! >= MERKPAUSE)
      .slice(0, MERKSAETZE_JE_ZUG);
    this.legeVor(dran.map((s) => s.id));
    this.speichere();
    return dran.length ? `<gedaechtnis>\n${dran.map(merkzeile).join("\n")}\n</gedaechtnis>` : "";
  }

  /** Zum Auftakt: wen und was die Gruppe von früher kennt, dazu alles Offene und was in diesem Abenteuer vorkommt. */
  private gedaechtnisZumAuftakt(): string {
    const alle = this.speicher.gedaechtnis();
    if (!alle.length) return "";
    const a = this.abenteuer;
    const text = [a.titel, a.hintergrund, ...a.szenen.map((s) => s.titel), ...a.npcs.map((n) => n.name)].join(" . ");
    const passend = saetzeUeber(alle, genannte(alle, text, this.heldennamen()));
    const zeilen = [...new Set([...passend, ...alle.filter((s) => s.offen).reverse()])].slice(0, MERKSAETZE_ZUM_AUFTAKT);
    this.legeVor(zeilen.map((s) => s.id));
    return `\n\n<gedaechtnis>\nAus früheren Abenteuern bekannt: ${[...new Set(alle.map((s) => s.ueber))].join(", ")}. Mehr dazu mit gedaechtnis_nachschlagen.${zeilen.length ? `\n${zeilen.map(merkzeile).join("\n")}` : ""}\n</gedaechtnis>`;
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
      if (this.mitSymbolen) return `Noch nicht abgeschlossen, nur vorgemerkt: Die Spieler sollen das Ende mitgestalten. Erzähle die Schlussszene, ohne sie zu beenden, und frage, was die Helden noch tun oder sagen wollen. Halte mit erinnerung_notieren und gedaechtnis_notieren fest, was bleibt. Rufe abenteuer_abschliessen noch einmal auf, wenn sie geantwortet haben. Belohnung: ${belohnung}`;
      const besitz = this.stand.figuren.map((f) => `${f.name}: ${f.silbertaler} Silbertaler${f.inventar.map((g) => `, ${g.anzahl} ${g.name}`).join("")}`);
      return `Noch nicht abgeschlossen, nur vorgemerkt: Die Spieler sollen das Ende mitgestalten. Die ${punkte} Abenteuerpunkte je Held für das bestandene Abenteuer bucht der Server beim Abschließen, buche sie nicht selbst. Vergib jetzt die Belohnung (${belohnung}) und erzähle die Schlussszene, ohne sie zu beenden. Frage dann, wie die gemeinsame Beute geteilt wird, falls das noch offen ist, und was die Helden noch tun oder sagen wollen. Halte mit erinnerung_notieren fest, was jedem Helden aus diesem Abenteuer bleibt und noch nicht notiert ist, und mit gedaechtnis_notieren, was über Leute, Orte und offene Versprechen im nächsten Abenteuer noch gilt. Buche die Teilung, wenn sie geantwortet haben, und rufe dann abenteuer_abschliessen noch einmal auf.\nBesitz: ${besitz.join("; ")}`;
    }
    if (this.mitSymbolen) {
      // Abenteuerpunkte und volle Erholung gehören zum Basis-Spiel; hier bleibt jeder, wie er ist.
      this.stand.symbolkampf = undefined;
      this.stand.phase = "beendet";
      this.ereignis("alle", { art: "system", text: "Das Abenteuer ist zu Ende." });
      this.speichere();
      return "Das Abenteuer ist abgeschlossen; erzähle einen kurzen Ausklang.";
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
      gegenstaende: this.besitzstand(szene.id),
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
      gegenstaende: this.besitzstand(id),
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

  private rastZeile(): string[] | undefined {
    const regel = this.abenteuer.rast;
    if (!regel || !this.stand.figuren.some((f) => f.astralenergie)) return undefined;
    const noch = regel.hoechstens - (this.stand.rasten?.length ?? 0);
    const hier = this.stand.rasten?.includes(this.stand.aktuelleSzeneId) ? ", aber nicht noch einmal in dieser Szene" : "";
    return [`Rast: ${noch > 0 ? `noch ${noch} möglich, je ${regel.astralpunkte} Astralpunkte für jeden Zauberkundigen${hier}` : "keine mehr möglich"}`];
  }

  /** Kurzfassung für den Kopf jeder Nachricht an den Spielleiter. */
  kurzstand(): string {
    const schuetze = (f: Figur) => {
      const vorrat = f.waffen.flatMap((w) => {
        const daten = fernwaffe(w.name);
        return daten?.munition ? [`${munitionVon(f, daten)} ${daten.munition.name}`] : [];
      });
      const s = this.haeltSchusswaffe(f) ? this.stand.schuetzen![f.id]! : undefined;
      const laden = s && (fernwaffe(s.waffe)?.laden ?? 1);
      const hand = s ? `, ${s.waffe} in der Hand (${s.runden >= laden! ? "schussbereit" : `geladen ${s.runden} von ${laden} Kampfrunden`}), keine Parade` : "";
      return `${vorrat.length ? `, ${[...new Set(vorrat)].join(", ")}` : ""}${hand}`;
    };
    const helden = this.stand.figuren.map((f) => {
      if (f.symbol) {
        const { held, wunden, erschoepfung } = f.symbol;
        const weg = this.istAutopilot(f.spielerId) ? ", Spieler kurz weg (Autopilot): nichts Folgenreiches allein von diesem Helden verlangen" : "";
        return `${f.name} (${f.id}), ${held.spezies}, ${held.laufbahn}: Wunden ${wunden}/${held.wundenlimit}, Erschöpfung ${erschoepfung}/${held.erschoepfungslimit}${ausserGefecht(f.symbol) ? ", außer Gefecht" : ""}${weg}`;
      }
      const asp = f.astralenergie ? `, ASP ${f.astralenergie.aktuell}/${f.astralenergie.max}` : "";
      const waffen = f.waffen.map((w) => (waffenwerte(w) === w.trefferpunkte ? w.name : `${w.name} (${waffenwerte(w)})`)).join(", ") || "unbewaffnet";
      const last = lastfolgen(lastVon(f, this.stand.figuren));
      const vertreten = this.istAutopilot(f.spielerId) ? ", Spieler kurz weg (Autopilot): nichts Folgenreiches allein von diesem Helden verlangen" : "";
      return `${f.name} (${f.id}): LE ${f.lebensenergie.aktuell}/${f.lebensenergie.max}${asp}, ${zustand(f.lebensenergie.aktuell)}, Waffen: ${waffen}${schuetze(f)}${last.length ? `, Last: ${last.join(" ")}` : ""}${vertreten}`;
    });
    const besitz = (id: string) => {
      const { liegt, weg } = this.besitzstand(id);
      return `${liegt ? `, hat bekommen: ${liegt}` : ""}${weg ? `, schon abgenommen: ${weg}` : ""}`;
    };
    const npcs = this.stand.npcs
      .filter((n) => n.szeneId === this.stand.aktuelleSzeneId)
      .map((n) => {
        const { attacken = 1, angriffe } = this.abenteuer.npcs.find((v) => v.id === n.vorlageId)?.werte ?? {};
        const arten = angriffe?.length ? `, verschiedene Arten: ${angriffe.map((x) => x.name).join(", ")}` : "";
        const mehrfach = attacken > 1 ? `, ${attacken} Attacken je Kampfrunde, alle ${attacken} im selben Aufruf von kampfrunde eintragen, nicht mit npc_angriff${arten}` : "";
        const kampfwerte = this.vorlage(n.vorlageId).symbol;
        if (kampfwerte) return `${n.name} (${n.id}): Wunden ${n.wunden ?? 0}/${kampfwerte.wundenlimit}${(n.lebensenergie?.aktuell ?? 1) <= 0 ? ", besiegt" : ""}, Absorption ${kampfwerte.absorption}, Waffen: ${kampfwerte.waffen.map((w) => `${w.name} (Schaden ${w.schaden}, bis ${w.reichweite})`).join(", ")}`;
        return `${n.name} (${n.id})${n.lebensenergie ? `: LE ${n.lebensenergie.aktuell}` : ""}${mehrfach}${besitz(n.id)}`;
      });
    return [
      `Szene: ${this.stand.aktuelleSzeneId}`,
      `Helden: ${helden.join("; ")}`,
      `NPCs hier: ${npcs.join("; ") || "keine"}`,
      ...this.symbolkampfZeilen(),
      ...this.aufstellungsZeilen(),
      ...this.besitzZeilen(),
      ...(this.stand.verwahrt?.length ? [this.verwahrtZeile()!] : []),
      ...(this.abenteuer.handzettel?.length ? [`Gezeigte Handzettel: ${this.stand.handzettel?.join(", ") || "keine"}`] : []),
      ...(this.rastZeile() ?? []),
      ...(this.abenteuer.nachtruhe || this.stand.nacht !== undefined ? [`Tageszeit: ${this.stand.nacht ? "Nacht" : "Tag"}`] : []),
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
    if (name.startsWith("szene-")) return this.stand.besucht.includes(name.slice(6).replace(/-nacht$/, ""));
    if (name.startsWith("npc-")) return this.stand.npcs.some((n) => n.vorlageId === name.slice(4) && (n.gesehen || this.stand.besucht.includes(n.szeneId)));
    if (name.startsWith("zettel-")) return !!this.stand.handzettel?.includes(name.slice(7));
    return false;
  }

  private bilderSicht(): BilderSicht | undefined {
    if (this.bilder.size === 0) return undefined;
    const szenen: Record<string, string> = {};
    for (const id of this.stand.besucht.flatMap((s) => [s, `${s}-nacht`])) if (this.bilder.has(`szene-${id}`)) szenen[id] = `bilder/szene-${id}.png`;
    // Zu sehen ist, wer ohne Bedingung in der Szene ist oder vom Spielleiter auf die Karte gestellt wurde.
    const hier = this.stand.npcs.filter(
      (n) => n.szeneId === this.stand.aktuelleSzeneId && (!n.bedingung || this.stand.positionen?.[n.id] !== undefined),
    );
    const figuren: BilderSicht["figuren"] = [];
    for (const vorlageId of new Set(hier.map((n) => n.vorlageId))) {
      const gleiche = hier.filter((n) => n.vorlageId === vorlageId);
      figuren.push({
        name: this.vorlage(vorlageId).name,
        // Bilder sind Beiwerk: Wer da ist, steht auch ohne Bild auf der Bühne.
        ...(this.bilder.has(`npc-${vorlageId}`) ? { bild: `bilder/npc-${vorlageId}.png` } : {}),
        anzahl: gleiche.length,
        besiegt: gleiche.every((n) => n.lebensenergie !== undefined && n.lebensenergie.aktuell <= 0),
      });
    }
    return { szenen, figuren };
  }

  // ------------------------------------------------------------------ Sichten

  spielerSicht(spielerId: string): SpielerSicht {
    const s = this.spieler(spielerId);
    const figur = this.figurVon(spielerId);
    return {
      ...this.sichtBasis((a) => a.spielerId === spielerId),
      rolle: "spieler",
      spieler: { id: s.id, name: s.name },
      figur,
      last: figur && !figur.symbol ? lastVon(figur, this.stand.figuren) : undefined,
      markt: figur && !figur.symbol && this.stand.phase === "vorbereitung" ? marktFuer(figur) : undefined,
      heldenwahl:
        this.mitSymbolen && this.stand.phase === "vorbereitung"
          ? symbolspiel().helden.map((h) => {
              const wer = this.stand.figuren.find((f) => f.symbol?.held.id === h.id);
              return { id: h.id, name: h.name, spezies: h.spezies, laufbahn: h.laufbahn, spieler: wer && this.spieler(wer.spielerId).name };
            })
          : undefined,
      symbolbogen: figur?.symbol && symbolbogen(symbolspiel().regeln, figur.symbol),
      kampflage: figur?.symbol && this.kampflageVon(figur),
      figurenHier: this.figurenHier(),
      schusswaffe: figur && !figur.symbol ? this.schusswaffeVon(figur) : undefined,
      autopilot: this.istAutopilot(spielerId),
    };
  }

  /**
   * Wen die Spieler hier als Ziel auswählen können. In der Szene zu sein genügt nicht, sonst verriete die Auswahl
   * einen Hinterhalt: Die Figur steht auf der Karte, wurde erzählt oder hat schon gekämpft.
   */
  private figurenHier(): string[] {
    const hier = this.stand.aktuelleSzeneId;
    const namen = this.stand.npcs
      .filter((n) => n.szeneId === hier && (n.lebensenergie?.aktuell ?? 1) > 0)
      .flatMap((n) => {
        const genannt = this.stand.genannt?.[n.id];
        if (this.stand.positionen?.[n.id] || (genannt?.szeneId === hier && genannt.einzeln)) return [n.name];
        return genannt?.szeneId === hier ? [this.vorlage(n.vorlageId).name] : [];
      });
    return [...new Set(namen)];
  }

  private get imKampf(): boolean {
    const r = this.stand.letzteRunde;
    return (
      this.stand.phase === "spiel" && r?.szeneId === this.stand.aktuelleSzeneId &&
      this.stand.npcs.some((n) => r.npcs.includes(n.id) && n.szeneId === r.szeneId && (n.lebensenergie?.aktuell ?? 1) > 0)
    );
  }

  /** Merkt sich, welche Figuren dieser Szene in einem Text vorkommen, den alle lesen. */
  private merkeGenannte(text: string, erzaehlt: boolean): void {
    // Beugungen gelten mit: "Goblins", "dem Räuber", "den Räubern". Eine Zahl dahinter gehört zum Namen.
    const kommtVor = (name: string) =>
      new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${/\d$/.test(name) ? "" : "(?:e?[ns]|e)?"}(?![\\p{L}\\p{N}])`, "u").test(text);
    for (const n of this.stand.npcs) {
      const { aktuelleSzeneId: szeneId, genannt } = this.stand;
      if (n.szeneId !== szeneId || (genannt?.[n.id]?.szeneId === szeneId && genannt[n.id]!.einzeln)) continue;
      const art = this.vorlage(n.vorlageId).name;
      const einzeln = kommtVor(n.name);
      // Wer nur unter einer Bedingung auftritt, zählt erst, wenn er wirklich mitmischt, nicht schon im Erzähltext.
      if ((n.bedingung && erzaehlt) || !(einzeln || kommtVor(art))) continue;
      this.stand.genannt = { ...genannt, [n.id]: { szeneId, einzeln } };
    }
  }

  /**
   * Welche Hintergrundmusik zur Lage passt, die liebste Stimmung zuerst; gespielt wird die erste, zu der ein Stück
   * vorliegt. Kampfmusik erst, wenn gekämpft wird: Ein Hinterhalt kündigt sich nicht an.
   */
  musikwunsch(): string[] {
    if (this.stand.phase === "vorbereitung") return ["auftakt", "erkunden"];
    if (this.stand.phase === "beendet") return ["ausklang", "erkunden"];
    const ort = this.abenteuer.szenen.find((s) => s.id === this.stand.aktuelleSzeneId)?.musik;
    return [this.imKampf ? "kampf" : undefined, ort, this.stand.nacht ? "nacht" : undefined, "erkunden"].filter((x): x is string => !!x);
  }

  tischSicht(): TischSicht {
    return { ...this.sichtBasis(() => true), rolle: "tisch" };
  }

  leitungSicht(): LeitungSicht {
    return {
      ...this.sichtBasis(() => true),
      rolle: "leitung",
      spieler: this.stand.spieler.map((s) => ({ ...s, held: this.figurVon(s.id)?.name, autopilot: this.istAutopilot(s.id) || undefined })),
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
      gestaltung: gestaltungVon(this.abenteuer),
      kampfstil: this.kampfstil,
      abwarten: this.abwarten,
      reaktionen: this.abwarten && this.stand.phase === "spiel" && !this.stand.anforderungen.length ? this.reaktionen() : [],
      gruppe: this.stand.figuren.map((f) => ({
        figurId: f.id,
        name: f.name,
        heldentyp: f.symbol ? `${f.symbol.held.spezies}, ${f.symbol.held.laufbahn}` : f.heldentyp,
        symbol: f.symbol && {
          wunden: { aktuell: f.symbol.wunden, max: f.symbol.held.wundenlimit },
          erschoepfung: { aktuell: f.symbol.erschoepfung, max: f.symbol.held.erschoepfungslimit },
        },
        spieler: this.spieler(f.spielerId).name,
        zustand: zustand(f.lebensenergie.aktuell),
        lebensenergie: { ...f.lebensenergie },
        astralenergie: f.astralenergie && { ...f.astralenergie },
        autopilot: this.istAutopilot(f.spielerId) || undefined,
      })),
      imKampf: this.imKampf,
      szene: laeuft
        ? spielersicht(this.abenteuer, this.stand.aktuelleSzeneId, new Set(this.stand.entdeckt))
        : undefined,
      karte: laeuft
        ? kartenSicht(this.abenteuer, this.stand.besucht, this.stand.entdeckt, this.stand.aktuelleSzeneId, this.steine())
        : undefined,
      nacht: this.stand.nacht || undefined,
      bilder: laeuft ? this.bilderSicht() : undefined,
      handzettel: (this.abenteuer.handzettel ?? [])
        .filter((z) => this.stand.handzettel?.includes(z.id))
        .map(({ id, titel, beschreibung }) => ({
          id,
          titel,
          beschreibung,
          bild: this.bilder.has(`zettel-${id}`) ? `bilder/zettel-${id}.png` : undefined,
        })),
      anforderungen: this.stand.anforderungen.filter(zeige).map((a) => ({
        id: a.id,
        figurId: a.figurId,
        figurName: this.figur(a.figurId).name,
        wuerfel: a.wuerfel,
        text: a.text,
        kampf:
          a.art === "kampf"
            ? { ...(a.attacke?.fern !== undefined ? { schuss: true } : {}), attacke: !!a.attacke, parade: a.parade, trefferpunkte: a.attacke?.waffe.trefferpunkte, waffe: a.attacke?.waffe.name, ziel: a.attacke && this.npc(a.attacke.npcId).name, hinweise: a.hinweise }
            : undefined,
        symbol:
          a.art === "symbolprobe" || a.art === "symbolangriff"
            ? this.poolsicht(a.art === "symbolprobe" ? a.pool : (this.stand.symbolkampf?.schlange.find((x) => x.anforderungId === a.id)?.pool ?? {}))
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
    return (v.einmalig ?? !(v.werte || v.symbol)) ? this.stand.npcs.find((n) => n.vorlageId === vorlageId) : undefined;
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
      const anzahl = eintrag.jeHeld ? this.stand.figuren.length : eintrag.anzahl;
      const fehlen = eintrag.bedingung ? anzahl - schonDa.filter((v) => v === vorlage.id).length : anzahl;
      for (let i = 1; i <= fehlen; i++) {
        const nummer = this.stand.npcs.filter((n) => n.vorlageId === vorlage.id).length + 1;
        this.stand.npcs.push({
          id: `${vorlage.id}_${nummer}`,
          vorlageId: vorlage.id,
          name: anzahl > 1 ? `${vorlage.name} ${i}` : vorlage.name,
          szeneId,
          ...(vorlage.werte
            ? { lebensenergie: { aktuell: vorlage.werte.lebensenergie, max: vorlage.werte.lebensenergie } }
            : vorlage.symbol
              ? { wunden: 0, lebensenergie: { aktuell: vorlage.symbol.wundenlimit + 1, max: vorlage.symbol.wundenlimit + 1 } }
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
    // Offene Würfelkarten (`anforderung`) zählen nicht: Der Server hält sie zurück, bis zu Ende erzählt ist.
    // Ansagen auch nicht, sonst ließe sich durch Raten herausfinden, wer hier ist.
    if (sichtbarFuer === "alle" && (inhalt.art === "erzaehlung" || inhalt.art === "wurf")) this.merkeGenannte(inhalt.text, inhalt.art === "erzaehlung");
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

/** Die geworfenen Würfel für den Verlauf: Farbe und was oben liegt. */
function wurfbild(regeln: Wuerfelsatz, wurf: readonly GeworfenerWuerfel[]): Wurfbild[] {
  return wurf.map((w) => ({ name: regeln.wuerfel[w.wuerfel]?.name ?? w.wuerfel, farbe: regeln.wuerfel[w.wuerfel]?.farbe, symbole: [...w.symbole] }));
}
