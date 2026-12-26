---
description: Bereitet ein Abenteuer aus einem PDF oder aus Scans als JSON-Datei für den Spielleiter auf
argument-hint: <Pfad zum PDF oder Ordner mit Scans>
---

Bereite das Abenteuer aus `$ARGUMENTS` für dieses Projekt auf. Lies vorher
`docs/eigenes-material.md` (Abschnitt "Ein Abenteuer aufbereiten"), das Format `Abenteuer` in
`src/modell.ts` und das Beispiel `beispiele/abenteuer.beispiel.json`.

Feste Regeln:

- Das Material ist urheberrechtlich geschützt. Ergebnis und Zwischenstände liegen nur unter
  `material/` (ignoriert). Nichts davon committen, nichts an fremde Dienste senden.
- Nichts aus dem Gedächtnis ergänzen. In die Datei kommt nur, was in der Vorlage steht. Was fehlt,
  unklar oder widersprüchlich ist, kommt wörtlich benannt ins Feld `luecken` und in deinen Bericht.
- Kampfwerte nur für Figuren, für die die Vorlage welche nennt. Sonst bleibt `werte` weg.

Vorgehen:

1. Sichten. Stelle fest, wie viele Seiten die Vorlage hat und ob sie eine Textebene besitzt. Lies
   Scans ohne Textebene seitenweise als Bilder (höchstens etwa zehn Seiten auf einmal). Lies das
   ganze Abenteuer einmal, bevor du schreibst: Geheimnisse stehen oft erst am Ende.
2. Gliedern. Lege fest, was eine Szene ist (jeder Raum, Gang und Ort, den die Helden betreten können)
   und vergib sprechende IDs. Schreibe eine Tabelle der Verbindungen, bevor du Texte überträgst.
3. Übertragen, Szene für Szene, mit strenger Trennung:
   - `vorlesetext`: nur, wenn die Vorlage einen Text zum Vorlesen vorgibt.
   - `allgemein`: was man beim Eintreten sieht. `speziell`: was man bei genauem Hinsehen bemerkt.
   - `meister`, `schaetze`, `hinweis` eines Ausgangs: alles, was Spieler erst herausfinden müssen.
     Diese Felder erreichen die Handys nie. Im Zweifel gehört etwas hierhin.
   - Ausgänge in beide Richtungen eintragen. Verborgene mit `"verborgen": true`.
   - Verrät ein Name oder Titel ein Geheimnis, gehört in `name`/`titel` die harmlose Bezeichnung und
     die Wahrheit in `wissen` oder `meister`.
4. Figuren. Je Figur eine Vorlage mit `beschreibung`, `verhalten` und `wissen`; Kampfwerte genau wie
   angegeben, auch wenn sie von der Waffenliste abweichen (Abweichung in `luecken` notieren).
   Waffen, die Helden finden oder erbeuten können, kommen mit ihren Werten in `waffen`, unter einem Namen, der nichts verrät.
5. Grundriss (optional). Gibt es einen Plan, lies die Lage jedes Raums als Rechtecke im Meterraster
   ab (`plan`, x = Spalte ab 1, y = Zeile ab 1, Norden oben) und gleiche sie mit den Maßen im Text ab.
   Trage Herkunft und Genauigkeit im Feld `plan` des Abenteuers ein. Ohne Plan bleibt `plan` weg.
6. Prüfen. `pnpm pruefe material/aufbereitet/<name>.json` muss ohne Fehler laufen. Prüfe danach
   selbst gegen die Vorlage: jede Zahl (Kampfwerte, Schätze, Maße) und jede Verbindung einzeln.
7. Berichten. Nenne die Zahl der Szenen und Figuren, alle Lücken und alles, wobei du unsicher warst,
   und wie die Datei gestartet wird (`pnpm spiel <name> --abenteuer <datei>`).

Frage nach, bevor du etwas Wesentliches annimmst, etwa wenn Seiten fehlen oder unleserlich sind.
