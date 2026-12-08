import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
import { fillRich, richBox, type Interpreter } from './mathtext';
import { drawPlot3On, type Three } from './plot3d';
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
  /** Zeichenfläche innerhalb der Achsen in Pixeln (Zeichnungen, Treffer der Maus) */
  area: { x: number; y: number; w: number; h: number };
}

/**
 * style: Linie (Standard), "x"/"o" Marker, "stairs" Treppe (Halteglied), "dash" gestrichelt, "bar" Balken,
 * "errorbar" Linie mit Fehlerbalken neg/pos (Abstand nach unten/oben)
 */
export interface PlotSeries {
  x: ArrayLike<number>; y: ArrayLike<number>; label: string; style?: string;
  /** feste Farbe statt der Reihenfolge; Linienbreite; ohne Eintrag in der Legende */
  color?: string; width?: number; nolegend?: boolean;
  /** an der rechten y-Achse (Yyaxis) */
  axis?: 'left' | 'right';
  /** Fehlerbalken: Abstand nach unten und oben je Punkt */
  neg?: ArrayLike<number>; pos?: ArrayLike<number>;
}
/** Hilfslinie über die ganze Breite (y) oder Höhe (x) mit Beschriftung */
export interface GuideLine { x?: number; y?: number; text?: string; color?: string; interpreter?: Interpreter }
/** Farbiges Band zwischen zwei x- oder y-Werten (Toleranzband) */
export interface Band { x?: [number, number]; y?: [number, number]; color?: string }
/** Gefüllte Fläche zwischen y0 (Zahl oder Verlauf) und y1 über x */
export interface Fill { x: ArrayLike<number>; y0: ArrayLike<number> | number; y1: ArrayLike<number>; color?: string; label?: string }
/** Gefülltes Vieleck (Patch): Füllfarbe, Randfarbe ("none": ohne Rand), Deckkraft 0…1 der Füllung, Randbreite */
export interface Patch { x: ArrayLike<number>; y: ArrayLike<number>; color?: string; edge?: string; alpha?: number; width?: number }
/** Beschrifteter Punkt; marker: o (Kreis, Standard), x (Kreuz), s (Quadrat), none (nur Text, wie text in MATLAB) */
export interface Point { x: number; y: number; color?: string; label?: string; text?: string; marker?: 'o' | 'x' | 's' | 'none'; interpreter?: Interpreter }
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
  patches?: Patch[];
  points?: Point[];
  handles?: Handle[];
  /** gleicher Maßstab auf beiden Achsen (s-Ebene, Ortskurve) */
  equal?: boolean;
  /** Gitterlinien (Vorgabe: an); aus: nur Rahmen und Teilstriche */
  grid?: boolean;
  /** Legende: aus, und Ecke ne (Vorgabe), nw, se, sw */
  legend?: { show?: boolean; location?: 'ne' | 'nw' | 'se' | 'sw' };
  /** rechte y-Achse (Series mit axis "right"): Beschriftung und Grenzen */
  ylabel2?: string; ylim2?: [number | null, number | null];
  /** Formelsatz je Beschriftung wie MATLABs Interpreter (Vorgabe "tex"); text: Hilfslinien, Text, Griffe */
  interpreters?: Interpreters;
  /** 3D-Diagramm (plot3d.ts): ersetzt alles Zweidimensionale */
  three?: Omit<Three, 'colors'>;
}
export interface Interpreters { title?: Interpreter; xlabel?: Interpreter; ylabel?: Interpreter; ylabel2?: Interpreter; legend?: Interpreter; text?: Interpreter }

