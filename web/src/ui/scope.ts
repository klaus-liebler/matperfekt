import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
/** Linienfarben auf dunklem Grund (Scope-Fenster) */
export const DARK_SERIES = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#c084fc', '#fb923c', '#2dd4bf', '#e2e8f0'];
const LIGHT = { grid: '#e3e6ec', fine: '#f0f2f5', label: '#667', text: '#334', empty: '#99a', legend: 'rgba(255,255,255,0.85)', series: SERIES as readonly string[] };
const DARK: typeof LIGHT = { grid: '#3b4252', fine: '#2a303c', label: '#aeb6c4', text: '#e5e7eb', empty: '#7b8494', legend: 'rgba(22,26,34,0.8)', series: DARK_SERIES };
/** Gezeichneter Bereich: x rechnet Pixel in x-Werte um. */
export interface Plotted { x(px: number): number; xlim: [number, number]; log?: boolean }

/** style: Linie (Standard), "x"/"o" Marker, "stairs" Treppe (Halteglied), "dash" gestrichelt */
export interface PlotSeries { x: ArrayLike<number>; y: ArrayLike<number>; label: string; style?: string }

/** Zeitverläufe über einem gemeinsamen Zeitvektor (Scope, Monitor). */
export function drawScope(canvas: HTMLCanvasElement, t: number[], series: number[][], names: string[], cursor?: number) {
  drawPlot(canvas, series.map((y, k) => ({ x: t, y, label: names[k] ?? `u${k + 1}` })), { xUnit: ' s', cursors: cursor === undefined ? [] : [cursor] });
}

const nice = (v: number) => {
  const a = Math.abs(v);
  return a !== 0 && (a >= 1e5 || a < 1e-3) ? v.toExponential(1) : String(+v.toPrecision(6));
};

