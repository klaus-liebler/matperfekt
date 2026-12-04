import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
const COLORS = SERIES;

export interface PlotSeries { x: ArrayLike<number>; y: ArrayLike<number>; label: string }

/** Zeitverläufe über einem gemeinsamen Zeitvektor (Scope, Monitor). */
export function drawScope(canvas: HTMLCanvasElement, t: number[], series: number[][], names: string[]) {
  drawPlot(canvas, series.map((y, k) => ({ x: t, y, label: names[k] ?? `u${k + 1}` })), { xUnit: ' s' });
}

const nice = (v: number) => {
  const a = Math.abs(v);
  return a !== 0 && (a >= 1e5 || a < 1e-2) ? v.toExponential(1) : v.toFixed(a >= 100 ? 0 : 2);
};

/** Liniendiagramm mit eigenem x-Vektor je Linie. */
export function drawPlot(canvas: HTMLCanvasElement, series: PlotSeries[], opts: { xUnit?: string; title?: string } = {}) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  let lo = Infinity, hi = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.y.length; i++) { const v = s.y[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < s.x.length; i++) { const v = s.x[i]; if (v < x0) x0 = v; if (v > x1) x1 = v; }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(x0)) return;
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  const L = 54, R = 10, T = opts.title ? 26 : 10, B = 24, unit = opts.xUnit ?? '';
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  g.strokeStyle = '#e3e6ec'; g.fillStyle = '#667'; g.font = '11px system-ui'; g.lineWidth = 1;
  if (opts.title) { g.font = '600 12px system-ui'; g.fillText(opts.title, L, 16); g.font = '11px system-ui'; }
  for (let i = 0; i <= 5; i++) {
    const v = lo + ((hi - lo) * i) / 5, y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(nice(v), 4, y + 4);
    const xv = x0 + ((x1 - x0) * i) / 5, x = X(xv); g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
    g.fillText(nice(xv) + unit, Math.min(x - 10, w - R - 40), h - 6);
  }
  series.forEach((s, k) => {
    const c = COLORS[k % COLORS.length];
    g.strokeStyle = c; g.lineWidth = 2; g.beginPath();
    let pen = false;
    for (let i = 0; i < s.y.length; i++) {
      const xv = s.x[i], yv = s.y[i];
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) { pen = false; continue; }
      if (pen) g.lineTo(X(xv), Y(yv)); else g.moveTo(X(xv), Y(yv));
      pen = true;
    }
    g.stroke();
    g.fillStyle = c; g.fillText(s.label, w - R - 120, T + 14 + 14 * k);
  });
}
