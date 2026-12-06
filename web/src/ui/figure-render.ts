// Diagramme aus Skripten zeichnen: Teilbild → Optionen für drawPlotOn, ganze Figure als SVG (Export, Exportgraphics).
import type { Axes, Figure } from '../script/host';
import { drawPlotOn, type PlotOptions } from './scope';
import { SvgContext } from './svg-context';

/** Optionen für drawPlot aus einem Teilbild; extra: z. B. Messlinien */
export function axesOptions(a: Axes, extra: PlotOptions = {}): PlotOptions {
  return {
    title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale,
    lines: a.lines, bands: a.bands, fills: a.fills, points: a.points, handles: a.handles, equal: a.equal,
    grid: a.grid, legend: a.legend, ylabel2: a.ylabel2, ylim2: a.ylim2, ...extra,
  };
}

/** Ganze Figure als SVG: Felder im Raster wie auf dem Bildschirm, Überschrift darüber */
export function figureSvg(f: Figure, width = 640, cellHeight = 300): string {
  const g = new SvgContext(), top = f.title ? 24 : 0, cw = width / f.cols, height = top + cellHeight * f.rows;
  if (f.title) { g.fillStyle = '#334'; g.font = '600 13px system-ui'; g.fillText(f.title, 10, 17); }
  for (const a of f.axes) {
    g.save(); g.translate(a.col * cw, top + a.row * cellHeight);
    drawPlotOn(g, cw * a.colSpan, cellHeight * a.rowSpan, a.series, axesOptions(a));
    g.restore();
  }
  return g.toString(width, height);
}
