import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
const COLORS = SERIES;

export interface PlotSeries { x: ArrayLike<number>; y: ArrayLike<number>; label: string }

/** Zeitverläufe über einem gemeinsamen Zeitvektor (Scope, Monitor). */
export function drawScope(canvas: HTMLCanvasElement, t: number[], series: number[][], names: string[]) {
  drawPlot(canvas, series.map((y, k) => ({ x: t, y, label: names[k] ?? `u${k + 1}` })), { xUnit: ' s' });
}

const nice = (v: number) => {
  const a = Math.abs(v);
  return a !== 0 && (a >= 1e5 || a < 1e-3) ? v.toExponential(1) : String(+v.toPrecision(6));
};

export interface PlotOptions {
  xUnit?: string; title?: string; xlabel?: string; ylabel?: string;
  /** feste Achsgrenzen; null = automatisch */
  xlim?: [number | null, number | null]; ylim?: [number | null, number | null];
}

/** Runde Teilstriche (1, 2, 5 · 10^n) im Bereich [a, b]. */
export function ticks(a: number, b: number, target = 5): number[] {
  const raw = (b - a) / target, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

/** Liniendiagramm mit eigenem x-Vektor je Linie. */
export function drawPlot(canvas: HTMLCanvasElement, series: PlotSeries[], opts: PlotOptions = {}) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  let lo = Infinity, hi = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.y.length; i++) { const v = s.y[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < s.x.length; i++) { const v = s.x[i]; if (v < x0) x0 = v; if (v > x1) x1 = v; }
  }
  const fix = (v: number | null | undefined, auto: number) => (v ?? null) !== null && Number.isFinite(v) ? v! : auto;
  const T = opts.title ? 26 : 10;
  if (opts.title) { g.fillStyle = '#334'; g.font = '600 12px system-ui'; g.fillText(opts.title, 54, 16); }
  if (!Number.isFinite(lo) || !Number.isFinite(x0)) {
    g.fillStyle = '#99a'; g.font = '12px system-ui'; g.fillText('keine Daten', w / 2 - 30, h / 2); return;
  }
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  lo = fix(opts.ylim?.[0], lo); hi = fix(opts.ylim?.[1], hi); x0 = fix(opts.xlim?.[0], x0); x1 = fix(opts.xlim?.[1], x1);
  if (hi <= lo) hi = lo + 1;
  if (x1 <= x0) x1 = x0 + 1;
  const L = opts.ylabel ? 68 : 54, R = 10, B = opts.xlabel ? 38 : 24, unit = opts.xUnit ?? '';
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  g.strokeStyle = '#e3e6ec'; g.fillStyle = '#667'; g.font = '11px system-ui'; g.lineWidth = 1;
  if (opts.xlabel) g.fillText(opts.xlabel, L + (w - L - R) / 2 - g.measureText(opts.xlabel).width / 2, h - 4);
  if (opts.ylabel) {
    g.save(); g.translate(12, T + (h - T - B) / 2 + g.measureText(opts.ylabel).width / 2); g.rotate(-Math.PI / 2);
    g.fillText(opts.ylabel, 0, 0); g.restore();
  }
  for (const v of ticks(lo, hi, Math.max(2, Math.min(6, Math.floor((h - T - B) / 40))))) {
    const y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.textAlign = 'right'; g.fillText(nice(v), L - 5, y + 4); g.textAlign = 'left';
  }
  for (const xv of ticks(x0, x1, Math.max(2, Math.min(8, Math.floor((w - L - R) / 90))))) {
    const x = X(xv); g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
    const txt = nice(xv) + unit;
    g.fillText(txt, Math.min(Math.max(L, x - g.measureText(txt).width / 2), w - R - g.measureText(txt).width), h - B + 16);
  }
  g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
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
  });
  g.restore();
  // Legende rechts oben mit hellem Hintergrund
  g.font = '11px system-ui';
  const lw = Math.max(0, ...series.map(s => g.measureText(s.label).width)) + 26;
  if (series.length) {
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(w - R - lw - 4, T + 4, lw, 14 * series.length + 6);
    series.forEach((s, k) => {
      const c = COLORS[k % COLORS.length], y = T + 15 + 14 * k;
      g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.moveTo(w - R - lw, y - 4); g.lineTo(w - R - lw + 16, y - 4); g.stroke();
      g.fillStyle = '#334'; g.fillText(s.label, w - R - lw + 20, y);
    });
  }
}
