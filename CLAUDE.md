# KI-Spielleiter

KI-gestützter Spielleiter, gebaut für Das Schwarze Auge (Repo `fw8/ki-spielleiter`, bis 30.12.2026 `dsa-spielleiter`; die
Einstellungen heißen weiter `DSA_…`): führt Abenteuer, spielt NPCs,
übernimmt Buchhaltung und Regelarbeit. Gewürfelt wird am Handy: Der Spieler tippt auf seine
Würfelkarte, der Server würfelt für ihn.

## Entscheidungen (22.12.2026)

- **Edition:** DSA 1. Gewünscht ist Basis plus Ausbau-Spiel; vorhanden ist
  bisher nur das Basis-Regelbuch 1 "Der Weg ins Abenteuer" (1984). Ausbau-Regeln
  ("Die Helden des Schwarzen Auges") erst umsetzen, wenn sie gescannt vorliegen.
- **Runde:** gemeinsam am Tisch, 4 bis 5 Spieler. Server läuft lokal im WLAN,
  Handys als Spieleransicht, ein gemeinsamer Bildschirm als Bühne (bis 28.12.2026 Tischansicht mit Verlauf).
- **Stack:** TypeScript durchgehend. Node-Server mit WebSockets, SQLite,
  React-Oberfläche, Claude-API als Spielleiter. Paketmanager: pnpm.
- **Material:** Handy-Scans ohne Textebene in `material/` (gut lesbar, direkt
  als PDF-Seiten lesen). Vorhanden: `regelwerk/Regelbuch 1.pdf` (S. 6-19) und
  `abenteuer/Silvanas Befreiung.pdf` (S. 20-28). Weltbände später.
- **Erstes Abenteuer:** "Silvanas Befreiung" aus dem Regelbuch 1. Aufbereitet in
  `material/aufbereitet/silvanas-befreiung.json` (ignoriert, nicht committen);
  Format `Abenteuer` in `src/modell.ts`, Laden und Prüfen in `src/abenteuer/laden.ts`.
  Der Grundrissplan fehlt in den Scans; die Rasterlage der Räume (`plan`) ist von
  einem Foto im Netz abgelesen. Alle Lücken stehen im Feld `luecken`.
- **Zweites Abenteuer (26.12.2026):** "Im Wirtshaus zum Schwarzen Keiler", aufbereitet in `material/aufbereitet/schwarzer-keiler.json`
  (ignoriert), Quelle in `material/abenteuer/`. Karte vollständig aus dem Originalplan (144 x 104 Felder; Zeilen nach Z heißen AA, AB ...).
  Dazu seit 27.12.2026 Schankraum, Weinkeller und erster Stock in den Zeilen DA bis DM (`material/aufbereitet/wirtshaus-karte.py`).
  Zutaten, die nicht im Heft stehen, sind mit `[Ergänzt]` bzw. `[Ergänzt, wahlweise]` gekennzeichnet (nur in Feldern des Spielleiters);
  ohne Zutaten: `schwarzer-keiler.original.json`.
  Start mit `pnpm spiel <name> --abenteuer schwarzer-keiler`.
- **Drittes Abenteuer (27.12.2026):** "Der Wald ohne Wiederkehr", aufbereitet in `material/aufbereitet/wald-ohne-wiederkehr.json` (ignoriert),
  erzeugt von `wald-ohne-wiederkehr.py` daneben; Änderungen dort, nicht in der JSON-Datei. Ohne Zutaten: `wald-ohne-wiederkehr.original.json`.
  Der Wald wird erzählt, die Ruine hat eine Karte (Ebene 2 um 80 Spalten nach Osten versetzt).
- **Spoilerschutz:** An Spieler geht nur, was `spielersicht()` liefert. Felder
  `meister`, `schaetze`, `hinweis`, `verhalten`, `wissen`, `meisterwissen` sind
  nur für den Spielleiter.
- **Sprache lokal statt Cloud:** alles über `mlx-audio` auf dem Mac. Das Python dafür
  nennt `DSA_SPRACHE_PYTHON` (in `.env`, nicht im Repo).
  - Sprachausgabe: Voxtral TTS (`mlx-community/Voxtral-4B-TTS-2603-mlx-bf16`,
    20 feste Stimmen, deutsch `de_female`/`de_male`; Gewichte CC-BY-NC, privat ok).
  - Stimmklon aus 8-15 s Vorlage plus genauem Wortlaut: Qwen3-TTS Base 1.7B.
  - Spracherkennung: `parakeet-tdt-0.6b-v3`, auch `whisper-large-v3-turbo` liegt im Cache.
  - Anbindung an Node: `mlx_audio.server` bietet eine OpenAI-kompatible HTTP-API
    (`/v1/audio/speech`, `/v1/audio/transcriptions`, Realtime-WebSocket).
  - Gemessen 22.12.2026 (M4 Pro, Voxtral): Laden 3,5 s, mit `stream=True` erster
    Ton nach ca. 1,4 s, 6 s Audio in ca. 4,3 s erzeugt.
  - Aussprache von Eigennamen über eine Ersetzungstabelle lösen (dort bewährt).

- **Öffentliches Repo (seit 23.12.2026):** Alles, was aus dem Regelbuch stammt, liegt nur lokal:
  Waffen, Rüstungen, Startwerte der Heldentypen und Zauber in `material/aufbereitet/regelwerk.json`
  (Format `Regelwerk` in `src/regeln/regelwerk.ts`, geladen über `DSA_REGELWERK`), die Zauberformeln als
  Code in `material/regeln-lokal/`. Im Repo stehen nur Mechanik, Format und frei erfundene Beispiele
  (`beispiele/`, `src/regeln/testregelwerk.ts`). Tests laufen mit den erfundenen Werten.

- **Aufbereiten von Material:** Verfahren in `docs/eigenes-material.md`, als Befehle in
  `.claude/commands/` (`/abenteuer-aufbereiten`, `/regelwerk-aufbereiten`), Prüfung mit `pnpm pruefe <datei>`.

## Leitprinzip

Das LLM erzählt, der Spielzustand lebt in Code und Datenbank. Das Modell ändert
Zustand nur über Werkzeugaufrufe; Regeln werden deterministisch im Code
ausgewertet (`src/regeln/`).

Für den Spielleiter gilt in jedem Abenteuer: Der Spaß am Tisch geht vor Regeltreue; eine Regel, die den Abend ausbremst,
passt er an oder lässt sie weg. Steht im
Systemprompt (`src/meister/prompt.ts`); Würfe und Zustand des Servers verdreht er trotzdem nicht im Nachhinein.

## Regeln

- Regelwerte nie aus dem Gedächtnis ergänzen. Was nicht gegen das gescannte
  Material geprüft ist, bleibt offen oder wird im Code als ungeprüft markiert.
- Urheberrechtlich geschütztes Material liegt nur in `material/` (ignoriert)
  und wird nie committet.
- Fachbegriffe im Code auf Deutsch (Figur, Probe, Attacke, Szene).

## Reihenfolge

1. Textbasiert: ein Abenteuer, Spielzustand, Proben, Charakterbögen, private Nachrichten.
2. Karte und Kampfraster.
3. Sprache (Push-to-Talk am Handy, feste Stimme pro NPC).
4. Bilder.

## Aufbau (Stufe 1, Stand 22.12.2026)

