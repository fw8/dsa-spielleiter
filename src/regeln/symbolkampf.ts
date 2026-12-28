/**
 * Kampf mit Symbolwürfeln: Plätze in der Zugfolge, die einer Seite gehören statt einer Figur, je Zug eine Aktion und
 * ein Manöver, Entfernungen als Reichweiten statt Feldern. Reine Funktionen auf einem Zustand, den das Spiel speichert.
 * Alle Zahlen kommen aus den Regeldaten (`Symbolregeln.kampf`).
 */
import { probenpool, type Kampfregeln, type Symbolgegenstand, type Symbolgegner, type Symbolregeln, type Symbolwaffe } from "./symbolheld.js";
import { ergebniszeile, poolzeile, werteAus, type GeworfenerWuerfel, type Pool } from "./symbolwuerfel.js";

export type Seite = "helden" | "gegner";

/** Ein Kämpfer, wie die Regeln ihn brauchen; das Spiel baut ihn aus Held oder NPC und schreibt Änderungen zurück. */
export interface Kaempfer {
  id: string;
  name: string;
  seite: Seite;
  spezies?: string;
  werte: Symbolgegner;
  ausruestung: Symbolgegenstand[];
  wunden: number;
  erschoepfung: number;
  kritisch: number;
  besiegt: boolean;
}

/** Ein angesagter Angriff, der noch auf seine Würfel wartet. Der Pool steht fest, sobald er angesagt ist. */
export interface Angriff {
  wer: string;
  ziel: string;
  waffe: string;
  pool: Pool;
  /** Zuschlag auf den Schaden aus einer Sonderregel, den der Spielleiter nennt. */
  bonus: number;
  /** Bei Helden: die Würfelkarte dazu. */
  anforderungId?: number;
  wurf?: GeworfenerWuerfel[];
}

export interface Symbolkampf {
  szeneId: string;
  /** Die Zugfolge: Jeder Platz gehört einer Seite, nicht einer Figur. */
  plaetze: Seite[];
  runde: number;
  /** Der Platz, der gerade vergeben wird, und wie viele Züge darin schon gemacht sind. */
  platz: number;
  imPlatz: number;
  /** Wer in dieser Runde schon am Zug war. */
  dran: string[];
  teilnehmer: string[];
  /** Reichweite je Paar, Schlüssel "<held>|<gegner>". */
  entfernung: Record<string, string>;
  /** Wer gezielt hat und den Würfel dafür noch nicht verbraucht hat. */
  zielt: string[];
  deckung: string[];
  /** Ungünstige Würfel auf die nächste Aktion, etwa aus einer kritischen Verletzung. */
  abzug: Record<string, number>;
  schlange: Angriff[];
  /** Was in dieser Runde schon ausgewertet ist, bis die ganze Schlange abgearbeitet ist. */
  bericht: Zeile[];
}

export interface Zeile {
  oeffentlich: string;
  /** Zusatz nur für den Spielleiter. */
  meister?: string;
  /** Die geworfenen Würfel, wenn zu der Zeile gewürfelt wurde. */
  wurf?: GeworfenerWuerfel[];
}

export const MANOEVER = ["zielen", "deckung", "deckung_verlassen", "naeher", "weiter", "heilmittel", "sonstiges"] as const;
export type Manoever = (typeof MANOEVER)[number];

export function kampfregeln(r: Symbolregeln): Kampfregeln {
  if (!r.kampf || !r.reichweiten?.length) throw new Error("Die Regeldaten nennen keine Kampfregeln (kampf, reichweiten).");
  return r.kampf;
}

