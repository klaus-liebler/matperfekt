// Mehrkörper 3D aus der Bibliothek im C#-Kern: Ports der Bibliothek passen zum Kern, ein Pendel schwingt richtig,
// die verdeckte Ansicht liefert Lage und Drehung je Körper, Fehler werden klar gemeldet.
// Die Dynamik selbst (Doppelpendel, Kegelpendel, Schubgelenk …) prüft dotnet/MatPerfekt.Tests/MultibodyTests.cs.
import { describe, expect, it } from 'vitest';
import { inputsOf, outputsOf, physicalPort, resolve } from '../src/engine/block';
import { openInputs } from '../src/engine/checks';
import { byType, library } from '../src/engine/library';
import type { BlockInstance, Model } from '../src/engine/model';
import { readFileSync } from 'node:fs';
import { parse } from '../src/model-io';
import { DEFAULT_CAMERA, extent, meshOf, paintMechanics, posesAt } from '../src/ui/mechanics-view';
import type { Ctx2D } from '../src/ui/scope';
import { Simulator } from './core';

const block = (id: string, type: string, params = {}): BlockInstance => ({ id, type, x: 0, y: 0, params });
const line = (from: string, fromPort: number, to: string, toPort: number) => ({ from: { block: from, port: fromPort }, to: { block: to, port: toPort } });

/** Pendel: Welt (Schwerkraft −y) → Drehgelenk um z → Arm l nach unten → Kugel, Lagesensor am Arm */
export function pendulum(l = 0.5, q0 = 0.2): Model {
  return {
    stopTime: 3, step: 1e-3, solver: 'rk4',
    blocks: [block('W', 'MbWorld', { Schwerkraft: [0, -9.81, 0] }), block('G', 'MbRevolute', { q0 }), block('A', 'MbTransform', { Verschiebung: [0, -l, 0] }),
      block('K', 'MbSolid', { Form: 2, Abmessungen: [1e-3, 0, 0], Farbe: 2 }), block('S', 'MbSensor'),
      block('q', 'ToWorkspace', { Variable: 'q' }), block('x', 'ToWorkspace', { Variable: 'x' })],
    lines: [line('W', 0, 'G', 1), line('G', 2, 'A', 0), line('A', 0, 'K', 0), line('A', 0, 'S', 0), line('G', 0, 'q', 0), line('S', 0, 'x', 0)],
  };
}

