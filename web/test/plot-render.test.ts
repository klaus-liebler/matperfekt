// Diagramme: SvgContext zeichnet dasselbe wie die Canvas (drawPlotOn), Skriptbefehle Hold, Legend, Grid, Yyaxis,
// Errorbar, Bar, Text und Exportgraphics bauen die Teilbilder richtig auf. Die Beispiele stehen auch in docs/script-api.md.
import { describe, expect, it } from 'vitest';
import { SvgContext } from '../src/ui/svg-context';
import { DARK_SERIES, drawPlotOn, drawStackedOn, type PlotSeries, type PlotOptions } from '../src/ui/scope';
import { figureSvg } from '../src/ui/figure-render';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { simulateIn } from '../src/engine/sim-core';
import { dn } from './core';

const svg = (series: PlotSeries[], opts: PlotOptions = {}) => { const g = new SvgContext(); drawPlotOn(g, 400, 300, series, opts); return g.toString(400, 300); };
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('SvgContext', () => {
  it('Pfade, Text mit Sonderzeichen, Clip, Transformation', () => {
    const g = new SvgContext();
    g.strokeStyle = 'red'; g.lineWidth = 2; g.setLineDash([4, 2]);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(10, 5); g.stroke();
    g.save(); g.beginPath(); g.rect(1, 2, 3, 4); g.clip();
    g.fillStyle = 'blue'; g.beginPath(); g.arc(5, 5, 2, 0, 2 * Math.PI); g.fill();
    g.restore();
    g.save(); g.translate(10, 20); g.rotate(-Math.PI / 2); g.font = '600 12px system-ui'; g.textAlign = 'right'; g.fillText('a < b & "c"', 0, 0); g.restore();
    const s = g.toString(50, 40);
    expect(s).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="50" height="40"/);
    expect(s).toContain('<path d="M0 0L10 5" fill="none" stroke="red" stroke-width="2" stroke-dasharray="4 2"/>');
    expect(s).toContain('<clipPath id="clip1"><path d="M1 2h3v4h-3Z"/></clipPath>');
    expect(s).toMatch(/<path d="M7 5A2 2 0 1 1 3 5A2 2 0 1 1 7 5" fill="blue" clip-path="url\(#clip1\)"\/>/);
    expect(s).toContain('font-size="12" font-weight="600" text-anchor="end" fill="#000" transform="translate(10 20)rotate(-90)">a &lt; b &amp; &quot;c&quot;</text>');
    expect(g.measureText('abcd').width).toBeCloseTo(4 * 10 * 0.55);
  });
});