export function pruefeKampfregeln(r: Symbolregeln): string[] {
  const k = r.kampf;
  if (!k) return [];
  const fehler: string[] = [];
  const stufen = r.schwierigkeiten?.stufen ?? {};
  const weiten = r.reichweiten ?? [];
  if (!weiten.length) fehler.push("kampf braucht reichweiten");
  for (const [weite, stufe] of Object.entries(k.angriff)) {
    if (!weiten.includes(weite)) fehler.push(`kampf.angriff: unbekannte Reichweite ${weite}`);
    if (!(stufe in stufen)) fehler.push(`kampf.angriff: unbekannter Schwierigkeitsgrad ${stufe}`);
  }
  for (const [f, stufe] of Object.entries(k.imNahkampf ?? {})) {
    if (!r.fertigkeiten[f]) fehler.push(`kampf.imNahkampf: unbekannte Fertigkeit ${f}`);
    if (!(stufe in stufen)) fehler.push(`kampf.imNahkampf: unbekannter Schwierigkeitsgrad ${stufe}`);
  }
  for (const [schritt, n] of Object.entries(k.bewegung)) {
    const [von, nach] = schritt.split(">");
    if (Math.abs(weiten.indexOf(von!) - weiten.indexOf(nach!)) !== 1 || weiten.indexOf(von!) < 0) fehler.push(`kampf.bewegung: "${schritt}" ist kein Schritt zwischen benachbarten Reichweiten`);
    if (!(Number.isInteger(n) && n >= 1)) fehler.push(`kampf.bewegung ${schritt}: ganze Zahl ab 1`);
  }
  if (!(Number.isInteger(k.zweitesManoever) && k.zweitesManoever >= 0)) fehler.push("kampf.zweitesManoever: ganze Zahl ab 0");
  if (!r.eigenschaften[k.erholung?.eigenschaft]) fehler.push("kampf.erholung: unbekannte Eigenschaft");
  if (!r.fertigkeiten[k.erholung?.fertigkeit]) fehler.push("kampf.erholung: unbekannte Fertigkeit");
  if (!Array.isArray(k.kritisch) || !k.kritisch.length) fehler.push("kampf.kritisch: mindestens eine Zeile");
  return fehler;
}

const paar = (a: Kaempfer, b: Kaempfer): string => (a.seite === "helden" ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);

export function entfernung(k: Symbolkampf, a: Kaempfer, b: Kaempfer): string {
  const weite = k.entfernung[paar(a, b)];
  if (!weite) throw new Error(`Zwischen ${a.name} und ${b.name} ist keine Entfernung festgelegt.`);
  return weite;
}

/**
 * Wer jetzt einen Zug machen darf. Rückt dabei über leere Plätze und in die nächste Runde vor. Gibt es weniger Plätze
 * als Kämpfer einer Seite, teilen sie sich die Plätze auf (eigene Lesart: Gleichartige Gegner handeln zusammen).
 */
export function amZug(k: Symbolkampf, alle: readonly Kaempfer[]): { seite: Seite; offen: Kaempfer[] } | undefined {
  for (let i = 0; i < k.plaetze.length * 2 + 2; i++) {
    if (k.platz >= k.plaetze.length) {
      // Die nächste Runde beginnt erst, wenn die laufende ausgewürfelt ist.
      if (k.schlange.length) return undefined;
      k.runde++;
      k.platz = 0;
      k.imPlatz = 0;
      k.dran = [];
    }
    const seite = k.plaetze[k.platz]!;
    const offen = alle.filter((x) => x.seite === seite && !x.besiegt && !k.dran.includes(x.id));
    const rest = k.plaetze.slice(k.platz).filter((p) => p === seite).length;
    if (!offen.length || k.imPlatz >= Math.ceil((offen.length + k.imPlatz) / rest)) {
      k.platz++;
      k.imPlatz = 0;
      continue;
    }
    return { seite, offen };
  }
  return undefined;
}

/** Bucht den Zug eines Kämpfers oder lehnt ihn ab, wenn seine Seite nicht dran ist. */
export function nimmZug(k: Symbolkampf, alle: readonly Kaempfer[], wer: Kaempfer): void {
  if (wer.besiegt) throw new Error(`${wer.name} ist außer Gefecht.`);
  const lage = amZug(k, alle);
  if (!lage) throw new Error("Die Runde ist angesagt. Erst würfeln die Spieler, dann kommt die Auswertung und die nächste Runde.");
  if (lage.seite !== wer.seite || !lage.offen.includes(wer)) {
    const namen = lage.offen.map((x) => `${x.name} (${x.id})`).join(", ");
    throw new Error(`${wer.name} ist jetzt nicht dran. Der Platz gehört den ${lage.seite === "helden" ? "Helden" : "Gegnern"}; noch ohne Zug in dieser Runde: ${namen}.`);
  }
  k.dran.push(wer.id);
  k.imPlatz++;
}

/** Was auf jede Aktion dieses Kämpfers drückt, solange seine kritischen Verletzungen nicht geheilt sind. */
function dauerabzug(regeln: Kampfregeln, wer: Kaempfer): number {
  return regeln.kritisch.slice(0, wer.kritisch).reduce((n, zeile) => n + (zeile.alleAktionen ?? 0), 0);
}

