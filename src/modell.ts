/**
 * Datenmodell Stufe 1 (DSA 1, Basis-Spiel "Der Weg ins Abenteuer").
 * Der Spielzustand lebt hier und in der Datenbank, nicht im Gedächtnis des LLM.
 */

import type { Symbolgegner, Symbolstand } from "./regeln/symbolheld.js";

export const EIGENSCHAFTEN = [
  "mut",
  "klugheit",
  "charisma",
  "geschicklichkeit",
  "koerperkraft",
] as const;
export type Eigenschaft = (typeof EIGENSCHAFTEN)[number];

export const HELDENTYPEN = ["abenteurer", "krieger", "zwerg", "elf", "magier"] as const;
export type Heldentyp = (typeof HELDENTYPEN)[number];

export interface Waffe {
  name: string;
  /** Trefferpunkte-Notation, z. B. "1W6+4". */
  trefferpunkte: string;
  /** Zuschlag auf Attacke und Parade, solange der Held diese Waffe benutzt; negativ ist ein Abzug. */
  attacke?: number;
  parade?: number;
  /** Nach jedem parierten Schlag 2W6: Bei höchstens dieser Augenzahl zerbricht die Waffe ("Das Buch der Regeln"). */
  bruchfaktor?: number;
  /** Bogen, Armbrust: taugt nicht zum Schlagen und Parieren. */
  nurFern?: boolean;
}

export interface Gegenstand {
  name: string;
  anzahl: number;
  notiz?: string;
  /** Unzen je Stück, wo die Gewichtsliste nichts oder etwas Falsches sagt. */
  gewicht?: number;
  /** Braucht beide Hände; ohne Angabe entscheidet das Gewicht. */
  sperrig?: boolean;
  /** Bei einer Rüstung, die nicht in der Rüstungsliste steht. */
  ruestungsschutz?: number;
  /** Verbleibende Anwendungen, etwa eines Tranks. */
  anwendungen?: number;
  /** IDs weiterer Helden, die mit anfassen. */
  mit?: string[];
}

/** Gemeinsame Kampf- und Lebenswerte von Helden und NPCs. */
export interface Kampfwerte {
  attacke: number;
  parade: number;
  ruestungsschutz: number;
  lebensenergie: { aktuell: number; max: number };
  /** Nur bei Zauberkundigen. */
  astralenergie?: { aktuell: number; max: number };
  waffen: Waffe[];
}

export interface Figur extends Kampfwerte {
  id: string;
  spielerId: string;
  name: string;
  heldentyp: Heldentyp;
  stufe: number;
  abenteuerpunkte: number;
  eigenschaften: Record<Eigenschaft, number>;
  inventar: Gegenstand[];
  /** Geld in Silbertalern. */
  silbertaler: number;
  /** Was dieser Held selbst erlebt hat und nicht vergisst; zieht mit ihm ins nächste Abenteuer. */
  erinnerungen?: Erinnerung[];
  /** Wie viele Stufenanstiege schon eingetragen sind; offen sind `stufe - 1 - gesteigert` (`src/regeln/helden.ts`). */
  gesteigert?: number;
  /** Hat der Held seit der letzten Stufe mit der Waffe gekämpft? Ohne Angabe (ältere Spielstände) gilt ja. */
  waffengefecht?: boolean;
  /** Offene Stufenanstiege, vor denen er nicht gekämpft hat: Für so viele gibt es weder Attacke noch Parade. */
  steigerungOhneKampf?: number;
  /**
   * Nur in einem Abenteuer mit Symbolwürfeln (`Abenteuer.regelsystem`): der eigentliche Held. Die Felder des
   * Basis-Spiels darüber sind dann nur Platzhalter, bis `spiel.ts` in Kern und Regelmodul geteilt ist.
   */
  symbol?: Symbolstand;
}

export interface Erinnerung {
  /** In der dritten Person, aus sich heraus verständlich. */
  text: string;
  /** Was der Held daraus gelernt hat. */
  lehre?: string;
  /** Titel des Abenteuers. */
  abenteuer: string;
  /** Davon weiß in der Gruppe nur dieser Held. */
  geheim?: boolean;
}

export interface Npc extends Kampfwerte {
  id: string;
  name: string;
  beschreibung: string;
  mut: number;
  /** Abenteuerpunkte für den Sieg; zugleich Widerstand gegen Zauber. */
  monsterklasse: number;
  /** Feste Stimme für die Sprachausgabe (Stufe 3). */
  stimme?: string;
  /** Was dieser NPC weiß; wird nach jeder Szene fortgeschrieben. */
  wissen: string[];
}

