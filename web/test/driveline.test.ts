// Antriebsstrang aus der Bibliothek im C#-Kern: Ports der Bibliothek passen zum Kern, die Beispiele Formula-Student-
// Beschleunigung und Traktor mit Drehzahlregler laufen plausibel. Die Bauteile einzeln prüft
// dotnet/MatPerfekt.Tests/DrivelineTests.cs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inputsOf, outputsOf, physicalPort, resolve } from '../src/engine/block';
import { openInputs } from '../src/engine/checks';
import { byType, library } from '../src/engine/library';
import { parse } from '../src/model-io';
import { Simulator } from './core';

const load = (f: string) => parse(readFileSync(new URL(`../../examples/modelle/${f}.mpm.json`, import.meta.url), 'utf8')).model;

describe('Antriebsstrang', () => {
  it('steht in der Bibliothek mit passenden Anschlüssen', () => {
    expect(library.filter(b => b.category === 'Physik: Antriebsstrang').length).toBe(8);
    const d = byType.get('Differential')!, rd = resolve(d, {});
    expect([inputsOf(d, rd), outputsOf(d, rd)]).toEqual([1, 2]);
    expect([physicalPort(d, rd, 0, false), physicalPort(d, rd, 0, true), physicalPort(d, rd, 1, true)]).toEqual(['rot', 'rot', 'rot']);
    const t = byType.get('Tire')!, rt = resolve(t, {});
    expect([physicalPort(t, rt, 0, false), physicalPort(t, rt, 0, true)]).toEqual(['rot', 'tr']);
    const e = byType.get('Engine')!, re = resolve(e, {});
    // Eingänge: Fahrpedal, dann die Welle (gegen Masse); Ausgänge: Drehzahl und Leistung
    expect([inputsOf(e, re), outputsOf(e, re), physicalPort(e, re, 1, false)]).toEqual([2, 2, 'rot']);
  });

  it('Beispiel formula-student-beschleunigung: 0–100 km/h unter 5 s, 75 m in unter 5 s, Leistung aus Moment und Drehzahl', () => {
    const m = load('formula-student-beschleunigung');
    expect(openInputs(m)).toEqual([]);
    const r = new Simulator(m).run(), [v, x, p] = r.scopes.get('Verlauf')!;
    const t100 = r.t[v.findIndex(u => u >= 100)], t75 = r.t[x.findIndex(u => u >= 75)];
    expect(t100).toBeGreaterThan(3.5); expect(t100).toBeLessThan(5);
    expect(t75).toBeGreaterThan(4); expect(t75).toBeLessThan(5);
    // Sollmoment 120 N·m: elektrische Leistung 120·ω/0,92, ω = v/r·4 (unter der Grenze 80 kW / 0,92)
    const k = v.length - 1, w = v[k] / 3.6 / 0.23 * 4;
    expect(p[k]).toBeGreaterThan(120 * w / 0.92 / 1000 * 0.95);
    expect(p[k]).toBeLessThan(120 * w / 0.92 / 1000 * 1.1);
    expect(Math.max(...p)).toBeLessThanOrEqual(80 / 0.92 + 1e-6);
  });

  it('Beispiel traktor-anfahren: Regler hält ~1920 min⁻¹ (P-Regler, bleibende Abweichung), Traktor fährt ~14 km/h', () => {
    const m = load('traktor-anfahren');
    expect(openInputs(m)).toEqual([]);
    const r = new Simulator(m).run(), [n, v, pedal] = r.scopes.get('Verlauf')!, end = n.length - 1;
    // Leerlauf vor dem Einkuppeln: Regler bringt den Motor auf knapp 2000 min⁻¹
    expect(n[Math.round(1 / m.step)]).toBeGreaterThan(1950);
    // beim Einkuppeln bricht die Drehzahl ein, würgt aber nicht ab
    expect(Math.min(...n.slice(Math.round(1 / m.step)))).toBeGreaterThan(1000);
    // stationär: Fahrwiderstand 0,08·7000·9,81 + 10 kN Grubber an 0,8 m über i = 4·10, η = 0,95
    const last = (n[end] + 0) / 60 * 2 * Math.PI / 40 * 0.8 * 3.6;
    expect(n[end]).toBeGreaterThan(1850); expect(n[end]).toBeLessThan(2000);
    expect(v[end]).toBeGreaterThan(12); expect(v[end]).toBeLessThan(last);
    expect(pedal[end]).toBe(1);
  });
});