export function waffeVon(wer: Kaempfer, name?: string): Symbolwaffe {
  const waffe = name ? wer.werte.waffen.find((w) => w.name.toLowerCase() === name.toLowerCase()) : wer.werte.waffen[0];
  if (!waffe) throw new Error(`${wer.name} hat keine Waffe "${name ?? ""}". Vorhanden: ${wer.werte.waffen.map((w) => w.name).join(", ") || "keine"}.`);
  if (waffe.anzahl !== undefined && waffe.anzahl <= 0) throw new Error(`${wer.name} hat keine ${waffe.name} mehr.`);
  return waffe;
}

/** Der Pool eines Angriffs nach Entfernung, Zielen und Deckung. Verbraucht dabei das Zielen und einmalige Abzüge. */
export function angriffspool(r: Symbolregeln, k: Symbolkampf, wer: Kaempfer, ziel: Kaempfer, waffe: Symbolwaffe, umstaende: { guenstig?: number; unguenstig?: number } = {}): Pool {
  const regeln = kampfregeln(r);
  const weiten = r.reichweiten!;
  const weite = entfernung(k, wer, ziel);
  if (weiten.indexOf(weite) > weiten.indexOf(waffe.reichweite)) {
    throw new Error(`${ziel.name} ist für ${waffe.name} zu weit weg (Entfernung ${weite}, Reichweite der Waffe ${waffe.reichweite}). ${wer.name} muss erst näher heran oder etwas anderes tun.`);
  }
  const stufe = (weite === weiten[0] ? regeln.imNahkampf?.[waffe.fertigkeit] : undefined) ?? regeln.angriff[weite];
  if (!stufe) throw new Error(`Für Angriffe auf die Entfernung ${weite} ist kein Schwierigkeitsgrad hinterlegt.`);
  const zusatz = r.zusatzwuerfel ?? {};
  if (!zusatz.guenstig || !zusatz.unguenstig) throw new Error("Die Regeldaten nennen keine Würfel für günstige und ungünstige Umstände (zusatzwuerfel).");
  const guenstig = (umstaende.guenstig ?? 0) + (k.zielt.includes(wer.id) ? 1 : 0);
  const unguenstig = (umstaende.unguenstig ?? 0) + (k.deckung.includes(ziel.id) ? 1 : 0) + (k.abzug[wer.id] ?? 0) + dauerabzug(regeln, wer);
  k.zielt = k.zielt.filter((id) => id !== wer.id);
  delete k.abzug[wer.id];
  return probenpool(r, wer.werte, waffe.fertigkeit, stufe, { ...(guenstig ? { [zusatz.guenstig]: guenstig } : {}), ...(unguenstig ? { [zusatz.unguenstig]: unguenstig } : {}) });
}

