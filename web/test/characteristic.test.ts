// Kennlinie messen (engine/characteristic.ts) an einer simulierten Strecke: statische Kennlinie, dahinter PT2 mit
// Totzeit und Messrauschen. Dieses Beispiel steht auch in docs/kennlinie.md.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { boardOf } from '../src/engine/boards';
import { ioProblems } from '../src/engine/io';
import { parse as parseModel } from '../src/model-io';
import { Sweep, csvOf, inverseOf, isSteady, lookupOf, parseLimit, scriptOf, settingsOf, settingsProblem, settleTime, sweepPlan, type SweepSettings } from '../src/engine/characteristic';

/** Strecke: y = K(u) über PT2 (T1, T2) mit Totzeit, Rauschen reproduzierbar */
function plant(opts: { T1?: number; T2?: number; dead?: number; noise?: number; curve?: (u: number) => number } = {}) {
  const { T1 = 0.6, T2 = 0.3, dead = 0.1, noise = 0.01, curve = (u: number) => 10 * (1 - Math.exp(-u / 1500)) } = opts;
  let x1 = curve(0), x2 = curve(0), seed = 7;
  const queue: number[] = [];
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  return (u: number, dt: number) => {
    queue.push(curve(u));
    const lag = Math.max(1, Math.round(dead / dt)), w = queue.length > lag ? queue.shift()! : queue[0];
    x1 += dt / T1 * (w - x1);
    x2 += dt / T2 * (x1 - x2);
    return x2 + noise * 2 * rnd();
  };
}

/** Messung mit dt = 10 ms durchlaufen lassen; stopAt: so viele Sekunden, dann von außen abbrechen */
function run(s: SweepSettings, p = plant(), dt = 0.01, until = 1e4) {
  const sw = new Sweep(s);
  let u = sw.start(0), t = 0, maxU = u;
  while (sw.running && t < until) { t += dt; u = sw.feed(t, p(u, dt)); if (sw.running) maxU = Math.max(maxU, u); }
  return { sw, t, maxU };
}

const base: SweepSettings = { uStart: 0, uEnd: 4000, step: 1000, back: false, tSum: 1, average: 0.5, margin: 0, uSafe: 0, smart: false };
const K = (u: number) => 10 * (1 - Math.exp(-u / 1500));

describe('Kennlinie messen: Einstellungen', () => {
  it('Stufen bis genau u_Ende, mit Rückweg zurück', () => {
    expect(sweepPlan({ ...base, uEnd: 3500 }).map(p => p.u)).toEqual([0, 1000, 2000, 3000, 3500]);
    expect(sweepPlan({ ...base, uEnd: 2000, back: true }).map(p => `${p.u} ${p.dir}`)).toEqual(['0 auf', '1000 auf', '2000 auf', '1000 ab', '0 ab']);
    expect(sweepPlan({ ...base, uStart: 100, uEnd: 0, step: 50 }).map(p => p.u)).toEqual([100, 50, 0]);
  });
  it('Grenzen dürfen leer sein; Komma als Dezimaltrenner', () => {
    expect(parseLimit('')).toBeUndefined();
    expect(parseLimit(' inf ')).toBeUndefined();
    expect(parseLimit('2,5')).toBe(2.5);
    expect(() => parseLimit('abc')).toThrow(/keine Zahl/);
    const s = settingsOf({ Startwert: 0, u_Start: 0, u_Ende: 100, Schrittweite: 10, Rueckweg: 1, T_Summe: 3, Mittelung: 1, y_Min: '', y_Max: '8', Abstand: 0.5, Intelligent: 1 });
    expect(s).toMatchObject({ back: true, tSum: 3, yMin: undefined, yMax: 8, margin: 0.5, smart: true });
    expect(settingsProblem(s)).toBeUndefined();
    expect(settingsProblem({ ...s, step: 0 })).toMatch(/Schrittweite/);
    expect(settingsProblem({ ...s, yMin: 9 })).toMatch(/y_Min/);
  });
});

