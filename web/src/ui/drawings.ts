// Zeichnungen in Diagrammen (Scope-Fenster und Skript-Bilder): Geraden und Tangenten an eine Kurve, mit ihren Schnittpunkten.
// Alles steht in Datenkoordinaten, damit es Zoom, Größenänderung und Export übersteht. Die Tangente berührt die Kurve im Punkt
// at (Kurvenwert dort) mit der Steigung der Kurve dort: Ableitung eines lokalen Ausgleichspolynoms 3. Grades (kleinste
// Quadrate) über das kleine Fenster [from, to]; so bleibt die Steigung bei verrauschten Messungen ruhig und ist an steilen Flanken trotzdem lokal.
// Typischer Einsatz: Wendetangente an eine Sprungantwort, Waagerechte bei Anfangs- und Endwert, die Schnittpunkte geben
// die Ersatztotzeit T_E und die Ausgleichszeit T_B.
import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
import { DARK_SERIES, type Ctx2D, type GuideLine, type Plotted } from './scope';
import { resolveAnnotations, type PlotStyle } from './plot-style';
import { LIMIT_LABEL, type LimitRole } from '../hw/limits';

/** Farben der Grenz-, Warn- und Alarmlinien */
export const LIMIT_COLOR: Record<LimitRole, string> = { limit: '#0f766e', warn: '#b45309', alarm: '#dc2626' };

export interface Pt { x: number; y: number }
/** Gerade durch zwei Punkte; Waagrechte bei y (role: Grenz-, Warn- oder Alarmlinie der Messansicht, verletzt darüber oder mit under darunter); Senkrechte bei x; Tangente an Linie series des Teilbilds bei at, Ausgleich über [from, to] */
export type Drawing = { kind: 'line'; a: Pt; b: Pt } | { kind: 'hline'; y: number; role?: LimitRole; under?: boolean } | { kind: 'vline'; x: number }
  | { kind: 'tangent'; series: number; at: number; from: number; to: number };
/** Kurve eines Teilbilds; label und color (wie im Diagramm) kennzeichnen bei mehreren Kurven, an welcher eine Tangente liegt */
export interface Curve { x: ArrayLike<number>; y: ArrayLike<number>; label?: string; color?: string }
/** Unendliche Gerade: y = y0 + slope · (x − x0), senkrecht: x = x0. source: Index der Zeichnung, −1 für Hilfslinien */
export interface InfiniteLine { x0: number; y0: number; slope: number; vertical?: boolean; source: number }
export interface Crossing extends Pt { a: number; b: number }

/** Ausgleichsgerade über die Werte mit x in [from, to] (mindestens die zwei nächsten Werte um die Mitte) */
export function fitWindow(c: Curve, from: number, to: number): { xc: number; yc: number; slope: number; n: number } | undefined {
  if (from > to) [from, to] = [to, from];
  let n = 0, sx = 0, sy = 0;
  const idx: number[] = [];
  for (let i = 0; i < c.x.length; i++) {
    const x = c.x[i], y = c.y[i];
    if (x >= from && x <= to && Number.isFinite(x) && Number.isFinite(y)) { idx.push(i); n++; sx += x; sy += y; }
  }
  if (n < 2) {
    // Fenster schmaler als der Abstand der Werte: die beiden Nachbarn der Mitte
    const mid = (from + to) / 2;
    let k = 0;
    while (k < c.x.length - 2 && c.x[k + 1] < mid) k++;
    if (c.x.length < 2) return undefined;
    const dx = c.x[k + 1] - c.x[k];
    if (!(dx > 0)) return undefined;
    const slope = (c.y[k + 1] - c.y[k]) / dx;
    return { xc: mid, yc: c.y[k] + slope * (mid - c.x[k]), slope, n: 2 };
  }
  const xc = sx / n, yc = sy / n;
  let sxx = 0, sxy = 0;
  for (const i of idx) { const dx = c.x[i] - xc; sxx += dx * dx; sxy += dx * (c.y[i] - yc); }
  return sxx > 0 ? { xc, yc, slope: sxy / sxx, n } : undefined;
}

