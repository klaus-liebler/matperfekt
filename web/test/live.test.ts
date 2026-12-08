// Live-Skripte: Aufteilung in Abschnitte, Text aus Kommentaren mit Formeln, Zuordnung von Ausgaben und Diagrammen
// über die Zeilennummern, die RunLive vor jedem Aufruf meldet.
import { describe, expect, it } from 'vitest';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import type { Model } from '../src/engine/model';
import { cellsHtml, formulaSvg, liveCells, markdown, type LivePrint } from '../src/script/live';
import { isReport, report } from '../src/script/publish';
import './core';

const SKRIPT = `// Sprungantwort eines PT1-Glieds
// mit $G(s) = \\frac{K}{1 + sT}$
var K = 2.0; var T = 0.5;
Print(K);
//%% Antwort
// - Endwert *K*
// - Zeitkonstante **T**
var G = Tf(new[] { K }, new[] { T, 1.0 });
var r = StepResponse(G, 3);
Plot(r.T, r.Y, "y");
Print(r.Y[^1]);
//%% Fehler
var a = new double[2];
Print(a[5]);`;

async function live(source: string) {
  const prints: LivePrint[] = [];
  const io: HostIO = { print: (text, line) => prints.push({ text, line: line ?? -1, kind: 'out' }), simulate: () => { throw new Error('-'); }, show: () => {}, current: () => undefined as unknown as Model };
  const { host, figures } = createScriptHost(io);
  const r = await runCSharpScript(source, host, undefined, 'RunLive');
  return { prints, figures, error: r.error ?? undefined, errorLine: r.errorLine, ok: r.success };
}

describe('Live-Skripte', () => {
  it('teilt in Abschnitte mit Text und Code', () => {
    const c = liveCells(SKRIPT);
    expect(c.map(x => x.heading)).toEqual(['', 'Antwort', 'Fehler']);
    expect(c[0].text).toBe('Sprungantwort eines PT1-Glieds\nmit $G(s) = \\frac{K}{1 + sT}$');
    expect(c[0].code).toBe('var K = 2.0; var T = 0.5;\nPrint(K);');
    expect(c[1].text).toBe('- Endwert *K*\n- Zeitkonstante **T**');
    expect([c[1].from, c[1].to]).toEqual([4, 10]);
  });

  it('Markdown-Light mit Formeln als SVG', () => {
    const h = markdown('Absatz mit `Code`\nund *mehr*\n\n- eins\n- **zwei**\n\n$$x^2$$');
    expect(h).toContain('<p>Absatz mit <code>Code</code> und <em>mehr</em></p>');
    expect(h).toContain('<ul><li>eins</li><li><strong>zwei</strong></li></ul>');
    expect(h).toContain('<div class="mp-display"><svg class="mp-formula display"');
    const f = formulaSvg('\\omega_0');
    expect(f).toMatch(/^<svg class="mp-formula" role="img" aria-label="\\omega_0"/);
    expect(f).toContain('>ω</text>');
    expect(markdown('a < b & c')).toBe('<p>a &lt; b &amp; c</p>');
  });

  it('ordnet Ausgaben, Diagramme und Laufzeitfehler den Abschnitten zu', async () => {
    const r = await live(SKRIPT);
    expect(r.ok).toBe(false);
    expect(r.prints.map(p => p.line)).toEqual([3, 10]);
    expect(r.figures).toHaveLength(1);
    expect(r.figures[0].line).toBe(9);
    const c = liveCells(SKRIPT, r);
    expect(c[0].prints.map(p => p.text)).toEqual(['2']);
    expect(c[1].prints.map(p => p.text)).toEqual([r.prints[1].text]);
    expect(Number(r.prints[1].text)).toBeCloseTo(2 * (1 - Math.exp(-6)), 4);
    expect(c[1].figures).toHaveLength(1);
    expect(c[2].error).toMatch(/Index/);
    expect(c[0].error).toBeUndefined();
  });

  it('Bericht (Publish) mit denselben Abschnitten, eigenständig und druckbar', async () => {
    const r = await live(SKRIPT);
    const html = report({ title: 'PT1 <Test>', cells: liveCells(SKRIPT, r), date: 'heute', fig: () => '<svg id="fig"></svg>' });
    expect(isReport(html)).toBe(true);
    expect(isReport('<html></html>')).toBe(false);
    expect(html).toContain('<h1>PT1 &#60;Test&#62;</h1>');
    expect(html).toContain('<h2>Antwort</h2>');
    expect(html).toContain('<pre class="out">2</pre>');
    expect(html).toContain('<figure><svg id="fig"></svg></figure>');
    expect(html).toContain('<pre class="err">');
    expect(html).toContain('@media print');
    expect(html).not.toMatch(/<script|src="http/);
  });

  it('hebt Prüfungen (Check …) und ihre Bilanz hervor', async () => {
    const src = 'Print("vorher");\nCheckNear("Endwert", 2.0, 2);\nCheckRange("Überschwingen < 10 %", 12, 0, 10);';
    const r = await live(src);
    const h = cellsHtml(liveCells(src, r), () => '');
    expect(h).toContain('<pre class="out">vorher</pre>\n<div class="mp-check ok">✓ Endwert</div>');
    expect(h).toContain('<div class="mp-check fail">✗ Überschwingen &lt; 10 %: ist 12, erlaubt [0, 10]</div>');
    expect(h).toContain('<div class="mp-check sum">☑ Prüfungen: 1 von 2 bestanden</div>');
  });

  it('maskiert Code und Ausgaben', () => {
    const c = liveCells('var b = 1 < 2;');
    c[0].prints.push({ line: 0, text: 'a & b', kind: 'out' });
    const h = cellsHtml(c, () => '');
    expect(h).toContain('<pre class="code">var b = 1 &lt; 2;</pre>');
    expect(h).toContain('<pre class="out">a &amp; b</pre>');
  });
});
