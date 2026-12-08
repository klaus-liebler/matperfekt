// Haltepunkte an Signalen: Bedingung lesen, Messblöcke einsetzen, ersten Schritt finden, an dem die Bedingung wahr wird.
import { describe, expect, it } from 'vitest';
import { firstHit, haltText, parseHalt, withHaltProbes } from '../src/engine/breakpoints';
import type { Model } from '../src/engine/model';
import { parse, serialize } from '../src/model-io';
import { Simulator } from './core';

describe('Haltepunkte', () => {
  it('liest Bedingungen mit Komma und >=, <=', () => {
    expect(parseHalt('> 0,5')).toEqual({ op: '>', value: 0.5 });
    expect(parseHalt('>=2')).toEqual({ op: '≥', value: 2 });
    expect(parseHalt(' <= -1.5e-1 ')).toEqual({ op: '≤', value: -0.15 });
    expect(parseHalt('')).toBeNull();
    expect(parseHalt('= 3')).toBeUndefined();
    expect(parseHalt('> x')).toBeUndefined();
    expect(haltText({ op: '≥', value: 0.25 })).toBe('≥ 0,25');
  });

  it('hält, wenn die Bedingung wahr wird, nicht solange sie wahr ist', () => {
    const s = [0, 0.4, 0.6, 0.7, 0.2, 0.9];
    expect(firstHit([s], [{ halt: { op: '>', value: 0.5 } }], 0)).toEqual({ step: 2, probe: 0 });
    expect(firstHit([s], [{ halt: { op: '>', value: 0.5 } }], 2)).toEqual({ step: 5, probe: 0 });
    expect(firstHit([s], [{ halt: { op: '>', value: 0.5 } }], 5)).toBeUndefined();
    // zwei Signale: das frühere gewinnt
    expect(firstHit([s, [1, 1, 0, 0, 0, 0]], [{ halt: { op: '>', value: 0.8 } }, { halt: { op: '<', value: 0.5 } }], 0)).toEqual({ step: 2, probe: 1 });
  });

  it('PT1-Sprungantwort: hält bei 63,2 % nach einer Zeitkonstante', () => {
    const m: Model = { stopTime: 5, step: 0.01, solver: 'rk4', blocks: [
      { id: 'w', type: 'Step', x: 0, y: 0, params: { Zeit: 0 } },
      { id: 'g', type: 'PT1', x: 0, y: 0, params: { K: 1, T: 0.8 } },
      { id: 's', type: 'Scope', x: 0, y: 0, params: {} }],
    lines: [{ from: { block: 'w', port: 0 }, to: { block: 'g', port: 0 } },
      { from: { block: 'g', port: 0 }, to: { block: 's', port: 0 }, name: 'x', halt: { op: '≥', value: 1 - Math.exp(-1) } }] };
    const { model, probes } = withHaltProbes(m);
    expect(probes).toEqual([{ key: '__halt0', halt: { op: '≥', value: 1 - Math.exp(-1) }, label: 'x' }]);
    expect(model.blocks).toHaveLength(4);
    const r = new Simulator(model).run();
    const hit = firstHit([r.recorded.get('__halt0') as number[]], probes, 0)!;
    expect(Math.abs(r.t[hit.step] - 0.8)).toBeLessThanOrEqual(0.01 + 1e-9); // erster Schritt ab der Zeitkonstante
    // das ursprüngliche Modell bleibt unverändert, der Haltepunkt wird mit gespeichert
    expect(m.blocks).toHaveLength(3);
    const back = parse(serialize({ name: 'h', model: m, csharp: '' })).model;
    expect(back.lines[1].halt).toEqual(m.lines[1].halt);
    expect(() => parse(serialize({ name: 'h', csharp: '', model: { ...m, lines: [{ ...m.lines[1], halt: { op: '=' as '>', value: 1 } }] } }))).toThrow(/Ungültige Linie/);
  });
});
