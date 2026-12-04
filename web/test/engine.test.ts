// Prüft die eingebauten Blöcke und den Solver gegen analytische Lösungen.
import { describe, expect, it } from 'vitest';
import { Simulator, SimulationError } from '../src/engine/simulator';
import { parseVector } from '../src/engine/block';
import type { BlockInstance, Model } from '../src/engine/model';

type B = [id: string, type: string, params?: BlockInstance['params']];
/** Kleines Modell: Blöcke und Linien "A>B:1" (Ausgang 0 von A auf Eingang 1 von B). */
function sim(blocks: B[], lines: string[], stopTime = 2, step = 0.01) {
  const model: Model = {
    stopTime, step,
    blocks: blocks.map(([id, type, params = {}]) => ({ id, type, x: 0, y: 0, params })),
    lines: lines.map(l => {
      const [from, to] = l.split('>');
      const [fb, fp = '0'] = from.split(':'), [tb, tp = '0'] = to.split(':');
      return { from: { block: fb, port: +fp }, to: { block: tb, port: +tp } };
    }),
  };
  const r = new Simulator(model).run();
  const sc = r.scopes.get('S')!;
  const at = (t: number, i = 0) => sc[i][Math.round(t / step)];
  return { r, at, series: sc };
}
const step0 = ['U', 'Step', { Zeit: 0, Endwert: 1 }] as B;

