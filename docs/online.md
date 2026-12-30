# Online spielen: Mitspieler von außen

Der Spielserver bleibt auf dem eigenen Rechner (dort laufen Stimme und Spielleiter). Von außen erreichbar wird er
auf einem von zwei Wegen:

- über einen **fremden Tunnel** (Tailscale Funnel, Cloudflare Tunnel): nichts zu betreiben, dafür ein sperriger Name
  und der eigene Rechner hängt am Dienst des Anbieters;
- über den **eigenen Vermittler**: ein kleiner Dienst auf einem eigenen Server im Netz mit festem Namen, zu dem sich
  der Rechner mit dem Spiel nach außen verbindet. Mehrere Spiele nebeneinander, und ein Fernseher wird mit einem
  Code zur Bühne.

In beiden Fällen gilt, was im nächsten Abschnitt steht.

## Was sich im Online-Betrieb ändert

Eingeschaltet wird er mit der öffentlichen Adresse: `DSA_BASIS_URL=https://…` oder `pnpm spiel <name> --online https://…`
(gilt für diesen Start; dauerhaft als `basisUrl` in `spiele/<name>.json`). Dann gilt:

- Alle Links und QR-Codes zeigen auf die öffentliche Adresse, auch für die Mitspieler am Tisch.
- Ohne gültigen Link gibt es nichts zu sehen. Auch die Bühne hat jetzt einen Link mit Token; die Konsole und die
  Leitung nennen ihn. Bilder, Stimme und Musik bekommt nur ein Browser, der die Seite mit einem gültigen Link geöffnet
  hat (Cookie). Wer Cookies ganz sperrt, spielt ohne Bilder und Ton.
- Der Link ist der einzige Schlüssel: nicht öffentlich posten. Wer den Link eines Spielers hat, spielt dessen Helden.
  Einen Spieler zu entfernen macht seinen Link ungültig.

Ohne diese Angaben bleibt im WLAN alles wie bisher (Bühne ohne Token).

Die Stimme geht als MP3 an die Geräte (etwa 8 kB je Sekunde statt 48 als WAV), wenn `ffmpeg` auf dem Rechner
installiert ist; sonst bleibt sie WAV. `DSA_SPRACHE_FORMAT=wav` schaltet das Wandeln ab.

## Für Mitspieler in der Ferne

- **Am Handy:** Reiter "Bühne", "Ton an diesem Gerät einschalten". Dann spielt das Handy die Stimme des Meisters und
  die Musik selbst. Das Gerät merkt sich die Wahl. Am Tisch aus lassen, dort spricht die Bühne.
- **Zweiter Bildschirm:** Den Bühnen-Link (Leitung: "Link kopieren") auf Laptop, Tablet oder Fernseher öffnen und
  einmal tippen. Dann den Ton am Handy aus lassen.
- **Gespräch:** über einen gewöhnlichen Anruf daneben (FaceTime, Discord ...). In der gemischten Runde hört der
  Zugeschaltete den Meister am eigenen Gerät und leise noch einmal über den Anruf vom Tisch: Kopfhörer helfen, und das
  Mikrofon am Tisch nicht neben den Fernseher legen.
- Würfelkarten erscheinen erst, wenn jedes Gerät mit Ton die Erzählung zu Ende gespielt hat. Hängt eines, wartet der
  Server nur so lange, wie der Text etwa dauert.
- Fällt jemand kurz aus: Autopilot (Reiter "Bühne" oder Leitung).

## Tunnel mit Tailscale Funnel

Stand der Tailscale-Doku vom Januar 2026 (<https://tailscale.com/kb/1223/funnel>, <https://tailscale.com/kb/1311/tailscale-funnel>);
Funnel ist dort als Beta geführt.

Voraussetzungen: MagicDNS und HTTPS-Zertifikate im Tailnet, und das Attribut `funnel` für das Gerät in der Richtlinie
des Tailnets (Admin-Konsole: Access controls, Funnel, "Add Funnel to policy"; das darf nur ein Admin). In einem
Firmen-Tailnet ist das eine Entscheidung der Firma, sonst ein eigenes privates Tailnet nehmen.

```sh
tailscale funnel 3001            # Spiel auf Port 3001 freigeben, läuft im Vordergrund
tailscale funnel --bg 3001       # im Hintergrund, bleibt auch nach einem Neustart
tailscale funnel status
tailscale funnel reset           # alles wieder zu
```

Die Adresse hat die Form `https://<rechner>.<tailnet>.ts.net`; `tailscale funnel status` zeigt sie. Damit:

```sh
pnpm spiel <name> --online https://<rechner>.<tailnet>.ts.net
```

Funnel kennt nur die öffentlichen Ports 443, 8443 und 10000 (`--https=8443`), also höchstens drei Spiele zugleich; bei
einem anderen Port als 443 gehört er mit in die Adresse (nicht ausprobiert). Die Bandbreite ist begrenzt, Zahlen nennt
Tailscale nicht. Am Mac liegt der Befehl in der App: `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.

Am 28.12.2026 über Funnel geprüft: Seite und Zugangssperre über den öffentlichen Eingang. Noch nicht einen Abend
lang darüber gespielt.

## Andere Tunnel

Jeder Tunnel, der HTTPS und WebSockets auf den lokalen Port leitet, geht genauso, etwa Cloudflare Tunnel
(`cloudflared tunnel --url http://localhost:3001` gibt eine Zufallsadresse, die bei jedem Start wechselt; eine feste
braucht eine eigene Domain). Die Adresse wieder mit `--online` nennen.

