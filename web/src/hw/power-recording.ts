// Aufzeichnung des PPK2: Strom mit 100 000 Werten/s und im selben Messwert die Eingänge D0…D7. Daraus Verlauf,
// Kennzahlen eines Ausschnitts und je Eingang die Abschnitte zwischen zwei Flanken mit Dauer, Ladung und Spitze.
import { SAMPLE_RATE } from './ppk2';

/** Alle Einzelwerte der letzten 5 Minuten (150 MB); davor bleiben Mittel, Minimum und Maximum je 10 ms */
export const CHUNK = 100_000, MAX_CHUNKS = 300, BLOCK = 1000;
/** Nach 12 Stunden ist Schluss (Speicher) */
export const MAX_SAMPLES = 12 * 3600 * SAMPLE_RATE;
/** Einzeln gemerkte Abschnitte je Eingang; die Statistik zählt alle */
export const MAX_PHASES = 20_000;

/** Abschnitt a ≤ n < b, in dem ein Eingang gleich blieb; q in A·Messwerten, siehe charge() */
export interface Phase { a: number; b: number; high: boolean; q: number; peak: number }
export interface PhaseStats { n: number; samples: number; q: number; qMin: number; qMax: number; peak: number; tMin: number; tMax: number }
export interface Stats { from: number; to: number; mean: number; min: number; max: number; q: number }
export interface Envelope { t: number[]; lo: number[]; hi: number[]; or: number[]; and: number[] }

const noStats = (): PhaseStats => ({ n: 0, samples: 0, q: 0, qMin: Infinity, qMax: -Infinity, peak: -Infinity, tMin: Infinity, tMax: 0 });
/** Summe der Ströme in Ladung (As) */
export const charge = (q: number) => q / SAMPLE_RATE;

interface Channel { start: number; q: number; peak: number; phases: Phase[]; high: PhaseStats; low: PhaseStats }

export class PowerRecording {
  /** Zahl der Messwerte; Zeit = Nummer / SAMPLE_RATE */
  n = 0;
  q = 0;
  max = -Infinity;
  /** Eingänge, die sich bewegt haben (Bitmaske) */
  moved = 0;
  readonly channels: Channel[] = Array.from({ length: 8 }, () => ({ start: -1, q: 0, peak: -Infinity, phases: [], high: noStats(), low: noStats() }));
  private i: (Float32Array | undefined)[] = [];
  private d: (Uint8Array | undefined)[] = [];
  private last = 0;
  // je Block (10 ms)
  private sum: number[] = []; private lo: number[] = []; private hi: number[] = []; private or: number[] = []; private and: number[] = [];
  private s = 0; private l = Infinity; private h = -Infinity; private o = 0; private x = 255;

  /** volts: Spannung, mit der die Energie gerechnet wird */
  constructor(readonly volts: number) {}
  get seconds() { return this.n / SAMPLE_RATE; }
  get full() { return this.n >= MAX_SAMPLES; }
  /** Ältester Messwert, der noch einzeln da ist */
  get rawFrom() { return Math.max(0, this.i.length - MAX_CHUNKS) * CHUNK; }
  /** Energie in J zur Ladungssumme q */
  energy(q: number) { return charge(q) * this.volts; }

  add(amps: number, logic: number) {
    if (this.full) return;
    const n = this.n, k = n % CHUNK;
    if (!k) {
      this.i.push(new Float32Array(CHUNK)); this.d.push(new Uint8Array(CHUNK));
      const old = this.i.length - MAX_CHUNKS - 1;
      if (old >= 0) this.i[old] = this.d[old] = undefined;
    }
    this.i[this.i.length - 1]![k] = amps; this.d[this.d.length - 1]![k] = logic;
    const edges = n ? logic ^ this.last : 0;
    if (edges) this.edge(edges, n);
    this.last = logic;
    if (this.moved) for (let c = 0; c < 8; c++) { const ch = this.channels[c]; if (amps > ch.peak) ch.peak = amps; }
    this.q += amps;
    if (amps > this.max) this.max = amps;
    this.s += amps; if (amps < this.l) this.l = amps; if (amps > this.h) this.h = amps; this.o |= logic; this.x &= logic;
    this.n++;
    if (this.n % BLOCK === 0) {
      this.sum.push(this.s); this.lo.push(this.l); this.hi.push(this.h); this.or.push(this.o); this.and.push(this.x);
      this.s = 0; this.l = Infinity; this.h = -Infinity; this.o = 0; this.x = 255;
    }
  }

