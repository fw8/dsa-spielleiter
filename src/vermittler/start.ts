/**
 * Startet den Vermittler (siehe docs/online.md): VERMITTLER_TOKEN ist der Host-Token, PORT der Port (Standard 8080).
 * Davor gehört ein Ingress mit Zertifikat; der Vermittler selbst spricht nur http.
 */
import { erstelleVermittler } from "./vermittler.js";

const hostToken = process.env.VERMITTLER_TOKEN ?? "";
if (!hostToken) {
  console.error("VERMITTLER_TOKEN fehlt: der Token, mit dem sich ein Host anmeldet (mindestens 16 Zeichen).");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8080);
const server = erstelleVermittler({ hostToken });
server.listen(port, "0.0.0.0", () => console.log(`Vermittler lauscht auf Port ${port}.`));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
