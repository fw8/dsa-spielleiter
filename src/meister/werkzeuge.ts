import type Anthropic from "@anthropic-ai/sdk";
import { AENDERBARE_FELDER, PROBENWERTE, type Spiel } from "../spiel/spiel.js";

type Schema = { type: "string" | "integer" | "boolean"; description: string; enum?: readonly string[] };

export interface Werkzeug {
  name: string;
  beschreibung: string;
  felder: Record<string, Schema>;
  pflicht: string[];
  /** Die Eingabe ist bereits gegen `felder` und `pflicht` geprüft. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aufruf: (spiel: Spiel, e: Record<string, any>) => string;
}

const text = (description: string): Schema => ({ type: "string", description });
const zahl = (description: string): Schema => ({ type: "integer", description });
const schalter = (description: string): Schema => ({ type: "boolean", description });
const liste = (e: string | undefined) => (e ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const HELD = text("ID des Helden, z. B. held_3");
const NPC = text("ID des NPC aus der Meistersicht, z. B. goblin_1");

/** Der einzige Weg, auf dem der Spielleiter den Spielzustand ändert. */
export const WERKZEUGE: Werkzeug[] = [
  {
    name: "probe_anfordern",
    beschreibung:
      "Lässt einen Spieler mit dem echten W20 eine Probe würfeln. Der Server wertet aus; das Ergebnis kommt mit der nächsten Nachricht.",
    felder: {
      held: HELD,
      wert: { type: "string", description: "Worauf gewürfelt wird", enum: PROBENWERTE },
      zuschlag: zahl("Erschwernis (positiv) oder Erleichterung (negativ), 0 für eine normale Probe"),
      grund: text("Kurz, wofür die Probe ist; der Spieler liest das"),
    },
    pflicht: ["held", "wert", "zuschlag", "grund"],
    aufruf: (s, e) => s.probeAnfordern(e.held, e.wert, e.zuschlag, e.grund),
  },
  {
    name: "wurf_anfordern",
    beschreibung:
      "Lässt einen Spieler einen freien Wurf machen, der keine Probe ist. Für Zauber nimm zaubern. Das Ergebnis kommt mit der nächsten Nachricht.",
    felder: { held: HELD, wuerfel: text('Würfelnotation wie "1W6" oder "3W6"'), grund: text("Wofür der Wurf ist") },
    pflicht: ["held", "wuerfel", "grund"],
    aufruf: (s, e) => s.wurfAnfordern(e.held, e.wuerfel, e.grund),
  },
  {
    name: "zaubern",
    beschreibung:
      "Ein Held spricht einen Zauber. Der Server kennt die Regel: Er lässt den Spieler nötigenfalls würfeln, würfelt für das Opfer, entscheidet über das Gelingen, zieht die Astralpunkte ab und verbucht Schaden oder Heilung. Muss der Spieler würfeln, kommt das Ergebnis mit der nächsten Nachricht. Ziehe danach nichts noch einmal mit wert_aendern ab. Fragt ein Spieler nur nach Kosten oder Aussicht, nimm nur_pruefen. Hat ein Zauber kaum Aussicht, sagt der Server es zuerst und zaubert erst nach der nächsten Ansage des Spielers.",
    felder: {
      held: HELD,
      zauber: text("ID des Zaubers aus der Zauberliste deines Auftrags"),
      ziel: text("ID des Helden oder NPC, auf den der Zauber wirkt; weglassen, wenn er kein Opfer hat"),
      menge: zahl("Nur bei Zaubern, zu denen die Zauberliste eine Menge nennt"),
      nur_pruefen: schalter("true: nur Kosten und Aussicht erfahren, ohne zu zaubern"),
    },
    pflicht: ["held", "zauber"],
    aufruf: (s, e) => s.zaubern(e.held, e.zauber, e.ziel, e.menge, e.nur_pruefen),
  },
  {
    name: "kampfrunde",
    beschreibung:
      "Der Normalfall im Kampf: eine ganze Kampfrunde auf einmal. Du nennst, wer wen angreift. Der Server würfelt für die Gegner, alle beteiligten Spieler würfeln gleichzeitig Attacke, Parade und Trefferpunkte, und du bekommst EIN fertig ausgewertetes Ergebnis für die ganze Runde. Fällt ein Gegner, bevor alle Helden an der Reihe waren, geht ihr Schlag von selbst auf einen anderen Gegner dieser Runde über. Reihenfolge nach Mut, eine Parade je Kämpfer und alle Schadenspunkte rechnet der Server.",
    felder: {
      helden: text('Angriffe der Helden als "Held>NPC", mehrere mit Komma: "held_1>goblin_1, held_2>goblin_1". Leer lassen, wenn kein Held angreift. Eine bestimmte Waffe: "held_1>goblin_1:Dolch".'),
      gegner: text('Angriffe der Gegner als "NPC>Held", mehrere mit Komma: "goblin_1>held_2". Steht bei einem Gegner unter werte "attacken", trag so viele Angriffe ein, auf einen oder mehrere Helden. Kennt er mehrere "angriffe", nenne die Art, jede nur einmal: "wolf_1>held_2:Biss". Leer lassen, wenn kein Gegner angreift.'),
      ohne_parade: text('Wer in dieser Runde nicht parieren kann, Helden oder NPCs, IDs mit Komma: "goblin_1, held_2". Leer lassen, wenn alle parieren können. Wer nicht angreifen kann, fehlt einfach in helden oder gegner.'),
    },
    pflicht: [],
    aufruf: (s, e) => {
      const paare = (liste: string | undefined, feld: string) =>
        (liste ?? "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => {
            const m = /^([^>:\s]+)\s*>\s*([^>:\s]+)(?:\s*:\s*(.+))?$/.exec(x);
            if (!m) throw new Error(`Feld ${feld}: "${x}" verstehe ich nicht, erwartet wird "Angreifer>Ziel".`);
            return { von: m[1]!, an: m[2]!, waffe: m[3]?.trim() };
          });
      return s.kampfrunde(
        paare(e.helden, "helden").map((x) => ({ figurId: x.von, npcId: x.an, waffe: x.waffe })),
        paare(e.gegner, "gegner").map((x) => ({ npcId: x.von, figurId: x.an, angriff: x.waffe })),
        String(e.ohne_parade ?? "").split(",").map((x) => x.trim()).filter(Boolean),
      );
    },
  },
  {
    name: "aufstellen",
    beschreibung:
      "Stellt Helden oder NPCs der aktuellen Szene auf Felder der Karte, die die Runde am Tisch sieht. Nimm es, wenn Gegner sichtbar auftreten oder sich jemand deutlich bewegt. Teilt sich die Gruppe auf, stelle Helden auch in andere betretene Räume oder in einen Raum gleich daneben, der dadurch als betreten gilt. Nur Anschauung, ohne Regelfolgen. Die Felder der Szene und die jetzige Aufstellung stehen im Stand unter \"Karte\". Helden stellen sich beim Betreten selbst an den Eingang, Spieler verschieben ihren Helden auch selbst.",
    felder: {
      wer: text('Zuordnungen als "ID:Feld", mehrere mit Komma: "goblin_1:K8, held_2:L9". Feld = Zeilenbuchstabe und Spalte.'),
    },
    pflicht: ["wer"],
    aufruf: (s, e) =>
      s.aufstellen(
        String(e.wer)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => {
            const m = /^([^:\s]+)\s*:\s*(\S+)$/.exec(x);
            if (!m) throw new Error(`"${x}" verstehe ich nicht, erwartet wird "ID:Feld", z. B. "goblin_1:K8".`);
            return { id: m[1]!, feld: m[2]! };
          }),
      ),
  },
  {
    name: "attacke_anfordern",
    beschreibung:
      "Einzelner Angriff außerhalb einer Kampfrunde (Überfall, ein Hieb auf einen Wehrlosen). Im laufenden Kampf nimm kampfrunde. Der Spieler würfelt Attacke und Trefferpunkte, der Server würfelt die Parade des NPC und zieht die Schadenspunkte ab.",
    felder: {
      held: HELD,
      npc: NPC,
      waffe: text("Name der Waffe; ohne Angabe die erste Waffe des Helden"),
      ohne_parade: schalter("true, wenn der NPC nicht parieren kann (überrascht, hat in dieser Kampfrunde schon pariert)"),
    },
    pflicht: ["held", "npc"],
    aufruf: (s, e) => s.attackeAnfordern(e.held, e.npc, e.waffe, e.ohne_parade),
  },
  {
    name: "npc_angriff",
    beschreibung:
      "Einzelner Angriff eines NPC außerhalb einer Kampfrunde (Hinterhalt, Falle mit Kampfwerten). Im laufenden Kampf nimm kampfrunde. Der Server würfelt Attacke und Trefferpunkte des NPC; gelingt die Attacke, würfelt der Spieler seine Parade.",
    felder: {
      npc: NPC,
      held: HELD,
      ohne_parade: schalter("true, wenn der Held nicht parieren kann (hat in dieser Kampfrunde schon pariert)"),
    },
    pflicht: ["npc", "held"],
    aufruf: (s, e) => s.npcAngriff(e.npc, e.held, e.ohne_parade),
  },
  {
    name: "meisterwurf",
    beschreibung: "Verdeckter Wurf des Spielleiters für Zufallsereignisse und NPCs. Die Spieler sehen ihn nicht.",
    felder: { wuerfel: text('Würfelnotation wie "1W6" oder "1W20"') },
    pflicht: ["wuerfel"],
    aufruf: (s, e) => s.meisterwurf(e.wuerfel),
  },
  {
    name: "wert_aendern",
    beschreibung:
      "Ändert einen Zahlenwert eines Helden (oder die Lebensenergie eines NPC) um einen Betrag: Heilung, Schaden außerhalb des Kampfes, Geld, Abenteuerpunkte.",
    felder: {
      ziel: text("ID des Helden oder NPC"),
      feld: { type: "string", description: "Welcher Wert", enum: AENDERBARE_FELDER },
      aenderung: zahl("Betrag, negativ für Abzug"),
      grund: text("Warum; der Spieler liest das"),
    },
    pflicht: ["ziel", "feld", "aenderung", "grund"],
    aufruf: (s, e) => s.wertAendern(e.ziel, e.feld, e.aenderung, e.grund),
  },
  {
    name: "inventar_aendern",
    beschreibung:
      "Gibt einem Helden Gegenstände oder nimmt sie ihm. Nicht für Waffen: Die stehen eigens auf dem Heldenbogen (waffe_uebergeben, waffe_aendern), nur damit kann ein Held angreifen. Bei Schilden und Rüstungen der Rüstungsliste bucht der Server den Rüstungsschutz mit (die beste Rüstung und ein Schild zählen); ändere ihn dann nicht noch einmal mit wert_aendern.",
    felder: {
      held: HELD,
      gegenstand: text("Name des Gegenstands"),
      anzahl: zahl("Wie viele dazukommen (negativ: wegnehmen)"),
      notiz: text("Wirkung oder Wert, falls bekannt"),
    },
    pflicht: ["held", "gegenstand", "anzahl"],
    aufruf: (s, e) => s.inventarAendern(e.held, e.gegenstand, e.anzahl, e.notiz),
  },
  {
    name: "ausruestung_abnehmen",
    beschreibung:
      "Nimmt mehreren Helden auf einmal die Ausrüstung ab, etwa bei Gefangennahme, Durchsuchung oder wenn sie alles abgeben müssen: Waffen, Schilde und Geld, den Rüstungsschutz bucht der Server mit. Er merkt sich, wem was gehört; was verwahrt ist, steht in jedem Stand. Nimm nichts davon zusätzlich einzeln weg.",
    felder: {
      helden: text('IDs der Helden mit Komma, oder "alle"'),
      ort: text("Wo die Sachen bleiben, kurz; die Spieler sehen das nicht"),
      behalten: text('Was einem Helden bleibt, etwa gut versteckt: "held_2:Dolch, held_4:Silbertaler". Leer lassen, wenn alles weg ist.'),
      auch: text('Weitere Gegenstände aus dem Inventar, die abgenommen werden, mit Komma: "Seil, Fackel". Rüstung und Kleidung nur, wenn sie wirklich ausgezogen wird.'),
    },
    pflicht: ["helden", "ort"],
    aufruf: (s, e) =>
      s.ausruestungAbnehmen(
        liste(e.helden),
        e.ort,
        liste(e.behalten).map((x) => {
          const m = /^([^:\s]+)\s*:\s*(.+)$/.exec(x);
          if (!m) throw new Error(`behalten: "${x}" ist nicht in der Form "held_2:Dolch".`);
          return { figurId: m[1]!, name: m[2]! };
        }),
        liste(e.auch),
      ),
  },
  {
    name: "ausruestung_zurueckgeben",
    beschreibung:
      "Die Helden bekommen Ausrüstung zurück, die ihnen mit ausruestung_abnehmen abgenommen wurde, jeder genau sein Eigentum. Der Rüstungsschutz wird mitgebucht.",
    felder: {
      helden: text('IDs der Helden mit Komma, oder "alle"'),
      ort: text("Nur Sachen von diesem Ort, so geschrieben wie im Stand; weglassen für alle Orte"),
      nur: text('Nur diese Dinge, mit Komma: "Beil, Silbertaler". Weglassen für alles.'),
    },
    pflicht: ["helden"],
    aufruf: (s, e) => s.ausruestungZurueckgeben(liste(e.helden), e.ort?.trim() || undefined, liste(e.nur)),
  },
  {
    name: "waffe_uebergeben",
    beschreibung: "Ein Held gibt einem anderen Helden eine seiner Waffen. Sie wechselt auf dem Heldenbogen den Besitzer.",
    felder: { von: text("ID des Helden, der die Waffe abgibt"), an: text("ID des Helden, der sie bekommt"), waffe: text("Name der Waffe, wie sie beim Geber steht") },
    pflicht: ["von", "an", "waffe"],
    aufruf: (s, e) => s.waffeUebergeben(e.von, e.an, e.waffe),
  },
  {
    name: "waffe_aendern",
    beschreibung:
      "Ein Held bekommt eine Waffe (Fund, Kauf, Beute) oder verliert eine (zerbrochen, verloren, verkauft). Bekommen kann er nur Waffen aus deinem Auftrag: die Waffen des Abenteuers mit ihren eigenen Werten und die Waffenliste. Nimm den Namen genau so, wie er dort steht. Zerbricht eine Waffe im Kampf, streicht der Server sie selbst.",
    felder: {
      held: HELD,
      waffe: text("Name der Waffe"),
      aktion: { type: "string", description: "geben oder nehmen", enum: ["geben", "nehmen"] },
    },
    pflicht: ["held", "waffe", "aktion"],
    aufruf: (s, e) => s.waffeAendern(e.held, e.waffe, e.aktion),
  },
  {
    name: "private_nachricht",
    beschreibung:
      "Schickt nur dem Spieler eines Helden eine Nachricht aufs Handy: was nur diese Figur wahrnimmt oder weiß.",
    felder: { held: HELD, text: text("Die Nachricht") },
    pflicht: ["held", "text"],
    aufruf: (s, e) => s.privateNachricht(e.held, e.text),
  },
  {
    name: "szene_wechseln",
    beschreibung:
      "Die Gruppe geht durch einen Ausgang der aktuellen Szene, oder jemand schaut tatsächlich hinein. Deckt den Ort für alle Spieler auf, mit Karte und Bild. Nie bei verschlossener Tür, beim Lauschen oder Klopfen: Brauchst du dafür nur Angaben, nimm szene_nachschlagen. Liefert die Meistersicht der neuen Szene mit allen Geheimnissen und NPCs. Auf der Karte ziehen nur die Helden um, die du in helden nennst.",
    felder: {
      nach: text("ID der Zielszene laut Ausgang"),
      helden: text('Wer wirklich hindurchgeht. IDs mit Komma: "held_1, held_3". Sagt ein Spieler "ich", ist das nur sein Held; die anderen bleiben, wo sie sind. Sagt er "wir" oder spricht er sonst für die Gruppe, ist es "alle", auch wenn die anderen Spieler selbst nichts schreiben. "keiner", wenn jemand nur hineinschaut, hineinleuchtet oder eine Tür öffnet, ohne einzutreten.'),
    },
    pflicht: ["nach", "helden"],
    aufruf: (s, e) => {
      const wer = typeof e.helden === "string" ? e.helden.trim() : "";
      const mit = !wer || /^alle$/i.test(wer) ? undefined : /^keiner?$/i.test(wer) ? [] : wer.split(",").map((x: string) => x.trim()).filter(Boolean);
      return s.szeneWechseln(e.nach, mit);
    },
  },
  {
    name: "szene_nachschlagen",
    beschreibung:
      "Liefert dir die Meistersicht einer anderen Szene mit ihren NPCs, ohne dass sich etwas ändert: niemand geht hin, die Spieler sehen nichts. Zum Beispiel, wenn die Helden an einer Tür lauschen oder klopfen, oder wenn ein NPC von einem anderen Ort erzählt.",
    felder: { id: text("ID der Szene") },
    pflicht: ["id"],
    aufruf: (s, e) => s.szeneNachschlagen(e.id),
  },
  {
    name: "npc_versetzen",
    beschreibung:
      "Versetzt einen NPC in eine andere Szene oder nimmt ihn aus dem Abenteuer: Er flieht, holt Hilfe, begleitet die Gruppe. Die Spieler sehen davon nichts, erzähle selbst, was sie mitbekommen. Am neuen Ort zeigst du ihn mit aufstellen. Auch für Orte, die die Helden noch nicht betreten haben: dann mit aus.",
    felder: {
      npc: text("ID des NPC, z. B. goblin_1. Wo er gerade ist, weiß der Server. Zusammen mit aus genügt die ID der Vorlage"),
      nach: text('ID der Zielszene oder "weg"'),
      aus: text("Nur, wenn der NPC noch nicht im Spiel ist, weil seine Szene noch nicht betreten wurde: die ID dieser Szene"),
    },
    pflicht: ["npc", "nach"],
    aufruf: (s, e) => s.npcVersetzen(e.npc, e.nach, e.aus),
  },
  {
    name: "ausgang_entdecken",
    beschreibung: "Die Helden haben einen verborgenen Ausgang der aktuellen Szene gefunden; er erscheint in der Spieleransicht.",
    felder: { nach: text("ID der Szene, zu der der Ausgang führt") },
    pflicht: ["nach"],
    aufruf: (s, e) => s.ausgangEntdecken(e.nach),
  },
  {
    name: "handzettel_zeigen",
    beschreibung:
      "Legt allen Spielern einen Handzettel des Abenteuers vor (Zeichnung, Brief, Gemälde), sobald die Helden ihn wirklich sehen. IDs und Zeitpunkt stehen in deinem Auftrag. Er bleibt danach für alle nachsehbar.",
    felder: { id: text("ID des Handzettels") },
    pflicht: ["id"],
    aufruf: (s, e) => s.handzettelZeigen(e.id),
  },
  {
    name: "chronik_notiz",
    beschreibung:
      "Hält dauerhaft fest, was später wichtig wird: was die Helden erfahren haben, Abmachungen, Zustand von NPCs, offene Fäden.",
    felder: { text: text("Die Notiz") },
    pflicht: ["text"],
    aufruf: (s, e) => s.chronikNotiz(e.text),
  },
  {
    name: "verbesserung_notieren",
    beschreibung:
      "Notiz an die Entwickler dieser Spielumgebung: Dir hat gerade eine Angabe, ein Werkzeug oder eine Regel gefehlt, oder etwas war widersprüchlich oder umständlich, und damit hättest du stimmiger oder besser leiten können. Ändert nichts am Spiel; die Spieler sehen es nicht.",
    felder: {
      bereich: {
        type: "string",
        description:
          "abenteuer: Angabe fehlt in der Vorlage. stand: Angabe fehlt im Spielstand. werkzeug: Werkzeug fehlt oder passt nicht. regel: Regel fehlt oder ist unklar. kontinuitaet: Früheres war nicht mehr greifbar oder widersprach sich. darstellung: Karte, Bild oder Anzeige.",
        enum: ["abenteuer", "stand", "werkzeug", "regel", "kontinuitaet", "darstellung", "sonstiges"],
      },
      gefehlt: text("Was in welcher Lage fehlte, ein bis zwei Sätze, aus sich heraus verständlich. Verrate keine Geheimnisse des Abenteuers: Wer die Notiz liest, spielt vielleicht selbst mit."),
      vorschlag: text("Was künftig helfen würde, so konkret wie möglich"),
      notloesung: text("Wie du dir jetzt beholfen hast, etwa was du frei erfunden hast"),
    },
    pflicht: ["bereich", "gefehlt", "vorschlag"],
    aufruf: (s, e) => s.verbesserungNotieren(e.bereich, e.gefehlt, e.vorschlag, e.notloesung),
  },
  {
    name: "zustand_lesen",
    beschreibung: "Liefert die vollständige Meistersicht: aktuelle Szene, NPCs mit Werten, Heldenbögen, offene Würfe, Chronik.",
    felder: {},
    pflicht: [],
    aufruf: (s) => JSON.stringify(s.meisterSicht()),
  },
  {
    name: "abenteuer_abschliessen",
    beschreibung: "Beendet das Abenteuer, sobald die Abschlussbedingung erfüllt ist, verteilt die Abenteuerpunkte und füllt Lebens- und Astralenergie der Überlebenden auf (nicht selbst buchen). Geschieht in zwei Schritten: Der erste Aufruf merkt den Schluss nur vor, damit die Spieler noch Beute teilen und handeln können; der zweite, nach ihrer Antwort, schließt ab.",
    felder: {},
    pflicht: [],
    aufruf: (s) => s.abschliessen(),
  },
];

