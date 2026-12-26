/**
 * Kleine Rechenformeln für Regeldaten, z. B. "min(wurf + stufe, asp)" oder "wurf > ziel_mk".
 * So stehen die Zahlen der Vorlage in der lokalen Datei und nicht im Code. Kein `eval`:
 * erlaubt sind Zahlen, bekannte Namen, + - * /, Klammern, min/max und ein Vergleich.
 */
type Werte = Record<string, number | undefined>;

export function rechne(formel: string, werte: Werte): number {
  const teile = formel.match(/\d+(?:\.\d+)?|[a-z_]+|<=|>=|[-+*/()<>,]|\S/gi) ?? [];
  let i = 0;
  const fehler = (was: string) => new Error(`Formel "${formel}": ${was}`);
  const erwarte = (t: string) => {
    if (teile[i++] !== t) throw fehler(`"${t}" fehlt`);
  };

  const wert = (): number => {
    const t = teile[i++];
    if (t === undefined) throw fehler("bricht ab");
    if (/^\d/.test(t)) return Number(t);
    if (t === "-") return -wert();
    if (t === "(") {
      const x = summe();
      erwarte(")");
      return x;
    }
    if (t === "min" || t === "max") {
      erwarte("(");
      const liste = [summe()];
      while (teile[i] === ",") {
        i++;
        liste.push(summe());
      }
      erwarte(")");
      return Math[t](...liste);
    }
    const x = Object.hasOwn(werte, t) ? werte[t] : undefined;
    if (x === undefined) throw fehler(`"${t}" ist unbekannt`);
    return x;
  };
  const produkt = (): number => {
    let x = wert();
    while (teile[i] === "*" || teile[i] === "/") x = teile[i++] === "*" ? x * wert() : x / wert();
    return x;
  };
  const summe = (): number => {
    let x = produkt();
    while (teile[i] === "+" || teile[i] === "-") x = teile[i++] === "+" ? x + produkt() : x - produkt();
    return x;
  };

  let ergebnis = summe();
  const v = teile[i];
  if (v === "<" || v === ">" || v === "<=" || v === ">=") {
    i++;
    const rechts = summe();
    ergebnis = Number(v === "<" ? ergebnis < rechts : v === ">" ? ergebnis > rechts : v === "<=" ? ergebnis <= rechts : ergebnis >= rechts);
  }
  if (i < teile.length) throw fehler(`"${teile[i]}" passt nicht`);
  return ergebnis;
}