describe('drawPlotOn', () => {
  const x = [0, 1, 2, 3];
  it('Legende mit Namen, Gitter aus gibt Rahmen statt Gitterlinien', () => {
    const on = svg([{ x, y: [0, 1, 4, 9], label: 'Quadrat' }]);
    const off = svg([{ x, y: [0, 1, 4, 9], label: 'Quadrat' }], { grid: false, legend: { show: true, location: 'sw' } });
    expect(on).toContain('>Quadrat</text>');
    const gridLine = /<path d="M54 [\d.]+L390 [\d.]+" fill="none" stroke="#e3e6ec"/;
    expect(on).toMatch(gridLine);
    expect(off).not.toMatch(gridLine);
    expect(off).toMatch(/<path d="M54 10h336v266h-336Z" fill="none" stroke="#667"/); // Rahmen
    expect(svg([{ x, y: x, label: 'a' }], { legend: { show: false } })).not.toContain('>a</text>');
  });
  it('Balken nebeneinander auf der Null, Fehlerbalken mit Kappen, Text ohne Marker', () => {
    const s = svg([{ x: [1, 2], y: [3, 4], label: 'A', style: 'bar' }, { x: [1, 2], y: [1, 2], label: 'B', style: 'bar' }]);
    expect(count(s, /<rect [^>]*fill="#/g)).toBeGreaterThanOrEqual(4 + 2); // 4 Balken, Legende: Hintergrund + 2 Felder
    const e = svg([{ x, y: [1, 1, 1, 1], label: 'm', style: 'errorbar', neg: [0.1, 0.1, 0.1, 0.1], pos: [0.5, 0.5, 0.5, 0.5] }]);
    expect(e).toMatch(/stroke-width="1.2"/);
    const t = svg([{ x, y: x, label: '' }], { points: [{ x: 1, y: 2, text: 'Hier', marker: 'none' }] });
    expect(t).toContain('>Hier</text>');
    expect(t).not.toMatch(/A4.5 4.5/);
  });
  it('rechte Achse: eigene Skala und Beschriftung', () => {
    const s = svg([{ x, y: [0, 1, 2, 3], label: 'links' }, { x, y: [0, 100, 200, 300], label: 'rechts', axis: 'right' }], { ylabel2: 'I in A' });
    expect(s).toContain('>I in A</text>');
    expect(s).toContain('>300</text>');
    expect(s).toContain('>3</text>');
  });
});

describe('Diagrammbefehle im Skript', () => {
  async function run(source: string) {
    const written: [string, string | Uint8Array][] = [];
    const io: HostIO = { simulate: m => simulateIn(dn, m), print: () => {}, show: () => {}, current: () => ({ blocks: [], lines: [] }) as never,
      files: {}, writeFile: (p, t) => written.push([p, t]) };
    const { host, figures } = createScriptHost(io);
    const r = await runCSharpScript(source, host);
    expect(r.success, r.error ?? '').toBe(true);
    return { figures, written };
  }

  it('Hold, Legend, Grid, Yyaxis, Errorbar, Bar, Text, Exportgraphics', async () => {
    const { figures, written } = await run(`
      var t = new[] { 0.0, 1, 2 };
      Plot(t, t, "weg");
      Hold(false);
      Plot(t, new[] { 1.0, 2, 3 });
      Legend("Drehzahl");
      Yyaxis("right");
      Errorbar(t, new[] { 5.0, 6, 7 }, new[] { 0.5, 0.5, 0.5 }, "Strom");
      YLabel("I in A"); Ylim(0, 10);
      Yyaxis("left"); YLabel("n");
      Grid("off"); Legend(true, "southwest");
      Text(1, 2, "Mitte");
      Figure("Balken");
      Bar(new[] { 3.0, 1, 2 });
      Exportgraphics("bilder/balken.svg", 500, 200);`);
    const [a] = figures[0].axes;
    expect(a.series.map(s => [s.label, s.axis ?? 'left', s.style ?? 'line'])).toEqual([['Drehzahl', 'left', 'line'], ['Strom', 'right', 'errorbar']]);
    expect(a.series[1].neg).toEqual([0.5, 0.5, 0.5]);
    expect(a).toMatchObject({ ylabel: 'n', ylabel2: 'I in A', ylim2: [0, 10], grid: false, legend: { show: true, location: 'sw' } });
    expect(a.points).toEqual([{ x: 1, y: 2, text: 'Mitte', marker: 'none' }]);
    const b = figures[1].axes[0].series[0];
    expect([b.x, b.style]).toEqual([[1, 2, 3], 'bar']);
    expect(written).toHaveLength(1);
    expect(written[0][0]).toBe('bilder/balken.svg');
    expect(written[0][1]).toMatch(/^<svg [^>]*width="500" height="224"/);
    expect(written[0][1]).toContain('>Balken</text>');
    expect(written[0][1]).toBe(figureSvg(figures[1], 500, 200));
  }, 60_000);

  it('Exportgraphics als .pdf: Vektorgrafik für LaTeX', async () => {
    const { written } = await run(`
      var t = new[] { 0.0, 1, 2 };
      Plot(t, t); Title("Rampe"); Xlabel("t in s");
      Exportgraphics("bilder/rampe.pdf", 500, 200);`);
    expect(written.map(w => w[0])).toEqual(['bilder/rampe.pdf']);
    const pdf = written[0][1] as Uint8Array;
    expect(pdf).toBeInstanceOf(Uint8Array);
    const src = new TextDecoder('latin1').decode(pdf);
    expect(src.startsWith('%PDF-1.4')).toBe(true);
    expect(src).toMatch(/\/MediaBox \[0 0 375 \d+/); // 500 px = 375 pt
  }, 60_000);

  it('Formelsatz: Interpreter je Beschriftung, Sgtitle, Legend mit "Interpreter", SVG mit Bruch', async () => {
    const { figures, written } = await run(String.raw`
      var t = new[] { 0.0, 1, 2 };
      Plot(t, t, "a"); Plot(t, t, "b");
      Title(@"Sprungantwort, \omega_0 = 2");
      YLabel(@"$\frac{y}{K}$", interpreter: "latex");
      XLabel("t_1 in s", "none");
      Legend("y", @"$\dot{y}$", "Interpreter", "LaTeX");
      Text(1, 1, @"$\sqrt{2}$", interpreter: "latex");
      Sgtitle(@"Versuch $\alpha$", "latex");
      Exportgraphics("bilder/formel.svg");`);
    const f = figures[0], [a] = f.axes;
    expect(a.interpreters).toEqual({ ylabel: 'latex', xlabel: 'none', legend: 'latex' });
    expect(a.series.map(s => s.label)).toEqual(['y', '$\\dot{y}$']);
    expect(a.points?.[0]).toMatchObject({ text: '$\\sqrt{2}$', interpreter: 'latex' });
    expect(f).toMatchObject({ title: 'Versuch $\\alpha$', interpreter: 'latex' });
    const s = written[0][1];
    expect(s).toContain('>t_1 in s</text>');                      // none: wörtlich
    expect(s).toMatch(/font-style="italic"[^>]*>K<\/text>/);        // Nenner des Bruchs kursiv
    expect(s).toContain('>α</text>');
    expect(s).not.toContain('\\frac');
    const io: HostIO = { simulate: m => simulateIn(dn, m), print: () => {}, show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, files: {}, writeFile: () => {} };
    const bad = await runCSharpScript('Title("x", interpreter: "mathml");', createScriptHost(io).host);
    expect(bad.error).toMatch(/Interpreter "mathml" gibt es nicht/);
  }, 60_000);

  it('Fehler: falsche Endung, falsche Seite, ungleich lange Fehlerbalken', async () => {
    for (const [code, msg] of [
      ['Plot(new[] { 1.0 }, new[] { 1.0 }); Exportgraphics("a.png");', /nur .svg/],
      ['Yyaxis("oben");', /nur "left" oder "right"/],
      ['Errorbar(new[] { 1.0, 2 }, new[] { 1.0, 2 }, new[] { 1.0 });', /gleich viele Werte/],
      ['Legend(true, "mitte");', /Ecke "mitte" gibt es nicht/],
      ['Exportgraphics("leer.svg");', /Kein Diagramm/],
    ] as const) {
      const io: HostIO = { simulate: m => simulateIn(dn, m), print: () => {}, show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, files: {}, writeFile: () => {} };
      const r = await runCSharpScript(code, createScriptHost(io).host);
      expect(r.success, code).toBe(false);
      expect(r.error, code).toMatch(msg);
    }
  }, 60_000);
});

describe('Scope mit einer Achse je Eingang', () => {
  it('eigene y-Achsen untereinander, gleiche Zeitachse, Farben wie im gemeinsamen Diagramm', () => {
    const t = [0, 1, 2], g = new SvgContext();
    const plots = drawStackedOn(g, 400, 300, [{ x: t, y: [0, 0.5, 1], label: 'a' }, { x: t, y: [0, 50, 100], label: 'b' }, { x: t, y: [1, 1, 1], label: 'c' }], [0, 1, 0], { dark: true, cursors: [1] });
    expect(plots).toHaveLength(2);
    expect(plots[0]!.ylim[1]).toBeLessThan(2);
    expect(plots[1]!.ylim[1]).toBeGreaterThan(100);
    expect(plots[0]!.px(1.5)).toBeCloseTo(plots[1]!.px(1.5), 9);
    // zweite Achse liegt unter der ersten
    expect(plots[1]!.py(0)).toBeGreaterThan(plots[0]!.py(0) - 1e-9);
    const out = g.toString(400, 300);
    expect(out).toContain(DARK_SERIES[1]);
    expect(out).toContain(DARK_SERIES[2]);
  });
});

describe('Histogramm', () => {
  it('Balken von Kante zu Kante, halb durchsichtig mit Rand, x-Achse über alle Kanten, y ab 0', () => {
    const g = new SvgContext();
    const p = drawPlotOn(g, 400, 300, [{ x: [1, 2, 4, 5], y: [3, 1, 2, NaN], label: 'n', style: 'hist', color: '#0000ff' }])!;
    const s = g.toString(400, 300);
    expect(count(s, /<rect [^>]*fill="rgba\(0,0,255,0.6\)"/g)).toBe(4);   // drei Balken und das Zeichen in der Legende
    expect(count(s, /<path d="M[\d.]+ [\d.]+h[\d.]+v[\d.]+h-[\d.]+Z" fill="none" stroke="#334"/g)).toBe(3);
    // die breite Klasse 2…4 ist doppelt so breit wie 1…2
    const widths = [...s.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="([\d.]+)"[^>]*rgba\(0,0,255/g)].map(m => Number(m[1]));
    expect(widths[1] / widths[0]).toBeCloseTo(2, 2);
    expect(p.xlim[0]).toBeLessThanOrEqual(1);
    expect(p.xlim[1]).toBeGreaterThanOrEqual(5);
    expect(p.ylim[0]).toBe(0);
  });

  it('Histogram aus dem Skript: Kanten und Zählung als Linie mit Stil hist', async () => {
    const io: HostIO = { simulate: m => simulateIn(dn, m), print: () => {}, show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, files: {}, writeFile: () => {} };
    const { host, figures } = createScriptHost(io);
    const r = await runCSharpScript('Histogram(new[] { 1.0, 2, 2, 3, 3, 3 }, 0, "Würfe");', host);
    expect(r.success, r.error ?? '').toBe(true);
    const s = figures[0].axes[0].series[0];
    expect(s).toMatchObject({ x: [0.5, 1.5, 2.5, 3.5], label: 'Würfe', style: 'hist' });
    expect(s.y.slice(0, 3)).toEqual([1, 2, 3]);
  }, 60_000);
});
