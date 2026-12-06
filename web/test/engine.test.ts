// Prüft die eingebauten Blöcke und den Solver gegen analytische Lösungen.
import { describe, expect, it } from 'vitest';
import { SimulationError } from '../src/engine/simulator';
import { Simulator } from './core';
import { ESP32S3, ioPins, ioProblems, rgbChannel, toOutput } from '../src/engine/io';
import { knobOf, knobProblem, position, stepped, valueAt } from '../src/engine/knob';
import { Realtime } from '../src/engine/realtime';
import { parseVector } from '../src/engine/block';
import type { BlockInstance, Model, Solver } from '../src/engine/model';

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
  it('Relais im Regelkreis pendelt, statt an der Schwelle hängen zu bleiben', () => {
    const { series } = sim([['W', 'Constant', { Wert: 20 }], ['E', 'Sum'], ['R', 'Relay', { Ein_ab: 1, Aus_ab: -1, Wert_Ein: 30, Wert_Aus: 0 }], ['G', 'PT1', { K: 1, T: 10 }], ['S', 'Scope', { Eingaenge: 1 }]],
      ['W>E', 'E>R', 'R>G', 'G>E:1', 'G>S'], 60);
    const late = series[0].slice(3000);
    expect(Math.min(...late)).toBeLessThan(19.1);
    expect(Math.max(...late)).toBeGreaterThan(20.9);
  });
  it('From Workspace interpoliert, To Workspace zeichnet auf, Euler und Heun rechnen', () => {
    const { r, at } = sim([['F', 'FromWorkspace', { Daten: [0, 0, 1, 2] }], ['T', 'ToWorkspace', { Variable: 'h' }], ['S', 'Scope']], ['F>S', 'F>T'], 2);
    expect([at(0.5), at(2), r.recorded.get('T')![25], r.scopes.get('S')!.length]).toEqual([1, 2, 0.5, 1]);
    const decay = (solver: Solver) => new Simulator({ stopTime: 1, step: 0.1, solver, blocks: [{ id: 'I', type: 'PT1', x: 0, y: 0, params: { K: 1, T: 1 } }, { id: 'U', type: 'Constant', x: 0, y: 0, params: { Wert: 1 } }, { id: 'S', type: 'Scope', x: 0, y: 0, params: {} }],
      lines: [{ from: { block: 'U', port: 0 }, to: { block: 'I', port: 0 } }, { from: { block: 'I', port: 0 }, to: { block: 'S', port: 0 } }] }).run(10);
    expect(1 - decay('euler').scopes.get('S')![0][10]).toBeCloseTo(0.9 ** 10, 12);
    expect(1 - decay('heun').scopes.get('S')![0][10]).toBeCloseTo(0.905 ** 10, 12);
    expect(decay('rk4').probe!.get('I')![0]).toBeCloseTo(1 - Math.exp(-1), 6);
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
  describe('PID', () => {
    const S = ['S', 'Scope', { Eingaenge: 1 }] as B;
    /** Antwort auf einen Sprung von 0 auf e */
    const jump = (type: string, p: object, T = 2) => sim([step0, ['C', type, { Kp: 2, Ki: 4, Kd: 0, ...p }], S], ['U>C', 'C>S'], T, 0.001).at;
    it('Sprungantwort parallel: Kp + Ki·t', () => { const at = jump('PID', {}); for (const t of [0, 0.5, 2]) expect(at(t)).toBeCloseTo(2 + 4 * t, 6); });
    it('Sprungantwort ideal: Kp·(1 + t/Tn)', () => { const at = jump('PID', { Struktur: 1, Tn: 0.8 }); for (const t of [0, 0.5, 2]) expect(at(t)).toBeCloseTo(2 * (1 + t / 0.8), 6); });
    it('PIDT1: Kp + Ki·t + Kd/T1·e^(−t/T1), ideal mit Kp·Tv statt Kd', () => {
      const a = jump('PIDT1', { Kd: 0.6, T1: 0.2 }), b = jump('PIDT1', { Struktur: 1, Tn: 0.5, Tv: 0.3, T1: 0.2 });
      for (const t of [0, 0.1, 0.5, 2]) { expect(a(t)).toBeCloseTo(2 + 4 * t + 3 * Math.exp(-t / 0.2), 6); expect(b(t)).toBeCloseTo(a(t), 9); }
      expect(jump('PIDT1', { Kd: 0.6, T1: 0 })(2)).toBeCloseTo(10, 6);
    });
    it('I und D lassen sich abschalten', () => {
      expect(jump('PID', { I_aktiv: 0 })(2)).toBe(2);
      expect(jump('PID', { Kd: 1, D_aktiv: 0 })(0)).toBe(2);
      expect(() => jump('PID', { Struktur: 1, Tn: 0 })).toThrow('Tn');
      expect(jump('PID', { Struktur: 1, Tn: 0, I_aktiv: 0 })(1)).toBe(2);
    });
    /** Regelfehler +1 bis t = 2, danach −1 */
    const windup = (p: object) => sim([['U', 'Step', { Zeit: 2, Anfangswert: 1, Endwert: -1 }], ['C', 'PID', { Kp: 1, Ki: 1, ...p }], S], ['U>C', 'C>S'], 4, 0.001).at;
    it('Anti-Windup: Integrator beschränken', () => {
      const at = windup({ AntiWindup: 1, I_min: -0.2, I_max: 0.5 });
      expect([at(0.3), at(1.9)]).toEqual([expect.closeTo(1.3, 6), 1.5]);
      expect(at(2.1)).toBeCloseTo(-1 + 0.4, 2); // läuft sofort zurück
      expect(at(4)).toBeCloseTo(-1.2, 9);
    });
    it('Anti-Windup: anhalten an der Stellgrößenbeschränkung', () => {
      const at = windup({ AntiWindup: 2, u_min: -5, u_max: 1.5 });
      expect(at(1.9)).toBe(1.5);
      expect(at(2.5)).toBeCloseTo(-1 + 0.5 - 0.5, 2);
      expect(windup({})(2.5)).toBeCloseTo(-1 + 2 - 0.5, 2); // ohne Anti-Windup
    });
    it('Anti-Windup: löschen bei Vorzeichenwechsel', () => {
      const at = windup({ AntiWindup: 3 });
      expect(at(1.999)).toBeCloseTo(2.999, 6);
      expect(at(2)).toBe(-1);
      expect(at(3)).toBeCloseTo(-2, 6);
    });
  });
  it('Rauschen durch Abtasten: Stufen, Grenzen und Haltezeit', () => {
    const { series: [y], at } = sim([['U', 'Ramp', { Steigung: 1, Anfangswert: -1 }], ['A', 'AdcSampling', { Min: 0, Max: 3, Bits: 2, Abtastintervall: 0.1 }], ['S', 'Scope', { Eingaenge: 1 }]], ['U>A', 'A>S'], 6, 0.01);
    expect([...new Set(y)]).toEqual([0, 1, 2, 3]);
    expect([at(1.45), at(1.55), at(1.65), at(5.9)]).toEqual([0, 1, 1, 3]);
    expect(() => sim([['A', 'AdcSampling', { Min: 1, Max: 1 }], ['S', 'Scope']], [])).toThrow('Min');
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

describe('Echtzeit', () => {
  const B = (id: string, type: string, params: BlockInstance['params'] = {}) => ({ id, type, x: 0, y: 0, params });
  const L = (a: string, b: string) => ({ from: { block: a, port: 0 }, to: { block: b, port: 0 } });
  const model = (K = 2): Model => ({ stopTime: 10, step: 0.01, blocks: [B('E', 'AnalogIn', { Pin: 1, Testwert: 5 }), B('K', 'Gain', { K }), B('A', 'PwmOut', { Pin: 3 })], lines: [L('E', 'K'), L('K', 'A')] });
  const device = () => {
    const d = { connected: true, value: 1, writes: [] as number[][], released: 0, read: (pin: number) => (pin === 1 ? d.value : undefined),
      write: (v: number[]) => { d.writes.push(v); }, release: () => { d.released++; } };
    return d;
  };
  it('läuft im Takt, liest und stellt, lässt sich im Betrieb einstellen', async () => {
    let t = 0;
    const d = device(), r = new Realtime(model(), d, () => t);
    t = 100; r.tick(); await r.settled;
    expect(r.result.t.length).toBe(11);
    expect(d.writes.at(-1)).toEqual([2]);
    d.value = 4; t = 120; r.tick(); await r.settled;
    expect(d.writes.at(-1)).toEqual([8]);
    expect(r.tune(model(10))).toBe(true);
    t = 140; r.tick(); await r.settled;
    expect(d.writes.at(-1)).toEqual([40]);
    expect(r.tune(model(1e6))).toBe(true);
    t = 160; r.tick(); await r.settled;
    expect(d.writes.at(-1)).toEqual([4095]);
    expect(r.tune({ ...model(), step: 0.02 })).toBe(false);
    r.stop();
    expect(d.released).toBe(1);
  });
  it('rechnet nach einer Pause nicht nach und merkt, wenn das Gerät weg ist', async () => {
    let t = 0;
    const d = device(), r = new Realtime(model(), d, () => t);
    t = 5000; r.tick(); await r.settled;
    expect(r.result.t.length).toBeLessThan(5);
    expect(r.lost).toBeGreaterThan(4.9);
    d.connected = false;
    expect(() => r.tick()).toThrow(/Verbindung/);
  });
  it('ohne Gerät gilt der Testwert, am Ende ist Schluss', async () => {
    let t = 0;
    const r = new Realtime({ ...model(), stopTime: 0.1 }, undefined, () => t);
    for (t = 0; t <= 200; t += 10) { r.tick(); await r.settled; } await r.settled;
    expect(r.done).toBe(true);
    expect(r.result.recorded.get('A')).toEqual(Array(11).fill(10));
  });
  it('Stoppzeit inf: läuft weiter, behält die letzten Sekunden (Ringpuffer)', async () => {
    let t = 0;
    const m = { ...model(), stopTime: Infinity, buffer: 2 }, r = new Realtime(m, undefined, () => t);
    for (t = 0; t <= 10000; t += 250) { r.tick(); await r.settled; }
    expect(r.done).toBe(false);
    const n = r.result.t.length;
    expect(n).toBeGreaterThanOrEqual(201); expect(n).toBeLessThan(201 + 101); // kürzt in Stücken
    expect(r.result.t.at(-1)).toBeCloseTo(10, 6);
    expect(r.result.recorded.get('A')!.length).toBe(n);
    expect(r.status).toMatch(/Speicher \d+ von 2 s/);
    r.stop();
    expect(r.done).toBe(true);
  });
});

describe('Variable Value', () => {
  it('linear: Schritte, Grenzen, Slider', () => {
    const k = knobOf({ Min: 0, Max: 1, Schrittweite: 0.1 });
    expect(stepped(k, 0.2, 1)).toBe(0.3);
    expect(stepped(k, 0.95, 1)).toBe(1);
    expect(stepped(k, 0, -1)).toBe(0);
    expect(valueAt(k, position(k, 0.25))).toBe(0.25);
  });
  it('logarithmisch: Schritte in Dekaden', () => {
    const k = knobOf({ Min: 0.01, Max: 100, Schrittweite: 0.5, Skalierung: 1 });
    expect(stepped(k, stepped(k, 1, 1), 1)).toBeCloseTo(10);
    expect(position(k, 1)).toBeCloseTo(0.5);
    expect(valueAt(k, 0.75)).toBe(10);
    expect(stepped(k, 0.02, -1)).toBe(0.01);
    expect(knobProblem({ ...k, min: 0 })).toContain('größer als 0');
    expect(knobProblem(k)).toBeUndefined();
  });
});

describe('Ein- und Ausgänge', () => {
  const pwm = (pin: number, Frequenz: number) => ({ id: `P${pin}`, type: 'PwmOut', x: 0, y: 0, params: { Pin: pin, Frequenz } });
  const adc = (pin: number) => ({ id: `A${pin}`, type: 'AnalogIn', x: 0, y: 0, params: { Pin: pin } });
  it('prüft Pins und Frequenzen für den ESP32-S3', () => {
    expect(ioProblems([pwm(1, 100), pwm(2, 200), pwm(4, 300), pwm(5, 400), pwm(6, 400), adc(7)], ESP32S3).size).toBe(0);
    const five = ioProblems([pwm(1, 100), pwm(2, 200), pwm(4, 300), pwm(5, 400), pwm(6, 500)], ESP32S3);
    expect(five.size).toBe(5);
    expect(five.get('P1')).toContain('nur 4 verschiedene PWM-Frequenzen');
    expect(ioProblems([adc(12), pwm(19, 100), pwm(1, 30000)], ESP32S3)).toMatchObject(new Map([['A12', /analoger Eingang/], ['P19', /Möglich/], ['P1', /19531/]].map(([k, v]) => [k as string, expect.stringMatching(v)])));
    expect(ioProblems([pwm(1, 100), adc(1)], ESP32S3).get('A1')).toBe('Pin 1 benutzt auch P1');
  });
  it('RGB-LED: drei Kanäle auf Pin 48, Farbfolge und Helligkeit im Feld der Frequenz', () => {
    const led = (params = {}) => ({ id: 'L', type: 'RgbLed', x: 0, y: 0, params });
    expect(ioPins([led({ Farbfolge: 1, Helligkeit: 40 })])).toEqual([7, 8, 9].map((mode, port) => ({ block: 'L', pin: 48, mode, freq: 1 | 40 << 8, output: true, port })));
    expect(ioPins([led()])[0].freq).toBe(30 << 8); // GRB, 30 %
    expect(ioProblems([led()], ESP32S3).size).toBe(0);
    expect(ioProblems([led({ Pin: 5 })], ESP32S3).get('L')).toBe('Pin 5 geht nicht als RGB-LED. Möglich: 38, 48');
    expect(ioProblems([led(), pwm(48, 100)], ESP32S3).get('P48')).toBe('Pin 48 benutzt auch L');
    const packed = 255 * 65536 + 128 * 256 + 7;
    expect([0, 1, 2].map(k => rgbChannel(packed, k))).toEqual([255, 128, 7]);
    expect([7, 8, 9].map(m => toOutput(m, packed))).toEqual([255, 128, 7]);
  });
  it('kennt Pins mit gemeinsamer Frequenz', () => {
    const caps = { ...ESP32S3, pins: [{ pin: 1, caps: 8, group: 2 }, { pin: 2, caps: 8, group: 2 }, { pin: 3, caps: 8, group: 3 }] };
    const p = ioProblems([pwm(1, 100), pwm(2, 200), pwm(3, 300)], caps);
    expect([...p.keys()]).toEqual(['P1', 'P2']);
    expect(p.get('P1')).toContain('immer dieselbe Frequenz');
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
