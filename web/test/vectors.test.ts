// Vektorsignale über die Anbindung des Kerns (sim-core.ts): Breiten im Ergebnis, Scope-Kanäle, Probe, Submodelle.
import { describe, expect, it } from 'vitest';
import type { BlockInstance, Diagram, Line, Model } from '../src/engine/model';
import { flatten } from '../src/engine/submodel';
import { simulate } from './core';

const blk = (id: string, type: string, params: BlockInstance['params'] = {}, sub?: Diagram): BlockInstance => ({ id, type, x: 0, y: 0, params, ...(sub ? { sub } : {}) });
const ln = (a: string, b: string, from = 0, to = 0): Line => ({ from: { block: a, port: from }, to: { block: b, port: to } });

describe('Vektorsignale', () => {
  const sources = [blk('a', 'Constant', { Wert: 1 }), blk('b', 'Constant', { Wert: 2 }), blk('c', 'Constant', { Wert: 3 })];

  it('Mux mit drei Eingängen, Verstärkung elementweise, Scope je Element ein Kanal', () => {
    const m: Model = { stopTime: 0.1, step: 0.01, blocks: [...sources, blk('m', 'Mux', { Eingaenge: 3 }), blk('k', 'Gain', { K: 2 }), blk('s', 'Scope', { Eingaenge: 2 })],
      lines: [ln('a', 'm'), ln('b', 'm', 0, 1), ln('c', 'm', 0, 2), ln('m', 'k'), ln('k', 's'), ln('a', 's', 0, 1)] };
    const r = simulate(m, { probe: 0 });
    expect(r.scopes.get('s')!.map(y => y.at(-1))).toEqual([2, 4, 6, 1]);
    expect(r.vectors?.get('k')).toEqual({ in: [3], out: [3] });
    expect(r.vectors?.get('s')).toEqual({ in: [3, 1], out: [] });
    expect(r.vectors?.has('a')).toBe(false); // skalar: nicht aufgeführt
    expect(r.probe?.get('k')).toEqual([2, 4, 6]);
  });

  it('Vektor durch ein Submodell', () => {
    const inner: Diagram = { blocks: [blk('u', 'SubIn', { Nummer: 1 }), blk('p', 'PT1', { K: 1, T: 0.2 }), blk('y', 'SubOut', { Nummer: 1 })], lines: [ln('u', 'p'), ln('p', 'y')] };
    const m: Model = { stopTime: 2, step: 0.01, blocks: [...sources.slice(0, 2), blk('m', 'Mux', {}), blk('S', 'Submodel', {}, inner), blk('d', 'Demux', {}), blk('s', 'Scope', { Eingaenge: 2 })],
      lines: [ln('a', 'm'), ln('b', 'm', 0, 1), ln('m', 'S'), ln('S', 'd'), ln('d', 's'), ln('d', 's', 1, 1)] };
    const r = simulate(flatten(m));
    const [y1, y2] = r.scopes.get('s')!;
    expect(y1.at(-1)).toBeCloseTo(1 - Math.exp(-10), 6);
    expect(y2.at(-1)).toBeCloseTo(2 * (1 - Math.exp(-10)), 6);
    expect(r.vectors?.get('S/p')).toEqual({ in: [2], out: [2] });
  });

  it('meldet verschiedene Breiten am Block', () => {
    const m: Model = { stopTime: 0.1, step: 0.01, blocks: [...sources, blk('m2', 'Mux', {}), blk('m3', 'Mux', { Eingaenge: 3 }), blk('e', 'Sum', { Vorzeichen2: -1 })],
      lines: [ln('a', 'm2'), ln('b', 'm2', 0, 1), ln('a', 'm3'), ln('m2', 'e'), ln('m3', 'e', 0, 1)] };
    expect(() => simulate(m)).toThrow(/^e: Die Eingänge haben verschiedene Signalbreiten \(2 und 3\)/);
  });
});
