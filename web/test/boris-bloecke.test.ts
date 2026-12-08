// Lehrblöcke aus WinFACT BORIS (zweite Runde): Lead-/Lag, Allpass, asymmetrisches PT1, Industrie-PID, Speicherglieder,
// Monoflop, Zähler, Wahrheitstabelle, Abtast-/Halteglied, Statistik und Extremwert; gegen geschlossene Lösungen oder
// gegen die Logik, nachgerechnet auf den aufgezeichneten Eingängen.
import { describe, expect, it } from 'vitest';
import type { Model } from '../src/engine/model';
import { Simulator } from './core';

type P = Record<string, number | number[]>;
/** Modell aus [id, Typ, Parameter] und Leitungen "a→b:port" (Port des Ziels, Quelle Port 0 oder "a.1→…"); zeichnet rec auf */
function sim(blocks: [string, string, P?][], lines: string[], rec: string[], stopTime = 10, step = 0.01) {
  const m: Model = { stopTime, step, solver: 'rk4',
    blocks: [...blocks.map(([id, type, params = {}]) => ({ id, type, x: 0, y: 0, params })),
      ...rec.map(r => ({ id: `rec_${r}`, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: r.replace('.', '_') } }))],
    lines: [...lines.map(l => {
      const [from, to] = l.split('→'), [fb, fp = '0'] = from.split('.'), [tb, tp = '0'] = to.split(':');
      return { from: { block: fb, port: +fp }, to: { block: tb, port: +tp } };
    }), ...rec.map(r => { const [b, p = '0'] = r.split('.'); return { from: { block: b, port: +p }, to: { block: `rec_${r}`, port: 0 } }; })] };
  const r = new Simulator(m).run();
  return { t: r.t, get: (name: string) => r.recorded.get(`rec_${name}`) as number[] };
}
/** Sprungantwort (Sprung bei t = 0 auf 1) */
const stepOf = (type: string, params: P, stopTime = 10) => {
  const r = sim([['w', 'Step', { Zeit: 0 }], ['g', type, params]], ['w→g'], ['g'], stopTime, 0.001);
  return { t: r.t, y: r.get('g') };
};
const worst = (t: number[], y: number[], f: (t: number) => number) => Math.max(...t.map((s, i) => Math.abs(y[i] - f(s))));
const on = (v: number) => v !== 0;
/** Takt: Pulse mit Periode und Verzögerung (halbe Periode hoch) */
const clock = (Periode: number, Verzoegerung = 0, Breite_Prozent = 50): P => ({ Amplitude: 1, Periode, Breite_Prozent, Verzoegerung });

describe('Übertragungsglieder', () => {
  it('Lead-/Lag-Glied: y = K·(1 + (T1/T2 − 1)·e^(−t/T2))', () => {
    for (const [T1, T2] of [[1, 0.2], [0.1, 0.8]]) {
      const K = 1.5, { t, y } = stepOf('LeadLag', { K, T1, T2 }, 5);
      expect(worst(t, y, s => K * (1 + (T1 / T2 - 1) * Math.exp(-s / T2)))).toBeLessThan(1e-6);
    }
  });

  it('Allpass 1. Ordnung: läuft erst nach −1, dann nach +1: y = 1 − 2·e^(−t/T)', () => {
    const T = 0.5, { t, y } = stepOf('Allpass', { Ordnung: 0, T }, 5);
    expect(worst(t, y, s => 1 - 2 * Math.exp(-s / T))).toBeLessThan(1e-6);
  });

  it('Allpass 2. Ordnung: Betrag 1 bei jeder Frequenz, Phase −360° bei ω → ∞', () => {
    for (const f of [0.1, 0.5, 2]) {
      const r = sim([['s', 'Sine', { Amplitude: 1, Frequenz_Hz: f }], ['a', 'Allpass', { Ordnung: 1, T: 0.3, D: 0.6 }]], ['s→a'], ['a'], 20 / f + 10, 0.002);
      const tail = r.get('a').slice(Math.floor(r.t.length * 0.6));
      expect(Math.max(...tail)).toBeCloseTo(1, 3);
      expect(Math.min(...tail)).toBeCloseTo(-1, 3);
    }
    const { y } = stepOf('Allpass', { Ordnung: 1, T: 0.3, D: 0.6 }, 10);
    expect(y[1]).toBeGreaterThan(0.9);            // Durchgriff 1 bei hohen Frequenzen
    expect(Math.min(...y)).toBeLessThan(-0.15);   // Unterschwingen: Nullstellen rechts
    expect(y.at(-1)).toBeCloseTo(1, 6);
  });

  it('PT1 asymmetrisch: steigt mit T_auf, fällt mit T_ab', () => {
    const Ta = 0.4, Tb = 2, r = sim([['p', 'Pulse', clock(10, 0)], ['g', 'AsymPT1', { K: 2, T_auf: Ta, T_ab: Tb }]], ['p→g'], ['g'], 10, 0.001);
    const y = r.get('g'), y5 = 2 * (1 - Math.exp(-5 / Ta));
    expect(worst(r.t, y, s => (s <= 5 ? 2 * (1 - Math.exp(-s / Ta)) : y5 * Math.exp(-(s - 5) / Tb)))).toBeLessThan(2e-3);
  });
});

