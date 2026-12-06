// Linearize und Linmod aus Skripten mit dem echten Simulationskern und den Beispielmodellen aus examples/modelle,
// verglichen mit den von Hand aufgestellten Übertragungsfunktionen (Frequenzgang an 40 Stellen, Totzeiten exakt oder Padé).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { linearizeIn, simulateIn } from '../src/engine/sim-core';
import { strejc } from '../src/engine/ptn';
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

/** C#: größte relative Abweichung zweier Frequenzgänge (ohne Totzeit) zwischen 0,01 und 100 rad/s */
const DIFF = `
double Diff(Lti a, Lti b) {
  var w = Logspace(-2, 2, 40); var ha = Freqresp(a, w); var hb = Freqresp(b, w);
  return Enumerable.Range(0, w.Length).Max(i => (ha[i] - hb[i]).Magnitude / Math.Max(1e-9, hb[i].Magnitude));
}`;

describe('Linearize aus Skripten', () => {
  it('Tank um den Arbeitspunkt: c1 / (s + c2/(2√h0))', async () => {
    const r = await run(`${DIFF}
      var u0 = 1.0; var c1 = 0.5; var c2 = 0.25;
      var G = Linearize("tank", "Zulauf", "Füllstand", t: 400, parameters: new { StopTime = 400 });
      Print(G.Order); Print(Diff(G, Tf(new[] { c1 }, new[] { 1, c2 / (2 * Math.Sqrt(Math.Pow(c1 * u0 / c2, 2))) })));
      var G2 = Linearize("tank", "Zulauf", "Füllstand", t: 400, parameters: new { StopTime = 400, u0 = 2.0 });
      Print(Pole(G2)[0].Real);`);
    expect(r.ok, r.error).toBe(true);
    const [order, diff, pole2] = r.printed.map(Number);
    expect(order).toBe(1);
    expect(diff).toBeLessThan(1e-4); // Arbeitspunkt nach 400 s nur fast stationär
    expect(pole2).toBeCloseTo(-0.25 / (2 * 4), 3); // h0 = (c1·u0/c2)² = 16
  }, 60_000);

  it('PID-Regelkreis: Strecke (offen), geschlossener Kreis und Kreisverstärkung', async () => {
    const r = await run(`${DIFF}
      var G = Tf(new[] { 1.0 }, new[] { 1, 0.8, 1 });
      var C = 2 + Tf(new[] { 1.0 }, new[] { 1.0, 0 }) + Tf(new[] { 1.5 * 5, 0 }, new[] { 1.0, 5 }); // Kp + Ki/s + Kd·N·s/(s + N)
      Print(Diff(Linearize("pid-regelkreis", "Regler", "Strecke", openInput: true), G));
      Print(Diff(Linearize("pid-regelkreis", "Sollwert", "Strecke"), Feedback(C * G, 1)));
      Print(Diff(Linearize("pid-regelkreis", "Differenz", "Strecke", openInput: true), C * G));
      Print(Linearize("pid-regelkreis", "Sollwert", "Strecke").Order);
      var lm = Linmod("pid-regelkreis", new[] { "Sollwert" }, new[] { "Strecke", "Regler" });
      Print(Diff(lm[1, 0], Feedback(C, G)));
      Print(lm.States.Length);`);
    expect(r.ok, r.error).toBe(true);
    const [open, closed, loop, order, u, states] = r.printed.map(Number);
    expect(open).toBeLessThan(1e-7);
    expect(closed).toBeLessThan(1e-6);
    expect(loop).toBeLessThan(1e-6);
    expect(order).toBe(4); // Strecke 2 + I-Anteil + D-Filter
    expect(u).toBeLessThan(1e-6);
    expect(states).toBe(4);
  }, 60_000);

  it('Totzeit außerhalb von Schleifen bleibt exakt (Küpfmüller und PTn)', async () => {
    const p = strejc(0.8, 3.5);
    const r = await run(`${DIFF}
      var K = Linearize("schwebekoerper", "Lüfter", "Küpfmüller/PT1");
      var Kref = Tf(new[] { 0.1 }, new[] { 3.5, 1 }); Kref.InputDelay = 0.8;
      Print(K.InputDelay); Print(Diff(K, Kref));
      var P = Linearize("schwebekoerper", "Lüfter", "Schwebekörper/PTn");
      Print(P.InputDelay); Print(P.Order);
      var ptn = Tf(new[] { 0.1 }, new[] { 1.0 }); for (int i = 0; i < ${p.n}; i++) ptn = ptn * Tf(new[] { 1.0 }, new[] { ${p.T}, 1 });
      ptn.InputDelay = P.InputDelay;
      Print(Diff(P, ptn));`);
    expect(r.ok, r.error).toBe(true);
    const [kDelay, kDiff, pDelay, pOrder, pDiff] = r.printed.map(Number);
    expect(kDelay).toBe(0.8);
    expect(kDiff).toBeLessThan(1e-7);
    expect(pDelay).toBeCloseTo(p.Tt, 4); // ausgegeben mit 5 Stellen
    expect(pOrder).toBe(p.n);
    expect(pDiff).toBeLessThan(1e-6);
  }, 60_000);

  it('Totzeit in der Schleife: Padé, gleich dem von Hand geschlossenen Kreis', async () => {
    const p = strejc(0.8, 3.5);
    const r = await run(`${DIFF}
      var ptn = Tf(new[] { 0.1 }, new[] { 1.0 }); for (int i = 0; i < ${p.n}; i++) ptn = ptn * Tf(new[] { 1.0 }, new[] { ${p.T}, 1 });
      ptn.InputDelay = ${p.Tt};
      double kp = 26.25, tn = 3.5, tv = 0.4, n = 20;
      var C = kp * (1 + Tf(new[] { 1.0 }, new[] { tn, 0 }) + Tf(new[] { tv * n, 0 }, new[] { 1.0, n }));
      // Arbeitspunkt nach dem Einschwingen: Stellgröße innerhalb der Begrenzung
      var T = Linearize("schwebekoerper", "Sollwert", "Strecke/PTn", t: 20, pade: 4);
      Print(Diff(T, Feedback(C * Pade(ptn, 4), 1)));
      Print(T.InputDelay);`);
    expect(r.ok, r.error).toBe(true);
    expect(r.printed.some(l => /Totzeit .* in Strecke\/PTn mit Padé 4\. Ordnung genähert/.test(l)), r.printed.join('\n')).toBe(true);
    const nums = r.printed.filter(l => !l.startsWith('Hinweis')).map(Number);
    expect(nums[0]).toBeLessThan(1e-5);
    expect(nums[1]).toBe(0);
  }, 60_000);

  it('verständliche Fehler', async () => {
    const r = await run('Linearize("pid-regelkreis", "Sollwert", "Strcke");');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Ausgang "Strcke" gibt es nicht/);
  }, 60_000);
});
