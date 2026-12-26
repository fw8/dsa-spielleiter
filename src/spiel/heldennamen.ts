import type { Heldentyp } from "../modell.js";

/** Frei erfundene Namensteile je Heldentyp: Vornamen und Beinamen, beliebig kombinierbar. */
const NAMENSTEILE: Record<Heldentyp, { vornamen: string[]; beinamen: string[] }> = {
  abenteurer: {
    vornamen: ["Jorun", "Tamlin", "Wenka", "Oswin", "Rikta", "Henno", "Lioba", "Falko", "Mirte", "Borwin", "Selma", "Till"],
    beinamen: ["Wegwarte", "Krummstiefel", "Siebenmeil", "vom Fährhaus", "Habenichts", "Windfang", "Distelbart", "aus dem Moor", "Kupferknopf", "Leichtfuß"],
  },
  krieger: {
    vornamen: ["Hartwin", "Gerlind", "Brandolf", "Irmhild", "Wolfram", "Sigrun", "Ekkard", "Thyra", "Volkmar", "Runhild", "Gernot", "Adelgund"],
    beinamen: ["Eisenfaust", "von Hohenwacht", "Schildbruch", "Sturmhand", "vom Rabenfels", "Klingentreu", "Narbenstirn", "von der Grenzmark", "Löwenmut", "Stahlherz"],
  },
  zwerg: {
    vornamen: ["Borgrim", "Dwalda", "Torgasch", "Hildrun", "Grombert", "Brokka", "Umbrik", "Fargrida", "Koldrin", "Rumila", "Dorrik", "Gundrakka"],
    beinamen: ["Steinbeißer", "Tiefschacht", "Funkenschlag", "Graubart", "Erzfinder", "Hammerklang", "Kesselbauch", "Doppelkinn", "Felsenfest", "Glutauge"],
  },
  elf: {
    vornamen: ["Lirelle", "Saelin", "Ithiriel", "Faelan", "Mirlinde", "Aelwen", "Taurion", "Nivienne", "Silvaris", "Elunis", "Yalorin", "Sirienne"],
    beinamen: ["Morgentau", "Silberblatt", "Nebellied", "Sternenquell", "Weidenflüstern", "Abendwind", "Mondschatten", "Farnlicht", "Lerchenruf", "Regentanz"],
  },
  magier: {
    vornamen: ["Aurelius", "Theodora", "Balthasar", "Ottilia", "Severin", "Philomena", "Cassian", "Eudokia", "Melchior", "Valeria", "Erasmus", "Lucinda"],
    beinamen: ["Tintenfass", "Lichterkreis", "Sternguck", "vom Hohen Turm", "Rußfinger", "Siebensiegel", "Pergamentius", "Nachtkerze", "von Runenstein", "Funkelblick"],
  },
};

/** Schlägt einen Namen vor, der zum Heldentyp passt und sich vom bisherigen unterscheidet. */
export function schlageNamenVor(typ: Heldentyp, bisher = "", zufall: () => number = Math.random): string {
  const { vornamen, beinamen } = NAMENSTEILE[typ];
  const alle = vornamen.flatMap((v) => beinamen.map((b) => `${v} ${b}`)).filter((n) => n !== bisher);
  return alle[Math.floor(zufall() * alle.length)]!;
}
