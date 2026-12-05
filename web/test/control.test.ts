// Blöcke im Diagramm gegen die Control-Toolbox-Funktionen der Skript-API (step, lsim, feedback, c2d, stepinfo).
// Die Sollwerte schreibt dotnet/MatPerfekt.Tests/MatlabDocTests2.cs nach fixtures/control.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Model } from '../src/engine/model';
import { Simulator } from '../src/engine/simulator';

interface Case { name: string; step: number; y: number[] }
const ref = JSON.parse(readFileSync(join(__dirname, 'fixtures/control.json'), 'utf8')) as
  { cases: Case[]; pidStepInfo: { overshoot: number; peakTime: number } };

const block = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 0, params });
const line = (from: string, to: string, port = 0) => ({ from: { block: from, port: 0 }, to: { block: to, port } });
const PT2 = { K: 1.5, D: 0.3, w0: 4 };

/** Eingang (Sprung bei 0 oder Sinus) → Strecke → To Workspace */
function chain(type: string, params: object, input: 'step' | 'sine' = 'step'): Pick<Model, 'blocks' | 'lines'> {
  const u = input === 'step' ? block('u', 'Step', { Zeit: 0, Endwert: 1, Anfangswert: 0 }) : block('u', 'Sine', { Amplitude: 1, Frequenz_Hz: 0.5 });
  return { blocks: [u, block('g', type, params), block('y', 'ToWorkspace', { Variable: 'y' })], lines: [line('u', 'g'), line('g', 'y')] };
}

const diagrams: Record<string, Pick<Model, 'blocks' | 'lines'>> = {
  TransferFcn: chain('TransferFcn', { Zaehler: [2, 5, 1], Nenner: [1, 2, 3] }),
  PT1: chain('PT1', { K: 2, T: 0.5 }),
  PT2: chain('PT2', PT2),
  PT1T2: chain('PT1T2', { K: 1, T1: 0.8, T2: 0.3 }),
  DT1: chain('DT1', { K: 0.7, T: 0.2 }),
  Integrator: chain('Integrator', {}),
  'lsim PT2': chain('PT2', PT2, 'sine'),
  'PID-Regelkreis': {
    blocks: [block('w', 'Step', { Zeit: 0, Endwert: 1, Anfangswert: 0 }), block('e', 'Sum', { Vorzeichen2: -1 }),
      block('c', 'PID', { Kp: 2, Ki: 1.5, Kd: 0.3, N: 20 }), block('g', 'PT2', PT2), block('y', 'ToWorkspace', { Variable: 'y' })],
    lines: [line('w', 'e'), line('g', 'e', 1), line('e', 'c'), line('c', 'g'), line('g', 'y')],
  },
  'Diskreter Integrator': chain('DiscreteIntegrator', { K: 1, Abtastzeit: 0.1 }),
};

const simulate = (name: string, c: Case) =>
  new Simulator({ ...diagrams[name], stopTime: c.step * (c.y.length - 1), step: c.step } as Model).run().recorded.get('y')!;

describe('Blöcke wie step und lsim', () => {
  it.each(ref.cases.map(c => [c.name, c] as const))('%s', (name, c) => {
    expect(diagrams[name], `kein Diagramm für ${name}`).toBeDefined();
    const y = simulate(name, c), size = Math.max(...c.y.map(Math.abs));
    expect(y.length).toBe(c.y.length);
    const worst = Math.max(...c.y.map((v, k) => Math.abs(v - y[k])));
    // Im Regelkreis liegt der Filterpol des D-Anteils bei 20/s: RK4 mit 0,01 s rechnet dort auf etwa 1e-6 genau
    expect(worst / size, `größte Abweichung ${worst}`).toBeLessThan(name === 'PID-Regelkreis' ? 1e-5 : 1e-6);
  });

  it('PID-Regelkreis: Überschwingen und Spitzenzeit wie stepinfo', () => {
    const c = ref.cases.find(c => c.name === 'PID-Regelkreis')!, y = simulate(c.name, c);
    const peak = Math.max(...y), final = 1;   // stepinfo bezieht sich auf dcgain, der I-Anteil ist nach 8 s noch nicht ganz eingeschwungen
    expect(100 * (peak - final) / final).toBeCloseTo(ref.pidStepInfo.overshoot, 1);
    expect(Math.abs(y.indexOf(peak) * c.step - ref.pidStepInfo.peakTime)).toBeLessThanOrEqual(c.step);
  });
});
