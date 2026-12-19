// Zeitglieder TON, TOF, TP, Zähler CTU, CTD, CTUD und Flankenerkennung nach IEC 61131-3 (IecBlocks.cs) gegen das Zeitdiagramm der Norm
import { describe, expect, it } from 'vitest';
import type { Model } from '../src/engine/model';
import { Simulator } from './core';

const DT = 0.01;
/** IN als Treppe: an in den Intervallen [ein, aus) */
function run(type: string, params: Record<string, number>, intervals: [number, number][], stopTime = 10) {
  const Zeiten = [0, ...intervals.flat()], Werte = [0, ...intervals.flatMap(() => [1, 0])];
  const m: Model = { stopTime, step: DT, solver: 'rk4', lines: [], blocks: [
    { id: 'in', type: 'SignalEditor', x: 0, y: 0, params: { Zeiten, Werte, Interpolation: 1, Ende: 0 } },
    { id: 'b', type, x: 0, y: 0, params },
    { id: 'q', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'q' } },
    { id: 'et', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'et' } }] };
  m.lines.push({ from: { block: 'in', port: 0 }, to: { block: 'b', port: 0 } }, { from: { block: 'b', port: 0 }, to: { block: 'q', port: 0 } });
  if (type !== 'EdgeDetect') m.lines.push({ from: { block: 'b', port: 1 }, to: { block: 'et', port: 0 } });
  else m.blocks.pop();
  const r = new Simulator(m).run(), q = r.recorded.get('q') as number[], et = r.recorded.get('et') as number[] | undefined;
  const at = (s: number) => Math.round(s / DT);
  return { q: (s: number) => q[at(s)], et: (s: number) => et![at(s)], all: q };
}

describe('Zeitglieder nach IEC 61131-3', () => {
  it('TON blendet kurze Impulse aus und schaltet nach PT', () => {
    const r = run('TON', { PT: 1 }, [[1, 1.5], [3, 6]]);
    expect([0.5, 1.2, 1.7, 3.5, 3.95, 4.05, 5.9, 6.1].map(r.q)).toEqual([0, 0, 0, 0, 0, 1, 1, 0]);
    expect(r.et(1.2)).toBeCloseTo(0.2, 6);
    expect(r.et(1.7)).toBe(0);
    expect(r.et(5)).toBe(1);
    expect(r.et(6.5)).toBe(0);
  });

  it('TOF verlängert und startet bei erneutem IN neu', () => {
    const r = run('TOF', { PT: 2 }, [[1, 2], [3, 3.5], [7, 7.2]]);
    // an ab 1; IN fällt bei 2, kommt bei 3 wieder: Zeit neu; aus 2 s nach 3,5 = 5,5
    expect([0.5, 1.1, 2.9, 3.2, 5.4, 5.6, 7.1, 9.1, 9.3].map(r.q)).toEqual([0, 1, 1, 1, 1, 0, 1, 1, 0]);
    expect(r.et(4.5)).toBeCloseTo(1, 6);
    expect(r.et(6)).toBe(2);   // ET bleibt nach Ablauf auf PT
    expect(r.et(7.1)).toBe(0);
  });

  it('TOF bleibt aus, wenn IN beim Start 0 ist', () => {
    expect(run('TOF', { PT: 1 }, [], 3).all.every(v => v === 0)).toBe(true);
  });

  it('TP: fester Impuls, IN währenddessen ohne Wirkung', () => {
    const r = run('TP', { PT: 1 }, [[1, 1.2], [1.5, 1.7], [3, 6]]);
    // Impuls 1–2 (zweite Flanke bei 1,5 ignoriert), 3–4 trotz langem IN
    expect([0.5, 1.1, 1.9, 2.1, 3.5, 4.1, 5.5].map(r.q)).toEqual([0, 1, 1, 0, 1, 0, 0]);
    expect(r.et(5)).toBe(1);    // nach dem Impuls bei IN = 1: ET = PT
    expect(r.et(6.5)).toBe(0);  // IN = 0: ET zurück auf 0
    expect(r.et(1.5)).toBeCloseTo(0.5, 6);
  });
});

