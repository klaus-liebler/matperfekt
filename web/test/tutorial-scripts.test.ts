// Jeder Versuch aus web/tutorials/*/*.cs: übersetzt, läuft an, rechnet nach dem Verstellen jedes Bedienelements neu und
// übersteht Takte (laufende Versuche). Mit dem echten Simulationskern, also auch Simulate(m) und Start/Advance der Skripte.
// Die Darstellung prüft der Browsertest (Bildschirmfotos).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dispatchUi, runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO, type UiUpdate } from '../src/script/host';
import { advanceIn, simulateIn, startIn, tuneIn } from '../src/engine/sim-core';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const root = resolve(import.meta.dirname, '../tutorials');
const scripts = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
  .flatMap(d => readdirSync(join(root, d.name)).filter(f => f.endsWith('.cs')).map(f => `${d.name}/${f}`)).sort();

describe('Tutorial-Versuche', () => {
  it('findet die Versuche', () => expect(scripts.length).toBeGreaterThanOrEqual(35));

  it.each(scripts)('%s', async file => {
    const updates: UiUpdate[] = [], shown: Model[] = [];
    const io: HostIO = {
      simulate: m => simulateIn(dn, m),
      start: m => startIn(dn, m),
      advance: steps => advanceIn(dn, steps),
      tune: m => tuneIn(dn, m),
      print: () => {}, show: m => shown.push(m), current: () => ({ stopTime: 1, step: 0.01, blocks: [], lines: [] }) as unknown as Model,
      ui: u => updates.push(...u),
    };
    const { host } = createScriptHost(io);
    const r = await runCSharpScript(readFileSync(join(root, file), 'utf8'), host);
    const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => `Zeile ${d.line}: ${d.message}`);
    expect(r.success, `${r.error ?? ''} ${errors.join('; ')}`).toBe(true);
    const live = updates.some(u => u.op === 'live'), interact = updates.some(u => u.op === 'interact');
    expect(live || interact, 'weder Interact noch Live').toBe(true);

    const send = async (json: object, after: string) => {
      const error = await dispatchUi(JSON.stringify(json), createScriptHost(io).host);
      expect(error, `nach ${after}`).toBe('');
    };
    for (const c of updates.filter(u => u.op === 'control')) {
      const name = c.name as string, kind = c.kind as string;
      if (kind === 'button') await send({ press: name }, `Taster ${name}`);
      else if (kind === 'slider' || kind === 'choice' || kind === 'toggle') {
        const value = kind === 'slider' ? ((c.min as number) + (c.max as number)) / 2
          : kind === 'choice' ? (c.options as string[])[Math.min(1, (c.options as string[]).length - 1)] : true;
        // Griffe (Handle) verschiebt der Browsertest
        await send({ values: { [name]: value } }, `${name} = ${value}`);
      }
      if (live) for (let i = 0; i < 5; i++) await send({ tick: 0.05 }, 'Takt');
    }
    if (live) for (let i = 0; i < 40; i++) await send({ tick: 0.1 }, 'Takt');
    // Messwerte: keine ungültigen Zahlen (NaN zeigt Readout als „—“)
    const bad = updates.filter(u => u.op === 'readout' && /^—( |$)/.test(u.text as string)).map(u => u.name);
    expect([...new Set(bad)], 'Messwerte ohne Zahl').toEqual([]);
  }, 120_000);
});