/** Wert der Kurve bei x (linear zwischen den Werten, außerhalb: Randwert) */
export function valueAt(c: Curve, x: number): number | undefined {
  const n = c.x.length;
  if (!n) return undefined;
  if (n === 1 || x <= c.x[0]) return c.y[0];
  if (x >= c.x[n - 1]) return c.y[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.x[m] <= x) lo = m; else hi = m; }
  const dx = c.x[hi] - c.x[lo];
  return dx > 0 ? c.y[lo] + ((c.y[hi] - c.y[lo]) * (x - c.x[lo])) / dx : c.y[lo];
}

/**
 * Steigung der Kurve bei at: lokales Ausgleichspolynom 3. Grades y ≈ a + b·u + c·u² + d·u³ mit u = x − at über die Werte in
 * [from, to] (kleinste Quadrate, Savitzky-Golay-artig), Steigung = b: die Ableitung genau im Berührpunkt, auch wenn das Fenster
 * nicht mittig liegt; der kubische Anteil hebt den Krümmungsfehler einer Ausgleichsgeraden an steilen Flanken auf.
 * value = a (geglätteter Kurvenwert dort). Weniger als vier Werte: kleinerer Grad, unter drei: Differenzenquotient der Nachbarn.
 */
export function slopeAt(c: Curve, at: number, from: number, to: number): { slope: number; n: number; value?: number } | undefined {
  if (from > to) [from, to] = [to, from];
  const h = Math.max(Math.abs(from - at), Math.abs(to - at)) || 1;
  const S = new Float64Array(7), T = new Float64Array(4);
  let n = 0;
  for (let i = 0; i < c.x.length; i++) {
    const x = c.x[i], y = c.y[i];
    if (!(x >= from && x <= to && Number.isFinite(y))) continue;
    const u = (x - at) / h;
    let p = 1;
    for (let k = 0; k < 7; k++) { S[k] += p; if (k < 4) T[k] += p * y; p *= u; }
    n++;
  }
  for (let deg = Math.min(3, n - 1); deg >= 2; deg--) {
    const r = solve(Array.from({ length: deg + 1 }, (_, i) => Array.from({ length: deg + 1 }, (_, j) => S[i + j])), Array.from(T.subarray(0, deg + 1)));
    if (r) return { slope: r[1] / h, n, value: r[0] };
  }
  // Differenzenquotient: Nachbarn links und rechts von at (liegt at auf einem Wert: zentriert)
  const m = c.x.length;
  if (m < 2) return undefined;
  let k = 0;
  while (k < m - 2 && c.x[k + 1] <= at) k++;
  let i = k, j = k + 1;
  if (c.x[k] === at && k > 0) i = k - 1;
  const dx = c.x[j] - c.x[i];
  return dx > 0 ? { slope: (c.y[j] - c.y[i]) / dx, n: Math.max(n, 2) } : undefined;
}

