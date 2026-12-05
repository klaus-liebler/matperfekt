// BORIS-Lehrblöcke gegen geschlossene Lösungen
import { describe, expect, it } from 'vitest';
import type { Model } from '../src/engine/model';
import { Simulator } from '../src/engine/simulator';

/** Sprungantwort (Sprung bei t = 0 auf 1) eines Blocks, ohne weitere Eingänge */
export function stepOf(type: string, params: Record<string, number>, stopTime = 10, step = 0.001, input: Record<string, number> = {}) {
  const m: Model = { stopTime, step, solver: 'rk4', blocks: [
    { id: 'w', type: 'Step', x: 0, y: 0, params: { Zeit: 0, ...input } },
    { id: 'g', type, x: 0, y: 0, params },
    { id: 'r', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'y' } }],
  lines: [{ from: { block: 'w', port: 0 }, to: { block: 'g', port: 0 } }, { from: { block: 'g', port: 0 }, to: { block: 'r', port: 0 } }] };
  const r = new Simulator(m).run();
  return { t: r.t, y: r.recorded.get('r') as number[] };
}
const worst = (t: number[], y: number[], f: (t: number) => number) => Math.max(...t.map((s, i) => Math.abs(y[i] - f(s))));

describe('Strecken', () => {
  it('PT1T2 folgt K·(1 − (T1·e^(−t/T1) − T2·e^(−t/T2))/(T1 − T2))', () => {
    const K = 2, T1 = 1.5, T2 = 0.4, { t, y } = stepOf('PT1T2', { K, T1, T2 });
    expect(worst(t, y, s => K * (1 - (T1 * Math.exp(-s / T1) - T2 * Math.exp(-s / T2)) / (T1 - T2)))).toBeLessThan(1e-6);
  });

  it('PT2 mit D und ω0: Überschwingen e^(−πD/√(1−D²)), Endwert K', () => {
    for (const D of [0.1, 0.3, 0.7]) {
      const K = 1.5, w0 = 3, { t, y } = stepOf('PT2', { K, D, w0 }, 30);
      const wd = w0 * Math.sqrt(1 - D * D), phi = Math.acos(D);
      expect(worst(t, y, s => K * (1 - Math.exp(-D * w0 * s) * Math.sin(wd * s + phi) / Math.sqrt(1 - D * D)))).toBeLessThan(1e-6);
      expect(Math.max(...y) / K - 1).toBeCloseTo(Math.exp(-Math.PI * D / Math.sqrt(1 - D * D)), 4);
    }
    const a = stepOf('PT2', { K: 1, D: 1, w0: 2 }, 10);   // aperiodischer Grenzfall
    expect(worst(a.t, a.y, s => 1 - (1 + 2 * s) * Math.exp(-2 * s))).toBeLessThan(1e-6);
  });
});

/** Antwort auf einen beliebigen Eingangsverlauf (Block "From Workspace" wäre umständlicher: Sinus reicht) */
function sineOf(type: string, params: Record<string, number>, amplitude = 1, stopTime = 2) {
  const m: Model = { stopTime, step: 0.001, blocks: [
    { id: 's', type: 'Sine', x: 0, y: 0, params: { Amplitude: amplitude, Frequenz_Hz: 1 } },
    { id: 'g', type, x: 0, y: 0, params },
    { id: 'u', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'u' } },
    { id: 'r', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'y' } }],
  lines: [{ from: { block: 's', port: 0 }, to: { block: 'g', port: 0 } }, { from: { block: 's', port: 0 }, to: { block: 'u', port: 0 } }, { from: { block: 'g', port: 0 }, to: { block: 'r', port: 0 } }] };
  const r = new Simulator(m).run();
  return { u: r.recorded.get('u') as number[], y: r.recorded.get('r') as number[] };
}

