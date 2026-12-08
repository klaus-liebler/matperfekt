// Jeder Versuch aus web/tutorials/*/*.cs: übersetzt, läuft an, rechnet nach dem Verstellen jedes Bedienelements neu und
// übersteht Takte (laufende Versuche). Mit dem echten Simulationskern, also auch Simulate(m) und Start/Advance der Skripte.
// Die Darstellung prüft der Browsertest (Bildschirmfotos). Jeder Versuch läuft zweimal: aus dem Quelltext und so, wie ihn
// die gebündelte Datei public/tutorials/<name>.json vorübersetzt mitbringt (scripts/tutorial.mjs).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dispatchUi, runCSharpScript, type CompiledScript } from '../src/csharp/dotnet';
import type { Tutorial } from '../src/tutorial/tutorial';
import { createScriptHost, type HostIO, type UiUpdate } from '../src/script/host';
import { advanceIn, simulateIn, startIn, tuneIn } from '../src/engine/sim-core';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const root = resolve(import.meta.dirname, '../tutorials');
const scripts = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
  .flatMap(d => readdirSync(join(root, d.name)).filter(f => f.endsWith('.cs')).map(f => `${d.name}/${f}`)).sort();
const bundles = new Map<string, Tutorial>();
const bundle = (dir: string) => {
  if (!bundles.has(dir)) {
    const p = resolve(import.meta.dirname, `../public/tutorials/${dir}.json`);
    bundles.set(dir, existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined!);
  }
  return bundles.get(dir);
};
const cases = scripts.flatMap(f => [[f, 'Quelltext'], [f, 'vorübersetzt']] as const);

describe('Tutorial-Versuche', () => {
  it('findet die Versuche', () => expect(scripts.length).toBeGreaterThanOrEqual(35));

  it.each([...new Set(scripts.map(f => f.split('/')[0]))])('Bündel %s ist vorübersetzt, passend zur Skript-API und zum Quelltext', dir => {
    const b = bundle(dir);
    expect(b, `public/tutorials/${dir}.json fehlt`).toBeDefined();
    expect(b!.api, 'Skript-API geändert: node scripts/tutorial.mjs neu ausführen').toBe(dn.ScriptApiVersion());
    for (const x of b!.chapters.flatMap(c => c.experiments)) {
      expect(x.script, `${x.id}: Quelltext geändert, neu bündeln`).toBe(readFileSync(join(root, dir, `${x.id}.cs`), 'utf8').replace(/\r\n/g, '\n'));
      expect(x.compiled, x.id).toBeTruthy();
    }
  });

  it.each(cases)('%s (%s)', async (file, how) => {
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
    let compiled: CompiledScript | undefined;
    if (how === 'vorübersetzt') {
      const [dir, name] = file.split('/'), b = bundle(dir), x = b?.chapters.flatMap(c => c.experiments).find(e => `${e.id}.cs` === name);
      expect(x?.compiled, 'nicht im Bündel').toBeTruthy();
      compiled = { api: b!.api!, image: x!.compiled! };
    }
    const r = await runCSharpScript(readFileSync(join(root, file), 'utf8'), host, undefined, 'RunScript', compiled);
    if (compiled) expect(r.compileMs, 'lief nicht vorübersetzt').toBe(0);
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
      else if (kind === 'choice' && live)
        // Jede Auswahl einmal laufen lassen (Segelboot „Am Ruder: Sie selbst“ brach erst nach Takten ab)
        for (const o of c.options as string[]) {
          await send({ values: { [name]: o } }, `${name} = ${o}`);
          for (let i = 0; i < 5; i++) await send({ tick: 0.05 }, `Takt mit ${name} = ${o}`);
        }
      if (kind === 'slider' || kind === 'choice' || kind === 'toggle') {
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
