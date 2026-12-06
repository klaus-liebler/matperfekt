// PidTuner aus Skripten: Bedienelemente, Neuberechnung beim Verstellen, Taster „Automatisch“ und „In Block übernehmen“
// (schreibt die Werte in den PID-Block des offenen Modells), Strecke aus dem offenen Modell per Linearize.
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
  const send = (json: object) => dispatchUi(JSON.stringify(json), createScriptHost(io).host);
  const readout = (name: string) => updates.filter(u => u.op === 'readout' && u.name === name).at(-1)?.text as string | undefined;
  return { ok: r.success, error: r.error ?? errors.join('; '), updates, shown, printed, send, readout };
}

const num = (s?: string) => Number(s?.split(' ')[0].replace(',', '.').replace('−', '-'));

describe('PidTuner', () => {
  it('Strecke 1/(s+1)³: Bedienelemente, Neuberechnung, Automatisch', async () => {
    const s = await start('PidTuner(Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 }), "PI");');
    expect(s.ok, s.error).toBe(true);
    const controls = s.updates.filter(u => u.op === 'control').map(u => `${u.kind}:${u.name}`);
    expect(controls).toEqual(['choice:Reglertyp', 'slider:Durchtritt ω_D', 'slider:Phasenreserve φ_R', 'button:Automatisch']);
    expect(num(s.readout('K_P'))).toBeCloseTo(1.154, 2); // wie Pidtune(G, "PI")
    expect(s.readout('Stabil')).toBe('ja');
    expect(await s.send({ values: { 'Durchtritt ω_D': 1 } })).toBe('');
    expect(num(s.readout('K_P'))).toBeCloseTo(2.828, 2); // MATLAB-Doku: 2.83
    expect(num(s.readout('Phasenreserve'))).toBeCloseTo(44, 0);
    expect(await s.send({ values: { Reglertyp: 'PIDF' } })).toBe('');
    expect(num(s.readout('Phasenreserve'))).toBeCloseTo(60, 0);
    expect(s.readout('T_f')).toBeDefined();
    expect(await s.send({ press: 'Automatisch' })).toBe('');
    const wc = s.updates.filter(u => u.op === 'value' && u.name === 'Durchtritt ω_D').at(-1)?.value as number;
    expect(wc).toBeCloseTo(1.031, 2); // Pidtune(G, "PIDF") automatisch: 2·Bandbreite der Strecke
    const bad = s.updates.filter(u => u.op === 'readout' && /^—( |$)/.test(u.text as string)).map(u => u.name);
    expect(bad).toEqual([]);
  }, 120_000);

  it('Block im offenen Modell: Strecke linearisiert, Übernehmen schreibt den PID-Block', async () => {
    const s = await start('PidTuner("Regler");');
    expect(s.ok, s.error).toBe(true);
    expect(s.printed.join('\n')).toMatch(/Strecke von Regler bis Differenz/);
    expect(s.updates.some(u => u.op === 'control' && u.name === 'In Block Regler übernehmen')).toBe(true);
    expect(await s.send({ values: { 'Durchtritt ω_D': 2 } })).toBe('');
    expect(await s.send({ press: 'In Block Regler übernehmen' })).toBe('');
    const m = s.shown.at(-1)!;
    const pid = m.blocks.find(b => b.id === 'Regler')!;
    const kp = num(s.readout('K_P')), kd = num(s.readout('K_D'));
    expect(pid.params.Kp).toBeCloseTo(kp, 3);
    expect(pid.params.Kd).toBeCloseTo(kd, 3);
    expect(pid.params.D_aktiv).toBe(1);
    // Rest des Modells bleibt
    expect(m.blocks.map(b => b.id)).toEqual(regelkreis.blocks.map(b => b.id));
    expect(m.lines.length).toBe(regelkreis.lines.length);
  }, 120_000);
});
