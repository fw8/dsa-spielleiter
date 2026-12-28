import { existsSync, readFileSync } from "node:fs";
import { setzeRegelwerk, type Regelwerk } from "./regelwerk.js";
import { pruefeSymbolheld, pruefeSymbolregeln, type Symbolheld, type Symbolregeln } from "./symbolheld.js";
import { pruefeKampfregeln } from "./symbolkampf.js";
import { pruefeWuerfelsatz, type Wuerfelsatz } from "./symbolwuerfel.js";

/** Liest einen Satz Symbolwürfel aus einer lokalen JSON-Datei und prüft ihn. */
export function ladeWuerfelsatz(pfad: string): Wuerfelsatz {
  if (!existsSync(pfad)) {
    throw new Error(`Würfel fehlen: ${pfad}\nDie Würfel aus dem Regelbuch gehören nicht zum Repo. Lege die Datei nach der Vorlage beispiele/symbolregeln.beispiel.json an.`);
  }
  const daten = JSON.parse(readFileSync(pfad, "utf8")) as Wuerfelsatz;
  const fehler = pruefeWuerfelsatz(daten);
  if (fehler.length) throw new Error(`Würfel in ${pfad} sind fehlerhaft:\n${fehler.join("\n")}`);
  return daten;
}

/** Liest Regeln mit Symbolwürfeln (Würfel, Eigenschaften, Fertigkeiten) aus einer lokalen JSON-Datei und prüft sie. */
export function ladeSymbolregeln(pfad: string): Symbolregeln {
  if (!existsSync(pfad)) {
    throw new Error(`Regeldaten fehlen: ${pfad}\nDie Werte aus dem Regelbuch gehören nicht zum Repo. Lege die Datei nach der Vorlage beispiele/symbolregeln.beispiel.json an.`);
  }
  const daten = JSON.parse(readFileSync(pfad, "utf8")) as Symbolregeln;
  const fehler = [...pruefeSymbolregeln(daten), ...pruefeKampfregeln(daten)];
  if (fehler.length) throw new Error(`Regeldaten in ${pfad} sind fehlerhaft:\n${fehler.join("\n")}`);
  return daten;
}

/** Liest fertige Helden (`{ helden: [...] }`) aus einer lokalen JSON-Datei und prüft sie gegen die Regeln. */
export function ladeSymbolhelden(pfad: string, regeln: Symbolregeln): Symbolheld[] {
  if (!existsSync(pfad)) throw new Error(`Helden fehlen: ${pfad}\nVorlage: beispiele/symbolhelden.beispiel.json.`);
  const { helden } = JSON.parse(readFileSync(pfad, "utf8")) as { helden: Symbolheld[] };
  if (!Array.isArray(helden)) throw new Error(`Helden in ${pfad}: Feld "helden" fehlt.`);
  const fehler = helden.flatMap((h) => pruefeSymbolheld(regeln, h));
  const ids = helden.map((h) => h.id);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) fehler.push(`Held "${id}" kommt mehrfach vor.`);
  if (fehler.length) throw new Error(`Helden in ${pfad} sind fehlerhaft:\n${fehler.join("\n")}`);
  return helden;
}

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
