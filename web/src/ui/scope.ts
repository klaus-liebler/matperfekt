import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
/** Linienfarben auf dunklem Grund (Scope-Fenster) */
export const DARK_SERIES = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#c084fc', '#fb923c', '#2dd4bf', '#e2e8f0'];
const LIGHT = { grid: '#e3e6ec', fine: '#f0f2f5', label: '#667', text: '#334', empty: '#99a', legend: 'rgba(255,255,255,0.85)', series: SERIES as readonly string[] };
const DARK: typeof LIGHT = { grid: '#3b4252', fine: '#2a303c', label: '#aeb6c4', text: '#e5e7eb', empty: '#7b8494', legend: 'rgba(22,26,34,0.8)', series: DARK_SERIES };
/** Gezeichneter Bereich: x rechnet Pixel in x-Werte um. */
export interface Plotted {
  x(px: number): number; xlim: [number, number]; log?: boolean;
  /** y-Wert an einer Pixelzeile, und Pixel eines Datenpunkts (für Griffe) */
  y(px: number): number; ylim: [number, number];
  px(x: number): number; py(y: number): number;
}

/** style: Linie (Standard), "x"/"o" Marker, "stairs" Treppe (Halteglied), "dash" gestrichelt */
export interface PlotSeries {
  x: ArrayLike<number>; y: ArrayLike<number>; label: string; style?: string;
  /** feste Farbe statt der Reihenfolge; Linienbreite; ohne Eintrag in der Legende */
  color?: string; width?: number; nolegend?: boolean;
}
/** Hilfslinie über die ganze Breite (y) oder Höhe (x) mit Beschriftung */
export interface GuideLine { x?: number; y?: number; text?: string; color?: string }
/** Farbiges Band zwischen zwei x- oder y-Werten (Toleranzband) */
export interface Band { x?: [number, number]; y?: [number, number]; color?: string }
/** Gefüllte Fläche zwischen y0 (Zahl oder Verlauf) und y1 über x */
export interface Fill { x: ArrayLike<number>; y0: ArrayLike<number> | number; y1: ArrayLike<number>; color?: string; label?: string }
/** Beschrifteter Punkt; marker: o (Kreis, Standard), x (Kreuz), s (Quadrat) */
export interface Point { x: number; y: number; color?: string; label?: string; text?: string; marker?: 'o' | 'x' | 's' }
/** Ziehbarer Griff */
export interface Handle { id: string; x: number; y: number; color?: string; label?: string }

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
  lines?: GuideLine[];
  bands?: Band[];
  fills?: Fill[];
  points?: Point[];
  handles?: Handle[];
  /** gleicher Maßstab auf beiden Achsen (s-Ebene, Ortskurve) */
  equal?: boolean;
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
  const extend = (xv: number, v: number) => {
    if (logX) xv = xv > 0 ? Math.log10(xv) : NaN;
    if (!Number.isFinite(v) || !Number.isFinite(xv)) return;
    if (v < lo) lo = v; if (v > hi) hi = v; if (xv < x0) x0 = xv; if (xv > x1) x1 = xv;
  };
  for (const f of opts.fills ?? []) for (let i = 0; i < f.x.length; i++) { extend(f.x[i], f.y1[i]); extend(f.x[i], typeof f.y0 === 'number' ? f.y0 : f.y0[i]); }
  for (const q of [...(opts.points ?? []), ...(opts.handles ?? [])]) extend(q.x, q.y);
  const fix = (v: number | null | undefined, auto: number) => (v ?? null) !== null && Number.isFinite(v) ? v! : auto;
  const T = opts.title ? 26 : 10;
  if (opts.title) { g.fillStyle = c.text; g.font = '600 12px system-ui'; g.fillText(opts.title, 54, 16); }
  // Ohne Daten, aber mit festen Grenzen: leere Achsen zeigen (z. B. bevor Messpunkte eingetragen sind)
  const both = (l?: [number | null, number | null]) => (l && Number.isFinite(l[0]) && Number.isFinite(l[1]) ? (l as [number, number]) : undefined);
  if (!Number.isFinite(x0) && both(opts.xlim)) [x0, x1] = both(opts.xlim)!;
  if (!Number.isFinite(lo) && both(opts.ylim)) [lo, hi] = both(opts.ylim)!;
  if (!Number.isFinite(lo) || !Number.isFinite(x0)) {
    g.fillStyle = c.empty; g.font = '12px system-ui'; g.fillText('keine Daten', w / 2 - 30, h / 2); return;
  }
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  // Marker (Pole, Nullstellen) nicht am Rand abschneiden
  if (series.some(s => s.style === 'x' || s.style === 'o') || opts.points?.length || opts.handles?.length) { const px = (x1 - x0) * 0.08; x0 -= px; x1 += px; }
  lo = fix(opts.ylim?.[0], lo); hi = fix(opts.ylim?.[1], hi); x0 = fix(opts.xlim?.[0], x0); x1 = fix(opts.xlim?.[1], x1);
  if (hi <= lo) hi = lo + 1;
  if (x1 <= x0) x1 = x0 + 1;
  const L = opts.ylabel ? 68 : 54, R = 10, B = opts.xlabel ? 38 : 24, unit = opts.xUnit ?? '';
  if (opts.equal && !logX) {
    // Gleich viele Einheiten je Pixel: die knappere Achse wird um ihre Mitte erweitert
    const k = Math.max((x1 - x0) / (w - L - R), (hi - lo) / (h - T - B)), cx = (x0 + x1) / 2, cy = (lo + hi) / 2;
    x0 = cx - (k * (w - L - R)) / 2; x1 = cx + (k * (w - L - R)) / 2; lo = cy - (k * (h - T - B)) / 2; hi = cy + (k * (h - T - B)) / 2;
  }
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const lx = (v: number) => (logX ? (v > 0 ? Math.log10(v) : NaN) : v);
  // Bänder unter dem Gitter
  for (const b of opts.bands ?? []) {
    g.fillStyle = b.color ?? (opts.dark ? 'rgba(74,222,128,0.18)' : '#cdebd9');
    const bx = b.x ? [X(lx(b.x[0])), X(lx(b.x[1]))] : [L, w - R], by = b.y ? [Y(b.y[1]), Y(b.y[0])] : [T, h - B];
    const xa = Math.max(L, Math.min(bx[0], bx[1])), xb = Math.min(w - R, Math.max(bx[0], bx[1])), ya = Math.max(T, Math.min(by[0], by[1])), yb = Math.min(h - B, Math.max(by[0], by[1]));
    if (xb > xa && yb > ya) g.fillRect(xa, ya, xb - xa, yb - ya);
  }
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
  for (const f of opts.fills ?? []) {
    g.fillStyle = f.color ?? 'rgba(37,99,235,0.18)'; g.beginPath();
    const y0 = (i: number) => (typeof f.y0 === 'number' ? f.y0 : f.y0[i]);
    let first = true;
    for (let i = 0; i < f.x.length; i++) { const px = X(lx(f.x[i])), py = Y(f.y1[i]); if (!Number.isFinite(px) || !Number.isFinite(py)) continue; if (first) { g.moveTo(px, py); first = false; } else g.lineTo(px, py); }
    for (let i = f.x.length - 1; i >= 0; i--) { const px = X(lx(f.x[i])), py = Y(y0(i)); if (Number.isFinite(px) && Number.isFinite(py)) g.lineTo(px, py); }
    g.closePath(); g.fill();
  }
  g.font = '11px system-ui';
  for (const l of opts.lines ?? []) {
    g.strokeStyle = g.fillStyle = l.color ?? c.label; g.lineWidth = 1; g.setLineDash([5, 4]); g.beginPath();
    if (l.y !== undefined) { g.moveTo(L, Y(l.y)); g.lineTo(w - R, Y(l.y)); }
    if (l.x !== undefined) { g.moveTo(X(lx(l.x)), T); g.lineTo(X(lx(l.x)), h - B); }
    g.stroke(); g.setLineDash([]);
    if (l.text) {
      if (l.y !== undefined) g.fillText(l.text, L + 6, Y(l.y) - 4);
      else if (l.x !== undefined) g.fillText(l.text, X(lx(l.x)) + 4, T + 12);
    }
  }
  series.forEach((s, k) => {
    g.strokeStyle = g.fillStyle = s.color ?? c.series[k % c.series.length]; g.lineWidth = s.width ?? 2; g.beginPath();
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
  const marker = (px: number, py: number, m: string | undefined, r: number) => {
    g.beginPath();
    if (m === 'x') { g.moveTo(px - r, py - r); g.lineTo(px + r, py + r); g.moveTo(px - r, py + r); g.lineTo(px + r, py - r); g.lineWidth = 2.5; g.stroke(); }
    else if (m === 's') { g.rect(px - r, py - r, 2 * r, 2 * r); g.fill(); }
    else { g.arc(px, py, r, 0, 2 * Math.PI); g.fill(); }
  };
  for (const q of opts.points ?? []) {
    const px = X(lx(q.x)), py = Y(q.y);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    g.strokeStyle = g.fillStyle = q.color ?? c.text;
    marker(px, py, q.marker, 4.5);
    if (q.text) { g.font = '11px system-ui'; g.fillText(q.text, px + 7, py - 6); }
  }
  for (const q of opts.handles ?? []) {
    const px = X(lx(q.x)), py = Y(q.y);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    g.fillStyle = q.color ?? '#2563eb'; g.strokeStyle = opts.dark ? '#111' : 'white'; g.lineWidth = 2;
    g.beginPath(); g.arc(px, py, 7, 0, 2 * Math.PI); g.fill(); g.stroke();
    if (q.label) { g.fillStyle = c.text; g.font = '11px system-ui'; g.fillText(q.label, px + 10, py - 8); }
  }
  g.strokeStyle = '#ef4444'; g.lineWidth = 1;
  for (const c of opts.cursors ?? []) { const v = logX ? Math.log10(c) : c; g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), h - B); g.stroke(); }
  g.restore();
  // Legende rechts oben mit hellem Hintergrund
  g.font = '11px system-ui';
  // Linien mit Namen und Punkte mit label (Marker in der Legende)
  const shown: { label: string; color: string; style?: string; point?: Point }[] = [
    ...series.map((s, k) => ({ s, k })).filter(e => !e.s.nolegend && e.s.label).map(({ s, k }) => ({ label: s.label, color: s.color ?? c.series[k % c.series.length], style: s.style })),
    ...(opts.points ?? []).filter(q => q.label).map(q => ({ label: q.label!, color: q.color ?? c.text, point: q })),
  ];
  const lw = Math.max(0, ...shown.map(e => g.measureText(e.label).width)) + 26;
  if (shown.length) {
    g.fillStyle = c.legend; g.fillRect(w - R - lw - 4, T + 4, lw, 14 * shown.length + 6);
    shown.forEach((s, k) => {
      const y = T + 15 + 14 * k;
      g.strokeStyle = g.fillStyle = s.color; g.lineWidth = 2; g.beginPath();
      if (s.point) marker(w - R - lw + 8, y - 4, s.point.marker, 4);
      else {
        if (s.style === 'x') { g.moveTo(w - R - lw + 4, y - 8); g.lineTo(w - R - lw + 12, y); g.moveTo(w - R - lw + 4, y); g.lineTo(w - R - lw + 12, y - 8); }
        else if (s.style === 'o') g.arc(w - R - lw + 8, y - 4, 4, 0, 2 * Math.PI);
        else { g.setLineDash(s.style === 'dash' ? [4, 3] : []); g.moveTo(w - R - lw, y - 4); g.lineTo(w - R - lw + 16, y - 4); }
        g.stroke(); g.setLineDash([]);
      }
      g.fillStyle = c.text; g.fillText(s.label, w - R - lw + 20, y);
    });
  }
  // Werte auf der x-Achse wie in den Daten, auch bei log. Achse
  const real = (v: number) => (logX ? Math.pow(10, v) : v);
  return {
    x: px => real(x0 + Math.min(1, Math.max(0, (px - L) / (w - L - R))) * (x1 - x0)), xlim: [real(x0), real(x1)], log: logX,
    y: py => lo + (1 - Math.min(1, Math.max(0, (py - T) / (h - T - B)))) * (hi - lo), ylim: [lo, hi],
    px: v => X(lx(v)), py: Y,
  };
}
