// Jeder Block der Bibliothek in einem kleinen Prüfmodell, mit allen Solvern und den wichtigen Parametervarianten,
// dazu die Beispielmodelle und typische Fehler, gerechnet im C#-Simulationskern. Aufgezeichnet mit dem früheren
// TypeScript-Simulator waren diese Läufe die Referenzen in test/fixtures/sim (dotnet/MatPerfekt.Tests/SimulationParityTests.cs).
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inputsOf, outputsOf, resolve, type ParamValue } from '../src/engine/block';
import { expressionsOf } from '../src/engine/expressions';
import { library } from '../src/engine/library';
import { SOLVERS, type BlockInstance, type Model, type Solver } from '../src/engine/model';
import { Simulator } from './core';
import { flatten } from '../src/engine/submodel';
import { parse } from '../src/model-io';

type Params = Record<string, ParamValue>;
const VARIANTS: Record<string, Params[]> = {
  PID: [{ Struktur: 1 }, { AntiWindup: 1, I_min: -0.2, I_max: 0.2 }, { AntiWindup: 2, u_min: -0.5, u_max: 0.5 }, { AntiWindup: 3 }, { I_aktiv: 0, D_aktiv: 0 }, { Eingang: 1, b: 0.5, c: 0.2, Kd: 0.3 }],
  PIDT1: [{ T1: 0 }, { Struktur: 1, Tn: 0.5 }, { Eingang: 1, Struktur: 1, b: 0.7 }],
  PTn: [{ Eingabe: 1, n: 3, T: 0.3, Totzeit: 0.2 }, { T_E: 0.3, T_B: 1.5 }, { Eingabe: 1, n: 0 }],
  Lookup: [{ X: [-1, 0, 0.5, 1], Y: [0, 1, 0.5, 2], Interpolation: 2, Extrapolation: 1 }, { X: [-1, 0, 1], Y: [1, 0, 1], Interpolation: 1 }, { X: [0, 0], Y: [1, 2] }],
  TransferFcn: [{ Zaehler: [1, 2], Nenner: [1, 3, 2] }, { Zaehler: [2, 1, 1], Nenner: [1, 3, 2] }, { Zaehler: [1], Nenner: [0] }, { Zaehler: [3], Nenner: [0, 2] }],
  TransportDelay: [{ Totzeit: 0 }, { Totzeit: 0.13, Anfangswert: 0.4 }],
  UnitDelay: [{ Abtastzeit: 0.05, Anfangswert: 1 }], DiscreteIntegrator: [{ Abtastzeit: 0.05, K: 2 }], ZOH: [{ Abtastzeit: 0.07 }],
  DiscretePID: [{ Eingang: 1, Kd: 0.5, b: 0.5, c: 0.3 }, { Methode: 1, Kd: 1, Begrenzung: 1, u_min: -0.5, u_max: 0.5 }, { Methode: 2, Begrenzung: 1, u_min: -0.5, u_max: 0.5, AntiWindup: 2 }, { Abtastzeit: 0 }],
  Noise: [{ Abtastzeit: 0.04, Startwert_Zufall: 7 }, { Startwert_Zufall: -3.7 }], AdcSampling: [{ Bits: 3, Abtastintervall: 0.04, Min: -1, Max: 1 }, { Bits: 2.5 }],
  Relay: [{ Ein_ab: 0.5, Aus_ab: -0.5 }], ThreePoint: [{ Ansprechwert: 0.3, Hysterese: 0.2 }],
  PT2: [{ D: 1.5, w0: 5 }, { w0: 0 }], PT1T2: [{ T2: 0 }], ActuatorRate: [{ Max: 0 }, { Stellzeit: 0.5, Min: -1, Max: 1 }], ActuatorMotor: [{ Min: -1, Max: 1, Stellzeit: 1 }],
  IntegratorLimited: [{ Min: -0.2, Max: 0.3, Startwert: 1 }], FromWorkspace: [{ Daten: [0, 0, 1, 1, 2, 0.5] }, { Daten: [0, 1, 2] }, { Daten: [0, 1, 0, 2] }],
  Scope: [{ Eingaenge: 3 }], Pulse: [{ Periode: 0.3, Breite_Prozent: 30, Verzoegerung: 0.1 }], RateLimiter: [{ Steigend: 0.5, Fallend: -2 }],
  RepeatingSequence: [{ Zeiten: [0, 0.3, 0.3, 0.7], Werte: [1, 0, 2, -1] }, { Zeiten: [1, 2], Werte: [0, 1] }], PwmGenerator: [{ Eingang: 1, Frequenz_Hz: 3 }],
  SignalEditor: [{ Zeiten: [0.2, 0.5, 0.5, 1.5], Werte: [1, 0, 2, -1], Interpolation: 1, Ende: 2 }, { Zeiten: [0, 0.7], Werte: [0, 1], Ende: 1 }, { Zeiten: [0], Werte: [3] }, { Zeiten: [1, 0], Werte: [0, 1] }],
  MinMax: [{ Funktion: 1, Eingaenge: 3 }], LogicalOperator: [{ Operator: 2, Eingaenge: 3 }, { Operator: 5 }], RelationalOperator: [{ Operator: 0 }, { Operator: 3 }],
  CompareToConstant: [{ Operator: 2, Konstante: 0.3 }], Quantizer: [{ Intervall: 0.3 }], Backlash: [{ Totgang: 0.4, Anfangswert: 1 }],
  ManualSwitch: [{ Stellung: 1 }], MultiportSwitch: [{ Eingaenge: 5, Zaehlung: 1 }],
  Integrator: [{ Reset: 1 }, { Reset: 3, Startwert: 2 }, { Reset: 4 }], ZeroPole: [{ Nullstellen: [-3], Pole: [-1, -0.5], Pole_Im: [0, 2] }, { Nullstellen: [1, 2], Pole: [-1] }],
  StateSpace: [{ A: [0, 1, -4, -0.4], B: [0, 4], C: [1, 0], D: [0], Anfangszustand: [1, 0] }, { A: [1, 2], B: [1] }],
  DiscreteTransferFcn: [{ Zaehler: [1, 0.5], Nenner: [1, -0.3, 0.1], Abtastzeit: 0.06 }, { Abtastzeit: 0 }], DiscreteStateSpace: [{ A: [0.5, 0.1, 0, 0.9], B: [1, 0], C: [1, 1], D: [0.2], Abtastzeit: 0.04 }],
  Allpass: [{ Ordnung: 1, T: 0.3, D: 0.5 }, { T: 0 }], LeadLag: [{ T1: 0.1, T2: 0.5, K: 2 }, { T2: 0 }], AsymPT1: [{ T_auf: 0.1, T_ab: 1, Anfangswert: 2 }],
  IndustrialPID: [{ Betriebsart: 1, Handwert: 20 }, { Tv: 0.5, T1: 0.05, Wirkungssinn: 1, u_min: -1, u_max: 1 }, { Tn: 0 }, { Tv: 1, T1: 0 }],
  RSFlipFlop: [{ Vorrang: 1, Startwert: 1 }], Monoflop: [{ Dauer: 0.13, Nachtriggerbar: 1 }], Counter: [{ Reset: 1, Richtung: 1, Modulo: 3 }],
  TruthTable: [{ Eingaenge: 3, Tabelle: [0, 1, 1, 0, 1, 0, 0, 1] }, { Eingaenge: 2, Tabelle: [1, 0] }], SampleHold: [{ Modus: 1, Anfangswert: 3 }],
  Statistics: [{ Funktion: 1 }, { Funktion: 2, Reset: 1 }, { Funktion: 3 }], Extremum: [{ Funktion: 1, Reset: 1 }, { Funktion: 2 }],
  CanReceive: [{ Zaehler_ausgeben: 1, Anfangswert: 7 }, { Botschaft: 'Gibtsnicht' }], CanSend: [{ Periode: 0.1 }, { Botschaft: '' }],
  StateChart: [{ Eingaenge: 2, Ausgaenge: 2, Zustand_ausgeben: 1, Diagramm: `var n = 0;
A:
  entry: y1 = u1; n = n + 1;
  during: y2 = n * u2;
B:
  entry: y1 = -1;
A -> B [u1 > 0.5]
B -> A [after(0.3)] { n = 0; }` }],
  FuzzyLogic: [{ Regler: `defuzz mom
input e [-1 1]
  N trapmf [-2 -2 -0.5 0]
  P trapmf [0 0.5 2 2]
output u [0 1]
  L trimf [0 0 1]
  H gaussmf [0.3 1]
if e is N then u is L
if e is not N then u is H (0.7)` }],
  VariableValue: [{ Startwert: 20 }], Toggle: [{ Startwert: 1, Ein: 5, Aus: -2 }], AnalogIn: [{ Testwert: 2000 }], DigitalIn: [{ Testwert: 1 }],
};
const SOURCES: [string, Params][] = [['Sine', { Amplitude: 1.5, Frequenz_Hz: 0.7 }], ['Step', { Zeit: 0.5, Endwert: 0.8 }], ['Ramp', { Steigung: -0.4, Startzeit: 0.2 }]];

