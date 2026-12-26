---
description: Überträgt Regeldaten aus einem Regelbuch (PDF oder Scans) in die lokale regelwerk.json
argument-hint: <Pfad zum PDF oder Ordner mit Scans>
---

Übertrage die Regeldaten aus `$ARGUMENTS` in `material/aufbereitet/regelwerk.json`. Lies vorher
`docs/eigenes-material.md` (Abschnitt "Regeldaten aufbereiten"), das Format `Regelwerk` in
`src/regeln/regelwerk.ts` und das Beispiel `beispiele/regelwerk.beispiel.json`.

Feste Regeln:

- Das Material ist urheberrechtlich geschützt. Die Datei liegt nur unter `material/` (ignoriert).
  Nichts davon committen, keine Werte in Code, Tests, Beispiele oder Dokumentation übernehmen.
- Nichts aus dem Gedächtnis ergänzen, auch keine Werte aus anderen Ausgaben des Spiels. Jeder Wert
  kommt von einer Seite, die du in dieser Sitzung gelesen hast. Was die Vorlage nicht nennt, bleibt weg.

Vorgehen:

1. Sichten. Finde die Seiten mit Heldenerschaffung, Waffen- und Rüstungsliste und Zaubern. Lies
   Scans ohne Textebene seitenweise als Bilder.
2. Übertragen in dieser Reihenfolge: `heldentypen` (Voraussetzungen, Startwerte, Grenzen für Rüstung
   und Waffe, Startwaffe), `waffen`, `ruestungen`, `schild`, `zauber`. Preise bleiben in der Einheit
   der Vorlage. Notiere im Feld `quelle` Titel, Ausgabe und Seiten.
3. Bei den Zaubern steht in `wirkung`, `kosten`, `reichweite` und `dauer` so viel, wie der
   Spielleiter zum Entscheiden braucht. Fehlt eine Angabe, schreibe "nicht angegeben". Nennt die
   Vorlage Wurf und Erfolgsbedingung, übertrage sie als Formeln nach `regel` (`ZauberRegel` in
   `src/regeln/regelwerk.ts`); schweigt sie, lass `regel` weg.
4. Prüfen. `pnpm pruefe material/aufbereitet/regelwerk.json` muss ohne Fehler laufen. Gleiche danach
   jede Zahl einzeln mit der Seite ab, von der sie stammt.
5. Berichten. Nenne, was übertragen wurde, was die Vorlage offen lässt, und was das Format nicht
   aufnehmen kann (etwa weitere Heldentypen oder Regeln, für die der Server keine Mechanik hat).

Braucht die Vorlage eine Regel, die der Code nicht kennt, ändere den Code nicht stillschweigend:
beschreibe, was fehlt, und frage nach.
