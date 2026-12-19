// Boards für Hardware-Blöcke: Welche Pins was können, wie verbunden wird, was die Firmware kann.
// Ist ein Gerät verbunden, gelten seine eigenen Angaben (IO_PINS); sonst das Board, das im Modell eingestellt ist.
import { Cap, CAPTURE_VALUES, ESP32S3, pinNote as espNote, type IoCaps } from './io';

export type BoardId = 'esp32s3' | 'mega2560' | 'stm32g431-mini' | 'stm32g431-weact' | 'fcu';
export interface Board {
  id: BoardId;
  name: string;
  /** usb: WebUSB (eigene USB-Schnittstelle der Firmware), serial: Web Serial (USB-Seriell-Wandler des Boards) */
  transport: 'usb' | 'serial';
  /** Wie die App die Firmware flasht: esp (ROM-Bootloader über Web Serial), stk500 (Arduino-Bootloader), dfu (ROM-Bootloader
   *  des STM32 über WebUSB, DfuSe), none (nicht aus der App: FCU, ihr Bild enthält Zertifikate und Schlüssel des Geräts). Ordner der mitgelieferten Firmware: public/firmware/<firmware>/ */
  flasher: 'esp' | 'stk500' | 'dfu' | 'none';
  firmware: 'esp32s3' | 'mega2560' | 'stm32g431' | 'fcu';
  caps: IoCaps;
  /** So viele Messwerte fasst das Gerät beim Aufzeichnen (alle Pins zusammen) */
  captureValues: number;
  /** Abtastraten beim Aufzeichnen: höchstens diese Rate, beim Mega nur Teiler von 1000 Hz */
  captureRate: (rate: number, pins: number) => string | undefined;
  /** Rechnet Modelle auf dem Gerät (Auf Gerät) */
  models: boolean;
  /** Hinweis zu einem Pin mit Sonderrolle (kein Fehler); cap: Funktion des Blocks (ohne: alle) */
  pinNote: (pin: number, cap?: number) => string | undefined;
  /** Name des Pins auf der Platine (kurz, so steht er auf dem Block): D11, A0, PA6; beim ESP32-S3 GPIO 4 */
  pinName: (pin: number) => string;
  /** Kurz für den Block: Name auf der Platine, beim ESP32-S3 die GPIO-Nummer */
  pinTag: (pin: number) => string;
  /** Lang, für Auswahllisten und Hinweise: Name, Port des Chips, Funktion. Arduino Mega: „D11 · PB5 · Timer 1, 490 Hz“ */
  pinLabel: (pin: number) => string;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const FREE = 255;

/** PWM-Pins des Mega je Timer (Gruppe = Nummer des Timers), wie analogWrite im Arduino-Kern */
export const MEGA_PWM: Record<number, number[]> = { 0: [4, 13], 1: [11, 12], 2: [9, 10], 3: [2, 3, 5], 4: [6, 7, 8], 5: [44, 45, 46] };
/** PWM-Frequenz nach init() des Arduino-Kerns (wiring.c), Teiler 64, 8 Bit: Timer 0 Fast-PWM 16 MHz / (64 · 256),
 *  die anderen phasenkorrekt 16 MHz / (64 · 510). Timer 0 (millis) und 2 (8 Bit) gehen nur so; 1, 3, 4, 5 auch mit eigener Frequenz */
export const MEGA_STD_HZ: Record<number, number> = { 0: 16e6 / (64 * 256), 1: 16e6 / (64 * 510), 2: 16e6 / (64 * 510), 3: 16e6 / (64 * 510), 4: 16e6 / (64 * 510), 5: 16e6 / (64 * 510) };
/** Port und Bit des ATmega2560 je Arduino-Pin (pins_arduino.h der Variante „mega“): D0…D53, dann A0…A15 = 54…69 */
export const MEGA_PORT: string[] = ('PE0 PE1 PE4 PE5 PG5 PE3 PH3 PH4 PH5 PH6 PB4 PB5 PB6 PB7 PJ1 PJ0 PH1 PH0 PD3 PD2 PD1 PD0 '
  + 'PA0 PA1 PA2 PA3 PA4 PA5 PA6 PA7 PC7 PC6 PC5 PC4 PC3 PC2 PC1 PC0 PD7 PG2 PG1 PG0 PL7 PL6 PL5 PL4 PL3 PL2 PL1 PL0 PB3 PB2 PB1 PB0 '
  + 'PF0 PF1 PF2 PF3 PF4 PF5 PF6 PF7 PK0 PK1 PK2 PK3 PK4 PK5 PK6 PK7').split(' ');
/** Frequenz gerundet für Texte: 490 Hz, 977 Hz */
export const hzText = (hz: number) => `${Math.round(hz)} Hz`;
/** PWM-Wert 0…4095 auf die 8 Bit von analogWrite (Arduino-Standard, wie mt_pwm8 in firmware/mega2560/src/io.cpp): gerundet;
 *  0 ist dauernd LOW, 255 dauernd HIGH */
export const pwm8 = (v: number) => Math.floor((Math.max(0, Math.min(4095, Math.round(v))) * 255 + 2047) / 4095);
/** Servos am Mega: über Timer 5 (wie die Arduino-Servo-Bibliothek), an jedem digitalen Pin */
export const MEGA_SERVO_TIMER = 5;
/** Pins mit externem Interrupt: Pulszähler (Drehzahl) */
export const MEGA_COUNT = [2, 3, 18, 19, 20, 21];
const megaGroup = (pin: number) => Number(Object.keys(MEGA_PWM).find(g => MEGA_PWM[+g].includes(pin)) ?? FREE);
/** Arduino Mega 2560 (wie firmware/mega2560/src/io.cpp): D2…D53 digital und Servo, A0…A15 = Pin 54…69 auch analog. D0/D1: serielle Verbindung.
 *  PWM-Frequenz 0 = Arduino-Standard des Timers */
export const MEGA2560: IoCaps = { timers: 6, channels: 15, minHz: 1, maxHz: 40000, servoGroup: MEGA_SERVO_TIMER,
  std: Object.fromEntries(Object.entries(MEGA_STD_HZ).map(([g, hz]) => [g, { hz, fixed: +g === 0 || +g === 2 }])),
  pins: [...range(2, 53), ...range(54, 69)].map(pin => ({ pin, caps: Cap.DI | Cap.DO | Cap.SERVO | (pin >= 54 ? Cap.AI : 0) | (megaGroup(pin) !== FREE ? Cap.PWM : 0) | (MEGA_COUNT.includes(pin) ? Cap.CNT : 0), group: megaGroup(pin) })) };

/** STM32G431: Pinnummer = Port · 16 + Nummer (PA0 = 0, PB0 = 16, PC0 = 32, PF0 = 80), wie firmware/stm32g431/src/board.hpp */
export const stmPin = (port: string, n: number) => ('ABCDEFG'.indexOf(port)) * 16 + n;
export const stmPinName = (pin: number) => `P${'ABCDEFG'[pin >> 4]}${pin & 15}`;
const G = { DI: Cap.DI, DO: Cap.DO, AI: Cap.AI, PWM: Cap.PWM | Cap.SERVO };
/** [Pin, Fähigkeiten, Timer (PWM-Gruppe, 0: keiner)] */
type StmPin = [string, number, number];
const stmCaps = (pins: StmPin[], buses: number): IoCaps => {
  const list = pins.map(([name, caps, timer]) => ({ pin: stmPin(name[1], +name.slice(2)), caps, group: timer || FREE }));
  return { timers: new Set(list.filter(p => p.group !== FREE).map(p => p.group)).size, channels: list.filter(p => p.group !== FREE).length,
    minHz: 1, maxHz: 40000, pins: list, sensors: { buses } };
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
], 2);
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
], 1);
/** So viele Messwerte fasst der Heap des STM32G431 beim Aufzeichnen (MP_CAPTURE_VALUES in firmware/stm32g431/CMakeLists.txt) */
export const G431_CAPTURE_VALUES = 6000;
const g431Rate = (rate: number, pins: number) => !Number.isInteger(1000 / rate) ? 'STM32G431: Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100, …)'
  : pins > 8 ? 'STM32G431: höchstens 8 analoge Eingänge' : undefined;
