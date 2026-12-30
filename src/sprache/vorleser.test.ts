import { afterEach, describe, expect, it, vi } from "vitest";
import { alsMp3, fuerDieStimme, teileInSaetze, tonart, Vorleser } from "./vorleser.js";

afterEach(() => vi.unstubAllGlobals());

describe("teileInSaetze", () => {
  it("trennt an Satzgrenzen, auch nach wörtlicher Rede, und hängt kurze Sätze an", () => {
    const text =
      "Alrik legt das Ohr an das rissige Holz der Tür, und draußen ruft eine alte Frau. „Hilfe! So helft doch!“, ruft es wieder, nun schon ganz nah vor der Schenke.\n\nHinter Alrik räuspert sich der Wirt und greift nach dem Riegel. Was tut ihr?";
    expect(teileInSaetze(text)).toEqual([
      "Alrik legt das Ohr an das rissige Holz der Tür, und draußen ruft eine alte Frau.",
      "„Hilfe! So helft doch!“, ruft es wieder, nun schon ganz nah vor der Schenke.",
      "Hinter Alrik räuspert sich der Wirt und greift nach dem Riegel. Was tut ihr?",
    ]);
  });

  it("liefert für leeren Text nichts", () => expect(teileInSaetze(" \n ")).toEqual([]));
});

describe("fuerDieStimme", () => {
  it("ersetzt Namen durch ihre Sprechweise und entfernt Auszeichnung", () => {
    expect(fuerDieStimme("**Havena** liegt am Meer.", [["Havena", "Hawehna"]])).toBe("Hawehna liegt am Meer.");
  });
});

describe("fuerDieStimme bei Großschreibung", () => {
  it("schreibt zur Betonung großgeschriebene Wörter normal, damit sie nicht buchstabiert werden", () => {
    expect(fuerDieStimme("„Ein Feigling? ICH?“ NIEMALS, ruft Órk 2 der GROSSE.")).toBe("„Ein Feigling? Ich?“ Niemals, ruft Órk 2 der Grosse.");
    expect(fuerDieStimme("A und O, W20")).toBe("A und O, W20");
  });
});

describe("Vorleser", () => {
  it("erzeugt die Teile nacheinander und hält sie zum Abholen bereit", async () => {
    const gesprochen: string[] = [];
    let gleichzeitig = 0;
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      expect(++gleichzeitig).toBe(1);
      const { input, voice } = JSON.parse(init.body);
      gesprochen.push(`${voice}: ${input}`);
      await new Promise((r) => setTimeout(r, 5));
      gleichzeitig--;
      return new Response(`ton:${input}`);
    });
    const v = new Vorleser({ url: "http://x", stimme: "de_male", aussprache: [["Havena", "Hawehna"]] });
    const lang = "Die Gassen von Havena liegen still und dunkel vor euch, nur das Wasser gluckst.";
    // Zu lesen ist der Text, wie er geschrieben steht; die Sprechweise der Namen hört nur die Stimme.
    expect(v.bereite(7, `**${lang}**\n\n${lang}`)).toEqual([lang, lang]);
    expect(v.saetzeVon(7)).toEqual([lang, lang]);
    expect(v.saetzeVon(8)).toBeUndefined();
    expect(String(await v.hole(7, 1))).toBe(`ton:${lang.replace("Havena", "Hawehna")}`);
    expect(gesprochen).toHaveLength(2);
    expect(gesprochen[0]).toMatch(/^de_male: Die Gassen von Hawehna/);
    expect(v.hole(7, 2)).toBeUndefined();
    expect(v.hole(8, 0)).toBeUndefined();
  });

  it("gibt einen Ausfall des Sprachservers an den Abholer weiter und macht danach weiter", async () => {
    let aufrufe = 0;
    vi.stubGlobal("fetch", async () => (++aufrufe === 1 ? new Response("kaputt", { status: 500 }) : new Response("ton")));
    const v = new Vorleser({ url: "http://x", stimme: "de_male" });
    v.bereite(1, "Ein Satz, der lang genug ist, um für sich allein gesprochen zu werden, ganz sicher.");
    v.bereite(2, "Noch ein Satz, der lang genug ist, um für sich allein gesprochen zu werden.");
    await expect(v.hole(1, 0)).rejects.toThrow(/500/);
    expect(String(await v.hole(2, 0))).toBe("ton");
  });

  it("verkleinert den Ton, wenn es geht, und bleibt sonst beim WAV", async () => {
    vi.stubGlobal("fetch", async () => new Response("RIFFton"));
    const satz = "Ein Satz, der lang genug ist, um für sich allein gesprochen zu werden, ganz sicher.";
    const klein = new Vorleser({ url: "http://x", stimme: "de_male", verkleinere: async (wav) => Buffer.from(`mp3 aus ${wav.length}`) });
    klein.bereite(1, satz);
    expect(String(await klein.hole(1, 0))).toBe("mp3 aus 7");
    expect(tonart((await klein.hole(1, 0))!)).toBe("audio/mpeg");

    const fehler = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ohne = new Vorleser({ url: "http://x", stimme: "de_male", verkleinere: (wav) => alsMp3(wav, "/gibt/es/nicht/ffmpeg") });
    ohne.bereite(1, satz);
    ohne.bereite(2, satz);
    expect(String(await ohne.hole(1, 0))).toBe("RIFFton");
    expect(tonart((await ohne.hole(2, 0))!)).toBe("audio/wav");
    // Gewarnt wird nur einmal.
    expect(fehler).toHaveBeenCalledTimes(1);
    fehler.mockRestore();
  });
});