describe('Übertragungsfunktion', () => {
  it('1. Ordnung: 1/(0,5s+1) = 1 − e^(−2t)', () => {
    const { at } = sim([step0, ['G', 'TransferFcn', { Zaehler: [1], Nenner: [0.5, 1] }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>G', 'G>S']);
    for (const t of [0.1, 0.5, 1, 2]) expect(at(t)).toBeCloseTo(1 - Math.exp(-2 * t), 7);
  });
  it('2. Ordnung: 1/(s²+2s+1) = 1 − (1+t)e^(−t)', () => {
    const { at } = sim([step0, ['G', 'TransferFcn', { Zaehler: [1], Nenner: [1, 2, 1] }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>G', 'G>S'], 5);
    for (const t of [0.5, 1, 3, 5]) expect(at(t)).toBeCloseTo(1 - (1 + t) * Math.exp(-t), 7);
  });
  it('mit Durchgriff: (s+2)/(s+1) = 2 − e^(−t)', () => {
    const { at } = sim([step0, ['G', 'TransferFcn', { Zaehler: [1, 2], Nenner: [1, 1] }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>G', 'G>S']);
    expect(at(0)).toBeCloseTo(1, 9);
    expect(at(1)).toBeCloseTo(2 - Math.exp(-1), 7);
  });
  it('lehnt nicht kausale Übertragungsfunktionen ab', () => {
    expect(() => sim([step0, ['G', 'TransferFcn', { Zaehler: [1, 0, 0], Nenner: [1, 1] }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>G', 'G>S']))
      .toThrow(/Zählergrad/);
  });
  it('streng proper im Regelkreis ist keine algebraische Schleife', () => {
    const { at } = sim([step0, ['E', 'Sum', { Vorzeichen2: -1 }], ['G', 'TransferFcn', { Zaehler: [1], Nenner: [1, 0] }], ['S', 'Scope', { Eingaenge: 1 }]],
      ['U>E', 'E>G', 'G>E:1', 'G>S']);
    expect(at(1)).toBeCloseTo(1 - Math.exp(-1), 7); // Integrator mit Rückführung = PT1
  });
});

describe('Algebraische Schleifen und Fehler', () => {
  it('meldet die Schleife mit den beteiligten Blöcken', () => {
    expect(() => sim([step0, ['E', 'Sum'], ['K', 'Gain', { K: 2 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>E', 'E>K', 'K>E:1', 'K>S']))
      .toThrow(/Algebraische Schleife: .*E.*K|Algebraische Schleife: .*K.*E/);
  });
  it('meldet Divergenz', () => {
    expect(() => sim([step0, ['G', 'TransferFcn', { Zaehler: [1], Nenner: [1, -2000] }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>G', 'G>S'], 10))
      .toThrow(SimulationError);
  });
});

describe('Diskrete Blöcke (Ts = 0,1 s, Schritt 0,01 s)', () => {
  const ramp = ['U', 'Ramp', { Steigung: 1 }] as B;
  it('Verzögerung z⁻¹: y(k) = u(k−1), dazwischen gehalten', () => {
    const { at } = sim([ramp, ['D', 'UnitDelay', { Abtastzeit: 0.1, Anfangswert: 0 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>D', 'D>S'], 1);
    expect(at(0.05)).toBeCloseTo(0, 9);
    expect(at(0.1)).toBeCloseTo(0, 9);
    expect(at(0.25)).toBeCloseTo(0.1, 9);
    expect(at(0.3)).toBeCloseTo(0.2, 9);
  });
  it('Halteglied tastet ab und hält', () => {
    const { at } = sim([ramp, ['Z', 'ZOH', { Abtastzeit: 0.1 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>Z', 'Z>S'], 1);
    expect(at(0.25)).toBeCloseTo(0.2, 9);
    expect(at(0.3)).toBeCloseTo(0.3, 9);
  });
  it('Diskreter Integrator (Vorwärts-Euler)', () => {
    const { at } = sim([['U', 'Constant', { Wert: 1 }], ['I', 'DiscreteIntegrator', { K: 1, Abtastzeit: 0.1 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>I', 'I>S'], 1);
    expect(at(0.05)).toBeCloseTo(0, 9);
    expect(at(0.1)).toBeCloseTo(0.1, 9);
    expect(at(1)).toBeCloseTo(1, 9);
  });
  it('Abtastregler an kontinuierlicher Strecke sieht in den RK4-Zwischenstufen den alten Wert', () => {
    // ZOH(Rampe) integriert: exakt Treppenfläche, unabhängig von den Zwischenstufen
    const { at } = sim([ramp, ['Z', 'ZOH', { Abtastzeit: 0.1 }], ['I', 'Integrator'], ['S', 'Scope', { Eingaenge: 1 }]], ['U>Z', 'Z>I', 'I>S'], 1);
    // ∫ Treppe 0, 0.1, …, 0.9 je 0,1 s = 0,1·(0+0.1+…+0.9) = 0,45
    expect(at(1)).toBeCloseTo(0.45, 9);
  });
});

describe('Weitere Blöcke', () => {
  it('Totzeit verschiebt das Signal', () => {
    const { at } = sim([['U', 'Ramp', { Steigung: 1 }], ['T', 'TransportDelay', { Totzeit: 0.5 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>T', 'T>S'], 2);
    expect(at(0.3)).toBeCloseTo(0, 9);
    expect(at(1)).toBeCloseTo(0.5, 6);
    expect(at(1.73)).toBeCloseTo(1.23, 6);
  });
  it('Relais mit Hysterese', () => {
    const { at } = sim([['U', 'Sine', { Amplitude: 1, Frequenz_Hz: 1 }], ['R', 'Relay', { Ein_ab: 0.5, Aus_ab: -0.5, Wert_Ein: 1, Wert_Aus: 0 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>R', 'R>S'], 1);
    expect(at(0.05)).toBe(0);   // sin = 0.31 < 0.5
    expect(at(0.1)).toBe(1);    // sin = 0.59
    expect(at(0.45)).toBe(1);   // sin = 0.31, noch über −0.5: bleibt ein
    expect(at(0.6)).toBe(0);    // sin = −0.59
  });
  it('Puls', () => {
    const { at } = sim([['U', 'Pulse', { Amplitude: 2, Periode: 1, Breite_Prozent: 25, Verzoegerung: 0.5 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>S'], 2);
    expect([at(0.2), at(0.5), at(0.7), at(0.8), at(1.5), at(1.8)]).toEqual([0, 2, 2, 0, 2, 0]);
  });
  it('Steigungsbegrenzer', () => {
    const { at } = sim([['U', 'Step', { Zeit: 1, Endwert: 1 }], ['L', 'RateLimiter', { Steigend: 2, Fallend: -2 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>L', 'L>S'], 2);
    expect(at(1.25)).toBeCloseTo(0.52, 9);
    expect(at(1.6)).toBeCloseTo(1, 9);
  });
  it('D-Anteil des PID auf Rampe ≈ Kd', () => {
    const { at } = sim([['U', 'Ramp', { Steigung: 1 }], ['C', 'PID', { Kp: 0, Ki: 0, Kd: 3, N: 1000 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>C', 'C>S'], 1, 0.0005);
    expect(at(0.5)).toBeCloseTo(3, 4);
  });
  it('Scope mit drei Eingängen, Totzone, Begrenzung, Betrag', () => {
    const { series, at } = sim([['U', 'Ramp', { Steigung: -1, Anfangswert: 1 }], ['A', 'Abs'], ['Z', 'DeadZone', { Start: -0.5, Ende: 0.5 }], ['B', 'Saturation', { Min: -0.2, Max: 0.2 }],
      ['S', 'Scope', { Eingaenge: 3 }]], ['U>A', 'U>Z', 'U>B', 'A>S:0', 'Z>S:1', 'B>S:2'], 2);
    expect(series.length).toBe(3);
    expect([at(2, 0), at(0, 1), at(2, 1), at(1, 1), at(0, 2), at(2, 2)]).toEqual([1, 0.5, -0.5, 0, 0.2, -0.2]);
  });
  it('Rauschen ist reproduzierbar und hat die gewünschte Streuung', () => {
    const run = () => sim([['N', 'Noise', { Standardabweichung: 2, Abtastzeit: 0.01, Startwert_Zufall: 7 }], ['S', 'Scope', { Eingaenge: 1 }]], ['N>S'], 50).series[0];
    const a = run(), b = run();
    expect(a).toEqual(b);
    const mean = a.reduce((x, y) => x + y) / a.length, sd = Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / a.length);
    expect(Math.abs(mean)).toBeLessThan(0.1);
    expect(sd).toBeGreaterThan(1.9); expect(sd).toBeLessThan(2.1);
  });
});

describe('Vektor-Parameter', () => {
  it('liest verschiedene Schreibweisen', () => {
    expect(parseVector('1 2 3')).toEqual([1, 2, 3]);
    expect(parseVector('[1, 0.5, -2]')).toEqual([1, 0.5, -2]);
    expect(parseVector('1;2')).toEqual([1, 2]);
    expect(parseVector('1 x')).toBeUndefined();
    expect(parseVector('')).toBeUndefined();
  });
});
