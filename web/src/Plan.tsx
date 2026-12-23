import { useMemo, useState } from "react";
import type { KartenSicht, Spielstein } from "../../src/spiel/karte.js";

const HELDENFARBEN = ["#d9a441", "#7fa6c9", "#8fbf7a", "#c58fd0", "#e0926a"];
const GEGNERFARBE = "#c8553d";

/** "Goblin 2" wird "G2", "Frob" wird "Fr". */
function kuerzel(name: string): string {
  const nummer = /(\d+)\s*$/.exec(name)?.[1];
  return nummer ? name[0]! + nummer : name.slice(0, 2);
}

function felder(raum: KartenSicht["raeume"][number]): { x: number; y: number }[] {
  const alle = new Map<string, { x: number; y: number }>();
  for (const r of raum.rechtecke) {
    for (let y = r.y; y < r.y + r.hoehe; y++) for (let x = r.x; x < r.x + r.breite; x++) alle.set(`${x},${y}`, { x, y });
  }
  return [...alle.values()];
}

/** Die Wände eines Raums: jede Feldkante, hinter der kein Feld desselben Raums liegt. */
function waende(zellen: { x: number; y: number }[]): string {
  const drin = new Set(zellen.map((f) => `${f.x},${f.y}`));
  let pfad = "";
  for (const { x, y } of zellen) {
    if (!drin.has(`${x},${y - 1}`)) pfad += `M${x - 1} ${y - 1}h1`;
    if (!drin.has(`${x},${y + 1}`)) pfad += `M${x - 1} ${y}h1`;
    if (!drin.has(`${x - 1},${y}`)) pfad += `M${x - 1} ${y - 1}v1`;
    if (!drin.has(`${x + 1},${y}`)) pfad += `M${x} ${y - 1}v1`;
  }
  return pfad;
}

/**
 * Grundriss der schon betretenen Räume mit den Spielsteinen der aktuellen Szene.
 * Mit `beweglich` lassen sich Steine versetzen: Stein antippen (bei nur einem entfällt das), dann das Zielfeld.
 */
export function Plan({
  karte,
  ausschnitt = "alles",
  eigener,
  beweglich = [],
  beiZug,
}: {
  karte: KartenSicht;
  ausschnitt?: "alles" | "szene";
  eigener?: string;
  beweglich?: string[];
  beiZug?: (id: string, x: number, y: number) => void;
}) {
  const [wahl, setWahl] = useState<string>();
  const raeume = useMemo(() => karte.raeume.map((r) => ({ ...r, zellen: felder(r) })), [karte.raeume]);
  const aktuell = raeume.find((r) => r.aktuell);
  const gewaehlt = beweglich.length === 1 ? beweglich[0] : beweglich.includes(wahl ?? "") ? wahl : undefined;

  const sichtbar = (ausschnitt === "szene" && aktuell ? [aktuell] : raeume).flatMap((r) => r.zellen);
  const rand = ausschnitt === "szene" && aktuell ? 2 : 0.4;
  const x0 = Math.min(...sichtbar.map((f) => f.x)) - 1 - rand;
  const y0 = Math.min(...sichtbar.map((f) => f.y)) - 1 - rand;
  const x1 = Math.max(...sichtbar.map((f) => f.x)) + rand;
  const y1 = Math.max(...sichtbar.map((f) => f.y)) + rand;

  const helden = karte.steine.filter((s) => s.art === "held");
  const farbe = (s: Spielstein) => (s.art === "npc" ? GEGNERFARBE : HELDENFARBEN[helden.indexOf(s) % HELDENFARBEN.length]!);

  return (
    <figure className="plan">
      <svg
        viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`}
        role="img"
        aria-label="Karte der erkundeten Räume"
      >
        {raeume.map((r) => (
          <g key={r.id} className={r.aktuell ? "plan-raum hier" : "plan-raum"}>
            <title>{r.titel}</title>
            {r.zellen.map((f) => (
              <rect
                key={`${f.x},${f.y}`}
                x={f.x - 1}
                y={f.y - 1}
                width={1}
                height={1}
                className={gewaehlt && beiZug ? "ziel" : undefined}
                onClick={gewaehlt && beiZug ? () => beiZug(gewaehlt, f.x, f.y) : undefined}
              />
            ))}
            <path d={waende(r.zellen)} className="plan-wand" />
          </g>
        ))}
        {karte.tueren.map((t) => (
          <line
            key={`${t.x1},${t.y1},${t.x2},${t.y2}`}
            x1={t.x1 + (t.x2 - t.x1) * 0.18}
            y1={t.y1 + (t.y2 - t.y1) * 0.18}
            x2={t.x2 - (t.x2 - t.x1) * 0.18}
            y2={t.y2 - (t.y2 - t.y1) * 0.18}
            className={`plan-tuer ${t.art}`}
          />
        ))}
        {karte.steine.map((s) => {
          const waehlbar = beweglich.length > 1 && beweglich.includes(s.id);
          return (
            <g
              key={s.id}
              className={["plan-stein", s.besiegt && "besiegt", s.id === eigener && "eigener", s.id === gewaehlt && beweglich.length > 1 && "gewaehlt", waehlbar && "waehlbar"].filter(Boolean).join(" ")}
              transform={`translate(${s.x - 0.5} ${s.y - 0.5})`}
              onClick={waehlbar ? () => setWahl(s.id === wahl ? undefined : s.id) : undefined}
            >
              <title>{s.name}</title>
              <circle r={0.4} fill={farbe(s)} />
              <text dominantBaseline="central">{kuerzel(s.name)}</text>
            </g>
          );
        })}
      </svg>
      {karte.steine.length > 0 && (
        <figcaption>
          {karte.steine.map((s) => (
            <span key={s.id} className={s.besiegt ? "besiegt" : undefined}>
              <i style={{ background: farbe(s) }} />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
