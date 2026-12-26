import { describe, expect, it } from "vitest";
import type { Ereignis, EreignisInhalt, Figur } from "../modell.js";
import { schlusstafel } from "./schluss.js";

const um = (minute: number, inhalt: EreignisInhalt): Ereignis =>
  ({ id: minute, zeit: new Date(Date.UTC(2026, 0, 1, 18, minute)).toISOString(), sichtbarFuer: "alle", ...inhalt }) as Ereignis;
const held = (id: string, le: number) =>
  ({ id, spielerId: `s_${id}`, name: id, heldentyp: "krieger", stufe: 1, abenteuerpunkte: 5, lebensenergie: { aktuell: le, max: 30 } }) as Figur;

describe("Schlusstafel", () => {
  it("zählt Ansagen, Würfe und Proben und lässt Vorbereitung und lange Pausen aus der Spielzeit", () => {
    const tafel = schlusstafel(
      [
        um(0, { art: "system", text: "Held erschaffen." }),
        um(20, { art: "erzaehlung", text: "Es beginnt." }),
        um(25, { art: "aktion", spielerId: "s_a", name: "a", text: "Ich springe." }),
        um(26, { art: "anforderung", anforderungId: 1, figurId: "a", text: "Sprung" }),
        um(27, { art: "wurf", figurId: "a", text: "a: Probe auf Mut 11 +2, Wurf 10: misslungen." }),
        um(200, { art: "wurf", figurId: "b", text: "b: Probe auf Mut 11, Wurf 10: gelungen." }),
        um(203, { art: "wurf", figurId: "b", text: "b hat gewürfelt." }),
      ],
      [held("a", 0), held("b", 12)],
      { orte: 3, gegner: 2 },
    );
    expect(tafel).toMatchObject({ minuten: 10, orte: 3, gegner: 2, proben: { gelungen: 1, gesamt: 2 } });
    expect(tafel.helden).toMatchObject([
      { name: "a", tot: true, ansagen: 1, wuerfe: 1 },
      { name: "b", tot: false, ansagen: 0, wuerfe: 0 },
    ]);
  });
});
