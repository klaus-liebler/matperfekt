// Filter der Messansicht an einem nachgebildeten Verlauf wie in Klaus' Bild vom C2 (19.12.2026): Strom springt zwischen 50
// und 58 mA hin und her, dazu Lastsprünge auf 112 mA und einzelne Spitzen auf 82 mA.
import { describe, expect, it } from 'vitest';
import { createFilter, type FilterKind } from '../src/hw/signal-filter';
import { LimitMonitor, type LimitLine } from '../src/hw/limits';
import { PowerMeter } from '../src/hw/power-meter';
import { buildFrame } from '../src/hw/alientek-c2';

const DT = 0.02, FLOOR = 2e-4;
let seed = 1;
const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
/** 20 s: ab 10 s für 1 s 112 mA, bei 15 s ein einzelner Wert 82 mA */
const signal = () => { seed = 1; return Array.from({ length: 1000 }, (_, k) => k >= 500 && k < 550 ? 0.112 + (random() - 0.5) * 1e-3 : k === 750 ? 0.082 : (k % 5 < 3 ? 0.05 : 0.058) + (random() - 0.5) * 1e-3); };
const run = (kind: FilterKind, tau = 0.5, k = 4, v = signal()) => { const f = createFilter({ kind, tau, k }, FLOOR)!; return v.map((x, n) => f.push(n * DT, x)); };
const spread = (y: number[], a: number, b: number) => { const s = y.slice(a, b); return Math.max(...s) - Math.min(...s); };

describe('Filter für die Anzeige', () => {
  it('Sprungfilter: Rauschen höchstens ein Viertel, Sprung auf und ab im selben Messwert, Einzelspitze bleibt', () => {
    const y = run('step'), raw = signal();
    expect(spread(raw, 100, 500)).toBeGreaterThan(0.008);
    expect(spread(y, 100, 500)).toBeLessThan(0.002);
    expect([y[499], y[500], y[549], y[550]].map(v => Math.round(v * 1000) > 100)).toEqual([false, true, true, false]);
    expect(y[500]).toBe(raw[500]);
    expect(y[750]).toBe(0.082);
    expect(Math.abs(y[752] - 0.054)).toBeLessThan(0.006);
  });
  it('Sprungfilter: kleiner, anhaltender Anstieg nach fünf Messwerten; langsame Rampe folgt', () => {
    const v = Array.from({ length: 600 }, (_, k) => (k < 300 ? 1 : 1.03) + (random() - 0.5) * 0.02), y = run('step', 1, 4, v);
    expect(Math.abs(y[305] - 1.03)).toBeLessThan(0.01);
    const ramp = run('step', 0.5, 4, Array.from({ length: 600 }, (_, k) => k * 0.001 + (random() - 0.5) * 0.02));
    expect(Math.abs(ramp[599] - 0.599)).toBeLessThan(0.03);
  });
  it('Sprungfilter: wird das Rauschen stärker, passt sich die Schwelle an', () => {
    const v = Array.from({ length: 1000 }, (_, k) => 1 + (random() - 0.5) * (k < 300 ? 0.001 : 0.1)), y = run('step', 0.5, 4, v);
    expect(spread(y, 600, 1000)).toBeLessThan(0.04);
  });
  it('adaptiver Tiefpass: ruhig im Rauschen, Sprung nach zwei Messwerten zu 90 %', () => {
    const y = run('adaptive');
    expect(spread(y, 100, 500)).toBeLessThan(0.003);
    expect(y[501]).toBeGreaterThan(0.054 + 0.9 * 0.058);
    expect(y[552]).toBeLessThan(0.065);
  });
  it('Median: Einzelspitze weg, Sprung steil nach der halben Glättungszeit', () => {
    const y = run('median', 0.5);
    expect(y[750]).toBeLessThan(0.06);
    const at = y.findIndex((v, k) => k >= 500 && v > 0.1);
    expect(at).toBeGreaterThan(505); expect(at).toBeLessThan(514);
    expect(y[at - 1]).toBeLessThan(0.06);
  });
  it('Min/Max-Band zeigt die Spitze sofort, das Mittel bleibt ruhig', () => {
    const f = createFilter({ kind: 'envelope', tau: 0.5, k: 4 }, FLOOR)!, v = signal();
    for (let k = 0; k <= 750; k++) f.push(k * DT, v[k]);
    expect(f.hi).toBe(0.082);
    expect(f.push(751 * DT, v[751])).toBeLessThan(0.056);
  });
});