describe('Zähler nach IEC 61131-3', () => {
  /** Je Eingang die Intervalle [ein, aus), in denen er 1 ist; liefert die Ausgänge der Reihe nach */
  const count = (type: string, PV: number, inputs: [number, number][][], outputs: number) => {
    const m: Model = { stopTime: 10, step: DT, solver: 'rk4', lines: [], blocks: [{ id: 'z', type, x: 0, y: 0, params: { PV } }] };
    inputs.forEach((iv, i) => {
      m.blocks.push({ id: `i${i}`, type: 'SignalEditor', x: 0, y: 0, params: { Zeiten: [0, ...iv.flat(), 9], Werte: [0, ...iv.flatMap(() => [1, 0]), 0], Interpolation: 1, Ende: 0 } });
      m.lines.push({ from: { block: `i${i}`, port: 0 }, to: { block: 'z', port: i } });
    });
    for (let k = 0; k < outputs; k++) {
      m.blocks.push({ id: `o${k}`, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: `o${k}` } });
      m.lines.push({ from: { block: 'z', port: k }, to: { block: `o${k}`, port: 0 } });
    }
    const r = new Simulator(m).run();
    return (s: number) => Array.from({ length: outputs }, (_, k) => (r.recorded.get(`o${k}`) as number[])[Math.round(s / DT)]);
  };
  const pulses: [number, number][] = [[1, 1.4], [2, 2.4], [3, 3.4], [4, 4.4]];

  it('CTU: Q ab PV, zählt weiter, R setzt auf 0', () => {
    const z = count('CTU', 3, [pulses, [[5, 5.5]]], 2);
    expect([0.5, 1.2, 2.5, 3.1, 4.5, 5.2, 6].map(z)).toEqual([[0, 0], [0, 1], [0, 2], [1, 3], [1, 4], [0, 0], [0, 0]]);
  });
  it('CTD: LD lädt PV, Q bei 0', () => {
    const z = count('CTD', 2, [pulses, [[0.2, 0.5]]], 2);
    expect([0.1, 0.7, 1.2, 2.2, 3.2].map(z)).toEqual([[1, 0], [0, 2], [0, 1], [1, 0], [1, -1]]);
  });
  it('CTUD: auf, ab, gleichzeitig hebt sich auf, R vor LD', () => {
    const z = count('CTUD', 2, [[[1, 1.4], [2, 2.4], [4, 4.4]], [[3, 3.4], [4, 4.4]], [[6, 6.5]], [[5, 5.5], [6, 7]]], 3);
    expect([0.5, 1.2, 2.2, 3.2, 4.2, 5.2, 6.2, 6.8].map(z)).toEqual([[0, 1, 0], [0, 0, 1], [1, 0, 2], [0, 0, 1], [0, 0, 1], [1, 0, 2], [0, 1, 0], [1, 0, 2]]);
  });
});

describe('Flankenerkennung', () => {
  const pulses = (r: { all: number[] }) => r.all.reduce((n, v, i) => n + (v === 1 && r.all[i - 1] !== 1 ? 1 : 0), 0);
  it('R_TRIG, F_TRIG und beide: genau ein Schritt je Flanke', () => {
    const iv: [number, number][] = [[1, 2], [3, 3.4], [5, 8]];
    const rise = run('EdgeDetect', { Flanke: 0 }, iv), fall = run('EdgeDetect', { Flanke: 1 }, iv), both = run('EdgeDetect', { Flanke: 2 }, iv);
    expect([pulses(rise), pulses(fall), pulses(both)]).toEqual([3, 3, 6]);
    expect(rise.all.filter(v => v === 1).length).toBe(3);   // jeder Impuls ist einen Schritt lang
    expect(rise.q(1)).toBe(1);
    expect(fall.q(2)).toBe(1);
  });
});
