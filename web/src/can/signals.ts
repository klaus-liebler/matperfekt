// Signale einer CAN-Messung (Modus „Signale“, docs/can-signale.md): sammelt Verläufe aus den DBCs der Kanäle, der Buslast
// und den Werten der anderen Modi (OBD-2, ISOBUS, CANopen). Nur Logik; die Ansicht signals-view zeichnet.
// Alle Verläufe haben dieselbe Zeit (s seit dem Start der Messung), auch wenn die Adapter eigene Zeitstempel zählen.
import { isFd, type CanFrame } from '../hw/can';
import type { CanRing } from '../hw/can-hub';
import { ticks } from '../ui/scope';
import { decodeSignal, rawValue, type ViewSignal } from '../hw/dbc-view';
import type { RunSignal } from '../engine/runs';
import type { TraceDbc } from './trace';
import type { Measurement } from './measurement';

export interface SignalInfo { key: string; unit: string }
export interface Series extends SignalInfo { t: number[]; y: number[]; last?: number; min: number; max: number; count: number }

/** Werte je gewähltem Signal; darüber fällt das älteste Zehntel weg */
export const MAX_POINTS = 200_000;
/** Nicht gewählte Werte der anderen Modi: kurze Vorgeschichte, falls man sie später wählt */
const MAX_SPARE = 10_000;

/** Bits einer klassischen Botschaft auf der Leitung mit Stopfbits und Pause (3 Bit) danach */
export function classicBits(f: Pick<CanFrame, 'id' | 'ext' | 'data' | 'rtr'>) {
  const bits: number[] = [0];
  const put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push(v >>> i & 1); };
  const rtr = f.rtr ? 1 : 0;
  if (f.ext) { put(f.id >>> 18, 11); put(3, 2); put(f.id & 0x3ffff, 18); put(rtr, 1); put(0, 2); }
  else { put(f.id, 11); put(rtr, 1); put(0, 2); }
  put(Math.min(8, f.data.length), 4);
  if (!rtr) for (const b of f.data) put(b, 8);
  let crc = 0;
  for (const b of bits) { const x = b ^ crc >>> 14 & 1; crc = crc << 1 & 0x7fff; if (x) crc ^= 0x4599; }
  put(crc, 15);
  // Nach fünf gleichen Bits folgt ein entgegengesetztes, das selbst mitzählt
  let stuffed = 0, run = 0, last = -1;
  for (const b of bits) {
    if (b === last) run++; else { last = b; run = 1; }
    if (run === 5) { stuffed++; last = 1 - b; run = 1; }
  }
  return bits.length + stuffed + 13;
}

/** Dauer einer Botschaft auf dem Bus in s; CAN FD ohne Stopfbits im Datenteil gerechnet, also etwas zu wenig */
export function frameSeconds(f: CanFrame, bitrate: number, dataBitrate: number) {
  if (!(bitrate > 0)) return 0;
  if (!isFd(f)) return classicBits(f) / bitrate;
  const n = f.data.length, fast = f.brs && dataBitrate > 0 ? dataBitrate : bitrate;
  return ((f.ext ? 49 : 30) / bitrate) + (4 + 8 * n + (n > 16 ? 21 : 17) + 5) / fast;
}

/** Ausschnitt fürs Zeichnen: je Abschnitt höchstens kleinster und größter Wert, dazu je ein Punkt vor und nach dem Fenster */
export function reduce(s: Pick<Series, 't' | 'y'>, from: number, to: number, buckets: number): { x: number[]; y: number[] } {
  const find = (v: number) => { let a = 0, b = s.t.length; while (a < b) { const m = a + b >> 1; if (s.t[m] < v) a = m + 1; else b = m; } return a; };
  const i0 = Math.max(0, find(from) - 1), i1 = Math.min(s.t.length, find(to) + 1), x: number[] = [], y: number[] = [];
  if (i1 - i0 <= buckets * 2) return { x: s.t.slice(i0, i1), y: s.y.slice(i0, i1) };
  const add = (i: number) => { x.push(s.t[i]); y.push(s.y[i]); };
  for (let k = 0; k < buckets; k++) {
    const a = i0 + Math.floor((i1 - i0) * k / buckets), b = i0 + Math.floor((i1 - i0) * (k + 1) / buckets);
    let lo = a, hi = a;
    for (let i = a; i < b; i++) { if (s.y[i] < s.y[lo]) lo = i; if (s.y[i] > s.y[hi]) hi = i; }
    if (lo === hi) add(lo); else { add(Math.min(lo, hi)); add(Math.max(lo, hi)); }
  }
  return { x, y };
}

