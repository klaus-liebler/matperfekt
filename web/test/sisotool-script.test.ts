// SisoTool aus Skripten: Pol ziehen setzt K (Lehrbuchwert K = 6 an der Stabilitätsgrenze von 1/(s(s+1)(s+2))),
// Reglernullstellen und -pole hinzufügen und ziehen, Vorgaben, Übernehmen als PID oder Transfer Fcn.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dispatchUi, runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO, type UiUpdate } from '../src/script/host';
import { linearizeIn, simulateIn } from '../src/engine/sim-core';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const regelkreis = parse(readFileSync(resolve(import.meta.dirname, '../../examples/modelle/pid-regelkreis.mpm.json'), 'utf8')).model;
const evaluate = await syncEvaluator();

async function start(source: string) {
  const updates: UiUpdate[] = [], shown: Model[] = [], printed: string[] = [];
  const io: HostIO = {
    simulate: m => simulateIn(dn, m), linearize: (m, spec) => linearizeIn(dn, m, spec), evaluate,
    print: s => printed.push(s), show: m => shown.push(m), current: () => regelkreis, ui: u => updates.push(...u),
  };
  const r = await runCSharpScript(source, createScriptHost(io).host);
  const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => `Zeile ${d.line}: ${d.message}`);
  let figures: unknown[] = [];
  const send = async (json: object) => { const h = createScriptHost(io); const e = await dispatchUi(JSON.stringify(json), h.host); figures = h.figures; return e; };
  const readout = (name: string) => updates.filter(u => u.op === 'readout' && u.name === name).at(-1)?.text as string | undefined;
  const value = (name: string) => updates.filter(u => u.op === 'value' && u.name === name).at(-1)?.value as number | undefined;
  return { ok: r.success, error: r.error ?? errors.join('; '), updates, shown, printed, send, readout, value, figures: () => figures };
}
const num = (s?: string) => Number(s?.split(' ')[0].replace(',', '.').replace('−', '-'));

describe('SisoTool', () => {
  it('1/(s(s+1)(s+2)): Pol auf die imaginäre Achse ziehen gibt K = 6', async () => {
    const s = await start('SisoTool(Tf(new[] { 1.0 }, new[] { 1.0, 3, 2, 0 }));');
    expect(s.ok, s.error).toBe(true);
    expect(s.updates.filter(u => u.op === 'control').map(u => u.name)).toEqual(
      ['Verstärkung K', 'Integrator 1/s', 'Überschwingen höchstens', 'Ausregelzeit höchstens', 'Pol des Regelkreises', 'Nullstelle +', 'Pol +', 'Letzte entfernen']);
    expect(s.readout('Stabil')).toBe('ja');
    expect(await s.send({ values: { 'Pol des Regelkreises': [0.01, 1.4142] } })).toBe('');
    expect(s.value('Verstärkung K')).toBeCloseTo(6, 1);
    expect(await s.send({ values: { 'Verstärkung K': 0.3849 } })).toBe(''); // Verzweigungspunkt: Doppelpol bei −0,4226
    const zeta = num(s.readout('ζ (gezogener Pol)'));
    expect(zeta).toBeGreaterThan(0.99);
    expect(await s.send({ values: { 'Verstärkung K': 10 } })).toBe('');
    expect(s.readout('Stabil')).toBe('nein');
  }, 120_000);

  it('Nullstelle hinzufügen und ziehen, Vorgaben, Integrator', async () => {
    const s = await start('SisoTool(Tf(new[] { 1.0 }, new[] { 1.0, 3, 2, 0 }));');
    expect(s.ok, s.error).toBe(true);
    expect(await s.send({ press: 'Nullstelle +' })).toBe('');
    expect(s.updates.some(u => u.op === 'control' && u.name === 'Reglernullstelle 1')).toBe(true);
    expect(await s.send({ values: { 'Reglernullstelle 1': [-1.5, 0] } })).toBe('');
    expect(s.readout('C(s)')).toMatch(/s \+ 1[,.]5/);
    expect(s.readout('Als PID')).toBe('PD');
    expect(await s.send({ values: { 'Überschwingen höchstens': 10, 'Ausregelzeit höchstens': 8 } })).toBe('');
    expect(s.readout('Pole im erlaubten Bereich')).toMatch(/ja|nein/);
    expect(await s.send({ press: 'Pol +' })).toBe('');
    expect(await s.send({ values: { 'Reglerpol 1': [-1, 1] } })).toBe(''); // konjugiert komplexes Paar
    expect(s.readout('C(s)')).toMatch(/s\^2/);
    expect(s.readout('Als PID')).toBe('nein');
    expect(await s.send({ values: { 'Integrator 1/s': true } })).toBe('');
    const bad = s.updates.filter(u => u.op === 'readout' && /^—( |$)/.test(u.text as string)).map(u => u.name);
    expect([...new Set(bad)]).toEqual([]);
  }, 120_000);

  it('Block im offenen Modell: Start mit dessen PID, Übernehmen als PID und als Transfer Fcn', async () => {
    const s = await start('SisoTool("Regler");');
    expect(s.ok, s.error).toBe(true);
    // pid-regelkreis: Kp = 2, Ki = 1, Kd = 1.5, N = 5 → C = (Kp + Kd·N)s² + (Kp·N + Ki)s + Ki·N über s(s + 5)
    expect(s.readout('Als PID')).toBe('PIDF');
    expect(await s.send({ values: { 'Verstärkung K': num(s.readout('K')) * 1.5 } })).toBe('');
    expect(await s.send({ press: 'In Block Regler übernehmen' })).toBe('');
    const pid = s.shown.at(-1)!.blocks.find(b => b.id === 'Regler')!;
    expect(pid.type).toBe('PID');
    expect(pid.params.Kp).toBeCloseTo(3, 6);
    expect(pid.params.Ki).toBeCloseTo(1.5, 6);
    expect(pid.params.Kd).toBeCloseTo(2.25, 6);
    expect(pid.params.N).toBeCloseTo(5, 6);
    expect(await s.send({ press: 'Pol +' })).toBe('');
    expect(await s.send({ press: 'In Block Regler übernehmen' })).toBe('');
    const tf = s.shown.at(-1)!.blocks.find(b => b.id === 'Regler')!;
    expect(tf.type).toBe('TransferFcn');
    expect((tf.params.Nenner as number[]).length).toBe(4);
    expect(s.shown.at(-1)!.lines.length).toBe(regelkreis.lines.length);
  }, 120_000);
});
