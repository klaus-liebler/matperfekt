// Signalquellen des Oszilloskops. Die Nachbildung (DemoScope) rechnet Signale und schickt sie durch das, was ein Hantek 6022BE daraus
// macht: feste Eingangsbereiche, 8 Bit, Rauschen, feste Abtastraten. Das echte Gerät (hantek.ts) liefert dieselben Blöcke.
export interface Block { rate: number; /** Spannung an der Tastspitze in V je Kanal; undefined: Kanal aus */ ch: (Float32Array | undefined)[]; /** Wandler am Anschlag; fehlt es, entscheidet der Eingangsbereich */ clipped?: boolean[] }
/** Einstellung je Kanal: Eingangsbereich ±range V am Gerät, Teilerfaktor des Tastkopfs */
export interface Input { on: boolean; range: number; probe: number }
export interface ScopeSource {
  readonly name: string;
  /** Echtes Gerät, keine Nachbildung */
  readonly device?: boolean;
  /** Die letzten n Abtastwerte */
  read(rate: number, n: number, inputs: Input[]): Promise<Block>;
  close(): Promise<void>;
}

/** Eingangsbereiche ±V nach der Beschreibung des 6022BE; Abtastraten: Teiler von 48 MHz, unter 1 MHz gemittelt */
export const RANGES = [0.5, 1, 2.5, 5];
export const RATES = [20e3, 50e3, 100e3, 200e3, 500e3, 1e6, 2e6, 4e6, 8e6, 12e6, 24e6];
/** Bytes je Abtastwert: Nur CH1 geht allein über USB, CH2 bringt CH1 immer mit */
export const widthOf = (inputs: Input[]) => (inputs[1].on ? 2 : 1);
/** Beide Kanäle teilen sich den USB-Durchsatz */
export const maxRate = (channels: number) => (channels > 1 ? 12e6 : 24e6);
/** Höchste Rate, bei der seconds in höchstens n Werte passen */
export const rateFor = (seconds: number, n: number, channels: number) => [...RATES].reverse().find(r => r <= maxRate(channels) && r * seconds <= n) ?? RATES[0];
export const rangeFor = (vdiv: number, probe: number) => RANGES.find(r => r >= 4 * vdiv / probe * 0.999) ?? RANGES[RANGES.length - 1];

export interface Demo {
  id: string; title: string; names: [string, string];
  signal: [(t: number) => number, (t: number) => number];
  /** Passende Einstellungen */
  tdiv: number; vdiv: [number, number]; offset: [number, number]; probe: number; trigger: { ch: number; level: number }; span: number; spectrum: number;
}

const TAU = 2 * Math.PI, sin = Math.sin;
const frac = (x: number) => x - Math.floor(x);

// Hochlauf: Drehfrequenz 40 → 400 Hz in 9 s, 1 s halten, in 4 s zurück; dabei läuft jede Ordnung durch die Eigenfrequenz
const UP = 9, HOLD = 1, DOWN = 4, LOW = 40, HIGH = 400, NATURAL = 900, ZETA = 0.035, ORDERS: [number, number][] = [[1, 0.22], [2, 0.1], [3, 0.13], [4, 0.05], [6, 0.06]];
export const RUNUP_SECONDS = UP + HOLD + DOWN;
export function runup(t: number): { f: number; turns: number } {
  const c = t - Math.floor(t / RUNUP_SECONDS) * RUNUP_SECONDS, d = HIGH - LOW;
  if (c < UP) return { f: LOW + d * c / UP, turns: LOW * c + d * c * c / (2 * UP) };
  const a = (LOW + HIGH) / 2 * UP;
  if (c < UP + HOLD) return { f: HIGH, turns: a + HIGH * (c - UP) };
  const e = c - UP - HOLD;
  return { f: HIGH - d * e / DOWN, turns: a + HIGH * HOLD + HIGH * e - d * e * e / (2 * DOWN) };
}
function vibration(t: number) {
  const { f, turns } = runup(t);
  let v = 0.03 * sin(TAU * 1700 * t);
  for (const [k, a] of ORDERS) {
    const r = k * f / NATURAL, re = 1 - r * r, im = 2 * ZETA * r;
    v += a / Math.sqrt(re * re + im * im) * sin(TAU * k * turns - Math.atan2(im, re));
  }
  return v;
}
/** PWM mit wanderndem Tastgrad, Periode 1 ms, Flanken 1 µs */
const PWM = 1000, duty = (t: number) => 0.5 + 0.42 * sin(TAU * t / 9);
const edge = (s: number) => (s <= 0 ? 0 : s >= 1e-6 ? 1 : s / 1e-6);
const pulse = (t: number, f: number, d: number) => { const s = frac(t * f) / f; return edge(s) - edge(s - d / f); };
/** Rechteck mit Tastgrad d hinter einem RC-Tiefpass, eingeschwungen */
function rc(t: number, f: number, d: number, tau: number) {
  const T = 1 / f, s = frac(t * f) * T, on = d * T, top = (1 - Math.exp(-on / tau)) / (1 - Math.exp(-T / tau)), low = top * Math.exp(-(T - on) / tau);
  return s < on ? 1 + (low - 1) * Math.exp(-s / tau) : top * Math.exp(-(s - on) / tau);
}