- `src/regeln/`: Regeln des Basis-Spiels, reine Funktionen.
- `src/spiel/spiel.ts`: Spielzustand und alle erlaubten Änderungen (Würfelanforderungen,
  Kampfablauf, Sichten für Spieler, Tisch, Leitung). `speicher.ts`: SQLite über das
  eingebaute `node:sqlite` (Stand als JSON, Ereignisprotokoll, LLM-Verlauf).
  `runde.ts`: stößt den Spielleiter an, sobald Post da ist und kein Wurf offen ist.
- `src/meister/`: Systemprompt, Werkzeuge und Schleife des Spielleiters. Messages API
  mit eigener Schleife, weil ein Zug auf echte Würfel der Spieler wartet. Modell
  `claude-opus-5-6` (über `DSA_MODELL` änderbar), Streaming, Prompt-Cache, Verlauf nur
  anhängen. `attrappe.ts` ersetzt das Modell für Versuche ohne API-Zugang.
  `claudecode.ts`: derselbe Spielleiter über das lokal installierte Claude Code
  (Agent SDK, Login von Claude Code statt API-Schlüssel). Claude Code führt dort
  Werkzeugschleife und Verlauf als eigene Sitzung; freigegeben sind nur die
  Spielwerkzeuge (MCP-Server im Prozess), keine eingebauten Werkzeuge, keine
  Einstellungen des Rechners. Am 22.12.2026 echt geprüft: Eröffnung, Zug, Szenenwechsel.
- `src/server/`: HTTP und WebSocket (`ws`). Der Token im Link bestimmt die Rolle:
  Spieler, Leitung oder ohne Token die Bühne.
- `web/`: React-Oberfläche (Vite), teilt Typen und Regeln mit `src/`.
- Sprachausgabe (seit 22.12.2026): `sprache/sprachserver.py` ist ein eigener kleiner
  HTTP-Server um Voxtral (`mlx-audio`), weil `mlx_audio.server` zusätzlich uvicorn braucht.
  Der Spielserver startet ihn als Kindprozess mit dem Python aus `DSA_SPRACHE_PYTHON`. `src/sprache/vorleser.ts` teilt jede Erzählung in Sätze,
  lässt sie nacheinander sprechen und reicht den Ton unter `/sprache/<ereignis>/<n>` an
  die Bühne (siehe dort). Vorlesen ist dort immer an (Wunsch des Nutzers, 27.12.2026); verlangt der Browser erst eine
  Bedienung, gibt der erste Tipp oder Tastendruck irgendwo auf der Seite den Ton frei, bis dahin gilt die Ansicht dem Server als stumm. Gespielt wird über Web Audio
  (gemeinsamer Tonausgang in `web/src/klang.ts`), nicht über ein `<audio>`-Element: Damit musste das Vorlesen nach jeder Runde neu eingeschaltet werden. Private Nachrichten werden nie
  gesprochen. Aussprachetabelle optional in `material/aufbereitet/aussprache.tsv`
  (Name, Tab, Sprechweise). Gemessen: 5 s Ton in etwa 4 s.
- Kampf (seit 23.12.2026): Werkzeug `kampfrunde` bündelt eine ganze Runde. Der Server würfelt
  zuerst die Attacken der Gegner, jeder beteiligte Spieler bekommt eine Karte für Attacke,
  Parade (nur wenn nötig) und Trefferpunkte, alle würfeln gleichzeitig, ausgewertet wird nach
  Mut am Stück (`werteKampfrundeAus` in `spiel.ts`). Gleichstand beim Mut: Helden zuerst, das
  ist eine eigene Festlegung. Erzählregeln für Kampfrunden stehen im Systemprompt;
  die Erzählstufe (`knapp`, `normal`, `episch`) stellt die Runde am Handy um (Reiter "Bühne"), sie
  steht in jedem Stand an den Spielleiter; `DSA_KAMPFSTIL` setzt nur die Vorgabe. Kritische Treffer, Patzer und Moral gibt es
  nicht, solange sie nicht gegen das Regelbuch geprüft sind.
- Karte und Kampfraster (seit 23.12.2026, als Versuch): `src/spiel/karte.ts` baut aus den `plan`-Rechtecken
  der Szenen die Karte, `web/src/Plan.tsx` zeichnet sie (SVG). Gezeigt werden nur betretene Räume, Türen
  nur von dort aus, verborgene erst nach der Entdeckung; die Lage der Türen ist aus den Raumgrenzen
  abgeleitet, nicht vom Plan abgelesen. Die Karte erscheint nur, wenn die aktuelle Szene einen Grundriss hat
  (in der Stadt wird rein erzählt). Aufstellung in `Stand.positionen`: Helden stellen sich beim Betreten an
  den Eingang, NPCs stellt der Spielleiter mit `aufstellen` oder sie treten in einer Kampfrunde neben ihren
  Gegner. Spieler schieben den eigenen Helden (Reiter "Karte"), die Leitung jeden Stein. Helden dürfen in
  jedem betretenen Raum stehen (getrennte Gruppe), der Spielstand kennt aber weiter nur eine gemeinsame Szene.
  Die Aufstellung ist nur Anschauung: Regeln für Bewegung und Reichweite sind nicht gegen das Regelbuch
  geprüft und nicht umgesetzt.
- Aufgeteilte Gruppe (seit 26.12.2026): `aufstellen` stellt Helden auch in Räume gleich neben betretenen; der Raum gilt dann als betreten (`erschliesse`),
  die Szene bleibt. Schieben am Tisch öffnet keine Räume. Unmögliche Zuordnungen werden einzeln abgelehnt, Besiegte versperren kein Feld.
  `zugvorgabe` erinnert an den Abgleich der Karte mit der Erzählung.
- **Bilder sind Beiwerk** (Entscheidung 24.12.2026): Das Spiel ohne Bilder bleibt der wichtigste Betrieb. Keine Funktion darf ein
  Bild voraussetzen, alles Spielwichtige steht in Text, Karte oder Bogen; stabile Bilderzeugung ist zu aufwendig, um darauf zu bauen.
  Zurückgestellt, nicht verworfen: Bilder während des Spiels erzeugen. Noch offen: Szenenbild nur im Fließtext statt auch fest
  in der Seitenleiste; erst die jetzige Fassung am Tisch ausprobieren.
- Bilder (seit 24.12.2026): liegen lokal in `material/bilder/<abenteuer-id>/`; `DSA_BILDER` zählt nur, wenn der Ordner nach dem Abenteuer heißt (`<id>` oder `<id>-…`, `bilderordner` in `src/werkzeug/spiele.ts`, seit 28.12.2026 auch bei `pnpm start`), je Szene `szene-<szeneId>.png`,
  je NPC-Vorlage `npc-<vorlageId>.png`; fehlt der Ordner, läuft alles ohne Bilder. Der Server liefert ein Bild erst aus,
  wenn die Szene betreten ist bzw. die Figur aufgetreten ist (`bildErlaubt` in `spiel.ts`). Bühne: Szenenbild groß,
  die Figuren der Szene am Rand; am Handy steht das Bild im Text einmal dort, wo die Gruppe den Ort zum
  ersten Mal betritt. Tipp auf ein Bild zeigt es groß. Erzeugt sind die Bilder vorab mit `mflux`
  (FLUX.2 klein 4B, etwa 20 s je Bild auf dem M4 Pro) aus `prompts.json` im Bilderordner; Skripte `material/bilder/erzeuge.py`
  und `blatt.py`, Verfahren und Erfahrungen in `material/bilder/LIESMICH.md`. Jedes Bild ist gegen die Szenenbeschreibung durchgesehen; Verborgenes kommt in keinem Prompt vor.
