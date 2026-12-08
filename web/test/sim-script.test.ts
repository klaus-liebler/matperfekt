// Sim("modell", Parameter) aus Skripten mit dem echten Simulationskern und den Beispielmodellen aus examples/modelle:
// Blockparameter, Workspace-Variablen und Einstellungen nur für einen Lauf, Fehler mit verständlicher Meldung.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { findModel } from '../src/script/sim-request';
import { simulateIn } from '../src/engine/sim-core';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const dir = resolve(import.meta.dirname, '../../examples/modelle');
const models: Record<string, Model> = Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.mpm.json'))
  .map(f => [`modelle/${f}`, parse(readFileSync(join(dir, f), 'utf8')).model]));
const evaluate = await syncEvaluator();

async function run(source: string) {
  const printed: string[] = [];
  const files: Record<string, string> = {};
  const io: HostIO = { simulate: m => simulateIn(dn, m), evaluate, print: s => printed.push(s), show: () => {}, current: () => models['modelle/tank.mpm.json'], models,
    files, writeFile: () => {} };
  const r = await runCSharpScript(source, createScriptHost(io).host);
  const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => d.message);
  return { ok: r.success, error: r.error ?? errors.join('; '), printed };
}
const numbers = (p: string[]) => p.map(Number);

describe('Sim aus Skripten', () => {
  it('findet Modelle mit und ohne Ordner und Endung', () => {
    for (const n of ['tank', 'tank.mpm.json', 'modelle/tank', './modelle/tank.mpm.json', 'modelle\\tank'])
      expect(findModel(models, n)).toBe(models['modelle/tank.mpm.json']);
    expect(() => findModel(models, 'gibtsnicht')).toThrow(/gibt es im Projekt nicht\. Vorhanden: \S/);   // höchstens 12 Namen, welche hängt von der Zahl der Beispiele ab
    expect(() => findModel({ 'a/x.mpm.json': models['modelle/tank.mpm.json'], 'b/x.mpm.json': models['modelle/tank.mpm.json'] }, 'x')).toThrow(/nicht eindeutig/);
  });

  it('Workspace-Variablen nur für einen Lauf: Tank-Endwert (c1·u0/c2)²', async () => {
    const r = await run(`
      var u0 = 1.0; var c1 = 0.5; var c2 = 0.25;
      foreach (var u in new[] { 1.0, 2.0 }) Print(Sim("tank", ("u0", u), ("StopTime", 400)).Out["h"].Y.Last());
      Print(Sim("tank", new { c2 = 0.5, StopTime = 400 }).Out["h"].Y.Last());
      Print(u0);`);
    expect(r.ok, r.error).toBe(true);
    const [a, b, c, u0] = numbers(r.printed);
    expect(a).toBeCloseTo(4, 3);
    expect(b).toBeCloseTo(16, 2);
    expect(c).toBeCloseTo(1, 3);
    expect(u0).toBe(1);
  }, 60_000);

  it('Blockparameter: gleiche Kurve wie das Modell mit geändertem Parameter, Modell selbst bleibt', async () => {
    const r = await run(`
      var a = Sim("pid-regelkreis", ("Regler.Kp", 4), ("Step", 0.02));
      var m = new Model(stopTime: 15, step: 0.02);
      var w = m.Add("Step", new { Zeit = 1, Endwert = 1 }); var e = m.Add("Sum", new { Vorzeichen2 = -1 });
      var c = m.Add("PID", new { Kp = 4, Ki = 1, Kd = 1.5, N = 5 }); var g = m.Add("TransferFcn", new { Zaehler = new[] { 1.0 }, Nenner = new[] { 1.0, 0.8, 1 } });
      var s = m.Add("Scope"); m.Chain(w, e, c, g, s); m.Connect(g, e.In(1));
      var b = Simulate(m);
      Print(a.T.Length); Print(Max(Map(a["Scope"][1], b[s][0], (x, y) => Math.Abs(x - y))));
      Print(Sim("pid-regelkreis").T.Length);`);
    expect(r.ok, r.error).toBe(true);
    const [n, diff, n0] = numbers(r.printed);
    expect(n).toBe(751);
    expect(diff).toBeLessThan(1e-12);
    expect(n0).toBe(1501);
  }, 60_000);

  it('Submodelle und Modelle aus dem Skript', async () => {
    const r = await run(`
      Print(Sim("schwebekoerper", ("StopTime", 5)).Out["h"].Y.Length);
      var m = new Model(stopTime: 1, step: 0.1); var k = m.Add("Constant", new { Wert = 2 }); var y = m.Add("ToWorkspace", new { Variable = "y" }); m.Connect(k, y);
      Print(Sim(m, ("Constant1.Wert", 5)).Out["y"].Y.Last());`);
    expect(r.ok, r.error).toBe(true);
    expect(numbers(r.printed)).toEqual([501, 5]);
  }, 60_000);

  it('Maskenparameter eines Submodells nur für einen Lauf', async () => {
    // Submodell „Verstärker“ mit Maske K, innen Gain mit dem Ausdruck 2*K; außen K = 1
    const amp: Model = { stopTime: 0.1, step: 0.1, blocks: [{ id: 'U', type: 'Constant', x: 0, y: 0, params: { Wert: 1 } },
      { id: 'Verstärker', type: 'Submodel', x: 0, y: 0, params: { K: 1 }, mask: { params: [{ name: 'K' }] }, sub: {
        blocks: [{ id: 'i', type: 'SubIn', x: 0, y: 0, params: { Nummer: 1 } }, { id: 'G', type: 'Gain', x: 0, y: 0, params: { K: '2*K' } }, { id: 'o', type: 'SubOut', x: 0, y: 0, params: { Nummer: 1 } }],
        lines: [{ from: { block: 'i', port: 0 }, to: { block: 'G', port: 0 } }, { from: { block: 'G', port: 0 }, to: { block: 'o', port: 0 } }] } },
      { id: 'y', type: 'SubOut', x: 0, y: 0, params: { Nummer: 1 } }],
      lines: [{ from: { block: 'U', port: 0 }, to: { block: 'Verstärker', port: 0 } }, { from: { block: 'Verstärker', port: 0 }, to: { block: 'y', port: 0 } }] };
    models['modelle/maske.mpm.json'] = amp;
    try {
      const r = await run(`Print(Sim("maske").Out["y"].Y.Last()); Print(Sim("maske", ("Verstärker.K", 5)).Out["y"].Y.Last()); Print(Sim("maske").Out["y"].Y.Last());`);
      expect(r.ok, r.error).toBe(true);
      expect(numbers(r.printed)).toEqual([2, 10, 2]);
      expect(amp.blocks[1].params.K).toBe(1);
    } finally { delete models['modelle/maske.mpm.json']; }
  }, 60_000);

  it('Endzustand speichern und weiterrechnen: gleiche Kurve wie am Stück, auch über eine Datei', async () => {
    const r = await run(`
      var ganz = Sim("pid-regelkreis", ("StopTime", 15));
      var a = Sim("pid-regelkreis", ("StopTime", 6), ("SaveFinalState", true));
      Print(a.FinalState.T);
      var b = Sim("pid-regelkreis", ("StopTime", 15), ("InitialState", a.FinalState));
      Print(b.T[0]); Print(b.T.Length);
      Print(Max(Map(ganz["Scope"][1].Skip(600).ToArray(), b["Scope"][1], (x, y) => Math.Abs(x - y))));
      a.FinalState.Save("zustand");
      var c = Sim("pid-regelkreis", ("StopTime", 15), ("InitialState", SimState.Load("zustand.simstate.json")));
      Print(c["Scope"][1].Last() == ganz["Scope"][1].Last());
      Print(a.FinalState);
      Print(Sim("pid-regelkreis").FinalState == null);`);
    expect(r.ok, r.error).toBe(true);
    expect(numbers(r.printed.slice(0, 4))).toEqual([6, 6, 901, 0]);
    expect(r.printed[4]).toBe('True');
    expect(r.printed[5]).toMatch(/^Simulationszustand bei t = 6 s \(\d+ Zustände, \d+ Blöcke\)$/);
    expect(r.printed[6]).toBe('True');
    const e = await run(`
      var a = Sim("pid-regelkreis", ("StopTime", 6), ("SaveFinalState", true));
      Sim("pid-regelkreis", ("StopTime", 15), ("Step", 0.02), ("InitialState", a.FinalState));`);
    expect(e.ok).toBe(false);
    expect(e.error).toMatch(/Schrittweite muss gleich sein/);
  }, 60_000);

  it('verständliche Fehler', async () => {
    const cases: [string, RegExp][] = [
      ['Sim("tank", ("Pumpe.X", 1));', /Pumpe \(Gain\) hat keinen Parameter "X"/],
      ['Sim("tank", ("Pmpe.K", 1));', /Block "Pmpe" gibt es im Modell nicht/],
      ['var u0 = 1.0; var c1 = 0.5; var c2 = 0.25; Sim("tank", ("Kp", 1));', /Variable "Kp" kommt in keinem Parameter/],
      ['Sim("tank", ("Solver", "ode99"));', /Solver "ode99"/],
    ];
    for (const [src, msg] of cases) {
      const r = await run(src);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(msg);
    }
  }, 60_000);
});
