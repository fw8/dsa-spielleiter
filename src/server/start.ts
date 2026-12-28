import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ladeAbenteuer } from "../abenteuer/laden.js";
import { hausregelFuer, liesHausregel, mitHausregel } from "../regeln/hausregel.js";
import { ladeRegelwerk } from "../regeln/laden.js";
import { AttrappenLlm } from "../meister/attrappe.js";
import { ClaudeCodeMeister } from "../meister/claudecode.js";
import { AnthropicLlm, Meister } from "../meister/meister.js";
import { Runde } from "../spiel/runde.js";
import { Speicher } from "../spiel/speicher.js";
import { Spiel } from "../spiel/spiel.js";
import { bindeAnAbenteuer } from "../spiel/zuordnung.js";
import { existsSync, readdirSync } from "node:fs";
import { ladeAussprache, starteSprachserver, Vorleser } from "../sprache/vorleser.js";
import { musikstuecke } from "./musik.js";
import { ApiVertreter, ClaudeCodeVertreter } from "../meister/vertreter.js";
import { MITLAEUFER } from "../spiel/autopilot.js";
import { erstelleServer } from "./server.js";

const wurzel = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// Eigene Einstellungen des Rechners (Pfade, Stimme) stehen in einer .env neben package.json; sie gehört nicht ins Repo.
if (existsSync(join(wurzel, ".env"))) process.loadEnvFile(join(wurzel, ".env"));
const port = Number(process.env.DSA_PORT ?? 3000);

// Die Werte aus dem Regelbuch liegen wie das Abenteuer nur lokal vor.
ladeRegelwerk(process.env.DSA_REGELWERK ?? join(wurzel, "material", "aufbereitet", "regelwerk.json"));
const original = ladeAbenteuer(
  process.env.DSA_ABENTEUER ?? join(wurzel, "material", "aufbereitet", "silvanas-befreiung.json"),
);
const speicher = new Speicher(process.env.DSA_DB ?? join(wurzel, "spiel.sqlite"));
bindeAnAbenteuer(speicher, original);
const hausregel = hausregelFuer(speicher, liesHausregel(process.env.DSA_HAUSREGEL));
const abenteuer = mitHausregel(original, hausregel);
const spiel = new Spiel(abenteuer, speicher);
// Wie der Spielleiter das Sprachmodell erreicht: "api" (Claude-API), "claude-code"
// (lokal installiertes Claude Code mit dessen Login) oder "attrappe" (gar nicht).
const weg = process.env.DSA_MEISTER ?? "api";
if (!["api", "claude-code", "attrappe"].includes(weg)) throw new Error(`Unbekannter Wert für DSA_MEISTER: ${weg}`);
const meister =
  weg === "claude-code"
    ? new ClaudeCodeMeister(abenteuer, spiel, speicher)
    : new Meister(abenteuer, spiel, speicher, weg === "attrappe" ? new AttrappenLlm() : new AnthropicLlm());
const runde = new Runde(spiel, meister);
// Wer für Spieler auf Autopilot spricht, erreicht das Modell auf demselben Weg wie der Spielleiter (DSA_AUTOPILOT_MODELL).
const vertreter = weg === "claude-code" ? new ClaudeCodeVertreter() : weg === "api" ? new ApiVertreter() : MITLAEUFER;

// Sprachausgabe: lokal über sprache/sprachserver.py (mlx-audio, Voxtral). DSA_SPRACHE_PYTHON nennt
// ein Python mit mlx-audio; ohne diese Angabe bleibt die Sprache aus. DSA_SPRACHE=aus schaltet sie ab,
// DSA_SPRACHE_URL nutzt stattdessen einen schon laufenden Sprachserver.
const python = process.env.DSA_SPRACHE_PYTHON ?? "";
let sprachUrl = process.env.DSA_SPRACHE_URL;
let spracheBereit: Promise<boolean> | undefined;
if (process.env.DSA_SPRACHE !== "aus" && !sprachUrl && existsSync(python)) {
  const s = starteSprachserver(python, join(wurzel, "sprache", "sprachserver.py"), Number(process.env.DSA_SPRACHE_PORT ?? 8791));
  sprachUrl = s.url;
  spracheBereit = s.bereit;
}
const vorleser =
  process.env.DSA_SPRACHE !== "aus" && sprachUrl
    ? new Vorleser({
        url: sprachUrl,
        stimme: process.env.DSA_STIMME ?? "de_male",
        aussprache: ladeAussprache(process.env.DSA_AUSSPRACHE ?? join(wurzel, "material", "aufbereitet", "aussprache.tsv")),
      })
    : undefined;
