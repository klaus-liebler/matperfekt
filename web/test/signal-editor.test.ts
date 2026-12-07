// Signalverlauf (Signal Editor): Umrechnung in eine Wiederholte Folge (wie Library.cs und das Gerät) und die Zeichenhilfen.
import { describe, expect, it } from 'vitest';
import { END, expandSignal, NEVER, signalAt, signalPolyline, signalProblem } from '../src/engine/signal-editor';
import { insertPoint, movePoint, niceStep, signalRange } from '../src/ui/signal-draw';

const value = (t: number[], y: number[], stairs: boolean, end: number, s: number) => { const e = expandSignal(t, y, stairs, end); return signalAt(e.t, e.y, s); };

describe('Signalverlauf', () => {
  it('linear, davor der erste Wert, danach gehalten', () => {
    expect([0.5, 1.5, 4, 1e6].map(s => value([1, 2], [1, 3], false, END.hold, s))).toEqual([1, 2, 3, 3]);
  });
  it('Treppe hält den Wert bis zum nächsten Punkt, danach 0', () => {
    expect([0.75, 1, 1.75, 2, 3.5].map(s => value([0, 1, 2], [5, 7, 9], true, END.zero, s))).toEqual([5, 7, 7, 0, 0]);
  });
  it('wiederholt mit der letzten Zeit als Periode', () => {
    expect([0.5, 2.5, 3.5].map(s => value([0, 2], [0, 4], false, END.repeat, s))).toEqual([1, 1, 3]);
  });
  it('gleiche Zeit zweimal ist ein Sprung', () => {
    expect([0.99, 1, 1.5].map(s => value([0, 1, 1, 2], [0, 0, 1, 1], false, END.hold, s))).toEqual([0, 1, 1]);
  });
  it('rechnet fürs Gerät nur mit Stützpunkten der Wiederholten Folge', () => {
    expect(expandSignal([1, 2], [1, 3], false, END.hold)).toEqual({ t: [0, 1, 2, NEVER], y: [1, 1, 3, 3] });
    expect(expandSignal([0, 1], [5, 7], true, END.zero)).toEqual({ t: [0, 1, 1, 1, NEVER], y: [5, 5, 7, 0, 0] });
  });
  it('meldet ungültige Punkte', () => {
    expect(signalProblem([1, 0.5], [0, 1], END.hold)).toMatch(/fallen/);
    expect(signalProblem([0], [1], END.repeat)).toMatch(/Periode/);
    expect(signalProblem([0, 1], [1], END.hold)).toMatch(/gleich viele/);
    expect(signalProblem([-1], [1], END.hold)).toMatch(/negativ/);
  });
  it('zeichnet bis hinter den letzten Punkt, beim Wiederholen zwei Perioden', () => {
    expect(signalPolyline([0, 2], [0, 1], false, END.hold)).toEqual({ x: [0, 2, 2.5], y: [0, 1, 1] });
    expect(signalPolyline([0, 2], [0, 1], false, END.repeat).x).toEqual([0, 2, 2, 4]);
  });
});

describe('Zeichnen mit der Maus', () => {
  it('neuer Punkt kommt an die passende Stelle', () => {
    expect(insertPoint([0, 2], [0, 1], 1, 5)).toEqual({ t: [0, 1, 2], y: [0, 5, 1], i: 1 });
    expect(insertPoint([0, 2], [0, 1], 3, 5).i).toBe(2);
  });
  it('Verschieben bleibt zwischen den Nachbarn', () => {
    expect(movePoint([0, 1, 2], [0, 0, 0], 1, 5, 3)).toEqual({ t: [0, 2, 2], y: [0, 3, 0] });
    expect(movePoint([0, 1, 2], [0, 0, 0], 1, -1, 3).t).toEqual([0, 0, 2]);
  });
  it('runde Rasterschritte und Achsenbereich', () => {
    expect([niceStep(10), niceStep(3), niceStep(0.07)]).toEqual([1, 0.5, 0.01]);
    expect(signalRange([0, 5], [0, 1])).toEqual({ t0: 0, t1: 6, y0: -0.15, y1: 1.15 });
  });
});
