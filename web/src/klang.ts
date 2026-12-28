// Würfelgeräusch ohne Tondatei: kurze, verrauschte Klacker, die schneller und leiser werden.
let kontext: AudioContext | undefined;

/** Browser geben Ton erst nach einer Bedienung frei; der erste Tipp auf der Seite reicht. */
export function gibTonFrei(): void {
  kontext ??= new AudioContext();
  // Nicht nur "suspended": iPhone und iPad melden nach einem Anruf oder Sperren "interrupted".
  if (kontext.state !== "running" && kontext.state !== "closed") kontext.resume().catch(() => undefined);
}
const mitBedienung: (() => void)[] = [];
/** Ruft `tu` bei jeder Bedienung der Seite, noch im Ereignis selbst: Nur dort lässt sich gesperrter Ton starten. */
export function beiBedienung(tu: () => void): void {
  mitBedienung.push(tu);
}
// Nicht jeder Browser wertet jedes dieser Ereignisse als Bedienung (Safari etwa erst das Loslassen).
if (typeof window !== "undefined") {
  const bedient = () => {
    gibTonFrei();
    for (const tu of mitBedienung) tu();
  };
  for (const art of ["pointerdown", "pointerup", "click", "keydown"]) window.addEventListener(art, bedient, { passive: true });
}

/** Der gemeinsame Tonausgang der Seite, auch für das Vorlesen. Läuft er einmal, bleibt er frei. */
export function tonKontext(): AudioContext {
  kontext ??= new AudioContext();
  return kontext;
}

export function wuerfelklang(): void {
  const k = kontext;
  if (!k) return; // noch nie bedient: der Browser ließe den Ton ohnehin nicht zu
  // Direkt nach dem ersten Tipp läuft die Freigabe noch; dann kurz darauf warten.
  if (k.state !== "running") return void k.resume().then(() => k.state === "running" && spiele(k), () => undefined);
  spiele(k);
}

function spiele(k: AudioContext): void {
  const klacker = 7 + Math.floor(Math.random() * 4);
  let t = k.currentTime + 0.02;
  for (let i = 0; i < klacker; i++) {
    const dauer = 0.03 + Math.random() * 0.03;
    const puffer = k.createBuffer(1, Math.ceil(k.sampleRate * dauer), k.sampleRate);
    const daten = puffer.getChannelData(0);
    for (let n = 0; n < daten.length; n++) daten[n] = (Math.random() * 2 - 1) * (1 - n / daten.length) ** 2;
    const quelle = k.createBufferSource();
    quelle.buffer = puffer;
    const filter = k.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1400 + Math.random() * 2600;
    filter.Q.value = 1.5;
    const pegel = k.createGain();
    pegel.gain.value = 0.9 * (1 - i / (klacker + 2));
    quelle.connect(filter).connect(pegel).connect(k.destination);
    quelle.start(t);
    // Die Würfel kommen zur Ruhe: die Abstände werden erst kürzer, dann länger.
    t += 0.05 + Math.random() * 0.06 + (i > klacker - 4 ? 0.05 * (i - klacker + 4) : 0);
  }
}
