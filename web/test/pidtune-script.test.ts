// Pidtune aus Skripten: Doku-Beispiel aus MATLAB und Übergabe des Entwurfs an den PID-Block eines Projektmodells.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { linearizeIn, simulateIn } from '../src/engine/sim-core';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const dir = resolve(import.meta.dirname, '../../examples/modelle');
const models: Record<string, Model> = Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.mpm.json'))
  .map(f => [`modelle/${f}`, parse(readFileSync(join(dir, f), 'utf8')).model]));
const evaluate = await syncEvaluator();

async function run(source: string) {
  const printed: string[] = [];
  const io: HostIO = {
    simulate: m => simulateIn(dn, m), linearize: (m, spec) => linearizeIn(dn, m, spec), evaluate,
    print: s => printed.push(s), show: () => {}, current: () => models['modelle/tank.mpm.json'], models,
  };
  const r = await runCSharpScript(source, createScriptHost(io).host);
  const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => `Zeile ${d.line}: ${d.message}`);
  return { ok: r.success, error: r.error ?? errors.join('; '), printed };
}

describe('Pidtune aus Skripten', () => {
  it('MATLAB-Doku: PI für 1/(s+1)³', async () => {
    const r = await run(`
      var r = Pidtune(Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 }), "PI");
      Print(r.Kp); Print(r.Ki); Print(r.CrossoverFrequency); Print(r.PhaseMargin);`);
    expect(r.ok, r.error).toBe(true);
    const [kp, ki, wc, pm] = r.printed.map(Number);
    expect(Math.abs(kp - 1.14) / 1.14).toBeLessThan(0.02);
    expect(ki).toBeCloseTo(0.454, 3);
    expect(Math.abs(wc - 0.5205) / 0.5205).toBeLessThan(0.015);
    expect(pm).toBeCloseTo(60, 2);
  }, 60_000);

  it('Entwurf für ein Projektmodell: Simulation mit r.For("Regler") gleich dem linearen Entwurf', async () => {
    const r = await run(`
      var G = Linearize("pid-regelkreis", "Regler", "Strecke", openInput: true);
      var c = Pidtune(G, "PIDF", 2.0);
      var sim = Sim("pid-regelkreis", c.For("Regler"));
      var lin = StepResponse(Feedback(c.C * G, 1), sim.T);   // Sprung bei 1 s
      var y = sim["Scope"][1];
      Print(Enumerable.Range(0, y.Length).Max(i => Math.Abs(y[i] - (sim.T[i] < 1 ? 0 : Interp(sim.T, lin.Y, sim.T[i] - 1)))));
      Print(Margin(Linearize("pid-regelkreis", "Differenz", "Strecke", openInput: true, parameters: c.For("Regler"))).Pm);`);
    expect(r.ok, r.error).toBe(true);
    const [diff, pm] = r.printed.map(Number);
    expect(diff).toBeLessThan(0.02);
    expect(pm).toBeCloseTo(60, 1);
  }, 60_000);
});