export interface PlotOptions {
  xUnit?: string; title?: string; xlabel?: string; ylabel?: string;
  /** feste Achsgrenzen; null = automatisch */
  xlim?: [number | null, number | null]; ylim?: [number | null, number | null];
  /** logarithmische x-Achse (Bode-Diagramm) */
  xscale?: 'linear' | 'log';
  /** senkrechte Linien (x-Werte wie in den Daten, auch bei log. Achse) */
  cursors?: number[];
  dark?: boolean;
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
export function drawPlot(canvas: HTMLCanvasElement, input: PlotSeries[], opts: PlotOptions = {}): Plotted | undefined {
  const c = opts.dark ? DARK : LIGHT;
  const logX = opts.xscale === 'log';
  // Bei log. Achse wird intern mit log10(x) gerechnet; x ≤ 0 fällt weg
  const series = logX ? input.map(s => ({ ...s, x: Array.from(s.x, v => (v > 0 ? Math.log10(v) : NaN)) })) : input;
  if (logX && opts.xlim) opts = { ...opts, xlim: opts.xlim.map(v => (v !== null && v > 0 ? Math.log10(v) : null)) as [number | null, number | null] };
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  let lo = Infinity, hi = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.y.length; i++) {
      const v = s.y[i], xv = s.x[i];
      if (!Number.isFinite(v) || !Number.isFinite(xv)) continue;
      if (v < lo) lo = v; if (v > hi) hi = v; if (xv < x0) x0 = xv; if (xv > x1) x1 = xv;
    }
  }
  const fix = (v: number | null | undefined, auto: number) => (v ?? null) !== null && Number.isFinite(v) ? v! : auto;
  const T = opts.title ? 26 : 10;
  if (opts.title) { g.fillStyle = c.text; g.font = '600 12px system-ui'; g.fillText(opts.title, 54, 16); }
  if (!Number.isFinite(lo) || !Number.isFinite(x0)) {
    g.fillStyle = c.empty; g.font = '12px system-ui'; g.fillText('keine Daten', w / 2 - 30, h / 2); return;
  }
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  // Marker (Pole, Nullstellen) nicht am Rand abschneiden
  if (series.some(s => s.style === 'x' || s.style === 'o')) { const px = (x1 - x0) * 0.08; x0 -= px; x1 += px; }
  lo = fix(opts.ylim?.[0], lo); hi = fix(opts.ylim?.[1], hi); x0 = fix(opts.xlim?.[0], x0); x1 = fix(opts.xlim?.[1], x1);
  if (hi <= lo) hi = lo + 1;
  if (x1 <= x0) x1 = x0 + 1;
  const L = opts.ylabel ? 68 : 54, R = 10, B = opts.xlabel ? 38 : 24, unit = opts.xUnit ?? '';
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  g.strokeStyle = c.grid; g.fillStyle = c.label; g.font = '11px system-ui'; g.lineWidth = 1;
  if (opts.xlabel) g.fillText(opts.xlabel, L + (w - L - R) / 2 - g.measureText(opts.xlabel).width / 2, h - 4);
  if (opts.ylabel) {
    g.save(); g.translate(12, T + (h - T - B) / 2 + g.measureText(opts.ylabel).width / 2); g.rotate(-Math.PI / 2);
    g.fillText(opts.ylabel, 0, 0); g.restore();
  }
  for (const v of ticks(lo, hi, Math.max(2, Math.min(6, Math.floor((h - T - B) / 40))))) {
    const y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.textAlign = 'right'; g.fillText(nice(v), L - 5, y + 4); g.textAlign = 'left';
  }
  if (logX) {
    // Zwischenlinien bei 2…9 · 10^k
    g.strokeStyle = c.fine;
    for (let d = Math.floor(x0); d < x1; d++)
      for (let m = 2; m <= 9; m++) {
        const lv = d + Math.log10(m);
        if (lv <= x0 || lv >= x1) continue;
        const x = X(lv); g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
      }
    g.strokeStyle = c.grid;
  }
  const xticks = logX
    ? (() => { const out: number[] = []; const step = Math.max(1, Math.ceil((x1 - x0) / 8)); for (let d = Math.ceil(x0 - 1e-9); d <= x1 + 1e-9; d += step) out.push(d); return out; })()
    : ticks(x0, x1, Math.max(2, Math.min(8, Math.floor((w - L - R) / 90))));
  for (const xv of xticks) {
    const x = X(xv); g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
    const txt = (logX ? nice(Math.pow(10, xv)) : nice(xv)) + unit;
    g.fillText(txt, Math.min(Math.max(L, x - g.measureText(txt).width / 2), w - R - g.measureText(txt).width), h - B + 16);
  }
  g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
  series.forEach((s, k) => {
    g.strokeStyle = g.fillStyle = c.series[k % c.series.length]; g.lineWidth = 2; g.beginPath();
    if (s.style === 'x' || s.style === 'o') {
      for (let i = 0; i < s.y.length; i++) {
        const xv = s.x[i], yv = s.y[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        const px = X(xv), py = Y(yv);
        if (s.style === 'x') { g.moveTo(px - 4, py - 4); g.lineTo(px + 4, py + 4); g.moveTo(px - 4, py + 4); g.lineTo(px + 4, py - 4); }
        else { g.moveTo(px + 4, py); g.arc(px, py, 4, 0, 2 * Math.PI); }
      }
      g.stroke();
      return;
    }
    g.setLineDash(s.style === 'dash' ? [6, 4] : []);
    let pen = false, prevY = 0;
    for (let i = 0; i < s.y.length; i++) {
      const xv = s.x[i], yv = s.y[i];
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) { pen = false; continue; }
      if (pen && s.style === 'stairs') g.lineTo(X(xv), prevY);
      if (pen) g.lineTo(X(xv), Y(yv)); else g.moveTo(X(xv), Y(yv));
      pen = true; prevY = Y(yv);
    }
    g.stroke();
    g.setLineDash([]);
  });
  g.strokeStyle = '#ef4444'; g.lineWidth = 1;
  for (const c of opts.cursors ?? []) { const v = logX ? Math.log10(c) : c; g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), h - B); g.stroke(); }
  g.restore();
  // Legende rechts oben mit hellem Hintergrund
  g.font = '11px system-ui';
  const lw = Math.max(0, ...series.map(s => g.measureText(s.label).width)) + 26;
  if (series.length) {
    g.fillStyle = c.legend; g.fillRect(w - R - lw - 4, T + 4, lw, 14 * series.length + 6);
    series.forEach((s, k) => {
      const y = T + 15 + 14 * k;
      g.strokeStyle = c.series[k % c.series.length]; g.lineWidth = 2; g.beginPath();
      if (s.style === 'x') { g.moveTo(w - R - lw + 4, y - 8); g.lineTo(w - R - lw + 12, y); g.moveTo(w - R - lw + 4, y); g.lineTo(w - R - lw + 12, y - 8); }
      else if (s.style === 'o') g.arc(w - R - lw + 8, y - 4, 4, 0, 2 * Math.PI);
      else { g.setLineDash(s.style === 'dash' ? [4, 3] : []); g.moveTo(w - R - lw, y - 4); g.lineTo(w - R - lw + 16, y - 4); }
      g.stroke(); g.setLineDash([]);
      g.fillStyle = c.text; g.fillText(s.label, w - R - lw + 20, y);
    });
  }
  // Werte auf der x-Achse wie in den Daten, auch bei log. Achse
  const real = (v: number) => (logX ? Math.pow(10, v) : v);
  return { x: px => real(x0 + Math.min(1, Math.max(0, (px - L) / (w - L - R))) * (x1 - x0)), xlim: [real(x0), real(x1)], log: logX };
}