- `szene_wechseln` deckt einen Ort für alle auf (Verlauf, Karte, Bild). Was hinter einer verschlossenen Tür ist, liest der Spielleiter mit
  `szene_nachschlagen`, das ändert nichts.
- Probezug mit dem echten Spielleiter an einer Kopie des Spielstands: `node_modules/.bin/tsx material/probezug.mts "<Nachricht>"` (nur lokal).
- Handzettel (seit 24.12.2026): Vorlagen, die Spieler selbst ansehen sollen (Zeichnung, Brief, Gemälde), stehen im Abenteuer unter
  `handzettel` mit Pflichtfeld `beschreibung` (muss ohne Bild genügen). Der Spielleiter legt sie mit `handzettel_zeigen` vor; danach im
  Text und unter "Zum Nachsehen" (Tisch: Seitenleiste, Handy: Reiter Held). Bild optional als `zettel-<id>.png` im Bilderordner; hier
  sind es Ausschnitte aus dem Scan, also nie committen.
- Würfe: Jeder Wurf eines Helden steht als Karte am Handy seines Spielers; ein Tipp auf "Würfeln" lässt den Server würfeln (`wuerfleFuer`),
  für NPCs würfelt der Server ohnehin. Das Modell erfindet keine Würfelergebnisse. Die Eingabe von Hand gewürfelter Ergebnisse ist seit
  29.12.2026 zurückgebaut (Entscheidung des Nutzers, wurde nicht mehr benutzt): keine Eingabefelder, keine Nachrichten `wurf` und `kampfwurf` mehr;
  `wurfEintragen` und `kampfwurfEintragen` in `spiel.ts` bleiben für `wuerfleFuer`, Autopilot und Tests. Bei der Erschaffung würfeln die Knöpfe am Handy.
- Verbesserungslog (seit 24.12.2026): Mit `verbesserung_notieren` hält der Spielleiter fest, was ihm beim Leiten fehlte; abgelehnte
  Werkzeugaufrufe schreibt der Server selbst als `werkzeugfehler` mit. Tabelle `verbesserung` in der Spieldatenbank, für niemanden am
  Tisch sichtbar. Lesen mit `pnpm verbesserungen [datei.sqlite] [--alles]`. Vor Weiterentwicklungen dort nachsehen. Der Nutzer spielt
  selbst mit: beim Berichten daraus nichts Geheimes aus dem Abenteuer verraten.
- Zauber (seit 26.12.2026): Werkzeug `zaubern` wertet nach `regel` des Zaubers in der lokalen `regelwerk.json` aus (Format `ZauberRegel`,
  Formeln rechnet `src/regeln/formel.ts`): Spielerwurf, Gegenwurf, Gelingen, Astralpunkte, Schaden, Heilung. Vorher dachte sich der
  Spielleiter Würfelregeln aus. Astralpunkte sind auch beim Misslingen weg ("Das Buch der Regeln" S. 51). Eigene Festlegung, weil das Regelbuch schweigt: Der
  teuerste Ausgang muss vorher bezahlbar sein. Laufende Wirkungen (Dauer, Rüstungsschutz) führt der Spielleiter selbst.
  Abgleich mit den geprüften Formeln: `node_modules/.bin/tsx material/regeln-lokal/vergleich.mts` (nur lokal).
- Zauberaussicht (seit 26.12.2026, eigene Festlegung): Der Server rechnet vor jedem Zauber die Chance aus und nennt sie nur grob (keine, kaum unter 25 %,
  ungewiss unter 60 %, gut), auch auf der Würfelkarte. Bei "kaum" oder "keine" zaubert er erst nach der nächsten Ansage eines Spielers
  (`Stand.zauberwarnungen`, je Held, Zauber und Gegnerart einmal). `zaubern` mit `nur_pruefen` nennt Kosten und Aussicht ohne zu zaubern.
  Das nutzte der Spielleiter in der Testrunde nie; nennt ein Zauberkundiger seinen Zauber, hängt `zauberauskunft` beides deshalb an seine Nachricht.
- Vorgabe je Zug (seit 26.12.2026): `zugvorgabe` in `src/meister/prompt.ts` hängt Textlänge und Probenregel an jede Nachricht an den Spielleiter
  (`runde.ts`), außer an reine Kampfrunden. Nur im Systemprompt wirkte beides im langen Verlauf kaum.
  Dazu nennt sie reihum den Helden, der am längsten keine Probe, keinen Zauber und keinen solchen Hinweis hatte (`naechsteGelegenheit` in `spiel.ts`).
  Ab vier Zügen ohne Wurf eines Spielers erinnert sie an Proben, auch beim Erkunden (`zaehleZugOhneWurf`).
- Hinweise auf dem Heldenbogen (Waffen, Schild, Zauber) stehen in `src/regeln/bogen.ts`; Handy und `testrunde` benutzen dieselben.
- `npc_versetzen` (seit 26.12.2026) schickt NPCs in andere Szenen oder "weg", auch aus noch nicht betretenen Szenen. Am neuen Ort sieht
  die Runde sie erst nach `aufstellen`. Ist die Figur schon im Spiel, zählt ihr wirklicher Ort, nicht das Feld `aus`.
- Sprechen für die Gruppe (Vorgabe des Nutzers, 26.12.2026): Die Runde bespricht sich am Tisch, ein Spieler darf mit "wir" für alle ansagen, auch im
  Kampf. Keine Regel im Prompt darf verlangen, dass jeder Spieler selbst schreibt. Wer selbst etwas anderes ansagt, ist ausgenommen; "ich" gilt nur
  für den eigenen Helden. Steht im Systemprompt, in `zugvorgabe` und bei `szene_wechseln`.
- Abwarten (seit 26.12.2026): Der Spielleiter bekommt Ansagen erst, wenn jeder handlungsfähige Held reagiert hat (`meisterIstDran` in `spiel.ts`):
  Ansage, Knopf "Abwarten", oder einer sendet "Für alle". Würfe, Kampfrunden und Leitung gehen sofort durch. Jeder kann am Handy (Reiter "Bühne") einmal weitermachen lassen, ohne zu
  warten. Das Abwarten ist fester Betrieb, kein Schalter mehr (Entscheidung des Nutzers, 27.12.2026); nur Tests
  stellen es mit `abwartenSetzen` ab. In der `testrunde` zählt "PASSE" wie der Knopf "Abwarten".
- Schnellwahl (seit 27.12.2026, Wunsch des Nutzers) in `web/src/Schnellwahl.tsx`: Knöpfe am Handy neben dem Freitext. "Angriff" und "Zaubern" füllen nur das
  Textfeld, "Ich folge den anderen" und "Wie eben" (nur im Kampf) gehen sofort ab. Der Server rechnet sie aus der Lage, der Spielleiter schlägt nichts vor und
  bekommt gewöhnlichen Text. Ziele (`figurenHier`) sind nur Figuren, die auf der Karte stehen, erzählt wurden oder gekämpft haben (`Stand.genannt`), sonst
  verriete die Auswahl einen Hinterhalt; wer feindlich ist, steht nicht dabei.
  Seit 29.12.2026 stehen unter "Angriff" auch Schusswaffen: "Schussbereit machen", "Wegstecken", Schuss auf ein Ziel oder auf den, den der Held frei vor sich hat;
  ob die Waffe in der Hand und geladen ist, nennt `SpielerSicht.schusswaffe`. Werfen steht nicht dabei.