const adressen = Object.values(networkInterfaces())
  .flat()
  .filter((n) => n && n.family === "IPv4" && !n.internal)
  .map((n) => n!.address);
// Online über einen Tunnel zum Mac (Tailscale Funnel, Cloudflare Tunnel): DSA_BASIS_URL nennt die Adresse, unter der
// der Server von außen zu erreichen ist. Dann gelten alle Links dafür, und ohne gültigen Link gibt es nichts zu sehen.
const oeffentlich = oeffentlicheAdresse(process.env.DSA_BASIS_URL);
const basis = oeffentlich ?? `http://${adressen[0] ?? "localhost"}:${port}`;

// Bilder zum Abenteuer liegen wie das übrige Material nur lokal: szene-<szeneId>.png npc-<vorlageId>.png, zettel-<id>.png.
const bilderVerzeichnis = process.env.DSA_BILDER ?? join(wurzel, "material", "bilder", abenteuer.id);
const bilder = existsSync(bilderVerzeichnis)
  ? readdirSync(bilderVerzeichnis).filter((d) => /^(szene|npc|zettel)-[\w-]+\.png$/.test(d)).map((d) => d.slice(0, -4))
  : [];
spiel.setzeBilder(bilder);

// Hintergrundmusik für die Bühne, für alle Abenteuer dieselbe: je Stimmung ein Stück oder mehrere (erkunden.mp3, kampf-2.ogg ...).
const musikVerzeichnis = process.env.DSA_MUSIK ?? join(wurzel, "material", "musik");
const stimmungen = [...musikstuecke(musikVerzeichnis).keys()];

const { server, leitungToken, buehnenPfad } = erstelleServer({
  spiel,
  runde,
  meister,
  speicher,
  vorleser,
  vertreter,
  basisUrl: basis,
  online: !!oeffentlich,
  webVerzeichnis: join(wurzel, "web", "dist"),
  bilderVerzeichnis,
  musikVerzeichnis,
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Abenteuer: ${abenteuer.titel}`);
  if (hausregel.length || process.env.DSA_HAUSREGEL) console.log(`Hausregel in diesem Spielstand: ${hausregel.join(", ") || "aus (steht seit Spielbeginn fest)"}`);
  console.log(`Spielleiter: ${{ api: "Claude-API", "claude-code": "lokales Claude Code", attrappe: "Attrappe, kein Sprachmodell" }[weg]}`);
  if (oeffentlich) console.log(`Online: von außen erreichbar unter ${oeffentlich} (Tunnel auf Port ${port}); ohne gültigen Link gibt es nichts zu sehen.`);
  console.log(`Leitung (Spieler anlegen, starten): ${basis}/?t=${leitungToken}`);
  console.log(`Bühne (Fernseher, ohne Bedienung):  ${basis}${buehnenPfad}`);
  console.log(bilder.length > 0 ? `Bilder: ${bilder.length} aus ${bilderVerzeichnis}` : "Bilder: keine");
  console.log(stimmungen.length ? `Musik: ${stimmungen.join(", ")} aus ${musikVerzeichnis}` : "Musik: keine");
  if (!vorleser) console.log("Sprachausgabe: aus");
  else if (!spracheBereit) console.log(`Sprachausgabe: ${sprachUrl}`);
  else {
    console.log("Sprachausgabe: Stimme wird geladen …");
    void spracheBereit.then((ok) => console.log(ok ? "Sprachausgabe: bereit" : "Sprachausgabe: Sprachserver ist nicht gestartet"));
  }
  // Ein unterbrochener Zug wird nach dem Neustart fortgesetzt.
  void runde.anstossen();
});

/** Nur Protokoll und Rechner zählen; ein Pfad oder ein Schrägstrich am Ende fällt weg. */
function oeffentlicheAdresse(angabe: string | undefined): string | undefined {
  if (!angabe?.trim()) return undefined;
  let adresse: URL;
  try {
    adresse = new URL(angabe.trim());
  } catch {
    throw new Error(`DSA_BASIS_URL ist keine Adresse: ${angabe} (erwartet etwa https://mein-mac.beispiel.ts.net)`);
  }
  if (!["http:", "https:"].includes(adresse.protocol)) throw new Error(`DSA_BASIS_URL muss mit http:// oder https:// beginnen: ${angabe}`);
  return adresse.origin;
}