describe('Industrie-PID', () => {
  it('Regelkreis mit PT1: I-Anteil bringt x auf den Sollwert, D-Anteil am Istwert', () => {
    const r = sim([['c', 'IndustrialPID', { Sollwert: 3, Kp: 2, Tn: 1, Tv: 0.2, T1: 0.05, u_min: 0, u_max: 100 }], ['g', 'PT1', { K: 1, T: 1 }]],
      ['c→g', 'g→c'], ['g', 'c'], 15);
    expect(r.get('g').at(-1)).toBeCloseTo(3, 4);
    expect(r.get('c').at(-1)).toBeCloseTo(3, 4);
  });

  it('Hand: Stellgröße = Handwert (begrenzt); Automatik startet stoßfrei beim Handwert', () => {
    const hand = sim([['x', 'Constant', { Wert: 0 }], ['c', 'IndustrialPID', { Betriebsart: 1, Handwert: 150, u_max: 100 }]], ['x→c'], ['c'], 2);
    expect(new Set(hand.get('c'))).toEqual(new Set([100]));
    const auto = sim([['x', 'Constant', { Wert: 1 }], ['c', 'IndustrialPID', { Sollwert: 1, Handwert: 42 }]], ['x→c'], ['c'], 2);
    expect(new Set(auto.get('c'))).toEqual(new Set([42])); // keine Regelabweichung: bleibt beim Handwert
  });

  it('Anti-Windup an u_max und inverser Wirkungssinn', () => {
    const r = sim([['x', 'Constant', { Wert: 0 }], ['c', 'IndustrialPID', { Sollwert: 1, Kp: 1, Tn: 1, u_max: 3 }]], ['x→c'], ['c'], 6, 0.01);
    const u = r.get('c'), at = (s: number) => u[Math.round(s / 0.01)];
    expect(at(1)).toBeCloseTo(2, 6);   // P = 1, I = t
    expect(at(5)).toBe(3);
    const inv = sim([['x', 'Constant', { Wert: 2 }], ['c', 'IndustrialPID', { Sollwert: 1, Kp: 1, Tn: 0, Wirkungssinn: 1, u_min: -10 }]], ['x→c'], ['c'], 1);
    expect(inv.get('c').at(-1)).toBeCloseTo(1, 9); // x > w: Kühlen, u = Kp·(x − w)
  });
});