- Bühne statt Tischansicht (seit 28.12.2026, Entscheidung des Nutzers): Am Tisch sahen zuletzt alle nur aufs Handy, der gemeinsame Bildschirm war nur
  noch Lautsprecher. Er zeigt deshalb keinen Verlauf mehr, sondern ist Bühne für den Fernseher (`web/src/Buehne.tsx`, Rolle `tisch`, Adresse ohne Token):
  Szenenbild groß (ohne Bild Titel und Beschreibung), Karte daneben (im Kampf groß), der gerade gesprochene Satz als Untertitel, Leiste der Helden mit
  Lebens- und Astralenergie, wer überlegt und wer würfelt, zum Einchecken die QR-Codes (Leitung: "Alle Codes auf die Bühne"), am Ende die Schlusstafel.
  Neue Figuren und Handzettel blendet sie einige Sekunden groß ein; das erkennt sie selbst am Vergleich der Sichten. Die Bühne hat keine Knöpfe: "Weiter,
  ohne zu warten" und die Erzählstufe stehen am Handy im Reiter "Bühne", "▶ vorlesen" an jeder Erzählung im Verlauf (`nochmal_vorlesen`, nur solange eine
  Bühne mit Ton zuhört: `Sicht.sprachausgabe`, vom Server eingetragen). Vorlesen ist dort immer an, laut und leise macht die Fernbedienung. Der Vorleser
  liefert zu jedem Tonstück den Wortlaut (`saetze`); geteilt wird der Anzeigetext, die Aussprachetabelle hört nur die Stimme. Ohne Stimme steht die
  letzte Erzählung als Text da. Apple TV hat keinen Browser: Mac oder iPad per AirPlay spiegeln; am Smart-TV selbst noch nicht ausprobiert.
- Hintergrundmusik (seit 28.12.2026, Wunsch des Nutzers): lokale Dateien in `material/musik/` (`DSA_MUSIK`). Je Stimmung gelten die Stücke
  im Unterordner des Abenteuers (`<abenteuer-id>/`), sonst die des Regelsystems: für DSA der Musikordner selbst, für ein Abenteuer mit
  `regelsystem` nur der Unterordner dieses Namens (`symbol/`), nie die DSA-Stücke (`musikOrdner` in `start.ts`). Der Name bis zum
  ersten Bindestrich ist die Stimmung (`erkunden.mp3`, `kampf-2.ogg`), mehrere je Stimmung wählt der Zufall, nie zweimal dasselbe hintereinander; bleibt die Stimmung, wechselt das Stück nach vier Minuten (`MUSIKWECHSEL_MS`, seit 29.12.2026, bei der nächsten Sicht). Fehlt der Ordner, bleibt es still. YouTube
  eingebettet ist verworfen (Player müsste sichtbar bleiben, Werbung, Internet). `Spiel.musikwunsch()` nennt die Stimmungen zur Lage, die liebste zuerst:
  `kampf` (erst wenn gekämpft wird), Feld `musik` der Szene, `nacht`, `erkunden`; vor dem Start `auftakt`, nach dem Ende `ausklang`. `src/server/musik.ts`
  sucht das Stück aus, der Server trägt es als `Sicht.musik` ein und liefert es unter `/musik/<datei>` (mit Range). Die Bühne spielt in Schleife
  (`web/src/musik.ts`): zwei `<audio>` durch den gemeinsamen Tonausgang, Überblenden beim Wechsel, leiser solange der Meister spricht. Safari gibt jedes `<audio>` einzeln erst nach einem
  Start bei einer Bedienung frei: Die zweite Spur wird beim Tipp mit dem laufenden Stück freigeschaltet, sonst wechselt das Stück auf der laufenden Spur. Lautstärke
  (aus, leise, normal) am Handy im Reiter "Bühne", gemerkt im Spielstand. Alle Stücke sind auf -20 LUFS gebracht (`material/musik/angleichen.sh`, nach dem Nachlegen aufrufen), darauf sind die Stufen abgestimmt (seit 29.12.2026: auch "leise" war bei lauten Stücken zu laut). Geprüft mit Probetönen in Chromium und WebKit, nicht am iPad oder Fernseher.
- Autopilot (seit 28.12.2026, Wunsch des Nutzers): Ist ein Spieler kurz weg, spielt eine KI seinen Helden weiter. Einschalten am Handy (Reiter "Bühne")
  oder in der Leitung; aus geht er mit "Ich bin wieder da" oder sobald der Spieler selbst etwas eingibt (`Stand.autopilot`, `Spiel.autopilotSetzen`).
  `src/spiel/autopilot.ts`: Der Server würfelt die offenen Würfe des Helden, und die Vertretung sagt für ihn an, aber zuletzt, erst wenn alle Anwesenden
  reagiert haben (`autopilotDran`), damit sie sich anschließt statt zu führen. Hat von den Anwesenden keiner etwas angesagt, wartet sie ohne Modellaufruf
  ab; sitzt niemand mehr selbst am Tisch, sagt sie nichts (die KI spielt das Abenteuer nicht allein). Die Vertretung soll im Sinn des Spielers spielen
  (Vorgabe des Nutzers): Sie bekommt seine eigenen bisherigen Ansagen (höchstens 40, ohne die des Autopiloten), die Erinnerungen des Helden, die letzten
  30 Ereignisse seines Handys und den Heldenbogen, sonst nichts. Der Auftrag verbietet Unumkehrbares (verschenken, Alleingang, neue Feinde). Jede Anfrage
  steht für sich, ohne Sitzung. Weg wie beim Spielleiter (`src/meister/vertreter.ts`): Claude Code, API oder bei der Attrappe "Ich folge den anderen";
  Modell `DSA_AUTOPILOT_MODELL` (Standard `claude-haiku-5-5`, etwa 2,5 s je Ansage). Ansagen stehen als "Name (Autopilot)" im Verlauf, der Spielleiter
  sieht es im Stand und an der Aussage und soll den Helden nicht allein vor Folgenreiches stellen. Die Bühne zeigt "Autopilot" am Helden.
- Online (seit 28.12.2026, Anleitung `docs/online.md`): Zugang von außen über einen Tunnel zum Mac (Tailscale Funnel, oder seit 30.12.2026 der eigene
  Vermittler, siehe dort); der Spielserver bleibt auf dem Mac, weil Stimme und Claude-Code-Login dort bleiben. `DSA_BASIS_URL` bzw. `pnpm spiel <name> --online <adresse>` (oder `basisUrl` in
  `spiele/<name>.json`) schaltet den Online-Betrieb ein (`online` in `erstelleServer`): Links und QR-Codes mit der öffentlichen Adresse, die Bühne braucht
  dann ihren eigenen Token (`buehne` im Spielstand), und `/bilder`, `/sprache`, `/musik` gibt es nur mit dem Cookie, das die Seite beim Öffnen eines
  gültigen Links setzt (Wert ist der Token, also mit dem Spieler entfernt). Ohne die Angabe bleibt im WLAN alles offen wie zuvor. Token haben 16 Bytes
  (alte bleiben gültig), ein Ping alle 30 s hält Verbindungen durch den Tunnel offen und schließt tote.
  Ton am eigenen Gerät: Am Handy im Reiter "Bühne" ("Ton an diesem Gerät", je Gerät in `localStorage`, ohne Angabe aus) spielt es Stimme und Musik
  wie die Bühne (`web/src/vorlesen.ts`: `useVorlesen`, `useMusik`). `vorlesen`/`vorgelesen` nimmt der Server deshalb von jeder Ansicht; Würfelkarten
  warten auf alle, die vorlesen, höchstens aber nach Textlänge (20 s plus 100 ms je Zeichen) statt fest zwei Minuten. "▶ vorlesen" spielt am eigenen
  Gerät, wenn es Ton hat, sonst auf der Bühne. Gespräch der Spieler über einen gewöhnlichen Anruf daneben, nicht selbst bauen. Geprüft lokal im Browser
  (WebKit) und am 28.12.2026 über Funnel (Seite und Zugangssperre über den öffentlichen Eingang), aber noch keinen Abend lang gespielt.
