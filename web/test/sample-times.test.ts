// Abtastzeit-Farben: eigene, geerbte und gemischte Abtastzeiten, Schleifen, Reihenfolge der Farben.
import { describe, expect, it } from 'vitest';
import type { Model } from '../src/engine/model';
import { rateColors, sampleTimes } from '../src/engine/sample-times';

const b = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 0, params });
const l = (from: string, to: string, port = 0) => ({ from: { block: from, port: 0 }, to: { block: to, port } });

describe('Abtastzeiten', () => {
  it('eigene, geerbte, konstante und gemischte', () => {
    const m: Model = { stopTime: 1, step: 0.01, blocks: [b('S', 'Step'), b('Z', 'ZOH', { Abtastzeit: 0.1 }), b('K', 'Gain'), b('U', 'UnitDelay', { Abtastzeit: 0.05 }),
      b('P', 'PT1'), b('Sum', 'Sum'), b('C', 'Constant'), b('KC', 'Gain'), b('M', 'Product'), b('A', 'AnalogIn'), b('Sc', 'Scope')],
      lines: [l('S', 'Z'), l('Z', 'K'), l('K', 'U'), l('S', 'P'), l('U', 'Sum'), l('P', 'Sum', 1), l('C', 'KC'), l('KC', 'M'), l('K', 'M', 1), l('A', 'Sc')] };
    const r = Object.fromEntries(sampleTimes(m));
    expect(r).toMatchObject({ S: { kind: 'continuous' }, Z: { kind: 'discrete', ts: 0.1 }, K: { kind: 'discrete', ts: 0.1 }, U: { kind: 'discrete', ts: 0.05 },
      P: { kind: 'continuous' }, Sum: { kind: 'hybrid' }, C: { kind: 'constant' }, KC: { kind: 'constant' }, A: { kind: 'discrete', ts: 0.01 }, Sc: { kind: 'discrete', ts: 0.01 } });
    // Konstante Eingänge zählen nicht: Produkt aus Konstante und diskretem Signal bleibt diskret
    expect(r.M).toEqual({ kind: 'discrete', ts: 0.1 });
    const { cls, legend } = rateColors(sampleTimes(m).values()); // auch mit einem Iterator
    expect([r.A, r.U, r.Z].map(cls)).toEqual(['st-d1', 'st-d2', 'st-d3']);
    expect(legend.map(x => x.text)).toEqual(['kontinuierlich', 'D1: 0.01 s', 'D2: 0.05 s', 'D3: 0.1 s', 'konstant', 'gemischt']);
  });
  it('Rückführung: diskreter Regelkreis erbt durch die Schleife', () => {
    const m: Model = { stopTime: 1, step: 0.01, blocks: [b('W', 'Constant'), b('E', 'Sum', { Vorzeichen2: -1 }), b('K', 'Gain'), b('D', 'UnitDelay', { Abtastzeit: 0.02 })],
      lines: [l('W', 'E'), l('D', 'E', 1), l('E', 'K'), l('K', 'D')] };
    const r = sampleTimes(m);
    expect(r.get('E')).toEqual({ kind: 'discrete', ts: 0.02 });
    expect(r.get('K')).toEqual({ kind: 'discrete', ts: 0.02 });
  });
  it('Rate Transition hat die Abtastzeit des Ausgangs, Abtastzeit 0 heißt kontinuierlich', () => {
    const m: Model = { stopTime: 1, step: 0.01, blocks: [b('S', 'Sine'), b('R', 'RateTransition', { Abtastzeit: 0.5 }), b('N', 'Noise', { Abtastzeit: 0 }), b('G', 'Gain')],
      lines: [l('S', 'R'), l('R', 'G')] };
    const r = sampleTimes(m);
    expect(r.get('R')).toEqual({ kind: 'discrete', ts: 0.5 });
    expect(r.get('G')).toEqual({ kind: 'discrete', ts: 0.5 });
    expect(r.get('N')).toEqual({ kind: 'continuous' });
  });
});
