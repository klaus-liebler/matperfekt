import { describe, expect, it } from 'vitest';
import { rangeStats, valueAt } from '../src/ui/measure';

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