/** Kleines lineares Gleichungssystem (Gauß mit Spaltenpivot); singulär: undefined */
function solve(A: number[][], b: number[]): number[] | undefined {
  const m = b.length, scale = Math.max(...A.map(r => Math.max(...r.map(Math.abs)))) || 1;
  for (let k = 0; k < m; k++) {
    let p = k;
    for (let i = k + 1; i < m; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    if (Math.abs(A[p][k]) < 1e-12 * scale) return undefined;
    [A[k], A[p]] = [A[p], A[k]]; [b[k], b[p]] = [b[p], b[k]];
    for (let i = k + 1; i < m; i++) { const f = A[i][k] / A[k][k]; for (let j = k; j < m; j++) A[i][j] -= f * A[k][j]; b[i] -= f * b[k]; }
  }
  const x = new Array<number>(m);
  for (let i = m - 1; i >= 0; i--) { let v = b[i]; for (let j = i + 1; j < m; j++) v -= A[i][j] * x[j]; x[i] = v / A[i][i]; }
  return x;
}

/**
 * Tangente: Berührpunkt (at, Kurvenwert dort), Steigung der Kurve dort, Zahl der Werte im Fenster. Der Kurvenwert kommt aus
 * demselben Ausgleichspolynom (bei glatten Kurven gleich dem Wert der Kurve, bei Rauschen geglättet).
 */
export function tangentLine(d: Extract<Drawing, { kind: 'tangent' }>, c: Curve): { x: number; y: number; slope: number; n: number } | undefined {
  const s = slopeAt(c, d.at, d.from, d.to), y = s?.value ?? valueAt(c, d.at);
  return y !== undefined && Number.isFinite(y) && s ? { x: d.at, y, slope: s.slope, n: s.n } : undefined;
}

/** Größtes Fenster einer Tangente: ein Zehntel des sichtbaren Bereichs (breitere Fenster verflachen steile Flanken) */
export const maxTangentWindow = (span: number) => Math.abs(span) * 0.1;

/** Anfangsfenster einer Tangente: 1 % des sichtbaren Bereichs, mindestens sechs Abtastschritte, höchstens maxTangentWindow */
export function defaultTangentWindow(c: Curve, span: number): number {
  const n = c.x.length, step = n > 1 ? Math.abs(c.x[n - 1] - c.x[0]) / (n - 1) : 0;
  return Math.min(maxTangentWindow(span), Math.max(Math.abs(span) * 0.01, 6 * step));
}

/**
 * Wendepunkt: Mitte des Fensters der Breite width mit der größten Steigung (Ausgleichsgerade, gleitend über alle Werte,
 * zwischen den Abtastwerten parabolisch verfeinert). Richtung: wie die Kurve insgesamt läuft (fallende Sprungantwort:
 * stärkster Abfall). Ergebnis: x des Wendepunkts.
 */
export function findInflection(c: Curve, width: number): number | undefined {
  const n = c.x.length;
  if (n < 3) return undefined;
  const x0 = c.x[0], P = (k: number) => new Float64Array(k + 1);
  // Summen ab Index 0 (x relativ zu x0, damit die Quadrate genau bleiben)
  const S = P(n), Sx = P(n), Sy = P(n), Sxx = P(n), Sxy = P(n);
  for (let i = 0; i < n; i++) {
    const ok = Number.isFinite(c.x[i]) && Number.isFinite(c.y[i]), x = ok ? c.x[i] - x0 : 0, y = ok ? c.y[i] : 0;
    S[i + 1] = S[i] + (ok ? 1 : 0); Sx[i + 1] = Sx[i] + x; Sy[i + 1] = Sy[i] + y; Sxx[i + 1] = Sxx[i] + x * x; Sxy[i + 1] = Sxy[i] + x * y;
  }
  const head = Math.max(1, Math.round(n / 20)), mean = (a: number, b: number) => (Sy[b] - Sy[a]) / Math.max(1, S[b] - S[a]);
  const dir = Math.sign(mean(n - head, n) - mean(0, head)) || 1;
  let best: number | undefined, bestSlope = -Infinity, lo = 0, hi = 0, bi = -1;
  const slopes = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const m = c.x[i], a = m - width / 2, b = m + width / 2;
    while (lo < n && c.x[lo] < a) lo++;
    if (hi < lo) hi = lo;
    while (hi < n && c.x[hi] <= b) hi++;
    const k = S[hi] - S[lo];
    if (k < 3) continue;
    const sx = Sx[hi] - Sx[lo], sy = Sy[hi] - Sy[lo], sxx = Sxx[hi] - Sxx[lo], sxy = Sxy[hi] - Sxy[lo];
    const den = k * sxx - sx * sx;
    if (!(den > 0)) continue;
    const slope = ((k * sxy - sx * sy) / den) * dir;
    slopes[i] = slope;
    if (slope > bestSlope) { bestSlope = slope; best = m; bi = i; }
  }
  // zwischen den Abtastwerten verfeinern: Parabel durch die Steigungen links, am Maximum und rechts
  if (best !== undefined && bi > 0 && bi < n - 1 && Number.isFinite(slopes[bi - 1]) && Number.isFinite(slopes[bi + 1])) {
    const a = slopes[bi - 1], b = slopes[bi], cc = slopes[bi + 1], den = a - 2 * b + cc;
    if (den < 0 && Math.abs(c.x[bi + 1] - c.x[bi] - (c.x[bi] - c.x[bi - 1])) < 1e-9 * Math.abs(c.x[bi + 1] - c.x[bi - 1])) {
      const off = (0.5 * (a - cc)) / den;
      if (Math.abs(off) <= 1) best += off * (c.x[bi + 1] - c.x[bi]);
    }
  }
  return best;
}