/** Kampfwerte, wie das Abenteuer sie für Gegner angibt. */
export interface GegnerWerte {
  mut: number;
  attacke: number;
  parade: number;
  ruestungsschutz: number;
  lebensenergie: number;
  /** Trefferpunkte-Notation, z. B. "1W6+3". */
  trefferpunkte: string;
  monsterklasse: number;
  /** Attacken je Kampfrunde, ohne Angabe eine. */
  attacken?: number;
  /**
   * Verschiedene Angriffsarten mit eigenen Trefferpunkten, z. B. Biss und Schwanzschlag. Jede geht je Kampfrunde
   * nur einmal; ohne genannte Art gilt `trefferpunkte`.
   */
  angriffe?: { name: string; trefferpunkte: string }[];
}

/** Vorlage für eine Figur des Abenteuers; im Spiel entstehen daraus `Npc`-Instanzen. */
export interface NpcVorlage {
  id: string;
  name: string;
  beschreibung: string;
  werte?: GegnerWerte;
  /** Kampfwerte in einem Abenteuer mit Symbolwürfeln, anstelle von `werte`. */
  symbol?: Symbolgegner;
  /**
   * Es gibt diese Figur nur einmal: Tritt sie in mehreren Szenen auf, geht sie mit, statt neu zu entstehen.
   * Ohne Angabe gilt das für alle Figuren ohne Kampfwerte.
   */
  einmalig?: boolean;
  waffe?: string;
  /** Wie die Figur handelt: Flucht, Aufgabe, Verhör. Nur für den Spielleiter. */
  verhalten: string[];
  /** Was die Figur weiß und preisgeben kann. Nur für den Spielleiter. */
  wissen: string[];
}

export interface Ausgang {
  nach: string;
  /** Was die Helden davon sehen bzw. wo der Ausgang liegt. */
  beschreibung: string;
  art: "tuer" | "vorhang" | "falltuer" | "geheimtuer" | "treppe" | "leiter" | "offen";
  /** Verborgene Ausgänge nennt der Spielleiter erst, wenn die Helden sie finden. */
  verborgen: boolean;
  /** Schloss, Zauber, Bedingung zum Öffnen. Nur für den Spielleiter. */
  hinweis?: string;
}

/**
 * Ein Raum oder Abschnitt des Abenteuers. Der Aufbau folgt dem Regelbuch:
 * allgemeine und spezielle Informationen gehen an die Spieler, die
 * Meisterinformationen nie ungefiltert.
 */
export interface Szene {
  id: string;
  titel: string;
  /** Wörtlich vorzulesender Text, falls das Abenteuer einen vorgibt. */
  vorlesetext?: string;
  /** Auf den ersten Blick sichtbar: Maße, Türen. */
  allgemein: string;
  /** Bei genauerem Hinsehen: Bewohner, Einrichtung. */
  speziell: string;
  /** Nur für den Spielleiter: Geheimnisse, Fallen, Regieanweisungen. */
  meister: string[];
  npcs: { vorlageId: string; anzahl: number; bedingung?: string; /** So viele, wie Helden mitspielen; `anzahl` zählt dann nicht. */ jeHeld?: boolean }[];
  ausgaenge: Ausgang[];
  /** Fundstücke mit Wert und Wirkung. Nur für den Spielleiter, bis sie gefunden sind. */
  schaetze: string[];
  /**
   * Lage auf dem Grundrissplan als Rechtecke im Raster (1 Feld = 1 Meter,
   * x = Spalte ab 1, y = Zeile ab 1 für A, Norden oben). Für Karte und Kampfraster.
   */
  plan?: { x: number; y: number; breite: number; hoehe: number }[];
  /**
   * Stimmung der Hintergrundmusik an diesem Ort, z. B. "taverne": gespielt wird ein Stück dieses Namens aus dem
   * Musikordner, wenn es eines gibt. Die Bühne verrät den Namen nicht, er sollte trotzdem nichts vorwegnehmen.
   */
  musik?: string;
}

/** Etwas, das die Spieler selbst ansehen sollen: Brief, Zeichnung, Inschrift. */
export interface Handzettel {
  id: string;
  titel: string;
  /** Was darauf zu sehen oder zu lesen ist, für die Spieler. Muss ohne Bild genügen. */
  beschreibung: string;
  /** Wann er gezeigt wird. Nur für den Spielleiter. */
  wann: string;
}