- Vermittler (seit 30.12.2026, Wunsch des Nutzers, Anleitung `docs/online.md`): eigener kleiner Dienst im Netz statt Funnel (`src/vermittler/`, `pnpm vermittler`,
  Image und Beispiel-Manifest in `deploy/vermittler/`). Er bleibt dumm: kennt keinen Spielstand und keine Rollen, reicht nur GET und WebSocket weiter; Token, Cookie
  und Rollen prüft weiter der Spielserver. Der Host verbindet sich nach außen (`anschluss.ts`, Host-Token) und spielt jede Anfrage gegen `127.0.0.1:<port>` ab,
  `server.ts` weiß davon nichts. Adressen `https://<name>/s/<kürzel>/?t=…`; das Kürzel wird einmal gewürfelt und bleibt im Spielstand (`kuerzel`). Deshalb sind alle
  Adressen der Oberfläche relativ zur Seite (Vite `base: "./"`, Sichten nennen `bilder/…` ohne Schrägstrich vorn), und das Cookie gilt nur für den Pfad des Spiels.
  Einschalten: `DSA_VERMITTLER` und `DSA_VERMITTLER_TOKEN` in der `.env`, dann `pnpm spiel <name> --vermittler` (`DSA_ONLINE=vermittler`, oder `"vermittler": true` am Spiel).
  Bühne koppeln: Die Wurzel des Vermittlers zeigt einem Bildschirm einen Code aus vier Buchstaben, die Leitung tippt ihn ein (`buehne_koppeln`), der Bildschirm wechselt
  zum Bühnen-Link. Bewusst keine Liste laufender Spiele (verriete sie, samt Bühne mit Bildern). Ist der Host weg: Pausenseite (503), WebSockets schließen mit 1013 und
  verbinden neu. Vorerst ein Host-Token für alle Hosts; genau eine Instanz, weil der Zustand nur im Speicher liegt. Geprüft lokal im Browser (WebKit). Seit
  30.12.2026 ausgerollt auf dem eigenen Cluster des Nutzers (ingress-nginx, cert-manager); das Image baut `.github/workflows/vermittler.yml` nach
  `ghcr.io/<besitzer>/spielleiter-vermittler` (kein Docker auf dem Mac). Dort von außen geprüft: Zertifikat, Seite, Cookie, Sperre, Musik mit Teilabruf, WebSocket,
  Koppeln; noch nicht am Handy über Mobilfunk oder am Fernseher. Echte Namen und Token stehen nur in `deploy/lokal/` und `.env` (beide ignoriert), nie im Repo.
- Stimme als MP3 (seit 30.12.2026): Der Vorleser wandelt mit `ffmpeg` nach MP3 mono 64 kbit/s (`alsMp3` in `src/sprache/vorleser.ts`, gemessen 8 statt 48 kB je Sekunde),
  ohne `ffmpeg` bleibt es WAV; `DSA_SPRACHE_FORMAT=wav` schaltet es ab.
- Würfelkarten nach der Erzählung (seit 26.12.2026): Der Spielleiter fordert Würfe an, bevor er erzählt. `server.ts` zeigt Spielern und Tisch Karte
  und Verlaufszeile erst, wenn sein Zug zu Ende ist und jede Bühne mit freigegebenem Ton fertig gelesen hat (Nachrichten `vorlesen`,
  `vorgelesen`; höchstens so lange, wie der Text etwa dauert, siehe Online). Die Leitung sieht sie sofort.
- Text vor einem Werkzeugaufruf gilt unter 25 Wörtern als Zwischenruf und wird nicht erzählt (`istZwischenruf` in `src/meister/meister.ts`).
- Mehrere Attacken je Runde (seit 26.12.2026): `werte.attacken` und `werte.angriffe` (Arten mit eigenen Trefferpunkten, je Runde einmal) in
  `src/modell.ts`, nur eintragen, wo das Heft sie nennt. Pariert wird weiter höchstens einmal je Runde.
  Der Stand in jeder Nachricht nennt die Zahl; die Werkzeugbeschreibung allein hat der Spielleiter überlesen.
- `kampfrunde` kennt `ohne_parade` für Wehrlose. Figuren ohne Kampfwerte (oder mit `einmalig`) gibt es nur einmal, sie gehen in die nächste
  Szene mit.
- Waffen des Abenteuers (seit 26.12.2026): Feld `waffen` im Abenteuer für alles, was nicht in der Waffenliste steht oder davon abweicht:
  Trefferpunkte, Zuschlag auf Attacke und Parade, Bruchfaktor. Gleichnamige gehen der Liste vor. Der Name steht auf dem Heldenbogen, darf also
  nichts verraten. Bruch nach "Das Buch der Regeln" S. 35 der PDF: nach einem parierten Schlag 2W6, bis zum Bruchfaktor zerbricht die Waffe.
  Eigene Festlegungen: Diesen Wurf macht der Server, nur für Waffen der Helden mit Bruchfaktor im Abenteuer; ohne eigene Attacke wird mit der
  dafür besten Waffe pariert.
- Ausrüstung (seit 26.12.2026): `ausruestung_abnehmen` nimmt allen oder einzelnen Helden Waffen, Schilde und Geld auf einmal ab, `Stand.verwahrt`
  merkt sich Besitzer und Ort (steht in jedem Stand an den Spielleiter), `ausruestung_zurueckgeben` gibt jedem sein Eigentum zurück. Der
  Rüstungsschutz folgt dem Inventar (`src/regeln/schutz.ts`): beste erlaubte Rüstung (der Liste oder mit `ruestungsschutz` am Gegenstand, den der Spielleiter schätzt) plus höchstens ein Schild, gebucht wird nur der
  Unterschied. Gegenstände auf "...schild" zählen als Schild.
- Schluss in zwei Schritten (seit 26.12.2026): Der erste Aufruf von `abenteuer_abschliessen` merkt nur vor (`Stand.schluss`), erst nach einer weiteren
  Ansage eines Spielers wird abgeschlossen. Gruppenpunkte (`abschluss.abenteuerpunkteGruppe`, je Schlussszene) teilt der Server unter den
  Überlebenden auf und rundet (eigene Festlegung). So bleibt Zeit für Beute und Abschied.
- Schlusstafel (seit 26.12.2026): Nach `abschliessen` enthält jede Sicht `schluss` (`src/spiel/schluss.ts`, aus dem Ereignisprotokoll gerechnet, also auch
  für früher beendete Spiele). Sie steht am Ende des Verlaufs, sobald der Ausklang erzählt und am Tisch vorgelesen ist.
