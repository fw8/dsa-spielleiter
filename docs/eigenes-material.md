# Eigenes Material aufbereiten

Der Spielleiter arbeitet mit zwei Dateien, die nicht zum Repo gehören, weil ihr Inhalt aus
urheberrechtlich geschützten Büchern stammt:

| Datei | Inhalt |
| --- | --- |
| `material/aufbereitet/regelwerk.json` | Waffen, Rüstungen, Startwerte der Heldentypen, Zauber |
| `material/aufbereitet/<abenteuer>.json` | ein Abenteuer: Szenen, Figuren, Meisterwissen, Grundriss |

Diese Seite beschreibt, wie sie aus einem Regelbuch und einem Abenteuerheft entstehen. So ist
auch das erste Abenteuer dieser Runde entstanden: aus Handy-Scans der Buchseiten.

## Der Weg in Kürze

1. Vorlage als PDF oder Bilder nach `material/` legen (der Ordner ist in `.gitignore`).
2. Mit einem Sprachmodell, das Bilder lesen kann, Seite für Seite in das Datenformat übertragen.
   Im Repo liegen dafür zwei Befehle für [Claude Code](https://claude.com/claude-code):
   ```
   /regelwerk-aufbereiten material/regelwerk/mein-regelbuch.pdf
   /abenteuer-aufbereiten material/abenteuer/mein-abenteuer.pdf
   ```
3. Prüfen: `pnpm pruefe material/aufbereitet/<datei>.json`
4. Selbst gegenlesen, vor allem Zahlen und Geheimnisse.
5. Starten: `pnpm spiel <name> --abenteuer <datei>`, weiterspielen mit `pnpm spiel <name>`

Ein Umwandlungsprogramm gibt es nicht. Das Lesen und Einordnen der Seiten ist Verständnisarbeit:
Was ist auf den ersten Blick sichtbar, was ein Geheimnis, wo widerspricht sich die Vorlage?
Das geht mit einem Sprachmodell oder von Hand, aber nicht mit einem festen Skript.

## Womit die Vorlage gelesen wurde

- **Scans ohne Textebene:** Die Seiten wurden als Bilder gelesen, nicht per Texterkennung. Claude
  Code öffnet PDFs seitenweise (in Paketen von etwa zehn Seiten). Gut ausgeleuchtete Handyfotos
  genügen; schräge oder abgeschnittene Seiten vorher neu aufnehmen.
- **PDFs mit Textebene:** gehen genauso. Tabellen und Pläne trotzdem als Bild ansehen, weil die
  Textebene Spalten oft durcheinanderbringt.
- **Fehlende Teile:** Im ersten Abenteuer fehlte der Grundrissplan in den Scans. Die Lage der Räume
  wurde von einem Foto des Plans abgelesen und mit den Maßen im Text abgeglichen. Herkunft und
  Genauigkeit stehen in der Datei, damit später klar ist, worauf sich die Karte stützt.

## Grundsätze

- **Nichts ergänzen.** In die Dateien kommt nur, was in der Vorlage steht. Sprachmodelle kennen
  viele Regelwerke ungefähr und füllen Lücken gern aus dem Gedächtnis, oft mit Werten einer
  anderen Ausgabe. Deshalb gilt: Jeder Wert stammt von einer gelesenen Seite.
- **Lücken aufschreiben.** Was fehlt oder sich widerspricht, kommt ins Feld `luecken` des
  Abenteuers. Der Spielleiter entscheidet dann im Spiel, statt dass die Aufbereitung rät.
- **Geheimes getrennt halten.** An die Handys der Spieler geht nur, was in den offenen Feldern
  steht. Alles andere sieht allein der Spielleiter.
- **Material bleibt lokal.** Vorlagen, aufbereitete Dateien und Spielstände liegen unter
  `material/` oder sind ignoriert. Nichts davon gehört in Commits, Issues oder Pull Requests.

## Ein Abenteuer aufbereiten

Das Format heißt `Abenteuer` und steht in `src/modell.ts`. Ein vollständiges, frei erfundenes
Beispiel ist `beispiele/abenteuer.beispiel.json`.

### Szenen

Eine Szene ist jeder Ort, den die Helden betreten können: ein Raum, ein Gang, eine Straße.

| Feld | Wer sieht es | Inhalt |
| --- | --- | --- |
| `titel` | alle | Name des Ortes, ohne etwas zu verraten |
| `vorlesetext` | alle | nur, wenn die Vorlage einen Text zum Vorlesen vorgibt |
| `allgemein` | alle | was man beim Eintreten sieht: Größe, Türen |
| `speziell` | alle | was man bei genauem Hinsehen bemerkt |
| `meister` | nur Spielleiter | Geheimnisse, Fallen, Regieanweisungen |
| `schaetze` | nur Spielleiter | Fundstücke mit Wert und Wirkung |
| `npcs` | nur Spielleiter | wer sich hier aufhält, mit Anzahl und optionaler `bedingung` |
| `ausgaenge` | siehe unten | wohin es von hier weitergeht |
| `plan` | alle, sobald betreten | Lage auf dem Grundriss (optional) |

### Ausgänge

Jeder Ausgang nennt das Ziel (`nach`), eine `beschreibung` aus Sicht der Helden und eine `art`
(`tuer`, `vorhang`, `falltuer`, `geheimtuer`, `treppe`, `leiter`, `offen`).

- Ausgänge stehen in beiden Richtungen. Die Prüfung meldet fehlende Rückwege.
- `"verborgen": true` hält einen Ausgang vor den Spielern zurück, bis der Spielleiter ihn als
  entdeckt meldet. Die Beschreibung darf dann ruhig deutlich sein.
- `hinweis` (Schloss, Zauber, Bedingung) sieht nur der Spielleiter.

### Figuren

Je Figur eine Vorlage in `npcs` mit `name`, `beschreibung`, `verhalten` und `wissen`.

- `werte` (Mut, Attacke, Parade, Rüstungsschutz, Lebensenergie, Trefferpunkte, Monsterklasse)
  nur, wenn die Vorlage sie nennt. Ohne Werte kann die Figur nicht kämpfen; der Spielleiter
  erfindet keine. Greift ein Gegner je Kampfrunde mehrmals an, steht die Zahl in `attacken`. Hat er verschiedene
  Angriffsarten mit eigenen Trefferpunkten, stehen sie in `angriffe` (`name`, `trefferpunkte`).
- Tritt eine Figur in mehreren Szenen auf, geht sie mit, wenn sie `einmalig` ist. Ohne Angabe gilt das
  für alle Figuren ohne `werte`.
- Verrät der wahre Name etwas, steht in `name` die harmlose Bezeichnung ("Der Fremde") und die
  Auflösung in `wissen`.

### Grundriss und Karte

`plan` ist freiwillig. Ohne ihn wird der Ort nur erzählt, mit ihm erscheint er auf der Karte.

- Ein Feld ist ein Meter. `x` ist die Spalte ab 1, `y` die Zeile ab 1, Norden ist oben.
- Jede Szene besteht aus einem oder mehreren Rechtecken (`x`, `y`, `breite`, `hoehe`); ein Gang
  mit Knick sind zwei Rechtecke.
- Türen werden nicht eingetragen. Die Karte zeichnet sie dort, wo zwei verbundene Szenen
  aneinanderstoßen.
- Im Feld `plan` des Abenteuers stehen Quelle, Raster und Genauigkeit.
- `pnpm pruefe` listet die Felder jeder Szene (etwa `K7-M9`), das hilft beim Abgleich mit dem Plan.

### Rahmen

`hintergrund` darf erzählt werden, `meisterwissen` ist die Wahrheit hinter dem Abenteuer.
`waffen` (optional) sammelt die Waffen des Abenteuers, die nicht in der Waffenliste stehen oder davon abweichen:
`name`, `trefferpunkte`, dazu bei Bedarf `attacke` und `parade` (Zuschlag, negativ ist ein Abzug) und `bruchfaktor`.
Nur was in einer der beiden Listen steht, kann ein Held im Kampf führen. Der Name steht auf dem Heldenbogen.

`nachtruhe` (optional), nur wenn die Vorlage Erholung über Nacht vorsieht: Lebenspunkte je Nacht, `ungestoert` und `gestoert`.

`handzettel` (optional) sammelt, was die Spieler selbst ansehen sollen, etwa Briefe oder Zeichnungen: `id`, `titel`,
`beschreibung` (für die Spieler, muss ohne Bild genügen) und `wann` (nur für den Spielleiter). Ein Bild dazu liegt als
`zettel-<id>.png` im Bilderordner.

`abschluss` nennt Bedingung, Belohnung und die Abenteuerpunkte: entweder `abenteuerpunkteJeHeld` oder, wenn das Heft eine Summe
für die Gruppe nennt, `abenteuerpunkteGruppe` mit den Punkten je Schlussszene (`{ "szenen-id": 160 }`). Die Summe teilt der
Server unter den Überlebenden auf. `luecken` sammelt alles Unklare.

### Prüfen

`pnpm pruefe <datei>` findet Verweise auf unbekannte Szenen und Figuren, fehlende Rückwege,
unerreichbare Szenen und kaputte Würfelangaben. Es findet nicht, ob eine Zahl falsch abgeschrieben
ist oder ein Geheimnis im falschen Feld steht. Dafür hilft nur Gegenlesen: jede Zahl einzeln, und
die offenen Felder einmal mit den Augen eines Spielers.

Ein neues Abenteuer braucht einen eigenen Spielstand, der alte gehört zum vorigen. `pnpm spiel` legt ihn an.

## Regeldaten aufbereiten

Das Format heißt `Regelwerk` und steht in `src/regeln/regelwerk.ts`, das erfundene Beispiel ist
`beispiele/regelwerk.beispiel.json`.

| Feld | Inhalt |
| --- | --- |
| `waffen` | Name, Trefferpunkte als Würfelangabe (`1W6+2`), Preis |
| `ruestungen` | Name, Rüstungsschutz, Preis, optional nur für Krieger; `mitgebracht: true` bei der Kleidung, die jeder Held kostenlos hat |
| `schild` | Name, Bonus auf den Rüstungsschutz, Preis |
| `heldentypen` | je Typ Voraussetzungen, Startwerte, Grenzen für Rüstung und Waffe, Startwaffe |
| `zauber` | Formel, Wirkung, Kosten, Reichweite, Dauer als Text, dazu unter `regel` die Auswertung durch den Server |
| `fernwaffen` | Wahlweise: Schuss- und Wurfwaffen mit Munition, Ladezeit und Zuschlägen je Entfernung und Zielgröße (`FernwaffenDaten` in `src/regeln/regelwerk.ts`) |
| `gewichte` | Wahlweise: Gewicht je Bezeichnung in Unzen, für Waffen, Rüstungen und alles andere. Ohne die Liste wiegt nur, was der Spielleiter angibt |

Preise bleiben in der Einheit der Vorlage. Nur Silbertaler zieht der Server selbst ab.

### Was sich ergänzen lässt und was nicht

- **Über die Datei:** weitere Waffen, Rüstungen und Zauber, andere Startwerte.
- **Nur mit Änderungen am Code:** weitere Heldentypen (die fünf Typen stehen im Datenmodell) und
  neue Regeln, etwa Talente oder Regeln für Bewegung. Die Mechanik rechnet der Server; eine
  Datei kann sie nicht nachliefern.
- **Zauber** wertet der Server aus, wenn unter `regel` steht, was gewürfelt wird und wann er gelingt.
  Ohne `regel` entscheidet der Spielleiter selbst und zieht die Kosten über die allgemeinen Werkzeuge ab.

Ein erfundenes Beispiel, der Zaubernde würfelt gegen das Opfer:

```json
"regel": {
  "wurf": "(stufe)W6",
  "gegenwurf": "2W6",
  "gelingt": "gegenwurf + ziel_mk < wurf + klugheit",
  "kosten": "4"
}
```

Dazu gibt es `schaden`, `heilung`, `menge` (eine Zahl, die der Zaubernde vorher festlegt), `werte`
(weitere Zahlen für den Spielleiter) und `hinweis`. Formeln kennen `+ - * /`, Klammern, `min`, `max`
und einen Vergleich; die erlaubten Namen stehen in `ZAUBER_NAMEN` in `src/regeln/regelwerk.ts`.
`pnpm pruefe` findet Tippfehler darin.

## Weltwissen: Städte, Länder, Personen

Dafür gibt es noch keinen eigenen Platz. Der Spielleiter kennt nur das Abenteuer und die
Regeldaten. Wenig Hintergrund passt in `hintergrund` und `meisterwissen` des Abenteuers; das
steht dann vollständig im Auftrag an den Spielleiter und eignet sich nicht für ganze Weltbände.
Geplant ist ein Ordner für Weltwissen mit einem Nachschlage-Werkzeug.
