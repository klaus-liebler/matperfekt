// Nachgebildete Signale: für das Demo-Gerät (ohne Hardware ausprobieren) und als Prüfsignale der Decoder-Tests.
import type { LogicSource } from './fx2';

/** Zeitlicher Verlauf eines Kanals: Pegel ab Zeitpunkt t (s), aufsteigend */
export class Line {
  readonly steps: [number, number][];
  t: number;
  constructor(readonly idle = 1, start = 0) { this.steps = [[0, idle]]; this.t = start; }
  /** Pegel jetzt setzen */
  set(level: number) { this.steps.push([this.t, level]); return this; }
  /** Pegel setzen und so lange halten */
  hold(level: number, seconds: number) { this.set(level); this.t += seconds; return this; }
  wait(seconds: number) { this.t += seconds; return this; }
}

export function uart(l: Line, bytes: ArrayLike<number>, baud: number, parity: 'none' | 'even' | 'odd' = 'none') {
  const T = 1 / baud;
  for (const b of Array.from(bytes)) {
    l.hold(0, T);
    let ones = 0;
    for (let k = 0; k < 8; k++) { const bit = b >> k & 1; ones += bit; l.hold(bit, T); }
    if (parity !== 'none') l.hold((ones & 1) ^ (parity === 'odd' ? 1 : 0), T);
    l.hold(1, T);
  }
}

/** SPI-Modus 0, höchstwertiges Bit zuerst */
export function spi(clk: Line, mosi: Line, miso: Line, cs: Line, out: number[], back: number[], hz: number) {
  const H = 0.5 / hz;
  for (const l of [clk, mosi, miso, cs]) l.t = cs.t;
  cs.set(0); cs.t += H; clk.hold(0, H);
  out.forEach((b, i) => {
    for (let k = 7; k >= 0; k--) {
      mosi.t = miso.t = clk.t; mosi.set(b >> k & 1); miso.set(back[i] >> k & 1);
      clk.hold(0, H).hold(1, H);
    }
  });
  clk.hold(0, H); cs.t = clk.t; cs.set(1);
}

/** Eine I²C-Übertragung: jedes Byte mit seiner Quittung (true: ACK) */
export function i2c(scl: Line, sda: Line, bytes: [number, boolean][], hz: number, stop = true) {
  const Q = 0.25 / hz, at = scl.t;
  sda.t = at; sda.set(1); scl.hold(1, Q); sda.t = scl.t; sda.set(0); scl.wait(Q); scl.set(0); // Start
  const bit = (v: number) => { scl.wait(Q); sda.t = scl.t; sda.set(v); scl.wait(Q); scl.hold(1, 2 * Q); scl.set(0); };
  for (const [b, ack] of bytes) { for (let k = 7; k >= 0; k--) bit(b >> k & 1); bit(ack ? 0 : 1); }
  scl.wait(Q); sda.t = scl.t; sda.set(stop ? 0 : 1); scl.wait(Q); scl.hold(1, Q);
  if (stop) { sda.t = scl.t; sda.set(1); }
  scl.wait(4 * Q);
}

/** 1-Wire: Reset mit Anwesenheitspuls, dann Bytes */
export function oneWire(l: Line, bytes: number[]) {
  const us = 1e-6;
  l.hold(0, 500 * us).hold(1, 30 * us).hold(0, 120 * us).hold(1, 350 * us);
  for (const b of bytes) for (let k = 0; k < 8; k++) b >> k & 1 ? l.hold(0, 6 * us).hold(1, 64 * us) : l.hold(0, 60 * us).hold(1, 10 * us);
}

