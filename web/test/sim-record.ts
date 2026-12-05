// Nur mit MP_SIM_FIXTURES=<Ordner>: zeichnet jeden Lauf des TypeScript-Simulators als Referenz auf.
// dotnet/MatPerfekt.Tests/SimulationParityTests.cs rechnet dieselben Modelle mit dem C#-Kern nach.
import { appendFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect } from 'vitest';
import { resolve } from '../src/engine/block';
import { byType } from '../src/engine/library';
import { Simulator, SimulationError, type SimResult } from '../src/engine/simulator';
import type { Model } from '../src/engine/model';

const dir = process.env.MP_SIM_FIXTURES!;
const MAX = 1000;
const seen = new Set<string>();
let fresh = true;

/** Modell mit allen Parametern als Zahlen, wie es der C#-Kern bekommt */
export function resolved(m: Model) {
  return { stopTime: m.stopTime, step: m.step, solver: m.solver ?? 'rk4',
    blocks: m.blocks.map(b => { const bt = byType.get(b.type); return { id: b.id, type: b.type, ...(bt ? resolve(bt, b.params) : { p: {}, v: {} }) }; }),
    lines: m.lines.map(l => ({ from: l.from, to: l.to })) };
}

const run = Simulator.prototype.run;
Simulator.prototype.run = function (this: Simulator, probe?: number): SimResult {
  const model = (this as unknown as { model: Model }).model;
  const entry: Record<string, unknown> = { name: expect.getState().currentTestName ?? '', model: resolved(model), probe: probe ?? null };
  const key = JSON.stringify([entry.model, probe]);
  const write = () => {
    if (seen.has(key) || model.blocks.some(b => b.type.startsWith('cs:'))) return;
    seen.add(key);
    const file = join(dir, `${basename(expect.getState().testPath ?? 'x', '.test.ts')}.jsonl`);
    if (fresh) { writeFileSync(file, ''); fresh = false; }
    appendFileSync(file, JSON.stringify(entry) + '\n');
  };
  try {
    const r = run.call(this, probe);
    const stride = Math.max(1, Math.ceil(r.t.length / MAX)), sub = (y: number[]) => y.filter((_, i) => i % stride === 0);
    entry.result = { stride, n: r.t.length, t: sub(r.t), scopes: Object.fromEntries([...r.scopes].map(([k, v]) => [k, v.map(sub)])),
      recorded: Object.fromEntries([...r.recorded].map(([k, v]) => [k, sub(v)])), probe: r.probe ? Object.fromEntries(r.probe) : null };
    write();
    return r;
  } catch (e) {
    entry.error = { message: (e as Error).message, blockId: e instanceof SimulationError ? e.blockId ?? null : null };
    write();
    throw e;
  }
};
