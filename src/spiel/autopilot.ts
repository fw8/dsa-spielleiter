import type { Ereignis, Figur } from "../modell.js";
import { bogenhinweise } from "../regeln/bogen.js";
import { zauberVon } from "../regeln/regelwerk.js";
import type { Spiel } from "./spiel.js";

/** Wer für einen abwesenden Spieler spricht: ein Sprachmodell, in Tests und ohne Modell eine feste Antwort. */
export interface Vertreter {
  /** Was der Held jetzt sagt oder tut; "PASSE", wenn er nur abwartet. */
  ansage(auftrag: string, lage: string): Promise<string>;
}

/** Ohne Sprachmodell (Attrappe) schließt sich der Held einfach an. */
export const MITLAEUFER: Vertreter = { ansage: async () => "Ich folge den anderen." };

/** Eine Zeile je Ereignis, wie sie am Tisch oder auf dem Handy zu lesen wäre. */
export function ereigniszeile(e: Ereignis): string | undefined {
  switch (e.art) {
    case "erzaehlung": return `Spielleiter: ${e.text}`;
    case "aktion": return `${e.name}: ${e.text}`;
    case "private_nachricht": return `Nur für dich, vom Spielleiter: ${e.text}`;
    case "handzettel": return `Handzettel "${e.titel}": ${e.text}`;
    case "szenenwechsel": return `Neuer Ort: ${e.titel}`;
    case "anforderung": return undefined;
    case "wert_geaendert": return `Anzeige: ${e.feld} geändert (${e.grund ?? ""})`;
    default: return `Anzeige: ${e.text}`;
  }
}

/** Der Auftrag an die Vertretung: zurückhaltend, im Sinn des Spielers, nichts Unumkehrbares. */
export function vertretungsauftrag(figur: Figur, spielerName: string): string {
  const zauber = zauberVon(figur.heldentyp);
  return `Du vertrittst in einer Pen-&-Paper-Runde "Das Schwarze Auge" (erste Edition) für ein paar Minuten ${spielerName}, der gerade nicht am Tisch ist. Du führst so lange seinen Helden ${figur.name} (${figur.heldentyp}).

Spiele in seinem Sinn. Du bekommst, was er selbst bisher angesagt hat, und woran sich sein Held erinnert: Daran erkennst du, wie er spielt (vorsichtig oder forsch, wortkarg oder redselig, wem er traut, was ihm wichtig ist). Bleib bei diesem Ton und diesen Vorlieben.

Halte dich dabei zurück, denn es ist nicht dein Held:
- Schließe dich dem an, was die anderen gerade angesagt haben, und trage das Naheliegende bei.
- Entscheide nichts, was sich nicht zurücknehmen lässt: nichts verschenken, verkaufen oder opfern, kein Alleingang, keine Trennung von der Gruppe, kein Angriff auf jemanden, den die Gruppe nicht schon bekämpft, keine Versprechen.
- Im Kampf greifst du mit der Waffe des Helden einen Gegner an, gegen den die Gruppe kämpft; ist er schwer verletzt, hält er sich hinten.
- Wird der Held direkt angesprochen oder gefragt, antwortet er kurz und so, wie ${spielerName} ihn bisher spielt.
${zauber.length ? `- Zaubern nur, wenn es naheliegt und die Astralenergie reicht. Seine Zauber, andere hat er nicht: ${zauber.map((z) => `${z.formel} (${z.kosten})`).join("; ")}.\n` : ""}
Antworte nur mit dem, was der Held sagt oder tut: ein Satz, höchstens zwei, Ich-Form, gesprochene Sprache. Du sagst, was er versucht, nie, was dabei herauskommt; du würfelst nicht und erfindest keine Ergebnisse. Kennst du das Abenteuer von irgendwoher, lass dir nichts anmerken.

Gibt es nichts beizutragen, antworte nur mit: PASSE`;
}