export interface Abenteuer {
  id: string;
  titel: string;
  quelle: string;
  /** Ohne Angabe DSA 1. "symbol": Proben mit Symbolwürfeln und fertigen Helden (`src/regeln/symbolheld.ts`), bisher nur Proben. */
  regelsystem?: "symbol";
  /**
   * Aussehen der Oberfläche (Farben, Schrift, Vorspann als Lauftext): Name einer Gestaltung im Stylesheet, bisher
   * "weltraum". Ohne Angabe die des Regelsystems (`gestaltungVon`), für DSA die gewohnte.
   */
  gestaltung?: string;
  /** Was die Helden antreibt; darf erzählt werden. */
  hintergrund: string;
  /** Die Wahrheit hinter dem Abenteuer. Nur für den Spielleiter. */
  meisterwissen: string[];
  startSzeneId: string;
  szenen: Szene[];
  npcs: NpcVorlage[];
  /**
   * Waffen dieses Abenteuers, die nicht in der Waffenliste des Regelwerks stehen oder davon abweichen.
   * Der Name steht auf dem Heldenbogen, darf also nichts verraten.
   */
  waffen?: Waffe[];
  abschluss: {
    bedingung: string;
    /** Feste Punkte für jeden Helden. Entweder dies oder `abenteuerpunkteGruppe`. */
    abenteuerpunkteJeHeld?: number;
    /** Punkte für die ganze Gruppe, je nachdem, in welcher Szene (ID) das Abenteuer endet. Der Server teilt sie unter den Überlebenden auf. */
    abenteuerpunkteGruppe?: Record<string, number>;
    belohnung: string;
  };
  /** Herkunft und Raster der `plan`-Angaben in den Szenen. */
  plan?: { quelle: string; raster: string; genauigkeit: string };
  handzettel?: Handzettel[];
  /** Hausregel "astralrast", gesetzt von `mitHausregel`: was eine Rast jedem Zauberkundigen bringt und wie oft sie zählt. */
  rast?: { astralpunkte: number; hoechstens: number };
  /** Nur wenn die Vorlage es vorsieht: Lebenspunkte, die eine Nacht jedem Helden höchstens zurückbringt; eine gestörte bringt weniger. */
  nachtruhe?: { ungestoert: number; gestoert: number };
  /** Was in der Vorlage fehlt oder unklar ist. */
  luecken: string[];
}

export interface Spielzustand {
  abenteuerId: string;
  aktuelleSzeneId: string;
  /** Fortlaufende Zusammenfassung: wer weiß was, offene Fäden. */
  chronik: string[];
  kampf?: {
    runde: number;
    /** Figuren- und NPC-IDs in Zugreihenfolge. */
    reihenfolge: string[];
    amZug: number;
  };
}

/** Jede Zustandsänderung wird protokolliert; `sichtbarFuer` regelt die Privatsphäre. */
export type EreignisInhalt =
  | { art: "erzaehlung"; text: string }
  /** Was ein Spieler seine Figur tun oder sagen lässt. */
  | { art: "aktion"; spielerId: string; name: string; text: string }
  | { art: "private_nachricht"; spielerId: string; text: string }
  /** Ein Spieler soll würfeln. */
  | { art: "anforderung"; anforderungId: number; figurId: string; text: string }
  /** Ausgewerteter Wurf, für alle am Tisch lesbar formuliert. */
  | { art: "wurf"; figurId?: string; text: string; symbole?: Wurfbild[] }
  | { art: "wert_geaendert"; zielId: string; feld: string; alt: unknown; neu: unknown; grund?: string }
  | { art: "szenenwechsel"; vonSzeneId: string; nachSzeneId: string; titel: string; nacht?: boolean }
  | { art: "handzettel"; zettelId: string; titel: string; text: string }
  | { art: "system"; text: string };

/** Ein geworfener Symbolwürfel für die Anzeige: Farbe und was oben liegt (leer: nichts). */
export interface Wurfbild {
  name: string;
  farbe?: string;
  symbole: string[];
}

/** Gestaltung je Regelsystem, wenn das Abenteuer keine eigene nennt. */
const GESTALTUNG_JE_REGELSYSTEM: Record<string, string> = { symbol: "weltraum" };

export function gestaltungVon(a: Pick<Abenteuer, "gestaltung" | "regelsystem">): string | undefined {
  return a.gestaltung ?? (a.regelsystem ? GESTALTUNG_JE_REGELSYSTEM[a.regelsystem] : undefined);
}

export type Ereignis = {
  id: number;
  zeit: string;
  /** "alle" oder die Spieler-IDs, die das Ereignis sehen dürfen. */
  sichtbarFuer: "alle" | string[];
} & EreignisInhalt;