## Eigener Vermittler

Der Vermittler (`src/vermittler/`) steht im Netz hinter einem Ingress mit Zertifikat und reicht nur weiter. Er kennt
weder Spielstand noch Rollen; Links, Token und die Sperre für Bilder und Ton prüft weiter der Spielserver auf dem
eigenen Rechner. Der verbindet sich nach außen zum Vermittler, braucht also keine Portfreigabe.

    https://spiel.beispiel.org/                  Bildschirm ohne Spiel: zeigt einen Code zum Koppeln
    https://spiel.beispiel.org/s/<kürzel>/?t=…   Leitung, Spieler und Bühne eines Spiels

### Einrichten (einmal)

1. Image bauen und in die eigene Registry schieben: `docker build -f deploy/vermittler/Dockerfile -t <image> .`
   Auf GitHub erledigt das der Workflow `.github/workflows/vermittler.yml` (Ziel `ghcr.io/<besitzer>/spielleiter-vermittler`);
   das Paket dort einmal auf öffentlich stellen oder dem Cluster ein Pull-Secret geben.
2. Host-Token als Secret anlegen und `deploy/vermittler/vermittler.beispiel.yaml` mit eigenem Namen, Image und
   Aussteller anwenden. Genau eine Instanz, denn wer unter welchem Kürzel hängt, steht nur im Speicher. Der Ingress
   muss WebSockets lange offen lassen.
3. Auf dem Rechner mit dem Spiel in die `.env` (nicht ins Repo):

       DSA_VERMITTLER=https://spiel.beispiel.org
       DSA_VERMITTLER_TOKEN=<derselbe Token wie im Secret>

Zum Ausprobieren ohne Cluster: `VERMITTLER_TOKEN=<token> pnpm vermittler` (Port 8080, `PORT`).

### Spielen

    pnpm spiel <name> --vermittler

gilt für diesen Start; dauerhaft mit `"vermittler": true` in `spiele/<name>.json`. Ohne `pnpm spiel`:
`DSA_ONLINE=vermittler pnpm start`. Die Konsole nennt die Links und meldet "Vermittler: verbunden".

- Jedes Spiel bekommt beim ersten Mal ein Kürzel, das im Spielstand bleibt: Die Links gelten auch nach einem Neustart.
- **Bühne koppeln:** Am Fernseher die Adresse des Vermittlers ohne alles öffnen; er zeigt einen Code aus vier
  Buchstaben. In der Leitung unter "Bühne koppeln" eintippen, der Fernseher wechselt zur Bühne. Der Bühnen-Link zum
  Kopieren bleibt daneben. Eine Liste laufender Spiele gibt es bewusst nicht.
- **Rechner weg:** Ist der Spielserver nicht verbunden (Neustart, zugeklappter Rechner), zeigt der Vermittler "Das
  Spiel ist kurz unterbrochen"; Handys und Bühne verbinden von selbst neu.
- Den Host-Token hat nur, wer ein Spiel anmelden darf. Wer ihn kennt, kann Spiele unter beliebigen Kürzeln anmelden,
  aber kein laufendes übernehmen (je Kürzel ein Host).

Geprüft lokal (Vermittler und Spiel auf demselben Rechner, WebKit): Leitung, Handy mit Ton, Koppeln, Musik, Stimme
als MP3, Neustart des Spielservers. Am 30.12.2026 in einem Cluster hinter ingress-nginx ausgerollt und von außen geprüft
(Zertifikat, Zugangssperre, Musik, WebSocket, Koppeln); noch keinen Abend lang darüber gespielt.