describe('Grenz-, Warn- und Alarmlinien', () => {
  const make = (lines: LimitLine[]) => { const m = new LimitMonitor(), beeps: [number, number][] = [], bad: number[] = []; let now = 0; m.onBeep = l => beeps.push([now, l]); m.onViolation = (_, v) => bad.push(v); m.set(lines); return { m, beeps, bad, push: (t: number, v: number) => { now = t; m.push(t, [v]); } }; };

  it('Zeit darüber und darunter, Anzahl, längste Verletzung, Extremwert', () => {
    const { m, beeps, bad, push } = make([{ channel: 0, y: 2, role: 'limit' }]);
    for (let k = 0; k <= 100; k++) push(k / 10, k >= 20 && k < 50 ? 3 : k === 70 ? 5 : 1);
    const s = m.stats[0];
    expect(s.above).toBeCloseTo(3.1, 9); expect(s.below).toBeCloseTo(6.9, 9);
    expect([s.hits, s.worst]).toEqual([2, 5]); expect(s.longest).toBeCloseTo(3, 9);
    expect([m.level, beeps, bad]).toEqual([0, [], []]); // Grenzlinie: nur Statistik
  });
  it('„unter“: verletzt unterhalb; Lücken über 1 s zählen nicht', () => {
    const { m, push } = make([{ channel: 0, y: 4.5, role: 'warn', under: true }]);
    push(0, 5); push(0.5, 4); push(10, 5);
    expect([m.stats[0].hits, m.stats[0].above, m.stats[0].below, m.stats[0].worst]).toEqual([1, 0.5, 0, 4]);
  });
  it('Warnung gelb, Alarm rot; Ton wiederholt sich, Alarm unterbricht die Warnpause', () => {
    const { m, beeps, bad, push } = make([{ channel: 0, y: 2, role: 'warn' }, { channel: 0, y: 4, role: 'alarm' }]), level: number[] = [];
    for (let k = 0; k <= 60; k++) { push(k / 10, k < 10 ? 1 : k < 20 ? 3 : k < 35 ? 5 : 1); level[k] = m.level; }
    expect([level[9], level[10], level[20], level[34]]).toEqual([0, 1, 2, 2]);
    expect([level[43], level[50]]).toEqual([2, 0]); // bleibt 1 s stehen
    expect(beeps).toEqual([[1, 1], [2, 2], [2.7, 2], [3.4, 2]]);
    expect(bad).toEqual([3, 5]);
  });
  it('neue Linie rechnet die bisherigen Werte nach, ohne Ton; ohne Messwerte kein Alarm', () => {
    const { m, beeps } = make([]);
    m.set([{ channel: 0, y: 2, role: 'alarm' }], [0, 0.5, 1], [[1, 3, 3]]);
    expect([m.stats[0].hits, m.stats[0].above, m.level, beeps.length]).toEqual([1, 0.5, 2, 0]);
    m.idle();
    expect([m.level, m.stats[0].hits]).toEqual([0, 1]);
  });
});

describe('Leistungsmesser mit Filter und Linien', () => {
  const packet = (a: number) => { const d = new Uint8Array(57), i = Math.round(a * 1e5); d.set([0x20, 0xa1, 0x07], 0); d.set([i & 255, i >> 8 & 255, i >> 16 & 255], 12); return buildFrame(4, d); };
  it('filtert nur die Anzeige, rechnet beim Umschalten nach und prüft gefilterte oder rohe Werte', () => {
    let t = 0; const m = new PowerMeter(() => t), v = signal();
    m.setFilter({ kind: 'median', tau: 0.5, k: 4 });
    m.setLimits([{ channel: 1, y: 0.08, role: 'alarm' }]);
    for (const x of v) { t += DT; m.packet(packet(x)); }
    expect(m.data.i[750]).toBeCloseTo(0.082, 5); expect(m.shown.values[1][750]).toBeLessThan(0.06);
    expect(m.shown.values[1]).toHaveLength(1000);
    expect(m.limits.stats[0].hits).toBe(1); // nur der Lastsprung
    m.setLimits([{ channel: 1, y: 0.08, role: 'alarm' }], true);
    expect(m.limits.stats[0].hits).toBe(2); // Rohwerte: auch die Einzelspitze
    expect(m.csv().split('\n')[0]).toContain('CC2_V;U_gefiltert_V');
    const energy = m.energy;
    m.setFilter({ kind: 'none', tau: 0.5, k: 4 });
    expect([m.shown.values[1] === m.data.i, m.energy]).toEqual([true, energy]);
    expect(m.csv().split('\n')[0]).not.toContain('gefiltert');
  });

  it('nach dem Stoppen nur noch Momentanwerte; Bereiche zählen für sich', () => {
    let now = 0;
    const m = new PowerMeter(() => now), feed = (n: number, i: number) => { for (let k = 0; k < n; k++) { now += DT; m.packet(packet(i)); } };
    m.setLimits([{ channel: 1, y: 0.1, role: 'alarm' }]);
    feed(50, 0.05); feed(50, 0.2); feed(50, 0.05); feed(50, 0.2);
    expect([m.limits.level, m.stopped]).toEqual([2, false]);
    m.stop();
    feed(50, 0.3);
    expect([m.limits.level, m.stopped, m.data.t.length, m.count, m.last!.i]).toEqual([0, true, 200, 200, 0.3]);
    m.setLimits([{ channel: 1, y: 0.12, role: 'alarm' }]);
    expect([m.limits.level, m.limits.stats[0].hits]).toEqual([0, 2]);
    const [a] = m.rangeLimits(0.5, 1.5), s = m.rangeStats(0.5, 1.5)!;
    expect(a.hits).toBe(1); expect(a.above).toBeCloseTo(0.48, 6); expect(a.total).toBeCloseTo(1, 6);
    expect(s.values[1]).toMatchObject({ min: 0.05, max: 0.2 }); expect(s.charge).toBeCloseTo(0.1235, 2);
    const all = m.rangeStats(0, 4)!;
    expect(all.energy / 3600).toBeCloseTo(m.energy, 9); expect(all.charge / 3600).toBeCloseTo(m.charge, 9);
    m.reset(); feed(5, 0.05);
    expect([m.stopped, m.data.t.length]).toEqual([false, 5]);
  });
});