/** Wert zur Zeit t: der letzte davor (Botschaften halten ihren Wert bis zur nächsten) */
export function valueAt(s: Pick<Series, 't' | 'y'>, t: number): number | undefined {
  let a = 0, b = s.t.length;
  while (a < b) { const m = a + b >> 1; if (s.t[m] <= t) a = m + 1; else b = m; }
  return a ? s.y[a - 1] : undefined;
}

/** XY-Verlauf: y zu jeder Zeit von sy über dem Wert, den sx dann hatte */
export function xyPairs(sx: Pick<Series, 't' | 'y'>, sy: Pick<Series, 't' | 'y'>, from = -Infinity) {
  const x: number[] = [], y: number[] = [];
  let k = -1;
  for (let i = 0; i < sy.t.length; i++) {
    while (k + 1 < sx.t.length && sx.t[k + 1] <= sy.t[i]) k++;
    if (k >= 0 && sy.t[i] >= from) { x.push(sx.y[k]); y.push(sy.y[i]); }
  }
  return { x, y };
}

interface Tap { sig: ViewSignal; mux?: ViewSignal; series: Series }

export class SignalStore {
  readonly series = new Map<string, Series>();
  /** Gewählte Signale in der Reihenfolge der Messung */
  wanted: string[] = [];
  private taps = new Map<string, Tap[]>();
  private offsets = new Map<string, number>();
  private load = new Map<string, { busy: number; marks: { t: number; busy: number }[] }>();
  private channels: Measurement['kanaele'] = [];
  private t0 = 0;

  constructor(private dbc: TraceDbc, private now: () => number) {}

  /** Neue Messung: Verläufe leeren, Zeit beginnt bei 0 */
  restart() { this.t0 = this.now(); this.series.clear(); this.offsets.clear(); this.load.clear(); this.taps.clear(); }
  time() { return this.now() - this.t0; }

  /** Auswahl und DBCs aus der Messung; neu gewählte DBC-Signale werden aus dem Puffer nachgeholt */
  configure(m: Measurement, ring: CanRing, running: boolean) {
    this.channels = m.kanaele;
    this.wanted = m.signale?.liste ?? [];
    this.taps.clear();
    const fresh = new Set<Series>();
    for (const c of m.kanaele) for (const msg of this.dbc.messages(c.name)) for (const sig of msg.signals) {
      const key = `${c.name}/${msg.name}.${sig.name}`;
      if (!this.wanted.includes(key)) continue;
      let s = this.series.get(key);
      if (!s) { s = this.make(key, sig.unit); fresh.add(s); }
      const id = `${c.name}|${msg.ext}|${msg.id}`, list = this.taps.get(id) ?? [];
      if (list.some(t => t.series === s)) continue;
      list.push({ sig, mux: typeof sig.mux === 'number' ? msg.signals.find(x => x.mux === 'M') : undefined, series: s });
      this.taps.set(id, list);
    }
    for (const k of [...this.series.keys()]) if (this.isDbc(k) && !this.wanted.includes(k)) this.series.delete(k);
    if (running && fresh.size) for (let k = 0; k < ring.size; k++) {
      const f = ring.get(k), off = this.offsets.get(f.ch ?? '');
      if (off !== undefined && f.t + off >= this.t0) this.tap(f, f.t + off - this.t0, fresh);
    }
  }
  private isDbc(key: string) { const ch = key.slice(0, key.indexOf('/')); return this.channels.some(c => c.name === ch) && key.includes('.'); }

  private make(key: string, unit: string) {
    const s: Series = { key, unit, t: [], y: [], min: Infinity, max: -Infinity, count: 0 };
    this.series.set(key, s);
    return s;
  }
  private add(s: Series, t: number, v: number) {
    if (!Number.isFinite(v)) return;
    s.t.push(t); s.y.push(v); s.last = v; s.count++;
    if (v < s.min) s.min = v;
    if (v > s.max) s.max = v;
    const max = this.wanted.includes(s.key) ? MAX_POINTS : MAX_SPARE;
    if (s.t.length > max) { const n = s.t.length - Math.floor(max * 0.9); s.t.splice(0, n); s.y.splice(0, n); }
  }

  /** Wert eines anderen Modus (OBD-2, ISOBUS, CANopen) zur jetzigen Zeit */
  push(key: string, unit: string, v: number) { this.add(this.series.get(key) ?? this.make(key, unit), this.time(), v); }

  frame(f: CanFrame) {
    const ch = f.ch ?? '', now = this.now(), off = now - f.t, old = this.offsets.get(ch);
    // Zeitstempel zählen ab dem Öffnen des Adapters; ein Sprung heißt neu verbunden
    if (old === undefined || off < old || off > old + 0.5) this.offsets.set(ch, off);
    const c = this.channels.find(x => x.name === ch);
    if (c) { const l = this.load.get(ch); if (l) l.busy += frameSeconds(f, c.bitrate, c.datenbitrate); }
    this.tap(f, f.t + this.offsets.get(ch)! - this.t0);
  }
  private tap(f: CanFrame, t: number, only?: Set<Series>) {
    if (f.rtr || f.err) return;
    for (const x of this.taps.get(`${f.ch ?? ''}|${f.ext}|${f.id}`) ?? []) {
      if (only && !only.has(x.series)) continue;
      if (x.mux && Number(rawValue(x.mux, f.data)) !== x.sig.mux) continue;
      this.add(x.series, t, decodeSignal(x.sig, f.data));
    }
  }

