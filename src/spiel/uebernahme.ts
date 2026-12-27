import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Erinnerung, Figur } from "../modell.js";
import { zustand } from "../regeln/helden.js";
import { MERKARTEN, type Merksatz } from "./gedaechtnis.js";
import { Speicher } from "./speicher.js";
import type { Spiel, Spieler } from "./spiel.js";

export interface AlteGruppe {
  /** Lebens- und Astralenergie sind erst nach dem Abschluss wieder voll. */
  abgeschlossen: boolean;
  helden: { spieler: string; figur: Figur }[];
  /** Was die Kampagne über Leute und Orte festgehalten hat. */
  gedaechtnis: Omit<Merksatz, "id">[];
}

/** Von Hand Nachgetragenes für das Gedächtnis: `<name>.gedaechtnis.json`, eine Liste von Merksätzen. */
function nachgetragenesGedaechtnis(spielstand: string): Omit<Merksatz, "id">[] {
  const datei = spielstand.replace(/\.sqlite$/, "") + ".gedaechtnis.json";
  if (!existsSync(datei)) return [];
  const inhalt = JSON.parse(readFileSync(datei, "utf8")) as Omit<Merksatz, "id">[];
  if (!Array.isArray(inhalt)) throw new Error(`${datei}: Erwartet wird eine Liste.`);
  inhalt.forEach((s, i) => {
    if ([s?.ueber, s?.text, s?.abenteuer].some((x) => typeof x !== "string" || !x.trim()) || !MERKARTEN.includes(s.art)) {
      throw new Error(`${datei}: Eintrag ${i + 1} braucht ueber, text, abenteuer und art (${MERKARTEN.join(", ")}).`);
    }
  });
  return inhalt;
}

/**
 * Erinnerungen, die von Hand neben dem Spielstand liegen: `<name>.erinnerungen.json`, je Heldenname eine Liste.
 * Gedacht für Spiele von vor den Erinnerungen und zum Nachtragen.
 */
function nachgetragen(spielstand: string, helden: Figur[]): Record<string, Erinnerung[]> {
  const datei = spielstand.replace(/\.sqlite$/, "") + ".erinnerungen.json";
  if (!existsSync(datei)) return {};
  const inhalt = JSON.parse(readFileSync(datei, "utf8")) as Record<string, Erinnerung[]>;
  for (const [name, liste] of Object.entries(inhalt)) {
    if (!helden.some((f) => f.name === name)) throw new Error(`${datei}: Einen Helden namens ${name} gibt es in diesem Spielstand nicht.`);
    if (!Array.isArray(liste) || liste.some((e) => typeof e?.text !== "string" || typeof e.abenteuer !== "string")) {
      throw new Error(`${datei}: Bei ${name} braucht jede Erinnerung text und abenteuer.`);
    }
  }
  return inhalt;
}

/** Die Gruppe eines Spielstands samt Erinnerungen. Gelesen wird aus einer Kopie, die Datei selbst wird nicht geöffnet. */
export function gruppeAus(spielstand: string): AlteGruppe {
  if (!existsSync(spielstand)) throw new Error(`Den Spielstand ${spielstand} gibt es nicht.`);
  const ordner = mkdtempSync(join(tmpdir(), "helden-"));
  try {
    const kopie = join(ordner, "kopie.sqlite");
    copyFileSync(spielstand, kopie);
    const speicher = new Speicher(kopie);
    const stand = speicher.lies<{ phase: string; spieler: Spieler[]; figuren: Figur[] }>("stand");
    if (!stand?.figuren.length) throw new Error(`Im Spielstand ${spielstand} gibt es keine Helden.`);
    const dazu = nachgetragen(spielstand, stand.figuren);
    for (const f of stand.figuren) {
      if (dazu[f.name]?.length) f.erinnerungen = [...dazu[f.name]!, ...(f.erinnerungen ?? [])];
    }
    return {
      abgeschlossen: stand.phase === "beendet",
      gedaechtnis: [...nachgetragenesGedaechtnis(spielstand), ...speicher.gedaechtnis()],
      helden: stand.figuren.map((figur) => ({ figur, spieler: stand.spieler.find((s) => s.id === figur.spielerId)?.name ?? figur.name })),
    };
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

/** Setzt die Überlebenden eines abgeschlossenen Abenteuers samt ihren Spielern in ein neues Spiel. Liefert die Namen der Helden. */
export function uebernimmGruppe(spiel: Spiel, gruppe: AlteGruppe): string[] {
  if (!gruppe.abgeschlossen) throw new Error("Das frühere Abenteuer ist noch nicht abgeschlossen, seine Helden lassen sich erst danach übernehmen.");
  const lebende = gruppe.helden.filter((h) => zustand(h.figur.lebensenergie.aktuell) !== "tot");
  if (!lebende.length) throw new Error("Von der früheren Gruppe lebt niemand mehr.");
  spiel.gedaechtnisUebernehmen(gruppe.gedaechtnis);
  return lebende.map((h) => spiel.heldUebernehmen(spiel.spielerAnlegen(h.spieler).id, h.figur).name);
}
