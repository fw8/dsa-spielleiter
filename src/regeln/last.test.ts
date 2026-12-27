import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { istSperrig, stueckgewicht } from "./last.js";
import { setzeRegelwerk } from "./regelwerk.js";
import { TESTREGELWERK } from "./testregelwerk.js";

describe("Gewicht von Rüstungen außerhalb der Liste", () => {
  beforeEach(() => setzeRegelwerk({ ...TESTREGELWERK, gewichte: { ...TESTREGELWERK.gewichte, Prunkharnisch: 260, Turnierpanzer: 700 } }));
  afterEach(() => setzeRegelwerk(TESTREGELWERK));

  it("nimmt das der Listenrüstung mit gleichem Schutz, sonst das der nächstschwächeren", () => {
    expect(stueckgewicht({ name: "Hornbrünne", ruestungsschutz: 3 })).toBe(260);
    expect(stueckgewicht({ name: "Hornbrünne", ruestungsschutz: 5 })).toBe(260);
    expect(stueckgewicht({ name: "Hornbrünne", ruestungsschutz: 7 })).toBe(700);
  });

  it("lässt ein genanntes Gewicht und die Gewichtsliste vorgehen", () => {
    expect(stueckgewicht({ name: "Hornbrünne", ruestungsschutz: 3, gewicht: 90 })).toBe(90);
    expect(stueckgewicht({ name: "Alter Turnierpanzer", ruestungsschutz: 3 })).toBe(700);
  });

  it("rät nichts, solange kein Schutz eingetragen ist", () => {
    expect(stueckgewicht({ name: "Hornbrünne" })).toBeUndefined();
    expect(stueckgewicht({ name: "Eisenhut", ruestungsschutz: 0 })).toBeUndefined();
  });

  it("belegt keine Hände, auch wenn sie schwer ist", () => {
    expect(istSperrig({ name: "Hornbrünne", anzahl: 1, ruestungsschutz: 3 })).toBe(false);
    expect(istSperrig({ name: "Hornbrünne", anzahl: 1, ruestungsschutz: 3, gewicht: 480 })).toBe(false);
    expect(istSperrig({ name: "Amboss", anzahl: 1, gewicht: 480 })).toBe(true);
  });
});