describe('Mehrkörper', () => {
  it('stehen in der Bibliothek mit Rahmen-Anschlüssen hinter den Signalen', () => {
    const mb = library.filter(b => b.type.startsWith('Mb'));
    expect(mb.map(b => b.type)).toEqual(['MbWorld', 'MbTransform', 'MbSolid', 'MbRevolute', 'MbPrismatic', 'MbSensor', 'MbForce']);
    const g = byType.get('MbRevolute')!, r = resolve(g, {});
    expect([inputsOf(g, r), outputsOf(g, r)]).toEqual([2, 3]);
    expect([physicalPort(g, r, 0, false), physicalPort(g, r, 1, false), physicalPort(g, r, 2, true)]).toEqual([undefined, 'fr', 'fr']);
    const f = byType.get('MbForce')!, rf = resolve(f, {});
    expect(inputsOf(f, rf)).toBe(4);
  });

  it('Pendel: Periode 2π·√(l/g)·(1 + θ₀²/16), Lagesensor x = l·sin q', () => {
    const l = 0.5, q0 = 0.2, h = 1e-3, res = new Simulator(pendulum(l, q0)).run();
    const q = res.recorded.get('q')!, x = res.recorded.get('x')!, cross: number[] = [];
    for (let k = 1; k < q.length; k++) if (q[k - 1] > 0 && q[k] <= 0) cross.push((k - 1 + q[k - 1] / (q[k - 1] - q[k])) * h);
    const period = (cross[cross.length - 1] - cross[0]) / (cross.length - 1);
    expect(period).toBeCloseTo(2 * Math.PI * Math.sqrt(l / 9.81) * (1 + q0 * q0 / 16), 3);
    for (let k = 0; k < q.length; k += 300) expect(x[k]).toBeCloseTo(l * Math.sin(q[k]), 8);
  });

  it('verdeckte Ansicht: je Welt ein Scope, je Körper Nummer, Lage und Drehmatrix (13 Kanäle)', () => {
    const res = new Simulator(pendulum(0.5, 0)).run();
    const v = res.scopes.get('~mehrkoerper:ansicht:W')!;
    expect(v.length).toBe(13);
    expect(v.map(c => +c[0].toFixed(9))).toEqual([0, 0, -0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('Gelenk ohne Antrieb ist kein offener Eingang', () => {
    expect(openInputs(pendulum())).toEqual([]);
  });

  it('Fehler: Körper ohne Welt', () => {
    const m: Model = { stopTime: 1, step: 1e-3, solver: 'rk4', blocks: [block('G', 'MbRevolute'), block('K', 'MbSolid')], lines: [line('G', 2, 'K', 0)] };
    expect(() => new Simulator(m).run()).toThrow(/Welt/);
  });
});

describe('3D-Ansicht (ui/mechanics-view.ts)', () => {
  // Zeichenkontext, der nur zählt
  const fake = () => {
    const calls: string[] = [];
    return { calls, g: new Proxy({}, { get: (_t, k) => (k === 'calls' ? calls : (...a: unknown[]) => { calls.push(String(k)); return a; }), set: () => true }) as unknown as Ctx2D };
  };
  const red = '#ef4444';

  it('Formen: Quader 6, Zylinder 24 + 2, Kugel 10·18 Flächen; Ecken auf der Oberfläche', () => {
    expect(meshOf({ form: 0, dim: [1, 2, 3], color: red }).length).toBe(6);
    expect(meshOf({ form: 1, dim: [0.1, 1, 0], color: red }).length).toBe(26);
    const ball = meshOf({ form: 2, dim: [0.5, 0, 0], color: red });
    expect(ball.length).toBe(180);
    for (const f of ball) for (const v of f) expect(Math.hypot(...v)).toBeCloseTo(0.5, 12);
    for (const f of meshOf({ form: 0, dim: [1, 2, 3], color: red })) for (const v of f) expect(v.map(Math.abs)).toEqual([0.5, 1, 1.5]);
  });

  it('Lage je Körper aus dem verborgenen Scope; Nummer wählt die Form', () => {
    const res = new Simulator(pendulum(0.5, 0.3)).run(), view = res.scopes.get('~mehrkoerper:ansicht:W')!;
    const d = { t: res.t, view, shapes: [{ form: 2, dim: [1e-3, 0, 0], color: red }] }, p = posesAt(d, 0)[0];
    expect(p.p[0]).toBeCloseTo(0.5 * Math.sin(0.3), 9);
    expect(p.p[1]).toBeCloseTo(-0.5 * Math.cos(0.3), 9);
    expect(p.shape.color).toBe(red);
    expect(posesAt({ ...d, shapes: [] }, 0)).toEqual([]);
    const box = extent(d);
    expect(box.r).toBeGreaterThan(0.25);
  });

  it('malt nur die sichtbaren Flächen: Quader von schräg drei, von vorn eine', () => {
    const pose = { shape: { form: 0, dim: [1, 1, 1], color: red }, p: [0, 0, 0], R: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, box = { c: [0, 0, 0], r: 1 };
    const a = fake(), b = fake();
    expect(paintMechanics(a.g, 400, 300, [pose], DEFAULT_CAMERA, box)).toBe(3);
    expect(paintMechanics(b.g, 400, 300, [pose], { az: 0, el: 0, zoom: 1 }, box)).toBe(1);
    expect(a.calls.filter(c => c === 'fill').length).toBe(3);
  });

  it('Beispiel doppelpendel-3d: Spitze startet bei x = 0,5·sin 1,2 + 0,4·sin 1,7, z = −0,5·cos 1,2 − 0,4·cos 1,7', () => {
    const m = parse(readFileSync(new URL('../../examples/modelle/doppelpendel-3d.mpm.json', import.meta.url), 'utf8')).model;
    const res = new Simulator({ ...m, stopTime: 2 }).run(), view = res.scopes.get('~mehrkoerper:ansicht:Welt')!;
    expect(view.length).toBe(3 * 13);
    // Kugel (dritter Körper): Ursprung am Ende des zweiten Arms
    const k = view.slice(26), x0 = 0.5 * Math.sin(1.2) + 0.4 * Math.sin(1.7), z0 = -0.5 * Math.cos(1.2) - 0.4 * Math.cos(1.7);
    expect(k[0][0]).toBe(2);
    expect(k[1][0]).toBeCloseTo(x0, 9);
    expect(k[3][0]).toBeCloseTo(z0, 9);
    expect(openInputs(m)).toEqual([]);
  });
});
