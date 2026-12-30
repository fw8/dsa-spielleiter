/**
 * Rahmen des Tunnels zwischen Vermittler (im Netz) und Host (Rechner mit Spielserver und Stimme).
 * Der Host verbindet sich per WebSocket nach außen; darüber laufen alle Anfragen der Handys und der Bühne.
 * Steuerung als Text (JSON), Antwortkörper als Binär-Rahmen: 4 Bytes Nummer der Anfrage, dann die Daten.
 */

/** Vom Vermittler an den Host. */
export type ZumHost =
  /** Ein Abruf (immer GET); `pfad` ohne das Präfix /s/<kürzel>, mit Suchteil. */
  | { typ: "anfrage"; id: number; pfad: string; kopf: Record<string, string> }
  /** Der Abrufende ist weg, der Rest der Antwort wird nicht mehr gebraucht. */
  | { typ: "abbruch"; id: number }
  | { typ: "ws_auf"; id: number; pfad: string }
  | { typ: "ws_text"; id: number; text: string }
  | { typ: "ws_zu"; id: number }
  /** Antwort auf `koppeln`: ob unter dem Code ein Bildschirm gewartet hat. */
  | { typ: "gekoppelt"; code: string; ok: boolean };

/** Vom Host an den Vermittler. */
export type VomHost =
  | { typ: "antwort"; id: number; status: number; kopf: Record<string, string | string[]> }
  | { typ: "ende"; id: number }
  | { typ: "abbruch"; id: number }
  | { typ: "ws_text"; id: number; text: string }
  /** Der Spielserver hat die Verbindung geschlossen; der Code (z. B. 4001, unbekannter Link) geht an die Ansicht weiter. */
  | { typ: "ws_zu"; id: number; code: number }
  /** Der Bildschirm, der unter diesem Code wartet, soll die Bühne dieses Spiels zeigen; `ziel` ab dem Spiel, z. B. /?t=<token>. */
  | { typ: "koppeln"; code: string; ziel: string };

/** Kürzel eines Spiels in der Adresse: /s/<kürzel>/ */
export const KUERZEL = /^[a-z0-9]{4,16}$/;
/** Ohne Zeichen, die man beim Abtippen verwechselt (0/o, 1/l/i). */
const KUERZEL_ZEICHEN = "abcdefghjkmnpqrstuvwxyz23456789";
export const CODE_ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export function wuerfle(zeichen: string, laenge: number, zufall: (n: number) => Uint8Array): string {
  // Verwerfen statt Rest nehmen, sonst wären die ersten Zeichen häufiger.
  const grenze = 256 - (256 % zeichen.length);
  let text = "";
  while (text.length < laenge) for (const b of zufall(laenge)) if (b < grenze && text.length < laenge) text += zeichen[b % zeichen.length];
  return text;
}
export const neuesKuerzel = (zufall: (n: number) => Uint8Array): string => wuerfle(KUERZEL_ZEICHEN, 6, zufall);

export function koerperRahmen(id: number, daten: Uint8Array): Buffer {
  const rahmen = Buffer.allocUnsafe(4 + daten.length);
  rahmen.writeUInt32BE(id, 0);
  rahmen.set(daten, 4);
  return rahmen;
}

/** Kopfzeilen, die nur für eine einzelne Verbindung gelten und nicht durch den Tunnel gehören. */
export const NUR_JE_VERBINDUNG = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer"]);
