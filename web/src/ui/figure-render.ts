// Diagramme aus Skripten zeichnen: Teilbild → Optionen für drawPlotOn, ganze Figure als SVG (Export, Exportgraphics).
import type { Axes, Figure } from '../script/host';
import { drawPlotOn, type Ctx2D, type PlotOptions, type Plotted } from './scope';
import { SvgContext } from './svg-context';

/** Optionen für drawPlot aus einem Teilbild; extra: z. B. Messlinien */
export function axesOptions(a: Axes, extra: PlotOptions = {}): PlotOptions {
  return {
    title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale,
    lines: a.lines, bands: a.bands, fills: a.fills, points: a.points, handles: a.handles, equal: a.equal,
    grid: a.grid, legend: a.legend, ylabel2: a.ylabel2, ylim2: a.ylim2, ...extra,
  };
}

/** Ganze Figure in einen Zeichenkontext: Felder im Raster wie auf dem Bildschirm, Überschrift darüber.
 *  after: je Teilbild danach (Zeichnungen), mit seiner Lage in Pixeln des ganzen Bilds */
export function paintFigure(g: Ctx2D, f: Figure, width: number, cellHeight: number, after?: (axis: number, p: Plotted, a: Axes) => void) {
  const top = f.title ? 24 : 0, cw = width / f.cols;
  if (f.title) { g.fillStyle = '#334'; g.font = '600 13px system-ui'; g.fillText(f.title, 10, 17); }
  f.axes.forEach((a, k) => {
    const ox = a.col * cw, oy = top + a.row * cellHeight;
    g.save(); g.translate(ox, oy);
    const p = drawPlotOn(g, cw * a.colSpan, cellHeight * a.rowSpan, a.series, axesOptions(a));
    if (p) after?.(k, p, a);
    g.restore();
  });
  return top + cellHeight * f.rows;
}

/** Ganze Figure als SVG (Exportgraphics) */
export function figureSvg(f: Figure, width = 640, cellHeight = 300): string {
  const g = new SvgContext(), height = paintFigure(g, f, width, cellHeight);
  return g.toString(width, height);
}