describe('Schaltglieder', () => {
  it('Dreipunktglied schaltet bei ±Ansprechwert und fällt mit Hysterese zurück', () => {
    const a = 0.5, hy = 0.2, { u, y } = sineOf('ThreePoint', { Ansprechwert: a, Hysterese: hy, Wert: 2 });
    let z = 0;
    for (let i = 0; i < u.length; i++) {
      z = u[i] >= a ? 1 : u[i] <= -a ? -1 : z === 1 && u[i] < a - hy ? 0 : z === -1 && u[i] > -(a - hy) ? 0 : z;
      expect(y[i], `Schritt ${i}, u = ${u[i]}`).toBe(2 * z);
    }
    expect(new Set(y)).toEqual(new Set([0, 2, -2]));
    // Auf dem Weg nach unten bleibt der Ausgang zwischen 0,5 und 0,3 eingeschaltet
    const k = u.findIndex((v, i) => i > 0 && u[i - 1] > 0.4 && v <= 0.4);
    expect(y[k]).toBe(2);
  });

  it('Vorlast springt bei u = 0 um ±Vorlast', () => {
    const { u, y } = sineOf('Preload', { Vorlast: 0.3 });
    u.forEach((v, i) => expect(y[i]).toBeCloseTo(v + 0.3 * Math.sign(v), 12));
  });
});

describe('Stellglieder und Vergleichsglied', () => {
  it('Typ I folgt mit (Max − Min)/Stellzeit und bleibt im Stellbereich', () => {
    const { t, y } = stepOf('ActuatorRate', { Stellzeit: 4, Min: -1, Max: 1, Startwert: 0 }, 6, 0.01, { Endwert: 3 });
    t.forEach((s, i) => expect(y[i]).toBeCloseTo(Math.min(1, s / 2), 9));
  });

  it('Typ II fährt mit konstanter Geschwindigkeit bis zum Anschlag', () => {
    const up = stepOf('ActuatorMotor', { Stellzeit: 5, Min: 0, Max: 2, Startwert: 0.5 }, 6, 0.01, { Endwert: 1 });
    // Am Anschlag läuft ein RK4-Schritt über die Ecke (einige Stufen stehen schon): einmal knapp darunter
    up.t.forEach((s, i) => expect(Math.abs(up.y[i] - Math.min(2, 0.5 + 0.4 * s))).toBeLessThan(1e-3));
    expect(up.y.at(-1)).toBe(2);
    const half = stepOf('ActuatorMotor', { Stellzeit: 5, Min: 0, Max: 2, Startwert: 1 }, 6, 0.01, { Endwert: -0.5 });
    half.t.forEach((s, i) => expect(Math.abs(half.y[i] - Math.max(0, 1 - 0.2 * s))).toBeLessThan(1e-3));
  });

  it('Vergleichsglied rechnet w − x', () => {
    const m: Model = { stopTime: 1, step: 0.1, blocks: [
      { id: 'w', type: 'Constant', x: 0, y: 0, params: { Wert: 5 } }, { id: 'x', type: 'Constant', x: 0, y: 0, params: { Wert: 2 } },
      { id: 'v', type: 'Comparator', x: 0, y: 0, params: {} }, { id: 'r', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'e' } }],
    lines: [{ from: { block: 'w', port: 0 }, to: { block: 'v', port: 0 } }, { from: { block: 'x', port: 0 }, to: { block: 'v', port: 1 } }, { from: { block: 'v', port: 0 }, to: { block: 'r', port: 0 } }] };
    expect(new Simulator(m).run().recorded.get('r')!.every(v => v === 3)).toBe(true);
  });
});

describe('Anzeigen', () => {
  it('formatiert Zahl, Einheit und Balken', async () => {
    const { displayText, barFill } = await import('../src/ui/displays');
    expect(displayText(0.123456, 3, 'm')).toBe('0.123 m');
    expect(displayText(-2, 1, '')).toBe('−2.0');
    expect(displayText(undefined, 3, 'V')).toBe('—');
    expect(displayText(1.5e7, 2, '')).toBe('1.50e+7');
    expect(barFill(5, 0, 10)).toBe(0.5);
    expect(barFill(12, 0, 10)).toBe(1);
    expect(barFill(-1, 0, 10)).toBe(0);
    expect(barFill(1, 2, 2)).toBe(0);
  });

  it('zeichnen ihren Eingang auf', () => {
    const m: Model = { stopTime: 1, step: 0.1, blocks: [
      { id: 'r', type: 'Ramp', x: 0, y: 0, params: { Steigung: 2, Startzeit: 0 } },
      { id: 'a', type: 'Display', x: 0, y: 0, params: {} }, { id: 'b', type: 'Bargraph', x: 0, y: 0, params: {} }, { id: 'l', type: 'Lamp', x: 0, y: 0, params: {} }],
    lines: ['a', 'b', 'l'].map(id => ({ from: { block: 'r', port: 0 }, to: { block: id, port: 0 } })) };
    const rec = new Simulator(m).run().recorded;
    for (const id of ['a', 'b', 'l']) expect(rec.get(id)!.at(-1)).toBeCloseTo(2, 9);
  });
});

