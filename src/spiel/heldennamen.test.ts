import { describe, expect, it } from "vitest";
import { HELDENTYPEN } from "../modell.js";
import { schlageNamenVor } from "./heldennamen.js";

describe("Namensvorschläge", () => {
  it("liefert für jeden Heldentyp Namen, die ins Formularfeld passen", () => {
    for (const typ of HELDENTYPEN) {
      for (let i = 0; i < 120; i++) {
        const name = schlageNamenVor(typ, "", () => i / 120);
        expect(name).toMatch(/^\S+ \S.*$/);
        expect(name.length).toBeLessThanOrEqual(40);
      }
    }
  });

  it("schlägt nie zweimal hintereinander denselben Namen vor", () => {
    const erster = schlageNamenVor("zwerg", "", () => 0);
    expect(schlageNamenVor("zwerg", erster, () => 0)).not.toBe(erster);
  });
});