const megaName = (pin: number) => (pin >= 54 && pin <= 69 ? `A${pin - 54}` : `D${pin}`);
/** Timer des PWM-Pins am Mega, sonst undefined */
export const megaTimer = (pin: number) => { const g = megaGroup(pin); return g === FREE ? undefined : g; };
/** „D11 · PB5 · Timer 1, 490 Hz“, „A0 · PF0“ */
const megaLabel = (pin: number) => {
  const t = megaTimer(pin), port = MEGA_PORT[pin];
  return [megaName(pin), port, t === undefined ? '' : `Timer ${t}, ${hzText(MEGA_STD_HZ[t])}`].filter(Boolean).join(' · ') || `Pin ${pin}`;
};
const megaNote = (pin: number, cap?: number): string | undefined => {
  const t = cap === undefined || cap === Cap.PWM ? megaTimer(pin) : undefined, others = t === undefined ? [] : MEGA_PWM[t].filter(q => q !== pin).map(megaName);
  const pwm = t === undefined ? undefined : `PWM an Timer ${t}: Arduino-Standard ${hzText(MEGA_STD_HZ[t])}`
    + (t === 0 ? ' (Fast-PWM; Timer 0 zählt auch millis(), Frequenz fest)' : t === 2 ? ' (8-Bit-Timer, Frequenz fest)' : ', eigene Frequenz 1 Hz … 40 kHz möglich')
    + `. Teilt die Frequenz mit ${others.join(', ')}`;
  const role = pin >= 54 && pin <= 69 ? `${megaName(pin)} ist Pin ${pin} (${MEGA_PORT[pin]}): analoger Eingang mit 10 Bit, Referenz AVcc (5 V), im Modell auf 0 … 4095 hochgerechnet (Schritte von 4)`
    : pin === 13 ? 'An D13 sitzt die LED „L“ der Platine'
    : cap === Cap.SERVO ? `Servo an ${megaName(pin)}: Pulse 50 Hz aus Timer 5 (wie die Arduino-Servo-Bibliothek); D44, D45, D46 gehen dann nicht als PWM`
    : t === MEGA_SERVO_TIMER ? `${megaName(pin)} hängt an Timer 5: mit Servos im Modell geht er nicht als PWM-Ausgang`
    : pin === 20 || pin === 21 ? `${megaName(pin)} ist auch I²C (${pin === 20 ? 'SDA' : 'SCL'}) und hat auf der Platine Pull-ups` : undefined;
  return [role, pwm].filter(Boolean).join('. ') || undefined;
};
const espLabel = (pin: number) => `GPIO ${pin}` + (pin >= 1 && pin <= 10 ? ` · ADC1 Kanal ${pin - 1}` : '') + (pin === 0 ? ' · BOOT-Taster' : pin === 48 || pin === 38 ? ' · RGB-LED (DevKit)' : '');
const stmLabel = (caps: IoCaps) => (pin: number) => {
  const g = caps.pins.find(p => p.pin === pin)?.group;
  return stmPinName(pin) + (g !== undefined && g !== FREE ? ` · Timer ${g}` : '');
};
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
  [stmPin('A', 15)]: 'PA15 ist SCL von I2C1 für Sensoren (Pull-up 4,7 kΩ extern)', [stmPin('B', 7)]: 'PB7 ist SDA von I2C1 für Sensoren (Pull-up 4,7 kΩ extern)',
  [stmPin('B', 10)]: 'PB10 ist der übliche 1-Wire-Pin (Pull-up 4,7 kΩ extern)',
} as Record<number, string>)[pin];