describe('Speicherglieder und Digitalbausteine', () => {
  it('RS-Flip-Flop mit Vorrang', () => {
    for (const Vorrang of [0, 1]) {
      const r = sim([['s', 'Pulse', clock(3, 0.5, 30)], ['r', 'Pulse', clock(4, 1, 20)], ['f', 'RSFlipFlop', { Vorrang }]],
        ['s→f', 'r→f:1'], ['s', 'r', 'f', 'f.1'], 12);
      const S = r.get('s'), R = r.get('r'), Q = r.get('f'), Qn = r.get('f.1');
      let q = false;
      for (let i = 0; i < Q.length; i++) {
        q = on(S[i]) && on(R[i]) ? Vorrang === 1 : on(S[i]) || (!on(R[i]) && q);
        expect(Q[i], `t = ${r.t[i]}`).toBe(q ? 1 : 0);
        expect(Qn[i]).toBe(q ? 0 : 1);
      }
      expect(S.some((v, i) => on(v) && on(R[i]))).toBe(true); // der Vorrang kam auch dran
    }
  });

  it('D- und JK-Flip-Flop schalten nur mit der steigenden Taktflanke', () => {
    const r = sim([['d', 'Pulse', clock(2.3, 0)], ['c', 'Pulse', clock(0.7, 0.1)], ['j', 'Pulse', clock(3.1, 0.4)], ['k', 'Pulse', clock(1.9, 0.9)],
      ['fd', 'DFlipFlop'], ['fjk', 'JKFlipFlop']], ['d→fd', 'c→fd:1', 'j→fjk', 'k→fjk:1', 'c→fjk:2'], ['d', 'c', 'j', 'k', 'fd', 'fjk'], 12);
    const [D, C, J, K, QD, QJK] = ['d', 'c', 'j', 'k', 'fd', 'fjk'].map(r.get);
    let qd = false, qjk = false, edges = 0;
    for (let i = 0; i < C.length; i++) {
      if (i > 0 && !on(C[i - 1]) && on(C[i])) {
        edges++;
        qd = on(D[i]);
        qjk = on(J[i]) && on(K[i]) ? !qjk : on(J[i]) || (!on(K[i]) && qjk);
      }
      expect(QD[i], `D, t = ${r.t[i]}`).toBe(qd ? 1 : 0);
      expect(QJK[i], `JK, t = ${r.t[i]}`).toBe(qjk ? 1 : 0);
    }
    expect(edges).toBeGreaterThan(15);
  });

  it('JK mit J = K = 1 halbiert die Taktfrequenz', () => {
    const r = sim([['one', 'Constant', { Wert: 1 }], ['c', 'Pulse', clock(1, 0.5)], ['f', 'JKFlipFlop']], ['one→f', 'one→f:1', 'c→f:2'], ['f'], 10);
    const q = r.get('f'), rises = q.filter((v, i) => i > 0 && v === 1 && q[i - 1] === 0).length;
    expect(rises).toBe(5); // 10 Taktflanken, 5 Perioden am Ausgang
  });

  it('Monoflop: Impulsdauer, nachtriggerbar oder nicht', () => {
    for (const Nachtriggerbar of [0, 1]) {
      const r = sim([['p', 'Pulse', clock(1, 0.5, 10)], ['m', 'Monoflop', { Dauer: 1.5, Nachtriggerbar }]], ['p→m'], ['m'], 6.95);
      const y = r.get('m'), high = (s: number) => y[Math.round(s / 0.01)];
      // Flanken bei 0,5, 1,5, 2,5 …: ohne Nachtriggern 0,5–2 an, 2,5–4 an; nachtriggerbar durchgehend an ab 0,5
      expect([high(0.3), high(1), high(1.9), high(2.2), high(3)]).toEqual(Nachtriggerbar ? [0, 1, 1, 1, 1] : [0, 1, 1, 0, 1]);
    }
  });

  it('Zähler: aufwärts, abwärts, Modulo, Rücksetzen', () => {
    const c = (p: P, extra: [string, string, P?][] = [], lines: string[] = []) =>
      sim([['p', 'Pulse', clock(1, 0.5)], ['z', 'Counter', p], ...extra], ['p→z', ...lines], ['z'], 9.99).get('z');
    expect(c({}).at(-1)).toBe(10);
    expect(c({ Richtung: 1, Startwert: 3 }).at(-1)).toBe(-7);
    expect(c({ Modulo: 4 }).at(-1)).toBe(2);
    const reset = c({ Reset: 1 }, [['r', 'Step', { Zeit: 6, Endwert: 1 }], ['r0', 'Step', { Zeit: 6.2, Endwert: -1 }], ['rs', 'Sum', { Vorzeichen2: 1 }]], ['r→rs', 'r0→rs:1', 'rs→z:1']);
    expect(reset.at(-1)).toBe(4); // Flanken bei 6,5 … 9,5 nach dem Rücksetzen bei 6
  });

  it('Wahrheitstabelle: XOR aus der Tabelle, falsche Länge mit Meldung', () => {
    const r = sim([['a', 'Pulse', clock(2, 0)], ['b', 'Pulse', clock(3, 0.5)], ['x', 'TruthTable', { Eingaenge: 2, Tabelle: [0, 1, 1, 0] }]],
      ['a→x', 'b→x:1'], ['a', 'b', 'x'], 6);
    const [A, B, X] = ['a', 'b', 'x'].map(r.get);
    X.forEach((v, i) => expect(v).toBe(on(A[i]) !== on(B[i]) ? 1 : 0));
    expect(() => sim([['a', 'Constant'], ['x', 'TruthTable', { Eingaenge: 1, Tabelle: [0, 1, 1] }]], ['a→x'], ['x'], 1))
      .toThrow(/Tabelle braucht 2 Werte/);
  });

  it('Abtast-/Halteglied: Track & Hold und Abtasten bei der Flanke', () => {
    for (const Modus of [0, 1]) {
      const r = sim([['s', 'Sine', { Amplitude: 2, Frequenz_Hz: 0.3 }], ['c', 'Pulse', clock(1.3, 0.2, 40)], ['h', 'SampleHold', { Modus, Anfangswert: 7 }]],
        ['s→h', 'c→h:1'], ['s', 'c', 'h'], 8);
      const [S, C, H] = ['s', 'c', 'h'].map(r.get);
      let held = 7;
      for (let i = 0; i < H.length; i++) {
        const take = Modus === 1 ? i > 0 && !on(C[i - 1]) && on(C[i]) : on(C[i]);
        if (take) held = S[i];
        expect(H[i], `Modus ${Modus}, t = ${r.t[i]}`).toBe(held);
      }
    }
  });
});

