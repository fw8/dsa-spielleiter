import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Vertreter } from "../spiel/autopilot.js";
import { findeClaude } from "./claudecode.js";

const modell = () => process.env.DSA_AUTOPILOT_MODELL ?? "claude-haiku-5-5";

/** Vertretung über die Claude-API. Jede Anfrage steht für sich: Die Lage bringt alles mit. */
export class ApiVertreter implements Vertreter {
  private client?: Anthropic;

  async ansage(auftrag: string, lage: string): Promise<string> {
    this.client ??= new Anthropic();
    const antwort = await this.client.messages.create({ model: modell(), max_tokens: 400, system: auftrag, messages: [{ role: "user", content: lage }] });
    return antwort.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
  }
}

/**
 * Vertretung über das lokal installierte Claude Code, wie der Spielleiter auf diesem Weg. Eine frische Sitzung je
 * Anfrage, ohne Werkzeuge, in einem leeren Ordner: keine Projektnotizen, kein Gedächtnis, keine Abenteuerdatei.
 */
export class ClaudeCodeVertreter implements Vertreter {
  private arbeit = mkdtempSync(join(tmpdir(), "dsa-autopilot-"));

  async ansage(auftrag: string, lage: string): Promise<string> {
    let antwort: string | undefined;
    for await (const roh of query({
      prompt: lage,
      options: {
        model: modell(),
        systemPrompt: auftrag,
        tools: [],
        permissionMode: "dontAsk",
        settingSources: [],
        strictMcpConfig: true,
        persistSession: false,
        cwd: this.arbeit,
        env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
        pathToClaudeCodeExecutable: process.env.DSA_CLAUDE_PFAD ?? findeClaude(),
      },
    })) {
      const n = roh as { type: string; subtype?: string; is_error?: boolean; result?: string; errors?: string[] };
      if (n.type !== "result") continue;
      if (n.subtype !== "success" || n.is_error) throw new Error(n.errors?.join("; ") || n.result || n.subtype);
      antwort = n.result?.trim();
    }
    if (antwort === undefined) throw new Error("keine Antwort");
    return antwort;
  }
}