export const BOARDS: Record<BoardId, Board> = {
  esp32s3: { id: 'esp32s3', name: 'ESP32-S3', transport: 'usb', flasher: 'esp', firmware: 'esp32s3', caps: ESP32S3, captureValues: CAPTURE_VALUES, models: true, pinNote: espNote, pinName: pin => `GPIO ${pin}`, pinTag: String, pinLabel: espLabel,
    captureRate: (rate, pins) => rate * pins < 611 || rate * pins > 83333 ? 'Abtastrate mal Zahl der Eingänge muss zwischen 611 und 83333 Hz liegen' : undefined },
  mega2560: { id: 'mega2560', name: 'Arduino Mega 2560', transport: 'serial', flasher: 'stk500', firmware: 'mega2560', caps: MEGA2560, captureValues: 1500, models: false,
    pinName: megaName, pinTag: megaName, pinLabel: megaLabel, pinNote: megaNote,
    captureRate: (rate, pins) => !Number.isInteger(1000 / rate) ? 'Arduino Mega: Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100, …)'
      : rate * pins > 4000 ? 'Arduino Mega: Abtastrate mal Zahl der Eingänge höchstens 4000 Hz' : undefined },
  'stm32g431-mini': { id: 'stm32g431-mini', name: 'HSOS MiniG431 (STM32G431)', transport: 'usb', flasher: 'dfu', firmware: 'stm32g431', caps: G431_MINI,
    captureValues: G431_CAPTURE_VALUES, models: true, pinName: stmPinName, pinTag: stmPinName, pinLabel: stmLabel(G431_MINI), pinNote: g431Note(true), captureRate: g431Rate },
  'stm32g431-weact': { id: 'stm32g431-weact', name: 'WeAct G431 Core (STM32G431)', transport: 'usb', flasher: 'dfu', firmware: 'stm32g431', caps: G431_WEACT,
    captureValues: G431_CAPTURE_VALUES, models: true, pinName: stmPinName, pinTag: stmPinName, pinLabel: stmLabel(G431_WEACT), pinNote: g431Note(false), captureRate: g431Rate },
  // Factory Control Unit der Factory in a Box: keine Pins, sondern Sensoren und Aktuatoren im Registermodell (engine/fiab.ts)
  fcu: { id: 'fcu', name: 'Factory in a Box (FCU)', transport: 'usb', flasher: 'none', firmware: 'fcu', caps: { timers: 0, channels: 0, minHz: 0, maxHz: 0, pins: [] },
    captureValues: 0, models: false, pinName: String, pinTag: String, pinLabel: String, pinNote: () => undefined, captureRate: () => 'Die Factory in a Box kann nicht aufzeichnen' },
};
export const DEFAULT_BOARD: BoardId = 'esp32s3';
/** Board zur Kennung (aus dem Modell oder von INFO); unbekannt oder leer: ESP32-S3 (ältere Firmware meldet keins) */
export const boardOf = (id?: string): Board => BOARDS[id as BoardId] ?? BOARDS[DEFAULT_BOARD];
export const isBoard = (id: unknown): id is BoardId => typeof id === 'string' && id in BOARDS;

