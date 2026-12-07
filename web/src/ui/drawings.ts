// Zeichnungen in Diagrammen (Scope-Fenster und Skript-Bilder): Geraden und Tangenten an eine Kurve, mit ihren Schnittpunkten.
// Alles steht in Datenkoordinaten, damit es Zoom, Größenänderung und Export übersteht. Die Tangente legt eine Ausgleichsgerade
// (kleinste Quadrate) über das Fenster [from, to] der Kurve; so bleibt die Steigung auch bei verrauschten Messungen ruhig.
// Typischer Einsatz: Wendetangente an eine Sprungantwort, Waagerechte bei Anfangs- und Endwert, die Schnittpunkte geben
// die Ersatztotzeit T_E und die Ausgleichszeit T_B.
import type { Ctx2D, GuideLine, Plotted } from './scope';

export interface Pt { x: number; y: number }
/** Gerade durch zwei Punkte; Tangente an Linie series des Teilbilds bei at, Ausgleich über [from, to] */
export type Drawing = { kind: 'line'; a: Pt; b: Pt } | { kind: 'tangent'; series: number; at: number; from: number; to: number };
export interface Curve { x: ArrayLike<number>; y: ArrayLike<number> }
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

/** Tangente: Punkt bei at auf der Ausgleichsgeraden, Steigung, Zahl der Werte im Fenster */
export function tangentLine(d: Extract<Drawing, { kind: 'tangent' }>, c: Curve): { x: number; y: number; slope: number; n: number } | undefined {
  const f = fitWindow(c, d.from, d.to);
  return f && { x: d.at, y: f.yc + f.slope * (d.at - f.xc), slope: f.slope, n: f.n };
}

/**
 * Wendepunkt: Mitte des Fensters der Breite width mit der größten Steigung (Ausgleichsgerade, gleitend über alle Werte).
 * Richtung: wie die Kurve insgesamt läuft (fallende Sprungantwort: stärkster Abfall). Ergebnis: x der Fenstermitte.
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
  let best: number | undefined, bestSlope = -Infinity, lo = 0, hi = 0;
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
    if (slope > bestSlope) { bestSlope = slope; best = m; }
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
    } else {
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

/** Zahl mit vier gültigen Ziffern und Dezimalkomma */
export const fmt = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(4)).replace('.', ',') : '—');

/** Griffe einer Zeichnung in Datenkoordinaten: Gerade a, b; Tangente Mitte, links, rechts (auf der Tangente) */
export function handlesOf(d: Drawing, curves: Curve[]): Pt[] {
  if (d.kind === 'line') return [d.a, d.b];
  const t = curves[d.series] && tangentLine(d, curves[d.series]);
  if (!t) return [];
  const on = (x: number) => ({ x, y: t.y + t.slope * (x - t.x) });
  return [on(d.at), on(d.from), on(d.to)];
}

export interface PaintOptions {
  dark?: boolean; xUnit?: string;
  /** ausgewählte Zeichnung (Index), Griffe zeigen (Bildschirm, nicht beim Export) */
  selected?: number; handles?: boolean;
  guides?: GuideLine[];
}