export const DEMOS: Demo[] = [
  { id: 'hochlauf', title: 'Motorhochlauf mit Resonanz', names: ['Schwingung', 'Drehzahlgeber'], signal: [vibration, t => 3.3 * pulse(runup(t).turns, 1, 0.5)],
    tdiv: 2e-3, vdiv: [0.5, 2], offset: [1, -3], probe: 1, trigger: { ch: 1, level: 1.65 }, span: 2000, spectrum: 0 },
  { id: 'pwm', title: 'PWM mit wanderndem Tastgrad', names: ['PWM', 'RC-Filter'], signal: [t => 5 * pulse(t, PWM, duty(t)), t => 5 * rc(t, PWM, duty(t), 1e-3)],
    tdiv: 200e-6, vdiv: [2, 2], offset: [0.5, -3.5], probe: 10, trigger: { ch: 0, level: 2.5 }, span: 20e3, spectrum: 0 },
  { id: 'fm', title: 'Frequenzmodulation', names: ['Träger', 'Modulation'], signal: [t => { const p = TAU * 10e3 * t - 4e3 * 5 * Math.cos(TAU * t / 5); return 2 * sin(p) + 0.25 * sin(2 * p) + 0.08 * sin(3 * p); }, t => sin(TAU * t / 5)],
    tdiv: 50e-6, vdiv: [1, 1], offset: [0, -2.5], probe: 1, trigger: { ch: 0, level: 0 }, span: 50e3, spectrum: 0 },
  { id: 'rechteck', title: 'Rechteck 1 kHz mit RC-Glied', names: ['Rechteck', 'hinter RC'], signal: [t => 2 * pulse(t, 1000, 0.5), t => 2 * rc(t, 1000, 0.5, 1e-4)],
    tdiv: 200e-6, vdiv: [1, 1], offset: [0.5, -3], probe: 1, trigger: { ch: 0, level: 1 }, span: 20e3, spectrum: 0 },
];

// Rauschen aus einer Tabelle: Normalverteilung, rund 0,6 LSB
const NOISE = Float32Array.from({ length: 8191 }, () => 0.6 * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random()));

export class DemoScope implements ScopeSource {
  readonly name = 'Demo (nachgebildetes Signal)';
  /** clock: Zeit in s (Tests) */
  constructor(public demo: Demo = DEMOS[0], private clock = () => performance.now() / 1000) {}
  async read(rate: number, n: number, inputs: Input[]): Promise<Block> {
    const t0 = this.clock() - n / rate;
    return { rate, ch: inputs.map((c, k) => {
      if (!c.on) return undefined;
      const f = this.demo.signal[k], lsb = c.range / 128, out = new Float32Array(n);
      let z = Math.floor(Math.random() * NOISE.length);
      for (let i = 0; i < n; i++) {
        if (++z >= NOISE.length) z = 0;
        out[i] = Math.max(-128, Math.min(127, Math.round(f(t0 + i / rate) / c.probe / lsb + NOISE[z]))) * lsb * c.probe;
      }
      return out;
    }) };
  }
  async close() { /* nichts offen */ }
}
