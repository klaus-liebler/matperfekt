// Läufe für den Daten-Inspektor (engine/runs.ts): Archiv mit Obergrenze, geänderte Parameter, Vergleich mit Toleranz, CSV.
import { beforeEach, describe, expect, it } from 'vitest';
import { compare, interpolate, MAX_RUNS, paramChanges, runs, runsCsv } from '../src/engine/runs';

const sig = (name: string, t: number[], f: (t: number) => number) => ({ name, t, y: t.map(f) });
const T = Array.from({ length: 11 }, (_, i) => i / 10);

describe('Läufe', () => {
  beforeEach(() => runs.reset());

  it('legt Läufe ab, nennt geänderte Parameter und behält höchstens MAX_RUNS', () => {
    runs.add('tank', [sig('Scope: h', T, t => t)], { 'Pumpe.K': 0.5, 'Ablauf.K': 0.25 });
    const b = runs.add('tank', [sig('Scope: h', T, t => 2 * t)], { 'Pumpe.K': 1, 'Ablauf.K': 0.25, 'Neu.K': 3 });
    expect(b.label).toBe('Lauf 2 · tank');
    expect(b.changes).toEqual(['Neu.K neu 3', 'Pumpe.K 0.5 → 1']);
    for (let i = 0; i < MAX_RUNS + 5; i++) runs.add('pt1', []);
    expect(runs.list.length).toBe(MAX_RUNS);
    expect(runs.list[0].label).toBe('Lauf 8 · pt1');
    expect(runs.list.at(-1)!.changes).toEqual([]);
  });

  it('fasst rasche Läufe desselben Modells zusammen (Regler gezogen)', () => {
    runs.add('m', [], { 'G.K': 1 }).at = new Date(Date.now() - 5000); // längst fertig
    runs.add('m', [], { 'G.K': 2 }, 1000);
    const c = runs.add('m', [], { 'G.K': 3 }, 1000);
    expect(runs.list.length).toBe(2);
    expect(c.label).toBe('Lauf 2 · m');
    expect(c.changes).toEqual(['G.K 1 → 3']);
  });

  it('paramChanges: entfallen und gleich', () => {
    expect(paramChanges({ a: 1, b: 2 }, { a: 1 })).toEqual(['b entfallen']);
    expect(paramChanges({ a: NaN }, { a: NaN })).toEqual([]);
  });

  it('interpoliert und vergleicht auf dem Raster der Basis mit Toleranzband', () => {
    expect(interpolate([0, 1, 2], [0, 10, 0], 1.5)).toBe(5);
    expect(interpolate([0, 1], [0, 1], 2)).toBeNaN();
    const base = sig('y', T, t => t), fine = sig('y', Array.from({ length: 101 }, (_, i) => i / 100), t => t + 0.001);
    const ok = compare(base, fine, 0.002, 0);
    expect(ok.ok).toBe(true);
    expect(ok.maxDiff).toBeCloseTo(0.001, 9);
    expect(ok.t.length).toBe(11);
    const bad = compare(base, sig('y', T, t => t * 1.1), 0, 0.05);
    expect(bad.ok).toBe(false);
    expect(bad.outside).toBe(10); // bei t = 0 sind beide 0
    expect(bad.maxAt).toBe(1);
    expect(bad.maxDiff).toBeCloseTo(0.1, 12);
  });

  it('CSV: breit bei gleichem Raster, sonst lang', () => {
    const a = runs.add('m', [sig('y', [0, 1], t => t), sig('u', [0, 1], () => 1)]);
    const b = runs.add('m', [sig('y', [0, 1], t => 2 * t)]);
    expect(runsCsv([a, b], ['y'])).toBe('t;Lauf 1 · m: y;Lauf 2 · m: y\n0;0;0\n1;1;2\n');
    const c = runs.add('m', [sig('y', [0, 0.5, 1], t => t)]);
    expect(runsCsv([a, c], ['y']).split('\n').slice(0, 3)).toEqual(['Lauf;Signal;t;Wert', 'Lauf 1 · m;y;0;0', 'Lauf 1 · m;y;1;1']);
    expect(runsCsv([a], ['gibtsnicht'])).toBe('');
  });
});
