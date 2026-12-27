import { createRequire } from "node:module";
import type { Ereignis, EreignisInhalt } from "../modell.js";
import type { Merksatz } from "./gedaechtnis.js";

// node:sqlite ist in Node 22 eingebaut. Über require geladen, weil Vite/Vitest
// den Bezeichner sonst nicht als eingebautes Modul erkennt.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

/** Was dem Spielleiter im Spiel gefehlt hat; Rohstoff für die Weiterentwicklung, nicht Teil des Spiels. */
export interface Verbesserung {
  id: number;
  zeit: string;
  /** Letztes Ereignis vor der Notiz: führt zur Stelle im Spiel. */
  ereignisId: number;
  szeneId: string;
  /** "werkzeugfehler" schreibt der Server selbst, alles andere der Spielleiter. */
  bereich: string;
  gefehlt: string;
  vorschlag?: string;
  notloesung?: string;
}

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
      CREATE TABLE IF NOT EXISTS verbesserung (
        id INTEGER PRIMARY KEY AUTOINCREMENT, zeit TEXT NOT NULL, ereignis INTEGER NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS gedaechtnis (id INTEGER PRIMARY KEY AUTOINCREMENT, ueber TEXT NOT NULL, json TEXT NOT NULL);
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

  haengeVerbesserungAn(v: Omit<Verbesserung, "id" | "zeit" | "ereignisId">): void {
    this.db
      .prepare("INSERT INTO verbesserung (zeit, ereignis, json) VALUES (?, (SELECT COALESCE(MAX(id), 0) FROM ereignis), ?)")
      .run(new Date().toISOString(), JSON.stringify(v));
  }

  verbesserungen(): Verbesserung[] {
    const zeilen = this.db.prepare("SELECT id, zeit, ereignis, json FROM verbesserung ORDER BY id").all() as {
      id: number;
      zeit: string;
      ereignis: number;
      json: string;
    }[];
    return zeilen.map((z) => ({ id: z.id, zeit: z.zeit, ereignisId: z.ereignis, ...JSON.parse(z.json) }) as Verbesserung);
  }

  /** Das Kampagnengedächtnis in der Reihenfolge, in der es entstand; ohne Überholtes. */
  gedaechtnis(): Merksatz[] {
    const zeilen = this.db.prepare("SELECT id, json FROM gedaechtnis ORDER BY id").all() as { id: number; json: string }[];
    return zeilen.map((z) => ({ ...(JSON.parse(z.json) as Omit<Merksatz, "id">), id: z.id })).filter((s) => !s.ueberholt);
  }

  merke({ ...satz }: Omit<Merksatz, "id">): number {
    return Number(this.db.prepare("INSERT INTO gedaechtnis (ueber, json) VALUES (?, ?)").run(satz.ueber, JSON.stringify(satz)).lastInsertRowid);
  }

  /** Der Satz gilt nicht mehr. Er bleibt in der Datei, taucht im Spiel aber nicht mehr auf. */
  verwerfe(id: number): void {
    this.db.prepare("UPDATE gedaechtnis SET json = json_set(json, '$.ueberholt', json('true')) WHERE id = ?").run(id);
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
