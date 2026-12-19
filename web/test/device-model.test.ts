// Rechnet der Interpreter der Firmware (C) wie der Simulator? Den C-Compiler sucht host-cc.ts (cc, MT_CC oder emcc aus .NET).
import { exampleModels } from './example-models';
import { boardOf } from '../src/engine/boards';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hostCc } from './host-cc';
import { beforeAll, describe, expect, it } from 'vitest';
import { deviceModel } from '../src/engine/device-model';
import { ioPins } from '../src/engine/io';
import { isFiab } from '../src/engine/fiab';
import { DeviceRun, loadPercent } from '../src/engine/device-run';
import { library, replaceBlocks } from '../src/engine/library';
import type { Model } from '../src/engine/model';
import { Graph } from '../src/engine/simulator';
import { compileCSharp } from '../src/csharp/dotnet';
import { Simulator } from './core';
import { flatten } from '../src/engine/submodel';
import { parse } from '../src/model-io';

const fw = resolve(__dirname, '../../firmware');
let exe = '';
beforeAll(() => {
  exe = hostCc().build(join(mkdtempSync(join(tmpdir(), 'mp-')), 'model'), ['-std=gnu11', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(fw, 'common'),
    join(fw, 'test/model_harness.c'), join(fw, 'common/mp_model.c'), join(fw, 'common/mp_vm.c'), '-lm']);
}, 120000);

const runImage = (image: Uint8Array, steps: number) =>
  hostCc().run(exe, [String(steps)], Buffer.from(image)).toString().trimEnd();
/** Liefert je Schritt die Werte der Blöcke "To Workspace". */
const runC = (m: Model, steps: number) => runImage(deviceModel(m).image, steps).split('\n').map(l => l.trim().split(' ').map(Number));

/** Jeder Block mit Ausgang bekommt einen "To Workspace". */
function withRecorders(m: Model): Model {
  const blocks = [...m.blocks], lines = [...m.lines];
  for (const n of new Graph(m).nodes) if (n.no) {
    blocks.push({ id: 'R' + blocks.length, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: n.id } });
    lines.push({ from: { block: n.id, port: 0 }, to: { block: blocks.at(-1)!.id, port: 0 } });
  }
  return { ...m, blocks, lines };
}

function compare(m: Model, tolerance = 2e-3, csharp?: string) {
  const model = withRecorders(m), steps = Math.round(m.stopTime / m.step), c = runC(model, steps), sim = new Simulator(model, { csharp }).run();
  expect(c.length).toBe(steps + 1);
  deviceModel(model).recorders.forEach((id, i) => {
    const y = sim.recorded.get(id)!, size = Math.max(1e-3, ...y.map(Math.abs));
    const worst = Math.max(...y.map((v, k) => Math.abs(v - c[k][i]))) / size;
    expect(worst, `${model.blocks.find(b => b.id === id)!.params.Variable}: größte Abweichung`).toBeLessThan(tolerance);
  });
}

const block = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 0, params });
const line = (from: string, to: string, port = 0) => ({ from: { block: from, port: 0 }, to: { block: to, port } });

/** BORIS-Blöcke der zweiten Runde (BorisBlocks.cs) gibt es noch nicht in der Firmware */
const SIM_ONLY_BORIS = ['LeadLag', 'Allpass', 'AsymPT1', 'IndustrialPID', 'RSFlipFlop', 'DFlipFlop', 'JKFlipFlop', 'Monoflop', 'TON', 'TOF', 'TP', 'EdgeDetect', 'CTU', 'CTD', 'CTUD', 'Counter', 'TruthTable', 'SampleHold', 'Statistics', 'Extremum'];