  /** Buslast der letzten Sekunde je Kanal in Prozent (regelmäßig aufrufen, solange die Messung läuft) */
  sampleLoad() {
    const t = this.time();
    for (const c of this.channels) {
      let l = this.load.get(c.name);
      if (!l) this.load.set(c.name, l = { busy: 0, marks: [] });
      l.marks.push({ t, busy: l.busy });
      while (l.marks.length > 2 && l.marks[1].t <= t - 1) l.marks.shift();
      const a = l.marks[0];
      if (t > a.t) this.push(`${c.name}/Buslast`, '%', Math.min(100, (l.busy - a.busy) / (t - a.t) * 100));
    }
  }

  /** Alles, was sich wählen lässt: DBC-Signale, Buslast, bisher gemeldete Werte der anderen Modi */
  available(): SignalInfo[] {
    const r = new Map<string, string>();
    for (const c of this.channels) {
      for (const m of this.dbc.messages(c.name)) for (const s of m.signals) r.set(`${c.name}/${m.name}.${s.name}`, s.unit);
      r.set(`${c.name}/Buslast`, '%');
    }
    for (const s of this.series.values()) r.set(s.key, s.unit);
    return [...r].map(([key, unit]) => ({ key, unit })).sort((a, b) => a.key.localeCompare(b.key, 'de'));
  }

  /** Letzter Wert eines Signals; ein nicht gewähltes DBC-Signal aus der jüngsten Botschaft im Puffer */
  lastValue(key: string, ring: CanRing): number | undefined {
    const s = this.series.get(key);
    if (s?.last !== undefined) return s.last;
    const ch = key.slice(0, key.indexOf('/')), name = key.slice(ch.length + 1);
    for (const msg of this.dbc.messages(ch)) for (const sig of msg.signals) {
      if (`${msg.name}.${sig.name}` !== name) continue;
      const mux = typeof sig.mux === 'number' ? msg.signals.find(x => x.mux === 'M') : undefined;
      for (let k = ring.size - 1; k >= 0; k--) {
        const f = ring.get(k);
        if (f.ch !== ch || f.id !== msg.id || f.ext !== msg.ext || f.rtr || f.err) continue;
        if (!mux || Number(rawValue(mux, f.data)) === sig.mux) return decodeSignal(sig, f.data);
      }
    }
    return undefined;
  }

  /** Bereich für Balken und Rundinstrument: aus der DBC, Prozent 0 … 100, sonst aufgerundet aus den Werten */
  range(key: string): [number, number] {
    const ch = key.slice(0, key.indexOf('/')), name = key.slice(ch.length + 1), s = this.series.get(key);
    for (const m of this.dbc.messages(ch)) for (const g of m.signals) if (`${m.name}.${g.name}` === name && g.min !== undefined && g.max !== undefined) return [g.min, g.max];
    if (s?.unit === '%' && s.min >= 0 && s.max <= 100) return [0, 100];
    if (!s?.count) return [0, 1];
    const lo = Math.min(0, s.min), hi = Math.max(0, s.max);
    if (lo === hi) return [0, 1];
    const t = ticks(lo, hi, 5), step = t[1] - t[0];
    return [Math.floor(lo / step + 1e-9) * step + 0, Math.ceil(hi / step - 1e-9) * step + 0]; // + 0 macht aus -0 eine 0
  }

  chosen() { return this.wanted.map(k => this.series.get(k)).filter(s => s !== undefined); }
  /** Gewählte Verläufe für Daten-Inspektor und Workspace */
  runSignals(): RunSignal[] { return this.chosen().filter(s => s.t.length).map(s => ({ name: s.unit ? `${s.key} [${s.unit}]` : s.key, t: [...s.t], y: [...s.y] })); }
}

/** Variablenname im Workspace: „virtuell0/Motor.Drehzahl“ → „Motor_Drehzahl“; bei Gleichheit mit Nummer */
export function variableNames(keys: string[]): string[] {
  const used = new Set<string>();
  return keys.map(k => {
    let n = k.slice(k.indexOf('/') + 1).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!/^[A-Za-z]/.test(n)) n = `s_${n}`;
    let name = n;
    for (let i = 2; used.has(name); i++) name = `${n}_${i}`;
    used.add(name);
    return name;
  });
}
