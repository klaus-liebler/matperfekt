// Einheitliche Prüfung der Firmware für alle Boards (ESP32-S3, STM32G431, Arduino Mega): Die App setzt die mitgelieferte
// Fassung voraus (Klaus, 8.12.2026: keine Rückfälle für ältere Firmware). Ist das Gerät älter oder anders, geht nichts
// außer „Firmware aktualisieren“ (Dialog mit dem Flash-Weg des Boards: ESP32-S3 ROM-Bootloader, STM32G431 DFU, Mega
// Arduino-Bootloader). Neuere Firmware als mitgeliefert (Entwicklung) ist erlaubt.
import { boardOf } from '../engine/boards';
import { firmwareState } from './esp-flasher';
import { FIRMWARES } from './firmware-dir';

type Shipped = Record<string, { firmware: string } | undefined>;

/** Meldung, wenn die Firmware des Geräts nicht reicht; undefined: aktuell (oder keine mitgeliefert, Entwicklung ohne Bild) */
export function firmwareProblem(info: { firmware?: string; board?: string }, shipped: Shipped = FIRMWARES): string | undefined {
  const board = boardOf(info.board), want = shipped[board.firmware]?.firmware;
  if (!want) return undefined;
  const state = firmwareState(info.firmware, want);
  if (state === 'same' || state === 'newer') return undefined;
  return `${board.name}: Die Firmware auf dem Gerät (${info.firmware || 'ältere Fassung ohne Kennung'}) ist nicht die aktuelle (${want}). `
    + 'Bitte erst „Firmware aktualisieren“: Echtzeit, Auf Gerät, Aufzeichnen und IO-Monitor gehen nur mit der aktuellen Firmware.';
}
