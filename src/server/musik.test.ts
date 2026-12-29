import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MUSIKWECHSEL_MS, Musikwahl, musikstuecke } from "./musik.js";

const ordner = (...dateien: string[]) => {
  const pfad = mkdtempSync(join(tmpdir(), "musik-"));
  for (const d of dateien) writeFileSync(join(pfad, d), "");
  return pfad;
};

describe("Musik zur Lage", () => {
  it("ordnet Dateien nach dem Namen bis zum ersten Bindestrich und übergeht alles andere", () => {
    const pfad = ordner("kampf.mp3", "Kampf-2.ogg", "nacht-regen.m4a", "LIESMICH.md", "bild.png");
    expect(Object.fromEntries(musikstuecke(pfad))).toEqual({ kampf: ["Kampf-2.ogg", "kampf.mp3"], nacht: ["nacht-regen.m4a"] });
    expect(musikstuecke(join(pfad, "fehlt")).size).toBe(0);
    expect(musikstuecke(undefined).size).toBe(0);
  });

  it("nimmt die erste Stimmung, zu der es ein Stück gibt, und bleibt bei ihm, solange sie hält", () => {
    const pfad = ordner("kampf-1.mp3", "kampf-2.mp3", "erkunden.mp3");
    const wuerfe = [0, 0.9, 0.1];
    const wahl = new Musikwahl(pfad, () => wuerfe.shift() ?? 0);
    expect(wahl.waehle(["taverne", "nacht", "erkunden"])).toBe("erkunden.mp3");
    expect(wahl.waehle(["kampf", "erkunden"])).toBe("kampf-2.mp3");
    // Dieselbe Stimmung: kein neuer Zufall, das Stück läuft weiter.
    expect(wahl.waehle(["kampf", "erkunden"])).toBe("kampf-2.mp3");
    expect(wahl.waehle(["erkunden"])).toBe("erkunden.mp3");
    expect(wahl.waehle(["kampf"])).toBe("kampf-1.mp3");
    expect(wahl.waehle(["nacht"])).toBeUndefined();
    expect(wahl.kennt("kampf-1.mp3")).toBe(true);
    expect(wahl.kennt("../geheim.mp3")).toBe(false);
  });

  it("wechselt in derselben Stimmung nach einer Weile auf ein anderes Stück", () => {
    const pfad = ordner("erkunden-a.mp3", "erkunden-b.mp3", "erkunden-c.mp3", "nacht.mp3");
    let zeit = 0;
    const wahl = new Musikwahl(pfad, () => 0, [""], () => zeit);
    expect(wahl.waehle(["erkunden"])).toBe("erkunden-a.mp3");
    zeit = MUSIKWECHSEL_MS - 1;
    expect(wahl.waehle(["erkunden"])).toBe("erkunden-a.mp3");
    zeit = MUSIKWECHSEL_MS;
    expect(wahl.waehle(["erkunden"])).toBe("erkunden-b.mp3");
    zeit *= 2;
    expect(wahl.waehle(["erkunden"])).toBe("erkunden-a.mp3");
    // Ein einziges Stück läuft einfach weiter.
    expect(wahl.waehle(["nacht"])).toBe("nacht.mp3");
    zeit *= 2;
    expect(wahl.waehle(["nacht"])).toBe("nacht.mp3");
  });

  it("nimmt je Stimmung die Musik des Abenteuers, sonst die des Regelsystems, und nichts darüber hinaus", () => {
    const pfad = ordner("kampf.mp3", "taverne.mp3");
    for (const [unter, datei] of [["weltraum", "kampf-laser.mp3"], ["weltraum", "erkunden.mp3"], ["flucht", "kampf-keulen.mp3"]] as const) {
      mkdirSync(join(pfad, unter), { recursive: true });
      writeFileSync(join(pfad, unter, datei), "");
    }
    const wahl = new Musikwahl(pfad, () => 0, ["flucht", "weltraum"]);
    expect(wahl.waehle(["kampf"])).toBe("flucht/kampf-keulen.mp3");
    expect(wahl.waehle(["erkunden"])).toBe("weltraum/erkunden.mp3");
    // Die Stücke im Musikordner selbst gehören einem anderen Regelsystem.
    expect(wahl.waehle(["taverne"])).toBeUndefined();
    expect(wahl.kennt("weltraum/erkunden.mp3")).toBe(true);
    expect(wahl.kennt("kampf.mp3")).toBe(false);
    expect(wahl.kennt("weltraum/../taverne.mp3")).toBe(false);
    // Ohne eigenen Ordner bleibt es bei den Stücken im Musikordner selbst.
    expect(new Musikwahl(pfad, () => 0, ["silvana", ""]).waehle(["kampf"])).toBe("kampf.mp3");
    expect(musikstuecke(pfad, ["../x", "weltraum"]).get("kampf")).toEqual(["weltraum/kampf-laser.mp3"]);
  });
});