/** Gezeichnete Geraden und Tangenten als unendliche Geraden; Hilfslinien (waagerecht/senkrecht) dazu */
export function infiniteLines(drawings: Drawing[], curves: Curve[], guides: GuideLine[] = []): InfiniteLine[] {
  const out: InfiniteLine[] = [];
  drawings.forEach((d, i) => {
    if (d.kind === 'line') {
      const dx = d.b.x - d.a.x, dy = d.b.y - d.a.y;
      if (dx === 0 && dy === 0) return;
      out.push(dx === 0 ? { x0: d.a.x, y0: d.a.y, slope: 0, vertical: true, source: i } : { x0: d.a.x, y0: d.a.y, slope: dy / dx, source: i });
    } else if (d.kind === 'hline') out.push({ x0: 0, y0: d.y, slope: 0, source: i });
    else if (d.kind === 'vline') out.push({ x0: d.x, y0: 0, slope: 0, vertical: true, source: i });
    else {
      const c = curves[d.series], t = c && tangentLine(d, c);
      if (t) out.push({ x0: t.x, y0: t.y, slope: t.slope, source: i });
    }
  });
  for (const g of guides) {
    if (g.y !== undefined) out.push({ x0: 0, y0: g.y, slope: 0, source: -1 });
    else if (g.x !== undefined) out.push({ x0: g.x, y0: 0, slope: 0, vertical: true, source: -1 });
  }
  return out;
}

/** Schnittpunkte einer Waagrechten (y) oder Senkrechten (x) mit einer Kurve: lineare Interpolation zwischen den Werten */
export function curveCrossings(d: Extract<Drawing, { kind: 'hline' | 'vline' }>, c: Curve): Pt[] {
  if (d.kind === 'vline') { const y = valueAt(c, d.x); return y !== undefined && Number.isFinite(y) && d.x >= c.x[0] && d.x <= c.x[c.x.length - 1] ? [{ x: d.x, y }] : []; }
  const out: Pt[] = [];
  for (let i = 1; i < c.x.length; i++) {
    const a = c.y[i - 1] - d.y, b = c.y[i] - d.y;
    if (!Number.isFinite(a) || !Number.isFinite(b) || (a > 0) === (b > 0) || a === b) continue;
    if (b === 0 && i < c.x.length - 1) continue; // genau auf einem Wert: einmal zählen (beim nächsten Paar)
    const f = a / (a - b);
    out.push({ x: c.x[i - 1] + f * (c.x[i] - c.x[i - 1]), y: d.y });
  }
  return out;
}

/** Schnittpunkt zweier Geraden (parallel: keiner) */
export function intersect(p: InfiniteLine, q: InfiniteLine): Pt | undefined {
  if (p.vertical && q.vertical) return undefined;
  if (p.vertical || q.vertical) {
    const v = p.vertical ? p : q, o = p.vertical ? q : p;
    return { x: v.x0, y: o.y0 + o.slope * (v.x0 - o.x0) };
  }
  const ds = p.slope - q.slope;
  if (Math.abs(ds) < 1e-12 * Math.max(1, Math.abs(p.slope), Math.abs(q.slope))) return undefined;
  const x = (q.y0 - q.slope * q.x0 - (p.y0 - p.slope * p.x0)) / ds;
  return { x, y: p.y0 + p.slope * (x - p.x0) };
}

/** Alle Schnittpunkte, an denen mindestens eine Zeichnung beteiligt ist (nicht Hilfslinie mit Hilfslinie) */
export function crossings(lines: InfiniteLine[]): Crossing[] {
  const out: Crossing[] = [];
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[i].source < 0 && lines[j].source < 0) continue;
      const p = intersect(lines[i], lines[j]);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) out.push({ ...p, a: lines[i].source, b: lines[j].source });
    }
  return out;
}

