import type Anthropic from "@anthropic-ai/sdk";
import type { Llm, LlmAnfrage } from "./meister.js";

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };

/** Baut eine Modellantwort für Tests und für die Attrappe. */
export function antwort(bloecke: Block[], stop_reason: string = "end_turn"): Anthropic.Beta.BetaMessage {
  return { id: "msg_attrappe", type: "message", role: "assistant", model: "attrappe", content: bloecke, stop_reason } as unknown as Anthropic.Beta.BetaMessage;
}

/**
 * Ersatz für das Sprachmodell, um Server und Oberfläche ohne API-Zugang
 * auszuprobieren (DSA_MEISTER=attrappe). Erzählt nicht, sondern spiegelt nur:
 * enthält eine Spielernachricht "probe", fordert sie eine Mutprobe an.
 */
export class AttrappenLlm implements Llm {
  private zaehler = 0;

  async antworte(anfrage: LlmAnfrage, beiText: (delta: string) => void): Promise<Anthropic.Beta.BetaMessage> {
    const letzte = anfrage.messages.at(-1)?.content;
    let text: string;
    if (typeof letzte !== "string") {
      text = "Attrappe: Der Wurf ist angefordert.";
    } else {
      const held = /\((held_\d+)\)/.exec(letzte.split("</stand>")[1] ?? "")?.[1];
      if (held && /probe/i.test(letzte.split("</stand>")[1] ?? "")) {
        // In einem Abenteuer mit Symbolwürfeln gibt es probe_anfordern nicht; die erste Fertigkeit und Stufe aus dem Auftrag genügen.
        const symbol = anfrage.tools.some((t) => t.name === "symbolprobe_anfordern");
        const fertigkeit = /^- ([\w-]+): .*\(.*\)/m.exec(anfrage.system.split("Fertigkeiten (ID")[1] ?? "")?.[1];
        const stufe = /Pool kommen: ([^(]+) \(\d+\)/.exec(anfrage.system)?.[1];
        const aufruf = symbol
          ? { name: "symbolprobe_anfordern", input: { held, fertigkeit, schwierigkeit: stufe, grund: "Attrappe" } }
          : { name: "probe_anfordern", input: { held, wert: "mut", zuschlag: 0, grund: "Attrappe" } };
        return antwort([{ type: "tool_use", id: `toolu_attrappe_${++this.zaehler}`, ...aufruf }], "tool_use");
      }
      // Nur wiedergeben, was die Spieler ohnehin kennen: nie die Meistersicht.
      const bekannt = letzte
        .split("\n")
        .filter((z) => z.startsWith("[Wurf]") || /^\[.* gespielt von /.test(z))
        .join("\n");
      text = `Attrappe (kein Sprachmodell angeschlossen). ${bekannt ? `Angekommen ist:\n${bekannt.slice(0, 400)}` : "Das Abenteuer beginnt."}`;
    }
    for (const wort of text.split(/(?<= )/)) beiText(wort);
    return antwort([{ type: "text", text }]);
  }
}