/** Ein Manöver wirkt sofort. `ziel` braucht es beim Bewegen (auf wen zu, von wem weg) und beim Heilen eines anderen. */
export function fuehreManoeverAus(r: Symbolregeln, k: Symbolkampf, alle: readonly Kaempfer[], wer: Kaempfer, art: Manoever, ziel?: Kaempfer): string {
  const regeln = kampfregeln(r);
  const weiten = r.reichweiten!;
  switch (art) {
    case "zielen":
      if (!k.zielt.includes(wer.id)) k.zielt.push(wer.id);
      return `${wer.name} zielt.`;
    case "deckung":
      if (!k.deckung.includes(wer.id)) k.deckung.push(wer.id);
      return `${wer.name} geht in Deckung.`;
    case "deckung_verlassen":
      k.deckung = k.deckung.filter((id) => id !== wer.id);
      return `${wer.name} verlässt die Deckung.`;
    case "naeher":
    case "weiter": {
      if (!ziel || ziel.seite === wer.seite) throw new Error("Zum Bewegen gehört ein Gegner als Ziel: auf wen zu oder von wem weg.");
      const von = entfernung(k, wer, ziel);
      const nach = weiten[weiten.indexOf(von) + (art === "naeher" ? -1 : 1)];
      if (!nach) throw new Error(`${wer.name} ist schon ${art === "naeher" ? "so nah wie möglich" : "so weit weg wie möglich"} (${von}).`);
      const kosten = regeln.bewegung[`${von}>${nach}`];
      if (kosten === undefined) throw new Error(`Für den Weg von ${von} nach ${nach} ist nichts hinterlegt.`);
      if (kosten > 1) throw new Error(`Der Weg von ${von} nach ${nach} kostet ${kosten} Manöver; das ist noch nicht umgesetzt.`);
      // Wer auf einen Gegner zugeht, nähert sich allen, die bei ihm stehen (eigene Festlegung): Helden bewegen sich
      // gegenüber jedem Gegner in gleicher Entfernung, ein Gegner nur gegenüber dem genannten Helden.
      const mit = wer.seite === "helden" ? alle.filter((x) => x.seite === "gegner" && !x.besiegt && k.entfernung[paar(wer, x)] === von) : [ziel];
      for (const x of mit.includes(ziel) ? mit : [...mit, ziel]) k.entfernung[paar(wer, x)] = nach;
      k.deckung = k.deckung.filter((id) => id !== wer.id);
      return `${wer.name} ${art === "naeher" ? "rückt an" : "setzt sich von"} ${ziel.name} ${art === "naeher" ? "heran" : "ab"}: jetzt ${nach}.`;
    }
    case "heilmittel": {
      const wen = ziel ?? wer;
      const passt = (g: Symbolgegenstand) =>
        g.heilt && g.anzahl > 0 && (!g.heilt.nurSpezies || g.heilt.nurSpezies.includes(wen.spezies ?? "")) && !g.heilt.nichtSpezies?.includes(wen.spezies ?? "");
      const mittel = wer.ausruestung.find(passt);
      if (!mittel) throw new Error(`${wer.name} hat kein Heilmittel, das bei ${wen.name} wirkt.`);
      if (wen.kritisch >= regeln.kritisch.length && regeln.kritisch.at(-1)?.ausserGefecht) throw new Error(`${wen.name} braucht mehr als ein Heilmittel: Erst muss die kritische Verletzung behandelt werden.`);
      const alt = wen.wunden;
      wen.wunden = Math.max(0, alt - mittel.heilt!.wunden);
      mittel.anzahl--;
      if (wen.wunden <= wen.werte.wundenlimit && wen.erschoepfung <= (wen.werte.erschoepfungslimit ?? Infinity)) wen.besiegt = false;
      return `${wer.name} setzt ${mittel.name} ${wen === wer ? "bei sich" : `bei ${wen.name}`} ein: Wunden ${alt} → ${wen.wunden}. Noch ${mittel.anzahl} übrig.`;
    }
    case "sonstiges":
      return "";
  }
}

/** Bucht Wunden und Erschöpfung und was daraus folgt. Gibt die Folgen in Worten zurück. */
export function leide(regeln: Kampfregeln, k: Symbolkampf, wer: Kaempfer, was: { wunden?: number; erschoepfung?: number }): string {
  let folge = "";
  const ohneErschoepfung = wer.werte.erschoepfungslimit === undefined;
  const wunden = (was.wunden ?? 0) + (ohneErschoepfung ? Math.max(0, was.erschoepfung ?? 0) : 0);
  if (wunden) wer.wunden = Math.max(0, wer.wunden + wunden);
  if (!ohneErschoepfung && was.erschoepfung) wer.erschoepfung = Math.max(0, wer.erschoepfung + was.erschoepfung);
  if (wer.besiegt) return folge;
  if (wer.wunden > wer.werte.wundenlimit) {
    wer.besiegt = true;
    folge += wer.seite === "helden" ? ` ${wer.name} geht bewusstlos zu Boden.${kritischeVerletzung(regeln, k, wer)}` : ` ${wer.name} ist besiegt.`;
  } else if (!ohneErschoepfung && wer.erschoepfung > wer.werte.erschoepfungslimit!) {
    wer.besiegt = true;
    folge += ` ${wer.name} bricht erschöpft zusammen.`;
  }
  return folge;
}

/** Ein Gegner ist mit einer kritischen Verletzung besiegt; ein Held trägt die Folgen nach der Zahl seiner Verletzungen. */
export function kritischeVerletzung(regeln: Kampfregeln, k: Symbolkampf, wer: Kaempfer): string {
  if (wer.seite === "gegner") {
    wer.besiegt = true;
    return ` Kritische Verletzung: ${wer.name} ist besiegt.`;
  }
  wer.kritisch++;
  const zeile = regeln.kritisch[Math.min(wer.kritisch, regeln.kritisch.length) - 1]!;
  const teile: string[] = [];
  if (zeile.erschoepfung) {
    wer.erschoepfung += zeile.erschoepfung;
    teile.push(`${zeile.erschoepfung} Erschöpfung`);
    if (!wer.besiegt && wer.erschoepfung > (wer.werte.erschoepfungslimit ?? Infinity)) {
      wer.besiegt = true;
      teile.push("bricht erschöpft zusammen");
    }
  }
  if (zeile.naechsteAktion) {
    k.abzug[wer.id] = (k.abzug[wer.id] ?? 0) + zeile.naechsteAktion;
    teile.push("die nächste Aktion ist erschwert");
  }
  if (zeile.alleAktionen) teile.push("alle Aktionen sind erschwert, bis die Verletzung geheilt ist");
  if (zeile.ausserGefecht) {
    wer.besiegt = true;
    teile.push("außer Gefecht, bis die Verletzung geheilt ist");
  }
  return ` ${wer.kritisch}. kritische Verletzung für ${wer.name}${teile.length ? `: ${teile.join(", ")}` : ""}.`;
}

