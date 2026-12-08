// Versuch „Sprungantwort auswerten“: Strecke 4. Ordnung (8, 5, 3, 1,5 s), Wendetangente unabhängig von C# hier berechnet.
// Prüft die Strejc-Tabelle gegen Literaturwerte, die Wahl von n und dass das P-Tn die Messung besser trifft als Küpfmüller.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { dispatchUi, runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO, type UiUpdate } from '../src/script/host';
import { advanceIn, simulateIn, startIn, tuneIn } from '../src/engine/sim-core';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const zeiten = [8, 5, 3, 1.5];
// Sprungantwort mit verschiedenen Zeitkonstanten: 1 − Σ c_i e^(−t/T_i), c_i = Π_{j≠i} T_i/(T_i − T_j)
const y = (t: number) => 1 - zeiten.reduce((s, Ti, i) => s + zeiten.reduce((c, Tj, j) => j === i ? c : c * Ti / (Ti - Tj), 1) * Math.exp(-t / Ti), 0);
function tangente() {
  let best = { t: 0, slope: 0 };
  for (let t = 0.001; t < 60; t += 0.001) { const m = (y(t + 1e-4) - y(t - 1e-4)) / 2e-4; if (m > best.slope) best = { t, slope: m }; }
  const TE = best.t - y(best.t) / best.slope, TB = 1 / best.slope;
  return { TE, TB };
}

describe('Sprungantwort auswerten (Strejc)', () => {
  const updates: UiUpdate[] = [];
  const io: HostIO = {
    simulate: m => simulateIn(dn, m), start: m => startIn(dn, m), advance: s => advanceIn(dn, s), tune: m => tuneIn(dn, m),
    print: () => {}, show: () => {}, current: () => ({}) as Model, ui: u => updates.push(...u),
  };
  const send = async (values: object) => {
    updates.length = 0;
    expect(await dispatchUi(JSON.stringify({ values }), createScriptHost(io).host)).toBe('');
  };
  const read = (name: string) => updates.filter(u => u.op === 'readout' && u.name === name).at(-1)?.text as string | undefined;
  const num = (name: string) => parseFloat((read(name) ?? '').replace(',', '.'));
  const { TE, TB } = tangente();

  beforeAll(async () => {
    const src = readFileSync(resolve(import.meta.dirname, '../tutorials/regelungstechnik/sprungauswertung.cs'), 'utf8');
    const r = await runCSharpScript(src, createScriptHost(io).host);
    expect(r.success, r.error ?? undefined).toBe(true);
    await send({ Messrauschen: false, a: [TE, 110], b: [TE + TB, 180] });
  }, 120_000);

  it('Ihre Tangente sitzt auf der berechneten Wendetangente', async () => {
    expect(TE / TB).toBeGreaterThan(0.218); // 4. Ordnung, ungleiche Zeitkonstanten: zwischen n = 3 und n = 4
    expect(read('Ihre Tangente')).toBe('sitzt');
  });

  it('Strejc: Tabelle wie in der Literatur, n und T aus T_E/T_B', async () => {
    await send({ Verfahren: 'P-Tn (Strejc)' });
    const n = num('n');
    // Literatur (Strejc): T_E/T_B = 0,104 (n=2), 0,218 (3), 0,319 (4), 0,410 (5)
    const lit = [0, 0.104, 0.218, 0.319, 0.410, 0.493];
    expect(num(`Tabelle n = ${n}`)).toBeCloseTo(lit[n - 1], 3);
    expect(num(`Tabelle n = ${n + 1}`)).toBeCloseTo(lit[n], 3);
    expect(lit[n - 1]).toBeLessThanOrEqual(TE / TB);
    expect(lit[n]).toBeGreaterThan(TE / TB);
    expect(num('T_E/T_B')).toBeCloseTo(TE / TB, 2);
    expect(num('Resttotzeit T_t')).toBeGreaterThanOrEqual(0);
  });

  it('P-Tn trifft die Messung besser als Küpfmüller', async () => {
    await send({ 'Alle Modelle vergleichen': true });
    const k = num('Fehler Küpfmüller'), p = num('Fehler P-Tn (Strejc)');
    expect(p).toBeLessThan(k);
    expect(p).toBeLessThan(2);
  });
});