- Kampfrunde: Liegt das angesagte Ziel schon am Boden, geht der Schlag auf einen anderen Gegner derselben Runde über (eigene Festlegung). Die
  Würfelkarte nennt Ziel und Vorteile (`hinweise`).
- Hausregel `DSA_HAUSREGEL=harte-kaempfe` (seit 26.12.2026, ohne Angabe aus) in `src/regeln/hausregel.ts`: kürzere, gefährlichere Kämpfe für fünf
  Helden, ausgesucht mit der Kampfsimulation. Rechnet beim Laden eine Kopie des Abenteuers um, steht mit dem Spielbeginn im Spielstand fest.
  Gilt auch für `pnpm kampfsimulation` und `pnpm testrunde`.
- Hausregel `astralrast` (seit 27.12.2026, eigene Festlegung, mit Komma neben `harte-kaempfe`): Werkzeug `rasten` gibt jedem Zauberkundigen 5 Astralpunkte,
  je Szene einmal, höchstens dreimal im Abenteuer. Anlass: In der Testrunde mit den echten Helden waren die Elfen nach 80 Zügen leer.
  `mitHausregel` setzt dafür `rast` in der Kopie des Abenteuers; Prompt und Kurzstand richten sich danach.
- Nachtruhe (seit 27.12.2026, Entscheidung des Nutzers): Feld `nachtruhe` im Abenteuer, nur wo die Vorlage es vorsieht (bisher nur "Wald ohne Wiederkehr", bis zu 10
  Lebenspunkte je Nacht; gestört 5, eigene Festlegung). `tageszeit_setzen` macht Nacht, `nachtruhe` bucht am Morgen und macht wieder Tag (`Stand.nacht`).
  Nachts zeigt die Oberfläche `szene-<id>-nacht.png`, wenn es das gibt. Astralenergie bringt der Schlaf nicht zurück.
  Der Spielleiter setzt Nacht und bucht `nachtruhe` meist im selben Zug und erzählt erst danach: Für Spieler und Bühne bleibt es deshalb Nacht, bis
  sein Zug zu Ende und die Erzählung vorgelesen ist (`nachtNoch` in `server.ts`, seit 29.12.2026); die Musik wechselt weiter sofort.
- Helden mitnehmen (seit 27.12.2026): `pnpm spiel <neu> --abenteuer <datei> --helden <altes Spiel>` kopiert Spieler und überlebende Helden eines
  abgeschlossenen Spiels samt Besitz und Punkten in das neue; das alte bleibt unverändert.
- Erinnerungen (seit 27.12.2026, Wunsch des Nutzers): hängen am einzelnen Helden (`Figur.erinnerungen`), nicht an der Gruppe, und ziehen mit ihm ins nächste
  Abenteuer. Der Spielleiter schreibt sie mit `erinnerung_notieren` (nur Beteiligte, höchstens sechs je Abenteuer) und spricht den Spieler in ähnlicher Lage
  einmal darauf an; entscheiden tut der Spieler, ohne Zuschlag oder Strafe. Zu lesen nur am eigenen Handy (Reiter "Held"). `zugvorgabe` legt sie dem
  Spielleiter reihum wieder vor. Nachtragen von Hand: `spiele/<name>.erinnerungen.json`, gelesen beim Übernehmen mit `--helden`.
- Kampagnengedächtnis (seit 27.12.2026) in `src/spiel/gedaechtnis.ts`, Tabelle `gedaechtnis` im Spielstand: Tatsachen über Leute, Orte, Gruppen und Dinge, je Satz mit
  Herkunft, wahlweise `offen` (Versprechen, Schuld), `geheim` und `zu` (Beziehung). Zieht mit `--helden` ins nächste Spiel um. Der Spielleiter schreibt mit
  `gedaechtnis_notieren` (`ersetzt` löst Überholtes ab; steht zu den Genannten schon etwas da, zeigt es der Server erst und merkt sich den Satz nur mit `ersetzt` oder `geprueft`). Vorgelegt wird es vom Server: zum Auftakt und je Zug höchstens sechs Sätze zu genannten Namen, Ort und
  Anwesenden, denselben frühestens nach 15 Zügen wieder (`gedaechtnisFuer`). Spieler sehen nichts davon. Suche über Namen, bewusst ohne Vektoren oder Graphdatenbank.
  Nachtragen von Hand: `spiele/<name>.gedaechtnis.json`, gelesen beim Übernehmen.
- Erholung (Regelbuch 1 S. 11 und 17, "Das Buch der Regeln" S. 48): Lebens- und Astralenergie kommen, außer durch Nachtruhe oder Rast (siehe dort), erst zwischen zwei Abenteuern zurück,
  dann vollständig; das bucht `abschliessen` in `spiel.ts` (Tote bleiben tot). Regeln späterer Ausgaben (1W6 je Nacht) sind nicht übernommen. Eine Spielrunde dauert 5 Minuten ("Das Buch der Regeln" S. 22).
- Gegenstände (seit 27.12.2026): ein Werkzeug `gegenstand_bewegen` (von, nach) für Gepäck, Waffen und Geld, statt früher `inventar_aendern`, `waffe_aendern`,
  `waffe_uebergeben`. `Stand.ablagen` hält, was an einem Ort liegt oder ein NPC bekommen hat, `Stand.entnommen`, was aus einer Szene der Vorlage schon weg ist;
  beides steht im Stand an den Spielleiter, sobald Helden dort sind. Es gibt keine Liste aller Dinge, nur was das Spiel bewegt hat. Anwendungen zählt der Server.
- Last (seit 27.12.2026, Wunsch des Nutzers) in `src/regeln/last.ts`: Tragkraft Körperkraft x 100 Unzen, darüber kein Rennen und Springen, deutlich darüber Pausen
  ("Das Buch der Regeln" S. 32; DSA 2 rechnet mit x 50, nicht übernommen). Gewichte liegen nur lokal in `regelwerk.json` (`gewichte`, Herkunft in `gewichteQuelle`;
  Möbel und Truhen aus DSA 2). Gesucht wird über das Grundwort. Eine Rüstung ohne bekanntes Gewicht wiegt wie die der Liste mit gleichem Schutz (eigene Festlegung). Eigene Festlegungen: "deutlich" ab dem Anderthalbfachen, über dem Dreifachen hebt es
  niemand, ab 200 Unzen je Stück (außer Rüstung) braucht es beide Hände; zum Kampf setzt der Server es ab (`macheHaendeFrei`). Gemeinsam tragen mit `mit`.
- Fernwaffen (seit 27.12.2026, "Das Buch der Regeln" S. 40/41, dort freiwillige Zusatzregel): `src/regeln/fernkampf.ts`, Tabellen nur lokal in `regelwerk.json`
  (`fernwaffen`). Geschicklichkeitsprobe mit Zuschlag nach Entfernung und Zielgröße, die nennt der Spielleiter (`kampfrunde` Feld `fern`, `attacke_anfordern`,
  `waffe_bereithalten`). Das Ziel darf der Spieler offen lassen, dann wählt der Spielleiter eines mit freiem Schussfeld (Wunsch des Nutzers). `Stand.schuetzen` zählt das Laden. Mit Bogen in der Hand keine Parade, Waffenwechsel kostet eine Runde. Eigene Festlegungen: Schüsse und
  Würfe lassen sich nicht parieren (bei NPCs `npc_angriff` mit `fern`), in der letzten Laderunde fällt der Schuss schon, Pfeile sind verbraucht. Die Kampfsimulation rechnet nur Nahkampf.
