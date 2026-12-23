import { createRequire } from "node:module";
import type { Ereignis, EreignisInhalt } from "../modell.js";

// node:sqlite ist in Node 22 eingebaut. Über require geladen, weil Vite/Vitest
// den Bezeichner sonst nicht als eingebautes Modul erkennt.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

/**
 * Ablage in SQLite: der Spielstand als ein JSON-Dokument, dazu zwei
 * fortlaufende Protokolle (Ereignisse für die Spieler, Verlauf für das LLM).
 */
export class Speicher {
  private db: InstanceType<typeof DatabaseSync>;

  constructor(pfad = ":memory:") {
    this.db = new DatabaseSync(pfad);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS dokument (schluessel TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ereignis (
        id INTEGER PRIMARY KEY AUTOINCREMENT, zeit TEXT NOT NULL, sichtbar TEXT NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS verlauf (id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL);
    `);
  }

  lies<T>(schluessel: string): T | undefined {
    const zeile = this.db.prepare("SELECT json FROM dokument WHERE schluessel = ?").get(schluessel) as
      | { json: string }
      | undefined;
    return zeile ? (JSON.parse(zeile.json) as T) : undefined;
  }

  schreibe(schluessel: string, wert: unknown): void {
    this.db
      .prepare("INSERT INTO dokument (schluessel, json) VALUES (?, ?) ON CONFLICT(schluessel) DO UPDATE SET json = excluded.json")
      .run(schluessel, JSON.stringify(wert));
  }

  haengeEreignisAn(sichtbarFuer: Ereignis["sichtbarFuer"], inhalt: EreignisInhalt): Ereignis {
    const zeit = new Date().toISOString();
    const r = this.db
      .prepare("INSERT INTO ereignis (zeit, sichtbar, json) VALUES (?, ?, ?)")
      .run(zeit, JSON.stringify(sichtbarFuer), JSON.stringify(inhalt));
    return { id: Number(r.lastInsertRowid), zeit, sichtbarFuer, ...inhalt };
  }

  ereignisse(): Ereignis[] {
    const zeilen = this.db.prepare("SELECT id, zeit, sichtbar, json FROM ereignis ORDER BY id").all() as {
      id: number;
      zeit: string;
      sichtbar: string;
      json: string;
    }[];
    return zeilen.map((z) => ({
      id: z.id,
      zeit: z.zeit,
      sichtbarFuer: JSON.parse(z.sichtbar) as Ereignis["sichtbarFuer"],
      ...(JSON.parse(z.json) as EreignisInhalt),
    }));
  }

  /** Gesprächsverlauf mit dem LLM; wird nur angehängt, nie umgeschrieben. */
  verlauf<T>(): T[] {
    const zeilen = this.db.prepare("SELECT json FROM verlauf ORDER BY id").all() as { json: string }[];
    return zeilen.map((z) => JSON.parse(z.json) as T);
  }

  haengeVerlaufAn(nachricht: unknown): void {
    this.db.prepare("INSERT INTO verlauf (json) VALUES (?)").run(JSON.stringify(nachricht));
  }
}
