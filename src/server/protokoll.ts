import type { Ereignis } from "../modell.js";
import type { HeldEingabe } from "../spiel/heldenerschaffung.js";
import type { Regelwerk } from "../regeln/regelwerk.js";
import type { Sicht } from "../spiel/spiel.js";

/** Nachrichten vom Server an eine Ansicht. */
export type VomServer =
  /** Die Regeldaten für die Heldenerschaffung; kommt als Erstes nach dem Verbinden. */
  | { typ: "regelwerk"; regelwerk: Regelwerk }
  | { typ: "sicht"; sicht: Sicht }
  | { typ: "verlauf"; ereignisse: Ereignis[] }
  | { typ: "ereignis"; ereignis: Ereignis }
  /** Erzählung im Entstehen; `null` verwirft das bisher Gezeigte. */
  | { typ: "teil"; text: string | null }
  | { typ: "status"; beschaeftigt: boolean }
  /** Jemand hat den Server für sich würfeln lassen: die Tischansicht lässt Würfel rollen. */
  | { typ: "wuerfelklang" }
  /** Spieler-Links, die der Tisch gerade als QR-Code zeigt. Nur an Tischansicht und Leitung, nur auf deren Wunsch. */
  | { typ: "qr"; codes: QrCode[] }
  /** Eine Erzählung liegt als Ton bereit: `teile` Stücke unter /sprache/<ereignisId>/<n>. Nur an die Tischansicht. */
  | { typ: "sprache"; ereignisId: number; teile: number }
  | { typ: "hinweis"; text: string }
  | { typ: "fehler"; text: string };

/** Nachrichten einer Ansicht an den Server. */
export type VomClient =
  /** `fuerAlle`: gilt für die ganze Gruppe, der Spielleiter wartet nicht auf die anderen. */
  | { typ: "aktion"; text: string; fuerAlle?: boolean }
  /** Der Spieler will gerade nichts tun. */
  | { typ: "keine_reaktion" }
  | { typ: "wurf"; anforderungId: number; ergebnis: number }
  /** Der Server würfelt den offenen Wurf für den Spieler; das Ergebnis zählt sofort. */
  | { typ: "wuerfle_fuer_mich"; anforderungId: number }
  /** Alle Würfel eines Helden für eine Kampfrunde; je nach Karte fehlen einzelne. Nur die Augen. */
  | { typ: "kampfwurf"; anforderungId: number; attacke?: number; parade?: number; trefferpunkte?: number }
  | { typ: "held_erschaffen"; eingabe: HeldEingabe }
  /** Markt vor dem Aufbruch. */
  | { typ: "handeln"; was: "kaufen" | "verkaufen"; name: string }
  /** Spielstein auf der Karte verschieben: Spieler nur den eigenen Helden (ohne `id`), die Leitung jeden. */
  | { typ: "bewegen"; id?: string; x: number; y: number }
  // Nur die Leitung:
  | { typ: "spieler_anlegen"; name: string }
  | { typ: "spieler_entfernen"; spielerId: string }
  | { typ: "starten" }
  | { typ: "anforderung_abbrechen"; anforderungId: number }
  /** Erzählstufe für Kampfrunden; darf auch die Tischansicht setzen. */
  | { typ: "kampfstil"; stil: "knapp" | "normal" | "episch" }
  /** Auf die Reaktion aller Spieler warten oder nicht; Tischansicht und Leitung. */
  | { typ: "abwarten"; an: boolean }
  /** Der Spielleiter macht weiter, ohne auf die Übrigen zu warten; Tischansicht und Leitung. */
  | { typ: "nicht_warten" }
  /** Tischansicht: ob sie Erzählungen gerade laut vorliest. */
  | { typ: "vorlesen"; an: boolean }
  /** Tischansicht: alles bis zu dieser Erzählung ist vorgelesen oder abgebrochen. */
  | { typ: "vorgelesen"; ereignisId: number }
  /** Zeigt (oder verbirgt) den Link eines Spielers als QR-Code auf der Tischansicht. */
  | { typ: "qr_zeigen"; spielerId: string; an: boolean }
  | { typ: "erneut" };

export interface QrCode {
  spielerId: string;
  name: string;
  link: string;
}
