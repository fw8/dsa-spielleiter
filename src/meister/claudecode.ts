import { execFileSync } from "node:child_process";
import { createSdkMcpServer, query, tool, type Options } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Abenteuer } from "../modell.js";
import type { Speicher } from "../spiel/speicher.js";
import type { Spiel } from "../spiel/spiel.js";
import { istZwischenruf, lesbar, type Spielleiter } from "./meister.js";
import { systemprompt } from "./prompt.js";
import { fuehreWerkzeugAus, werkzeugeFuer } from "./werkzeuge.js";

const MCP_NAME = "dsa";
const FORTSETZEN = "Dein letzter Zug wurde unterbrochen. Lies bei Bedarf den Zustand und setze ihn fort.";

interface Ablage {
  /** Sitzung von Claude Code, die das Gespräch trägt. */
  sitzung?: string;
  /** Eingabe, deren Zug noch nicht zu Ende gelaufen ist. */
  offen?: string;
}

/** Eine Abfrage an Claude Code; austauschbar, damit die Anbindung ohne Claude Code testbar ist. */
export type Abfrage = (params: { prompt: string; options: Options }) => AsyncIterable<unknown>;

/**
 * Spielleiter über das lokal installierte Claude Code statt über die API:
 * Anmeldung und Abrechnung laufen über dessen Login. Claude Code führt die
 * Werkzeugschleife und hält den Gesprächsverlauf als eigene Sitzung; die
 * Werkzeuge des Spiels bekommt es als MCP-Server in diesem Prozess. Eigene
 * Werkzeuge (Dateien, Shell, Netz) und Einstellungen des Rechners bleiben aus.
 */
export class ClaudeCodeMeister implements Spielleiter {
  beiTeil?: (delta: string | null) => void;
  private ablage: Ablage;
  private optionen: Options;

  constructor(
    abenteuer: Abenteuer,
    private spiel: Spiel,
    private speicher: Speicher,
    private abfrage: Abfrage = query,
  ) {
    this.ablage = speicher.lies<Ablage>("claude_code") ?? {};
    const eigene = werkzeugeFuer(abenteuer);
    const werkzeuge = eigene.map((w) => {
      const form = Object.fromEntries(
        Object.entries(w.felder).map(([name, f]) => {
          const typ =
            f.type === "integer"
              ? z.number().int()
              : f.type === "boolean"
                ? z.boolean()
                : f.enum
                  ? z.enum(f.enum as [string, ...string[]])
                  : z.string();
          const beschrieben = typ.describe(f.description);
          return [name, w.pflicht.includes(name) ? beschrieben : beschrieben.optional()];
        }),
      );
      return tool(w.name, w.beschreibung, form, async (eingabe) => {
        const r = fuehreWerkzeugAus(this.spiel, w.name, eingabe);
        return { content: [{ type: "text" as const, text: r.text }], isError: r.fehler };
      });
    });
    this.optionen = {
      systemPrompt: systemprompt(abenteuer),
      // Keine eingebauten Werkzeuge, nur die des Spiels; alles andere wird abgelehnt.
      tools: [],
      mcpServers: { [MCP_NAME]: createSdkMcpServer({ name: MCP_NAME, tools: werkzeuge }) },
      allowedTools: eigene.map((w) => `mcp__${MCP_NAME}__${w.name}`),
      permissionMode: "dontAsk",
      // Weder CLAUDE.md noch Hooks, Plugins oder MCP-Server des Rechners laden.
      settingSources: [],
      strictMcpConfig: true,
      includePartialMessages: true,
      pathToClaudeCodeExecutable: process.env.DSA_CLAUDE_PFAD ?? findeClaude(),
      ...(process.env.DSA_MODELL ? { model: process.env.DSA_MODELL } : {}),
    };
  }

  get wartetAufAntwort(): boolean {
    return this.ablage.offen !== undefined;
  }

  async zug(eingabe?: string): Promise<void> {
    if (eingabe) this.merke({ offen: this.ablage.offen ? `${this.ablage.offen}\n\n${eingabe}` : eingabe });
    const prompt = this.ablage.offen;
    if (prompt === undefined) return;

    let angefangen = false;
    // Text zählt erst, wenn feststeht, ob noch ein Werkzeugaufruf folgt: davor steht oft nur eine Bemerkung.
    let wartend = "";
    const erzaehleWartendes = () => {
      if (wartend) this.spiel.erzaehle(wartend);
      wartend = "";
    };
    try {
      const strom = this.abfrage({
        prompt,
        options: { ...this.optionen, ...(this.ablage.sitzung ? { resume: this.ablage.sitzung } : {}) },
      });
      for await (const roh of strom) {
        const n = roh as Nachricht;
        if (n.session_id && n.session_id !== this.ablage.sitzung) this.merke({ sitzung: n.session_id });
        if (n.type === "stream_event" && n.parent_tool_use_id === null) {
          if (n.event.type === "content_block_delta" && n.event.delta.type === "text_delta") {
            this.beiTeil?.(n.event.delta.text ?? "");
          }
        } else if (n.type === "assistant" && n.parent_tool_use_id === null) {
          // Ab hier steht der Zug in der Sitzung: ein zweiter Anlauf darf die Eingabe nicht wiederholen.
          if (!angefangen) this.merke({ offen: FORTSETZEN });
          angefangen = true;
          const text = lesbar(n.message.content.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join("\n\n"));
          if (text) {
            erzaehleWartendes();
            wartend = text;
          } else if (!wartend && n.message.content.some((b) => b.type === "text" && b.text)) {
            this.beiTeil?.(null); // Unsichtbares ist schon als Vorschau am Tisch
          }
          if (wartend && n.message.content.some((b) => b.type === "tool_use")) {
            if (istZwischenruf(wartend)) {
              wartend = "";
              this.beiTeil?.(null);
            } else erzaehleWartendes();
          }
        } else if (n.type === "system" && n.subtype === "model_refusal_no_fallback") {
          this.spiel.systemmeldung("Der Spielleiter hat diesen Zug abgelehnt. Formuliert die Handlung bitte anders.");
        } else if (n.type === "result") {
          erzaehleWartendes();
          if (n.subtype !== "success" || n.is_error) {
            throw new Error(n.errors?.join("; ") || n.result || `Claude Code meldet: ${n.subtype}`);
          }
          this.merke({ offen: undefined });
        }
      }
    } catch (err) {
      erzaehleWartendes();
      this.beiTeil?.(null);
      throw err;
    }
  }

  private merke(aenderung: Ablage): void {
    this.ablage = { ...this.ablage, ...aenderung };
    this.speicher.schreibe("claude_code", this.ablage);
  }
}

/** Der Ausschnitt der Nachrichten von Claude Code, den der Spielleiter auswertet. */
type Nachricht = { session_id?: string } & (
  | {
      type: "stream_event";
      parent_tool_use_id: string | null;
      event: { type: string; delta: { type: string; text?: string } };
    }
  | { type: "assistant"; parent_tool_use_id: string | null; message: { content: { type: string; text?: string }[] } }
  | { type: "system"; subtype: string }
  | { type: "result"; subtype: string; is_error?: boolean; errors?: string[]; result?: string }
);

/** Das installierte `claude`; fehlt es, nimmt das SDK sein mitgeliefertes. */
export function findeClaude(): string | undefined {
  try {
    return execFileSync("which", ["claude"], { encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
  }
}
