import { describe, expect, it } from 'vitest';
import { ascending, rangeStats, valueAt } from '../src/ui/measure';
import { measureRows } from '../src/ui/measure-table';

describe('Messung zwischen zwei Messlinien', () => {
  const t = [0, 1, 2, 3, 4], y = [0, 10, 20, 30, 40]; // Gerade y = 10·t

  it('interpoliert an den Linien', () => {
    expect(valueAt(t, y, 2.5)).toBe(25);
    expect(valueAt(t, y, -1)).toBe(0);
    expect(valueAt(t, y, 9)).toBe(40);
  });

  it('rechnet nur im Bereich zwischen den Linien, die Ränder interpoliert', () => {
    const s = rangeStats(t, y, 0.5, 2.5);
    expect(s).toMatchObject({ from: 0.5, to: 2.5, min: 5, max: 25 });
    expect(s.mean).toBeCloseTo(15, 12);
    // Effektivwert der Geraden 10·t von 0,5 bis 2,5: sqrt(100·(2,5³ − 0,5³)/3/2)
    expect(s.rms).toBeCloseTo(Math.sqrt(100 * (2.5 ** 3 - 0.5 ** 3) / 3 / 2), 12);
  });

  it('Reihenfolge der Linien ist egal', () => {
    expect(rangeStats(t, y, 2.5, 0.5)).toEqual(rangeStats(t, y, 0.5, 2.5));
  });

  it('Spitzen außerhalb des Bereichs zählen nicht', () => {
    const peak = [0, 100, 1, 2, -50];
    const s = rangeStats(t, peak, 1.5, 3);
    expect(s.max).toBe(50.5); // bei 1,5 interpoliert zwischen 100 und 1
    expect(s.min).toBe(1);
    expect(rangeStats(t, peak, 2, 3)).toMatchObject({ min: 1, max: 2, mean: 1.5 });
  });

  it('begrenzt auf die Daten, gleiche Linien geben den Wert dort', () => {
    expect(rangeStats(t, y, -5, 10)).toMatchObject({ from: 0, to: 4, min: 0, max: 40, mean: 20 });
    expect(rangeStats(t, y, 1.25, 1.25)).toMatchObject({ min: 12.5, max: 12.5, mean: 12.5, rms: 12.5 });
  });

  it('gewichtet ungleiche Schrittweiten nach der Zeit', () => {
    // 0 bis 1 auf 0, dann Sprung: 9 s lang 10 mit nur zwei Stützstellen
    expect(rangeStats([0, 1, 1, 10], [0, 0, 10, 10], 0, 10).mean).toBeCloseTo(9, 12);
  });
});

describe('Messtabelle (Scope-Fenster und Skript-Diagramme)', () => {
  const s = (x: number[], y: number[], label = 'y') => ({ label, x, y, color: '#000' });

  it('Zeit: Δt, 1/Δt und Bereich mit Einheit', () => {
    const r = measureRows([s([0, 1, 2, 3, 4], [0, 10, 20, 30, 40])], [3, 1], { time: true, unit: ' s' });
    expect(r.head).toBe('Δt = 2 s, 1/Δt = 0.5 Hz');
    expect(r.range).toBe('1 … 3 s');
    [30, 10, -20, 10, 30, 20, Math.sqrt(100 * (27 - 1) / 3 / 2)].forEach((v, i) => expect(r.rows[0].values[i]).toBeCloseTo(v, 12));
  });

  it('beliebige x-Achse: Δx, jede Linie mit eigenem x-Vektor', () => {
    const r = measureRows([s([0, 2, 4], [0, 4, 8], 'a'), s([1, 3], [5, 5], 'b')], [1, 3]);
    expect(r.head).toBe('Δx = 2');
    expect(r.x).toBe('x');
    expect(r.rows.map(q => q.values.slice(3, 6))).toEqual([[2, 6, 4], [5, 5, 5]]);
  });

  it('log. x-Achse: interpoliert über log10(x), nur Min und Max', () => {
    // Bode-Betrag fällt um 20 dB je Dekade: in log10(x) eine Gerade
    const w = [0.1, 1, 10, 100], dB = [20, 0, -20, -40];
    const r = measureRows([s(w, dB)], [Math.sqrt(10), 30], { log: true });
    expect(r.stats).toEqual(['Min', 'Max']);
    expect(r.head).toBe('x₂/x₁ = 9.4868');
    expect(r.range).toBe('3.1623 … 30');
    const [ya, yb, d, min, max] = r.rows[0].values;
    expect(ya).toBeCloseTo(-10, 12);
    expect(yb).toBeCloseTo(-20 - 20 * Math.log10(3), 12);
    expect(d).toBeCloseTo(yb - ya, 12);
    expect([min, max]).toEqual([yb, ya]);
  });

  it('ohne eindeutigen Bereich (x fällt, etwa Ortskurve) bleiben die Felder leer', () => {
    const r = measureRows([s([1, 0, -1], [0, 1, 0])], [-0.5, 0.5]);
    expect(r.rows[0].values.every(Number.isNaN)).toBe(true);
    expect(ascending([1, 1, 2])).toBe(true);
    expect(ascending([])).toBe(false);
  });
});
