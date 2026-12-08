// Boards für Hardware-Blöcke: Welche Pins was können, wie verbunden wird, was die Firmware kann.
// Ist ein Gerät verbunden, gelten seine eigenen Angaben (IO_PINS); sonst das Board, das im Modell eingestellt ist.
import { Cap, CAPTURE_VALUES, ESP32S3, pinNote as espNote, type IoCaps } from './io';

export type BoardId = 'esp32s3' | 'mega2560' | 'stm32g431-mini' | 'stm32g431-weact';
export interface Board {
  id: BoardId;
  name: string;
  /** usb: WebUSB (eigene USB-Schnittstelle der Firmware), serial: Web Serial (USB-Seriell-Wandler des Boards) */
  transport: 'usb' | 'serial';
  /** Wie die App die Firmware flasht: esp (ROM-Bootloader über Web Serial), stk500 (Arduino-Bootloader), dfu (ROM-Bootloader
   *  des STM32 über WebUSB, DfuSe). Ordner der mitgelieferten Firmware: public/firmware/<firmware>/ */
  flasher: 'esp' | 'stk500' | 'dfu';
  firmware: 'esp32s3' | 'mega2560' | 'stm32g431';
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

/** STM32G431: Pinnummer = Port · 16 + Nummer (PA0 = 0, PB0 = 16, PC0 = 32, PF0 = 80), wie firmware/stm32g431/src/board.hpp */
export const stmPin = (port: string, n: number) => ('ABCDEFG'.indexOf(port)) * 16 + n;
export const stmPinName = (pin: number) => `P${'ABCDEFG'[pin >> 4]}${pin & 15}`;
const G = { DI: Cap.DI, DO: Cap.DO, AI: Cap.AI, PWM: Cap.PWM | Cap.SERVO };
/** [Pin, Fähigkeiten, Timer (PWM-Gruppe, 0: keiner)] */
type StmPin = [string, number, number];
const stmCaps = (pins: StmPin[]): IoCaps => {
  const list = pins.map(([name, caps, timer]) => ({ pin: stmPin(name[1], +name.slice(2)), caps, group: timer || FREE }));
  return { timers: new Set(list.filter(p => p.group !== FREE).map(p => p.group)).size, channels: list.filter(p => p.group !== FREE).length,
    minHz: 1, maxHz: 40000, pins: list };
};
/** HSOS_MiniG431 (Platine HSOS_MiniG431.kicad_pcb): Pins an den Stiftleisten, Motortreiber, Servo-Ausgängen und Steckern */
export const G431_MINI: IoCaps = stmCaps([
  ['PA0', G.DO | G.PWM, 2], ['PA1', G.DI | G.DO | G.AI | G.PWM, 2], ['PA4', G.DI | G.DO | G.AI, 0], ['PA5', G.DI | G.DO | G.AI, 0],
  ['PA6', G.DI | G.DO | G.AI | G.PWM, 3], ['PA7', G.DI | G.DO | G.AI | G.PWM, 3], ['PA8', G.DI | G.DO | G.PWM, 1], ['PA15', G.DI | G.DO | G.PWM, 8],
  ['PB0', G.DI | G.DO | G.AI | G.PWM, 3], ['PB1', G.DI | G.DO | G.AI | G.PWM, 3], ['PB2', G.DI | G.DO | G.AI, 0], ['PB3', G.DI | G.DO, 0],
  ['PB5', G.DI | G.DO | G.PWM, 17], ['PB7', G.DI | G.DO | G.PWM, 4], ['PB10', G.DI | G.DO | G.PWM, 2], ['PB11', G.DI | G.AI, 0],
  ['PB12', G.DI | G.DO | G.AI, 0], ['PB13', G.DI | G.DO, 0], ['PB14', G.DO | G.PWM, 15], ['PB15', G.DO | G.PWM, 15],
  ['PC4', G.DI | G.DO | G.AI, 0], ['PC10', G.DI | G.DO, 0], ['PC11', G.DI | G.DO, 0], ['PC13', G.DI, 0], ['PC14', G.DI | G.DO, 0],
  ['PC15', G.DI | G.DO, 0], ['PF0', G.DI | G.DO | G.AI, 0], ['PF1', G.DI | G.DO | G.AI, 0],
]);
/** WeAct STM32G431 Core Board: alle Pins außer USB, SWD und den Quarzen */
export const G431_WEACT: IoCaps = stmCaps([
  ['PA0', G.DI | G.DO | G.AI | G.PWM, 2], ['PA1', G.DI | G.DO | G.AI | G.PWM, 2], ['PA2', G.DI | G.DO | G.AI | G.PWM, 15], ['PA3', G.DI | G.DO | G.AI | G.PWM, 15],
  ['PA4', G.DI | G.DO | G.AI, 0], ['PA5', G.DI | G.DO | G.AI, 0], ['PA6', G.DI | G.DO | G.AI | G.PWM, 3], ['PA7', G.DI | G.DO | G.AI | G.PWM, 3],
  ['PA8', G.DI | G.DO | G.PWM, 1], ['PA9', G.DI | G.DO | G.PWM, 1], ['PA10', G.DI | G.DO | G.PWM, 1], ['PA15', G.DI | G.DO | G.PWM, 8],
  ['PB0', G.DI | G.DO | G.AI | G.PWM, 3], ['PB1', G.DI | G.DO | G.AI | G.PWM, 3], ['PB2', G.DI | G.DO | G.AI, 0], ['PB3', G.DI | G.DO, 0],
  ['PB4', G.DI | G.DO | G.PWM, 16], ['PB5', G.DI | G.DO | G.PWM, 17], ['PB6', G.DI | G.DO | G.PWM, 4], ['PB7', G.DI | G.DO | G.PWM, 4],
  ['PB8', G.DI, 0], ['PB9', G.DI | G.DO | G.PWM, 4], ['PB10', G.DI | G.DO | G.PWM, 2], ['PB11', G.DI | G.DO | G.AI | G.PWM, 2],
  ['PB12', G.DI | G.DO | G.AI, 0], ['PB13', G.DI | G.DO, 0], ['PB14', G.DI | G.DO | G.AI, 0], ['PB15', G.DI | G.DO | G.AI, 0],
  ['PC4', G.DI | G.DO | G.AI, 0], ['PC6', G.DO, 0], ['PC10', G.DI | G.DO, 0], ['PC11', G.DI | G.DO, 0], ['PC13', G.DI, 0],
]);
/** So viele Messwerte fasst der Heap des STM32G431 beim Aufzeichnen (MP_CAPTURE_VALUES in firmware/stm32g431/CMakeLists.txt) */
export const G431_CAPTURE_VALUES = 6000;
const g431Rate = (rate: number, pins: number) => !Number.isInteger(1000 / rate) ? 'STM32G431: Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100, …)'
  : pins > 8 ? 'STM32G431: höchstens 8 analoge Eingänge' : undefined;
const g431Note = (mini: boolean) => (pin: number) => {
  const timer = (mini ? G431_MINI : G431_WEACT).pins.find(p => p.pin === pin)?.group;
  const shared = timer && timer !== FREE ? `PWM an Timer ${timer}: alle Pins dieses Timers haben dieselbe Frequenz (Servos: 50 Hz)` : undefined;
  return (mini ? miniNote(pin) : weactNote(pin)) ?? shared;
};
const miniNote = (pin: number): string | undefined => ({
  [stmPin('A', 0)]: 'PA0 ist der Servo-Ausgang 3 (über 74AHCT125 auf 5 V): nur Ausgang',
  [stmPin('B', 14)]: 'PB14 ist der Servo-Ausgang 1 (über 74AHCT125 auf 5 V): nur Ausgang',
  [stmPin('B', 15)]: 'PB15 ist der Servo-Ausgang 2 (über 74AHCT125 auf 5 V): nur Ausgang',
  [stmPin('A', 6)]: 'PA6 steuert Motor 1 (RZ7899, Eingang FI)', [stmPin('A', 7)]: 'PA7 steuert Motor 1 (RZ7899, Eingang BI)',
  [stmPin('B', 0)]: 'PB0 steuert Motor 2 (RZ7899, Eingang FI)', [stmPin('B', 1)]: 'PB1 steuert Motor 2 (RZ7899, Eingang BI)',
  [stmPin('B', 11)]: 'PB11 misst die Motorspannung VM über einen Teiler 15 kΩ / 115 kΩ (4095 ≈ 25 V)',
  [stmPin('C', 13)]: 'PC13 ist der Taster USER: gedrückt = 1',
  [stmPin('B', 10)]: 'PB10 ist der 1-Wire-Anschluss (Pull-up 4,7 kΩ)',
  [stmPin('A', 8)]: 'PA8 ist SDA am Grove-Stecker (Pull-up 2,2 kΩ)', [stmPin('C', 4)]: 'PC4 ist SCL am Grove-Stecker (Pull-up 2,2 kΩ)',
  [stmPin('A', 15)]: 'PA15 ist SCL von I2C1 (Pull-up 2,2 kΩ)', [stmPin('B', 7)]: 'PB7 ist SDA von I2C1 (Pull-up 2,2 kΩ)',
} as Record<number, string>)[pin];
const weactNote = (pin: number): string | undefined => ({
  [stmPin('C', 6)]: 'An PC6 sitzt die LED des Boards',
  [stmPin('C', 13)]: 'PC13 ist der Taster KEY', [stmPin('B', 8)]: 'PB8 ist der Taster BOOT0 (beim Einschalten nicht drücken)',
} as Record<number, string>)[pin];

export const BOARDS: Record<BoardId, Board> = {
  esp32s3: { id: 'esp32s3', name: 'ESP32-S3', transport: 'usb', flasher: 'esp', firmware: 'esp32s3', caps: ESP32S3, captureValues: CAPTURE_VALUES, models: true, pinNote: espNote, pinName: pin => `GPIO ${pin}`,
    captureRate: (rate, pins) => rate * pins < 611 || rate * pins > 83333 ? 'Abtastrate mal Zahl der Eingänge muss zwischen 611 und 83333 Hz liegen' : undefined },
  mega2560: { id: 'mega2560', name: 'Arduino Mega 2560', transport: 'serial', flasher: 'stk500', firmware: 'mega2560', caps: MEGA2560, captureValues: 1500, models: false,
    pinName: pin => (pin >= 54 && pin <= 69 ? `A${pin - 54}` : `D${pin}`),
    pinNote: pin => pin >= 54 && pin <= 69 ? `Pin ${pin} ist A${pin - 54} auf der Platine (analoge Eingänge: 10 Bit, auf 0 … 4095 hochgerechnet, Schritte von 4)`
      : pin === 13 ? 'An Pin 13 sitzt die LED „L“ der Platine'
      : MEGA_PWM[MEGA_SERVO_TIMER].includes(pin) ? `Pin ${pin} hängt an Timer 5: mit Servos im Modell geht er nicht als PWM-Ausgang`
      : pin === 20 || pin === 21 ? `Pin ${pin} ist auch I²C (SDA/SCL) und hat auf der Platine Pull-ups` : undefined,
    captureRate: (rate, pins) => !Number.isInteger(1000 / rate) ? 'Arduino Mega: Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100, …)'
      : rate * pins > 4000 ? 'Arduino Mega: Abtastrate mal Zahl der Eingänge höchstens 4000 Hz' : undefined },
  'stm32g431-mini': { id: 'stm32g431-mini', name: 'HSOS MiniG431 (STM32G431)', transport: 'usb', flasher: 'dfu', firmware: 'stm32g431', caps: G431_MINI,
    captureValues: G431_CAPTURE_VALUES, models: true, pinName: stmPinName, pinNote: g431Note(true), captureRate: g431Rate },
  'stm32g431-weact': { id: 'stm32g431-weact', name: 'WeAct G431 Core (STM32G431)', transport: 'usb', flasher: 'dfu', firmware: 'stm32g431', caps: G431_WEACT,
    captureValues: G431_CAPTURE_VALUES, models: true, pinName: stmPinName, pinNote: g431Note(false), captureRate: g431Rate },
};
export const DEFAULT_BOARD: BoardId = 'esp32s3';
/** Board zur Kennung (aus dem Modell oder von INFO); unbekannt oder leer: ESP32-S3 (ältere Firmware meldet keins) */
export const boardOf = (id?: string): Board => BOARDS[id as BoardId] ?? BOARDS[DEFAULT_BOARD];
export const isBoard = (id: unknown): id is BoardId => typeof id === 'string' && id in BOARDS;
