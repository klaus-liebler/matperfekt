// Beispiel aus dem Praktikum (examples/modelle/praktikum-pid-pt1.mpm.json, Nachbau von Modell.slx): PID-Regler in
// Parallelform aus einzelnen Blöcken (Gain, Integrator, Derivative, Summe mit drei Eingängen) an einer PT1-Strecke,
// Parameter aus dem Workspace. Das Begleitskript examples/skripte/15-praktikum-pid-pt1.cs setzt die Werte, simuliert und
// vergleicht x mit der Rechnung Feedback(K_pr·(1 + 1/(T_n s) + T_v s)·K_ps/(T_s s + 1), 1).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { simulateIn } from '../src/engine/sim-core';
import { deviceModel } from '../src/engine/device-model';
import { byType } from '../src/engine/library';
import { inputsOf, resolve as resolveParams } from '../src/engine/block';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const root = resolve(import.meta.dirname, '../../examples');
const models: Record<string, Model> = Object.fromEntries(readdirSync(join(root, 'modelle')).filter(f => f.endsWith('.mpm.json'))
  .map(f => [`modelle/${f}`, parse(readFileSync(join(root, 'modelle', f), 'utf8')).model]));
const model = models['modelle/praktikum-pid-pt1.mpm.json'];
const script = readFileSync(join(root, 'skripte/15-praktikum-pid-pt1.cs'), 'utf8');
const evaluate = await syncEvaluator();

async function run(source: string) {
  const printed: string[] = [];
  const io: HostIO = { simulate: m => simulateIn(dn, m), evaluate, print: s => printed.push(s), show: () => {}, current: () => model, models };
  const r = await runCSharpScript(source, createScriptHost(io).host);
  const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => d.message);
  return { ok: r.success, error: r.error ?? errors.join('; '), printed };
}

describe('Praktikum: PID an PT1 (Modell.slx)', () => {
  it('Aufbau wie in Simulink: einzelne Blöcke, Summe mit drei Eingängen, Signale w und x, ode45 bis 5 s', () => {
    const types = Object.fromEntries(model.blocks.map(b => [b.id, b.type]));
    expect(types).toEqual({ Step: 'Step', Sum: 'Sum', Gain: 'Gain', Gain1: 'Gain', Integrator: 'Integrator', Gain2: 'Gain', Derivative: 'Derivative',
      Add: 'Sum', 'Transfer Fcn': 'TransferFcn', Scope: 'Scope', 'To Workspace': 'ToWorkspace' });
    const add = model.blocks.find(b => b.id === 'Add')!;
    expect(inputsOf(byType.get('Sum')!, resolveParams(byType.get('Sum')!, add.params))).toBe(3);
    expect(new Set(model.lines.flatMap(l => (l.name ? [`${l.from.block}:${l.name}`] : [])))).toEqual(new Set(['Step:w', 'Transfer Fcn:x']));
    expect([model.solver, model.relTol, model.stopTime]).toEqual(['ode45', 1e-3, 5]);
  });

  it('ohne Werte im Workspace: verständliche Meldung, welche Variable fehlt', async () => {
    const r = await run('Sim("praktikum-pid-pt1");');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/K_pr|T_step|w_after|K_ps|T_s|T_n|T_v/);
  }, 60_000);

  it('Begleitskript: Endwert = Sollwert (I-Anteil), PI exakt wie die Rechnung, PID nach dem Abklingen der D-Spitze', async () => {
    const r = await run(script);
    expect(r.ok, r.error).toBe(true);
    const ende = Number(/x am Ende: ([\d.,-]+)/.exec(r.printed.join('\n'))![1]);
    const zahl = (re: RegExp) => Number(re.exec(r.printed.join('\n'))![1]);
    expect(ende).toBeCloseTo(10, 1);
    expect(zahl(/T_v = 0\): größte Abweichung ([\d.E+-]+)/)).toBeLessThan(0.01);   // 0,1 % des Sprungs
    expect(zahl(/mit D-Anteil: größte Abweichung ab [\d.]+ s: ([\d.E+-]+)/)).toBeLessThan(0.1); // 1 % des Sprungs
  }, 60_000);

  it('Summe mit drei Eingängen: +, Vorzeichen2, Vorzeichen3; auf dem Gerät noch abgelehnt', async () => {
    const r = await run(`
      var m = new Model(stopTime: 1, step: 0.1);
      var a = m.Add("Constant", new { Wert = 1 }); var b = m.Add("Constant", new { Wert = 2 }); var c = m.Add("Constant", new { Wert = 4 });
      var s = m.Add("Sum", new { Vorzeichen2 = -1, Vorzeichen3 = 1 }); var o = m.Add("Scope", new { Eingaenge = 1 });
      m.Connect(a, s.In(0)); m.Connect(b, s.In(1)); m.Connect(c, s.In(2)); m.Connect(s, o);
      Print(Simulate(m)[o][0].Last());`);
    expect(r.ok, r.error).toBe(true);
    expect(Number(r.printed[0])).toBe(3);
    const k = (id: string, Wert: number) => ({ id, type: 'Constant', x: 0, y: 0, params: { Wert } });
    const dev: Model = { stopTime: 1, step: 0.01, solver: 'rk4', blocks: [k('a', 1), k('b', 2), k('c', 4), { id: 'Add', type: 'Sum', x: 0, y: 0, params: { Vorzeichen2: 1, Vorzeichen3: 1 } },
      { id: 'w', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'y' } }],
      lines: [...['a', 'b', 'c'].map((b, port) => ({ from: { block: b, port: 0 }, to: { block: 'Add', port } })), { from: { block: 'Add', port: 0 }, to: { block: 'w', port: 0 } }] };
    expect(() => deviceModel(dev))
      .toThrow(/Add: Summe mit drei Eingängen/);
  }, 60_000);
});
