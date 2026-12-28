import Anthropic from "@anthropic-ai/sdk";
import type { Abenteuer } from "../modell.js";
import type { Speicher } from "../spiel/speicher.js";
import type { Spiel } from "../spiel/spiel.js";
import { systemprompt } from "./prompt.js";
import { fuehreWerkzeugAus, werkzeugDefinitionen } from "./werkzeuge.js";

type Nachricht = Anthropic.Beta.BetaMessageParam;
type Antwort = Anthropic.Beta.BetaMessage;

export interface LlmAnfrage {
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  messages: Nachricht[];
}

/** Schmale Naht zum Sprachmodell, damit die Schleife ohne Netz testbar ist. */
export interface Llm {
  antworte(anfrage: LlmAnfrage, beiText: (delta: string) => void): Promise<Antwort>;
}

export class AnthropicLlm implements Llm {
  private client?: Anthropic;

  constructor(private modell = process.env.DSA_MODELL ?? "claude-opus-5-6") {}

  async antworte(anfrage: LlmAnfrage, beiText: (delta: string) => void): Promise<Antwort> {
    // Erst hier, damit der Server auch ohne Zugangsdaten startet.
    this.client ??= new Anthropic();
    const stream = this.client.beta.messages.stream({
      model: this.modell,
      max_tokens: 64000,
      output_config: { effort: "medium" },
      // Lehnt ein Sicherheitsfilter ab, übernimmt serverseitig ein Ersatzmodell.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // Regeln, Abenteuer und bisheriger Verlauf bleiben im Prompt-Cache.
      cache_control: { type: "ephemeral" },
      system: anfrage.system,
      tools: anfrage.tools,
      messages: anfrage.messages,
    });
    stream.on("text", beiText);
    return stream.finalMessage();
  }
}

/** Was die Runde von einem Spielleiter braucht, gleich über welchen Weg er das Modell erreicht. */
export interface Spielleiter {
  /** Steht noch eine Antwort des Modells aus (etwa nach einem Verbindungsfehler)? */
  readonly wartetAufAntwort: boolean;
  /** Erzählung im Entstehen; `null` verwirft, was bisher gestreamt wurde. */
  beiTeil?: (delta: string | null) => void;
  /** Ein Zug: läuft, bis das Modell ohne weiteren Werkzeugaufruf endet. Ohne Eingabe wird ein offener Zug fortgesetzt. */
  zug(eingabe?: string): Promise<void>;
}

const HOECHSTENS_SCHRITTE = 20;

/**
 * Der Spielleiter: ein Gespräch mit dem Sprachmodell, das nur angehängt wird.
 * Ein Zug läuft, bis das Modell ohne weiteren Werkzeugaufruf endet.
 */
export class Meister implements Spielleiter {
  private verlauf: Nachricht[];
  private system: string;
  private werkzeuge: ReturnType<typeof werkzeugDefinitionen>;
  /** Erzählung im Entstehen; `null` verwirft, was bisher gestreamt wurde. */
  beiTeil?: (delta: string | null) => void;

  constructor(
    abenteuer: Abenteuer,
    private spiel: Spiel,
    private speicher: Speicher,
    private llm: Llm,
  ) {
    this.system = systemprompt(abenteuer);
    this.werkzeuge = werkzeugDefinitionen(abenteuer);
    this.verlauf = speicher.verlauf<Nachricht>();
  }

  /** Steht noch eine Antwort des Modells aus (etwa nach einem Verbindungsfehler)? */
  get wartetAufAntwort(): boolean {
    return this.verlauf.at(-1)?.role === "user";
  }

