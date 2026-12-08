// Hydraulik aus der Bibliothek im C#-Kern: Ports der Bibliothek passen zum Kern, das Beispiel Hubwerk fährt mit der
// Geschwindigkeit aus Pumpenförderstrom und Kolbenfläche aus, hält in Mittelstellung und das Druckbegrenzungsventil
// begrenzt den Druck. Die Bauteile einzeln prüft dotnet/MatPerfekt.Tests/HydraulicsTests.cs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inputsOf, outputsOf, physicalPort, resolve } from '../src/engine/block';
import { openInputs } from '../src/engine/checks';
import { byType, library } from '../src/engine/library';
import { parse } from '../src/model-io';
import { Simulator } from './core';

describe('Hydraulik', () => {
  it('stehen in der Bibliothek mit hydraulischen Anschlüssen', () => {
    expect(library.filter(b => b.category === 'Physik: Hydraulik').length).toBe(18);
    const v = byType.get('DirectionalValve43')!, r = resolve(v, {});
    expect([inputsOf(v, r), outputsOf(v, r)]).toEqual([3, 2]);
    expect([0, 1, 2].map(i => physicalPort(v, r, i, false))).toEqual([undefined, 'hy', 'hy']);
    const p = byType.get('HydraulicPump')!, rp = resolve(p, {});
    expect([physicalPort(p, rp, 0, false), physicalPort(p, rp, 1, false), physicalPort(p, rp, 0, true)]).toEqual(['rot', 'hy', 'hy']);
    const z = byType.get('DoubleActingCylinder')!, rz = resolve(z, {});
    expect([physicalPort(z, rz, 0, true), physicalPort(z, rz, 1, true)]).toEqual(['tr', 'tr']);
  });

  it('Beispiel hydraulik-hubwerk: v = Q/A beim Ausfahren, hält in Mittelstellung, DBV begrenzt auf 150 bar', () => {
    const m = parse(readFileSync(new URL('../../examples/modelle/hydraulik-hubwerk.mpm.json', import.meta.url), 'utf8')).model;
    expect(openInputs(m)).toEqual([]);
    const r = new Simulator(m).run(), [x, p] = r.scopes.get('Verlauf')!, at = (t: number) => Math.round(t / m.step);
    // Pumpe 20 cm³ bei 151,8 rad/s: Q = 20·151,8/(2π)·60/1000 = 29,0 L/min (abzüglich Leckage 0,01·30), Kolben 50 cm²
    const qg = 20 * 151.8 / (2 * Math.PI) * 60 / 1000, v = (qg - 0.01 * p[at(2)]) / (60000 * 50e-4);
    expect(x[at(3)] - x[at(2)]).toBeCloseTo(v, 3);
    // Mittelstellung: steht (bis auf die Leckage der Kanten), Pumpe fördert über das DBV: 150 bar + 5 bar · Q/60 L/min
    expect(Math.abs(x[at(5.5)] - x[at(4.5)])).toBeLessThan(1e-4);
    expect(p[at(5)]).toBeCloseTo(150 + 5 * (qg - 0.01 * 152) / 60, 1);
    // Last 4905 N auf 50 cm²: beim Heben mindestens 9,8 bar, dazu die Drosselung an den Kanten
    expect(p[at(2)]).toBeGreaterThan(4905 / (1e5 * 50e-4));
    // Senken bis zum Anschlag unten
    expect(x[x.length - 1]).toBeCloseTo(0, 2);
  });
});
