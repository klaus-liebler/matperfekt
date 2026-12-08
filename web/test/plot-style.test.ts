// Plot-Stile (*.mpstyle.json, ui/plot-style.ts): Schema-Prüfung, Vererbung vom Standard, Vorrang der Skript-Angaben,
// LineSpec wie in MATLAB, Zeichnen als SVG und Plotstyle("…") im Skript-Host. Die Beispiele hier stehen auch in docs/plot-style.md.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkStyle, dashOf, EXAMPLE_STYLES, parseLineSpec, parseStyle, resolveStyle, setPath, styleText, type PlotStyle } from '../src/ui/plot-style';
import { drawPlotOn } from '../src/ui/scope';
import { SvgContext } from '../src/ui/svg-context';
import { figureSvg } from '../src/ui/figure-render';
import { createScriptHost } from '../src/script/host';
import { kindOf, withExt } from '../src/project/files';

/** Diagramm als SVG-Text mit Stil */
const svg = (style: PlotStyle | null, opts: Parameters<typeof drawPlotOn>[4] = {}, series = [{ x: [0, 1, 2], y: [0, 1, 4], label: 'a' }, { x: [0, 1, 2], y: [1, 2, 3], label: 'b' }]) => {
  const g = new SvgContext();
  drawPlotOn(g, 400, 300, series, { title: 'T', xlabel: 'x', ylabel: 'y', ...opts, style });
  return g.toString(400, 300);
};

describe('Plot-Stil: Datei und Schema', () => {
  it('Beispiel 1: ein Stil nennt nur, was er ändert – alles andere erbt vom Standard', () => {
    const t = resolveStyle({ lines: { width: 3 }, font: { size: 14 } });
    expect(t.lineWidth).toBe(3);
    expect(t.size).toBe(14);
    expect(t.titleSize).toBe(15); // Titel eins größer, solange nicht angegeben
    expect(t.series).toEqual(resolveStyle(null).series); // Farben vom Standard
    expect(t.tickDir).toBeUndefined(); // Teilstriche wie bisher (nur ohne Gitter)
  });

  it('Beispiel 2: base "dark" macht den Stil dunkel, auch wenn der Umschalter hell ist; ohne base gilt der Umschalter', () => {
    expect(resolveStyle({ base: 'dark' }, false).dark).toBe(true);
    expect(resolveStyle({ base: 'dark' }).background).toBe('#11151c'); // dunkler Stil braucht seinen Grund auch im Export
    expect(resolveStyle({ lines: { width: 1 } }, true).dark).toBe(true);
    expect(resolveStyle({ base: 'light' }, true).dark).toBe(false);
  });

  it('Beispiel 3: Fehler im Stil werden mit Pfad gemeldet', () => {
    expect(checkStyle({ axes: { tickDir: 'oben' } })[0]).toMatch(/^axes\.tickDir: "oben" geht nicht, erlaubt: "in", "out", "both", "none"/);
    expect(checkStyle({ colors: { series: ['#00f', 'keine Farbe!'] } })[0]).toMatch(/colors\.series\[1\].*keine Farbe/);
    expect(checkStyle({ lines: { width: 'dick' } })[0]).toBe('lines.width: Zahl erwartet');
    expect(checkStyle({ achsen: {} })[0]).toMatch(/^achsen: unbekannte Angabe \(möglich: name, description, base, colors/);
    expect(checkStyle({ font: { size: 100 } })[0]).toBe('font.size: höchstens 40');
    expect(() => parseStyle('{ "name": ', 'stile/kaputt.mpstyle.json')).toThrow(/stile\/kaputt\.mpstyle\.json: kein gültiges JSON/);
  });

  it('die mitgelieferten Stile sind gültig und liegen auch in examples/stile', () => {
    for (const e of EXAMPLE_STYLES) {
      expect(checkStyle(e.style), e.name).toEqual([]);
      const file = new URL(`../../examples/stile/${e.name}.mpstyle.json`, import.meta.url);
      if (process.env.UPDATE_STYLES) { mkdirSync(new URL('.', file), { recursive: true }); writeFileSync(file, styleText(e.style)); }
      expect(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), `${e.name}: UPDATE_STYLES=1 npx vitest run test/plot-style.test.ts`).toBe(styleText(e.style));
    }
  });

  it('Endung *.mpstyle.json ist eine eigene Dateiart (auch in Unterordnern)', () => {
    expect(kindOf('stile/bericht.mpstyle.json')).toBe('plotstyle');
    expect(kindOf('daten.json')).toBeUndefined();
    expect(withExt('Mein Stil', 'plotstyle')).toBe('Mein Stil.mpstyle.json');
  });

  it('setPath (Formular): setzen, ändern, leeres Feld entfernt die Angabe samt leerer Gruppe', () => {
    let s: Record<string, unknown> = { name: 'x' };
    s = setPath(s, 'axes.tickDir', 'out');
    expect(s).toEqual({ name: 'x', axes: { tickDir: 'out' } });
    s = setPath(s, 'axes.tickDir', undefined);
    expect(s).toEqual({ name: 'x' });
  });
});

