// Findop aus Skripten mit dem echten Simulationskern: Arbeitspunkt des Tanks (frei gesuchter Zulauf für eine Zielhöhe) und
// Linearize genau um diesen Punkt, verglichen mit der Rechnung von Hand.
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

describe('Findop aus Skripten', () => {
  it('Tank: Zulauf für h = 9, dann exakt linearisiert', async () => {
    const r = await run(`
      var u0 = 1.0; var c1 = 0.5; var c2 = 0.25; // Variablen des Modells
      var op = Findop("tank", Operspec().FreeInput("Zulauf", 1).Output("Füllstand", 9));
      Print(op.Converged); Print(op["Zulauf"]); Print(op["Füllstand"]);
      var G = Linearize("tank", "Zulauf", "Füllstand", op: op);
      Print(Pole(G)[0].Real); Print(DcGain(G));
      Print(Findop("tank", t: 30).X[0]);
      Print(Findop(CurrentModel(), Operspec().Input("Zulauf", 2)).X[0]);`);
    expect(r.ok, r.error).toBe(true);
    const [conv, u, h, pole, gain, hSrc, hFixed] = r.printed;
    expect(conv).toBe('True');
    expect(Number(u)).toBeCloseTo(1.5, 6); // c2·√9/c1 mit c1 = 0,5, c2 = 0,25
    expect(Number(h)).toBeCloseTo(9, 6);
    expect(Number(pole)).toBeCloseTo(-0.25 / 6, 5); // Print rundet auf 5 Stellen
    expect(Number(gain)).toBeCloseTo(0.5 / (0.25 / 6), 2);
    expect(Number(hSrc)).toBeCloseTo(4, 6); // Quellen zur Zeit 30: u = 1
    expect(Number(hFixed)).toBeCloseTo(16, 6);
  }, 60_000);

  it('ohne Gleichgewicht: Hinweis und Converged = false', async () => {
    const r = await run(`
      var m = new Model();
      var c = m.Add("Constant", new { Wert = 1 }, "c");
      var i = m.Add("Integrator", null, "i");
      m.Connect(c, i);
      var op = Findop(m);
      Print(op.Converged); Print(string.Join(",", op.Unsteady));`);
    expect(r.ok, r.error).toBe(true);
    expect(r.printed.some(l => l.startsWith('Hinweis: Findop hat keinen Arbeitspunkt gefunden'))).toBe(true);
    expect(r.printed.slice(-2)).toEqual(['False', 'i']);
  }, 60_000);
});
