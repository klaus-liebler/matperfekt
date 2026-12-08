// Versuch „Eine DGL in den Bildbereich transformieren“: Das Modell aus Integrierern (Zeitbereich) und die zurücktransformierte
// Lösung aus dem Bildbereich müssen übereinstimmen, mit Anfangswerten und als LTI-DGL; der Rechenweg muss stimmen.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { dispatchUi, runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO, type UiUpdate } from '../src/script/host';
import { advanceIn, simulateIn, startIn, tuneIn } from '../src/engine/sim-core';
import type { Model } from '../src/engine/model';
import { dn } from './core';

describe('Laplace: DGL in den Bildbereich', () => {
  const updates: UiUpdate[] = [];
  const io: HostIO = {
    simulate: m => simulateIn(dn, m), start: m => startIn(dn, m), advance: s => advanceIn(dn, s), tune: m => tuneIn(dn, m),
    print: () => {}, show: () => {}, current: () => ({}) as Model, ui: u => updates.push(...u),
  };
  const send = async (json: object) => {
    updates.length = 0;
    expect(await dispatchUi(JSON.stringify(json), createScriptHost(io).host)).toBe('');
  };
  const read = (name: string) => updates.filter(u => u.op === 'readout' && u.name === name).at(-1)?.text as string;
  const num = (name: string) => parseFloat(read(name).replace(',', '.').replace('−', '-'));
  const signal = (name: string) => updates.filter(u => u.op === 'signal' && u.name === name).at(-1)?.value;

  beforeAll(async () => {
    const src = readFileSync(resolve(import.meta.dirname, '../tutorials/regelungstechnik/laplace.cs'), 'utf8');
    const r = await runCSharpScript(src, createScriptHost(io).host);
    expect(r.success, r.error ?? undefined).toBe(true);
  }, 120_000);

  it('allgemeine DGL: Rechenweg mit Anfangswerten, Modell = Rücktransformation', async () => {
    await send({ values: { a_2: 2, a_1: 3, a_0: 1, b_0: 1, 'y(0)': 0.5, 'ẏ(0)': -0.5 } });
    expect(signal('z3')).toBe('2·[s²·Y(s) − 0,5·s + 0,5] + 3·[s·Y(s) − 0,5] + 1·Y(s) = 1·U(s)');
    // a2·y0·s + a2·ẏ0 + a1·y0 = s − 1 + 1,5 = s + 0,5
    expect(signal('z4')).toBe('(2s² + 3s + 1)·Y(s) = 1·U(s) + (s + 0,5)');
    expect(num('Abweichung Modell / Bildbereich')).toBeLessThan(0.01);
    expect(read('Pole')).toBe('−0,5 und −1');
  });

  it('ohne Anfangswerte bleibt nur der erzwungene Anteil', async () => {
    await send({ values: { 'y(0)': 0, 'ẏ(0)': 0 } });
    expect(signal('z5')).toContain('+  0/(2s² + 3s + 1)');
    expect(num('Abweichung Modell / Bildbereich')).toBeLessThan(0.01);
  });

  it('LTI-DGL: G(s) abgelesen, Modell = Antwort von G(s)', async () => {
    await send({ values: { Teil: 'LTI-DGL → Übertragungsfunktion', b_1: 0.5, a_1: 0.4 } });
    expect(read('G(s)')).toBe('(0,5s + 1) / (2s² + 0,4s + 1)');
    expect(num('K = G(0) = b_0/a_0')).toBeCloseTo(1, 5);
    expect(read('Pole')).toMatch(/^−0,1 ± 0,7j$/);
    expect(num('Abweichung Modell / G(s)')).toBeLessThan(0.01);
  });

  it('Schritte aufdecken', async () => {
    await send({ press: 'Von vorn' });
    expect(signal('schritt')).toBe(1);
    await send({ press: 'Nächster Schritt' });
    expect(signal('schritt')).toBe(2);
    await send({ press: 'Alle Schritte' });
    expect(signal('schritt')).toBe(5);
  });
});