export function crc15(bits: number[]): number {
  let c = 0;
  for (const b of bits) { const x = b ^ (c >> 14 & 1); c = c << 1 & 0x7fff; if (x) c ^= 0x4599; }
  return c;
}
/** CAN-Datenrahmen (klassisch), Quittung gesetzt */
export function can(l: Line, id: number, data: number[], bitrate: number, ext = false) {
  const num = (v: number, n: number) => Array.from({ length: n }, (_, k) => v >>> (n - 1 - k) & 1);
  const head = ext ? [0, ...num(id >>> 18, 11), 1, 1, ...num(id & 0x3ffff, 18), 0, 0, 0] : [0, ...num(id, 11), 0, 0, 0];
  const raw = [...head, ...num(data.length, 4), ...data.flatMap(d => num(d, 8))];
  raw.push(...num(crc15(raw), 15));
  let same = 0, prev = -1;
  const T = 1 / bitrate;
  for (const b of raw) {
    l.hold(b, T); same = b === prev ? same + 1 : 1; prev = b;
    if (same === 5) { prev = 1 - b; same = 1; l.hold(prev, T); }
  }
  l.hold(1, T).hold(0, T).hold(1, T).hold(1, 7 * T).hold(1, 3 * T); // CRC-Ende, ACK, ACK-Ende, EOF, Pause
}

/** WS2812: je LED 24 Bit Grün, Rot, Blau */
export function ws2812(l: Line, leds: [number, number, number][]) {
  for (const [r, g, b] of leds) for (let k = 23; k >= 0; k--) (g << 16 | r << 8 | b) >> k & 1 ? l.hold(1, 0.8e-6).hold(0, 0.45e-6) : l.hold(1, 0.4e-6).hold(0, 0.85e-6);
  l.wait(80e-6);
}

export function pwm(l: Line, hz: number, duty: number, until: number) { while (l.t < until - 0.5 / hz) l.hold(1, duty / hz).hold(0, (1 - duty) / hz); }

/** Kanäle abtasten */
export function sample(lines: (Line | undefined)[], rate: number, seconds: number): Uint8Array {
  const n = Math.round(seconds * rate), out = new Uint8Array(n);
  lines.forEach((l, k) => l?.steps.forEach(([t, v], i) => {
    const a = Math.min(n, Math.ceil(t * rate - 1e-9)), b = i + 1 < l.steps.length ? Math.min(n, Math.ceil(l.steps[i + 1][0] * rate - 1e-9)) : n;
    if (v) for (let j = a; j < b; j++) out[j] |= 1 << k;
  }));
  return out;
}

export const DEMO_NAMES = ['UART TX', 'SPI CLK', 'SPI MOSI', 'SPI CS', 'I2C SCL', 'I2C SDA', 'PWM', 'CAN RX'];
export const DEMO_PERIOD = 0.02;
export function demoLines(): Line[] {
  const tx = new Line(1, 1e-3), clk = new Line(0), mosi = new Line(0), miso = new Line(0), cs = new Line(1, 2e-3), scl = new Line(1, 3e-3), sda = new Line(1), p = new Line(0), rx = new Line(1, 1.5e-3);
  uart(tx, new TextEncoder().encode('MatPerfekt\r\n'), 115200);
  spi(clk, mosi, miso, cs, [0x9f, 0, 0, 0], [0, 0, 0, 0], 1e6);
  i2c(scl, sda, [[0x90, true], [0x00, true]], 100e3, false);
  i2c(scl, sda, [[0x91, true], [0x19, true], [0x80, false]], 100e3);
  pwm(p, 1000, 0.3, DEMO_PERIOD);
  can(rx, 0x123, [0xde, 0xad, 0xbe, 0xef], 500e3); rx.wait(1e-3); can(rx, 0x18ff1234, [1, 2, 3], 500e3, true);
  return [tx, clk, mosi, cs, scl, sda, p, rx];
}

/** Demo-Gerät: liefert die Signale von demoLines() immer wieder, in Echtzeit */
export class DemoSource implements LogicSource {
  readonly name = 'Demo (nachgebildete Signale)';
  private timer?: ReturnType<typeof setInterval>;
  async start(rate: number, onData: (d: Uint8Array) => void) {
    await this.stop();
    const period = sample(demoLines(), rate, DEMO_PERIOD), t0 = performance.now();
    let n = 0;
    this.timer = setInterval(() => {
      const to = Math.min(n + rate / 5, Math.floor((performance.now() - t0) / 1000 * rate));
      while (n < to) { const a = n % period.length, take = Math.min(to - n, period.length - a); n += take; onData(period.slice(a, a + take)); }
    }, 20);
  }
  async stop() { clearInterval(this.timer); }
  async close() { await this.stop(); }
}