describe('Kennlinie messen: Erkennung des Beharrungswerts', () => {
  it('Rampe ruht nicht, Konstante mit Rauschen schon', () => {
    const t = Array.from({ length: 100 }, (_, i) => i * 0.01), noise = t.map((_, i) => 0.01 * Math.sin(i * 12.9898) % 0.01);
    expect(isSteady(t, t.map((v, i) => 5 + 0.5 * v + noise[i]), 1)).toBe(false);
    expect(isSteady(t, t.map((_, i) => 5 + noise[i]), 1)).toBe(true);
  });
  it('Einschwingzeit eines PT1 (T = 1 s) im 2-%-Band etwa 3,9 s', () => {
    const t = Array.from({ length: 1000 }, (_, i) => i * 0.01), y = t.map(v => 1 - Math.exp(-v));
    expect(settleTime(t, y, 1, 0, 1)).toBeCloseTo(3.9, 1);
  });
});

describe('Kennlinie messen an simulierter Strecke', () => {
  it('Feste Wartezeit 5·T_Σ: Kennlinie stimmt auf 1 %', () => {
    const { sw, t } = run(base);
    expect(sw.state).toBe('fertig');
    expect(sw.points.map(p => p.u)).toEqual([0, 1000, 2000, 3000, 4000]);
    for (const p of sw.points) expect(p.y).toBeCloseTo(K(p.u), 1);
    expect(t).toBeCloseTo(5 * 5, 0);
    expect(sw.u).toBe(0); // danach der sichere Wert
  });

  it('Intelligenter Modus: T_Σ viel zu groß geschätzt (10 s statt 0,9 s), trotzdem schnell und genau', () => {
    const slow = run({ ...base, tSum: 10 }), smart = run({ ...base, tSum: 10, smart: true });
    expect(smart.sw.state).toBe('fertig');
    for (const p of smart.sw.points) expect(Math.abs(p.y - K(p.u))).toBeLessThan(0.1);
    // Stufe u = 0 (wie der sichere Wert) wartet nur, bis y ruht; die nächsten beiden lernen (je etwa 8 s statt 50 s),
    // die übrigen brauchen nur noch 1,2 · Einschwingzeit + Mittelung. Zusammen etwa 26 s statt 250 s
    expect(smart.sw.learned).toBeGreaterThan(1);
    expect(smart.sw.learned).toBeLessThan(6);
    expect(smart.sw.wait).toBeLessThan(10);
    expect(slow.t).toBeCloseTo(250, 0);
    expect(smart.t).toBeLessThan(slow.t * 0.2);
    expect(smart.sw.points[0].wait).toBeLessThan(2);
  });

  it('Intelligenter Modus: T_Σ zu klein geschätzt, die Stufe wartet trotzdem, bis y ruht', () => {
    const { sw } = run({ ...base, tSum: 0.3, smart: true });
    expect(sw.state).toBe('fertig');
    // Höchstens 10·T_Σ = 3 s je Stufe: bei T1 + T2 = 0,9 s reicht das; der Wert stimmt
    for (const p of sw.points) expect(Math.abs(p.y - K(p.u))).toBeLessThan(0.15);
    expect(sw.points.some(p => p.wait > 5 * 0.3 + 0.01)).toBe(true);
  });

  it('Grenze nahe: u wird nicht weiter erhöht (Vorhersage aus der letzten Stufe)', () => {
    const { sw, maxU } = run({ ...base, uEnd: 8000, yMax: 8, margin: 0.2 });
    expect(sw.state).toBe('fertig');
    expect(sw.notes.join()).toMatch(/y_Max/);
    expect(maxU).toBeLessThan(5000); // K(4000) = 9,3 läge über 8
    expect(Math.max(...sw.trace.y)).toBeLessThan(8);
  });

  it('Grenze nahe mit Rückweg: von dort aus zurück', () => {
    const { sw } = run({ ...base, uEnd: 8000, yMax: 8, margin: 0.2, back: true });
    // Linear vorhergesagt: nach u = 1000 (y = 4,9, +4,9 je Stufe) käme die nächste über 7,8, also gleich zurück
    expect(sw.points.map(p => `${p.u} ${p.dir}`)).toEqual(['0 auf', '1000 auf', '0 ab']);
  });

  it('Grenze überschritten mitten in der Stufe: sofort sicherer Wert und Ende', () => {
    // Große Stufe, die Vorhersage reicht nicht: y läuft mitten in der Stufe über 6
    const sw = new Sweep({ ...base, step: 4000, yMax: 6, uSafe: 0 }), p = plant();
    let u = sw.start(0), t = 0;
    while (sw.running && t < 100) { t += 0.01; u = sw.feed(t, p(u, 0.01)); }
    expect(sw.state).toBe('abgebrochen');
    expect(u).toBe(0);
    expect(sw.message).toMatch(/Grenze überschritten: y = 6.*> y_Max = 6/);
    expect(t).toBeGreaterThan(5); // erst die Stufe u = 0 fertig, dann in der Stufe u = 4000
    expect(t).toBeLessThan(7);
  });

  it('Untere Grenze: Strecke mit fallender Kennlinie', () => {
    const { sw, maxU } = run({ ...base, yMin: -7, margin: 0.1 }, plant({ curve: u => -K(u) }));
    expect(sw.notes.join()).toMatch(/y_Min/);
    expect(maxU).toBeLessThan(4000);
  });

  it('Stopp von außen: sicherer Wert', () => {
    const { sw } = run(base, plant(), 0.01, 7);
    sw.stop();
    expect(sw.state).toBe('gestoppt');
    expect(sw.u).toBe(0);
  });

  it('Ergebnis: Lookup-Stützpunkte, Umkehrkennlinie, CSV, Skript', () => {
    const { sw } = run({ ...base, back: true });
    const l = lookupOf(sw.points), inv = inverseOf(sw.points)!;
    expect(l.x).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(inv.y).toEqual(l.x);
    expect(inv.x).toEqual(l.y);
    expect(csvOf(sw.points).split('\n')[0]).toBe('u;y;Streuung;Wartezeit_s;Richtung;eingeschwungen');
    expect(csvOf(sw.points).trim().split('\n')).toHaveLength(1 + 9);
    expect(scriptOf(sw.points)).toMatch(/var kennlinie_u = new\[\] \{ 0\.0, 1000\.0/);
    expect(inverseOf([{ u: 0, y: 0, sd: 0, wait: 1, dir: 'auf', steady: true }, { u: 1, y: 1, sd: 0, wait: 1, dir: 'auf', steady: true }, { u: 2, y: 0.5, sd: 0, wait: 1, dir: 'auf', steady: true }])).toBeUndefined();
  });
});

describe('Beispiel schwebekörper/kennlinie-luefter', () => {
  it('Höhe (A0 · 0,0674) → Kennlinie messen → Ventilator (D5, Relais D4 ein) am Arduino Mega, 0 … 100 % in 10 % mit Rückweg, y_Max leer', () => {
    const doc = parseModel(readFileSync(resolve(__dirname, '../../examples/schwebekörper/kennlinie-luefter.mpm.json'), 'utf8'));
    expect(ioProblems(doc.model.blocks, boardOf(doc.model.board).caps)).toEqual(new Map());
    const k = doc.model.blocks.find(b => b.type === 'CharacteristicSweep')!, s = settingsOf(k.params);
    expect(settingsProblem(s)).toBeUndefined();
    // Stufen, T_Σ, Mittelung, Abstand von Klaus bestätigt (9.12.2026); y_Max hat er nicht genannt: leer, also ohne Grenze
    expect(s).toMatchObject({ uStart: 0, uEnd: 100, step: 10, back: true, yMin: undefined, yMax: undefined, margin: 5, smart: true });
    expect(sweepPlan(s)).toHaveLength(11 + 10);
    const from = (id: string) => doc.model.lines.filter(l => l.to.block === id).map(l => l.from.block);
    expect([from('Kennlinie Ventilator'), from('u ×2.55')]).toEqual([['A0 → cm ×0.0674'], ['Kennlinie Ventilator']]);
  });
});