describe('LineSpec wie in MATLAB', () => {
  it('Beispiel 4: "r--o", "k:", "x", "dash"', () => {
    expect(parseLineSpec('r--o')).toEqual({ color: '#ff0000', line: '--', marker: 'o' });
    expect(parseLineSpec('k:')).toEqual({ color: '#000000', line: ':', marker: 'none' });
    expect(parseLineSpec('x')).toEqual({ line: 'none', marker: 'x' }); // nur Marker, ohne Linie
    expect(parseLineSpec('--')).toEqual({ line: '--', marker: 'none' });
    expect(parseLineSpec('dash')).toEqual({ line: '--' }); // ältere Schreibweise
    for (const word of ['stairs', 'bar', 'hist', 'errorbar', '', undefined]) expect(parseLineSpec(word)).toBeUndefined();
  });
  it('Strichmuster wachsen mit der Linienbreite; Vorgabe 2 px wie bisher [6, 4]', () => {
    expect(dashOf('--', 2)).toEqual([6, 4]);
    expect(dashOf('-', 2)).toEqual([]);
    expect(dashOf('none')).toBeNull();
  });
});

describe('Zeichnen mit Stil', () => {
  it('ohne Stil bleibt das Bild wie bisher (kein Hintergrund, Systemschrift)', () => {
    const a = svg(null), b = svg({});
    expect(a).toBe(b);
    expect(a).toContain('font-family="system-ui, Segoe UI');
  });

  it('Beispiel 5: schwarz-weiß – eine Farbe, die Linienart wechselt je Linie', () => {
    const out = svg({ colors: { series: ['#000000'] }, lines: { styles: ['-', '--'] } });
    const lines = [...out.matchAll(/<path d="M[^"]*" fill="none" stroke="#000000" stroke-width="2"( stroke-dasharray="([^"]*)")?/g)];
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.some(m => !m[2])).toBe(true); // erste Linie durchgezogen
    expect(lines.some(m => m[2] === '6 4')).toBe(true); // zweite gestrichelt
  });

  it('Beispiel 6: Schrift, Hintergrund, Zeichnungsfläche und Rahmen aus dem Stil', () => {
    const out = svg({ font: { family: 'Arial', size: 14 }, colors: { background: '#fafafa', plotArea: '#eeeeff' }, axes: { box: true, tickDir: 'out' } });
    expect(out).toContain('font-family="Arial"');
    expect(out).toContain('font-size="14"');
    expect(out).toContain('fill="#fafafa"');
    expect(out).toContain('fill="#eeeeff"');
  });

  it('Beispiel 7: Angaben im Skript gehen dem Stil vor (Grid(false), Farbe bei Plot, Legend(false))', () => {
    const style: PlotStyle = { axes: { grid: true }, colors: { series: ['#123456'] }, legend: { show: true } };
    const withScript = svg(style, { grid: false, legend: { show: false } }, [{ x: [0, 1], y: [0, 1], label: 'a', color: '#ff8800' } as never]);
    expect(withScript).toContain('stroke="#ff8800"');
    expect(withScript).not.toContain('#123456');
    expect(withScript).not.toContain('>a</text>'); // keine Legende
    const fromStyle = svg(style, {}, [{ x: [0, 1], y: [0, 1], label: 'a' }]);
    expect(fromStyle).toContain('stroke="#123456"');
  });

  it('Nebengitter und Hilfsstriche erscheinen nur, wenn der Stil sie will', () => {
    const plain = svg({ axes: { grid: true } }), minor = svg({ axes: { grid: true, minorGrid: true, minorGridStyle: ':' }, colors: { minorGrid: '#abcdef' } });
    expect(plain).not.toContain('#abcdef');
    expect(minor).toContain('stroke="#abcdef"');
  });

  it('Marker aus der Reihenfolge: höchstens etwa 25 je Linie', () => {
    const x = Array.from({ length: 500 }, (_, i) => i), out = svg({ lines: { markers: ['s'] } }, {}, [{ x, y: x.map(v => Math.sin(v / 50)), label: 'sin' }]);
    // Quadrate als geschlossene Wege: 4 Seiten je Marker in einem Pfad; der Marker-Pfad hat viele M-Befehle
    const markerPath = [...out.matchAll(/<path d="([^"]*)"/g)].map(m => m[1]).find(d => (d.match(/M/g) ?? []).length > 10 && (d.match(/M/g) ?? []).length < 40);
    expect(markerPath).toBeDefined();
  });

  it('figureSvg nimmt den Stil der Figure, auch den Hintergrund des ganzen Bilds', () => {
    const out = figureSvg({ title: 'Bild', rows: 1, cols: 1, axes: [], style: { base: 'dark', colors: { background: '#202020' } } } as never);
    expect(out).toContain('#202020');
  });
});