/** Farbnamen wie in MATLAB (Kürzel) und die häufigsten CSS-Namen, für Deckkraft als rgba */
const NAMED: Record<string, string> = {
  r: '#ff0000', g: '#00ff00', b: '#0000ff', k: '#000000', w: '#ffffff', y: '#ffff00', c: '#00ffff', m: '#ff00ff',
  red: '#ff0000', green: '#008000', blue: '#0000ff', black: '#000000', white: '#ffffff', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff',
  gray: '#808080', grey: '#808080', orange: '#ffa500', brown: '#a52a2a', navy: '#000080', lime: '#00ff00', purple: '#800080',
};
/** Farbe mit Deckkraft (Patch): #rgb, #rrggbb, rgb(…) und Namen; Unbekanntes bleibt deckend */
export function withAlpha(color: string, alpha: number): string {
  const named = NAMED[color.trim().toLowerCase()];
  if (named) color = named;
  if (alpha >= 1) return color;
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (m) return `rgba(${m.slice(1).map(h => parseInt(h + h, 16)).join(',')},${alpha})`;
  m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (m) return `rgba(${m.slice(1).map(h => parseInt(h, 16)).join(',')},${alpha})`;
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(color);
  if (m) return `rgba(${m[1]},${m[2]},${m[3]},${alpha})`;
  return color;
}

/** Was drawPlotOn von CanvasRenderingContext2D braucht; SvgContext bildet es als SVG nach. */
export type Ctx2D = Pick<CanvasRenderingContext2D, 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'setLineDash' | 'beginPath' | 'moveTo'
  | 'lineTo' | 'arc' | 'rect' | 'closePath' | 'fill' | 'stroke' | 'fillRect' | 'fillText' | 'save' | 'restore' | 'translate' | 'rotate' | 'clip'> & {
  measureText(text: string): { width: number };
};

/** Runde Teilstriche (1, 2, 5 · 10^n) im Bereich [a, b]. */
export function ticks(a: number, b: number, target = 5): number[] {
  const raw = (b - a) / target, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

/** Liniendiagramm mit eigenem x-Vektor je Linie, auf einer Canvas in deren Größe. */
export function drawPlot(canvas: HTMLCanvasElement, input: PlotSeries[], opts: PlotOptions = {}): Plotted | undefined {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  return drawPlotOn(g, w, h, input, opts);
}

/**
 * Mehrere Diagramme untereinander mit gemeinsamer Zeitachse (Scope mit einer Achse je Eingang). group[k]: Achse der Linie k.
 * Die Farben bleiben die der Linien im gemeinsamen Diagramm. Gibt je Achse das Ergebnis von drawPlotOn zurück.
 */
export function drawStackedOn(g: Ctx2D, w: number, h: number, input: PlotSeries[], group: number[], opts: PlotOptions = {}): (Plotted | undefined)[] {
  const axes = [...new Set(group)].sort((a, b) => a - b), each = h / axes.length, palette = opts.dark ? DARK_SERIES : LIGHT.series;
  return axes.map((a, i) => {
    g.save(); g.translate(0, i * each);
    const series = input.flatMap((s, k) => (group[k] === a ? [{ ...s, color: s.color ?? palette[k % palette.length] }] : []));
    const p = drawPlotOn(g, w, each, series, { ...opts, title: i === 0 ? opts.title : undefined, ylim: opts.ylim });
    g.restore();
    // Pixel im ganzen Bild: um die Höhe der Teilbilder darüber verschoben
    const dy = i * each;
    return p && { ...p, py: (v: number) => p.py(v) + dy, y: (px: number) => p.y(px - dy), area: { ...p.area, y: p.area.y + dy } };
  });
}
export function drawStacked(canvas: HTMLCanvasElement, input: PlotSeries[], group: number[], opts: PlotOptions = {}) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  return drawStackedOn(g, w, h, input, group, opts);
}

/** Bereich der Werte (ohne NaN); leer: lo = Infinity */
interface Range { lo: number; hi: number }
const grow = (r: Range, v: number) => { if (Number.isFinite(v)) { if (v < r.lo) r.lo = v; if (v > r.hi) r.hi = v; } };

