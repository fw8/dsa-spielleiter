import type Anthropic from "@anthropic-ai/sdk";
import { ENTFERNUNGEN, ZIELGROESSEN, type Entfernung, type Zielgroesse } from "../regeln/regelwerk.js";
import { klingtNachRuestung } from "../regeln/schutz.js";
import { MANOEVER } from "../regeln/symbolkampf.js";
import { MERKARTEN } from "../spiel/gedaechtnis.js";
import type { Abenteuer } from "../modell.js";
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
const schuss = (entfernung: string, groesse = "mittel") => {
  const e = entfernung.toLowerCase();
  const g = groesse.toLowerCase();
  if (!ENTFERNUNGEN.includes(e as Entfernung)) throw new Error(`Entfernung "${entfernung}": erlaubt sind ${ENTFERNUNGEN.join(", ")}.`);
  if (!ZIELGROESSEN.includes(g as Zielgroesse)) throw new Error(`Zielgröße "${groesse}": erlaubt sind ${ZIELGROESSEN.join(", ")}.`);
  return { entfernung: e as Entfernung, groesse: g as Zielgroesse };
};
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
    name: "rasten",
    beschreibung: "Die ganze Gruppe rastet, Zauberkundige bekommen Astralpunkte zurück. Gilt nur, wenn dein Auftrag die Hausregel zur Rast nennt. Der Server bucht die Punkte und zählt die Rasten. Erst aufrufen, wenn die Spieler rasten wollen.",
    felder: {},
    pflicht: [],
    aufruf: (s) => s.rasten(),
  },
  {
    name: "tageszeit_setzen",
    beschreibung: "Es wird Nacht oder wieder Tag. Aufrufen, sobald die Dunkelheit hereinbricht oder der Morgen kommt; danach richtet sich auch das Bild des Ortes. Verletzten bringt nur nachtruhe etwas zurück.",
    felder: { zeit: { type: "string", description: "tag oder nacht", enum: ["tag", "nacht"] } },
    pflicht: ["zeit"],
    aufruf: (s, e) => s.tageszeitSetzen(e.zeit),
  },
  {
    name: "nachtruhe",
    beschreibung: "Die Gruppe hat eine Nacht geschlafen, die Helden bekommen Lebenspunkte zurück und es wird Tag. Gilt nur, wenn dein Auftrag die Nachtruhe nennt. Erst am Morgen aufrufen, wenn feststeht, ob die Nacht gestört wurde. Der Server bucht die Punkte.",
    felder: { gestoert: schalter("true, wenn die Nacht gestört wurde, etwa durch einen Überfall oder Alarm; dann gibt es weniger") },
    pflicht: [],
    aufruf: (s, e) => s.nachtruhe(e.gestoert),
  },
  {
    name: "kampfrunde",
    beschreibung:
      "Der Normalfall im Kampf: eine ganze Kampfrunde auf einmal. Du nennst, wer wen angreift. Der Server würfelt für die Gegner, alle beteiligten Spieler würfeln gleichzeitig Attacke, Parade und Trefferpunkte, und du bekommst EIN fertig ausgewertetes Ergebnis für die ganze Runde. Fällt ein Gegner, bevor alle Helden an der Reihe waren, geht ihr Schlag von selbst auf einen anderen Gegner dieser Runde über. Reihenfolge nach Mut, eine Parade je Kämpfer und alle Schadenspunkte rechnet der Server.",
    felder: {
      helden: text('Angriffe der Helden als "Held>NPC", mehrere mit Komma: "held_1>goblin_1, held_2>goblin_1". Leer lassen, wenn kein Held angreift. Eine bestimmte Waffe: "held_1>goblin_1:Dolch".'),
      gegner: text('Angriffe der Gegner als "NPC>Held", mehrere mit Komma: "goblin_1>held_2". Steht bei einem Gegner unter werte "attacken", trag so viele Angriffe ein, auf einen oder mehrere Helden. Kennt er mehrere "angriffe", nenne die Art, jede nur einmal: "wolf_1>held_2:Biss". Leer lassen, wenn kein Gegner angreift.'),
      fern: text('Schüsse und Würfe der Helden als "Held>NPC:Waffe:Entfernung:Zielgröße", mehrere mit Komma: "held_4>goblin_1:Langbogen:nah:mittel". Entfernung: sehr nah (2-5 m), nah (6-10), mittel (11-20), weit (21-40), sehr weit (41-60). Zielgröße: sehr klein (Maus, Schlange), klein (Wolf, Zwerg), mittel (Mensch, Ork, Goblin), groß (Pferd, Troll), sehr groß (Drache); in Deckung eine Stufe kleiner, schaut nur der Kopf hervor, zwei. Trag einen Schützen in jeder Runde ein, in der er lädt oder schießt; das Laden zählt der Server. Hat der Spieler kein bestimmtes Ziel genannt, wählst du eines mit freiem Schussfeld. Nicht zugleich in helden.'),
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
      const schuesse = paare(e.fern, "fern").map((x) => {
        const [waffe, entfernung, groesse] = (x.waffe ?? "").split(":").map((y) => y.trim());
        if (!waffe || !entfernung) throw new Error('Feld fern: erwartet wird "Held>NPC:Waffe:Entfernung:Zielgröße".');
        return { figurId: x.von, npcId: x.an, waffe, schuss: schuss(entfernung, groesse || undefined) };
      });
      return s.kampfrunde(
        [...paare(e.helden, "helden").map((x) => ({ figurId: x.von, npcId: x.an, waffe: x.waffe })), ...schuesse],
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
      entfernung: { type: "string", description: "Nur für einen Schuss oder Wurf, siehe kampfrunde, Feld fern; dann auch die Waffe nennen", enum: ENTFERNUNGEN },
      zielgroesse: { type: "string", description: "Nur für einen Schuss oder Wurf, sonst mittel", enum: ZIELGROESSEN },
    },
    pflicht: ["held", "npc"],
    aufruf: (s, e) => s.attackeAnfordern(e.held, e.npc, e.waffe, e.ohne_parade, e.entfernung && schuss(e.entfernung, e.zielgroesse)),
  },
  {
    name: "waffe_bereithalten",
    beschreibung: "Ein Held legt außerhalb des Kampfes einen Pfeil oder Bolzen ein und spannt, oder steckt Bogen oder Armbrust wieder weg. Schussbereit kann er in der ersten Kampfrunde sofort schießen, aber nicht parieren. Im Kampf zählt kampfrunde das Laden selbst.",
    felder: { held: HELD, waffe: text("Name der Schusswaffe"), bereit: schalter("false: weggesteckt oder entspannt; sonst true") },
    pflicht: ["held", "waffe"],
    aufruf: (s, e) => s.waffeBereithalten(e.held, e.waffe, e.bereit),
  },
  {
    name: "npc_angriff",
    beschreibung:
      "Einzelner Angriff eines NPC außerhalb einer Kampfrunde (Hinterhalt, Falle mit Kampfwerten). Im laufenden Kampf nimm kampfrunde. Der Server würfelt Attacke und Trefferpunkte des NPC; gelingt die Attacke, würfelt der Spieler seine Parade, außer bei fern oder ohne_parade: Dann steht das Ergebnis sofort fest.",
    felder: {
      npc: NPC,
      held: HELD,
      ohne_parade: schalter("true, wenn der Held nicht parieren kann (hat in dieser Kampfrunde schon pariert)"),
      fern: schalter("true, wenn der NPC wirft oder schießt (Beil, Speer, Pfeil): Das lässt sich nicht parieren"),
    },
    pflicht: ["npc", "held"],
    aufruf: (s, e) => s.npcAngriff(e.npc, e.held, e.ohne_parade, e.fern),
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
      "Ändert einen Zahlenwert eines Helden (oder die Lebensenergie eines NPC) um einen Betrag: Heilung, Schaden außerhalb des Kampfes, Geld, Abenteuerpunkte. ruestungsschutz nur für Zauber und andere vorübergehende Wirkungen: Rüstungen und Schilde rechnet der Server aus dem Gepäck.",
    felder: {
      ziel: text("ID des Helden oder NPC"),
      feld: { type: "string", description: "Welcher Wert", enum: AENDERBARE_FELDER },
      aenderung: zahl("Betrag, negativ für Abzug"),
      grund: text("Warum; der Spieler liest das"),
    },
    pflicht: ["ziel", "feld", "aenderung", "grund"],
    aufruf: (s, e) => {
      if (e.feld === "ruestungsschutz" && klingtNachRuestung(e.grund)) {
        throw new Error("Rüstungen rechnet der Server: Gib sie dem Helden mit gegenstand_bewegen, bei einer Rüstung außerhalb der Liste mit ruestungsschutz. Getragen wird nur eine, die beste zählt.");
      }
      return s.wertAendern(e.ziel, e.feld, e.aenderung, e.grund);
    },
  },
  {
    name: "gegenstand_bewegen",
    beschreibung:
      "Alles, was den Besitzer oder den Platz wechselt: finden, aufheben, ablegen, liegen lassen, verlieren, verschenken, abnehmen, kaufen, verbrauchen. Gilt für Gepäck, Waffen und Geld (gegenstand: Silbertaler). Der Server merkt sich, was wo liegt, wer was hat und was von einem Ort schon weg ist; du brauchst dafür keine chronik_notiz. Nimm Namen genau so, wie sie im Stand stehen, und bei Waffen den Namen aus deinem Auftrag, sonst wird es Gepäck, mit dem niemand angreifen kann. Rüstungsschutz und Last rechnet der Server. Zerbricht eine Waffe im Kampf, streicht er sie selbst.",
    felder: {
      gegenstand: text("Name, z. B. Seil, Schwert oder Silbertaler"),
      von: text('Woher: ID eines Helden, eines NPC oder einer Szene; "hier" für die aktuelle Szene (auch Funde aus der Vorlage); "neu" für Gekauftes oder Selbstgemachtes'),
      nach: text('Wohin: ID eines Helden, eines NPC oder einer Szene; "hier"; "verbraucht" für aufgebraucht, zerstört oder ausgegeben, bei Dingen mit Anwendungen für eine Anwendung'),
      anzahl: zahl("Wie viele, sonst 1"),
      notiz: text("Wirkung oder Wert, der Spieler liest es auf seinem Bogen"),
      stelle: text('Nur beim Ablegen: wo genau, kurz, z. B. "hinter dem Fass"'),
      gewicht: zahl("Unzen je Stück (vierzig sind ein Kilogramm). Nur bei Schwerem nötig, das die Gewichtsliste nicht kennt, oder wenn etwas mehr wiegt als gewöhnlich, etwa eine volle Truhe"),
      sperrig: schalter("true: braucht beide Hände, damit kann niemand kämpfen. false: hängt trotz Gewicht am Gürtel oder auf dem Rücken. Weglassen: Das Gewicht entscheidet"),
      ruestungsschutz: zahl("Nur bei einer Körperrüstung, die nicht in der Rüstungsliste steht: ihr Rüstungsschutz, gemessen an der Liste. Der Server verrechnet ihn, getragen wird nur eine"),
      anwendungen: zahl("Wie oft es noch reicht, etwa bei einem Trank mit mehreren Schlucken"),
      mit: text("Nur bei einem Helden als Ziel: IDs weiterer Helden, die mit anfassen, mit Komma. Das Gewicht verteilt sich"),
    },
    pflicht: ["gegenstand", "von", "nach"],
    aufruf: (s, e) =>
      s.gegenstandBewegen({
        gegenstand: e.gegenstand, von: e.von.trim(), nach: e.nach.trim(), anzahl: e.anzahl, notiz: e.notiz, stelle: e.stelle,
        gewicht: e.gewicht, sperrig: e.sperrig, ruestungsschutz: e.ruestungsschutz, anwendungen: e.anwendungen, mit: liste(e.mit),
      }),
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
    name: "erinnerung_notieren",
    beschreibung:
      "Gibt Helden eine bleibende Erinnerung mit, auch für spätere Abenteuer: ein Streit, ein Versprechen, eine Heldentat, ein Reinfall, aus dem sie lernen könnten. Nur für Helden, die es selbst erlebt haben, und nur, wovon man in einem Jahr noch erzählt. Der Spieler liest sie auf seinem Heldenbogen. Waren mehrere beteiligt und sehen es verschieden, ruf es für jeden einzeln auf.",
    felder: {
      helden: text("IDs der Helden, mit Komma"),
      text: text('Was geschah, ein bis zwei Sätze in der dritten Person, mit Namen: "Thorga hat Alrik auf der Brücke den Beutel abgenommen, er hat es gemerkt." Nur, was der Held wirklich weiß, keine Geheimnisse des Abenteuers'),
      lehre: text("Wenn etwas gründlich schiefging oder glänzend klappte: was der Held daraus gelernt haben könnte, ein kurzer Satz"),
      geheim: schalter("true: In der Gruppe weiß nur dieser Held davon"),
    },
    pflicht: ["helden", "text"],
    aufruf: (s, e) => s.erinnerungNotieren(liste(e.helden), e.text, e.lehre, e.geheim),
  },
  {
    name: "gedaechtnis_notieren",
    beschreibung:
      "Merkt sich über dieses Abenteuer hinaus eine Tatsache über eine Person, einen Ort oder eine Gruppe: wie jemand zu den Helden steht, was versprochen, geschuldet oder angedroht ist, was sich an einem Ort dauerhaft geändert hat, wer tot ist oder entkam. Je Aufruf eine Tatsache. Nur, was in einem späteren Abenteuer noch zählt; für den Rest gibt es chronik_notiz, für Erlebnisse der Helden erinnerung_notieren. Steht zu den Genannten schon etwas da, zeigt es dir der Server und merkt sich noch nichts, bis du entschieden hast.",
    felder: {
      ueber: text('Name der Person, des Orts oder der Gruppe, immer gleich geschrieben: "Alrik Brandner", "Gasthof zur Mühle". Kein Held'),
      art: { type: "string", description: "Worum es geht", enum: MERKARTEN },
      text: text("Die Tatsache, ein bis zwei Sätze, aus sich heraus verständlich, mit Namen"),
      auch: text('Andere Namen, unter denen am Tisch davon die Rede ist, mit Komma: "der Müller, Meister Brandner"'),
      zu: text("Bei einer Beziehung: zu wem, etwa der Name eines Helden oder einer anderen Person"),
      offen: schalter("true: steht noch aus, etwa ein Versprechen, eine Schuld, eine Drohung, ein Rätsel"),
      geheim: schalter("true: Die Helden wissen es nicht"),
      ersetzt: text("Nummern früherer Sätze, mit Komma, die damit nicht mehr gelten oder die dein Satz mit enthält, etwa weil das Versprechen eingelöst ist"),
      geprueft: schalter("true erst, wenn der Server dir gezeigt hat, was schon dasteht, und dein Satz trotzdem neu ist"),
    },
    pflicht: ["ueber", "art", "text"],
    aufruf: (s, e) => s.gedaechtnisNotieren({ ueber: e.ueber, art: e.art, text: e.text, auch: liste(e.auch), zu: e.zu, offen: e.offen, geheim: e.geheim, ersetzt: liste(e.ersetzt).map((n) => Number(n.replace(/^Nr\.?\s*/i, ""))), geprueft: e.geprueft }),
  },
  {
    name: "gedaechtnis_nachschlagen",
    beschreibung: "Sucht im Gedächtnis der Kampagne nach einer Person, einem Ort oder einem Stichwort. Das Wichtigste zu genannten Namen legt dir der Server von selbst vor.",
    felder: { suche: text("Name oder ein Stichwort") },
    pflicht: ["suche"],
    aufruf: (s, e) => s.gedaechtnisNachschlagen(e.suche),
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

/** Proben mit Symbolwürfeln; Fertigkeiten und Schwierigkeitsgrade nennt der Auftrag, weil sie aus den lokalen Regeldaten kommen. */
const SYMBOLWERKZEUGE: Werkzeug[] = [
  {
    name: "symbolprobe_anfordern",
    beschreibung:
      "Lässt einen Helden eine Probe auf eine Fertigkeit machen. Der Server baut den Würfelpool aus Eigenschaft, Rang und Schwierigkeitsgrad, würfelt, sobald der Spieler seine Karte antippt, und wertet aus; das Ergebnis kommt mit der nächsten Nachricht. Vorteile und Bedrohungen bucht der Server als Erschöpfung (je Vorteil eine weniger, je Bedrohung eine mehr), außer du setzt frei.",
    felder: {
      held: HELD,
      fertigkeit: text("ID der Fertigkeit aus der Liste deines Auftrags"),
      schwierigkeit: text("Schwierigkeitsgrad aus der Liste deines Auftrags"),
      grund: text("Kurz, wofür die Probe ist; der Spieler liest das"),
      guenstig: zahl("Zahl der Würfel für günstige Umstände (guter Einfall, Hilfe, passendes Werkzeug), meist 0 oder 1"),
      unguenstig: zahl("Zahl der Würfel für ungünstige Umstände (Dunkelheit, Eile, Misstrauen), meist 0 oder 1"),
      aufwerten: zahl("So viele Würfel der Schwierigkeit werden aufgewertet; nur wenn ernste Gefahr im Spiel ist"),
      frei: schalter("true: Vorteile und Bedrohungen bucht der Server nicht, du deutest sie in der Erzählung"),
    },
    pflicht: ["held", "fertigkeit", "schwierigkeit", "grund"],
    aufruf: (s, e) => s.symbolprobeAnfordern(e.held, e.fertigkeit, e.schwierigkeit, e.grund, { guenstig: e.guenstig, unguenstig: e.unguenstig, aufwerten: e.aufwerten, frei: e.frei }),
  },
  {
    name: "belastung_aendern",
    beschreibung:
      "Bucht Wunden oder Erschöpfung eines Helden. Positiv heißt mehr Wunden bzw. mehr Erschöpfung, negativ Erholung. Was eine Probe an Erschöpfung bringt, hat der Server schon gebucht.",
    felder: {
      held: HELD,
      feld: { type: "string", description: "Was sich ändert", enum: ["wunden", "erschoepfung"] },
      um: zahl("Um wie viel, positiv oder negativ"),
      grund: text("Kurz, warum; die Runde liest das"),
    },
    pflicht: ["held", "feld", "um", "grund"],
    aufruf: (s, e) => s.belastungAendern(e.held, e.feld, e.um, e.grund),
  },
];

const MANOEVERWAHL = { type: "string" as const, enum: MANOEVER };
const paare = (e: string | undefined): Record<string, string> =>
  Object.fromEntries(
    liste(e).map((x) => {
      const [id, wert] = x.split(":").map((t) => t.trim());
      if (!id || !wert) throw new Error(`"${x}": erwartet wird held_2:kurz`);
      return [id, wert];
    }),
  );

SYMBOLWERKZEUGE.push(
  {
    name: "kampf_beginnen",
    beschreibung:
      "Beginnt einen Kampf. Du nennst die Gegner, die Zugfolge und wie weit die Helden von den Gegnern entfernt sind. Jeder Platz der Zugfolge gehört einer Seite, nicht einer Figur: Auf einem Platz der Helden handelt der Held, den die Spieler wählen. Gibt es weniger Plätze als Kämpfer einer Seite, teilen sie sich die Plätze.",
    felder: {
      gegner: text("IDs der Gegner, mit Komma getrennt"),
      plaetze: text('Zugfolge von vorn nach hinten, mit Komma getrennt, je Platz "held" oder "gegner", z. B. "held,held,gegner,held"'),
      entfernung: text("Entfernung der Helden zu den Gegnern, wenn nichts anderes angegeben ist; Namen der Reichweiten stehen in deinem Auftrag"),
      einzeln: text('Abweichende Entfernung einzelner Helden, z. B. "held_2:mittel,held_4:nahkampf"'),
    },
    pflicht: ["gegner", "plaetze", "entfernung"],
    aufruf: (s, e) =>
      s.kampfBeginnen(
        liste(e.gegner),
        liste(e.plaetze).map((p) => {
          if (!/^(held|gegner)/i.test(p)) throw new Error(`Platz "${p}": erlaubt sind held und gegner.`);
          return /^held/i.test(p) ? ("helden" as const) : ("gegner" as const);
        }),
        e.entfernung.toLowerCase(),
        paare(e.einzeln?.toLowerCase()),
      ),
  },
  {
    name: "kampfzug",
    beschreibung:
      "Der Zug eines Helden oder Gegners im Kampf: eine Aktion und ein Manöver, in beliebiger Reihenfolge. Ein zweites Manöver kostet Erschöpfung, außer die Aktion entfällt (aktion keine). Manöver wirken sofort. Für den Angriff eines Helden bekommt der Spieler eine Würfelkarte; für Gegner würfelt der Server. Sage die Züge in der Zugfolge an, alle einer Runde in einem Zug von dir; ausgewertet wird in dieser Reihenfolge, sobald die Spieler gewürfelt haben, und das Ergebnis kommt als eine Nachricht. Schaden, Absorption, Wunden und kritische Verletzungen rechnet der Server.",
    felder: {
      wer: text("ID des Helden oder Gegners, der am Zug ist"),
      aktion: { type: "string", description: "angriff, andere (eine Fertigkeit, die du mit symbolprobe_anfordern würfeln lässt, oder sonst etwas) oder keine", enum: ["angriff", "andere", "keine"] },
      ziel: text("Bei angriff: ID des Ziels"),
      waffe: text("Bei angriff: Name der Waffe; ohne Angabe die erste, die bis zum Ziel reicht"),
      manoever_vorher: { ...MANOEVERWAHL, description: "Manöver vor der Aktion: zielen (ein günstiger Würfel auf den eigenen Angriff), deckung (Angriffe auf ihn sind erschwert), deckung_verlassen, naeher oder weiter (eine Reichweite auf den genannten Gegner zu oder von ihm weg), heilmittel (Stimpack oder Reparaturset anwenden), sonstiges (Waffe ziehen, Tür öffnen, Tisch umwerfen)" },
      manoever_vorher_ziel: text("Bei naeher und weiter: ID des Gegners; bei heilmittel: ID des Behandelten, ohne Angabe er selbst"),
      manoever_nachher: { ...MANOEVERWAHL, description: "Manöver nach der Aktion, wie manoever_vorher" },
      manoever_nachher_ziel: text("Wie manoever_vorher_ziel"),
      guenstig: zahl("Zusätzliche günstige Würfel für den Angriff, etwa aus übrigen Vorteilen; Zielen rechnet der Server selbst"),
      unguenstig: zahl("Zusätzliche ungünstige Würfel für den Angriff; Deckung des Ziels rechnet der Server selbst"),
      schaden_bonus: zahl("Zuschlag auf den Schaden aus einer Sonderregel des Angreifers, sonst weglassen"),
    },
    pflicht: ["wer", "aktion"],
    aufruf: (s, e) =>
      s.kampfzug(e.wer, {
        aktion: e.aktion,
        ziel: e.ziel,
        waffe: e.waffe,
        vorher: e.manoever_vorher,
        vorherZiel: e.manoever_vorher_ziel,
        nachher: e.manoever_nachher,
        nachherZiel: e.manoever_nachher_ziel,
        guenstig: e.guenstig,
        unguenstig: e.unguenstig,
        schadenBonus: e.schaden_bonus,
      }),
  },
  {
    name: "kampf_beenden",
    beschreibung: "Beendet den Kampf, wenn eine Seite besiegt ist, flieht oder aufgibt. Die Helden erholen sich dabei von einem Teil ihrer Erschöpfung; das bucht der Server.",
    felder: {},
    pflicht: [],
    aufruf: (s) => s.kampfBeenden(),
  },
);

/** Diese Werkzeuge rechnen nach dem Basis-Spiel von DSA und fehlen in einem Abenteuer mit Symbolwürfeln. */
const NUR_BASIS_SPIEL = new Set([
  "probe_anfordern",
  "wurf_anfordern",
  "zaubern",
  "rasten",
  "nachtruhe",
  "kampfrunde",
  "attacke_anfordern",
  "waffe_bereithalten",
  "npc_angriff",
  "meisterwurf",
  "wert_aendern",
  "gegenstand_bewegen",
  "ausruestung_abnehmen",
  "ausruestung_zurueckgeben",
]);

/** Die Werkzeuge des Spielleiters für dieses Abenteuer, je nach Regelsystem. */
export function werkzeugeFuer(a: Pick<Abenteuer, "regelsystem">): Werkzeug[] {
  return a.regelsystem === "symbol" ? [...SYMBOLWERKZEUGE, ...WERKZEUGE.filter((w) => !NUR_BASIS_SPIEL.has(w.name))] : WERKZEUGE;
}

export function werkzeugDefinitionen(a: Pick<Abenteuer, "regelsystem">): Anthropic.Beta.BetaTool[] {
  return werkzeugeFuer(a).map((w) => ({
    name: w.name,
    description: w.beschreibung,
    eager_input_streaming: true,
    input_schema: { type: "object", properties: w.felder, required: w.pflicht, additionalProperties: false },
  }));
}

/**
 * Führt einen Werkzeugaufruf des Modells aus. Die Eingabe wird hier geprüft,
 * weil der Server sie bei gestreamten Werkzeugeingaben nicht mehr prüft.
 * Fehler gehen als Text ans Modell zurück, damit es sich korrigieren kann.
 */
export function fuehreWerkzeugAus(spiel: Spiel, name: string, eingabe: unknown): { text: string; fehler: boolean } {
  try {
    const w = werkzeugeFuer(spiel.abenteuer).find((x) => x.name === name);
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