/** Block mit Quellen an allen Eingängen und To Workspace an allen Ausgängen */
function harness(type: string, params: Params, solver: Solver): Model {
  const bt = library.find(b => b.type === type)!, r = resolve(bt, params), ni = inputsOf(bt, r), no = outputsOf(bt, r);
  const blocks: BlockInstance[] = [{ id: 'B', type, x: 0, y: 0, params }], lines: Model['lines'] = [];
  for (let i = 0; i < ni; i++) {
    const [t, p] = SOURCES[i % SOURCES.length];
    blocks.push({ id: `Q${i}`, type: t, x: 0, y: 0, params: p });
    lines.push({ from: { block: `Q${i}`, port: 0 }, to: { block: 'B', port: i } });
  }
  for (let o = 0; o < no; o++) {
    // Ein Vektor (Mux) geht auf ein Scope, To Workspace nimmt nur Skalare
    blocks.push(type === 'Mux' || (['RecursiveArx', 'KalmanFilter', 'Luenberger'].includes(type) && o === 0) ? { id: `W${o}`, type: 'Scope', x: 0, y: 0, params: { Eingaenge: 1 } } : { id: `W${o}`, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: `y${o}` } });
    lines.push({ from: { block: 'B', port: o }, to: { block: `W${o}`, port: 0 } });
  }
  return { stopTime: 2, step: 0.02, solver, blocks, lines };
}