describe('Plotstyle("…") im Skript', () => {
  const files = {
    'stile/bericht.mpstyle.json': styleText(EXAMPLE_STYLES[0].style),
    'kaputt.mpstyle.json': '{ "axes": { "tickDir": "oben" } }',
    'messung.csv': '1,2',
  };
  it('Beispiel 8: Datei mit oder ohne Ordner und Endung; Fehler gehen ans Skript zurück', () => {
    const { host, figures } = createScriptHost({ print: () => {}, files } as never);
    expect(host('plotstyle', JSON.stringify({ name: 'bericht' }))).toBe('null');
    host('plot', JSON.stringify({ x: [0, 1], y: [0, 1], label: 'a' }));
    expect(figures[0].stylePath).toBe('stile/bericht.mpstyle.json');
    expect(figures[0].style?.lines?.styles).toEqual(['-', '--', ':', '-.']);
    expect(JSON.parse(host('plotstyle', JSON.stringify({ name: 'kaputt.mpstyle.json' }))).error).toMatch(/axes\.tickDir/);
    expect(JSON.parse(host('plotstyle', JSON.stringify({ name: 'fehlt' }))).error).toMatch(/fehlt\.mpstyle\.json.*gibt es im Projekt nicht/);
    expect(host('plotstyle', JSON.stringify({ name: 'dunkel' }))).toBe('null');
    expect(figures[0].style).toEqual({ base: 'dark' });
    host('plotstyle', JSON.stringify({ name: 'standard' }));
    expect(figures[0].style).toBeUndefined();
  });
  it('Plotstyle vor dem ersten Plot bleibt bei der neuen Figure (alte Diagramme ersetzt)', () => {
    const old = [{ title: 'alt', rows: 1, cols: 1, axes: [] }];
    const { host, figures } = createScriptHost({ print: () => {}, files } as never, old);
    host('plotstyle', JSON.stringify({ name: 'stile/bericht.mpstyle.json' }));
    host('plot', JSON.stringify({ x: [0, 1], y: [0, 1], label: 'a' }));
    expect(figures).toHaveLength(1);
    expect(figures[0].title).toBe('');
    expect(figures[0].stylePath).toBe('stile/bericht.mpstyle.json');
  });
});
