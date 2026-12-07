// Rechnet der Interpreter für C#-Blöcke (firmware/common/mp_vm.c) wie die echten C#-Blöcke?
// Die Sollwerte und den Bytecode schreibt dotnet/MatPerfekt.Tests/DeviceCodeTests.cs nach fixtures/cs-device.json.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hostCc } from './host-cc';
import { beforeAll, describe, expect, it } from 'vitest';

const fw = resolve(__dirname, '../../firmware');
interface Case { name: string; program: number[]; params: number[]; states: number; init: number[]; y: number[]; dx: number[][] }
const { cases } = JSON.parse(readFileSync(join(__dirname, 'fixtures/cs-device.json'), 'utf8')) as { cases: Case[] };

let exe = '';
beforeAll(() => {
  exe = hostCc().build(join(mkdtempSync(join(tmpdir(), 'vm-')), 'vm'), ['-std=gnu11', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(fw, 'common'),
    join(fw, 'test/vm_harness.c'), join(fw, 'common/mp_vm.c'), '-lm']);
}, 120000);

const run = (input: string) =>
  hostCc().run(exe, [], input).toString().trimEnd().split('\n').map(l => l.trim());

/** Eingänge und Zustände je Schritt wie in DeviceCodeTests.cs */
function steps(c: Case) {
  return c.y.map((_, k) => {
    const t = k * 0.01;
    return [t, 0.9 * Math.sin(1.3 * t + 0.2), 0.7 * Math.cos(2.1 * t), 0.5 * Math.sin(0.7 * t) - 0.2, ...Array.from({ length: c.states }, (_, i) => 0.3 * Math.sin(t + i))];
  });
}
const input = (program: number[], params: number[], rows: number[][]) =>
  [program.length, ...program, '\n', params.length, ...params, '\n', rows.length, '\n', ...rows.map(r => r.join(' ') + '\n')].join(' ');

describe('C#-Blöcke auf dem Gerät', () => {
  it.each(cases.map(c => [c.name, c] as const))('%s rechnet wie in C#', (_, c) => {
    const out = run(input(c.program, c.params, steps(c)));
    expect(out[0]).not.toMatch(/Fehler/);
    const near = (a: number, b: number, what: string) => expect(Math.abs(a - b), `${what}: ${a} statt ${b}`).toBeLessThan(2e-4 * Math.max(1, Math.abs(b)));
    out[0].split(' ').filter(Boolean).map(Number).forEach((v, i) => near(v, c.init[i], 'Anfangszustand'));
    expect(out.length).toBe(c.y.length + 1);
    c.y.forEach((y, k) => {
      const row = out[k + 1].split(' ').map(Number);
      near(row[0], y, `Ausgang in Schritt ${k}`);
      c.dx[k]?.forEach((d, i) => near(row[1 + i], d, `Ableitung ${i} in Schritt ${k}`));
    });
  });

  it('weist beschädigten Bytecode ab', () => {
    const good = cases.find(c => c.name === 'PT2')!.program;
    const check = (p: number[]) => run(input(p, [1, 0.3, 2], [[0, 0, 0, 0, 0, 0]]))[0];
    expect(check(good)).not.toMatch(/Fehler/);
    const head = 12 + 4 * good[4];
    expect(check([2, ...good.slice(1)])).toMatch(/passt nicht zur Firmware/);
    expect(check(good.slice(0, -1))).toMatch(/beschädigt/);            // letzter Befehl fehlt
    const p = [...good]; p[head] = 99;                                    // unbekannter Befehl
    expect(check(p)).toMatch(/beschädigt/);
    const q = [...good]; const ld = q.indexOf(2, head); q[ld + 1] = 200;  // Platz außerhalb
    expect(check(q)).toMatch(/beschädigt/);
  });

  it('bricht Endlosschleifen ab', () => {
    // Init: keiner, Output: JMP auf sich selbst
    const loop = [1, 0, 0, 0, 1, 0, 255, 255, 0, 0, 255, 255, 0, 0, 0, 0, 17, 0, 0];
    expect(run(input(loop, [], [[0, 0, 0, 0]]))[1]).toBe('Fehler: Output');
  });
});
