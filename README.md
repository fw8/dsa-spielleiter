# KI-Spielleiter für die Runde am Tisch

Ein Spielleiter aus Software für klassische Pen-&-Paper-Abende: Er erzählt das Abenteuer,
spricht alle Nichtspielerfiguren, kennt die Regeln und führt Buch. Die Menschen am Tisch
spielen ihre Helden und lösen ihre Würfe selbst am Handy aus.

Gebaut wurde er für eine Runde *Das Schwarze Auge* in der ersten Edition (Basis-Spiel).
Regelwerte und Abenteuer aus den Büchern sind **nicht** Teil dieses Repos, siehe
[Eigenes Material](#eigenes-material).

## Wie ein Abend abläuft

- Der Server läuft auf einem Rechner im WLAN.
- **Bühne** auf einem gemeinsamen Bildschirm (Fernseher, oder ein iPad im Querformat): das Bild
  zum Ort, eine Karte der erkundeten Räume, die Helden mit Lebens- und Astralenergie. Eine Stimme
  liest die Erzählung vor, der gerade gesprochene Satz steht als Untertitel da. Zu bedienen ist
  dort nichts. Liegt Musik in `material/musik/` (`erkunden.mp3`, `kampf.mp3`, `nacht.mp3` ...), spielt die
  Bühne das Stück zur Lage und dreht es leiser, solange erzählt wird.
- **Jeder Spieler am eigenen Handy:** Heldenbogen, Geschehen, eigene Würfe, private
  Nachrichten des Spielleiters. Den Link gibt es als QR-Code auf der Bühne.
  Was für die ganze Runde gilt (weiter ohne zu warten, Erzählstufe im Kampf, noch einmal vorlesen),
  stellt jeder dort um.
- **Leitung:** legt Spieler an, startet das Abenteuer und greift ein, wenn etwas hakt.
- **Online:** Mitspieler von außen kommen über einen Tunnel zum eigenen Rechner dazu und hören den Meister am
  eigenen Gerät. Wahlweise über einen eigenen kleinen Vermittler im Netz (fester Name, mehrere Spiele, Fernseher per
  Code zur Bühne); siehe [docs/online.md](docs/online.md).
- **Autopilot:** Wer kurz weg muss, schaltet ihn am Handy ein (oder die Leitung für ihn). Eine KI spielt den
  Helden dann zurückhaltend im Sinn des Spielers weiter und würfelt für ihn, bis er zurück ist.

Die Spieler schreiben, was ihre Helden tun. Verlangt der Spielleiter einen Wurf, erscheint
am Handy eine Würfelkarte: Ein Tipp auf "Würfeln", und der Server würfelt für den Helden.

## Leitgedanke

**Das Sprachmodell erzählt, der Spielzustand lebt in Code und Datenbank.**

Das Modell kann Lebensenergie, Geld, Inventar oder den Ort der Gruppe nicht einfach
umerzählen. Es ändert den Zustand nur über Werkzeugaufrufe, und die Regeln rechnet der
Server deterministisch. Es erfindet auch keine Würfelergebnisse: Für die Helden würfeln die
Spieler, für alle anderen der Server.

Daraus folgt der Spoilerschutz: An die Handys geht nur, was die Helden wissen dürfen.
Geheimtüren, Fallen, Schätze und das Wissen der Nichtspielerfiguren sieht allein der
Spielleiter.

## Was schon geht

- Heldenerschaffung am Handy mit eigenen Würfen
- Proben, freie Würfe, Einzelangriffe
- Kampfrunden am Stück: alle würfeln gleichzeitig, der Server wertet aus, erzählt wird kurz
  (Erzählstufe `knapp`, `normal` oder `episch`, am Tisch umschaltbar)
- Inventar, Waffen, Geld, Abenteuerpunkte, private Nachrichten
- Karte mit den schon betretenen Räumen und Spielsteinen (ein Versuch, reine Anschauung
  ohne Regelfolgen)
- Vorlesen über eine lokale Sprachausgabe (macOS mit Apple Silicon, `mlx-audio`)
- Spielstand in SQLite: Der Server kann jederzeit neu starten

Noch offen: Spracheingabe, feste Stimmen je Figur, Bilder, ein eigenes Werkzeug für Zauber.

## Ausprobieren

Voraussetzungen: Node.js 22 oder neuer und [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm beispiel
```

Das startet den Server mit frei erfundenen Beispielregeln, dem kleinen Beispielabenteuer
„Der Mühlenkeller“ und einer Attrappe statt eines Sprachmodells. So lässt sich die
Oberfläche ohne Zugang und ohne eigenes Material ansehen. Die Konsole nennt die Links für
Leitung und Bühne.

Mit einem echten Spielleiter:

```sh
# über das lokal installierte Claude Code, ohne API-Schlüssel
DSA_MEISTER=claude-code pnpm beispiel

# oder über die Claude-API
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
DSA_MEISTER=api pnpm beispiel
```

Der Weg über die API ist bisher nicht im Spiel erprobt; die Runden liefen über Claude Code.

## Eigenes Material

Regelbücher und Abenteuer sind urheberrechtlich geschützt. Dieses Repo enthält deshalb
**keine** Regelwerte, Zauber, Ausrüstungslisten, Abenteuertexte oder Pläne aus
veröffentlichten Büchern, nur die Mechanik, die Datenformate und erfundene Beispiele.

Wer mit dem eigenen Regelbuch spielen will, legt zwei Dateien im Ordner `material/` an.
Der Ordner steht in `.gitignore` und bleibt auf dem eigenen Rechner:

| Datei | Inhalt | Vorlage |
| --- | --- | --- |
| `material/aufbereitet/regelwerk.json` | Waffen, Rüstungen, Startwerte der Heldentypen, Zauber | `beispiele/regelwerk.beispiel.json` |
| `material/aufbereitet/<abenteuer>.json` | Szenen, Figuren, Meisterwissen, Grundriss | `beispiele/abenteuer.beispiel.json` |

Wie diese Dateien aus einem Regelbuch und einem Abenteuerheft entstehen, auch aus
Handy-Scans, beschreibt **[docs/eigenes-material.md](docs/eigenes-material.md)**. Für
[Claude Code](https://claude.com/claude-code) liegen zwei Befehle bei, die durch das Übertragen
führen: `/regelwerk-aufbereiten` und `/abenteuer-aufbereiten`. `pnpm pruefe <datei>` prüft das
Ergebnis.

`DSA_REGELWERK` und `DSA_ABENTEUER` wählen die Dateien, danach genügt `pnpm start`.

## Mehrere Gruppen oder Abenteuer

```
pnpm spiel gruppe-a --abenteuer mein-abenteuer --meister claude-code   # anlegen und starten
pnpm spiel gruppe-a                                                    # weiterspielen
pnpm spiel gruppe-a2 --abenteuer naechstes --helden gruppe-a            # neues Abenteuer mit den Helden aus gruppe-a, samt Erinnerungen und Kampagnengedächtnis
pnpm spiel                                                             # alle Spiele zeigen
```

Jedes Spiel merkt sich Abenteuer, Spielstand, Port, Bilder und Spielleiter in `spiele/`, mehrere
können gleichzeitig laufen. `--spielstand <datei>` übernimmt einen vorhandenen Spielstand. Ein
Spielstand ist fest an sein Abenteuer gebunden: Mit einem anderen startet der Server nicht.

Bitte keine geschützten Inhalte in Issues, Pull Requests oder Forks dieses Repos stellen.

## Einstellungen

Umgebungsvariablen, auch aus einer Datei `.env` neben `package.json`:

| Variable | Bedeutung | Vorgabe |
| --- | --- | --- |
| `DSA_MEISTER` | `api`, `claude-code` oder `attrappe` | `api` |
| `DSA_REGELWERK` | Regeldaten | `material/aufbereitet/regelwerk.json` |
| `DSA_ABENTEUER` | Abenteuer | lokale Datei unter `material/aufbereitet/` |
| `DSA_BILDER` | Ordner mit Bildern (`szene-<id>.png`, `npc-<id>.png`, `zettel-<id>.png`), optional | `material/bilder/<abenteuer-id>/` |
| `DSA_DB` | Spielstand | `spiel.sqlite` |
| `DSA_PORT` | Port des Servers | `3000` |
| `DSA_KAMPFSTIL` | Erzählstufe zu Beginn | `normal` |
| `DSA_HAUSREGEL` | `harte-kaempfe`: Gegner haben 40 % weniger Lebensenergie und Parade −2, dafür Attacke +4 und 2 Trefferpunkte mehr; gedacht für fünf Helden. `astralrast`: Eine Rast bringt Zauberkundigen 5 Astralpunkte zurück, je Szene einmal und höchstens dreimal im Abenteuer. Mehrere mit Komma. Gilt ab Spielbeginn und bleibt für den Spielstand fest | aus |
| `DSA_SPRACHE_PYTHON` | Python mit `mlx-audio` für die Sprachausgabe; ohne Angabe bleibt sie aus | |
| `DSA_STIMME` | Stimme, `de_male` oder `de_female` | `de_male` |
| `DSA_SPRACHE` | `aus` schaltet die Sprachausgabe ab | |

Die Spieler erreichen den Server ohne Anmeldung über ihren persönlichen Link. Er ist für
das eigene WLAN gedacht, nicht für das offene Internet.

## Aufbau

```
src/regeln/     Mechanik als reine Funktionen (Probe, Angriff, Würfel), Format der Regeldaten
src/spiel/      Spielzustand, erlaubte Änderungen, Sichten für Spieler, Tisch und Leitung, Karte
src/meister/    Auftrag, Werkzeuge und Schleife des Spielleiters (API, Claude Code, Attrappe)
src/server/     HTTP und WebSocket
src/sprache/    Vorlesen: Text in Sätze teilen, sprechen lassen, an den Tisch reichen
sprache/        kleiner lokaler Sprachserver (Python)
web/            Oberfläche (React, Vite)
beispiele/      erfundene Regeldaten und ein erfundenes Abenteuer
docs/           Anleitung zum Aufbereiten eigenen Materials
```

```sh
pnpm test        # läuft mit erfundenen Regeldaten
pnpm typecheck
```

## Rechtliches

Der Code steht unter der [MIT-Lizenz](LICENSE). Sie gilt nur für das, was in diesem Repo
liegt.

Dies ist ein privates, nichtkommerzielles Fanprojekt ohne Verbindung zu Verlag oder Autoren.
*Das Schwarze Auge* und *DSA* sind Marken ihrer jeweiligen Rechteinhaber; alle Rechte an
Regelwerk, Spielwelt und Abenteuern liegen bei ihnen.

Die Sprachausgabe nutzt Modellgewichte mit eigenen Lizenzbedingungen (teils nur für
nichtkommerzielle Nutzung). Sie werden nicht mit diesem Repo verteilt.