/**
 * Wertet einen gewürfelten Angriff aus. Eigene Festlegungen, damit niemand am Tisch Symbole verteilen muss:
 * Reichen Vorteile oder ein Triumph bei einem Treffer für eine kritische Verletzung, wird sie ausgelöst. Übrige Vorteile
 * eines Helden nehmen ihm Erschöpfung, Bedrohungen geben ihm welche. Was dann noch übrig ist, und alles bei Gegnern,
 * deutet der Spielleiter. Liegt das Ziel eines Helden schon am Boden, geht der Angriff auf einen anderen Gegner in
 * gleicher Entfernung über.
 */
export function werteAngriffAus(r: Symbolregeln, k: Symbolkampf, alle: readonly Kaempfer[], a: Angriff): Zeile {
  const regeln = kampfregeln(r);
  const finde = (id: string) => alle.find((x) => x.id === id)!;
  const wer = finde(a.wer);
  let ziel = finde(a.ziel);
  if (wer.besiegt) return { oeffentlich: `${wer.name} kommt nicht mehr zum Angriff.` };
  const waffe = waffeVon(wer, a.waffe);
  if (ziel.besiegt) {
    const weite = k.entfernung[paar(wer, ziel)];
    const ersatz = wer.seite === "helden" ? alle.find((x) => x.seite === "gegner" && !x.besiegt && k.entfernung[paar(wer, x)] === weite) : undefined;
    if (!ersatz) return { oeffentlich: `${wer.name} findet kein Ziel mehr: ${ziel.name} liegt schon am Boden.` };
    ziel = ersatz;
  }
  if (waffe.anzahl !== undefined) waffe.anzahl--;
  const e = werteAus(a.wurf!);
  let text = `${wer.name} greift ${ziel.name} mit ${waffe.name} an (${poolzeile(r, a.pool)}). ${ergebniszeile(e)}`;
  let vorteile = e.vorteile;
  if (e.gelungen) {
    const schaden = waffe.schaden + a.bonus + e.erfolge;
    const durch = Math.max(0, schaden - ziel.werte.absorption);
    text += ` Treffer: ${schaden} Schaden, nach Absorption ${durch} ${waffe.betaeubung ? "Erschöpfung" : durch === 1 ? "Wunde" : "Wunden"}.`;
    text += leide(regeln, k, ziel, waffe.betaeubung ? { erschoepfung: durch } : { wunden: durch });
    const kritisch = waffe.kritisch !== undefined && durch > 0 && !(ziel.besiegt && ziel.seite === "gegner");
    if (kritisch && (e.triumphe > 0 || vorteile >= waffe.kritisch!)) {
      if (!e.triumphe) vorteile -= waffe.kritisch!;
      text += kritischeVerletzung(regeln, k, ziel);
    }
  }
  const meister: string[] = [];
  if (wer.seite === "helden") {
    const erholt = Math.min(vorteile, wer.erschoepfung);
    const alt = wer.erschoepfung;
    if (erholt) wer.erschoepfung -= erholt;
    vorteile -= erholt;
    if (e.bedrohungen) text += leide(regeln, k, wer, { erschoepfung: e.bedrohungen });
    if (wer.erschoepfung !== alt) text += ` Erschöpfung von ${wer.name}: ${alt} → ${wer.erschoepfung}.`;
    if (vorteile) meister.push(`${vorteile} Vorteil(e) sind übrig: Deute sie zugunsten von ${wer.name}, etwa mit guenstig 1 beim nächsten Angriff auf ${ziel.name}.`);
  } else {
    if (vorteile) meister.push(`${vorteile} Vorteil(e) für ${wer.name}: Deute sie, etwa mit guenstig 1 bei seinem nächsten Angriff.`);
    if (e.bedrohungen) meister.push(`${e.bedrohungen} Bedrohung(en) für ${wer.name}: Deute sie, etwa mit guenstig 1 beim nächsten Angriff auf ihn.`);
  }
  if (e.verzweiflungen) meister.push("Verzweiflung: eine Wendung zum Schlechten für den Angreifer, die du erzählst.");
  if (e.triumphe && !e.gelungen) meister.push("Triumph ohne Treffer: eine Wendung zum Guten, die du erzählst.");
  if (waffe.eigenschaften?.length) meister.push(`Besonderheiten der Waffe, vom Server nicht gerechnet: ${waffe.eigenschaften.join("; ")}.`);
  return { oeffentlich: text, meister: meister.join(" ") || undefined, wurf: a.wurf };
}