/** Liniendiagramm in einen Zeichenkontext der Größe w × h (Canvas oder SvgContext). */
export function drawPlotOn(g: Ctx2D, w: number, h: number, input: PlotSeries[], opts: PlotOptions = {}): Plotted | undefined {
  const c = opts.dark ? DARK : LIGHT;
  if (opts.three) return drawPlot3On(g, w, h, { ...opts.three, colors: c.series });
  const logX = opts.xscale === 'log', gridOn = opts.grid !== false;
  // Bei log. Achse wird intern mit log10(x) gerechnet; x ≤ 0 fällt weg
  const series = logX ? input.map(s => ({ ...s, x: Array.from(s.x, v => (v > 0 ? Math.log10(v) : NaN)) })) : input;
  if (logX && opts.xlim) opts = { ...opts, xlim: opts.xlim.map(v => (v !== null && v > 0 ? Math.log10(v) : null)) as [number | null, number | null] };
  const right = series.some(s => s.axis === 'right');
  const yr: Range = { lo: Infinity, hi: -Infinity }, yr2: Range = { lo: Infinity, hi: -Infinity }, xr: Range = { lo: Infinity, hi: -Infinity };
  let barWidth = Infinity;
  for (const s of series) {
    const r = s.axis === 'right' ? yr2 : yr;
    for (let i = 0; i < s.y.length; i++) {
      const v = s.y[i], xv = s.x[i];
      if (!Number.isFinite(v) || !Number.isFinite(xv)) continue;
      grow(r, v); grow(xr, xv);
      if (s.style === 'errorbar') { grow(r, v - (s.neg?.[i] ?? 0)); grow(r, v + (s.pos?.[i] ?? 0)); }
    }
    // Histogramm: x sind die Kanten (eine mehr als Werte), Balken von Kante zu Kante
    if (s.style === 'hist') { grow(r, 0); for (let i = 0; i < s.x.length; i++) if (Number.isFinite(s.x[i])) grow(xr, s.x[i]); }
    if (s.style === 'bar') {
      grow(r, 0);
      const xs = Array.from(s.x).filter(Number.isFinite).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) if (xs[i] > xs[i - 1]) barWidth = Math.min(barWidth, xs[i] - xs[i - 1]);
    }
  }
  if (!Number.isFinite(barWidth)) barWidth = 1;
  barWidth *= 0.8;
  if (series.some(s => s.style === 'bar') && Number.isFinite(xr.lo)) { xr.lo -= barWidth * 0.75; xr.hi += barWidth * 0.75; }
  const extend = (xv: number, v: number) => {
    if (logX) xv = xv > 0 ? Math.log10(xv) : NaN;
    if (!Number.isFinite(v) || !Number.isFinite(xv)) return;
    grow(yr, v); grow(xr, xv);
  };
  for (const f of opts.fills ?? []) for (let i = 0; i < f.x.length; i++) { extend(f.x[i], f.y1[i]); extend(f.x[i], typeof f.y0 === 'number' ? f.y0 : f.y0[i]); }
  for (const p of opts.patches ?? []) for (let i = 0; i < p.x.length; i++) extend(p.x[i], p.y[i]);
  for (const q of [...(opts.points ?? []), ...(opts.handles ?? [])]) extend(q.x, q.y);
  let { lo, hi } = yr, { lo: x0, hi: x1 } = xr, { lo: lo2, hi: hi2 } = yr2;
  const fix = (v: number | null | undefined, auto: number) => (v ?? null) !== null && Number.isFinite(v) ? v! : auto;
  // Ohne Angabe Signalnamen-TeX (q_zu: ganzes Wort als Index); Skripte geben MATLABs "tex" mit (figure-render.ts)
  const ip: Interpreters = { title: 'name', xlabel: 'name', ylabel: 'name', ylabel2: 'name', legend: 'name', text: 'name', ...opts.interpreters };
  let T = 10;
  if (opts.title) {
    // Höhere Überschriften (Bruch) schieben das Diagramm nach unten
    g.fillStyle = c.text; g.font = '600 12px system-ui';
    const tb = richBox(g, opts.title, ip.title);
    T = Math.max(26, Math.ceil(tb.a + tb.d + 10));
    tb.draw(g, 54, Math.max(16, Math.ceil(tb.a + 4)));
  }
  // Ohne Daten, aber mit festen Grenzen: leere Achsen zeigen (z. B. bevor Messpunkte eingetragen sind)
  const both = (l?: [number | null, number | null]) => (l && Number.isFinite(l[0]) && Number.isFinite(l[1]) ? (l as [number, number]) : undefined);
  if (!Number.isFinite(x0) && both(opts.xlim)) [x0, x1] = both(opts.xlim)!;
  if (!Number.isFinite(lo) && both(opts.ylim)) [lo, hi] = both(opts.ylim)!;
  // Nur rechte Achse belegt: linke Achse wie die rechte
  if (!Number.isFinite(lo) && Number.isFinite(lo2)) { lo = lo2; hi = hi2; }
  if (!Number.isFinite(lo) || !Number.isFinite(x0)) {
    g.fillStyle = c.empty; g.font = '12px system-ui'; g.fillText('keine Daten', w / 2 - 30, h / 2); return;
  }
  const padded = (a: number, b: number): [number, number] => { if (a === b) { a -= 1; b += 1; } const pad = (b - a) * 0.08; return [a - pad, b + pad]; };
  [lo, hi] = padded(lo, hi);
  if (right) { if (!Number.isFinite(lo2)) { lo2 = lo; hi2 = hi; } else [lo2, hi2] = padded(lo2, hi2); }
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  // Marker (Pole, Nullstellen) nicht am Rand abschneiden
  if (series.some(s => s.style === 'x' || s.style === 'o') || opts.points?.length || opts.handles?.length) { const px = (x1 - x0) * 0.08; x0 -= px; x1 += px; }
  // Balken stehen auf der Null
  const onZero = (r: [number, number], data: Range, which: 'left' | 'right'): [number, number] =>
    series.some(s => (s.style === 'bar' || s.style === 'hist') && (s.axis ?? 'left') === which) ? [data.lo === 0 ? 0 : r[0], data.hi === 0 ? 0 : r[1]] : r;
  [lo, hi] = onZero([lo, hi], yr, 'left'); if (right) [lo2, hi2] = onZero([lo2, hi2], yr2, 'right');
  lo = fix(opts.ylim?.[0], lo); hi = fix(opts.ylim?.[1], hi); x0 = fix(opts.xlim?.[0], x0); x1 = fix(opts.xlim?.[1], x1);
  lo2 = fix(opts.ylim2?.[0], lo2); hi2 = fix(opts.ylim2?.[1], hi2);
  if (hi <= lo) hi = lo + 1;
  if (right && hi2 <= lo2) hi2 = lo2 + 1;
  if (x1 <= x0) x1 = x0 + 1;
  // Beschriftungen vorab setzen: Brüche o. Ä. brauchen mehr Rand
  g.font = '11px system-ui';
  const xb = opts.xlabel ? richBox(g, opts.xlabel, ip.xlabel) : undefined, yb = opts.ylabel ? richBox(g, opts.ylabel, ip.ylabel) : undefined;
  const yb2 = right && opts.ylabel2 ? richBox(g, opts.ylabel2, ip.ylabel2) : undefined;
  const more = (b?: { a: number; d: number }) => (b ? Math.max(0, Math.ceil(b.a + b.d - 10.6)) : 0);
  const L = opts.ylabel ? 68 + more(yb) : 54, R = right ? (opts.ylabel2 ? 68 + more(yb2) : 54) : 10, B = opts.xlabel ? 38 + more(xb) : 24, unit = opts.xUnit ?? '';
  if (opts.equal && !logX) {
    // Gleich viele Einheiten je Pixel: die knappere Achse wird um ihre Mitte erweitert
    const k = Math.max((x1 - x0) / (w - L - R), (hi - lo) / (h - T - B)), cx = (x0 + x1) / 2, cy = (lo + hi) / 2;
    x0 = cx - (k * (w - L - R)) / 2; x1 = cx + (k * (w - L - R)) / 2; lo = cy - (k * (h - T - B)) / 2; hi = cy + (k * (h - T - B)) / 2;
  }
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const Y2 = (v: number) => T + (1 - (v - lo2) / (hi2 - lo2)) * (h - T - B);
  const lx = (v: number) => (logX ? (v > 0 ? Math.log10(v) : NaN) : v);
  const color = (s: PlotSeries, k: number) => s.color ?? c.series[k % c.series.length];
  // Bänder unter dem Gitter
  for (const b of opts.bands ?? []) {
    g.fillStyle = b.color ?? (opts.dark ? 'rgba(74,222,128,0.18)' : '#cdebd9');
    const bx = b.x ? [X(lx(b.x[0])), X(lx(b.x[1]))] : [L, w - R], by = b.y ? [Y(b.y[1]), Y(b.y[0])] : [T, h - B];
    const xa = Math.max(L, Math.min(bx[0], bx[1])), xb = Math.min(w - R, Math.max(bx[0], bx[1])), ya = Math.max(T, Math.min(by[0], by[1])), yb = Math.min(h - B, Math.max(by[0], by[1]));
    if (xb > xa && yb > ya) g.fillRect(xa, ya, xb - xa, yb - ya);
  }
  g.strokeStyle = c.grid; g.fillStyle = c.label; g.font = '11px system-ui'; g.lineWidth = 1;
  if (xb) xb.draw(g, L + (w - L - R) / 2 - xb.w / 2, h - 4 - Math.max(0, xb.d - 2.5));
  const vertical = (b: { w: number; draw: (g: Ctx2D, x: number, y: number) => void }, x: number) => {
    g.save(); g.translate(x, T + (h - T - B) / 2 + b.w / 2); g.rotate(-Math.PI / 2);
    b.draw(g, 0, 0); g.restore();
  };
  if (yb) vertical(yb, 12 + Math.max(0, yb.a - 8.2));
  if (yb2) vertical(yb2, w - 4 - Math.max(0, yb2.d - 2.5));
  // Gitter aus: Rahmen und kurze Teilstriche
  const tick = (x: number, y: number, dx: number, dy: number) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx, y + dy); g.stroke(); };
  const yCount = Math.max(2, Math.min(6, Math.floor((h - T - B) / 40)));
  for (const v of ticks(lo, hi, yCount)) {
    const y = Y(v);
    if (gridOn) { g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); } else tick(L, y, 5, 0);
    g.textAlign = 'right'; g.fillText(nice(v), L - 5, y + 4); g.textAlign = 'left';
  }
  if (right) for (const v of ticks(lo2, hi2, yCount)) {
    const y = Y2(v);
    if (!gridOn) tick(w - R, y, -5, 0); else tick(w - R, y, 4, 0);
    g.fillText(nice(v), w - R + 6, y + 4);
  }
  if (logX && gridOn) {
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
    const x = X(xv);
    if (gridOn) { g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke(); } else tick(x, h - B, 0, -5);
    const txt = (logX ? nice(Math.pow(10, xv)) : nice(xv)) + unit;
    g.fillText(txt, Math.min(Math.max(L, x - g.measureText(txt).width / 2), w - R - g.measureText(txt).width), h - B + 16);
  }
  if (!gridOn || right) { g.strokeStyle = c.label; g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.stroke(); g.strokeStyle = c.grid; }
  g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
  for (const f of opts.fills ?? []) {
    g.fillStyle = f.color ?? 'rgba(37,99,235,0.18)'; g.beginPath();
    const y0 = (i: number) => (typeof f.y0 === 'number' ? f.y0 : f.y0[i]);
    let first = true;
    for (let i = 0; i < f.x.length; i++) { const px = X(lx(f.x[i])), py = Y(f.y1[i]); if (!Number.isFinite(px) || !Number.isFinite(py)) continue; if (first) { g.moveTo(px, py); first = false; } else g.lineTo(px, py); }
    for (let i = f.x.length - 1; i >= 0; i--) { const px = X(lx(f.x[i])), py = Y(y0(i)); if (Number.isFinite(px) && Number.isFinite(py)) g.lineTo(px, py); }
    g.closePath(); g.fill();
  }
  opts.patches?.forEach((p, k) => {
    g.beginPath();
    let first = true;
    for (let i = 0; i < p.x.length; i++) {
      const px = X(lx(p.x[i])), py = Y(p.y[i]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      if (first) { g.moveTo(px, py); first = false; } else g.lineTo(px, py);
    }
    if (first) return;
    g.closePath();
    const fill = p.color ?? c.series[k % c.series.length];
    if (fill !== 'none') { g.fillStyle = withAlpha(fill, p.alpha ?? 1); g.fill(); }
    const edge = p.edge ?? (opts.dark ? '#e5e7eb' : '#334');
    if (edge !== 'none' && (p.width ?? 1) > 0) { g.strokeStyle = edge; g.lineWidth = p.width ?? 1; g.stroke(); }
  });
  g.font = '11px system-ui';
  for (const l of opts.lines ?? []) {
    g.strokeStyle = g.fillStyle = l.color ?? c.label; g.lineWidth = 1; g.setLineDash([5, 4]); g.beginPath();
    if (l.y !== undefined) { g.moveTo(L, Y(l.y)); g.lineTo(w - R, Y(l.y)); }
    if (l.x !== undefined) { g.moveTo(X(lx(l.x)), T); g.lineTo(X(lx(l.x)), h - B); }
    g.stroke(); g.setLineDash([]);
    if (l.text) {
      if (l.y !== undefined) fillRich(g, l.text, L + 6, Y(l.y) - 4, l.interpreter ?? ip.text);
      else if (l.x !== undefined) fillRich(g, l.text, X(lx(l.x)) + 4, T + 12, l.interpreter ?? ip.text);
    }
  }
  // Balken mehrerer Reihen an derselben Stelle nebeneinander
  const bars = series.filter(s => s.style === 'bar');
  series.forEach((s, k) => {
    const Ys = s.axis === 'right' ? Y2 : Y;
    g.strokeStyle = g.fillStyle = color(s, k); g.lineWidth = s.width ?? 2; g.beginPath();
    if (s.style === 'hist') {
      // wie MATLABs histogram: Fläche mit Deckkraft 0,6, dunkle Kanten
      const base = Ys(Math.min(Math.max(0, s.axis === 'right' ? lo2 : lo), s.axis === 'right' ? hi2 : hi));
      g.fillStyle = withAlpha(color(s, k), 0.6); g.strokeStyle = opts.dark ? '#e5e7eb' : '#334'; g.lineWidth = 0.8;
      for (let i = 0; i + 1 < s.x.length; i++) {
        const yv = s.y[i], xa = X(s.x[i]), xb = X(s.x[i + 1]);
        if (!Number.isFinite(yv) || !Number.isFinite(xa) || !Number.isFinite(xb)) continue;
        const py = Ys(yv), top = Math.min(py, base), hgt = Math.abs(base - py);
        g.fillRect(xa, top, xb - xa, hgt);
        g.beginPath(); g.rect(xa, top, xb - xa, hgt); g.stroke();
      }
      return;
    }
    if (s.style === 'bar') {
      const n = bars.length, j = bars.indexOf(s), bw = barWidth / n, base = Ys(Math.min(Math.max(0, s.axis === 'right' ? lo2 : lo), s.axis === 'right' ? hi2 : hi));
      for (let i = 0; i < s.y.length; i++) {
        const xv = s.x[i], yv = s.y[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        const xa = X(xv - barWidth / 2 + j * bw), xb = X(xv - barWidth / 2 + (j + 1) * bw), py = Ys(yv);
        g.fillRect(Math.min(xa, xb) + 0.5, Math.min(py, base), Math.max(1, Math.abs(xb - xa) - 1), Math.abs(base - py));
      }
      return;
    }
    if (s.style === 'x' || s.style === 'o') {
      for (let i = 0; i < s.y.length; i++) {
        const xv = s.x[i], yv = s.y[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        const px = X(xv), py = Ys(yv);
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
      if (pen) g.lineTo(X(xv), Ys(yv)); else g.moveTo(X(xv), Ys(yv));
      pen = true; prevY = Ys(yv);
    }
    g.stroke();
    g.setLineDash([]);
    if (s.style === 'errorbar') {
      g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i < s.y.length; i++) {
        const xv = s.x[i], yv = s.y[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        const px = X(xv), a = Ys(yv - (s.neg?.[i] ?? 0)), b = Ys(yv + (s.pos?.[i] ?? 0));
        g.moveTo(px, a); g.lineTo(px, b); g.moveTo(px - 3, a); g.lineTo(px + 3, a); g.moveTo(px - 3, b); g.lineTo(px + 3, b);
      }
      g.stroke();
    }
  });
  const marker = (px: number, py: number, m: string | undefined, r: number) => {
    if (m === 'none') return;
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
    if (q.text) { g.font = '11px system-ui'; if (q.marker === 'none') fillRich(g, q.text, px, py + 4, q.interpreter ?? ip.text); else fillRich(g, q.text, px + 7, py - 6, q.interpreter ?? ip.text); }
  }
  for (const q of opts.handles ?? []) {
    const px = X(lx(q.x)), py = Y(q.y);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    g.fillStyle = q.color ?? '#2563eb'; g.strokeStyle = opts.dark ? '#111' : 'white'; g.lineWidth = 2;
    g.beginPath(); g.arc(px, py, 7, 0, 2 * Math.PI); g.fill(); g.stroke();
    if (q.label) { g.fillStyle = c.text; g.font = '11px system-ui'; fillRich(g, q.label, px + 10, py - 8, ip.text); }
  }
  g.strokeStyle = '#ef4444'; g.lineWidth = 1;
  for (const c of opts.cursors ?? []) { const v = logX ? Math.log10(c) : c; g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), h - B); g.stroke(); }
  g.restore();
  // Legende in einer Ecke (Vorgabe rechts oben) mit hellem Hintergrund
  g.font = '11px system-ui';
  // Linien mit Namen und Punkte mit label (Marker in der Legende)
  const shown: { label: string; color: string; style?: string; point?: Point }[] = opts.legend?.show === false ? [] : [
    ...series.map((s, k) => ({ s, k })).filter(e => !e.s.nolegend && e.s.label).map(({ s, k }) => ({ label: s.label, color: color(s, k), style: s.style })),
    ...(opts.points ?? []).filter(q => q.label).map(q => ({ label: q.label!, color: q.color ?? c.text, point: q })),
  ];
  // Zeilenhöhe je Eintrag: 14 px, höher bei Brüchen
  const boxes = shown.map(e => richBox(g, e.label, ip.legend));
  const rowH = boxes.map(b => Math.max(14, Math.ceil(b.a + b.d + 4)));
  const lw = Math.max(0, ...boxes.map(b => b.w)) + 26, lh = rowH.reduce((s, v) => s + v, 0) + 6;
  if (shown.length) {
    const loc = opts.legend?.location ?? 'ne';
    const bx = loc.endsWith('w') ? L + 4 : w - R - lw - 4, by = loc.startsWith('s') ? h - B - lh - 4 : T + 4, ex = bx + 4;
    g.fillStyle = c.legend; g.fillRect(bx, by, lw, lh);
    let top = by;
    shown.forEach((s, k) => {
      // Grundlinie wie bisher 11 px unter dem Zeilenanfang, bei hohen Einträgen tiefer
      const y = top + Math.max(11, Math.ceil(boxes[k].a + 2)) + (rowH[k] > 14 ? 1 : 0);
      top += rowH[k];
      g.strokeStyle = g.fillStyle = s.color; g.lineWidth = 2; g.beginPath();
      if (s.point) marker(ex + 8, y - 4, s.point.marker, 4);
      else if (s.style === 'bar') g.fillRect(ex + 2, y - 9, 12, 10);
      else if (s.style === 'hist') { g.fillStyle = withAlpha(s.color, 0.6); g.fillRect(ex + 2, y - 9, 12, 10); }
      else {
        if (s.style === 'x') { g.moveTo(ex + 4, y - 8); g.lineTo(ex + 12, y); g.moveTo(ex + 4, y); g.lineTo(ex + 12, y - 8); }
        else if (s.style === 'o') g.arc(ex + 8, y - 4, 4, 0, 2 * Math.PI);
        else { g.setLineDash(s.style === 'dash' ? [4, 3] : []); g.moveTo(ex, y - 4); g.lineTo(ex + 16, y - 4); }
        g.stroke(); g.setLineDash([]);
      }
      g.fillStyle = c.text; boxes[k].draw(g, ex + 20, y);
    });
  }
  // Werte auf der x-Achse wie in den Daten, auch bei log. Achse
  const real = (v: number) => (logX ? Math.pow(10, v) : v);
  return {
    x: px => real(x0 + Math.min(1, Math.max(0, (px - L) / (w - L - R))) * (x1 - x0)), xlim: [real(x0), real(x1)], log: logX,
    y: py => lo + (1 - Math.min(1, Math.max(0, (py - T) / (h - T - B)))) * (hi - lo), ylim: [lo, hi],
    px: v => X(lx(v)), py: Y, area: { x: L, y: T, w: w - L - R, h: h - T - B },
  };
}
