// Runder Summierer (engine/sum-round.ts): Lage der Ports, Operatoren, Hinweise, Darstellung und Übertragung aufs Gerät.
import { describe, expect, it } from 'vitest';
import { sumAngles, sumPorts, sumRoundProblem, sumSigns } from '../src/engine/sum-round';
import { byType } from '../src/engine/library';
import { look } from '../src/ui/symbols';
import { clampSize, frameOf } from '../src/ui/block-frame';
import { deviceModel } from '../src/engine/device-model';
import type { Model } from '../src/engine/model';

const DEFAULTS = { Operatoren: '+ -', Startwinkel: 90, Drehrichtung: 0, Schrittwinkel: 90 };
const bt = byType.get('SumRound')!;

describe('Summe (rund)', () => {
  it('Vorgabe: + links, − unten, Ausgang rechts (Standard-Regelkreis)', () => {
    expect(sumAngles(DEFAULTS, 2)).toEqual([90, 180]);
    const p = sumPorts(DEFAULTS, 2, 40);
    expect(p.in).toEqual([{ u: 0, v: 20, du: -1, dv: 0 }, { u: 20, v: 40, du: 0, dv: 1 }]);
    expect(p.out).toEqual([{ u: 40, v: 20, du: 1, dv: 0 }]);
    expect(sumRoundProblem(DEFAULTS)).toBeUndefined();
  });

  it('Operatoren: nur + und -, Leerzeichen egal', () => {
    expect(sumSigns('+ + -')).toEqual([1, 1, -1]);
    expect(sumSigns('-+−')).toEqual([-1, 1, -1]);
    expect(() => sumSigns('+*')).toThrow(/nur \+ und -/);
    expect(() => sumSigns('  ')).toThrow(/fehlen/);
  });

  it('im Uhrzeigersinn und anderer Schritt', () => {
    expect(sumAngles({ ...DEFAULTS, Drehrichtung: 1 }, 3)).toEqual([90, 0, 270]);
    expect(sumAngles({ Startwinkel: 0, Schrittwinkel: 45 }, 3)).toEqual([0, 45, 90]);
  });

  it('Hinweis, wenn ein Eingang auf dem Ausgang liegt oder zwei aufeinander', () => {
    expect(sumRoundProblem({ ...DEFAULTS, Operatoren: '++-' })).toMatch(/Eingang 3 liegt auf dem Ausgang/);
    expect(sumRoundProblem({ ...DEFAULTS, Schrittwinkel: 360 })).toMatch(/derselben Stelle/);
    expect(sumRoundProblem({ ...DEFAULTS, Operatoren: '+/' })).toMatch(/nur \+ und -/);
  });

  it('Symbol: Kreis, Ports aus den Operatoren, Größe bleibt quadratisch', () => {
    const g = look(bt, { Operatoren: '+ + -', Drehrichtung: 1 });
    expect([g.w, g.h, g.ni, g.no, g.square]).toEqual([40, 40, 3, 1, true]);
    expect(g.svg).toContain('A20 20');
    expect(clampSize(g, 80, 60)).toEqual([80, 80]);
    // doppelt so groß: Ports bleiben auf dem Kreis
    const f = frameOf(g, { size: [80, 80] });
    expect([f.port(false, 0), f.port(true, 0)].map(q => [q.x, q.y])).toEqual([[0, 40], [80, 40]]);
    // gedreht (Strg+R): + oben, Ausgang unten
    const r = frameOf(look(bt, {}), { rot: 90 });
    expect([r.port(false, 0), r.port(false, 1), r.port(true, 0)].map(q => [q.x, q.y, q.dx, q.dy])).toEqual([[20, 0, 0, -1], [0, 20, -1, 0], [20, 40, 0, 1]]);
  });

  it('auf dem Gerät wie die Summe mit zwei Eingängen', () => {
    const m = (ops: string): Model => ({ stopTime: 1, step: 0.01, blocks: [
      { id: 'w', type: 'Constant', x: 0, y: 0, params: { Wert: 1 } }, { id: 'y', type: 'Constant', x: 0, y: 0, params: { Wert: 2 } },
      { id: 's', type: 'SumRound', x: 0, y: 0, params: { Operatoren: ops } }, { id: 'r', type: 'ToWorkspace', x: 0, y: 0, params: {} }],
    lines: [{ from: { block: 'w', port: 0 }, to: { block: 's', port: 0 } }, { from: { block: 'y', port: 0 }, to: { block: 's', port: 1 } }, { from: { block: 's', port: 0 }, to: { block: 'r', port: 0 } }] });
    expect(deviceModel(m('+ -')).image.length).toBeGreaterThan(0);
    expect(() => deviceModel(m('- +'))).toThrow(/nur mit zwei Eingängen/);
  });
});
