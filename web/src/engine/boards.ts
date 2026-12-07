// Boards für Hardware-Blöcke: Welche Pins was können, wie verbunden wird, was die Firmware kann.
// Ist ein Gerät verbunden, gelten seine eigenen Angaben (IO_PINS); sonst das Board, das im Modell eingestellt ist.
import { Cap, CAPTURE_VALUES, ESP32S3, pinNote as espNote, type IoCaps } from './io';

export type BoardId = 'esp32s3' | 'mega2560';
export interface Board {
  id: BoardId;
  name: string;
  /** usb: WebUSB (eigene USB-Schnittstelle der Firmware), serial: Web Serial (USB-Seriell-Wandler des Boards) */
  transport: 'usb' | 'serial';
  caps: IoCaps;
  /** So viele Messwerte fasst das Gerät beim Aufzeichnen (alle Pins zusammen) */
  captureValues: number;
  /** Abtastraten beim Aufzeichnen: höchstens diese Rate, beim Mega nur Teiler von 1000 Hz */
  captureRate: (rate: number, pins: number) => string | undefined;
  /** Rechnet Modelle auf dem Gerät (Auf Gerät) */
  models: boolean;
  /** Hinweis zu einem Pin mit Sonderrolle (kein Fehler) */
  pinNote: (pin: number) => string | undefined;
  /** Name des Pins auf der Platine */
  pinName: (pin: number) => string;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const FREE = 255;

/** PWM-Pins des Mega je 16-Bit-Timer (Gruppe = Nummer des Timers). Timer 0 (millis) und Timer 2 bleiben frei */
export const MEGA_PWM: Record<number, number[]> = { 1: [11, 12], 3: [2, 3, 5], 4: [6, 7, 8], 5: [44, 45, 46] };
/** Servos am Mega: über Timer 5 (wie die Arduino-Servo-Bibliothek), an jedem digitalen Pin */
export const MEGA_SERVO_TIMER = 5;
/** Pins mit externem Interrupt: Pulszähler (Drehzahl) */
export const MEGA_COUNT = [2, 3, 18, 19, 20, 21];
const megaGroup = (pin: number) => Number(Object.keys(MEGA_PWM).find(g => MEGA_PWM[+g].includes(pin)) ?? FREE);
/** Arduino Mega 2560 (wie firmware/mega2560/src/io.cpp): D2…D53 digital und Servo, A0…A15 = Pin 54…69 auch analog. D0/D1: serielle Verbindung */
export const MEGA2560: IoCaps = { timers: 4, channels: 11, minHz: 1, maxHz: 40000, servoGroup: MEGA_SERVO_TIMER,
  pins: [...range(2, 53), ...range(54, 69)].map(pin => ({ pin, caps: Cap.DI | Cap.DO | Cap.SERVO | (pin >= 54 ? Cap.AI : 0) | (megaGroup(pin) !== FREE ? Cap.PWM : 0) | (MEGA_COUNT.includes(pin) ? Cap.CNT : 0), group: megaGroup(pin) })) };

export const BOARDS: Record<BoardId, Board> = {
  esp32s3: { id: 'esp32s3', name: 'ESP32-S3', transport: 'usb', caps: ESP32S3, captureValues: CAPTURE_VALUES, models: true, pinNote: espNote, pinName: pin => `GPIO ${pin}`,
    captureRate: (rate, pins) => rate * pins < 611 || rate * pins > 83333 ? 'Abtastrate mal Zahl der Eingänge muss zwischen 611 und 83333 Hz liegen' : undefined },
  mega2560: { id: 'mega2560', name: 'Arduino Mega 2560', transport: 'serial', caps: MEGA2560, captureValues: 1500, models: false,
    pinName: pin => (pin >= 54 && pin <= 69 ? `A${pin - 54}` : `D${pin}`),
    pinNote: pin => pin >= 54 && pin <= 69 ? `Pin ${pin} ist A${pin - 54} auf der Platine (analoge Eingänge: 10 Bit, auf 0 … 4095 hochgerechnet, Schritte von 4)`
      : pin === 13 ? 'An Pin 13 sitzt die LED „L“ der Platine'
      : MEGA_PWM[MEGA_SERVO_TIMER].includes(pin) ? `Pin ${pin} hängt an Timer 5: mit Servos im Modell geht er nicht als PWM-Ausgang`
      : pin === 20 || pin === 21 ? `Pin ${pin} ist auch I²C (SDA/SCL) und hat auf der Platine Pull-ups` : undefined,
    captureRate: (rate, pins) => !Number.isInteger(1000 / rate) ? 'Arduino Mega: Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100, …)'
      : rate * pins > 4000 ? 'Arduino Mega: Abtastrate mal Zahl der Eingänge höchstens 4000 Hz' : undefined },
};
export const DEFAULT_BOARD: BoardId = 'esp32s3';
/** Board zur Kennung (aus dem Modell oder von INFO); unbekannt oder leer: ESP32-S3 (ältere Firmware meldet keins) */
export const boardOf = (id?: string): Board => BOARDS[id as BoardId] ?? BOARDS[DEFAULT_BOARD];
export const isBoard = (id: unknown): id is BoardId => typeof id === 'string' && id in BOARDS;
