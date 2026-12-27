import type { Waffe } from "../modell.js";

const mitVorzeichen = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** Werte einer Waffe in Kurzform, z. B. "1W6+4, AT −3, PA −2, kann zerbrechen". */
export function waffenwerte(w: Waffe): string {
  return [
    w.trefferpunkte,
    w.attacke && `AT ${mitVorzeichen(w.attacke)}`,
    w.parade && `PA ${mitVorzeichen(w.parade)}`,
    w.bruchfaktor && "kann zerbrechen",
    w.nurFern && "Fernkampf",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Was der Spieler liest, wenn sein Held eine Waffe bekommt. */
export const angriffshinweis = (w: Waffe) => `Damit kannst du ${w.nurFern ? "schießen" : "angreifen"}: ${waffenwerte(w)}`;

/** Ohne eigene Attacke in dieser Runde pariert ein Held mit der Waffe, die dafür am besten taugt (eigene Festlegung). */
export function besteZurParade(waffen: readonly Waffe[]): Waffe | undefined {
  return waffen.filter((w) => !w.nurFern).reduce<Waffe | undefined>((x, y) => (!x || (y.parade ?? 0) > (x.parade ?? 0) ? y : x), undefined);
}