  async zug(eingabe?: string): Promise<void> {
    if (eingabe) this.haengeAn({ role: "user", content: eingabe });
    if (!this.wartetAufAntwort) return;

    for (let schritt = 0; schritt < HOECHSTENS_SCHRITTE; schritt++) {
      const antwort = await this.frage();
      const text = lesbar(antwort.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n\n"));
      const aufrufe = antwort.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
      );

      // Werkzeuge nur bei stop_reason "tool_use" ausführen: nach einer Ablehnung
      // oder am Token-Limit kann ein Aufruf abgeschnitten sein.
      if (antwort.stop_reason === "tool_use" && aufrufe.length) {
        const ergebnisse: Anthropic.Beta.BetaToolResultBlockParam[] = aufrufe.map((a) => {
          const r = fuehreWerkzeugAus(this.spiel, a.name, a.input);
          return { type: "tool_result", tool_use_id: a.id, content: r.text, is_error: r.fehler };
        });
        if (text && !istZwischenruf(text)) this.spiel.erzaehle(text);
        else if (text) this.beiTeil?.(null);
        this.haengeAn({ role: "assistant", content: antwort.content }, { role: "user", content: ergebnisse });
        continue;
      }

      if (text) this.spiel.erzaehle(text);
      else this.beiTeil?.(null);
      if (antwort.stop_reason === "refusal") {
        this.spiel.systemmeldung("Der Spielleiter hat diesen Zug abgelehnt. Formuliert die Handlung bitte anders.");
      } else if (antwort.stop_reason !== "end_turn") {
        this.spiel.systemmeldung(`Der Zug des Spielleiters wurde abgebrochen (${antwort.stop_reason}).`);
      }
      // Ein Verlauf darf nicht mit einem unbeantworteten Werkzeugaufruf enden.
      const brauchbar = antwort.content.length > 0 && aufrufe.length === 0;
      this.haengeAn({
        role: "assistant",
        content: brauchbar ? antwort.content : [{ type: "text", text: "(Dieser Zug wurde abgebrochen.)" }],
      });
      return;
    }
    this.haengeAn({ role: "assistant", content: [{ type: "text", text: "(Zu viele Werkzeugaufrufe in einem Zug.)" }] });
    this.spiel.systemmeldung("Der Spielleiter hat sich verzettelt. Sagt ihm, wie es weitergehen soll.");
  }

  /** Eine Anfrage; bricht der Strom ab oder ist eine Werkzeugeingabe unlesbar, wird sie wiederholt. */
  private async frage(): Promise<Antwort> {
    for (let versuch = 0; ; versuch++) {
      try {
        return await this.llm.antworte(
          { system: this.system, tools: this.werkzeuge, messages: this.verlauf },
          (delta) => this.beiTeil?.(delta),
        );
      } catch (err) {
        this.beiTeil?.(null);
        if (err instanceof Anthropic.APIError || versuch >= 2) throw err;
      }
    }
  }

  private haengeAn(...nachrichten: Nachricht[]): void {
    for (const n of nachrichten) {
      this.verlauf.push(n);
      this.speicher.haengeVerlaufAn(n);
    }
  }
}

/**
 * Kurzer Text vor einem Werkzeugaufruf ist eine Bemerkung zum eigenen Vorgehen ("Einen Augenblick, ich stelle
 * noch die Figuren auf"), keine Erzählung. Längeres kommt durch: Es wäre sonst für die Runde verloren.
 */
export function istZwischenruf(text: string): boolean {
  return text.split(/\s+/).length < 25;
}

/**
 * Text ohne Rand; leer, wenn nichts Sichtbares darin steht. Soll das Modell seinen Zug ohne Text beenden,
 * schickt es manchmal ein Leerzeichen der Breite null (U+200B), und das lässt trim() stehen.
 */
export function lesbar(text: string): string {
  return /[^\s\p{Cf}]/u.test(text) ? text.trim() : "";
}

/** Fehler des Sprachmodells in Worten für die Runde am Tisch. */
export function fehlertext(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Der API-Zugang ist ungültig.";
  if (err instanceof Anthropic.PermissionDeniedError) return "Der API-Zugang darf dieses Modell nicht nutzen.";
  if (err instanceof Anthropic.RateLimitError) return "Das Anfragelimit ist erreicht; gleich noch einmal versuchen.";
  if (err instanceof Anthropic.APIConnectionError) return "Keine Verbindung zur Claude-API.";
  if (err instanceof Anthropic.APIError) return `Fehler der Claude-API (${err.status}): ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}
