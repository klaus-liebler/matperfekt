// Ein- und Ausgänge eines Geräts: Welche Pins braucht das Modell, und geht das zusammen?
import type { BlockInstance } from './model';

export const Cap = { DI: 1, DO: 2, AI: 4, PWM: 8 } as const;
/** group: Pins derselben Gruppe haben immer dieselbe PWM-Frequenz. 255: frei zuteilbar */
export interface PinInfo { pin: number; caps: number; group: number }
/** timers: so viele verschiedene PWM-Frequenzen gleichzeitig */
export interface IoCaps { timers: number; channels: number; minHz: number; maxHz: number; pins: PinInfo[] }
/** mode: wie im Protokoll (docs/protocol.md) */
export interface IoPin { block: string; pin: number; mode: number; freq: number; output: boolean }

const FREE = 255;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Gilt, solange kein Gerät verbunden ist (wie firmware/esp32s3/main/io.c). */
export const ESP32S3: IoCaps = { timers: 4, channels: 8, minHz: 20, maxHz: 19531,
  pins: [...range(1, 18), 21, ...range(38, 42), 47, 48].map(pin => ({ pin, caps: Cap.DI | Cap.DO | Cap.PWM | (pin <= 10 ? Cap.AI : 0), group: FREE })) };

const TYPES: Record<string, { name: string; cap: number; mode: (p: (n: string) => number) => number }> = {
  DigitalIn: { name: 'digitaler Eingang', cap: Cap.DI, mode: p => [1, 5, 6][p('Pull')] ?? 1 },
  DigitalOut: { name: 'digitaler Ausgang', cap: Cap.DO, mode: () => 2 },
  AnalogIn: { name: 'analoger Eingang', cap: Cap.AI, mode: () => 3 },
  PwmOut: { name: 'PWM-Ausgang', cap: Cap.PWM, mode: () => 4 },
};
export const isIo = (type: string) => type in TYPES;
export const PWM_HZ = 1000;

/** Blöcke mit ausgerechneten Parametern. */
export function ioPins(blocks: BlockInstance[]): IoPin[] {
  return blocks.filter(b => isIo(b.type)).map(b => {
    const p = (n: string) => Number(b.params[n] ?? (n === 'Pin' ? 1 : n === 'Frequenz' ? PWM_HZ : 0));
    return { block: b.id, pin: p('Pin'), mode: TYPES[b.type].mode(p), freq: b.type === 'PwmOut' ? p('Frequenz') : 0, output: TYPES[b.type].cap === Cap.DO || TYPES[b.type].cap === Cap.PWM };
  });
}

/** Was nicht geht, je Block. */
export function ioProblems(blocks: BlockInstance[], caps: IoCaps): Map<string, string> {
  const out = new Map<string, string>(), pins = ioPins(blocks), type = new Map(blocks.map(b => [b.id, b.type]));
  const pwm = pins.filter(p => type.get(p.block) === 'PwmOut'), freqs = [...new Set(pwm.map(p => p.freq))];
  for (const p of pins) {
    const t = TYPES[type.get(p.block)!], info = caps.pins.find(i => i.pin === p.pin), twin = pins.find(q => q !== p && q.pin === p.pin);
    const able = caps.pins.filter(i => i.caps & t.cap).map(i => i.pin).join(', ');
    let e: string | undefined;
    if (!info || !(info.caps & t.cap)) e = `Pin ${p.pin} geht nicht als ${t.name}. Möglich: ${able}`;
    else if (twin) e = `Pin ${p.pin} benutzt auch ${twin.block}`;
    else if (t.cap === Cap.PWM) {
      const other = info.group === FREE ? undefined : pwm.find(q => q.freq !== p.freq && caps.pins.find(i => i.pin === q.pin)?.group === info.group);
      if (!(p.freq >= caps.minHz && p.freq <= caps.maxHz)) e = `Frequenz muss zwischen ${caps.minHz} und ${caps.maxHz} Hz liegen`;
      else if (other) e = `Pin ${p.pin} und Pin ${other.pin} (${other.block}) haben immer dieselbe Frequenz`;
      else if (freqs.length > caps.timers) e = `Das Gerät kann nur ${caps.timers} verschiedene PWM-Frequenzen gleichzeitig, das Modell braucht ${freqs.length}`;
      else if (pwm.length > caps.channels) e = `Das Gerät hat nur ${caps.channels} PWM-Ausgänge`;
    }
    if (e) out.set(p.block, e);
  }
  return out;
}

/** Messung aus dem Speicher des Geräts: je Pin ein Wert alle 1/rate Sekunden */
export class Recording {
  constructor(private pins: number[], private rate: number, private data: Uint16Array) {}
  read(pin: number, t: number): number | undefined {
    const k = this.pins.indexOf(pin), n = this.data.length / this.pins.length;
    return k < 0 ? undefined : this.data[Math.min(n - 1, Math.floor(t * this.rate + 1e-6)) * this.pins.length + k];
  }
  /** Für den C#-Kern (RecordingHw in dotnet/MatPerfekt.Compiler/Simulation/SimPacking.cs) */
  toJSON() { return { pins: this.pins, rate: this.rate, data: Array.from(this.data) }; }
}

/** Wert für den Ausgang: digital 0/1, PWM 0…4095 */
export const toOutput = (mode: number, v: number) => (mode === 2 ? +(v >= 0.5) : Math.max(0, Math.min(4095, Math.round(v))));