describe('Modell auf dem Gerät', () => {
  it('rechnet jeden Block wie der Simulator, mit jedem Solver', () => {
    // Alle Blöcke hängen an Quellen mit verschiedenen Signalen
    const skip = new Set(['Scope', 'ToWorkspace', 'CharacteristicSweep', 'DigitalOut', 'PwmOut', 'DigitalIn', 'AnalogIn', 'EncoderIn', 'PulseIn', 'I2cSensor', 'Ds18b20', 'PowerMeter', 'Submodel', 'Mux', 'Demux', 'RecursiveArx', 'KalmanFilter', 'Luenberger', 'Mpc', 'CsFunction', 'StateChart', 'FuzzyLogic', 'CanReceive', 'CanSend', 'CanopenPdoReceive', 'CanopenPdoSend', 'CanopenSdoRead', 'ObdPidRead', 'TriggerStop', 'StopSimulation', 'Terminator', 'Goto', 'From',
      ...SIM_ONLY_BORIS]); // Trigger Stop: eigener Test // Vektoren, MPC, C#-Funktion: nicht auf dem Gerät
    const all = library.filter(t => !skip.has(t.type) && !t.type.startsWith('cs:') && !t.physical && !isFiab(t.type)); // Physik: nur Simulation, Factory in a Box: nur Echtzeit
    expect(all.length).toBeGreaterThan(25);
    for (const solver of ['rk4', 'heun', 'euler'] as const) for (let part = 0; part < all.length; part += 14) {
      const blocks = [block('a', 'Sine', { Frequenz_Hz: 0.7 }), block('b', 'Pulse', { Periode: 0.9 }), block('c', 'Sine', { Frequenz_Hz: 0.3, Offset: 2 })], lines: Model['lines'] = [];
      for (const t of all.slice(part, part + 14)) {
        const id = 'x' + t.type;
        blocks.push(block(id, t.type, t.type === 'TransferFcn' ? { Zaehler: [1, 3, 2], Nenner: [2, 3, 5] } : t.type === 'TransportDelay' ? { Totzeit: 0.123 } : t.type === 'AdcSampling' ? { Min: -0.8, Max: 0.8, Bits: 14 } : {}));
        // Division: Nenner ohne Nullstelle
        for (let i = 0; i < 3; i++) lines.push(line(i === 1 ? (t.type === 'Divide' ? 'c' : 'b') : 'a', id, i));
      }
      compare({ blocks, lines, stopTime: 3, step: 0.005, solver });
    }
  }, 120000);

  it('rechnet Regelkreise wie der Simulator', () => {
    compare({ stopTime: 10, step: 0.01, blocks: [block('w', 'Step'), block('e', 'Sum'), block('r', 'PID', { Kd: 0.2 }), block('b', 'Saturation', { Min: -3, Max: 3 }), block('g', 'TransferFcn'), block('z', 'UnitDelay', { Abtastzeit: 0.05 }), block('t', 'TransportDelay', { Totzeit: 0.1 })],
      lines: [line('w', 'e'), line('t', 'e', 1), line('e', 'r'), line('r', 'b'), line('b', 'g'), line('g', 'z'), line('z', 't')] });
  }, 60000);

  it('rechnet den diskreten PID-Regler wie der Simulator: Methoden, 2-DOF, Anti-Windup', () => {
    const variants = [{ Kd: 0.3 }, { Methode: 1, Kd: 0.5, N: 20 }, { Methode: 2, Kd: 0.5, Begrenzung: 1, u_min: -1, u_max: 1.2 },
      { Eingang: 1, b: 0.6, c: 0.2, Kd: 0.4, Begrenzung: 1, u_min: 0, u_max: 1.5, AntiWindup: 2, Kb: 2 }, { Eingang: 1, Begrenzung: 1, u_min: 0, u_max: 1.3, AntiWindup: 0 }];
    for (const params of variants) {
      const two = params.Eingang === 1, blocks = [block('w', 'Step', { Endwert: 1 }), block('r', 'DiscretePID', { Kp: 1.5, Ki: 2, Abtastzeit: 0.05, ...params }), block('g', 'PT1', { T: 0.8 })];
      const lines = two ? [line('w', 'r'), line('g', 'r', 1), line('r', 'g')] : [line('w', 'e'), line('g', 'e', 1), line('e', 'r'), line('r', 'g')];
      if (!two) blocks.push(block('e', 'Sum'));
      compare({ stopTime: 6, step: 0.01, blocks, lines });
    }
  }, 60000);

  it('rechnet den kontinuierlichen PID mit zwei Freiheitsgraden wie der Simulator', () => {
    for (const [type, params] of [['PID', { Kd: 0.4, b: 0.6, c: 0.3 }], ['PIDT1', { Struktur: 1, Tn: 1.5, Tv: 0.3, b: 0.8, AntiWindup: 3 }], ['PID', { b: 0.5, AntiWindup: 2, u_min: 0, u_max: 1.4 }]] as const)
      compare({ stopTime: 6, step: 0.01, blocks: [block('w', 'Step', { Endwert: 1 }), block('r', type, { Eingang: 1, ...params }), block('g', 'PT1', { T: 0.8 })],
        lines: [line('w', 'r'), line('g', 'r', 1), line('r', 'g')] });
  }, 60000);

  it('rechnet jede Kennlinie wie der Simulator', () => {
    for (const Interpolation of [0, 1, 2]) for (const Extrapolation of [0, 1]) compare({ stopTime: 4, step: 0.01,
      blocks: [block('s', 'Sine', { Amplitude: 3, Frequenz_Hz: 0.4 }), block('k', 'Lookup', { X: [-2, -0.5, 0.1, 1, 2.5], Y: [1, -1, 0.5, 2, 1.5], Interpolation, Extrapolation })],
      lines: [line('s', 'k')] }, 1e-4);
  }, 60000);

  it('rechnet PTn-Glieder wie der Simulator', () => {
    for (const solver of ['rk4', 'euler'] as const) for (const params of [{ K: 2, T_E: 0.3, T_B: 1.7 }, { K: 1, T_E: 0.9, T_B: 1.2 }, { Eingabe: 1, n: 5, T: 0.2, Totzeit: 0 }, { Eingabe: 1, n: 1, T: 0.4, Totzeit: 0.25 }])
      compare({ stopTime: 6, step: 0.01, solver, blocks: [block('p', 'Pulse', { Periode: 3 }), block('g', 'PTn', params)], lines: [line('p', 'g')] });
  }, 60000);

  it('rechnet den begrenzten Integrator wie der Simulator', () => {
    for (const solver of ['rk4', 'heun', 'euler'] as const)
      compare({ stopTime: 8, step: 0.01, solver, blocks: [block('s', 'Sine', { Amplitude: 2, Frequenz_Hz: 0.3 }), block('i', 'IntegratorLimited', { Startwert: 0.2, Min: -0.5, Max: 1 })], lines: [line('s', 'i')] });
  }, 60000);

  it('PID mit großem N bleibt bei grober Schrittweite stabil, mit und ohne D-Anteil', () => {
    // Früher: Filterzustand mit Eigenwert −N, h·N = 5 → RK4 divergiert (Beispiel fuellstand)
    for (const D_aktiv of [0, 1]) for (const solver of ['rk4', 'euler'] as const)
      compare({ stopTime: 40, step: 0.05, solver, blocks: [block('w', 'Step'), block('e', 'Sum'), block('r', 'PID', { Struktur: 1, Kp: 2, Tn: 5, Tv: 0.5, N: 100, D_aktiv }), block('g', 'PT1', { T: 3 })],
        lines: [line('w', 'e'), line('g', 'e', 1), line('e', 'r'), line('r', 'g')] });
  }, 60000);

  it('rechnet die Strecken PT1T2 und PT2 wie der Simulator', () => {
    for (const [type, params] of [['PT1T2', { K: 2, T1: 0.8, T2: 0.15 }], ['PT2', { K: 1.5, D: 0.2, w0: 4 }], ['PT2', { K: 1, D: 2, w0: 1 }]] as const)
      compare({ stopTime: 8, step: 0.01, blocks: [block('p', 'Pulse', { Periode: 4 }), block('g', type, params)], lines: [line('p', 'g')] });
  }, 60000);

  it('rechnet Dreipunktglied und Vorlast wie der Simulator', () => {
    // Schwellen nicht genau auf Abtastwerte des Sinus legen (float gegen double)
    for (const [type, params] of [['ThreePoint', { Ansprechwert: 0.53, Hysterese: 0.21, Wert: 2 }], ['Preload', { Vorlast: 0.3 }]] as const)
      compare({ stopTime: 4, step: 0.01, blocks: [block('s', 'Sine', { Frequenz_Hz: 0.7, Phase_rad: 0.1 }), block('g', type, params)], lines: [line('s', 'g')] });
  }, 60000);

  it('rechnet Stellglieder und Vergleichsglied wie der Simulator', () => {
    for (const solver of ['rk4', 'euler'] as const)
      compare({ stopTime: 12, step: 0.01, solver, blocks: [block('s', 'Sine', { Amplitude: 2, Frequenz_Hz: 0.2, Phase_rad: 0.1 }), block('p', 'Pulse', { Periode: 3 }),
        block('v', 'Comparator'), block('d', 'ThreePoint', { Ansprechwert: 0.53, Hysterese: 0.21 }), block('m', 'ActuatorMotor', { Stellzeit: 2.5, Min: -1, Max: 1.5 }),
        block('a', 'ActuatorRate', { Stellzeit: 1.7, Min: -1, Max: 1, Startwert: 0.2 })],
        lines: [line('s', 'v'), line('p', 'v', 1), line('v', 'd'), line('d', 'm'), line('s', 'a')] });
  }, 60000);

  it('schickt die Werte der Anzeigen wie Signale', () => {
    const m = { stopTime: 2, step: 0.01, blocks: [block('s', 'Sine'), block('a', 'Display'), block('b', 'Bargraph'), block('l', 'Lamp'), block('g', 'PT1')],
      lines: [line('s', 'g'), line('g', 'a'), line('g', 'b'), line('s', 'l')] };
    expect(deviceModel(m).recorders).toEqual(['a', 'b', 'l']);
    compare(m);
  }, 60000);

  it('Schalter (Toggle): Ein oder Aus, auf dem Gerät im Lauf umschaltbar', () => {
    const m = (on: number): Model => ({ stopTime: 1, step: 0.01, blocks: [block('S', 'Toggle', { Startwert: on, Ein: 5, Aus: -2 }), block('w', 'ToWorkspace')], lines: [line('S', 'w')] });
    compare(m(1));
    compare(m(0));
    expect(deviceModel(m(1)).params).toEqual([expect.objectContaining({ name: 'S', value: 5, min: -2, max: 5 })]);
    // Umlegen schickt nur den neuen Ausgangswert, ohne neuen Start
    const sent: [number, number][] = [];
    const run = new DeviceRun(m(1), { connected: true, runModel: async () => {}, stopModel() {}, setParam: (id, v) => sent.push([id, v]) });
    expect(run.tune(m(0))).toBe(true);
    expect(sent).toEqual([[0, -2]]);
  }, 60000);
  it('Taskzeit: Rechenzeit je Schritt als Anteil der Schrittweite', () => {
    expect(loadPercent(42, 0.01)).toBe(0.4);
    expect(loadPercent(450, 0.001)).toBe(45);
    const run = new DeviceRun({ stopTime: 10, step: 0.001, blocks: [block('k', 'Constant')], lines: [] }, { connected: true, runModel: async () => {}, stopModel() {}, setParam() {} });
    for (const us of [120, 610, 90]) run.onState(true, 100, us, '');
    expect(run.status).toContain('90 µs Rechenzeit je Schritt (höchstens 610 µs, 61 % der Schrittweite)');
  });
  it('rechnet Submodelle wie der Simulator (aufgelöst)', () => {
    const strecke = { blocks: [block('u', 'SubIn', { Nummer: 1 }), block('g', 'TransferFcn'), block('y', 'SubOut', { Nummer: 1 })], lines: [line('u', 'g'), line('g', 'y')] };
    compare(flatten({ stopTime: 5, step: 0.01, blocks: [block('w', 'Step'), block('e', 'Sum'), block('r', 'PID'), { ...block('Strecke', 'Submodel'), sub: strecke }],
      lines: [line('w', 'e'), line('Strecke', 'e', 1), line('e', 'r'), line('r', 'Strecke')] }));
  }, 60000);

  it('rechnet jede Variante des PID-Reglers wie der Simulator', () => {
    for (const type of ['PID', 'PIDT1']) for (const Struktur of [0, 1]) for (const AntiWindup of [0, 1, 2, 3]) compare({ stopTime: 12, step: 0.01,
      blocks: [block('w', 'Pulse', { Periode: 6 }), block('e', 'Sum'), block('r', type, { Struktur, AntiWindup, T1: 0.05, Kp: 3, Ki: 2, Kd: 0.1, Tn: 1.5, Tv: 0.03, N: 30, I_min: -0.2, I_max: 0.8, u_min: -0.5, u_max: 1.2 }), block('b', 'Saturation', { Min: -0.5, Max: 1.2 }), block('g', 'TransferFcn')],
      lines: [line('w', 'e'), line('g', 'e', 1), line('e', 'r'), line('r', 'b'), line('b', 'g')] }, 0.01);
  }, 60000);

  it('bedient die Pins', () => {
    const m: Model = { stopTime: 1, step: 0.001, lines: [line('ein', 'k'), line('k', 'aus'), line('d', 's')], blocks: [block('d', 'DigitalIn', { Pin: 2 }), block('ein', 'AnalogIn', { Pin: 1 }), block('k', 'Gain', { K: 2.5 }), block('aus', 'PwmOut', { Pin: 5 }), block('s', 'ToWorkspace')] };
    expect(runC(m, 2)).toEqual([[1000, 2500], [1000, 2500], [1000, 2500]]);
  }, 60000);

  it('liest den Inkrementalgeber über zwei Pins (A und B) und rechnet in Einheiten um', () => {
    // Der Testaufbau liefert an jedem Eingang 1000: Zählerstand 1000 · Faktor 0,25 = 250
    const m: Model = { stopTime: 1, step: 0.001, lines: [line('e', 's')], blocks: [block('e', 'EncoderIn', { PinA: 4, PinB: 5, Faktor: 0.25 }), block('s', 'ToWorkspace')] };
    expect(runC(m, 2)).toEqual([[250], [250], [250]]);
    expect(ioPins(m.blocks).map(p => [p.pin, p.mode])).toEqual([[4, 10], [5, 11]]);
  }, 60000);

  it('steuert die RGB-LED: Eingänge R, G, B je 0 bis 255, begrenzt und gerundet', () => {
    const m: Model = { stopTime: 1, step: 0.001, blocks: [block('r', 'Constant', { Wert: 300 }), block('g', 'Constant', { Wert: 127.6 }), block('b', 'Constant', { Wert: -5 }), block('L', 'RgbLed')],
      lines: [line('r', 'L'), line('g', 'L', 1), line('b', 'L', 2)] };
    expect(runC(m, 1)).toEqual([[255, 128, 0], [255, 128, 0]]);
    expect(new Simulator(m).run().recorded.get('L')!.at(-1)).toBe(255 * 65536 + 128 * 256);
    expect(deviceModel(m).recorders).toEqual([]); // leuchtet auf dem Gerät, schickt kein Signal
  }, 60000);

  it('Trigger: dieselben Flanken wie der Simulator, das Gerät schickt sie als Signal', () => {
    const m: Model = { stopTime: 3, step: 0.005, blocks: [block('s', 'Sine', { Frequenz_Hz: 0.7 }), block('a', 'TriggerStart', { Flanke: 0, Schwelle: 0.3, Hysterese: 0.2, Vorlauf: 0.1 }),
      block('b', 'TriggerStart', { Flanke: 1, Schwelle: -0.2 }), block('c', 'TriggerStop', { Flanke: 2, Schwelle: 0.8, Nachlauf: 5 })],
      lines: [line('s', 'a'), line('s', 'b'), line('s', 'c')] };
    expect(deviceModel(m).recorders).toEqual(['a', 'b', 'c']);
    compare(m, 1e-6);
  }, 60000);

  it('rechnet Zustandsraum, Nullstellen/Pole, diskrete Systeme und den Integrator mit Reset wie der Simulator', () => {
    const cases: [string, Record<string, unknown>][] = [
      ['StateSpace', { A: [0, 1, -4, -0.4], B: [0, 4], C: [1, 0.2], D: [0.1], Anfangszustand: [1, 0] }],
      ['ZeroPole', { Nullstellen: [-3], Pole: [-1, -0.5], Pole_Im: [0, 2], K: 1.5 }],
      ['DiscreteTransferFcn', { Zaehler: [1, 0.5], Nenner: [1, -0.3, 0.1], Abtastzeit: 0.05 }],
      ['DiscreteStateSpace', { A: [0.5, 0.1, 0, 0.9], B: [1, 0], C: [1, 1], D: [0.2], Anfangszustand: [0.3, -1], Abtastzeit: 0.04 }]];
    for (const solver of ['rk4', 'euler'] as const) for (const [type, params] of cases)
      compare({ stopTime: 6, step: 0.01, solver, blocks: [block('p', 'Pulse', { Periode: 2.3 }), block('g', type, params)], lines: [line('p', 'g')] });
    for (const Reset of [1, 2, 3, 4])
      compare({ stopTime: 5, step: 0.01, blocks: [block('s', 'Sine', { Frequenz_Hz: 0.4 }), block('p', 'Pulse', { Periode: 1.3, Verzoegerung: 0.31 }), block('i', 'Integrator', { Reset, Startwert: 0.5 })],
        lines: [line('s', 'i'), line('p', 'i', 1)] });
  }, 60000);

  it('Simulation beenden: auf dem Gerät dasselbe Signal wie im Simulator', () => {
    const m: Model = { stopTime: 3, step: 0.01, blocks: [block('s', 'Pulse', { Periode: 4, Verzoegerung: 1.234 }), block('e', 'StopSimulation'), block('t', 'Terminator')], lines: [line('s', 'e'), line('s', 't')] };
    expect(deviceModel(m).recorders).toEqual(['e']);
    expect(new Simulator(m).run().t.at(-1)).toBeCloseTo(1.24, 9);
    compare(m, 1e-6);
  }, 60000);

  it('meldet instabile Modelle', () => {
    const m: Model = { stopTime: 1, step: 0.1, solver: 'euler', blocks: [block('i', 'Integrator', { Startwert: 1 }), block('k', 'Gain', { K: 1e30 })], lines: [line('i', 'k'), line('k', 'i')] };
    expect(runImage(deviceModel(m).image, 10)).toContain('instabil');
  });

  it('nimmt die Beispielmodelle an', () => {
    let ok = 0;
    for (const [f, m] of Object.entries(exampleModels())) {
      if (!boardOf(m.board).models) continue;   // Arduino Mega: Modelle nur im Browser
      let image;
      try { image = deviceModel(m, boardOf(m.board).caps).image; } catch (e) { expect((e as Error).message).toMatch(/C#-Blöcke|Schrittweite|nicht auf dem Gerät/); continue; }
      expect(runImage(image, 5), f).not.toContain('Fehler');
      ok++;
    }
    expect(ok).toBeGreaterThan(2);
  });

  it('rechnet eigene C#-Blöcke wie der Simulator', async () => {
    // Dieselben Blöcke wie in DeviceCodeTests.cs: im Kern als C#, auf dem Gerät als Bytecode
    const { types } = await compileCSharp(CS_BLOCKS);
    replaceBlocks('cs:', types);
    try {
      for (const solver of ['rk4', 'euler'] as const) compare({ stopTime: 4, step: 0.01, solver,
        blocks: [block('d', 'cs:Dreieck', { Periode: 0.9 }), block('s', 'cs:Saettigung', { Min: -1.5, Max: 0.8 }), block('g', 'cs:Pt2', { D: 0.5, W0: 3 }), block('k', 'Gain', { K: 2 })],
        lines: [line('d', 's'), line('s', 'g'), line('g', 'k')] }, 2e-3, CS_BLOCKS);
    } finally { replaceBlocks('cs:', []); }
  });

  it('Parameter als Eingang: das Gerät nimmt den Wert vom Signal wie der Simulator, Tune lässt ihn aus', async () => {
    // Verstärkung K von einer Rampe, PT1 K von einem Puls, Sättigung Max von einem Sinus; eigener C#-Block mit Max als Eingang
    const ported = (id: string, type: string, params: object, ports: string[]) => ({ ...block(id, type, params), ports });
    const m: Model = { stopTime: 3, step: 0.01, blocks: [block('a', 'Sine', { Frequenz_Hz: 0.7 }), block('r', 'Ramp', { Steigung: 0.5 }), block('p', 'Pulse', { Periode: 0.9 }),
      block('c', 'Sine', { Frequenz_Hz: 0.3, Amplitude: 0.5, Offset: 0.6 }),
      ported('g', 'Gain', { K: 9 }, ['K']), ported('t', 'PT1', { T: 0.2 }, ['K']), ported('s', 'Saturation', { Min: -0.5 }, ['Max'])],
    lines: [line('a', 'g'), line('r', 'g', 1), line('a', 't'), line('p', 't', 1), line('a', 's'), line('c', 's', 1)] };
    for (const solver of ['rk4', 'euler'] as const) compare({ ...m, solver });
    const { params } = deviceModel(withRecorders(m));
    expect(params.map(q => q.name).filter(n => /^[gts]./.test(n))).toEqual(['t.T', 's.Min']);
    // ohne herausgeführte Parameter bleibt das Bild wie bisher (ältere Firmware nimmt es an)
    const plain = deviceModel({ ...m, blocks: m.blocks.map(b => ({ ...b, ports: undefined })), lines: m.lines.filter(l => l.to.port === 0) }).image;
    expect(deviceModel({ ...m, blocks: m.blocks.map(b => ({ ...b, ports: [] })), lines: m.lines.filter(l => l.to.port === 0) }).image).toEqual(plain);
    const { types } = await compileCSharp(CS_BLOCKS);
    replaceBlocks('cs:', types);
    try {
      compare({ stopTime: 3, step: 0.01, blocks: [block('d', 'cs:Dreieck', { Periode: 0.9 }), ported('s', 'cs:Saettigung', { Min: -1.5 }, ['Max']), block('c', 'Sine', { Frequenz_Hz: 0.3, Offset: 0.6 })],
        lines: [line('d', 's'), line('c', 's', 1)] }, 2e-3, CS_BLOCKS);
    } finally { replaceBlocks('cs:', []); }
  });

  it('Sensoren an I2C und 1-Wire: je Wert ein Block, Abschnitt mit den Sensoren am Ende des Bilds', () => {
    const m: Model = { stopTime: 0.05, step: 0.01, solver: 'euler', board: 'stm32g431-mini', blocks: [
      block('IMU', 'I2cSensor', { Chip: 8, Bus: 0, Adresse: 0 }), block('Wetter', 'I2cSensor', { Chip: 3, Bus: 1, Adresse: 119 }),
      block('Fühler', 'Ds18b20', { Pin: 26, Nummer: 1 }), block('Fühler2', 'Ds18b20', { Pin: 26, Nummer: 1 }), block('K', 'Gain', { K: 2 }),
      block('az', 'ToWorkspace', { Variable: 'az' }), block('gx', 'ToWorkspace', { Variable: 'gx' }), block('p', 'ToWorkspace', { Variable: 'p' }),
      block('T', 'ToWorkspace', { Variable: 'T' }), block('T2', 'ToWorkspace', { Variable: 'T2' }), block('2az', 'ToWorkspace', { Variable: 'zweiaz' })],
    lines: [{ from: { block: 'IMU', port: 2 }, to: { block: 'az', port: 0 } }, { from: { block: 'IMU', port: 3 }, to: { block: 'gx', port: 0 } },
      { from: { block: 'Wetter', port: 1 }, to: { block: 'p', port: 0 } }, line('Fühler', 'T'), line('Fühler2', 'T2'),
      { from: { block: 'IMU', port: 2 }, to: { block: 'K', port: 0 } }, line('K', '2az')] };
    const d = deviceModel(m, boardOf('stm32g431-mini').caps), out = runImage(d.image, 2).split('\n');
    // zwei Blöcke für denselben DS18B20 teilen sich einen Sensor
    expect(out[0]).toBe('Sensoren 9:1:104:0 4:2:119:0 14:26:0:1');
    const row = out[1].trim().split(' ').map(Number), at = (v: string) => row[d.recorders.indexOf(v)];
    expect([at('az'), at('gx'), at('p'), at('T'), at('T2'), at('2az')]).toEqual([2.5, 3.5, 11.5, 20.5, 20.5, 5]);
    expect(() => deviceModel(m, boardOf('esp32s3').caps)).toThrow(/nur an den STM32G431/);
    expect(() => deviceModel(m, boardOf('stm32g431-weact').caps)).toThrow(/I2C2 \(Grove\) gibt es nur am HSOS MiniG431/);
  });

  it('lehnt ab, was nicht geht', () => {
    const one = (type: string, params = {}, step = 0.01): Model => ({ stopTime: 1, step, blocks: [block('b', type, params)], lines: [] });
    expect(() => deviceModel(one('Gain', {}, 0.003))).toThrow('Schrittweite');
    expect(() => deviceModel(one('cs:Filter'))).toThrow('C#');
    expect(() => deviceModel(one('Mux'))).toThrow('Vektorsignale');
    expect(() => deviceModel(one('constructor'))).toThrow();
    expect(() => deviceModel(one('PwmOut', { Pin: 20 }))).toThrow('Pin 20');
    expect(() => deviceModel(one('Gain', { K: 1e300 }))).toThrow('keine Zahl');
    expect(runImage(deviceModel(one('TransportDelay', { Totzeit: 1e9 })).image, 1)).toContain('Totzeit');
  });

  it('übersteht beschädigte Bilder', () => {
    const { image } = deviceModel(parse(readFileSync(resolve(__dirname, '../../examples/modelle/pid-regelkreis.mpm.json'), 'utf8')).model);
    for (let k = 0; k < image.length; k += 29) expect(runImage(image.slice(0, k), 1)).toContain('Fehler');
    let seed = 1;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let k = 0; k < 60; k++) { const bad = image.slice(); for (let i = 0; i < 3; i++) bad[rnd(bad.length)] = rnd(256); runImage(bad, 3); } // darf nicht abstürzen
  }, 120000);
});

const CS_BLOCKS = `
[Block("Sättigung")]
public sealed class Saettigung : Block
{
    [Input]  public double U;
    [Output] public double Y;
    [Param(Tunable = true)] public double Min = -0.4;
    [Param(Tunable = true)] public double Max = 0.3;
    public override void Output(double t) => Y = Clamp(U, Min, Max);
}

[Block("PT2", DirectFeedthrough = false)]
public sealed class Pt2 : Block
{
    [Input]  public double U;
    [Output] public double Y;
    [State] public double X1, X2;
    [Derivative] public double DX1, DX2;
    [Param(Tunable = true)] public double K = 1, D = 0.3, W0 = 2;
    public override void Output(double t) => Y = X1;
    public override void Derivative(double t)
    {
        DX1 = X2;
        DX2 = W0 * W0 * (K * U - X1) - 2 * D * W0 * X2;
    }
}

[Block("Dreieck", DirectFeedthrough = false)]
public sealed class Dreieck : Block
{
    [Output] public double Y;
    [Param] public double Periode = 0.37, Amplitude = 2;
    public override void Output(double t)
    {
        var p = t / Periode;
        p -= Math.Floor(p);
        Y = Amplitude * (p < 0.5 ? 4 * p - 1 : 3 - 4 * p);
    }
}
`;
