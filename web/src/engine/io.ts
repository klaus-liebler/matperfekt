// Ein- und Ausgänge eines Geräts: Welche Pins braucht das Modell, und geht das zusammen?
import type { BlockInstance } from './model';
import { sensorProblems } from './sensors';

export const Cap = { DI: 1, DO: 2, AI: 4, PWM: 8, RGB: 16, ENC: 32, SERVO: 64, CNT: 128 } as const;
/** Modus der drei Kanäle einer RGB-LED (WS2812): Rot, Grün, Blau auf demselben Pin */
export const RGB_MODES = [7, 8, 9];
/** Spur A und B eines Inkrementalgebers; A liefert den Zählerstand modulo 65536 */
export const ENC_MODES = [10, 11];
/** Modellbau-Servo: Wert = Winkel in ganzen Grad 0…180, Puls alle 20 ms; im Feld freq die Pulsbreiten bei 0° und 180° */
export const SERVO_MODE = 12;
/** Pulszähler (steigende Flanken); gelesen wird der Zählerstand modulo 65536 */
export const COUNT_MODE = 13;
/** Pulsbreiten des Servos in µs: Standard wie die Arduino-Servo-Bibliothek und der Simulink-Block „Standard Servo Write“
 *  (MIN_PULSE_WIDTH 544, MAX_PULSE_WIDTH 2400; Klaus, 9.12.2026: mit 1000 … 2000 µs drehte das Servo zu wenig). lo/hi: erlaubter Bereich */
export const SERVO_US = { min: 544, max: 2400, lo: 400, hi: 2600 };
/** Feld freq des Servos: Bit 0…15 Pulsbreite bei 0° in µs, Bit 16…31 bei 180° */
export const servoConfig = (min: number, max: number) => (Math.round(min) & 0xFFFF) + (Math.round(max) & 0xFFFF) * 65536;
/** Pulsbreite in µs für den Winkel in Grad, wie die Firmware (mt_servo_us in firmware/common/mt_protocol.h) */
export const servoUs = (min: number, max: number, deg: number) => {
  const d = Math.max(0, Math.min(180, Math.round(deg)));
  return min + Math.trunc(((max - min) * d + (max >= min ? 90 : -90)) / 180);
};
/** group: Pins derselben Gruppe haben immer dieselbe PWM-Frequenz. 255: frei zuteilbar */
export interface PinInfo { pin: number; caps: number; group: number }
/** timers: so viele verschiedene PWM-Frequenzen gleichzeitig */
/** servoGroup: Die Servos belegen den Timer dieser PWM-Gruppe (Arduino Mega: Timer 5), höchstens MAX_TIMER_SERVOS.
 *  Fehlt: Servos teilen sich einen eigenen Timer, der wie eine weitere PWM-Frequenz zählt, und je einen PWM-Kanal (ESP32-S3) */
/** std: Das Board hat je Timer (PWM-Gruppe) eine Standardfrequenz, die PWM-Frequenz 0 wählt (Arduino Mega: wie analogWrite).
 *  fixed: Der Timer geht nur so. Ohne std heißt Frequenz 0 PWM_HZ */
/** sensors: Sensoren an I2C und 1-Wire (engine/sensors.ts), buses: so viele I2C-Busse (STM32G431: Mini 2, WeAct 1); fehlt: keine */
export interface IoCaps { timers: number; channels: number; minHz: number; maxHz: number; pins: PinInfo[]; servoGroup?: number;
  std?: Record<number, { hz: number; fixed?: boolean }>; sensors?: { buses: number } }
/** Servos an einem Timer (Arduino Mega): je bis 2,5 ms Puls nacheinander in 20 ms */
export const MAX_TIMER_SERVOS = 8;
/** mode: wie im Protokoll (docs/protocol.md). freq: PWM-Frequenz, bei der RGB-LED Farbfolge und Helligkeit. port: Eingang des Blocks */
export interface IoPin { block: string; pin: number; mode: number; freq: number; output: boolean; port?: number }

const FREE = 255;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Gilt, solange kein Gerät verbunden ist (wie firmware/esp32s3/main/io.c). */
export const ESP32S3: IoCaps = { timers: 4, channels: 8, minHz: 20, maxHz: 19531,
  pins: [{ pin: 0, caps: Cap.DI, group: FREE },   // BOOT-Taster: nur Eingang
    ...[...range(1, 18), 21, ...range(38, 42), 47, 48].map(pin => ({ pin, caps: Cap.DI | Cap.DO | Cap.PWM | Cap.SERVO | Cap.ENC | (pin <= 10 ? Cap.AI : 0) | (pin === 48 || pin === 38 ? Cap.RGB : 0), group: FREE }))] };
