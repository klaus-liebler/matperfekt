// Oszilloskop: Nachbildung des Wandlers, Trigger, Messwerte, Spektrum, Ablauf der Steuerung
import { describe, expect, it } from 'vitest';
import { findTrigger, measure, peak, spectrum, toColumns } from '../src/osc/analysis';
import { COLS, Oscilloscope } from '../src/osc/oscilloscope';
import { DEMOS, DemoScope, rangeFor, rateFor, runup, RUNUP_SECONDS, type Input } from '../src/osc/source';

const wave = (n: number, f: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => f(i));
const on = (range: number, probe = 1): Input => ({ on: true, range, probe }), off: Input = { on: false, range: 1, probe: 1 };
const demo = (id: string) => DEMOS.find(d => d.id === id)!;

describe('Auswertung', () => {
  it('findet den Trigger auf Bruchteile genau, mit Hysterese und ab from', () => {
    const d = wave(1000, i => Math.sin(2 * Math.PI * (i - 100.3) / 200));
    expect(findTrigger(d, 0, 'r', 0.1, 50, 1000)).toBeCloseTo(100.3, 2);
    expect(findTrigger(d, 0, 'f', 0.1, 50, 1000)).toBeCloseTo(200.3, 2);
    expect(findTrigger(d, 0, 'r', 0.1, 150, 1000)).toBeCloseTo(300.3, 2);
    expect(findTrigger(d, 2, 'r', 0.1, 0, 1000)).toBeUndefined();
    expect(findTrigger(wave(1000, i => (i % 2 ? 0.05 : -0.05)), 0, 'r', 0.1, 0, 1000)).toBeUndefined();
  });
  it('misst Sinus und Rechteck', () => {
    const s = measure(wave(10000, i => 1 + 2 * Math.sin(2 * Math.PI * i / 400 + 1)), 1e6, 5);
    expect(s.freq).toBeCloseTo(2500, 0); expect(s.vpp).toBeCloseTo(4, 2); expect(s.mean).toBeCloseTo(1, 3); expect(s.rms).toBeCloseTo(Math.sqrt(3), 3); expect(s.clipped).toBe(false);
    const r = measure(wave(10000, i => (i % 1000 < 300 ? 5 : 0)), 1e6, 5);
    expect(r.duty).toBeCloseTo(0.3, 2); expect(r.clipped).toBe(true);
    expect(measure(new Float32Array(100), 1e6, 5).freq).toBeUndefined();
    // kleines Signal mit Rauschen von ±2 Stufen
    expect(measure(wave(10000, i => 0.4 * Math.sin(2 * Math.PI * i / 1000 + 1) + 0.15 * (i * 7 % 5 / 2 - 1)), 1e6, 10).freq).toBeCloseTo(1000, -2);
  });
  it('Spektrum: Lage und Pegel in dBV stimmen auch zwischen zwei Linien', () => {
    const rate = 100e3, n = 4096, db = spectrum(wave(n, i => 0.7 + Math.SQRT2 * Math.sin(2 * Math.PI * 1234.5 * i / rate)));
    const p = peak(db, rate / n, 5000);
    expect(Math.abs(p.f - 1234.5)).toBeLessThan(1); expect(Math.abs(p.db)).toBeLessThan(0.3); expect(db[0]).toBeLessThan(-60);
    const cols = toColumns(db, rate / n, 5000, COLS);
    expect(cols.indexOf(Math.max(...cols)) / (COLS - 1) * 5000).toBeCloseTo(1234.5, -2);
    expect(Math.max(...cols)).toBeGreaterThan(-1.5);
  });
});

describe('Nachbildung', () => {
  it('wählt Rate und Bereich', () => {
    expect(rateFor(1e-6, 32768, 1)).toBe(24e6); expect(rateFor(1e-6, 32768, 2)).toBe(12e6); expect(rateFor(0.1, 32768, 2)).toBe(200e3);
    expect(rangeFor(0.1, 1)).toBe(0.5); expect(rangeFor(1, 1)).toBe(5); expect(rangeFor(5, 10)).toBe(2.5); expect(rangeFor(5, 1)).toBe(5);
  });
  it('liefert 8 Bit und übersteuert am Rand des Bereichs', async () => {
    const s = new DemoScope(demo('pwm'), () => 2), b = await s.read(1e6, 5000, [on(1), off]);
    expect(b.ch[1]).toBeUndefined(); expect(new Set(b.ch[0]).size).toBeLessThanOrEqual(256); expect(Math.max(...b.ch[0]!)).toBeCloseTo(127 / 128, 5);
  });
  it('Hochlauf: Drehwinkel ist das Integral der Frequenz, stärkste Schwingung bei der Eigenfrequenz', async () => {
    for (let t = 0.5; t < RUNUP_SECONDS - 0.01; t += 0.7) expect((runup(t + 1e-4).turns - runup(t - 1e-4).turns) / 2e-4).toBeCloseTo(runup(t).f, 1);
    // dritte Ordnung bei 300 Hz: 900 Hz
    const t = 9 * (300 - 40) / 360, rate = 100e3, n = 16384, b = await new DemoScope(demo('hochlauf'), () => t + n / rate / 2).read(rate, n, [on(2.5), off]);
    expect(Math.abs(peak(spectrum(b.ch[0]!), rate / n, 2000).f - 900)).toBeLessThan(15);
  });
});

describe('Ablauf', () => {
  it('jede Demo triggert, liefert Messwerte und Zeilen fürs Spektrum; Einzeln hält an', async () => {
    for (const d of DEMOS) {
      const o = new Oscilloscope(); let rows = 0;
      o.onRow = r => { rows++; expect(r.length).toBe(COLS); };
      await o.startDemo(d);
      await expect.poll(() => o.frame?.triggered && rows > 0).toBe(true);
      // Der Hochlauf beginnt bei 40 Hz: Je nach Uhrzeit passen anfangs keine zwei Perioden ins Bild
      await expect.poll(() => o.frame!.measures[d.trigger.ch]!.freq ?? 0, { message: d.id, timeout: 5000 }).toBeGreaterThan(30); expect(o.frame!.measures.some(m => m!.clipped), d.id).toBe(false);
      o.stop(); o.trigger = { ...o.trigger, mode: 'single' }; o.start();
      await expect.poll(() => o.running).toBe(false);
      o.trigger = { ...o.trigger, mode: 'normal', level: 100 }; o.frame = undefined; o.start();
      await new Promise(r => setTimeout(r, 120));
      expect(o.frame).toBeUndefined(); expect(o.running).toBe(true);
      await o.disconnect(); expect(o.running).toBe(false);
    }
  });
});