- Markt (seit 27.12.2026): Am Handy, nur vor dem Spielbeginn (`src/regeln/markt.ts`, `Spiel.handeln`): Kauf zu Listenpreisen, Verkauf zum halben (eigene
  Festlegung). 1 Dukaten = 10 Silbertaler = 100 Heller ("Das Buch der Regeln" S. 29).
- Weitere Regelscans (seit 26.12.2026) in `material/regelwerk/`: "Das Buch der Regeln" (Basis-Spiel) und "Das Buch der Regeln II" (Ausbau-Spiel),
  je als PDF und als `.txt` aus automatischer Texterkennung (nur zum Suchen, Werte am Scan prüfen). Was aus `archive/` übernommen wird, immer auch
  nach `material/` kopieren; `archive/` selbst nie committen. Bisher nur zum Nachschlagen benutzt; Zauberkosten und -wirkungen weichen dort teils vom Regelbuch 1 ab.
- Zauberliste (seit 26.12.2026): Magier und Elfen sehen ihre Zauber am Handy im Reiter "Held" (`zauberVon` in `src/regeln/regelwerk.ts`).
- Simulation (seit 26.12.2026) in `src/simulation/`, zwei getrennte Werkzeuge:
  - `kampf.ts`/`kampfsimulation.ts`: Balance ohne Sprachmodell. Rechnet jede Begegnung vielfach mit neu gewürfelten Helden, gekämpft wird
    mit `Spiel.kampfrunde`. `material/aufbereitet/simulation.json` (Format `SimulationsPlan`) nennt Aufgabeschwellen, Reihenfolge und
    Hausregel-`varianten`; das Abenteuer selbst bleibt unverändert. Zauber, Flucht der Helden und Heilung sind nicht gerechnet.
  - `testrunde.ts`: der echte Spielleiter mit fünf simulierten Spielern (je eine eigene Claude-Code-Sitzung ohne Werkzeuge, in einem leeren
    Ordner, sieht nur die Ereignisse des eigenen Handys). Eigener Spielstand, Bericht und Mitschrift in `material/testrunden/<zeit>/`.
  - Die Konsole beider Werkzeuge ist spoilerfrei, die Berichtsdateien sind es nicht.