/** Hinweise zu Pins mit Sonderrolle beim ESP32-S3 (kein Fehler) */
export const pinNote = (pin: number): string | undefined =>
  pin === 0 ? 'GPIO 0 ist der BOOT-Taster: gedrückt = 0 (low-aktiv, „Invertiert“ liefert gedrückt = 1). Beim Einschalten nicht gedrückt halten, sonst startet der Bootloader'
  : pin === 3 ? 'GPIO 3 ist ein Strapping-Pin: beim Einschalten nicht von außen festlegen'
  : pin === 38 || pin === 48 ? `An GPIO ${pin} sitzt bei vielen ESP32-S3-DevKits die RGB-LED` : undefined;

const TYPES: Record<string, { name: string; cap: number; mode: (p: (n: string) => number) => number }> = {
  DigitalIn: { name: 'digitaler Eingang', cap: Cap.DI, mode: p => [1, 5, 6][p('Pull')] ?? 1 },
  DigitalOut: { name: 'digitaler Ausgang', cap: Cap.DO, mode: () => 2 },
  AnalogIn: { name: 'analoger Eingang', cap: Cap.AI, mode: () => 3 },
  PwmOut: { name: 'PWM-Ausgang', cap: Cap.PWM, mode: () => 4 },
  Servo: { name: 'Servo', cap: Cap.SERVO, mode: () => SERVO_MODE },
  RgbLed: { name: 'RGB-LED', cap: Cap.RGB, mode: () => RGB_MODES[0] },
  EncoderIn: { name: 'Inkrementalgeber', cap: Cap.ENC, mode: () => ENC_MODES[0] },
  PulseIn: { name: 'Pulszähler', cap: Cap.CNT, mode: () => COUNT_MODE },
};
export const isIo = (type: string) => type in TYPES;
/** Fähigkeit, die der Pin des Blocks braucht (Cap) */
export const ioCap = (type: string) => TYPES[type]?.cap ?? 0;
export const PWM_HZ = 1000;
/** Standardpin des Servos: geht beim ESP32-S3 und beim Arduino Mega */
export const SERVO_PIN = 2;
/** So viele Messwerte fasst der Speicher des ESP32-S3 beim Aufzeichnen (alle Pins zusammen, firmware/esp32s3/main/io.c) */
export const CAPTURE_VALUES = 100000;
/** RGB-LED der ESP32-S3-DevKits: WS2812 an GPIO 48 (DevKitC-1 v1.0 und viele Nachbauten) oder 38 (v1.1).
 *  Die Firmware blitzt beim Start rot über 48, dann grün über 38: Die Farbe zeigt den Pin. */
export const RGB_PIN = 48, RGB_BRIGHTNESS = 30;
/** Im Feld der PWM-Frequenz: Bit 0…7 Farbfolge (0 GRB, 1 RGB), Bit 8…15 größte Helligkeit in Prozent */
export const rgbConfig = (order: number, brightness: number) => (order === 1 ? 1 : 0) | (Math.max(0, Math.min(100, Math.round(brightness))) << 8);

/** Blöcke mit ausgerechneten Parametern. caps: Board bzw. Gerät; PWM-Frequenz 0 (Standard) bleibt 0, wenn es Standardfrequenzen hat
 *  (Arduino Mega), sonst wird sie PWM_HZ */
