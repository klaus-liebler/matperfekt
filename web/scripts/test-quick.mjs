// Schneller Testlauf für kleine Korrekturen (npm run test:quick): nur die Unit-Tests ohne .NET-Laufzeit, ohne C-Compiler
// und ohne Browser. Welche das sind, ergibt sich aus dem Inhalt der Testdateien; weitere Dateien als Argumente laufen mit.
// Alles: npm run test:full (Vitest, Doku-Beispiele, .NET, e2e). Am Board: npm run test:hw.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '../test');
const HEAVY = /from '\.\/core'|hostCc|compileCSharp|withRoslyn|dotnet|execFileSync|MT_CC|playwright/;
const quick = readdirSync(dir).filter(f => f.endsWith('.test.ts') && !HEAVY.test(readFileSync(join(dir, f), 'utf8'))).map(f => `test/${f}`);
const extra = process.argv.slice(2);
console.log(`test:quick: ${quick.length} Dateien${extra.length ? ` + ${extra.join(' ')}` : ''}`);
execFileSync('npx', ['vitest', 'run', ...quick, ...extra], { stdio: 'inherit', shell: true });
