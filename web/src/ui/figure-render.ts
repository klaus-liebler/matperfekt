// Diagramme aus Skripten zeichnen: Teilbild → Optionen für drawPlotOn, ganze Figure als SVG (Export, Exportgraphics).
import type { Axes, Figure, Group, Series } from '../script/host';
import { drawPlotOn, type Ctx2D, type PlotOptions, type PlotSeries, type Plotted } from './scope';
import { PdfContext } from './pdf-context';
import { SvgContext } from './svg-context';
import { richBox } from './mathtext';
import { resolveStyle, type PlotStyle } from './plot-style';

/** Matrix einer Gruppe samt ihrer übergeordneten (4×4 zeilenweise); null: verborgen oder unbekannt */
function worldMatrix(groups: Group[], id: string, depth = 0): number[] | null {
  const g = groups.find(x => x.id === id);
  if (!g || g.visible === false || depth > 32) return null;
  if (!g.parent) return g.matrix;
  const p = worldMatrix(groups, g.parent, depth + 1);
  if (!p) return null;
  const m = new Array<number>(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) m[i * 4 + j] += p[i * 4 + k] * g.matrix[k * 4 + j];
  return m;
}

/** Punkte durch die Matrix (z = 0, gezeichnet wird x/y) */
function apply(m: number[], x: ArrayLike<number>, y: ArrayLike<number>): { x: number[]; y: number[] } {
  const ox: number[] = [], oy: number[] = [];
  for (let i = 0; i < x.length; i++) { ox.push(m[0] * x[i] + m[1] * y[i] + m[3]); oy.push(m[4] * x[i] + m[5] * y[i] + m[7]); }
  return { x: ox, y: oy };
}

/** Kinder von Gruppen (Hgtransform) an ihre Stelle bringen; verborgene fallen weg */
function placed<T extends { parent?: string }>(a: Axes, items: T[] | undefined, move: (t: T, m: number[]) => T): T[] | undefined {
  if (!items || !a.groups?.length || !items.some(t => t.parent)) return items;
  const out: T[] = [];
  for (const t of items) {
    if (!t.parent) { out.push(t); continue; }
    const m = worldMatrix(a.groups, t.parent);
    if (m) out.push(move(t, m));
  }
  return out;
}

/** Linien eines Teilbilds, Kinder von Gruppen schon transformiert */
export function seriesOf(a: Axes): PlotSeries[] {
  return placed<Series>(a, a.series, (s, m) => ({ ...s, ...apply(m, s.x, s.y) }))!;
}

/** 3D-Diagramm (Surf, Mesh, Plot3)? */
export const is3d = (a: Axes) => !!(a.surfaces?.length || a.lines3?.length);

/** Optionen für drawPlot aus einem Teilbild; extra: z. B. Messlinien */
export function axesOptions(a: Axes, extra: PlotOptions = {}): PlotOptions {
  // Formelsatz: im Skript angegeben, sonst aus dem Stil, sonst "tex" wie MATLAB
  const tex = extra.style?.font?.interpreter ?? 'tex';
  return {
    title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale,
    lines: a.lines, bands: a.bands, fills: a.fills, handles: a.handles, equal: a.equal,
    patches: placed(a, a.patches, (p, m) => ({ ...p, ...apply(m, p.x, p.y) })),
    points: placed(a, a.points, (q, m) => { const r = apply(m, [q.x], [q.y]); return { ...q, x: r.x[0], y: r.y[0] }; }),
    grid: a.grid, legend: a.legend, ylabel2: a.ylabel2, ylim2: a.ylim2,
    interpreters: { title: tex, xlabel: tex, ylabel: tex, ylabel2: tex, legend: tex, text: tex, ...a.interpreters },
    ...(is3d(a) ? { three: {
      view: a.view ?? [-37.5, 30], surfaces: a.surfaces ?? [], lines: a.lines3 ?? [], title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, zlabel: a.zlabel,
      xlim: a.xlim, ylim: a.ylim, zlim: a.zlim, colormap: a.colormap, colorbar: a.colorbar, grid: a.grid,
      interpreters: { title: a.interpreters?.title ?? tex, xlabel: a.interpreters?.xlabel ?? tex, ylabel: a.interpreters?.ylabel ?? tex, zlabel: tex },
    } } : {}), ...extra,
  };
}

/** Ganze Figure in einen Zeichenkontext: Felder im Raster wie auf dem Bildschirm, Überschrift darüber.
 *  after: je Teilbild danach (Zeichnungen), mit seiner Lage in Pixeln des ganzen Bilds */
/** style: Plot-Stil (Vorgabe der der Figure, Plotstyle im Skript); null: ohne Stil */
export function paintFigure(g: Ctx2D, f: Figure, width: number, cellHeight: number, after?: (axis: number, p: Plotted, a: Axes) => void, style: PlotStyle | null | undefined = f.style) {
  const top = figureTop(f, style), cw = width / f.cols, c = resolveStyle(style);
  if (c.background) { g.fillStyle = c.background; g.fillRect(0, 0, width, top + cellHeight * f.rows); }
  if (f.title) { g.fillStyle = c.text; g.font = titleFont(style); const b = richBox(g, f.title, f.interpreter); b.draw(g, 10, Math.max(17, Math.ceil(b.a + 6))); }
  f.axes.forEach((a, k) => {
    const ox = a.col * cw, oy = top + a.row * cellHeight;
    g.save(); g.translate(ox, oy);
    const p = drawPlotOn(g, cw * a.colSpan, cellHeight * a.rowSpan, seriesOf(a), axesOptions(a, { style }));
    if (p) after?.(k, p, a);
    g.restore();
  });
  return top + cellHeight * f.rows;
}

/** Schrift der Figure-Überschrift (Sgtitle): eins größer als die Titel der Teilbilder */
export function titleFont(style?: PlotStyle | null): string {
  const c = resolveStyle(style);
  return `${c.titleWeight ? c.titleWeight + ' ' : ''}${c.titleSize + 1}px ${c.family}`;
}

/** Höhe der Überschrift über den Teilbildern: 24 px, mehr bei Formeln mit Brüchen */
export function figureTop(f: Figure, style: PlotStyle | null | undefined = f.style): number {
  if (!f.title) return 0;
  const g = new SvgContext(); g.font = titleFont(style);
  const b = richBox(g, f.title, f.interpreter);
  return Math.max(24, Math.ceil(b.a + b.d + 10));
}

/** Ganze Figure als PDF-Vektorgrafik (Exportgraphics mit .pdf, LaTeX-Editor) */
export function figurePdf(f: Figure, width = 640, cellHeight = 300, style: PlotStyle | null | undefined = f.style): Uint8Array {
  // Höhe erst nach dem Zeichnen bekannt: einmal ins Leere zeichnen, dann in der richtigen Größe
  const height = paintFigure(new SvgContext(), f, width, cellHeight, undefined, style);
  const g = new PdfContext(width, height);
  paintFigure(g, f, width, cellHeight, undefined, style);
  return g.toBytes(resolveStyle(style).background ?? 'white');
}

/** Ganze Figure als SVG (Exportgraphics) */
export function figureSvg(f: Figure, width = 640, cellHeight = 300, style: PlotStyle | null | undefined = f.style): string {
  const g = new SvgContext(), height = paintFigure(g, f, width, cellHeight, undefined, style);
  return g.toString(width, height, resolveStyle(style).background ?? 'white');
}