export function ioPins(blocks: BlockInstance[], caps?: IoCaps): IoPin[] {
  return blocks.filter(b => isIo(b.type)).flatMap(b => {
    const p = (n: string) => Number(b.params[n] ?? (n === 'Pin' ? (b.type === 'Servo' || b.type === 'PulseIn' ? SERVO_PIN : 1) : n === 'PinA' ? 4 : n === 'PinB' ? 5 : n === 'Frequenz' ? 0
      : n === 'MinPuls' ? SERVO_US.min : n === 'MaxPuls' ? SERVO_US.max : 0));
    if (b.type === 'RgbLed') {
      // Drei Kanäle auf einem Pin, Blau zuletzt: Dann schreibt das Gerät die Farbe
      const freq = rgbConfig(Number(b.params.Farbfolge ?? 0), Number(b.params.Helligkeit ?? RGB_BRIGHTNESS));
      return RGB_MODES.map((mode, port) => ({ block: b.id, pin: Number(b.params.Pin ?? RGB_PIN), mode, freq, output: true, port }));
    }
    // Spur A zuerst: ihr Wert ist der Zählerstand, das Gerät richtet den Zähler mit Spur B ein
    if (b.type === 'EncoderIn') return [{ block: b.id, pin: p('PinA'), mode: ENC_MODES[0], freq: 0, output: false }, { block: b.id, pin: p('PinB'), mode: ENC_MODES[1], freq: 0, output: false }];
    const freq = b.type === 'PwmOut' ? p('Frequenz') || (caps?.std ? 0 : PWM_HZ) : b.type === 'Servo' ? servoConfig(p('MinPuls'), p('MaxPuls')) : 0;
    return [{ block: b.id, pin: p('Pin'), mode: TYPES[b.type].mode(p), freq, output: !!(TYPES[b.type].cap & (Cap.DO | Cap.PWM | Cap.SERVO)) }];
  });
}

/** Was nicht geht, je Block. pinName: Pin, wie er auf der Platine heißt */
export function ioProblems(blocks: BlockInstance[], caps: IoCaps, pinName?: (pin: number) => string): Map<string, string> {
  const name = pinName ?? ((pin: number) => `Pin ${pin}`), item = pinName ?? String;   // item: in Aufzählungen
  const out = new Map<string, string>(), pins = ioPins(blocks, caps), type = new Map(blocks.map(b => [b.id, b.type]));
  // Servos teilen sich einen eigenen Timer mit 50 Hz (Schlüssel -1): zählt wie eine weitere PWM-Frequenz
  const pwm = pins.filter(p => type.get(p.block) === 'PwmOut' || p.mode === SERVO_MODE), key = (p: IoPin) => p.mode === SERVO_MODE ? -1 : p.freq;
  const freqs = [...new Set(pwm.map(key))], servos = pwm.filter(p => p.mode === SERVO_MODE).length, timerServos = caps.servoGroup !== undefined;
  // Gruppe, deren Frequenz ein Pin festlegt: Servos an einem Timer gehören zu dessen Gruppe, nicht zu der ihres Pins
  const group = (q: IoPin) => q.mode === SERVO_MODE && timerServos ? caps.servoGroup! : caps.pins.find(i => i.pin === q.pin)?.group ?? FREE;
  for (const p of pins) {
    if (out.has(p.block)) continue; // RGB-LED: nur eine Meldung für die drei Kanäle
    const t = TYPES[type.get(p.block)!], info = caps.pins.find(i => i.pin === p.pin), twin = pins.find(q => q.block !== p.block && q.pin === p.pin);
    const able = caps.pins.filter(i => i.caps & t.cap).map(i => item(i.pin)).join(', ') || 'keiner (Firmware zu alt? Hardware ▸ Firmware installieren)';
    let e: string | undefined;
    const same = t.cap === Cap.ENC && pins.filter(q => q.block === p.block && q.pin === p.pin).length > 1;
    if (!info || !(info.caps & t.cap)) e = `${name(p.pin)} geht nicht als ${t.name}. Möglich: ${able}`;
    else if (same) e = 'Spur A und Spur B brauchen verschiedene Pins';
    else if (twin) e = `${name(p.pin)} benutzt auch ${twin.block}`;
    else if (t.cap === Cap.ENC && pins.filter(q => q.mode === ENC_MODES[0]).length > 4) e = 'Das Gerät hat nur 4 Pulszähler: höchstens 4 Inkrementalgeber';
    else if (t.cap === Cap.PWM || t.cap === Cap.SERVO) {
      const servo = t.cap === Cap.SERVO, lo = p.freq % 65536, hi = Math.floor(p.freq / 65536);
      const g = group(p), other = g === FREE ? undefined : pwm.find(q => key(q) !== key(p) && group(q) === g);
      const std = (q: IoPin) => caps.std?.[group(q)];
      const what = (q: IoPin) => q.mode === SERVO_MODE ? 'Servo, 50 Hz' : q.freq ? `${q.freq} Hz` : `Standard, ${Math.round(std(q)?.hz ?? PWM_HZ)} Hz`;
      const fixed = !servo && p.freq !== 0 && std(p)?.fixed;
      const servoPin = other && timerServos && (servo || other.mode === SERVO_MODE) ? (servo ? other : p) : undefined;
      if (servo && [lo, hi].some(us => !(us >= SERVO_US.lo && us <= SERVO_US.hi))) e = `Pulsbreiten müssen zwischen ${SERVO_US.lo} und ${SERVO_US.hi} µs liegen`;
      else if (fixed) e = `${name(p.pin)} hängt an Timer ${g}: nur die Standardfrequenz ${Math.round(std(p)!.hz)} Hz (Frequenz 0).`
        + ` Eigene Frequenz an ${caps.pins.filter(i => i.caps & Cap.PWM && i.group !== FREE && !caps.std?.[i.group]?.fixed).map(i => item(i.pin)).join(', ')}`;
      else if (!servo && !(p.freq >= caps.minHz && p.freq <= caps.maxHz) && !(p.freq === 0 && caps.std)) e = `Frequenz muss zwischen ${caps.minHz} und ${caps.maxHz} Hz liegen${caps.std ? ' (0: Standard)' : ''}`;
      else if (other && servoPin) e = `${name(servoPin.pin)} hängt am Timer der Servos: als PWM-Ausgang nicht zusammen mit Servos nutzbar`
        + ` (PWM-Pins dieses Timers: ${caps.pins.filter(i => i.group === caps.servoGroup && i.caps & Cap.PWM).map(i => item(i.pin)).join(', ')})`;
      else if (other) e = `${name(p.pin)} (${what(p)}) und ${name(other.pin)} (${other.block}, ${what(other)}) hängen an ${caps.std ? `Timer ${g}` : 'demselben Timer'} und haben immer dieselbe Frequenz`;
      else if (servo && timerServos && servos > MAX_TIMER_SERVOS) e = `Das Gerät kann höchstens ${MAX_TIMER_SERVOS} Servos ansteuern`;
      else if (timerServos && !servo && pwm.length - servos > caps.channels) e = `Das Gerät hat nur ${caps.channels} PWM-Ausgänge`;
      else if (timerServos) { /* Servos zählen weder als Frequenz noch als PWM-Kanal */ }
      else if (freqs.length > caps.timers) e = `Das Gerät kann nur ${caps.timers} verschiedene PWM-Frequenzen gleichzeitig, das Modell braucht ${freqs.length}`
        + (servos ? ' (die Servos brauchen einen eigenen Timer mit 50 Hz)' : '');
      else if (pwm.length > caps.channels) e = `Das Gerät hat nur ${caps.channels} PWM-Ausgänge${servos ? ' (Servos mitgezählt)' : ''}`;
    }
    if (e) out.set(p.block, e);
  }
  for (const [block, e] of sensorProblems(blocks, caps, pins, name)) out.set(block, e);
  return out;
}

