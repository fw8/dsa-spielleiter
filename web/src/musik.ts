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
  /**
   * Dieses <audio> hat schon einmal gespielt. Manche Browser (Safari) lassen ein <audio> erst von selbst spielen,
   * nachdem es einmal bei einer Bedienung gestartet wurde, und zwar jedes für sich.
   */
  geht: boolean;
}

const BLENDE_S = 2.5;
let spuren: Spur[] | undefined;
let vorn = 0;
let wunsch: { stueck?: string; pegel: number } = { pegel: 0 };
/** Der Browser hat das Abspielen abgelehnt; erst eine Bedienung der Seite hilft. */
let gesperrt = false;
let meldeSperre: ((gesperrt: boolean) => void) | undefined;

const adresse = (stueck: string) => `/musik/${encodeURIComponent(stueck)}`;

function setzeSperre(an: boolean): void {
  if (gesperrt === an) return;
  gesperrt = an;
  meldeSperre?.(an);
}

/** Sagt der Bühne, wenn die Musik auf eine Bedienung wartet (dann zeigt sie den Hinweis). */
export function beiMusiksperre(melde: ((gesperrt: boolean) => void) | undefined): void {
  meldeSperre = melde;
  melde?.(gesperrt);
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
    return { el, pegel, lauf: 0, geht: false };
  });
}

function starte(spur: Spur): void {
  const lauf = spur.lauf;
  spur.el.play().then(
    () => {
      spur.geht = true;
      setzeSperre(false);
    },
    // Ein Wechsel des Stücks bricht den Start ab; das ist keine Sperre.
    (err: unknown) => lauf === spur.lauf && (err as { name?: string })?.name === "NotAllowedError" && setzeSperre(true),
  );
}

/** Blendet eine Spur ein: rasch leiser, wenn der Meister anhebt, gemächlich wieder lauter. */
function stelle(spur: Spur): void {
  const k = tonKontext();
  spur.pegel.gain.setTargetAtTime(wunsch.pegel, k.currentTime, wunsch.pegel < spur.pegel.gain.value ? 0.25 : BLENDE_S / 3);
  if (spur.el.paused) starte(spur);
}

function richte(): void {
  if (!wunsch.stueck && !spuren) return;
  spuren ??= baue();
  const k = tonKontext();
  const alt = spuren[vorn]!;
  if (alt.stueck === wunsch.stueck) {
    if (alt.stueck) stelle(alt);
    return;
  }
  const andere = spuren[1 - vorn]!;
  const ziel = wunsch.stueck;
  // Überblendet wird auf die andere Spur. Durfte die noch nie spielen, diese aber schon, bleibt es bei dieser:
  // kurz ausblenden, Stück wechseln, wieder einblenden. Sonst bliebe es nach dem Wechsel still.
  const bleibt = !!ziel && alt.geht && !andere.geht;
  const lauf = ++alt.lauf;
  alt.stueck = bleibt ? ziel : undefined;
  alt.pegel.gain.cancelScheduledValues(k.currentTime);
  alt.pegel.gain.setTargetAtTime(0, k.currentTime, bleibt ? 0.12 : BLENDE_S / 4);
  if (bleibt) {
    setTimeout(() => {
      if (lauf !== alt.lauf) return;
      alt.el.src = adresse(ziel);
      stelle(alt);
    }, 500);
    return;
  }
  setTimeout(() => lauf === alt.lauf && alt.el.pause(), BLENDE_S * 1000);
  vorn = 1 - vorn;
  andere.lauf++;
  andere.stueck = ziel;
  andere.pegel.gain.cancelScheduledValues(k.currentTime);
  andere.pegel.gain.setValueAtTime(0, k.currentTime);
  if (!ziel) return;
  andere.el.src = adresse(ziel);
  stelle(andere);
}

beiBedienung(() => {
  if (!spuren) return;
  richte();
  // Die ruhende Spur gleich mit freischalten, mit demselben Stück und ohne Ton, damit der nächste Wechsel überblenden kann.
  const spielt = spuren[vorn]!;
  const ruht = spuren[1 - vorn]!;
  if (ruht.geht || ruht.stueck || !spielt.stueck || !ruht.el.paused) return;
  const lauf = ruht.lauf;
  ruht.el.src = adresse(spielt.stueck);
  ruht.el.play().then(
    () => {
      ruht.geht = true;
      if (lauf === ruht.lauf) ruht.el.pause();
    },
    () => undefined,
  );
});

/** Spielt das Stück in Schleife (ohne Angabe: Stille) und stellt die Lautstärke, 0 bis 1. Ein Wechsel blendet über. */
export function spieleMusik(stueck: string | undefined, pegel: number): void {
  wunsch = { stueck: pegel > 0 ? stueck : undefined, pegel };
  if (!wunsch.stueck) setzeSperre(false);
  richte();
}
