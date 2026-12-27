import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import { Speicher } from "../spiel/speicher.js";
import { bindeAnAbenteuer } from "../spiel/zuordnung.js";
import { bilderordner, Spiele } from "./spiele.js";

const muehle = ladeAbenteuer("beispiele/abenteuer.beispiel.json");
const anderes = { ...muehle, id: "anderes", titel: "Anderes", szenen: muehle.szenen.map((s) => ({ ...s, id: `x_${s.id}` })) };
const stand = { aktuelleSzeneId: muehle.startSzeneId, besucht: [muehle.startSzeneId] };

describe("Spielstand und Abenteuer", () => {
  it("lehnt das falsche Abenteuer ab und lässt den Spielstand unverändert", () => {
    const s = new Speicher();
    bindeAnAbenteuer(s, muehle);
    s.schreibe("stand", stand);
    expect(() => bindeAnAbenteuer(s, anderes)).toThrow(muehle.titel);
    expect(s.lies("abenteuer")).toEqual({ id: muehle.id, titel: muehle.titel });
    expect(() => bindeAnAbenteuer(s, muehle)).not.toThrow();
  });

  it("erkennt alte Spielstände an ihren Szenen", () => {
    const s = new Speicher();
    s.schreibe("stand", stand);
    expect(() => bindeAnAbenteuer(s, anderes)).toThrow("passt nicht");
    expect(s.lies("abenteuer")).toBeUndefined();
    bindeAnAbenteuer(s, muehle);
    expect(s.lies("abenteuer")).toMatchObject({ id: muehle.id });
  });

  it("darf vor dem ersten Eintrag noch wechseln", () => {
    const s = new Speicher();
    bindeAnAbenteuer(s, muehle);
    bindeAnAbenteuer(s, anderes);
    expect(s.lies("abenteuer")).toMatchObject({ id: "anderes" });
  });
});

describe("Spiele", () => {
  const neu = () => {
    const w = mkdtempSync(join(tmpdir(), "dsa-"));
    for (const n of ["a", "b"]) writeFileSync(join(w, `${n}.json`), "{}");
    return { w, s: new Spiele(w), a: join(w, "a.json"), b: join(w, "b.json") };
  };

  it("gibt jedem Spiel eigenen Port und Spielstand", () => {
    const { s, a } = neu();
    s.lege("eins", s.entwirf("eins", { abenteuer: a }));
    writeFileSync(join(s.ordner, "eins.erinnerungen.json"), "{}");
    expect(s.namen()).toEqual(["eins"]);
    const zwei = s.entwirf("zwei", { abenteuer: a });
    expect(s.lies("eins")).toMatchObject({ port: 3001, spielstand: join("spiele", "eins.sqlite") });
    expect(zwei).toMatchObject({ port: 3002, spielstand: join("spiele", "zwei.sqlite") });
    expect(() => s.entwirf("zwei", { abenteuer: a, port: "3001" })).toThrow("eins");
  });

  it("lehnt abweichende Angaben, doppelte Spielstände und falsche Namen ab", () => {
    const { w, s, a, b } = neu();
    const db = join(w, "alt.sqlite");
    writeFileSync(db, "");
    s.lege("eins", s.entwirf("eins", { abenteuer: a, spielstand: db }));
    const eins = s.lies("eins")!;
    expect(() => s.pruefeWunsch("eins", eins, { abenteuer: a })).not.toThrow();
    expect(() => s.pruefeWunsch("eins", eins, { abenteuer: b })).toThrow("gibt es schon");
    expect(() => s.entwirf("zwei", { abenteuer: a, spielstand: db })).toThrow("eins");
    expect(() => s.entwirf("neu", {})).toThrow("--abenteuer");
    expect(() => s.lies("../weg")).toThrow("Ungültiger Name");
  });

  it("nimmt DSA_BILDER nur für das passende Abenteuer", () => {
    expect(bilderordner("/w", "burg", "/b/burg-duester")).toBe("/b/burg-duester");
    expect(bilderordner("/w", "wald", "/b/burg-duester")).toBe(join("/w", "material", "bilder", "wald"));
  });
});
