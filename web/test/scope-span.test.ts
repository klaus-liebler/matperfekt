// Scope-Zeitfenster: nur die letzten N Sekunden zeigen, die Zeitachse rollt mit (wie „Time span“ in Simulink)
import { describe, expect, it } from 'vitest';
import { spanWindow, SPANS } from '../src/ui/scope-window';

describe('Scope-Zeitfenster', () => {
  const t = Array.from({ length: 3001 }, (_, i) => i * 0.01); // 0 … 30 s

  it('zeigt die letzten N Sekunden mit fester Breite', () => {
    const w = spanWindow(t, 10)!;
    expect(w.lo).toBeCloseTo(20); expect(w.hi).toBeCloseTo(30);
    expect(t[w.i0]).toBeLessThanOrEqual(20); // ein Punkt davor, damit die Linie am linken Rand beginnt
    expect(t[w.i0 + 1]).toBeGreaterThanOrEqual(20 - 1e-9);
  });

  it('am Anfang: Fenster beginnt bei der ersten Zeit, die Achse ist trotzdem N Sekunden breit', () => {
    const w = spanWindow(t.slice(0, 301), 10)!; // erst 3 s gelaufen
    expect([w.lo, w.hi, w.i0]).toEqual([0, 10, 0]);
  });

  it('Ringpuffer: Zeit beginnt nicht bei 0', () => {
    const w = spanWindow(t.slice(1500), 5)!; // 15 … 30 s
    expect(w.lo).toBeCloseTo(25); expect(w.hi).toBeCloseTo(30);
  });

  it('0 oder keine Daten: alles zeigen', () => {
    expect(spanWindow(t, 0)).toBeUndefined();
    expect(spanWindow([], 10)).toBeUndefined();
    expect(SPANS[0]).toBe(0);
  });
});