export const WERKZEUG_DEFINITIONEN: Anthropic.Beta.BetaTool[] = WERKZEUGE.map((w) => ({
  name: w.name,
  description: w.beschreibung,
  eager_input_streaming: true,
  input_schema: { type: "object", properties: w.felder, required: w.pflicht, additionalProperties: false },
}));

/**
 * Führt einen Werkzeugaufruf des Modells aus. Die Eingabe wird hier geprüft,
 * weil der Server sie bei gestreamten Werkzeugeingaben nicht mehr prüft.
 * Fehler gehen als Text ans Modell zurück, damit es sich korrigieren kann.
 */
export function fuehreWerkzeugAus(spiel: Spiel, name: string, eingabe: unknown): { text: string; fehler: boolean } {
  try {
    const w = WERKZEUGE.find((x) => x.name === name);
    if (!w) throw new Error(`Unbekanntes Werkzeug: ${name}`);
    if (typeof eingabe !== "object" || eingabe === null || Array.isArray(eingabe)) {
      throw new Error("Die Eingabe muss ein Objekt sein.");
    }
    const e = eingabe as Record<string, unknown>;
    for (const p of w.pflicht) if (e[p] === undefined || e[p] === null) throw new Error(`Feld fehlt: ${p}`);
    for (const [k, v] of Object.entries(e)) {
      const schema = w.felder[k];
      if (!schema) throw new Error(`Unbekanntes Feld: ${k}`);
      if (v === undefined || v === null) {
        delete e[k];
        continue;
      }
      const passt =
        schema.type === "integer" ? Number.isInteger(v) : schema.type === "boolean" ? typeof v === "boolean" : typeof v === "string";
      if (!passt) throw new Error(`Feld ${k}: erwartet ${schema.type}`);
      if (schema.enum && !schema.enum.includes(v as string)) {
        throw new Error(`Feld ${k}: erlaubt sind ${schema.enum.join(", ")}`);
      }
    }
    return { text: w.aufruf(spiel, e), fehler: false };
  } catch (err) {
    const meldung = err instanceof Error ? err.message : String(err);
    // Abgelehnte Aufrufe zeigen, wo ein Werkzeug missverständlich ist, auch wenn der Spielleiter es nicht selbst notiert.
    spiel.verbesserungNotieren("werkzeugfehler", `${name}: ${meldung}`);
    return { text: meldung, fehler: true };
  }
}
