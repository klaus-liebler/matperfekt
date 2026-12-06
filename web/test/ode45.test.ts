// ode45 über die Anbindung des Kerns: Toleranz im Modell, Schrittzahlen im Ergebnis, Datei, Gerät.
import { describe, expect, it } from 'vitest';
import { deviceModel } from '../src/engine/device-model';
import type { BlockInstance, Line, Model } from '../src/engine/model';
import { parse, serialize } from '../src/model-io';
import { simulate } from './core';

const blk = (id: string, type: string, params: BlockInstance['params'] = {}): BlockInstance => ({ id, type, x: 0, y: 0, params });
const ln = (a: string, b: string): Line => ({ from: { block: a, port: 0 }, to: { block: b, port: 0 } });
/** PT1 mit T = 0,1 s am Sprung, Raster 0,5 s */
const pt1 = (m: Partial<Model> = {}): Model => ({ stopTime: 3, step: 0.5, solver: 'ode45', ...m,
  blocks: [blk('u', 'Step', { Zeit: 0 }), blk('p', 'PT1', { K: 1, T: 0.1 }), blk('s', 'Scope')], lines: [ln('u', 'p'), ln('p', 's')] });
const err = (m: Model) => { const r = simulate(m); return { r, e: Math.max(...r.t.map((t, k) => Math.abs(r.scopes.get('s')![0][k] - (1 - Math.exp(-t / 0.1))))) }; };

describe('ode45', () => {
  it('rechnet zwischen den Rasterpunkten selbst und meldet die Schritte', () => {
    const { r, e } = err(pt1());
    expect(r.t).toHaveLength(7);
    expect(e).toBeLessThan(1e-2);
    expect(r.steps!.accepted).toBeGreaterThan(6);
    expect(r.steps!.minStep).toBeLessThan(0.5);
    expect(simulate({ ...pt1(), solver: 'rk4' }).steps).toBeUndefined();
  });

  it('relTol macht genauer', () => {
    const fine = err(pt1({ relTol: 1e-9 }));
    expect(fine.e).toBeLessThan(1e-7);
    expect(fine.r.steps!.accepted).toBeGreaterThan(err(pt1()).r.steps!.accepted);
  });

  it('Toleranz in der Modelldatei', () => {
    const m = pt1({ relTol: 1e-6 });
    expect(parse(serialize({ name: 'p', model: m, csharp: '' })).model.relTol).toBe(1e-6);
    expect(() => parse(serialize({ name: 'p', model: { ...m, relTol: 2 }, csharp: '' }))).toThrow(/Toleranz/);
  });

  it('maxStep begrenzt die Schritte, auch in der Datei', () => {
    const r = simulate(pt1({ maxStep: 0.01 }));
    expect(r.steps!.accepted).toBeGreaterThanOrEqual(300);
    const m = pt1({ maxStep: 0.05 });
    expect(parse(serialize({ name: 'p', model: m, csharp: '' })).model.maxStep).toBe(0.05);
    expect(() => parse(serialize({ name: 'p', model: { ...m, maxStep: -1 }, csharp: '' }))).toThrow(/maxStep/);
  });

  it('nicht auf dem Gerät', () => {
    expect(() => deviceModel({ ...pt1(), step: 0.01 })).toThrow(/feste[r]? Schrittweite/);
  });
});