/** Arbeitet die Schlange von vorn ab, so weit gewürfelt ist; für Gegner würfelt `wuerfleFuerGegner`. */
export function arbeiteAb(r: Symbolregeln, k: Symbolkampf, alle: readonly Kaempfer[], wuerfleFuerGegner: (pool: Pool) => GeworfenerWuerfel[]): { fertig: boolean; verfallen: number[] } {
  const verfallen: number[] = [];
  while (k.schlange.length) {
    const a = k.schlange[0]!;
    const wer = alle.find((x) => x.id === a.wer)!;
    if (!a.wurf) {
      // Wer schon am Boden liegt, muss nicht mehr würfeln.
      if (wer.besiegt && a.anforderungId !== undefined) verfallen.push(a.anforderungId);
      else if (wer.seite === "gegner" || wer.besiegt) a.wurf = wuerfleFuerGegner(a.pool);
      else break;
    }
    k.schlange.shift();
    k.bericht.push(a.wurf ? werteAngriffAus(r, k, alle, a) : { oeffentlich: `${wer.name} kommt nicht mehr zum Angriff.` });
  }
  return { fertig: k.schlange.length === 0, verfallen };
}

/** Erholung nach der Begegnung: Erschöpfung in Höhe der Eigenschaft oder des Rangs, je nachdem, was größer ist. */
export function erholung(regeln: Kampfregeln, wer: Kaempfer): number {
  return Math.max(wer.werte.eigenschaften[regeln.erholung.eigenschaft] ?? 0, wer.werte.fertigkeiten[regeln.erholung.fertigkeit] ?? 0);
}

/** Die Lage für den Spielleiter: Runde, wer dran ist, wer wo steht. */
export function kampfstand(r: Symbolregeln, k: Symbolkampf, alle: readonly Kaempfer[]): string[] {
  const lage = k.schlange.length && k.platz >= k.plaetze.length ? undefined : amZug(k, alle);
  const helden = alle.filter((x) => x.seite === "helden");
  const gegner = alle.filter((x) => x.seite === "gegner");
  const plaetze = k.plaetze.map((p, i) => `${i === k.platz ? ">" : ""}${p === "helden" ? "Held" : "Gegner"}`).join(", ");
  const zeilen = [
    `Kampf, Runde ${k.runde}. Zugfolge: ${plaetze}.`,
    lage
      ? `Jetzt dran: ein Platz der ${lage.seite === "helden" ? "Helden" : "Gegner"}. Noch ohne Zug in dieser Runde: ${lage.offen.map((x) => `${x.name} (${x.id})`).join(", ")}.`
      : "Die Runde ist angesagt, die Spieler würfeln noch.",
    `Gegner: ${gegner.map((g) => `${g.name} (${g.id}) Wunden ${g.wunden}/${g.werte.wundenlimit}${g.besiegt ? ", besiegt" : ""}${k.deckung.includes(g.id) ? ", in Deckung" : ""}`).join("; ")}`,
  ];
  for (const h of helden) {
    const weiten = gegner.filter((g) => !g.besiegt).map((g) => `${g.name} ${k.entfernung[paar(h, g)] ?? "?"}`);
    const waffen = h.werte.waffen.map((w) => `${w.name} (bis ${w.reichweite})`).join(", ");
    zeilen.push(`${h.name}${h.besiegt ? ", außer Gefecht" : ""}${k.deckung.includes(h.id) ? ", in Deckung" : ""}${k.zielt.includes(h.id) ? ", hat gezielt" : ""}: ${weiten.join(", ") || "kein Gegner steht mehr"}. Waffen: ${waffen}.`);
  }
  return zeilen;
}
