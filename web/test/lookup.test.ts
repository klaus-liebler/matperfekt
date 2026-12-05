import { describe, expect, it } from 'vitest';
import { lookup, lookupProblem, parseCsv, splineM, toCsv } from '../src/engine/lookup';

const X = [0, 1, 2, 4], Y = [0, 2, 3, 1];
describe('Kennlinie', () => {
  it('interpoliert linear, stufig und als Spline', () => {
    const m0 = X.map(() => 0), m = splineM(X, Y);
    expect(lookup(0.5, X, Y, m0, 0, 0)).toBe(1);
    expect(lookup(3, X, Y, m0, 0, 0)).toBe(2);
    expect(lookup(1.9, X, Y, m0, 1, 0)).toBe(2);
    for (let i = 0; i < X.length; i++) expect(lookup(X[i], X, Y, m, 2, 0)).toBeCloseTo(Y[i], 12);
    expect(m[0]).toBe(0); expect(m[3]).toBe(0);
    // Stetige erste Ableitung am inneren Stützpunkt
    const d = (u: number, e: number) => (lookup(u + e, X, Y, m, 2, 0) - lookup(u - e, X, Y, m, 2, 0)) / (2 * e);
    expect(d(1 - 1e-4, 1e-6)).toBeCloseTo(d(1 + 1e-4, 1e-6), 3);
  });

  it('extrapoliert haltend oder linear', () => {
    const m0 = X.map(() => 0);
    expect(lookup(-1, X, Y, m0, 0, 0)).toBe(0);
    expect(lookup(-1, X, Y, m0, 0, 1)).toBe(-2);
    expect(lookup(6, X, Y, m0, 0, 1)).toBe(-1);
    expect(lookup(6, X, Y, m0, 1, 1)).toBe(1); // Stufe hält immer
    expect(lookup(7, [3], [5], [0], 0, 1)).toBe(5);
  });

  it('prüft die Stützpunkte', () => {
    expect(lookupProblem(X, Y)).toBeUndefined();
    expect(lookupProblem([0, 1, 1], [0, 1, 2])).toMatch(/streng steigen \(Zeile 3/);
    expect(lookupProblem([0, 1], [0])).toMatch(/Verschieden viele/);
    expect(lookupProblem([], [])).toMatch(/mindestens/);
  });

  it('liest CSV mit Semikolon, Dezimalkomma, Kopfzeile und Tabs', () => {
    expect(parseCsv('Spannung;Durchfluss\n0;0\n1,5;2,25\r\n3;4,5\n')).toEqual({ x: [0, 1.5, 3], y: [0, 2.25, 4.5] });
    expect(parseCsv('x,y\n0,1\n0.5,2\n')).toEqual({ x: [0, 0.5], y: [1, 2] });
    expect(parseCsv('# Pumpe\n0\t0\n10\t3,2')).toEqual({ x: [0, 10], y: [0, 3.2] });
    expect(parseCsv('"0";"1"\n"2";"3"')).toEqual({ x: [0, 2], y: [1, 3] });
    expect(() => parseCsv('a;b\n1;2\nkaputt')).toThrow(/Zeile 3/);
    expect(parseCsv(toCsv([0, 0.5], [1.25, -2]))).toEqual({ x: [0, 0.5], y: [1.25, -2] });
  });
});