/** Was die Vertretung wissen darf: nur, was auch am Handy dieses Spielers steht. */
export function vertretungslage(spiel: Spiel, spielerId: string): string {
  const sicht = spiel.spielerSicht(spielerId);
  const figur = sicht.figur!;
  const alle = spiel.ereignisseFuer(spielerId);
  // Seine eigenen Ansagen zeigen, wie er spielt; die des Autopiloten zählen dafür nicht.
  const eigene = alle.flatMap((e) => (e.art === "aktion" && e.spielerId === spielerId && !e.name.endsWith("(Autopilot)") ? [e.text] : [])).slice(-40);
  const erinnerungen = (figur.erinnerungen ?? []).filter((e) => e.text).map((e) => `- ${e.text}${e.lehre ? ` (Lehre: ${e.lehre})` : ""}`);
  const juengst = alle.slice(-30).map(ereigniszeile).filter(Boolean);
  const gruppe = sicht.gruppe.map((g) => `${g.name} (${g.heldentyp}) LE ${g.lebensenergie.aktuell}/${g.lebensenergie.max}, ${g.zustand}${g.autopilot ? ", Spieler kurz weg" : ""}`).join("; ");
  const { erinnerungen: _, ...bogen } = figur;
  return [
    `So hat ${sicht.spieler.name} ${figur.name} bisher gespielt (seine eigenen Ansagen, die jüngsten zuletzt):\n${eigene.map((text) => `- ${text}`).join("\n") || "(noch keine)"}`,
    erinnerungen.length ? `Woran sich ${figur.name} erinnert:\n${erinnerungen.join("\n")}` : "",
    `Zuletzt am Tisch:\n${juengst.join("\n\n") || "(noch nichts)"}`,
    `Heldenbogen: ${JSON.stringify(bogen)}\n${Object.values(bogenhinweise(figur)).flat().join(" ")}`,
    `Gruppe: ${gruppe}`,
    `Ort: ${sicht.szene?.titel ?? "unbekannt"}${sicht.imKampf ? ". Es wird gekämpft." : ""}`,
    `Was tut ${figur.name} jetzt? (Oder: PASSE)`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Spielt die Helden abwesender Spieler weiter: würfelt ihre offenen Würfe und sagt für sie an, sobald alle
 * Anwesenden reagiert haben. Geprüft wird nach jeder Änderung; mehr als eine Prüfung läuft nie zugleich.
 */
export class Autopilot {
  private laeuft = false;
  private nochmal = false;

  constructor(
    private spiel: Spiel,
    private vertreter: Vertreter,
    /** Nur wenn gerade niemand erzählt oder vorliest: Die Würfelkarten sind dann auch für die Anwesenden frei. */
    private frei: () => boolean = () => true,
    /** Etwas ist für den Spielleiter angekommen. */
    private beiBeitrag: () => void = () => undefined,
  ) {}

  /** Stößt die Prüfung an; das Versprechen endet, wenn der Autopilot nichts mehr zu tun hat. */
  async pruefe(): Promise<void> {
    if (this.laeuft) {
      this.nochmal = true;
      return;
    }
    this.laeuft = true;
    try {
      do {
        this.nochmal = false;
        await this.schritt();
      } while (this.nochmal);
    } finally {
      this.laeuft = false;
    }
  }

  private async schritt(): Promise<void> {
    if (this.spiel.phase !== "spiel" || !this.frei()) return;
    let beigetragen = false;
    for (const w of this.spiel.autopilotWuerfe()) {
      // Ein Kampfwurf kann die Runde auswerten und andere Karten erledigen: jedes Mal neu nachsehen.
      if (!this.spiel.autopilotWuerfe().some((x) => x.anforderungId === w.anforderungId)) continue;
      this.spiel.wuerfleFuer(w.spielerId, w.anforderungId);
      beigetragen = true;
    }
    const { spielerIds, folgen } = this.spiel.autopilotDran();
    for (const spielerId of spielerIds) {
      let text = "PASSE";
      if (folgen) {
        const figur = this.spiel.figurVon(spielerId)!;
        const name = this.spiel.spielerSicht(spielerId).spieler.name;
        text = await this.vertreter.ansage(vertretungsauftrag(figur, name), vertretungslage(this.spiel, spielerId)).catch((err) => {
          console.error(`Autopilot für ${figur.name}: ${err instanceof Error ? err.message : err}`);
          return "PASSE";
        });
      }
      // Während die Vertretung nachdachte, kann der Spieler zurückgekommen oder der Zug weitergegangen sein.
      if (!this.spiel.autopilotDran().spielerIds.includes(spielerId)) continue;
      text = text.trim().replace(/^["„»]+|["“«]+$/g, "");
      if (!text || /^PASSE\b/i.test(text)) this.spiel.keineReaktion(spielerId);
      else this.spiel.aktion(spielerId, text.slice(0, 600), false, true);
      beigetragen = true;
    }
    if (beigetragen) this.beiBeitrag();
  }
}