describe('Statistik und Extremwert', () => {
  it('Sinus über ganze Perioden: Mittelwert 0, Effektivwert und Standardabweichung 1/√2, Varianz 1/2', () => {
    const blocks: [string, string, P?][] = [['s', 'Sine', { Amplitude: 1, Frequenz_Hz: 1 }],
      ...[0, 1, 2, 3].map(f => [`st${f}`, 'Statistics', { Funktion: f }] as [string, string, P])];
    const r = sim(blocks, [0, 1, 2, 3].map(f => `s→st${f}`), ['st0', 'st1', 'st2', 'st3'], 10, 0.001);
    expect(r.get('st0').at(-1)).toBeCloseTo(0, 6);
    expect(r.get('st1').at(-1)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(r.get('st2').at(-1)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(r.get('st3').at(-1)).toBeCloseTo(0.5, 6);
    // Rampe y = t: Mittelwert t/2
    const ramp = sim([['c', 'Clock'], ['m', 'Statistics']], ['c→m'], ['m'], 4);
    expect(worst(ramp.t, ramp.get('m'), s => s / 2)).toBeLessThan(1e-9);
  });

  it('Extremwert: Maximum, Minimum, Spitze-Spitze, Rücksetzen', () => {
    const r = sim([['s', 'Sine', { Amplitude: 1, Frequenz_Hz: 0.5, Offset: 0.5 }], ['mx', 'Extremum'], ['mn', 'Extremum', { Funktion: 1 }], ['pp', 'Extremum', { Funktion: 2 }]],
      ['s→mx', 's→mn', 's→pp'], ['mx', 'mn', 'pp'], 4, 0.001);
    expect(r.get('mx').at(-1)).toBeCloseTo(1.5, 6);
    expect(r.get('mn').at(-1)).toBeCloseTo(-0.5, 6);
    expect(r.get('pp').at(-1)).toBeCloseTo(2, 6);
    expect(r.get('mx')[500]).toBeCloseTo(0.5 + Math.sin(Math.PI * 0.5), 9); // bis t = 0,5 steigt der Sinus noch
    const reset = sim([['c', 'Clock'], ['g', 'Gain', { K: -1 }], ['r', 'Step', { Zeit: 3, Endwert: 1 }], ['mx', 'Extremum', { Reset: 1 }]],
      ['c→g', 'g→mx', 'r→mx:1'], ['mx'], 4);
    expect(reset.get('mx').at(-1)).toBeCloseTo(-4, 9); // seit dem Rücksetzen (Pegel bleibt an): immer der aktuelle Wert
  });
});
