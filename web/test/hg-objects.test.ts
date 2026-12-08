// Grafikobjekte wie in MATLAB (Api/Hg.cs): Patch, Hgtransform/Makehgtform, Animatedline, Drawnow; Darstellung mit
// Transformationen (ui/figure-render.ts) und Beispiel examples/skripte/16-segelboot-plot.cs mit echtem Simulationskern.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type Figure, type HostIO } from '../src/script/host';
import { advanceIn, simulateIn, startIn, tuneIn } from '../src/engine/sim-core';
import { axesOptions, figureSvg, seriesOf } from '../src/ui/figure-render';
import { withAlpha } from '../src/ui/scope';
import { dn } from './core';

async function run(source: string) {
  const printed: string[] = [], snapshots: Figure[][] = [];
  let paused = 0;
  const io: HostIO = {
    simulate: m => simulateIn(dn, m), start: m => startIn(dn, m), advance: s => advanceIn(dn, s), tune: m => tuneIn(dn, m),
    print: s => printed.push(s), show: () => {}, current: () => ({ stopTime: 1, step: 0.01, blocks: [], lines: [] }) as never,
    drawnow: f => snapshots.push(structuredClone(f)), pause: s => { paused += s; },
  };
  const { host, figures } = createScriptHost(io);
  const r = await runCSharpScript(source, host);
  const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => `Zeile ${d.line}: ${d.message}`);
  return { ok: r.success, error: r.error ?? errors.join('; '), printed, figures, snapshots, paused };
}

describe('Grafikobjekte', () => {
  it('Makehgtform: Reihenfolge wie MATLAB (letzte wirkt zuerst)', async () => {
    const r = await run(`
      var M = Makehgtform("translate", new[] { 1.0, 2, 0 }, "zrotate", Math.PI / 2);
      var p = M * Mat("1; 0; 0; 1");
      Print($"{p[0,0]:F6} {p[1,0]:F6}");
      var S = Makehgtform("scale", 2.0) * Mat("1; 1; 1; 1");
      Print($"{S[0,0]} {S[2,0]}");`);
    expect(r.ok, r.error).toBe(true);
    expect(r.printed[0]).toBe('1.000000 3.000000');
    expect(r.printed[1]).toBe('2 2');
  }, 60_000);

  it('Makehgtform meldet falsche Angaben', async () => {
    const r = await run(`Makehgtform("drehen", 1.0);`);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/drehen/);
  }, 60_000);

  it('Patch, Gruppe mit Kindern und wachsende Linie', async () => {
    const r = await run(`
      var t = Hgtransform();
      var p = Patch(t, new[] { 0.0, 1, 0 }, new[] { 0.0, 0, 1 }, "red", "none", 0.5);
      Plot(t, new[] { 0.0, 1 }, new[] { 0.0, 0 }, "#00f");
      Text(t, 1, 0, "Spitze");
      var a = Animatedline("#888", maxPoints: 3);
      for (int i = 0; i < 5; i++) a.AddPoints(i, i * i);
      t.Matrix = Makehgtform("translate", new[] { 10.0, 0, 0 }, "zrotate", Math.PI / 2);
      Drawnow(); Drawnow();
      Pause(0.25);`);
    expect(r.ok, r.error).toBe(true);
    const ax = r.figures[0].axes[0];
    expect(ax.groups).toHaveLength(1);
    expect(ax.patches?.[0]).toMatchObject({ color: 'red', edge: 'none', alpha: 0.5, parent: ax.groups![0].id });
    const line = ax.series.find(s => s.max === 3)!;
    expect(line.x).toEqual([2, 3, 4]);
    expect(line.y).toEqual([4, 9, 16]);
    // Kinder transformiert: (1|0) → um 90° gedreht (0|1), verschoben (10|1)
    const o = axesOptions(ax);
    expect(o.patches![0].x[1]).toBeCloseTo(10); expect(o.patches![0].y[1]).toBeCloseTo(1);
    expect(o.points![0].x).toBeCloseTo(10); expect(o.points![0].y).toBeCloseTo(1);
    const s = seriesOf(ax).find(x => x.color === '#00f')!;
    expect(s.x[1]).toBeCloseTo(10); expect(s.y[1]).toBeCloseTo(1);
    // Zweites Drawnow ohne Änderung schickt nichts
    expect(r.snapshots).toHaveLength(1);
    expect(r.paused).toBeCloseTo(0.25);
    // Verborgene Gruppe: Kinder fallen weg
    ax.groups![0].visible = false;
    expect(axesOptions(ax).patches).toHaveLength(0);
    expect(figureSvg(r.figures[0])).toContain('<svg');
  }, 60_000);

  it('verschachtelte Gruppen multiplizieren ihre Matrizen', async () => {
    const r = await run(`
      var a = Hgtransform(); var b = Hgtransform(a);
      Plot(b, new[] { 1.0 }, new[] { 0.0 });
      a.Matrix = Makehgtform("translate", new[] { 5.0, 0, 0 });
      b.Matrix = Makehgtform("zrotate", Math.PI);`);
    expect(r.ok, r.error).toBe(true);
    const s = seriesOf(r.figures[0].axes[0])[0];
    expect(s.x[0]).toBeCloseTo(4); expect(s.y[0]).toBeCloseTo(0);
  }, 60_000);

  it('Deckkraft als rgba', () => {
    expect(withAlpha('#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(withAlpha('#0f0', 0.25)).toBe('rgba(0,255,0,0.25)');
    expect(withAlpha('b', 0.3)).toBe('rgba(0,0,255,0.3)');
    expect(withAlpha('rgb(1, 2, 3)', 0.1)).toBe('rgba(1,2,3,0.1)');
    expect(withAlpha('#123456', 1)).toBe('#123456');
  });

  it('Beispiel 16-segelboot-plot: Boot driftet mit Wind weg, Autopilot holt es zurück', async () => {
    const src = readFileSync(resolve(import.meta.dirname, '../../examples/skripte/16-segelboot-plot.cs'), 'utf8');
    const r = await run(src);
    expect(r.ok, r.error).toBe(true);
    const ax = r.figures[0].axes[0];
    expect(ax.patches).toHaveLength(2);
    expect(ax.groups).toHaveLength(2);
    expect(ax.series.find(s => s.max === 400)!.x.length).toBe(400);
    expect(r.snapshots.length).toBeGreaterThan(100);
    // Abstand: nach 20 s weit weg (Steuern mit Wind), am Ende nah an der Route
    const drift = (f: Figure[]) => Math.abs(f[0].axes[0].groups![0].matrix[7]);
    expect(drift(r.snapshots[Math.floor(r.snapshots.length * 20 / 50) - 1])).toBeGreaterThan(5);
    expect(drift(r.figures)).toBeLessThan(2);
    expect(r.printed.at(-1)).toMatch(/Abstand zur Sollroute/);
  }, 120_000);
});
