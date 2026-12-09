// Zeichnungen in Diagrammen (src/ui/drawings.ts): Wendetangente mit Glättungsfenster an eine verrauschte Sprungantwort,
// Schnittpunkte mit den Waagerechten bei Anfangs- und Endwert → T_E und T_B. So wird es auch im Scope von Hand gemacht
// (Hilfe: docs/script-api.md, Abschnitt „Zeichnen in Diagrammen“).
import { describe, expect, it } from 'vitest';
import { crossings, curveCrossings, lineInArea, defaultTangentWindow, findInflection, fitWindow, handlesOf, infiniteLines, intersect, maxTangentWindow, paintDrawings, slopeAt, tangentLine, validDrawings, type Drawing } from '../src/ui/drawings';
import { drawPlotOn } from '../src/ui/scope';
import { parseValue } from '../src/ui/draw-tools';
import { SvgContext } from '../src/ui/svg-context';
import { EXAMPLE_STYLES, resolveAnnotations, type PlotStyle } from '../src/ui/plot-style';

/** PT2 mit zwei gleichen Zeitkonstanten T, Sprung der Höhe 1 bei tS, Verstärkung K; gleichverteiltes Rauschen ±noise (fester Startwert) */
function pt2(K: number, T: number, tS: number, noise: number) {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  const x: number[] = [], y: number[] = [];
  for (let i = 0; i <= 1500; i++) {
    const t = i * 0.01, u = Math.max(0, t - tS) / T;
    x.push(t); y.push(K * (1 - (1 + u) * Math.exp(-u)) + noise * rnd());
  }
  return { x, y };
}
const mean = (y: number[], from: number, to: number) => { const v = y.slice(from, to); return v.reduce((a, b) => a + b, 0) / v.length; };

/** Wie von Hand: Wendepunkt suchen, Waagerechte bei Anfangs- und Endwert, Schnittpunkte ablesen */
function construct(c: { x: number[]; y: number[] }, window: number) {
  const at = findInflection(c, window)!;
  const y0 = mean(c.y, 0, 90), yEnd = mean(c.y, 1300, 1501);
  const drawings: Drawing[] = [
    { kind: 'tangent', series: 0, at, from: at - window / 2, to: at + window / 2 },
    { kind: 'line', a: { x: 0, y: y0 }, b: { x: 1, y: y0 } },
    { kind: 'line', a: { x: 0, y: yEnd }, b: { x: 1, y: yEnd } },
  ];
  const xs = crossings(infiniteLines(drawings, [c])).filter(q => q.a === 0 || q.b === 0).map(q => q.x).sort((a, b) => a - b);
  return { at, drawings, TE: xs[0] - 1, TB: xs[1] - xs[0] };
}