/** Zeichnungen, Schnittpunkte und Beschriftungen in ein mit drawPlotOn gezeichnetes Teilbild */
export function paintDrawings(g: Ctx2D, p: Plotted, drawings: Drawing[], curves: Curve[], o: PaintOptions = {}) {
  if (!drawings.length || p.log) return;
  const { x: L, y: T, w: W, h: H } = p.area, unit = o.xUnit ?? '';
  const ink = o.dark ? '#f472b6' : '#c026d3', sel = o.dark ? '#fde047' : '#ea580c', text = o.dark ? '#f1f5f9' : '#1e293b', halo = o.dark ? 'rgba(17,21,28,0.85)' : 'rgba(255,255,255,0.85)';
  const lines = infiniteLines(drawings, curves, o.guides);
  g.save(); g.beginPath(); g.rect(L, T, W, H); g.clip();
  g.font = '11px system-ui';
  const label = (s: string, x: number, y: number, color = text) => {
    const w = g.measureText(s).width;
    x = Math.min(Math.max(x, L + 2), L + W - w - 2); y = Math.min(Math.max(y, T + 12), T + H - 3);
    g.fillStyle = halo; g.fillRect(x - 2, y - 10, w + 4, 13); g.fillStyle = color; g.fillText(s, x, y);
  };
  for (const l of lines) {
    if (l.source < 0) continue;
    const big = 4 * (W + H);
    g.strokeStyle = l.source === o.selected ? sel : ink; g.lineWidth = 1.5; g.setLineDash(drawings[l.source].kind === 'tangent' ? [7, 4] : []);
    g.beginPath();
    if (l.vertical) { const x = p.px(l.x0); g.moveTo(x, T); g.lineTo(x, T + H); }
    else {
      // Richtung in Pixeln: eine Einheit x weiter
      const x1 = p.px(l.x0), y1 = p.py(l.y0), dx = p.px(l.x0 + 1) - x1, dy = p.py(l.y0 + l.slope) - y1, len = Math.hypot(dx, dy) || 1;
      g.moveTo(x1 - (dx / len) * big, y1 - (dy / len) * big); g.lineTo(x1 + (dx / len) * big, y1 + (dy / len) * big);
    }
    g.stroke(); g.setLineDash([]);
  }
  // Tangenten: Fenster der Ausgleichsgeraden dick, Fensterbreite und Steigung als Text
  drawings.forEach((d, i) => {
    if (d.kind !== 'tangent') return;
    const c = curves[d.series], t = c && tangentLine(d, c);
    if (!t) return;
    const on = (x: number) => [p.px(x), p.py(t.y + t.slope * (x - t.x))] as const, a = on(d.from), b = on(d.to);
    g.strokeStyle = i === o.selected ? sel : ink; g.lineWidth = 4; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    const m = on(d.at);
    label(`Fenster ${fmt(Math.abs(d.to - d.from))}${unit}, Steigung ${fmt(t.slope)}${unit ? '/s' : ''}`, Math.max(a[0], b[0]) + 8, m[1] + 16);
  });
  // Schnittpunkte mit Koordinaten; auf einer Tangente zusätzlich der Abstand in x zwischen ihren Schnittpunkten (T_B)
  const cross = crossings(lines).filter(q => { const x = p.px(q.x), y = p.py(q.y); return x >= L && x <= L + W && y >= T && y <= T + H; });
  for (const q of cross) {
    const x = p.px(q.x), y = p.py(q.y);
    g.fillStyle = text; g.strokeStyle = halo; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill(); g.stroke();
    // Rest unter einem Tausendstel des Achsbereichs ist Rundung (Gerade von Hand bei 0): als 0 zeigen
    const zero = (v: number, span: number) => (Math.abs(v) < Math.abs(span) * 1e-3 ? 0 : v);
    label(`(${fmt(zero(q.x, p.xlim[1] - p.xlim[0]))}${unit} | ${fmt(zero(q.y, p.ylim[1] - p.ylim[0]))})`, x + 7, y - 6);
  }
  drawings.forEach((d, i) => {
    if (d.kind !== 'tangent') return;
    const xs = cross.filter(q => q.a === i || q.b === i).map(q => q.x).sort((a, b) => a - b);
    if (xs.length < 2) return;
    const lo = xs[0], hi = xs[xs.length - 1], y = Math.min(T + H - 4, Math.max(...cross.filter(q => q.a === i || q.b === i).map(q => p.py(q.y))) + 18);
    g.strokeStyle = g.fillStyle = i === o.selected ? sel : ink; g.lineWidth = 1; g.beginPath(); g.moveTo(p.px(lo), y - 4); g.lineTo(p.px(hi), y - 4); g.stroke();
    label(`Δ = ${fmt(hi - lo)}${unit}`, (p.px(lo) + p.px(hi)) / 2 - 24, y + 9, i === o.selected ? sel : ink);
  });
  if (o.handles) drawings.forEach((d, i) => {
    handlesOf(d, curves).forEach((h, k) => {
      const x = p.px(h.x), y = p.py(h.y);
      g.fillStyle = i === o.selected ? sel : ink; g.strokeStyle = o.dark ? '#111' : 'white'; g.lineWidth = 1.5; g.beginPath();
      if (d.kind === 'tangent' && k === 0) g.arc(x, y, 6, 0, 2 * Math.PI); else g.rect(x - 4.5, y - 4.5, 9, 9);
      g.fill(); g.stroke();
    });
  });
  g.restore();
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pt = (p: unknown): p is Pt => !!p && num((p as Pt).x) && num((p as Pt).y);
/** Zeichnungen aus einer Datei prüfen: je Teilbild eine Liste aus Geraden und Tangenten */
export function validDrawings(v: unknown): v is Drawing[][] {
  return Array.isArray(v) && v.every(list => Array.isArray(list) && list.every((d: Drawing) =>
    d?.kind === 'line' ? pt(d.a) && pt(d.b)
      : d?.kind === 'tangent' && Number.isInteger(d.series) && d.series >= 0 && num(d.at) && num(d.from) && num(d.to)));
}
