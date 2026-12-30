// Steuerung des Oszilloskops: Einstellungen, laufende Aufnahme, Trigger, Zeilen für das 3D-Spektrum. Ansicht: workspaces/osc-view.ts
import { findTrigger, measure, peak, spectrum, toColumns, type Measures, type Slope } from './analysis';
import { DEMOS, DemoScope, rangeFor, rateFor, type Block, type Demo, type Input, type ScopeSource } from './source';

export const TDIVS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 10e3, 20e3, 50e3, 100e3].map(u => u / 1e6);
export const VDIVS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
export const SPANS = [1e3, 2e3, 5e3, 10e3, 20e3, 50e3, 100e3, 200e3, 500e3, 1e6, 2e6, 5e6];
/** Teilungen des Bildschirms */
export const XDIV = 10, YDIV = 8;
/** Raster des 3D-Spektrums: Frequenz × Zeit */
export const COLS = 320, ROWS = 160;
/** Abtastwerte je Block; Linien im Spektrum bis span (vor dem Fenster) */
const SCREEN = 32768, FFT = 32768, LINES = 400, REFRESH = 40;

export interface Channel { name: string; on: boolean; vdiv: number; offset: number; probe: number }
export interface Frame extends Block { /** Lage des Triggers im Block; ohne Trigger die Mitte */ at: number; triggered: boolean; measures: (Measures | undefined)[] }
export interface SpectrumSettings { ch: number; span: number; /** Zeitachse in s */ seconds: number; /** dargestellter Bereich in dB */ dynamic: number }

export class Oscilloscope {
  source?: ScopeSource;
  demo = DEMOS[0];
  running = false;
  frame?: Frame;
  peak?: { f: number; db: number };
  tdiv = 1e-3;
  /** Lage des Triggers im Bild, in Teilungen rechts der Mitte */
  hpos = 0;
  channels: Channel[] = [0, 1].map(k => ({ name: `CH${k + 1}`, on: true, vdiv: 1, offset: 0, probe: 1 }));
  trigger = { ch: 0, slope: 'r' as Slope, level: 0, mode: 'auto' as 'auto' | 'normal' | 'single' };
  spec: SpectrumSettings = { ch: 0, span: 20e3, seconds: 10, dynamic: 60 };
  onLog: (text: string, level?: 'info' | 'warn' | 'error') => void = () => {};
  /** Neue Zeile für das 3D-Spektrum: Pegel in dBV je Spalte, 0 … span */
  onRow?: (db: Float32Array) => void;
  private listeners = new Set<() => void>();
  private run = 0;
  private lastRow = 0;

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  changed() { for (const l of this.listeners) l(); }

  async connect(s: ScopeSource) { await this.disconnect(); this.source = s; this.changed(); }
  async disconnect() { this.stop(); const s = this.source; this.source = undefined; await s?.close(); this.changed(); }

  /** Nachgebildetes Signal mit passenden Einstellungen; läuft sofort */
  async startDemo(d: Demo = this.demo) {
    await this.connect(new DemoScope(d));
    this.demo = d;
    this.tdiv = d.tdiv; this.hpos = 0; this.frame = this.peak = undefined;
    this.channels = d.names.map((name, k) => ({ name, on: true, vdiv: d.vdiv[k], offset: d.offset[k], probe: d.probe }));
    this.trigger = { ...d.trigger, slope: 'r', mode: 'auto' };
    this.spec = { ...this.spec, ch: d.spectrum, span: d.span };
    this.start();
  }

  inputs(): Input[] { return this.channels.map(c => ({ on: c.on, range: rangeFor(c.vdiv, c.probe), probe: c.probe })); }
  /** Oberer und unterer Rand des Spektrums in dBV: Vollausschlag des Kanals, auf 10 dB gerundet */
  levels(): [number, number] {
    const i = this.inputs()[this.spec.ch], top = Math.ceil(20 * Math.log10(i.range * i.probe / Math.SQRT2) / 10) * 10;
    return [top - this.spec.dynamic, top];
  }

  start() {
    if (this.running || !this.source) return;
    this.running = true; this.lastRow = 0;
    void this.loop(++this.run);
    this.changed();
  }
  stop() { this.running = false; this.run++; this.changed(); }

  private async loop(run: number) {
    const live = () => this.running && this.run === run;
    try {
      while (live()) {
        const t = performance.now();
        if (await this.acquire(live) && this.trigger.mode === 'single') { this.stop(); return; }
        if (!live()) return;
        const due = this.spec.seconds * 1000 / ROWS;
        if (t - this.lastRow >= due) {
          // im Takt bleiben, nach einer Pause (Tab im Hintergrund) neu ansetzen
          this.lastRow = t - this.lastRow > 3 * due ? t : this.lastRow + due;
          await this.acquireSpectrum(live);
        }
        this.changed();
        await new Promise(r => setTimeout(r, Math.max(4, REFRESH - (performance.now() - t))));
      }
    } catch (e) { if (live()) { this.onLog((e as Error).message, 'error'); this.stop(); } }
  }

  /** Ein Block für das Bild; true, wenn der Trigger kam */
  private async acquire(live: () => boolean): Promise<boolean> {
    const inputs = this.inputs(), active = inputs.filter(i => i.on).length, screen = this.tdiv * XDIV;
    if (!active) { this.frame = undefined; return false; }
    const rate = rateFor(screen * 2.2, SCREEN, active), n = Math.ceil(rate * screen * 2.2);
    const b = await this.source!.read(rate, n, inputs), src = b.ch[this.trigger.ch], c = this.channels[this.trigger.ch];
    if (!live()) return false;
    const before = (XDIV / 2 + this.hpos) * this.tdiv * rate, after = (XDIV / 2 - this.hpos) * this.tdiv * rate;
    const at = src && findTrigger(src, this.trigger.level, this.trigger.slope, 0.15 * c.vdiv, before, n - after);
    if (at === undefined && this.trigger.mode !== 'auto') return false;
    this.frame = { ...b, at: at ?? before, triggered: at !== undefined, measures: b.ch.map((d, k) => d && measure(d, rate, inputs[k].range * inputs[k].probe)) };
    return at !== undefined;
  }

  private async acquireSpectrum(live: () => boolean) {
    const s = this.spec, inputs = this.inputs();
    if (!inputs[s.ch].on) { this.peak = undefined; return; }
    const only = inputs.map((c, k) => ({ ...c, on: k === s.ch }));
    // so lange messen, dass LINES Linien bis span passen; hohe Abtastrate hält Spiegelfrequenzen aus dem Bild
    const rate = rateFor(LINES / s.span, FFT, 1), n = 2 ** Math.min(Math.log2(FFT), Math.ceil(Math.log2(rate * LINES / s.span)));
    const b = await this.source!.read(rate, n, only);
    if (!live() || s !== this.spec) return;
    const db = spectrum(b.ch[s.ch]!), df = rate / n;
    this.peak = peak(db, df, s.span);
    this.onRow?.(toColumns(db, df, s.span, COLS));
  }
}

export const oscilloscope = new Oscilloscope();