/** Auswahl der Pins für eine Fähigkeit (Cap), gruppiert: PWM nach Timer (teilen sich eine Frequenz), sonst nach Port bzw. Art */
export function pinChoices(board: Board, cap: number, caps: IoCaps = board.caps): { group: string; pins: { pin: number; label: string }[] }[] {
  const able = caps.pins.filter(p => p.caps & cap), out = new Map<string, { pin: number; label: string }[]>();
  const head = (p: { pin: number; group: number }) => {
    if (cap === Cap.PWM && p.group !== FREE) {
      const std = caps.std?.[p.group];
      return `Timer ${p.group}${std ? ` · Standard ${hzText(std.hz)}${std.fixed ? ', fest' : ''}` : ''} (gleiche Frequenz)`;
    }
    if (board.id === 'mega2560') return p.pin >= 54 ? 'Analog A0 … A15' : 'Digital D2 … D53';
    if (board.firmware === 'stm32g431') return `Port ${stmPinName(p.pin)[1]}`;
    return 'GPIO';
  };
  // Timer und PWM-Frequenz nur in der PWM-Auswahl: Servos kommen beim Mega aus Timer 5 (Pulse per ISR, 50 Hz), jeder Pin geht
  const label = (pin: number, group: number) => {
    const l = board.pinLabel(pin);
    if (cap === Cap.PWM) return group === caps.servoGroup ? `${l} (nicht mit Servos)` : l;
    const base = l.replace(/ · Timer \d+(, \d+ Hz)?$/, '');
    return cap === Cap.SERVO ? `${base} · Servo 50 Hz${caps.servoGroup !== undefined ? ` (Timer ${caps.servoGroup})` : ''}` : base;
  };
  for (const p of able) { const h = head(p); out.set(h, [...(out.get(h) ?? []), { pin: p.pin, label: label(p.pin, p.group) }]); }
  return [...out].map(([group, pins]) => ({ group, pins }));
}