describe('Zeichnungen: Wendetangente und Schnittpunkte', () => {
  // PT2 mit T1 = T2 = T: Wendepunkt bei T nach dem Sprung, T_E = 0,2817·T, T_B = e·T
  const K = 2, T = 1, TE = 0.28172, TB = Math.E;

  it('ohne Rauschen: T_E und T_B wie in der Tabelle für PT2', () => {
    const r = construct(pt2(K, T, 1, 0), 0.05);
    expect(r.at).toBeCloseTo(2, 1);
    expect(r.TE).toBeCloseTo(TE, 2);
    expect(r.TB).toBeCloseTo(TB, 2);
  });

  it('verrauscht (±3 % von K): mit Glättungsfenster 1 s T_E und T_B auf wenige Prozent, ohne Glättung weit daneben', () => {
    const c = pt2(K, T, 1, 0.06);
    const smooth = construct(c, 1); // am Wendepunkt ist die Kurve fast gerade: ein breites Fenster schadet kaum
    expect(Math.abs(smooth.TE - TE)).toBeLessThan(0.05);
    expect(Math.abs(smooth.TB - TB) / TB).toBeLessThan(0.05);
    const raw = construct(c, 0.02);
    expect(Math.abs(raw.TB - TB) / TB).toBeGreaterThan(0.2);
  });

  it('Ausgleichsgerade: exakt auf einer Geraden, zu schmales Fenster nimmt die Nachbarn', () => {
    const c = { x: [0, 1, 2, 3, 4], y: [1, 3, 5, 7, 9] };
    expect(fitWindow(c, 1, 3)).toMatchObject({ slope: 2, n: 3, xc: 2, yc: 5 });
    expect(fitWindow(c, 2.4, 2.6)).toMatchObject({ slope: 2, n: 2 });
    const t = tangentLine({ kind: 'tangent', series: 0, at: 2.5, from: 0, to: 4 }, c)!;
    expect(t.x).toBe(2.5); expect(t.y).toBeCloseTo(6, 10); expect(t.slope).toBeCloseTo(2, 10);
  });

  // Beispiel für die Hilfe: steile Flanke y = tanh((t − 4)/τ), τ = 0,07 s (Anstieg 10 → 90 % in rund 0,15 s), abgetastet alle
  // 1 ms über 8 s. Die Tangente berührt die Kurve im Punkt at und hat dort die Steigung der Kurve (y' = (1 − y²)/τ).
  describe('Tangente an eine steile Flanke', () => {
    const tau = 0.07, x: number[] = [], y: number[] = [];
    for (let i = 0; i <= 8000; i++) { x.push(i * 0.001); y.push(Math.tanh((i * 0.001 - 4) / tau)); }
    const c = { x, y }, exact = (t: number) => (1 - Math.tanh((t - 4) / tau) ** 2) / tau;

    it('Anfangsfenster klein: 1 % des sichtbaren Bereichs, höchstens ein Zehntel', () => {
      expect(defaultTangentWindow(c, 8)).toBeCloseTo(0.08, 10);
      expect(defaultTangentWindow({ x: [0, 1, 2], y: [0, 1, 2] }, 2)).toBe(maxTangentWindow(2)); // grob abgetastet: begrenzt
    });

    it('Steigung im Berührpunkt wie die Ableitung, Gerade geht durch den Kurvenpunkt', () => {
      const w = defaultTangentWindow(c, 8);
      for (const at of [3.9, 3.97, 4, 4.03, 4.1]) {
        const t = tangentLine({ kind: 'tangent', series: 0, at, from: at - w / 2, to: at + w / 2 }, c)!;
        expect(Math.abs(t.slope - exact(at)) / exact(4)).toBeLessThan(0.01);
        expect(Math.abs(t.y - Math.tanh((at - 4) / tau))).toBeLessThan(0.002); // 0,1 % der Höhe
      }
    });

    it('Fenster nicht mittig (nur ein Rand verschoben): Steigung trotzdem im Berührpunkt', () => {
      const s = slopeAt(c, 3.97, 3.95, 4.05)!;
      expect(Math.abs(s.slope - exact(3.97)) / exact(4)).toBeLessThan(0.01);
    });

    it('altes 4-%-Fenster mit Ausgleichsgerade war viel zu flach (so sah es im Scope aus)', () => {
      const f = fitWindow(c, 4 - 0.16, 4 + 0.16)!;
      expect(f.slope / exact(4)).toBeLessThan(0.6);
    });

    it('Wendetangente: Wendepunkt bei 4 s, Steigung 1/τ, Griffe: Berührpunkt auf der Kurve, Fensterränder unten', () => {
      const w = defaultTangentWindow(c, 8), at = findInflection(c, w)!;
      expect(at).toBeCloseTo(4, 3);
      const d: Drawing = { kind: 'tangent', series: 0, at, from: at - w / 2, to: at + w / 2 };
      expect(tangentLine(d, c)!.slope).toBeCloseTo(1 / tau, 0);
      const [m, l, r] = handlesOf(d, [c], -1.2);
      expect(m.y).toBeCloseTo(0, 3); expect([l.x, l.y, r.x, r.y]).toEqual([d.from, -1.2, d.to, -1.2]);
    });
  });

  it('Waagrechte bei 63 % des Endwerts schneidet die PT1-Sprungantwort bei der Zeitkonstante; Senkrechte gibt den Kurvenwert', () => {
    const x: number[] = [], y: number[] = [];
    for (let i = 0; i <= 1000; i++) { x.push(i * 0.01); y.push(1 - Math.exp(-(i * 0.01) / 2)); }
    const [q] = curveCrossings({ kind: 'hline', y: 1 - Math.exp(-1) }, { x, y });
    expect(q.x).toBeCloseTo(2, 3);
    expect(curveCrossings({ kind: 'vline', x: 4 }, { x, y })[0].y).toBeCloseTo(1 - Math.exp(-2), 4);
    expect(curveCrossings({ kind: 'vline', x: 40 }, { x, y })).toEqual([]);
    expect(curveCrossings({ kind: 'hline', y: 0.5 }, { x: [0, 1, 2, 3], y: [0, 1, 0, 1] }).map(p => p.x)).toEqual([0.5, 1.5, 2.5]);
    expect(validDrawings([[{ kind: 'hline', y: 1 }, { kind: 'vline', x: 2 }]])).toBe(true);
    expect(validDrawings([[{ kind: 'hline', y: 'a' }]])).toBe(false);
  });

  it('Schnittpunkte: schräg, senkrecht, parallel; Hilfslinien zählen nur mit einer Zeichnung', () => {
    expect(intersect({ x0: 0, y0: 0, slope: 1, source: 0 }, { x0: 0, y0: 2, slope: -1, source: 1 })).toEqual({ x: 1, y: 1 });
    expect(intersect({ x0: 3, y0: 0, slope: 0, vertical: true, source: 0 }, { x0: 0, y0: 1, slope: 2, source: 1 })).toEqual({ x: 3, y: 7 });
    expect(intersect({ x0: 0, y0: 0, slope: 1, source: 0 }, { x0: 0, y0: 1, slope: 1, source: 1 })).toBeUndefined();
    const lines = infiniteLines([{ kind: 'line', a: { x: 0, y: 0 }, b: { x: 2, y: 2 } }], [], [{ y: 1 }, { x: 4 }]);
    expect(crossings(lines).map(q => [q.x, q.y])).toEqual([[1, 1], [4, 4]]);
  });

  it('fallende Sprungantwort: Wendepunkt beim stärksten Abfall', () => {
    const c = pt2(-1, 1, 1, 0);
    expect(findInflection(c, 0.1)).toBeCloseTo(2, 1);
  });

  it('Export: Schnittpunkte mit Koordinaten und Abstand auf der Tangente (T_B) im SVG', () => {
    const c = pt2(K, T, 1, 0), r = construct(c, 0.05), g = new SvgContext();
    const p = drawPlotOn(g, 640, 300, [{ x: c.x, y: c.y, label: 'y' }], { xUnit: ' s' })!;
    paintDrawings(g, p, r.drawings, [c], { xUnit: ' s' });
    const svg = g.toString(640, 300);
    expect(svg).toContain('Δ = 2,718 s');
    expect(svg).toMatch(/\(1,28\d* s \| /);
    expect(svg).toContain('Fenster 0,05 s');
  });

  it('Datei: gültige Zeichnungen werden angenommen, kaputte abgelehnt', () => {
    expect(validDrawings([[{ kind: 'line', a: { x: 0, y: 1 }, b: { x: 2, y: 3 } }], [], [{ kind: 'tangent', series: 1, at: 1, from: 0.5, to: 1.5 }]])).toBe(true);
    for (const bad of [[{ kind: 'kreis' }], [[{ kind: 'line', a: { x: 0 }, b: { x: 1, y: 1 } }]], [[{ kind: 'tangent', series: -1, at: 0, from: 0, to: 1 }]], 'x'])
      expect(validDrawings(bad)).toBe(false);
  });
});

// Zeichenwerkzeuge im Plot-Stil: Linien, Schnittpunkte und Beschriftungen nehmen den Stil an (sie stehen im Export),
// Griffe und Fensterband bleiben farbig und erscheinen nur am Bildschirm. Beschriftungen weichen einander aus.
describe('Zeichnungen im Plot-Stil', () => {
  const K = 2, T = 1;
  const VIOLET = /#c026d3|192,38,211|#f472b6|244,114,182/i;
  const bericht = EXAMPLE_STYLES.find(e => e.name === 'bericht')!.style;
  const exported = (style: PlotStyle | null, handles = false) => {
    const c = pt2(K, T, 1, 0), r = construct(c, 0.05), g = new SvgContext();
    const p = drawPlotOn(g, 640, 300, [{ x: c.x, y: c.y, label: 'y' }], { xUnit: ' s', style })!;
    paintDrawings(g, p, r.drawings, [c], { xUnit: ' s', style, handles, selected: handles ? -1 : undefined });
    return g.toString(640, 300);
  };

  it('ohne Stil wie bisher: Violett, Tangente gestrichelt 7/4', () => {
    const a = resolveAnnotations(null);
    expect([a.ink, a.text, a.tangentDash, a.font]).toEqual(['#c026d3', '#1e293b', [7, 4], '11px system-ui']);
    expect(resolveAnnotations(null, true).ink).toBe('#f472b6');
    expect(exported(null)).toMatch(VIOLET);
  });

  it('Stil ohne Angaben zu Zeichnungen: Farben aus dem Text des Stils, kein Violett', () => {
    const a = resolveAnnotations({ colors: { text: '#123456' } });
    expect([a.ink, a.text, a.marker]).toEqual(['#123456', '#123456', '#123456']);
    expect(a.control).toBe('#c026d3'); // Griffe bleiben farbig
  });

  it('Stil „bericht“: Export schwarz, ohne Violett, ohne Griffe und Fensterband', () => {
    const a = resolveAnnotations(bericht);
    expect([a.ink, a.lineDash, a.tangentDash]).toEqual(['#000000', [], [6, 4]]);
    const svg = exported(bericht);
    expect(svg).not.toMatch(VIOLET);
    expect(svg).toContain('Δ = 2,718 s');
    // am Bildschirm (mit Griffen) sind Bedienhilfen farbig
    expect(exported(bericht, true)).toMatch(VIOLET);
  });

  it('dicht beieinander liegende Schnittpunkte: Beschriftungen überlappen nicht', () => {
    // zwei fast gleiche Kurven, eine Senkrechte schneidet beide 3 px auseinander
    const x = Array.from({ length: 101 }, (_, i) => i / 10), c1 = { x, y: x.map(v => v / 10) }, c2 = { x, y: x.map(v => v / 10 + 0.012) };
    const g = new SvgContext(), p = drawPlotOn(g, 640, 300, [{ ...c1, label: 'a' }, { ...c2, label: 'b' }], { xUnit: ' s' })!;
    const boxes = paintDrawings(g, p, [{ kind: 'vline', x: 5 }, { kind: 'hline', y: 0.5 }], [c1, c2], { xUnit: ' s' });
    expect(boxes.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.text} überlappt ${b.text}`).toBe(false);
    }
  });
});

describe('Wert per Tastatur (Doppelklick auf „y = …“ an Waagrechte und Senkrechte)', () => {
  it('liest Komma und Punkt, „y =“ davor und eine Einheit dahinter; Unlesbares: undefined', () => {
    expect(['0,632', '0.632', 'y = 0,632', 't = 4.5 s', '1,5 s', '-2e-3', '−3,25', '1.234,5', ',5'].map(parseValue)).toEqual([0.632, 0.632, 0.632, 4.5, 1.5, -0.002, -3.25, 1234.5, 0.5]);
    expect(parseValue('')).toBeUndefined();
    expect(parseValue('abc')).toBeUndefined();
  });
});

describe('Geraden im Zeichenbereich bei eingeschränkten Achsen (lineInArea)', () => {
  // Zeichenbereich 50…650 × 20…320 px für x in [x0, x1] und y in [0, 2]
  const plot = (x0: number, x1: number) => ({ area: { x: 50, y: 20, w: 600, h: 300 },
    px: (x: number) => 50 + (x - x0) / (x1 - x0) * 600, x: (px: number) => x0 + (px - 50) / 600 * (x1 - x0), py: (y: number) => 320 - y / 2 * 300 });
  it('Waagrechte reicht von Rand zu Rand, auch weit weg vom Ursprung (x 1000 … 1001)', () => {
    for (const [a, b] of [[0, 10], [1000, 1001], [-1e6, 1e6]]) expect(lineInArea({ x0: 0, y0: 1, slope: 0, source: 0 }, plot(a, b))).toEqual([50, 170, 650, 170]);
  });
  it('schräge Gerade wird oben und unten gekürzt, Senkrechte und Waagrechte außerhalb fallen weg', () => {
    const s = lineInArea({ x0: 5, y0: 1, slope: 1, source: 0 }, plot(0, 10))!;   // y = x − 4: y 0 bei x 4, y 2 bei x 6
    expect(s.map(v => Math.round(v))).toEqual([290, 321, 410, 19]);   // 1 px Rand über und unter dem Bereich
    expect(lineInArea({ x0: 0, y0: 5, slope: 0, source: 0 }, plot(0, 10))).toBeUndefined();
    expect(lineInArea({ x0: 20, y0: 0, slope: 0, vertical: true, source: 0 }, plot(0, 10))).toBeUndefined();
    expect(lineInArea({ x0: 2.5, y0: 0, slope: 0, vertical: true, source: 0 }, plot(0, 10))).toEqual([200, 20, 200, 320]);
  });
});
