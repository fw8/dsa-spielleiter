# Online spielen: Mitspieler von außen

Der Spielserver bleibt auf dem eigenen Rechner (dort laufen Stimme und Spielleiter). Ein Tunnel macht ihn von außen
erreichbar; einen eigenen Server im Netz braucht es nicht. Der Spielserver muss nur wissen, unter welcher Adresse er
von außen zu sehen ist.

## Was sich im Online-Betrieb ändert

Eingeschaltet wird er mit der öffentlichen Adresse: `DSA_BASIS_URL=https://…` oder `pnpm spiel <name> --online https://…`
(gilt für diesen Start; dauerhaft als `basisUrl` in `spiele/<name>.json`). Dann gilt:

- Alle Links und QR-Codes zeigen auf die öffentliche Adresse, auch für die Mitspieler am Tisch.
- Ohne gültigen Link gibt es nichts zu sehen. Auch die Bühne hat jetzt einen Link mit Token; die Konsole und die
  Leitung nennen ihn. Bilder, Stimme und Musik bekommt nur ein Browser, der die Seite mit einem gültigen Link geöffnet
  hat (Cookie). Wer Cookies ganz sperrt, spielt ohne Bilder und Ton.
- Der Link ist der einzige Schlüssel: nicht öffentlich posten. Wer den Link eines Spielers hat, spielt dessen Helden.
  Einen Spieler zu entfernen macht seinen Link ungültig.

Ohne `DSA_BASIS_URL` bleibt im WLAN alles wie bisher (Bühne ohne Token).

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

Noch nicht echt über einen Tunnel gespielt: Geprüft ist der Online-Betrieb nur lokal im Browser.

## Andere Tunnel

Jeder Tunnel, der HTTPS und WebSockets auf den lokalen Port leitet, geht genauso, etwa Cloudflare Tunnel
(`cloudflared tunnel --url http://localhost:3001` gibt eine Zufallsadresse, die bei jedem Start wechselt; eine feste
braucht eine eigene Domain). Die Adresse wieder mit `--online` nennen.