  /** Flanken vor Messwert n. Der angefangene Abschnitt vor der ersten Flanke zählt nicht, ebenso der letzte offene. */
  private edge(edges: number, n: number) {
    this.moved |= edges;
    for (let c = 0; c < 8; c++) {
      if (!(edges >> c & 1)) continue;
      const ch = this.channels[c], high = !!(this.last >> c & 1);
      if (ch.start >= 0) {
        const p: Phase = { a: ch.start, b: n, high, q: this.q - ch.q, peak: ch.peak }, s = high ? ch.high : ch.low, len = p.b - p.a;
        s.n++; s.samples += len; s.q += p.q;
        s.qMin = Math.min(s.qMin, p.q); s.qMax = Math.max(s.qMax, p.q); s.peak = Math.max(s.peak, p.peak); s.tMin = Math.min(s.tMin, len); s.tMax = Math.max(s.tMax, len);
        ch.phases.push(p);
        if (ch.phases.length > MAX_PHASES * 1.1) ch.phases.splice(0, ch.phases.length - MAX_PHASES);
      }
      ch.start = n; ch.q = this.q; ch.peak = -Infinity;
    }
  }

  /** Kennzahlen der Messwerte a ≤ n < b; außerhalb der Einzelwerte auf ganze Blöcke gerundet */
  stats(a: number, b: number): Stats | undefined {
    [a, b] = this.clip(a, b);
    if (b <= a) return undefined;
    let q = 0, min = Infinity, max = -Infinity;
    for (let n = a; n < b;) {
      const k = n / BLOCK;
      if (Number.isInteger(k) && n + BLOCK <= b && k < this.sum.length) { q += this.sum[k]; min = Math.min(min, this.lo[k]); max = Math.max(max, this.hi[k]); n += BLOCK; continue; }
      const v = this.i[Math.floor(n / CHUNK)]![n % CHUNK];
      q += v; if (v < min) min = v; if (v > max) max = v; n++;
    }
    return { from: a, to: b, mean: q / (b - a), min, max, q };
  }
  /** Grenzen a, b, außerhalb der Einzelwerte auf ganze Blöcke gerundet */
  clip(a: number, b: number): [number, number] {
    const f = (n: number) => { n = Math.max(0, Math.min(this.n, Math.round(n))); return n < this.rawFrom ? Math.round(n / BLOCK) * BLOCK : n; };
    return [f(a), f(b)];
  }

  /** Block k (BLOCK Messwerte), sobald er voll ist */
  block(k: number) { return k < this.sum.length ? { lo: this.lo[k], hi: this.hi[k], mean: this.sum[k] / BLOCK } : undefined; }
  /** Einzelwert n (n ≥ rawFrom) */
  at(n: number) { return this.i[Math.floor(n / CHUNK)]![n % CHUNK]; }
  /** Mittel, Minimum, Maximum der Einzelwerte a ≤ n < b, die in einem CHUNK liegen */
  slice(a: number, b: number): { mean: number; lo: number; hi: number } {
    const c = Math.floor(a / CHUNK), v = this.i[c]!, o = c * CHUNK;
    let q = 0, lo = Infinity, hi = -Infinity;
    for (let k = a - o; k < b - o; k++) { const x = v[k]; q += x; if (x < lo) lo = x; if (x > hi) hi = x; }
    return { mean: q / (b - a), lo, hi };
  }

