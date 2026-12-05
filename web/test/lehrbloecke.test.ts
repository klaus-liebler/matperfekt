// BORIS-Lehrblöcke gegen geschlossene Lösungen
import { describe, expect, it } from 'vitest';
import type { Model } from '../src/engine/model';
import { Simulator } from '../src/engine/simulator';

/** Sprungantwort (Sprung bei t = 0 auf 1) eines Blocks, ohne weitere Eingänge */
export function stepOf(type: string, params: Record<string, number>, stopTime = 10, step = 0.001, input: Record<string, number> = {}) {
  const m: Model = { stopTime, step, solver: 'rk4', blocks: [
    { id: 'w', type: 'Step', x: 0, y: 0, params: { Zeit: 0, ...input } },
    { id: 'g', type, x: 0, y: 0, params },
    { id: 'r', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'y' } }],
  lines: [{ from: { block: 'w', port: 0 }, to: { block: 'g', port: 0 } }, { from: { block: 'g', port: 0 }, to: { block: 'r', port: 0 } }] };
  const r = new Simulator(m).run();
  return { t: r.t, y: r.recorded.get('r') as number[] };
}
const worst = (t: number[], y: number[], f: (t: number) => number) => Math.max(...t.map((s, i) => Math.abs(y[i] - f(s))));

describe('Strecken', () => {
  it('PT1T2 folgt K·(1 − (T1·e^(−t/T1) − T2·e^(−t/T2))/(T1 − T2))', () => {
    const K = 2, T1 = 1.5, T2 = 0.4, { t, y } = stepOf('PT1T2', { K, T1, T2 });
    expect(worst(t, y, s => K * (1 - (T1 * Math.exp(-s / T1) - T2 * Math.exp(-s / T2)) / (T1 - T2)))).toBeLessThan(1e-6);
  });

  it('PT2 mit D und ω0: Überschwingen e^(−πD/√(1−D²)), Endwert K', () => {
    for (const D of [0.1, 0.3, 0.7]) {
      const K = 1.5, w0 = 3, { t, y } = stepOf('PT2', { K, D, w0 }, 30);
      const wd = w0 * Math.sqrt(1 - D * D), phi = Math.acos(D);
      expect(worst(t, y, s => K * (1 - Math.exp(-D * w0 * s) * Math.sin(wd * s + phi) / Math.sqrt(1 - D * D)))).toBeLessThan(1e-6);
      expect(Math.max(...y) / K - 1).toBeCloseTo(Math.exp(-Math.PI * D / Math.sqrt(1 - D * D)), 4);
    }
    const a = stepOf('PT2', { K: 1, D: 1, w0: 2 }, 10);   // aperiodischer Grenzfall
    expect(worst(a.t, a.y, s => 1 - (1 + 2 * s) * Math.exp(-2 * s))).toBeLessThan(1e-6);
  });
});
