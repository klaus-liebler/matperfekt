import { describe, expect, it } from 'vitest';
import { library } from '../src/engine/library';
import type { Model } from '../src/engine/model';
import { ptnShape, strejc } from '../src/engine/ptn';
import { Simulator } from '../src/engine/simulator';

// Tafel nach Strejc (z. B. Lunze, Regelungstechnik 1; Unbehauen): T_E/T_B und T_B/T je Ordnung
const TABLE: [number, number, number][] = [[2, 0.104, 2.718], [3, 0.218, 3.695], [4, 0.319, 4.463], [5, 0.410, 5.119], [6, 0.493, 5.699],
  [7, 0.570, 6.226], [8, 0.642, 6.711], [9, 0.709, 7.164], [10, 0.773, 7.590]];

/** Sprungantwort simulieren und T_E, T_B über die Wendetangente zurückmessen */
function measure(params: Record<string, number>, stopTime: number) {
  const m: Model = { stopTime, step: stopTime / 20000, solver: 'rk4', blocks: [
    { id: 'w', type: 'Step', x: 0, y: 0, params: { Zeit: 0 } },
    { id: 'g', type: 'PTn', x: 0, y: 0, params },
    { id: 'r', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'y' } }],
  lines: [{ from: { block: 'w', port: 0 }, to: { block: 'g', port: 0 } }, { from: { block: 'g', port: 0 }, to: { block: 'r', port: 0 } }] };
  const y = new Simulator(m).run().recorded.get('r')!, h = m.step, K = params.K ?? 1;
  let best = 0, at = 0;
  for (let k = 1; k < y.length - 1; k++) { const s = (y[k + 1] - y[k - 1]) / (2 * h); if (s > best) { best = s; at = k; } }
  const tw = at * h, TE = tw - y[at] / best, TB = K / best;
  return { TE, TB, end: y.at(-1)! };
}

describe('PTn nach Strejc', () => {
  it('trifft die Literaturtafel', () => {
    expect(ptnShape(1)).toEqual({ te: 0, tb: 1 });
    for (const [n, ratio, tb] of TABLE) {
      const s = ptnShape(n);
      expect(s.te / s.tb, `n = ${n}`).toBeCloseTo(ratio, 3);
      expect(s.tb, `n = ${n}`).toBeCloseTo(tb, 3);
    }
  });

  it('wählt die kleinere Ordnung und gleicht mit Totzeit aus', () => {
    const q = strejc(1, 5);   // 0,2 liegt zwischen n = 2 (0,104) und n = 3 (0,218)
    expect(q.n).toBe(2);
    expect(q.T).toBeCloseTo(5 / 2.71828, 4);
    expect(q.Tt).toBeCloseTo(1 - 0.28172 * q.T, 3);
    expect(strejc(0, 3)).toEqual({ n: 1, T: 3, Tt: 0 });
    const s4 = ptnShape(4), exact = strejc(s4.te * 2, s4.tb * 2);
    expect(exact.n).toBe(4); expect(exact.T).toBeCloseTo(2, 10); expect(exact.Tt).toBeCloseTo(0, 10);
    expect(strejc(10, 5).n).toBe(10);                      // jenseits der Tafel: n = 10 und Totzeit
    expect(() => strejc(1, 0)).toThrow(/T_B/);
  });

  it('Sprungantwort hat die vorgegebenen T_E und T_B (±2 %)', () => {
    for (const [TE, TB] of [[1, 5], [0.5, 10], [2, 6], [3, 4], [0.2, 2]]) {
      const r = measure({ K: 2, Eingabe: 0, T_E: TE, T_B: TB }, 8 * (TE + TB));
      expect(Math.abs(r.TE - TE) / TE, `T_E für ${TE}/${TB}: ${r.TE}`).toBeLessThan(0.02);
      expect(Math.abs(r.TB - TB) / TB, `T_B für ${TE}/${TB}: ${r.TB}`).toBeLessThan(0.02);
      expect(r.end).toBeCloseTo(2, 2);
    }
  });

  it('direkt mit n und T', () => {
    const r = measure({ K: 1, Eingabe: 1, n: 3, T: 2, Totzeit: 0.5 }, 40), s = ptnShape(3);
    expect(r.TE).toBeCloseTo(s.te * 2 + 0.5, 2);
    expect(r.TB).toBeCloseTo(s.tb * 2, 2);
    expect(library.find(t => t.type === 'PTn')!.label).toBe('PTn (T_E, T_B)');
  });
});
