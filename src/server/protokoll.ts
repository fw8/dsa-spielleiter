import type { Eigenschaft, Ereignis } from "../modell.js";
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
  /** Jemand hat den Server für sich würfeln lassen: die Bühne lässt Würfel rollen. */
  | { typ: "wuerfelklang" }
  /** Spieler-Links, die die Bühne gerade als QR-Code zeigt. Nur an Bühne und Leitung, nur auf Wunsch der Leitung. */
  | { typ: "qr"; codes: QrCode[] }
  /**
   * Eine Erzählung liegt als Ton bereit: je Satz ein Stück unter /sprache/<ereignisId>/<n>, `saetze` ist der Wortlaut
   * dazu (Untertitel). Nur an Ansichten, die vorlesen. Kommt dieselbe Erzählung noch einmal, will jemand sie wieder hören.
   */
  | { typ: "sprache"; ereignisId: number; saetze: string[] }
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
  /** Abenteuer mit fertigen Helden: einen davon nehmen. */
  | { typ: "held_waehlen"; heldId: string }
  /** Markt vor dem Aufbruch. */
  | { typ: "handeln"; was: "kaufen" | "verkaufen"; name: string }
  /** Stufenanstieg eintragen; `wurf` ist der selbst geworfene W6, ohne Angabe würfelt der Server. */
  | { typ: "steigern"; eigenschaft?: Eigenschaft; kampfwert?: "attacke" | "parade"; energie: "lebensenergie" | "astralenergie"; wurf?: number }
  /** Spielstein auf der Karte verschieben: Spieler nur den eigenen Helden (ohne `id`), die Leitung jeden. */
  | { typ: "bewegen"; id?: string; x: number; y: number }
  // Nur die Leitung:
  | { typ: "spieler_anlegen"; name: string }
  | { typ: "spieler_entfernen"; spielerId: string }
  | { typ: "starten" }
  | { typ: "anforderung_abbrechen"; anforderungId: number }
  /** Erzählstufe für Kampfrunden; darf jeder am Tisch setzen. */
  | { typ: "kampfstil"; stil: "knapp" | "normal" | "episch" }
  /** Der Spielleiter macht weiter, ohne auf die Übrigen zu warten; darf jeder am Tisch. */
  | { typ: "nicht_warten" }
  /** Ob diese Ansicht Erzählungen gerade laut vorliest: die Bühne, oder ein Handy mit "Ton an diesem Gerät". */
  | { typ: "vorlesen"; an: boolean }
  /** Alles bis zu dieser Erzählung ist an dieser Ansicht vorgelesen oder abgebrochen. */
  | { typ: "vorgelesen"; ereignisId: number }
  /**
   * Autopilot: Eine KI spielt den Helden weiter, solange der Spieler kurz weg ist. Der Spieler schaltet für sich
   * selbst (ohne `spielerId`), die Leitung für jeden.
   */
  | { typ: "autopilot"; an: boolean; spielerId?: string }
  /** Wie laut die Bühne die Hintergrundmusik spielt; darf jeder am Tisch. */
  | { typ: "musik"; stufe: "aus" | "leise" | "normal" }
  /** Eine Erzählung, die alle kennen, noch einmal hören: am eigenen Gerät, wenn es Ton hat, sonst auf der Bühne. */
  | { typ: "nochmal_vorlesen"; ereignisId: number }
  /** Zeigt (oder verbirgt) den Link eines Spielers als QR-Code auf der Bühne; ohne `spielerId` die Links aller. */
  | { typ: "qr_zeigen"; spielerId?: string; an: boolean }
  | { typ: "erneut" };

export interface QrCode {
  spielerId: string;
  name: string;
  link: string;
}