const run = (m: Model, probe?: number) => { try { return new Simulator(m).run(probe); } catch (e) { return e as Error; } };

describe('Alle Blöcke im Prüfmodell', () => {
  for (const bt of library.filter(b => !b.type.startsWith('cs:') && !b.physical && b.type !== 'Submodel' && b.type !== 'Goto' && b.type !== 'From'))
    for (const params of [{}, ...(VARIANTS[bt.type] ?? [])])
      it(`${bt.type} ${JSON.stringify(params)}`, () => {
        for (const solver of Object.keys(SOLVERS) as Solver[]) {
          const r = run(harness(bt.type, params, solver));
          if (r instanceof Error) { expect(r.message).toMatch(/^B: /); continue; }
          // Trigger Stop beendet den Lauf mit der Flanke (Sinus kreuzt 0,5 bei etwa 0,1 s)
          const stops = bt.type === 'TriggerStop' || bt.type === 'StopSimulation', n = stops ? r.t.length : 101;
          if (stops) expect(n).toBeLessThan(101);
          expect(r.t.length).toBe(n);
          for (const y of r.recorded.values()) expect(y.length).toBe(n);
        }
      });
});

describe('Beispielmodelle', () => {
  const dir = resolvePath(__dirname, '../../examples/modelle');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.mpm.json'))) {
    const m = flatten(parse(readFileSync(join(dir, f), 'utf8')).model);
    // Ausdrücke mit Workspace-Variablen und eigene C#-Blöcke prüft der Browser-Test
    it.skipIf(expressionsOf(m).length > 0 || m.blocks.some(b => b.type.startsWith('cs:')))(f, () => {
      const r = run(m, 3);
      expect(r).not.toBeInstanceOf(Error);
    });
  }
});

describe('Fehler und Sonderfälle', () => {
  const m = (blocks: [string, string, Params?][], lines: [string, string, number?][], extra: Partial<Model> = {}): Model => ({
    stopTime: 1, step: 0.01, ...extra,
    blocks: blocks.map(([id, type, params = {}]) => ({ id, type, x: 0, y: 0, params })),
    lines: lines.map(([a, b, port = 0]) => ({ from: { block: a, port: 0 }, to: { block: b, port } })),
  });
  it('algebraische Schleife', () => expect(run(m([['A', 'Gain'], ['B', 'Gain']], [['A', 'B'], ['B', 'A']]))).toBeInstanceOf(Error));
  it('unbekannter Blocktyp', () => expect(run(m([['A', 'Gibtsnicht']], []))).toBeInstanceOf(Error));
  it('Stoppzeit 0', () => expect(run(m([['A', 'Clock']], [], { stopTime: 0 }))).toBeInstanceOf(Error));
  it('instabil: divergiert', () => expect(run(m([['I', 'Integrator', { Startwert: 1 }], ['K', 'Gain', { K: 1e6 }]], [['I', 'K'], ['K', 'I']], { stopTime: 5, step: 0.1 }))).toBeInstanceOf(Error));
  it('Werte aller Blöcke in einem Schritt', () => {
    const r = run(m([['S', 'Sine'], ['P', 'PT1'], ['K', 'Gain'], ['Sc', 'Scope']], [['S', 'P'], ['P', 'K'], ['K', 'Sc'], ['S', 'Sc', 2]]), 17);
    expect(r).not.toBeInstanceOf(Error);
  });
  it('Regelkreis mit Rückführung, Euler und Heun', () => {
    for (const solver of ['euler', 'heun', 'rk4'] as Solver[]) {
      const r = run(m([['W', 'Step', { Zeit: 0.1 }], ['E', 'Sum'], ['R', 'PID'], ['G', 'PT2'], ['T', 'TransportDelay', { Totzeit: 0.05 }], ['O', 'ToWorkspace']],
        [['W', 'E'], ['T', 'E', 1], ['E', 'R'], ['R', 'G'], ['G', 'T'], ['G', 'O']], { solver, stopTime: 3 }));
      expect(r).not.toBeInstanceOf(Error);
    }
  });
});
