import { existsSync, readFileSync } from "node:fs";
import { setzeRegelwerk, type Regelwerk } from "./regelwerk.js";

/** Liest die Regeldaten aus einer lokalen JSON-Datei und macht sie dem Spiel bekannt. */
export function ladeRegelwerk(pfad: string): Regelwerk {
  if (!existsSync(pfad)) {
    throw new Error(
      `Regeldaten fehlen: ${pfad}\nDie Werte aus dem Regelbuch gehören nicht zum Repo. Lege die Datei nach der Vorlage beispiele/regelwerk.beispiel.json an (siehe README) oder setze DSA_REGELWERK.`,
    );
  }
  const daten = JSON.parse(readFileSync(pfad, "utf8")) as Regelwerk;
  setzeRegelwerk(daten);
  return daten;
}