describe('FFT-Senke', () => {
  // MATLAB-Doku fft, „Noisy Signal“ (ohne Rauschen): Fs = 1000 Hz, L = 1500. Einseitig genau 0,8 bei 0 Hz, 0,7 bei 50 Hz, 1 bei 120 Hz.
  it('rechnet das Beispiel aus der MATLAB-Doku genau', async () => {
    const { spectrum } = await import('../src/engine/spectrum');
    const t = Array.from({ length: 1500 }, (_, i) => i / 1000);
    const r = spectrum(t, t.map(s => 0.8 + 0.7 * Math.sin(2 * Math.PI * 50 * s) + Math.sin(2 * Math.PI * 120 * s)));
    const at = (f: number) => r.a[r.f.findIndex(x => Math.abs(x - f) < 1e-9)];
    expect(r.f.length).toBe(751);
    expect(r.f[1]).toBeCloseTo(1000 / 1500, 12);
    expect(at(0)).toBeCloseTo(0.8, 10);
    expect(at(50)).toBeCloseTo(0.7, 10);
    expect(at(120)).toBeCloseTo(1, 10);
    expect(Math.max(...r.a.filter((_, k) => ![0, 75, 180].includes(k)))).toBeLessThan(1e-10);
  });

  it('rechnet die DFT jeder Länge wie die Definition', async () => {
    const { dft } = await import('../src/engine/spectrum');
    for (const n of [1, 3, 7, 12, 100, 1500]) {
      const x = Array.from({ length: n }, (_, i) => Math.sin(i * 1.7) + 0.3 * i % 2), re = Float64Array.from(x), im = new Float64Array(n);
      dft(re, im);
      for (const k of new Set([0, 1, Math.floor(n / 2), n - 1].filter(k => k < n))) {
        let sr = 0, si = 0;
        x.forEach((v, j) => { sr += v * Math.cos(2 * Math.PI * k * j / n); si -= v * Math.sin(2 * Math.PI * k * j / n); });
        expect(Math.hypot(re[k] - sr, im[k] - si)).toBeLessThan(1e-9 * n);
      }
    }
  });

  it('findet Frequenz und Amplitude von Sinusanteilen', async () => {
    const { spectrum } = await import('../src/engine/spectrum');
    const h = 1 / 1024, t = Array.from({ length: 1024 }, (_, i) => i * h);
    const y = t.map(s => 0.5 + 2 * Math.sin(2 * Math.PI * 50 * s) + 0.3 * Math.sin(2 * Math.PI * 120 * s));
    const r = spectrum(t, y, 0, 0, 0), at = (f: number) => r.a[r.f.findIndex(x => Math.abs(x - f) < 1e-9)];
    expect(r.f[1]).toBeCloseTo(1, 12);                     // 1024 Werte mit 1 kHz Abtastung: 1 Hz Auflösung
    expect(at(0)).toBeCloseTo(0.5, 9);
    expect(at(50)).toBeCloseTo(2, 9);
    expect(at(120)).toBeCloseTo(0.3, 9);
    expect(at(80)).toBeLessThan(1e-9);
    // Hann: Spitze an derselben Stelle, Amplitude kohärent korrigiert; dB-Skala
    const hann = spectrum(t, y, 0, 1, 0), k = hann.a.indexOf(Math.max(...hann.a.slice(10)));
    expect(hann.f[k]).toBe(50);
    expect(hann.a[k]).toBeCloseTo(2, 1);
    expect(spectrum(t, y, 0, 0, 1).a[50]).toBeCloseTo(20 * Math.log10(2), 6);
  });

  it('lässt den Anfang weg und rechnet mit genau so vielen Werten', async () => {
    const { spectrum } = await import('../src/engine/spectrum');
    const t = Array.from({ length: 1500 }, (_, i) => i * 0.01), r = spectrum(t, t.map(() => 1), 10, 0, 0);
    expect(r.f.length).toBe(500 / 2 + 1);                  // 500 Werte ab t = 10 s, nicht aufgefüllt
    expect(r.f[1]).toBeCloseTo(1 / 5, 12);
    expect(r.a[0]).toBeCloseTo(1, 12);
    expect(spectrum(t.slice(0, 3), [1, 2, 3]).f).toEqual([]);
  });
});
