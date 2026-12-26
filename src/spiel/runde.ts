import { fehlertext, type Spielleiter } from "../meister/meister.js";
import { zugvorgabe } from "../meister/prompt.js";
import type { Spiel } from "./spiel.js";

/**
 * Taktgeber: Der Spielleiter ist am Zug, sobald etwas für ihn vorliegt und
 * kein Spieler mehr würfeln muss. Eingaben während eines Zugs sammeln sich
 * im Posteingang und lösen den nächsten Zug aus.
 */
export class Runde {
  beschaeftigt = false;
  beiStatus?: () => void;
  private laeuft?: Promise<void>;

  constructor(
    private spiel: Spiel,
    private meister: Spielleiter,
  ) {}

  /** Stößt den Spielleiter an, falls er gebraucht wird. Das Versprechen endet, wenn er fertig ist. */
  anstossen(): Promise<void> {
    this.laeuft ??= this.pumpe().finally(() => (this.laeuft = undefined));
    return this.laeuft;
  }

  private async pumpe(): Promise<void> {
    this.beschaeftigt = true;
    this.beiStatus?.();
    try {
      while (
        this.spiel.phase === "spiel" &&
        this.spiel.offeneAnforderungen.length === 0 &&
        (this.spiel.hatPost || this.meister.wartetAufAntwort)
      ) {
        const post = this.spiel.holePost();
        await this.meister.zug(
          post.length ? `<stand>\n${this.spiel.kurzstand()}\n</stand>\n\n${[post.join("\n"), zugvorgabe(post)].filter(Boolean).join("\n\n")}` : undefined,
        );
      }
    } catch (err) {
      this.spiel.systemmeldung(`Der Spielleiter antwortet nicht: ${fehlertext(err)}`);
    } finally {
      this.beschaeftigt = false;
      this.beiStatus?.();
    }
  }
}
