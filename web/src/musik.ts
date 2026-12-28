// Hintergrundmusik der Bühne. Die Stücke sind lang, deshalb laufen sie über <audio> (lädt nach und nach) und nicht
// als fertig entpackter Ton wie die Stimme. Ihr Ton geht aber durch den gemeinsamen Tonausgang (`klang.ts`): Dort
// wird überblendet und unter der Stimme leiser gedreht, denn am <audio> selbst lässt sich die Lautstärke nicht
// überall stellen (iPhone und iPad).
import { beiBedienung, tonKontext } from "./klang.js";

interface Spur {
  el: HTMLAudioElement;
  pegel: GainNode;
  stueck?: string;
  /** Zählt bei jedem Wechsel weiter, damit ein altes Ausblenden kein neues Stück anhält. */
  lauf: number;
  /** Ein <audio> darf in manchen Browsern erst von selbst spielen, wenn es einmal bei einer Bedienung gestartet wurde. */
  bedient: boolean;
}

const BLENDE_S = 2.5;
let spuren: Spur[] | undefined;
let vorn = 0;
let wunsch: { stueck?: string; pegel: number } = { pegel: 0 };
let stille: string | undefined;

/** Ein Augenblick Stille, um ein noch leeres <audio> bei der ersten Bedienung freizuschalten. */
function stilleAdresse(): string {
  if (stille) return stille;
  const n = 800;
  const d = new DataView(new ArrayBuffer(44 + n));
  const schreibe = (ab: number, text: string) => [...text].forEach((z, i) => d.setUint8(ab + i, z.charCodeAt(0)));
  schreibe(0, "RIFF");
  d.setUint32(4, 36 + n, true);
  schreibe(8, "WAVEfmt ");
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, 8000, true);
  d.setUint32(28, 8000, true);
  d.setUint16(32, 1, true);
  d.setUint16(34, 8, true);
  schreibe(36, "data");
  d.setUint32(40, n, true);
  for (let i = 0; i < n; i++) d.setUint8(44 + i, 128);
  return (stille = URL.createObjectURL(new Blob([d.buffer], { type: "audio/wav" })));
}

function baue(): Spur[] {
  const k = tonKontext();
  return [0, 1].map(() => {
    const el = new Audio();
    el.loop = true;
    el.preload = "auto";
    const pegel = k.createGain();
    pegel.gain.value = 0;
    k.createMediaElementSource(el).connect(pegel).connect(k.destination);
    return { el, pegel, lauf: 0, bedient: false };
  });
}

function richte(): void {
  if (!wunsch.stueck && !spuren) return;
  spuren ??= baue();
  const k = tonKontext();
  let spur = spuren[vorn]!;
  if (spur.stueck !== wunsch.stueck) {
    // Das alte Stück klingt aus, das neue beginnt auf der anderen Spur.
    const alt = spur;
    const lauf = ++alt.lauf;
    alt.stueck = undefined;
    alt.pegel.gain.cancelScheduledValues(k.currentTime);
    alt.pegel.gain.setTargetAtTime(0, k.currentTime, BLENDE_S / 4);
    setTimeout(() => lauf === alt.lauf && alt.el.pause(), BLENDE_S * 1000);
    vorn = 1 - vorn;
    spur = spuren[vorn]!;
    spur.lauf++;
    spur.stueck = wunsch.stueck;
    spur.pegel.gain.cancelScheduledValues(k.currentTime);
    spur.pegel.gain.setValueAtTime(0, k.currentTime);
    if (wunsch.stueck) spur.el.src = `/musik/${encodeURIComponent(wunsch.stueck)}`;
  }
  if (!spur.stueck) return;
  // Rasch leiser, wenn der Meister anhebt, gemächlich wieder lauter.
  spur.pegel.gain.setTargetAtTime(wunsch.pegel, k.currentTime, wunsch.pegel < spur.pegel.gain.value ? 0.25 : BLENDE_S / 3);
  // Ohne Freigabe lehnt der Browser ab; die nächste Bedienung versucht es wieder.
  if (spur.el.paused) spur.el.play().catch(() => undefined);
}

beiBedienung(() => {
  if (!spuren) return;
  for (const spur of spuren) {
    if (spur.bedient) continue;
    spur.bedient = true;
    if (spur.stueck) continue; // die spielende Spur startet gleich `richte`
    const lauf = spur.lauf;
    spur.el.src = stilleAdresse();
    spur.el.play().then(() => lauf === spur.lauf && spur.el.pause(), () => undefined);
  }
  richte();
});

/** Spielt das Stück in Schleife (ohne Angabe: Stille) und stellt die Lautstärke, 0 bis 1. Ein Wechsel blendet über. */
export function spieleMusik(stueck: string | undefined, pegel: number): void {
  wunsch = { stueck: pegel > 0 ? stueck : undefined, pegel };
  richte();
}
