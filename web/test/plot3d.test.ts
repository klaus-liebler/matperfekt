// 3D-Grafik (Api/Graphics3D.cs, src/ui/plot3d.ts): Surf, Mesh, Plot3, View, Colormap, Colorbar und Contour vom Skript
// bis ins SVG; Projektion wie MATLABs view(az, el); Höhenlinien (Contourc) an einer Fläche mit bekannten Linien.
import { describe, expect, it } from 'vitest';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import type { Model } from '../src/engine/model';
import { figureSvg } from '../src/ui/figure-render';
import { colormapColor, projector } from '../src/ui/plot3d';
import './core';

async function run(source: string) {
  const out: string[] = [];
  const io: HostIO = { print: t => out.push(t), simulate: () => { throw new Error('-'); }, show: () => {}, current: () => undefined as unknown as Model };
  const { host, figures } = createScriptHost(io);
  const r = await runCSharpScript(source, host);
  if (!r.success) throw new Error(String(r.error));
  return { out, figures };
}

describe('3D-Grafik', () => {
  it('projiziert wie view(az, el)', () => {
    const r: [number, number] = [-1, 1];
    // Draufsicht: x nach rechts, y nach oben, z zum Betrachter
    const top = projector([0, 90], r, r, r);
    expect(top(1, -1, 0)[0]).toBeCloseTo(0.5);
    expect(top(-1, 1, 0)[1]).toBeCloseTo(0.5);
    expect(top(0, 0, 1)[2]).toBeCloseTo(0.4);
    // von vorn (−y): z nach oben, y vom Betrachter weg
    const front = projector([0, 0], r, r, r);
    expect(front(0, 0, 1)[1]).toBeCloseTo(0.4);
    expect(front(0, 1, 0)[2]).toBeCloseTo(-0.5);
    // Standardansicht (−37,5°, 30°): vorn die Ecke (xmin, ymin); x läuft nach rechts hinten, y nach links hinten
    const std = projector([-37.5, 30], r, r, r);
    expect(std(-1, -1, 0)[2]).toBeGreaterThan(std(1, 1, 0)[2]);
    expect(std(1, -1, -1)[0]).toBeGreaterThan(std(-1, -1, -1)[0]);
    expect(std(-1, 1, -1)[0]).toBeLessThan(std(-1, -1, -1)[0]);
  });

  it('Farbtabellen gehen von Anfang bis Ende', () => {
    expect(colormapColor('gray', 0, 0, 1)).toBe('rgb(0,0,0)');
    expect(colormapColor('gray', 1, 0, 1)).toBe('rgb(255,255,255)');
    expect(colormapColor('gray', 0.5, 0, 1)).toBe('rgb(128,128,128)');
    expect(colormapColor(undefined, 2, 0, 1)).toBe(colormapColor('parula', 1, 0, 1));
  });

  it('Surf, Plot3, View und Colorbar kommen im Diagramm an und werden gezeichnet', async () => {
    const { figures } = await run(`
      var (X, Y) = Meshgrid(Linspace(-2, 2, 21), Linspace(-1, 1, 11));
      var Z = Map2(X, Y, (x, y) => x * Exp(-x * x - y * y));
      Surf(X, Y, Z);
      var t = Linspace(0, 6, 50);
      Plot3(t.Map(Cos), t.Map(Sin), t.Map(v => v / 10), "Schraube");
      View(30, 45); Colormap("jet"); Colorbar();
      Labels(title: "Fläche", xlabel: "x", ylabel: "y"); ZLabel("z");`);
    const a = figures[0].axes[0];
    expect(a.surfaces).toHaveLength(1);
    expect(a.surfaces![0]).toMatchObject({ kind: 'surf', rows: 11, cols: 21 });
    expect(a.surfaces![0].x).toHaveLength(231);
    expect(a.lines3![0].label).toBe('Schraube');
    expect(a.view).toEqual([30, 45]);
    expect(a.colormap).toBe('jet');
    expect(a.colorbar).toBe(true);
    expect(a.zlabel).toBe('z');
    const svg = figureSvg(figures[0], 640, 400);
    // 10 · 20 Vierecke, dazu die Wände und die Farbskala
    expect((svg.match(/<path/g) ?? []).length).toBeGreaterThan(200);
    expect(svg).toContain('Schraube');
  });

  it('Mesh(Peaks()) und Fehler bei falscher Größe', async () => {
    const { figures, out } = await run(`
      var Z = Peaks(25);
      Mesh(Z);
      Print(Num(Z[12, 12]));
      try { Surf(Z, Z, Zeros(2, 2)); } catch (ArgumentException e) { Print(e.Message); }`);
    expect(figures[0].axes[0].surfaces![0]).toMatchObject({ kind: 'mesh', rows: 25, cols: 25 });
    expect(out[0]).toBe('0.98101'); // peaks(0, 0) wie MATLAB
    expect(out[1]).toMatch(/gleich groß/);
  });

  it('Contour zeichnet Höhenlinien in den Farben der Höhe; Kreise für x² + y²', async () => {
    const { figures, out } = await run(`
      var x = Linspace(-2, 2, 41);
      var (X, Y) = Meshgrid(x);
      var Z = Map2(X, Y, (a, b) => a * a + b * b);
      var c = Contour(X, Y, Z, new[] { 1.0, 2.0 });
      foreach (var l in c)
      {
        var r = Enumerable.Range(0, l.X.Length).Select(i => Math.Sqrt(l.X[i] * l.X[i] + l.Y[i] * l.Y[i])).ToArray();
        Print($"{Num(l.Level)} {l.X[0] == l.X[^1] && l.Y[0] == l.Y[^1]} {Math.Abs(r.Max() - Math.Sqrt(l.Level)) < 0.01} {Math.Abs(r.Min() - Math.Sqrt(l.Level)) < 0.01}");
      }`);
    expect(out).toEqual(['1 True True True', '2 True True True']);
    const s = figures[0].axes[0].series;
    expect(s).toHaveLength(2);
    expect(s[0].color).not.toBe(s[1].color);
    expect(s.every(x => x.nolegend)).toBe(true);
  });
});
