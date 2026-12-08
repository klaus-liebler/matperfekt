// Bode-Plotter am Modell (wie frestimate in Simulink Control Design, aus BORIS: Frequenzgang durch Sinus-Anregung messen):
// Auf das Eingangssignal wird ein Sinus addiert, nach dem Einschwingen misst eine Fourier-Analyse über ganze Perioden
// Amplitude und Phase am Ausgang. Geht auch bei Nichtlinearitäten (dann die Beschreibungsfunktion bei dieser Amplitude).
import type { Model } from './model';
import type { SimResult } from './simulator';

export interface SignalEnd { block: string; port: number }
export interface FreqSpec {
  input: SignalEnd; output: SignalEnd;
  /** Kreisfrequenzen in rad/s */
  w: number[];
  /** Amplitude des Sinus (Vorgabe 1) */
  amplitude?: number;
  /** Ausgewertete Perioden (Vorgabe 4) */
  periods?: number;
  /** Einschwingzeit in s vor der Auswertung (Vorgabe: Stoppzeit des Modells, mindestens 3 Perioden) */
  settle?: number;
}
export interface FreqResult { w: number[]; re: number[]; im: number[] }

const SINE = '__fr_sine', SUM = '__fr_sum', U = '__fr_u', Y = '__fr_y';
/** Höchstens so viele Schritte je Frequenz; darunter wird die Schrittweite des Modells genommen, höchstens 1/100 Periode */
const MAX_STEPS = 20000;

/** Modell mit dem Sinus auf dem Eingangssignal und Messblöcken an Anregung und Ausgang */
export function injected(m: Model, s: FreqSpec, w: number): Model {
  const has = (e: SignalEnd, what: string) => {
    if (!m.blocks.some(b => b.id === e.block)) throw new Error(`Frestimate: ${what} „${e.block}“ gibt es im Modell nicht`);
  };
  has(s.input, 'Eingang'); has(s.output, 'Ausgang');
  const same = (a: SignalEnd, b: SignalEnd) => a.block === b.block && a.port === b.port;
  const lines = m.lines.map(l => (same(l.from, s.input) ? { ...l, from: { block: SUM, port: 0 } } : l));
  // Ausgang am selben Signal wie der Eingang: gemessen wird hinter der Summe
  const out = same(s.output, s.input) ? { block: SUM, port: 0 } : s.output;
  return { ...m, lines: [...lines,
    { from: s.input, to: { block: SUM, port: 0 } }, { from: { block: SINE, port: 0 }, to: { block: SUM, port: 1 } },
    { from: { block: SINE, port: 0 }, to: { block: U, port: 0 } }, { from: out, to: { block: Y, port: 0 } }],
  blocks: [...m.blocks,
    { id: SINE, type: 'Sine', x: 0, y: 0, params: { Amplitude: s.amplitude ?? 1, Frequenz_Hz: w / (2 * Math.PI), Phase_rad: 0, Offset: 0 } },
    { id: SUM, type: 'Sum', x: 0, y: 0, params: { Vorzeichen2: 1, Vorzeichen3: 0 } },
    { id: U, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: U } }, { id: Y, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: Y } }] };
}

/** Komplexe Amplitude (2/T)·∫ y·e^(−jωt) dt über [from, Ende], Trapezregel */
export function phasor(t: number[], y: number[], w: number, from: number): [number, number] {
  let re = 0, im = 0, t0 = NaN, t1 = NaN;
  for (let i = 1; i < t.length; i++) {
    if (t[i - 1] < from - 1e-12) continue;
    if (Number.isNaN(t0)) t0 = t[i - 1];
    t1 = t[i];
    const h = t[i] - t[i - 1], a = y[i - 1], b = y[i];
    re += h / 2 * (a * Math.cos(w * t[i - 1]) + b * Math.cos(w * t[i]));
    im -= h / 2 * (a * Math.sin(w * t[i - 1]) + b * Math.sin(w * t[i]));
  }
  const T = t1 - t0;
  return [2 * re / T, 2 * im / T];
}

/** Frequenzgang Ausgang/Anregung je Kreisfrequenz; sim rechnet ein Modell (im Skript-Worker oder in Tests direkt) */
export function frestimate(m: Model, s: FreqSpec, sim: (m: Model) => SimResult): FreqResult {
  if (!s.w.length || s.w.some(w => !(w > 0) || !Number.isFinite(w))) throw new Error('Frestimate: Frequenzen müssen endlich und größer als 0 sein');
  const periods = s.periods ?? 4, re: number[] = [], im: number[] = [];
  for (const w of s.w) {
    const P = 2 * Math.PI / w, settle = Math.max(3 * P, s.settle ?? (Number.isFinite(m.stopTime) ? m.stopTime : 0));
    // Auswertung über genau `periods` Perioden am Ende: Start auf ein Vielfaches der Periode legen
    const start = Math.ceil(settle / P) * P, stop = start + periods * P;
    // ganze Zahl Schritte je Periode: Beginn und Ende der Auswertung liegen genau auf dem Raster
    const step = P / Math.ceil(P / Math.min(P / 100, Math.max(m.step, stop / MAX_STEPS)));
    const r = sim({ ...injected(m, s, w), stopTime: stop, step });
    const u = r.recorded.get(U) as number[], y = r.recorded.get(Y) as number[];
    const [ur, ui] = phasor(r.t, u, w, start - step / 2), [yr, yi] = phasor(r.t, y, w, start - step / 2);
    const d = ur * ur + ui * ui;
    re.push((yr * ur + yi * ui) / d);
    im.push((yi * ur - yr * ui) / d);
  }
  return { w: [...s.w], re, im };
}