/** Messung aus dem Speicher des Geräts: je Pin ein Wert alle 1/rate Sekunden */
export class Recording {
  constructor(private pins: number[], private rate: number, private data: Uint16Array) {}
  /** Werte je Pin */
  get samples() { return this.data.length / this.pins.length; }
  /** Dauer in s, der erste Wert gilt bei t = 0 */
  get duration() { return (this.samples - 1) / this.rate; }
  read(pin: number, t: number): number | undefined {
    const k = this.pins.indexOf(pin), n = this.data.length / this.pins.length;
    return k < 0 ? undefined : this.data[Math.min(n - 1, Math.floor(t * this.rate + 1e-6)) * this.pins.length + k];
  }
  /** Für den C#-Kern (RecordingHw in dotnet/MatPerfekt.Compiler/Simulation/SimPacking.cs) */
  toJSON() { return { pins: this.pins, rate: this.rate, data: Array.from(this.data) }; }
}

/** Farbe der RGB-LED, wie sie der Simulationskern aufzeichnet: R·65536 + G·256 + B, jeder Kanal 0…255 */
export const rgbChannel = (packed: number, k: number) => (Math.floor(packed / 256 ** (2 - k)) % 256);

/** Wert für den Ausgang: digital 0/1, PWM 0…4095, RGB-Kanal 0…255 (aus der gepackten Farbe), Servo 0…180 Grad */
export const toOutput = (mode: number, v: number) => {
  const k = RGB_MODES.indexOf(mode);
  return k >= 0 ? rgbChannel(v, k) : mode === 2 ? +(v >= 0.5) : Math.max(0, Math.min(mode === SERVO_MODE ? 180 : 4095, Math.round(v)));
};
