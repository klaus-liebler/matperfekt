// Workspace übergeben (Tutorial → MatPerfekt): Variablen eines vorübersetzten Versuchs konservieren (Api/WorkspaceTransfer.cs)
// und im Workspace eines Skripts wiederherstellen, mit der echten .NET-Laufzeit. Dazu die Übergabe über sessionStorage
// (src/tutorial/handover.ts).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { conserveVariables, dispatchUi, restoreVariables, runCSharpScript, type ScriptHost } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO, type Variable } from '../src/script/host';
import { simulateIn } from '../src/engine/sim-core';
import type { Tutorial } from '../src/tutorial/tutorial';
import { allExperiments } from '../src/tutorial/tutorial';
import { appUrl, storeHandover, takeHandover, type Conserved, type Handover } from '../src/tutorial/handover';
import { dn } from './core';

const bundle = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/tutorials/regelungstechnik.json'), 'utf8')) as Tutorial;

function io(printed: string[] = []): HostIO {
  return { simulate: m => simulateIn(dn, m), print: s => printed.push(s), show: () => {}, current: () => ({ stopTime: 1, step: 0.01, blocks: [], lines: [] }) as never, ui: () => {} };
}

describe('Workspace übergeben', () => {
  it('Versuch „pole“ (vorübersetzt): Variablen konservieren und im Skript-Workspace weiterbenutzen', async () => {
    const x = allExperiments(bundle).find(e => e.id === 'pole')!;
    expect(x.compiled, 'Bündel vorübersetzt').toBeTruthy();
    const { host } = createScriptHost(io());
    const r = await runCSharpScript(x.script, host, undefined, 'RunScript', { api: bundle.api!, image: x.compiled! });
    expect(r.success, r.error ?? '').toBe(true);
    const w = JSON.parse(await conserveVariables()) as Conserved;
    expect(w.vars.map(v => `${v.name}:${v.type}`)).toEqual(['t:double[]']);
    expect(Object.fromEntries(w.skipped.map(s => [s.name, s.type]))).toEqual({ mit: 'Toggle', doppel: 'Choice', pol: 'Handle', null0: 'Handle' });

    let vars: Variable[] = [];
    const report: ScriptHost = (op, json) => { if (op === 'vars') vars = JSON.parse(json).vars; return 'null'; };
    expect(await restoreVariables(JSON.stringify(w), report)).toEqual(['t']);
    expect(vars.find(v => v.name === 't')).toMatchObject({ type: 'double[]', size: '1000' });
    const printed: string[] = [];
    const r2 = await runCSharpScript('Print($"{t.Length} {t[^1]}");', createScriptHost(io(printed)).host);
    expect(r2.success, r2.error ?? '').toBe(true);
    expect(printed).toEqual(['1000 15']);
  }, 120_000);

  it('Live ändert Werte nach dem Lauf: konserviert wird der aktuelle Stand, mit Tf, Matrix und Signal', async () => {
    const src = `double k = 1;
      var G = Tf(new[] { 2.0 }, new[] { 1.0, 3 });
      var A = Matrix.FromRows(new[] { 1.0, 2 }, new[] { 3.0, 4 });
      var s = new TimeSeries(new[] { 0.0, 1 }, new[] { 5.0, double.NaN });
      Live(dt => k += 1);`;
    const { host } = createScriptHost(io());
    expect((await runCSharpScript(src, host)).success).toBe(true);
    await dispatchUi('{"tick":0.1}', host);
    await dispatchUi('{"tick":0.1}', host);
    const w = JSON.parse(await conserveVariables()) as Conserved;
    expect(w.vars.find(v => v.name === 'k')?.value).toBe(3);
    expect(await restoreVariables(JSON.stringify(w), () => 'null')).toEqual(['k', 'G', 'A', 's']);
    const printed: string[] = [];
    const r = await runCSharpScript('Print($"{k} {Dcgain(G):F4} {A[1, 1]} {s.Y[1]}");', createScriptHost(io(printed)).host);
    expect(r.success, r.error ?? '').toBe(true);
    expect(printed).toEqual(['3 0.6667 4 NaN']);
  }, 120_000);
});

describe('Übergabe über sessionStorage', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
    };
  });
  const h = (vars: Conserved['vars']): Handover => ({ id: 'pole', title: 'Pole', script: 'var x = 1;', workspace: { vars, skipped: [{ name: 'm', type: 'Model' }] } });

  it('wird genau einmal abgeholt', () => {
    storeHandover(h([{ name: 'k', type: 'double', value: 2 }]));
    expect(takeHandover()).toEqual(h([{ name: 'k', type: 'double', value: 2 }]));
    expect(takeHandover()).toBeUndefined();
  });

  it('zu große Variablen werden als nicht übertragbar genannt', () => {
    const big = { name: 'r', type: 'SimResult', t: Array.from({ length: 300_000 }, (_, i) => i / 7) };
    storeHandover(h([{ name: 'k', type: 'double', value: 2 }, big]));
    const got = takeHandover()!;
    expect(got.workspace.vars.map(v => v.name)).toEqual(['k']);
    expect(got.workspace.skipped).toEqual([{ name: 'm', type: 'Model' }, { name: 'r', type: 'SimResult, zu groß' }]);
  });

  it('App-Adresse ohne openAndShow und Versuch', () => {
    expect(appUrl('https://x.de/mp/index.html?openAndShow=tutorials/regelungstechnik.json#pole')).toBe('https://x.de/mp/index.html');
    expect(appUrl('http://localhost:5173/?openAndShow=a.json#boot')).toBe('http://localhost:5173/');
  });
});
