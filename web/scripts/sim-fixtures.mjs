// Zeichnet die Läufe des TypeScript-Simulators in allen Vitest-Tests auf (test/sim-record.ts) und packt sie nach
// test/fixtures/sim/*.jsonl.gz. Gegen diese Referenzen rechnet dotnet/MatPerfekt.Tests/SimulationParityTests.cs.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = resolve(import.meta.dirname, '../test/fixtures/sim');
execSync('npx vitest run', { stdio: 'inherit', env: { ...process.env, MP_SIM_FIXTURES: dir }, cwd: resolve(import.meta.dirname, '..') });
for (const f of readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
  writeFileSync(join(dir, f + '.gz'), gzipSync(readFileSync(join(dir, f)), { level: 9 }));
  unlinkSync(join(dir, f));
}
console.log(`Referenzen in ${dir}`);