/**
 * Strecke einer unendlichen Geraden im Zeichenbereich in Pixeln [x1, y1, x2, y2], von Rand zu Rand des sichtbaren Bereichs
 * (Achsgrenzen, Zoom); liegt sie ganz außerhalb: undefined. Gerechnet an den Rändern selbst, nicht von einem Punkt der Geraden
 * aus: der kann bei eingeschränkten Achsen beliebig weit weg liegen (Klaus, 9.12.2026: Waagrechte reichte dann nicht über die Breite)
 */
export function lineInArea(l: InfiniteLine, p: Pick<Plotted, 'area' | 'px' | 'py' | 'x'>): [number, number, number, number] | undefined {
  const { x: L, y: T, w: W, h: H } = p.area;
  if (l.vertical) { const x = p.px(l.x0); return Number.isFinite(x) && x >= L - 1 && x <= L + W + 1 ? [x, T, x, T + H] : undefined; }
  const yAt = (px: number) => p.py(l.y0 + l.slope * (p.x(px) - l.x0));
  const y1 = yAt(L), y2 = yAt(L + W);
  if (!Number.isFinite(y1) || !Number.isFinite(y2)) return undefined;
  // auf die Höhe des Bereichs (mit 1 px Rand) kürzen: Parameter t von links (0) nach rechts (1)
  let t0 = 0, t1 = 1;
  if (y1 !== y2) {
    const ta = (T - 1 - y1) / (y2 - y1), tb = (T + H + 1 - y1) / (y2 - y1);
    t0 = Math.max(0, Math.min(ta, tb)); t1 = Math.min(1, Math.max(ta, tb));
  } else if (y1 < T - 1 || y1 > T + H + 1) return undefined;
  if (t0 > t1) return undefined;
  return [L + t0 * W, y1 + t0 * (y2 - y1), L + t1 * W, y1 + t1 * (y2 - y1)];
}

/** Zahl mit vier gültigen Ziffern und Dezimalkomma */
export const fmt = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(4)).replace('.', ',') : '—');

/**
 * Griffe einer Zeichnung in Datenkoordinaten: Gerade a, b; Tangente Berührpunkt (auf der Kurve), Fensterränder links und
 * rechts. edgeY: Höhe der Fenstergriffe (am oberen Rand des Teilbilds, damit sie nicht am Berührpunkt kleben), sonst auf der Tangente.
 */
export function handlesOf(d: Drawing, curves: Curve[], edgeY?: number, lim?: Pick<Plotted, 'xlim' | 'ylim'>): Pt[] {
  if (d.kind === 'line') return [d.a, d.b];
  // Waagrechte: Griff links im Teilbild, Senkrechte: Griff oben
  if (d.kind === 'hline') return [{ x: lim ? lim.xlim[0] + (lim.xlim[1] - lim.xlim[0]) * 0.03 : 0, y: d.y }];
  if (d.kind === 'vline') return [{ x: d.x, y: lim ? lim.ylim[1] - (lim.ylim[1] - lim.ylim[0]) * 0.05 : 0 }];
  const t = curves[d.series] && tangentLine(d, curves[d.series]);
  if (!t) return [];
  const on = (x: number) => ({ x, y: edgeY ?? t.y + t.slope * (x - t.x) });
  return [{ x: d.at, y: t.y }, on(d.from), on(d.to)];
}

/** y der Fenstergriffe einer Tangente: knapp unter dem oberen Rand des Teilbilds */
export const edgeHandleY = (p: Plotted) => p.y(p.area.y + 9);

export interface PaintOptions {
  dark?: boolean; xUnit?: string;
  /** ausgewählte Zeichnung (Index), Griffe und Fensterband zeigen (Bildschirm, nicht beim Export) */
  selected?: number; handles?: boolean;
  guides?: GuideLine[];
  /** Plot-Stil: Linien, Schnittpunkte und Beschriftungen in seinen Farben (annotations), sonst Violett wie bisher */
  style?: PlotStyle | null;
}

