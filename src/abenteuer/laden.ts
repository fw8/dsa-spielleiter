import { readFileSync } from "node:fs";
import type { Abenteuer } from "../modell.js";
import { parseWurf } from "../regeln/wuerfel.js";

/**
 * Lädt ein aufbereitetes Abenteuer. Die Dateien liegen wegen des Urheberrechts
 * in `material/aufbereitet/` und sind nicht Teil des Repos.
 */
export function ladeAbenteuer(pfad: string): Abenteuer {
  const abenteuer = JSON.parse(readFileSync(pfad, "utf8")) as Abenteuer;
  const fehler = pruefeAbenteuer(abenteuer);
  if (fehler.length) throw new Error(`Abenteuer fehlerhaft:\n- ${fehler.join("\n- ")}`);
  return abenteuer;
}

/** Prüft Verweise und Würfelnotationen; liefert eine Liste der Fehler. */
export function pruefeAbenteuer(a: Abenteuer): string[] {
  const fehler: string[] = [];
  const szenen = new Set<string>();
  for (const s of a.szenen) {
    if (szenen.has(s.id)) fehler.push(`Szene doppelt: ${s.id}`);
    szenen.add(s.id);
  }
  const npcs = new Set<string>();
  for (const n of a.npcs) {
    if (npcs.has(n.id)) fehler.push(`NPC doppelt: ${n.id}`);
    npcs.add(n.id);
    if (n.werte) {
      try {
        parseWurf(n.werte.trefferpunkte);
      } catch {
        fehler.push(`NPC ${n.id}: ungültige Trefferpunkte "${n.werte.trefferpunkte}"`);
      }
      const { attacken, angriffe = [] } = n.werte;
      if (attacken !== undefined && !(Number.isInteger(attacken) && attacken >= 1)) fehler.push(`NPC ${n.id}: attacken muss eine ganze Zahl ab 1 sein`);
      if (new Set(angriffe.map((x) => x.name)).size < angriffe.length) fehler.push(`NPC ${n.id}: Angriffsart doppelt`);
      for (const x of angriffe) {
        try {
          if (!/^[^,:>]+$/.test(x.name)) throw new Error();
          parseWurf(x.trefferpunkte);
        } catch {
          fehler.push(`NPC ${n.id}: ungültige Angriffsart "${x.name}" (${x.trefferpunkte})`);
        }
      }
    }
  }
  const waffen = new Set<string>();
  for (const w of a.waffen ?? []) {
    if (!w.name?.trim()) fehler.push("Waffe ohne Namen");
    if (waffen.has(w.name)) fehler.push(`Waffe doppelt: ${w.name}`);
    waffen.add(w.name);
    try {
      parseWurf(w.trefferpunkte);
    } catch {
      fehler.push(`Waffe ${w.name}: ungültige Trefferpunkte "${w.trefferpunkte}"`);
    }
    for (const feld of ["attacke", "parade"] as const) {
      if (w[feld] !== undefined && !Number.isInteger(w[feld])) fehler.push(`Waffe ${w.name}: ${feld} muss eine ganze Zahl sein`);
    }
    if (w.bruchfaktor !== undefined && !(Number.isInteger(w.bruchfaktor) && w.bruchfaktor >= 2 && w.bruchfaktor <= 12)) {
      fehler.push(`Waffe ${w.name}: Bruchfaktor muss zwischen 2 und 12 liegen (2W6)`);
    }
  }
  const zettel = new Set<string>();
  if (a.nachtruhe) {
    const { ungestoert, gestoert } = a.nachtruhe;
    if (![ungestoert, gestoert].every((n) => Number.isInteger(n) && n >= 0) || gestoert > ungestoert) {
      fehler.push("nachtruhe braucht ganze Zahlen ungestoert und gestoert, gestoert nicht größer als ungestoert");
    }
  }
  for (const z of a.handzettel ?? []) {
    if (!/^[\w-]+$/.test(z.id)) fehler.push(`Handzettel: ungültige ID "${z.id}"`);
    if (zettel.has(z.id)) fehler.push(`Handzettel doppelt: ${z.id}`);
    zettel.add(z.id);
    if (!z.beschreibung?.trim()) fehler.push(`Handzettel ${z.id}: Beschreibung fehlt, er muss auch ohne Bild verständlich sein`);
  }
  const { abenteuerpunkteJeHeld: jeHeld, abenteuerpunkteGruppe: gruppe } = a.abschluss;
  if ((jeHeld === undefined) === (gruppe === undefined)) fehler.push("Abschluss: genau eines von abenteuerpunkteJeHeld und abenteuerpunkteGruppe angeben");
  if (gruppe && !Object.keys(gruppe).length) fehler.push("Abschluss: abenteuerpunkteGruppe ist leer");
  for (const [id, punkte] of Object.entries(gruppe ?? {})) {
    if (!szenen.has(id)) fehler.push(`Abschluss: unbekannte Szene ${id}`);
    if (!(Number.isInteger(punkte) && punkte >= 0)) fehler.push(`Abschluss: ungültige Abenteuerpunkte für ${id}`);
  }
  if (!szenen.has(a.startSzeneId)) fehler.push(`Startszene fehlt: ${a.startSzeneId}`);
  for (const s of a.szenen) {
    for (const g of s.ausgaenge) {
      if (!szenen.has(g.nach)) fehler.push(`Szene ${s.id}: Ausgang nach unbekannter Szene ${g.nach}`);
    }
    for (const n of s.npcs) {
      if (!npcs.has(n.vorlageId)) fehler.push(`Szene ${s.id}: unbekannter NPC ${n.vorlageId}`);
    }
  }
  // Jeder Ausgang braucht einen Rückweg, sonst sitzen die Helden fest.
  for (const s of a.szenen) {
    for (const g of s.ausgaenge) {
      const ziel = a.szenen.find((x) => x.id === g.nach);
      if (ziel && !ziel.ausgaenge.some((r) => r.nach === s.id)) {
        fehler.push(`Kein Rückweg von ${g.nach} nach ${s.id}`);
      }
    }
  }
  const erreichbar = new Set<string>([a.startSzeneId]);
  const offen = [a.startSzeneId];
  while (offen.length) {
    const id = offen.pop();
    const s = a.szenen.find((x) => x.id === id);
    for (const g of s?.ausgaenge ?? []) {
      if (!erreichbar.has(g.nach)) {
        erreichbar.add(g.nach);
        offen.push(g.nach);
      }
    }
  }
  for (const id of szenen) if (!erreichbar.has(id)) fehler.push(`Szene nicht erreichbar: ${id}`);
  return fehler;
}

/**
 * Was der Spielleiter den Spielern über eine Szene sagen darf: nie die
 * Meisterinformationen, keine verborgenen Ausgänge, keine Schätze.
 */
export function spielersicht(a: Abenteuer, szeneId: string, entdeckt: ReadonlySet<string> = new Set()) {
  const s = a.szenen.find((x) => x.id === szeneId);
  if (!s) throw new Error(`Unbekannte Szene: ${szeneId}`);
  return {
    id: s.id,
    titel: s.titel,
    vorlesetext: s.vorlesetext,
    allgemein: s.allgemein,
    speziell: s.speziell,
    ausgaenge: s.ausgaenge
      .filter((g) => !g.verborgen || entdeckt.has(`${s.id}>${g.nach}`))
      .map(({ nach, beschreibung, art }) => ({ nach, beschreibung, art })),
  };
}
