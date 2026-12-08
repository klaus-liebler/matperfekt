// Bode-Plotter am Modell: Frequenzgang durch Sinus-Anregung gegen die bekannte Übertragungsfunktion.
import { describe, expect, it } from 'vitest';
import { frestimate, injected, phasor } from '../src/engine/frestimate';
import type { Model } from '../src/engine/model';
import { Simulator } from './core';

const sim = (m: Model) => new Simulator(m).run();
const abs = (re: number, im: number) => Math.hypot(re, im), deg = (re: number, im: number) => Math.atan2(im, re) * 180 / Math.PI;

/** Regelkreis: Sollwert → Summe (w − y) → P-Regler → PT2 → y */
const loop: Model = { stopTime: 10, step: 0.01, solver: 'rk4', blocks: [
  { id: 'Sollwert', type: 'Constant', x: 0, y: 0, params: { Wert: 0 } },
  { id: 'e', type: 'Sum', x: 0, y: 0, params: { Vorzeichen2: -1 } },
  { id: 'Regler', type: 'Gain', x: 0, y: 0, params: { K: 2 } },
  { id: 'Strecke', type: 'PT2', x: 0, y: 0, params: { K: 1, D: 0.5, w0: 2 } }],
lines: [{ from: { block: 'Sollwert', port: 0 }, to: { block: 'e', port: 0 } }, { from: { block: 'Strecke', port: 0 }, to: { block: 'e', port: 1 } },
  { from: { block: 'e', port: 0 }, to: { block: 'Regler', port: 0 } }, { from: { block: 'Regler', port: 0 }, to: { block: 'Strecke', port: 0 } }] };

describe('Frestimate', () => {
  it('Fourier über ganze Perioden: Amplitude und Phase eines Sinus, Gleichanteil fällt weg', () => {
    const w = 3, t = Array.from({ length: 2001 }, (_, i) => i * (4 * 2 * Math.PI / w) / 2000);
    const [re, im] = phasor(t, t.map(s => 0.7 + 2 * Math.cos(w * s - 0.4)), w, 0);
    expect(abs(re, im)).toBeCloseTo(2, 4);
    expect(Math.atan2(im, re)).toBeCloseTo(-0.4, 4);
  });

  it('PT1 aus dem Modell: K/(1 + jωT)', () => {
    const K = 2, T = 0.5, m: Model = { stopTime: 3, step: 0.01, solver: 'rk4', blocks: [
      { id: 'u', type: 'Constant', x: 0, y: 0, params: { Wert: 1 } }, { id: 'G', type: 'PT1', x: 0, y: 0, params: { K, T } }],
    lines: [{ from: { block: 'u', port: 0 }, to: { block: 'G', port: 0 } }] };
    const ws = [0.2, 1, 2, 10, 50];
    const r = frestimate(m, { input: { block: 'u', port: 0 }, output: { block: 'G', port: 0 }, w: ws, settle: 10 }, sim); // eingeschwungen: Rest des Sprungs e^(−20)
    ws.forEach((w, i) => {
      expect(abs(r.re[i], r.im[i])).toBeCloseTo(K / Math.hypot(1, w * T), 3);
      expect(Math.abs(deg(r.re[i], r.im[i]) + Math.atan(w * T) * 180 / Math.PI)).toBeLessThan(0.1);
    });
  });

  it('geschlossener Kreis: vom Sollwert zum Istwert wie T = KR·G/(1 + KR·G), Störung am Reglerausgang', () => {
    const G = (w: number) => { const d = { re: 4 - w * w, im: 2 * 0.5 * 2 * w }; return { re: 4 * d.re / (d.re ** 2 + d.im ** 2), im: -4 * d.im / (d.re ** 2 + d.im ** 2) }; };
    const ws = [0.5, 2, 4];
    const ref = frestimate(loop, { input: { block: 'Sollwert', port: 0 }, output: { block: 'Strecke', port: 0 }, w: ws }, sim);
    const dist = frestimate(loop, { input: { block: 'Regler', port: 0 }, output: { block: 'Strecke', port: 0 }, w: ws }, sim);
    ws.forEach((w, i) => {
      const g = G(w), l = { re: 2 * g.re, im: 2 * g.im }, den = { re: 1 + l.re, im: l.im }, n = den.re ** 2 + den.im ** 2;
      const T = { re: (l.re * den.re + l.im * den.im) / n, im: (l.im * den.re - l.re * den.im) / n };
      const S = { re: (g.re * den.re + g.im * den.im) / n, im: (g.im * den.re - g.re * den.im) / n }; // G/(1 + KR·G)
      expect(ref.re[i]).toBeCloseTo(T.re, 3); expect(ref.im[i]).toBeCloseTo(T.im, 3);
      expect(dist.re[i]).toBeCloseTo(S.re, 3); expect(dist.im[i]).toBeCloseTo(S.im, 3);
    });
  });

  it('Messblöcke ändern das Modell nicht, unbekannte Signale und Frequenzen mit Meldung', () => {
    const m = injected(loop, { input: { block: 'Regler', port: 0 }, output: { block: 'Strecke', port: 0 }, w: [1] }, 1);
    expect(loop.blocks).toHaveLength(4);
    expect(m.lines.filter(l => l.from.block === 'Regler')).toEqual([{ from: { block: 'Regler', port: 0 }, to: { block: '__fr_sum', port: 0 } }]);
    expect(() => frestimate(loop, { input: { block: 'X', port: 0 }, output: { block: 'Strecke', port: 0 }, w: [1] }, sim)).toThrow(/„X“ gibt es im Modell nicht/);
    expect(() => frestimate(loop, { input: { block: 'Regler', port: 0 }, output: { block: 'Strecke', port: 0 }, w: [0] }, sim)).toThrow(/größer als 0/);
  });
});
