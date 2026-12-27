/**
 * Das Kampagnengedächtnis: was über Leute, Orte und Gruppen über ein Abenteuer hinaus gilt. Jede Zeile ist eine
 * einzelne Tatsache mit ihrer Herkunft; die Karte einer Person sind alle Zeilen über sie. Nur für den Spielleiter.
 * Was ein Held selbst erlebt hat, steht dagegen in seinen Erinnerungen.
 */
export const MERKARTEN = ["person", "ort", "gruppe", "ding"] as const;
export type Merkart = (typeof MERKARTEN)[number];

export interface Merksatz {
  id: number;
  /** Name der Person, des Orts oder der Gruppe. */
  ueber: string;
  art: Merkart;
  /** Weitere Namen, unter denen am Tisch davon die Rede ist. */
  auch?: string[];
  text: string;
  /** Zu wem die Tatsache eine Beziehung beschreibt. */
  zu?: string;
  /** Versprechen, Schuld, Drohung oder Frage, die noch aussteht. */
  offen?: boolean;
  /** Die Helden wissen es nicht. */
  geheim?: boolean;
  /** Titel des Abenteuers. */
  abenteuer: string;
  /** Durch einen neueren Satz abgelöst; bleibt nur zum Nachlesen in der Datenbank. */
  ueberholt?: boolean;
}

/** Zu häufig, um allein eine Person zu bezeichnen. */
const ALLERWELT = new Set(
  "graf gräfin baron baronin herzog herzogin fürst fürstin könig königin prinz prinzessin ritter herr herrin frau meister meisterin hauptmann wirt wirtin händler händlerin bauer bäuerin vater mutter bruder schwester großmutter großvater alte alter junge junger lord lady gasthaus wirtshaus taverne schenke burg turm dorf stadt wald berg haus rote roten schwarze schwarzen schwarzer große großen kleine kleinen über unter nach beim".split(" "),
);

const klein = (s: string) => s.toLocaleLowerCase("de");
const woerter = (s: string) => klein(s).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Name und Text als Wortfolge, damit "Ort" nicht in "sofort" steckt. */
const folge = (s: string) => ` ${woerter(s).join(" ")} `;

/** Kommt der Name im Text vor? Auch im Genitiv ("Alriks"). */
const kommtVor = (name: string, text: string): boolean => {
  const n = folge(name).trimEnd();
  return n.length > 1 && (text.includes(`${n} `) || text.includes(`${n}s `));
};

/** Die Namen aller Einträge, von denen im Text die Rede ist. `helden` sind immer dabei und zählen nicht als Stichwort. */
export function genannte(saetze: readonly Merksatz[], text: string, helden: readonly string[] = []): Set<string> {
  const t = folge(text);
  const heldenworte = new Set(helden.flatMap(woerter));
  const namen = [...new Set(saetze.map((s) => s.ueber))];
  // Ein Namensteil genügt nur, wenn er eindeutig ist: "Rabenfels", aber nicht "Graf".
  const wieOft = new Map<string, number>();
  for (const n of namen) for (const w of new Set(woerter(n))) wieOft.set(w, (wieOft.get(w) ?? 0) + 1);
  const treffer = new Set<string>();
  for (const name of namen) {
    const auch = saetze.filter((s) => s.ueber === name).flatMap((s) => s.auch ?? []);
    const teile = woerter(name).filter((w) => w.length >= 4 && wieOft.get(w) === 1 && !ALLERWELT.has(w) && !heldenworte.has(w));
    if ([name, ...auch, ...teile].some((x) => kommtVor(x, t))) treffer.add(name);
  }
  return treffer;
}

/** Alles über die genannten Namen, auch Beziehungen anderer zu ihnen. Offenes zuerst, dann das Neueste. */
export const saetzeUeber = (saetze: readonly Merksatz[], namen: ReadonlySet<string>): Merksatz[] =>
  saetze.filter((s) => namen.has(s.ueber) || (s.zu && namen.has(s.zu))).sort((a, b) => Number(!!b.offen) - Number(!!a.offen) || b.id - a.id);

export const merkzeile = (s: Merksatz): string =>
  `- Nr. ${s.id}, ${s.ueber}${s.zu ? ` zu ${s.zu}` : ""}${s.offen ? " [offen]" : ""}${s.geheim ? " [geheim, wissen die Helden nicht]" : ""}: ${s.text} (${s.abenteuer})`;