/** Kästchen einer Beschriftung in Pixeln */
/** source: Zeichnung (Index), deren Wert die Beschriftung zeigt (Waagrechte, Senkrechte): Doppelklick darauf ändert ihn */
export interface LabelBox { x: number; y: number; w: number; h: number; text: string; source?: number }

const overlaps = (a: LabelBox, b: LabelBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Zeichnungen, Schnittpunkte und Beschriftungen in ein mit drawPlotOn gezeichnetes Teilbild. Beschriftungen weichen einander
 * aus (erst senkrecht versetzt, dann auf die andere Seite des Punkts, mit kurzer Führungslinie). Gibt die Kästchen zurück.
 */
export function paintDrawings(g: Ctx2D, p: Plotted, drawings: Drawing[], curves: Curve[], o: PaintOptions = {}): LabelBox[] {
  const boxes: LabelBox[] = [];
  if (!drawings.length || p.log) return boxes;
  const { x: L, y: T, w: W, h: H } = p.area, unit = o.xUnit ?? '', a = resolveAnnotations(o.style, o.dark);
  const screen = !!o.handles, roleOf = (i: number) => { const d = drawings[i]; return d?.kind === 'hline' ? d.role : undefined; };
  const inkOf = (i: number) => { const r = roleOf(i); return r ? LIMIT_COLOR[r] : screen && i === o.selected ? a.selected : a.ink; };
  const lines = infiniteLines(drawings, curves, o.guides);
  // Farbe und Name der Kurve unter einer Tangente (nur nötig, wenn das Teilbild mehrere Kurven hat)
  const palette = o.dark ? DARK_SERIES : (SERIES as readonly string[]), many = curves.length > 1;
  const curveColor = (k: number) => curves[k]?.color ?? palette[k % palette.length];
  const curveName = (k: number) => (many ? `${curves[k]?.label || `Kurve ${k + 1}`}: ` : '');
  g.save(); g.beginPath(); g.rect(L, T, W, H); g.clip();
  g.font = a.font;
  const lh = Math.round(a.size * 1.2) + 1;
  /** Beschriftung bei (x, y) (Grundlinie); anchor: Punkt, zu dem sie gehört (Ausweichen auf die andere Seite, Führungslinie) */
  const label = (s: string, x: number, y: number, color = a.text, anchor?: { x: number; y: number }, source?: number) => {
    const w = g.measureText(s).width;
    const fit = (cx: number, cy: number): LabelBox => {
      const bx = Math.min(Math.max(cx, L + 2), L + W - w - 2), by = Math.min(Math.max(cy, T + a.size + 1), T + H - 3);
      return { x: bx - 2, y: by - a.size + 1, w: w + 4, h: lh, text: s };
    };
    // Reihenfolge: an Ort und Stelle, senkrecht versetzt (nah zuerst), auf der anderen Seite des Punkts, dann seitlich weiter weg
    const left = anchor ? 2 * anchor.x - x - w : x, steps = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 8, -8, 10, -10];
    const tries = [...steps.map(k => fit(x, y + k * lh)), ...steps.map(k => fit(left, y + k * lh)), ...[1, 2, 3].flatMap(k => steps.slice(0, 7).map(j => fit(x + k * (w + 12), y + j * lh)))];
    // Fläche, um die sich ein Kästchen mit den schon gesetzten überdeckt (passt nichts frei: am wenigsten überdeckt)
    const cover = (b: LabelBox) => boxes.reduce((sum, q) => sum + Math.max(0, Math.min(b.x + b.w, q.x + q.w) - Math.max(b.x, q.x)) * Math.max(0, Math.min(b.y + b.h, q.y + q.h) - Math.max(b.y, q.y)), 0);
    const box = tries.find(b => !boxes.some(q => overlaps(b, q))) ?? tries.reduce((best, b) => (cover(b) < cover(best) ? b : best));
    const first = tries[0];
    if (anchor && (box.y !== first.y || box.x !== first.x)) {
      // Führungslinie vom Punkt zur nächsten Ecke des Kästchens
      const ex = Math.min(Math.max(anchor.x, box.x), box.x + box.w), ey = Math.min(Math.max(anchor.y, box.y), box.y + box.h);
      g.strokeStyle = color; g.lineWidth = 0.75; g.setLineDash([]); g.beginPath(); g.moveTo(anchor.x, anchor.y); g.lineTo(ex, ey); g.stroke();
    }
    boxes.push(source === undefined ? box : { ...box, source });
    g.fillStyle = a.halo; g.fillRect(box.x, box.y, box.w, box.h); g.fillStyle = color; g.fillText(s, box.x + 2, box.y + a.size - 1);
  };
  for (const l of lines) {
    if (l.source < 0) continue;
    const seg = lineInArea(l, p);
    if (!seg) continue;
    g.strokeStyle = inkOf(l.source); g.lineWidth = a.width + (screen && roleOf(l.source) && l.source === o.selected ? 1 : 0); g.setLineDash(roleOf(l.source) ? [] : drawings[l.source].kind === 'tangent' ? a.tangentDash : a.lineDash);
    g.beginPath(); g.moveTo(seg[0], seg[1]); g.lineTo(seg[2], seg[3]);
    g.stroke(); g.setLineDash([]);
  }
  // Tangenten: Ausgleichsfenster (Bedienhilfe, nur am Bildschirm) als blasses Band, auf der Tangente dick; Steigung und Fenster als Text
  const tangentText: { s: string; x: number; y: number; m: { x: number; y: number } }[] = [];
  drawings.forEach((d, i) => {
    if (d.kind !== 'tangent') return;
    const c = curves[d.series], t = c && tangentLine(d, c);
    if (!t) return;
    const on = (x: number) => [p.px(x), p.py(t.y + t.slope * (x - t.x))] as const, lo = on(d.from), hi = on(d.to);
    if (screen) {
      g.fillStyle = i === o.selected ? a.bandSelected : a.band;
      g.fillRect(Math.min(lo[0], hi[0]), T, Math.abs(hi[0] - lo[0]), H);
      g.strokeStyle = i === o.selected ? a.selected : a.control; g.lineWidth = 4; g.beginPath(); g.moveTo(lo[0], lo[1]); g.lineTo(hi[0], hi[1]); g.stroke();
    }
    const m = on(d.at);
    tangentText.push({ s: `${curveName(d.series)}Steigung ${fmt(t.slope)}${unit ? '/s' : ''} bei ${fmt(d.at)}${unit} (Fenster ${fmt(Math.abs(d.to - d.from))}${unit})`, x: Math.max(lo[0], hi[0]) + 8, y: m[1] + 16, m: { x: m[0], y: m[1] } });
  });
  // Waagrechte und Senkrechte: Wert an der Linie, Schnittpunkte mit den Kurven (höchstens fünf je Kurve) mit Koordinaten
  const curveCross: Pt[] = [];
  drawings.forEach((d, i) => {
    if (d.kind !== 'hline' && d.kind !== 'vline') return;
    if (d.kind === 'hline') label(d.role ? `${LIMIT_LABEL[d.role]}${d.role === 'limit' ? '' : d.under ? ' unter' : ' über'} ${fmt(d.y)}` : `y = ${fmt(d.y)}`, d.role ? L + W * 0.03 + 8 : L + 4, p.py(d.y) - 4, inkOf(i), undefined, i);
    else label(`${unit ? 't' : 'x'} = ${fmt(d.x)}${unit}`, p.px(d.x) + 4, T + 12, inkOf(i), undefined, i);
    // Grenzlinien verletzt ein laufendes Signal oft, dort steht die Statistik in der Tabelle
    if (!roleOf(i)) curves.forEach(c => curveCross.push(...curveCrossings(d, c).slice(0, 5)));
  });
  const dot = (x: number, y: number, fill: string) => { g.fillStyle = fill; g.strokeStyle = a.halo; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill(); g.stroke(); };
  const inside = (x: number, y: number) => x >= L && x <= L + W && y >= T && y <= T + H;
  const shownCross = curveCross.filter(q => inside(p.px(q.x), p.py(q.y)));
  const cross = crossings(lines.filter(l => !roleOf(l.source))).filter(q => inside(p.px(q.x), p.py(q.y)));
  // erst alle Punkte, dann die Beschriftungen (die weichen einander aus, aber nicht den Punkten)
  for (const q of shownCross) dot(p.px(q.x), p.py(q.y), a.ink);
  for (const q of cross) dot(p.px(q.x), p.py(q.y), a.marker);
  for (const q of shownCross) { const x = p.px(q.x), y = p.py(q.y); label(`(${fmt(q.x)}${unit} | ${fmt(q.y)})`, x + 7, y + 14, a.text, { x, y }); }
  // Schnittpunkte mit Koordinaten; auf einer Tangente zusätzlich der Abstand in x zwischen ihren Schnittpunkten (T_B)
  for (const q of cross) {
    const x = p.px(q.x), y = p.py(q.y);
    // Rest unter einem Tausendstel des Achsbereichs ist Rundung (Gerade von Hand bei 0): als 0 zeigen
    const zero = (v: number, span: number) => (Math.abs(v) < Math.abs(span) * 1e-3 ? 0 : v);
    label(`(${fmt(zero(q.x, p.xlim[1] - p.xlim[0]))}${unit} | ${fmt(zero(q.y, p.ylim[1] - p.ylim[0]))})`, x + 7, y - 6, a.text, { x, y });
  }
  for (const t of tangentText) label(t.s, t.x, t.y, a.text, t.m);
  drawings.forEach((d, i) => {
    if (d.kind !== 'tangent') return;
    const xs = cross.filter(q => q.a === i || q.b === i).map(q => q.x).sort((u, v) => u - v);
    if (xs.length < 2) return;
    const lo = xs[0], hi = xs[xs.length - 1], y = Math.min(T + H - 4, Math.max(...cross.filter(q => q.a === i || q.b === i).map(q => p.py(q.y))) + 18);
    g.strokeStyle = g.fillStyle = inkOf(i); g.lineWidth = 1; g.beginPath(); g.moveTo(p.px(lo), y - 4); g.lineTo(p.px(hi), y - 4); g.stroke();
    label(`Δ = ${fmt(hi - lo)}${unit}`, (p.px(lo) + p.px(hi)) / 2 - 24, y + 9, inkOf(i));
  });
  // Griffe: Bedienhilfe, immer farbig, nur am Bildschirm
  if (screen) drawings.forEach((d, i) => {
    const ctl = i === o.selected ? a.selected : a.control;
    handlesOf(d, curves, edgeHandleY(p), p).forEach((h, k) => {
      const x = p.px(h.x), y = p.py(h.y);
      g.fillStyle = ctl; g.strokeStyle = a.handleStroke; g.lineWidth = 1.5; g.beginPath();
      // Tangente: runder Griff im Berührpunkt, Fensterränder als schmale Leisten oben am Band
      // Berührpunkt bei mehreren Kurven in der Farbe seiner Kurve, mit Ring in der Farbe der Zeichnung
      if (d.kind === 'tangent') {
        if (k === 0) { g.arc(x, y, 6, 0, 2 * Math.PI); if (many) { g.fillStyle = curveColor(d.series); g.strokeStyle = ctl; g.lineWidth = 2.5; } }
        else g.rect(x - 2.5, y - 8, 5, 16);
      }
      else g.rect(x - 4.5, y - 4.5, 9, 9);
      g.fill(); g.stroke();
    });
  });
  g.restore();
  return boxes;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pt = (p: unknown): p is Pt => !!p && num((p as Pt).x) && num((p as Pt).y);
/** Zeichnungen aus einer Datei prüfen: je Teilbild eine Liste aus Geraden und Tangenten */
export function validDrawings(v: unknown): v is Drawing[][] {
  return Array.isArray(v) && v.every(list => Array.isArray(list) && list.every((d: Drawing) =>
    d?.kind === 'line' ? pt(d.a) && pt(d.b)
      : d?.kind === 'hline' ? num(d.y) : d?.kind === 'vline' ? num(d.x)
      : d?.kind === 'tangent' && Number.isInteger(d.series) && d.series >= 0 && num(d.at) && num(d.from) && num(d.to)));
}