- Zweites Regelsystem, Vorarbeit (seit 28.12.2026, Wunsch der Runde nach Sci-Fi): das Star-Wars-Rollenspiel von Fantasy Flight ("Edge of the
  Empire"). Englische Scans in `material/starwars/` (`regelwerk/`, `abenteuer/`, `helden/`; Auswahl aus `archive/StarWars/`), das Einsteigerset
  zusätzlich als `.txt` aus Texterkennung (Würfelsymbole und farbige Kästen dort unlesbar, am Scan nachsehen). Erstes Abenteuer soll das des
  Einsteigersets werden. Gebaut sind zwei Bausteine in `src/regeln/`; seit dem Abend des 28.12.2026 hängen Proben (nur sie) am Spiel, siehe unten:
  - `symbolwuerfel.ts`: Pool würfeln, Symbole aufrechnen (`werteAus`), Grundpool, Auf- und Abwerten, genaue Erfolgschance, Text für Verlauf und
    Spielleiter. Diese Würfel wirft immer der Server (Entscheidung des Nutzers: am Tisch nimmt ohnehin jeder den Server-Würfel).
  - `symbolheld.ts`: Format `Symbolregeln` (Würfel, Eigenschaften, Fertigkeiten, Reichweiten) und `Symbolheld` (Ränge, Absorption, Wunden- und
    Erschöpfungslimit, Waffen, Ausrüstung), Pool einer Probe gegen Schwierigkeitsgrad oder Gegenspieler (`probenpool`, `gegenpool`).
  - Werte nur lokal in `material/starwars/aufbereitet/`: `regelwerk.json` (geladen mit `ladeSymbolregeln`) und `helden.json` mit den vier Helden
    des Einsteigersets im Startzustand (`ladeSymbolhelden`); Aufstieg, Talentbaum und Vorgeschichte fehlen noch. Im Repo stehen erfundene
    Gegenstücke in `beispiele/symbolregeln.beispiel.json` und `symbolhelden.beispiel.json`, mit denen die Tests laufen.
  - Deutsche Fachbegriffe nach der offiziellen Ausgabe: Kurzregeln in "Im Schatten der Schwarzen Sonne" (frei beim Verlag) und "Operation:
    Schattenpunkt", beide in `material/starwars/regelwerk/deutsch/`. Schwierigkeitsgrade heißen dort trivial, einfach, mittelschwer, schwierig,
    sehr schwierig, extrem schwierig. Eigene Übersetzungen stehen im Feld `quelle` der Dateien.
  - Proben im Spiel (seit 28.12.2026, als Übergang ohne die Teilung von `spiel.ts`): `regelsystem: "symbol"` im Abenteuer schaltet um.
    `start.ts` lädt dann Regeln und Helden (`DSA_SYMBOLREGELN`, `DSA_SYMBOLHELDEN`, sonst `material/starwars/aufbereitet/`), Hausregeln gelten
    nicht. Spieler wählen am Handy einen fertigen Helden (`heldWaehlen`, Nachricht `held_waehlen`). Der Held steht in `Figur.symbol`
    (Vorlage, Wunden, Erschöpfung); die DSA-Felder der Figur sind Platzhalter, die Lebensenergie zeigt dem Kern nur wohlauf oder außer
    Gefecht (`gleicheSymbolAb`). Werkzeuge je Regelsystem über `werkzeugeFuer` (`symbolprobe_anfordern`, `belastung_aendern`; die
    DSA-Regelwerkzeuge fehlen dann), eigener Auftrag `symbolprompt` in `prompt.ts`. Die Würfelkarte hat nur den Knopf "Würfeln", der
    Server wirft und wertet aus. Eigene Festlegung: Vorteile und Bedrohungen bucht der Server sofort als Erschöpfung (Grundverwendung
    nach dem Abenteuerheft S. 9), außer der Spielleiter setzt `frei`. Oberfläche in `web/src/Symbol.tsx` (Heldenwahl, Bogen, Karte),
    die Bühne zeigt Wunden und Erschöpfung.
  - Kampf (seit 28.12.2026) neben dem DSA-Kampf, ohne ihn anzufassen: Regeln als reine Funktionen in `src/regeln/symbolkampf.ts`
    (Zugfolge aus Plätzen, die einer Seite gehören; je Zug eine Aktion und bis zu zwei Manöver; Reichweiten je Paar Held/Gegner statt
    Feldern; Schaden, Absorption, kritische Verletzungen, Heilmittel, Erholung), Zustand in `Stand.symbolkampf`, Anbindung in `spiel.ts`
    (`kampfBeginnen`, `kampfzug`, `kampfBeenden`), Werkzeuge `kampf_beginnen`, `kampfzug`, `kampf_beenden`. Zahlen stehen nur in den
    lokalen Regeldaten (`Symbolregeln.kampf`), Gegnerwerte in `NpcVorlage.symbol`; `jeHeld` an einem Szenen-NPC stellt so viele wie Helden.
    Manöver wirken sofort, Angriffe warten in einer Schlange auf die Würfel und werden in der angesagten Reihenfolge ausgewertet
    (Nachricht `[Kampfrunde]`); der Pool steht beim Ansagen fest. Eigene Festlegungen: Reicht es bei einem Treffer für eine kritische
    Verletzung, wird sie ausgelöst; übrige Vorteile eines Helden nehmen Erschöpfung, Bedrohungen geben welche; den Rest und alles bei
    Gegnern deutet der Spielleiter (`guenstig`, `unguenstig`). Liegt das Ziel eines Helden schon, geht der Angriff auf einen Gegner in
    gleicher Entfernung über. Geht ein Held auf einen Gegner zu, nähert er sich allen in gleicher Entfernung. Weniger Plätze als Kämpfer:
    Sie teilen sich die Plätze. Nicht gerechnet: Waffeneigenschaften (Fläche, Betäubungseinstellung), Initiative per Probe, Wege über
    mehr als ein Manöver, Schicksalspunkte. Am Handy zeigt eine Karte die Entfernungen (`Kampflagekarte`).
  - Gestaltung (seit 28.12.2026, Wunsch des Nutzers): Feld `gestaltung` im Abenteuer, sonst die des Regelsystems (`gestaltungVon` in
    `modell.ts`, für `symbol` "weltraum"), steht in jeder Sicht; `App.tsx` setzt sie als `data-gestaltung` an die Seite. Farben, Schriften
    und Rundungen sind Variablen am Anfang von `web/src/style.css`, eine Gestaltung überschreibt nur sie (kühles Dunkel, gelber Akzent,
    Systemschrift Futura; keine Schriftdateien, Logos oder Bilder aus den Filmen im Repo). Auf der Bühne zieht die erste Erzählung des
    Abenteuers als Lauftext in die Tiefe (`useLauftext` in `Buehne.tsx`), solange sie gesprochen wird, ohne Stimme nach Textlänge; wer
    später lädt, sieht ihn nicht noch einmal. Der Verlauf zeigt zu jedem Symbolwurf die geworfenen Würfel (`symbole` am Ereignis `wurf`,
    `Wurfbild` in `Symbol.tsx`, eigene schlichte Zeichen mit Legende). Geprüft in Chromium ohne Stimme, nicht am Fernseher.
  - Erstes Abenteuer lokal in `material/starwars/aufbereitet/flucht-aus-mos-shuuta.json`: Auftakt, Begegnung 1 (Verstecken) und
    Begegnung 2 (Kampf in der Cantina), eigene Übersetzung. Ein Spielstand, der vor dem Kampf begonnen wurde, passt nicht mehr dazu. Start: `DSA_ABENTEUER=<datei> DSA_DB=<neu>.sqlite pnpm start`. Probelauf mit dem echten Spielleiter ohne Spielstand:
    `node_modules/.bin/tsx material/starwars/probelauf.mts "<Ansage>" ...` (Ausgabe verrät die Begegnung). Am 28.12.2026 so geprüft, dazu
    Handy und Bühne im Browser mit der Attrappe.
  - Übrige Lücken gegenüber dem DSA-Teil: Talente, Handlanger-Gruppen, Schicksalspool, Raumkampf, vergleichende Proben gegen NPCs,
    Ausrüstung und Geld außerhalb des Kampfes, Aufstieg. Schluss, Schnellwahl, `testrunde`, `pnpm spiel` und `probezug` kennen das
    Regelsystem noch nicht. Die Teilung von `spiel.ts` in Kern und Regelmodul ist weiter nicht begonnen; der neue Kampf liegt deshalb
    schon in eigenen Dateien.
- Stufenanstieg (seit 28.12.2026, "Das Buch der Regeln" S. 27/28, Magier und Elfen S. 49/50, am Scan geprüft): Der Spieler trägt ihn am Handy ein
  (`web/src/Steigerung.tsx`, Nachricht `steigern`, Regeln `steigere` in `src/regeln/helden.ts`): eine Eigenschaft plus 1 (bis 20), Attacke oder Parade plus 1
  (bis 18 bzw. 17), 1W6 auf die Lebensenergie, bei Zauberkundigen wahlweise auf die Astralenergie; den W6 würfelt der Server. Attacke oder
  Parade gibt es nur nach einem Waffengefecht seit der letzten Stufe (`Figur.waffengefecht`: Nahkampfschlag oder Parade mit Waffe; Schüsse und Zauber zählen
  nicht), sonst verfällt diese Steigerung. Offen ist `stufe - 1 - gesteigert`, deshalb holen Helden aus älteren Spielständen ihre Stufen nach. Der Spielleiter
  bucht nichts davon. Nicht umgesetzt, weil das Spiel auch bei der Erschaffung nicht damit rechnet: Attacke und Parade plus 1 bei Geschicklichkeit 8 auf 9
  und 12 auf 13, ein Trefferpunkt mehr je Körperkraft über 12, Astralpunkte kaufen an der Akademie (49 Dukaten je Punkt).
- Offen: Einzelangriffe
  außerhalb von `kampfrunde` führen nicht Buch über Paraden,
  Dukaten/Heller werden nicht umgerechnet, kein
  Kürzen des LLM-Verlaufs. Gegen die Claude-API direkt (`DSA_MEISTER=api`) ist noch
  nichts gelaufen. Die Wege `api` und `claude-code` führen getrennte Verläufe: ein
  begonnenes Spiel nicht mittendrin umstellen.

## Befehle

- `pnpm start` baut die Oberfläche und startet den Server (Port 3000, `DSA_PORT`).
  Zugang: `ant auth login` oder `ANTHROPIC_API_KEY`. Die Konsole nennt die Links.
- `DSA_MEISTER=claude-code pnpm start` nutzt das lokale Claude Code (kein API-Schlüssel nötig).
- `DSA_MEISTER=attrappe pnpm start` läuft ohne Sprachmodell.
- Sprache: `DSA_SPRACHE=aus` schaltet sie ab, `DSA_STIMME` (Standard `de_male`, auch
  `de_female`), `DSA_SPRACHE_PYTHON`, `DSA_SPRACHE_PORT` (8791), `DSA_SPRACHE_URL` für
  einen schon laufenden Sprachserver.
- `pnpm spiel [<name>] [--abenteuer <datei>] [--helden <altes Spiel>]` (seit 26.12.2026): mehrere Spiele nebeneinander, Angaben in `spiele/<name>.json` (ignoriert),
  Spielstand daneben. Der Spielstand ist an sein Abenteuer gebunden (`src/spiel/zuordnung.ts`), das gilt auch für `pnpm start` und `testrunde`.
- `DSA_DB` (Standard `spiel.sqlite`) und `DSA_ABENTEUER` wählen Spielstand und Abenteuer, `DSA_BILDER` den Bilderordner, `DSA_MUSIK` den Musikordner.
- `pnpm verbesserungen` zeigt, was der Spielleiter im Spiel vermisst hat.
- `pnpm kampfsimulation [--anzahl 1000] [--helden 3,4,5] [--gruppe <spielstand.sqlite>] [--namen]` rechnet die Kämpfe durch, mit `--gruppe` für die Helden eines Spielstands (`--namen` verrät die Begegnungen).
- `pnpm testrunde [--zuege 10] [--spielermodell claude-haiku-5-5] [--helden <spielstand.sqlite>] [--weiter <ordner>]` spielt mit simulierten Spielern;
  `--helden` nimmt Kopien der Helden eines Spielstands (`src/spiel/uebernahme.ts`).
- `pnpm test`
- `pnpm typecheck`