  /** Kleinster und größter Strom und Eingänge (ODER, UND) je Bildspalte */
  envelope(a: number, b: number, columns: number): Envelope {
    const e: Envelope = { t: [], lo: [], hi: [], or: [], and: [] };
    [a, b] = [Math.max(0, Math.floor(a)), Math.min(this.n, Math.ceil(b))];
    const step = Math.max(1, (b - a) / columns), blocks = step >= BLOCK;
    let n = a;
    // Einzelwerte fehlen: Blöcke, auch wenn sie breiter sind als eine Spalte
    const push = (t: number, lo: number, hi: number, or: number, and: number) => { e.t.push(t / SAMPLE_RATE); e.lo.push(lo); e.hi.push(hi); e.or.push(or); e.and.push(and); };
    const stop = Math.min(b, blocks ? this.sum.length * BLOCK : this.rawFrom);
    if (n < stop) {
      const per = Math.max(1, Math.round(step / BLOCK));
      for (let k = Math.floor(n / BLOCK); k * BLOCK < stop; k += per) {
        let lo = Infinity, hi = -Infinity, or = 0, and = 255;
        for (let j = k; j < Math.min(k + per, this.sum.length); j++) { if (this.lo[j] < lo) lo = this.lo[j]; if (this.hi[j] > hi) hi = this.hi[j]; or |= this.or[j]; and &= this.and[j]; }
        push(k * BLOCK, lo, hi, or, and);
      }
      n = stop;
    }
    if (n >= b) return e;
    for (let c = 0, from = n; from < b; c++) {
      const to = Math.min(b, Math.max(from + 1, Math.floor(n + (c + 1) * step)));
      let lo = Infinity, hi = -Infinity, or = 0, and = 255;
      for (let m = from; m < to; m++) { const ch = Math.floor(m / CHUNK), o = m - ch * CHUNK, v = this.i[ch]![o], d = this.d[ch]![o]; if (v < lo) lo = v; if (v > hi) hi = v; or |= d; and &= d; }
      push(from, lo, hi, or, and);
      from = to;
    }
    return e;
  }

  /** Mittelwerte gleicher Breite (in Messwerten) für Dateien: höchstens rows Zeilen, Eingänge am Anfang der Zeile */
  table(a: number, b: number, rows: number): { step: number; t: number[]; i: number[]; d: number[] } {
    a = Math.max(this.rawFrom, Math.floor(a)); b = Math.min(this.n, Math.ceil(b));
    const step = Math.max(1, Math.ceil((b - a) / rows)), t: number[] = [], i: number[] = [], d: number[] = [];
    for (let n = a; n + step <= b; n += step) {
      let q = 0;
      for (let m = n; m < n + step; m++) q += this.i[Math.floor(m / CHUNK)]![m % CHUNK];
      t.push(n / SAMPLE_RATE); i.push(q / step); d.push(this.d[Math.floor(n / CHUNK)]![n % CHUNK]);
    }
    return { step, t, i, d };
  }

  csv(a: number, b: number, rows: number) {
    const x = this.table(a, b, rows), lines = ['t_s;I_A;D0;D1;D2;D3;D4;D5;D6;D7'];
    for (let k = 0; k < x.t.length; k++) lines.push(`${x.t[k].toFixed(5)};${x.i[k].toExponential(5)};${Array.from({ length: 8 }, (_, c) => x.d[k] >> c & 1).join(';')}`);
    return { text: lines.join('\n') + '\n', step: x.step, count: x.t.length };
  }
  /** Alle gemerkten Abschnitte als Tabelle, zeitlich geordnet. names: Beschriftung der Eingänge */
  eventsCsv(names: string[] = []) {
    const all = this.channels.flatMap((ch, c) => ch.phases.map(p => ({ ...p, c }))).sort((x, y) => x.a - y.a || x.c - y.c);
    return ['Eingang;Name;Pegel;Beginn_s;Dauer_s;Ladung_As;Energie_J;Mittel_A;Spitze_A', ...all.map(p =>
      [`D${p.c}`, (names[p.c] ?? '').replace(/[;\r\n"]/g, ' '), p.high ? 1 : 0, (p.a / SAMPLE_RATE).toFixed(5), ((p.b - p.a) / SAMPLE_RATE).toFixed(5), charge(p.q).toExponential(5), this.energy(p.q).toExponential(5), (p.q / (p.b - p.a)).toExponential(5), p.peak.toExponential(5)].join(';'))].join('\n') + '\n';
  }
}
