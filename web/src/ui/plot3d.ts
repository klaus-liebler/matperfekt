// 3D-Diagramme (Api/Graphics3D.cs): Flächen (surf, mesh) und Raumkurven (plot3) in Parallelprojektion wie MATLABs
// view(az, el). Die Achsen bilden einen Kasten; auf seinen drei hinteren Wänden liegen die Gitterlinien, an den vorderen
// unteren Kanten die Teilstriche. Flächenstücke und Linienstücke werden nach ihrer Tiefe sortiert und von hinten nach
// vorn gemalt (Maleralgorithmus); das reicht für Flächen ohne Durchdringung, wie sie in der Lehre vorkommen.
import { richBox, type Interpreter } from './mathtext';
import type { Ctx2D, Plotted } from './scope';

export interface Surface3 { kind: 'surf' | 'mesh'; rows: number; cols: number; x: number[]; y: number[]; z: number[] }
export interface Line3 { x: number[]; y: number[]; z: number[]; label: string; style?: string; color?: string; width?: number }
export interface Three {
  view: [number, number];
  surfaces: Surface3[]; lines: Line3[];
  xlabel?: string; ylabel?: string; zlabel?: string; title?: string;
  xlim?: [number | null, number | null]; ylim?: [number | null, number | null]; zlim?: [number | null, number | null];
  colormap?: string; colorbar?: boolean; grid?: boolean;
  interpreters?: { title?: Interpreter; xlabel?: Interpreter; ylabel?: Interpreter; zlabel?: Interpreter };
  colors: readonly string[];
}

/** Stützstellen der Farbtabellen (gleichmäßig verteilt, dazwischen linear) */
const MAPS: Record<string, string[]> = {
  parula: ['#3e26a8', '#4743f8', '#2c73fb', '#1d93e1', '#0aaccb', '#26bca1', '#76c46a', '#c5bd3d', '#fdbe3d', '#f5e125', '#f9fb15'],
  jet: ['#00008f', '#0000ff', '#0080ff', '#00ffff', '#80ff80', '#ffff00', '#ff8000', '#ff0000', '#800000'],
  turbo: ['#30123b', '#4662d7', '#36aaf9', '#1ae4b6', '#72fe5e', '#c8ef34', '#faba39', '#f66b19', '#ca2a04', '#7a0403'],
  viridis: ['#440154', '#482878', '#3e4a89', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
  hot: ['#0b0000', '#550000', '#a00000', '#ea0000', '#ff3700', '#ff8200', '#ffcc00', '#ffff2a', '#ffff95', '#ffffff'],
  cool: ['#00ffff', '#ff00ff'],
  gray: ['#000000', '#ffffff'],
};
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/** Farbe für den Wert v im Bereich [lo, hi] aus der Farbtabelle (Vorgabe parula) */
export function colormapColor(name: string | undefined, v: number, lo: number, hi: number): string {
  const m = MAPS[name ?? 'parula'] ?? MAPS.parula;
  let t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
  t = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0.5));
  const p = t * (m.length - 1), k = Math.min(m.length - 2, Math.floor(p)), f = p - k;
  const a = rgb(m[k]), b = rgb(m[k + 1]);
  return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * f)).join(',')})`;
}

function niceTicks(a: number, b: number, target = 5): number[] {
  if (!(b > a)) return [a];
  const raw = (b - a) / target, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag, out: number[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
  return out;
}
const fmt = (v: number) => { const a = Math.abs(v); return a !== 0 && (a >= 1e5 || a < 1e-3) ? v.toExponential(1) : String(+v.toPrecision(6)); };

type Range = [number, number];
function range(values: number[][], fixed?: [number | null, number | null]): Range {
  let lo = Infinity, hi = -Infinity;
  for (const vs of values) for (const v of vs) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!(lo <= hi)) { lo = 0; hi = 1; }
  if (lo === hi) { lo -= 0.5; hi += 0.5; }
  // runde Grenzen wie MATLABs Achsen (nicht bei festen)
  const t = niceTicks(lo, hi), step = t.length > 1 ? t[1] - t[0] : 1;
  let a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
  if (fixed?.[0] != null && Number.isFinite(fixed[0])) a = fixed[0];
  if (fixed?.[1] != null && Number.isFinite(fixed[1])) b = fixed[1];
  return [a, b];
}

/**
 * Projektion wie MATLABs viewmtx: Bildschirm-x = cos az·x + sin az·y, Bildschirm-y = −sin el sin az·x + sin el cos az·y
 * + cos el·z, Tiefe (zum Betrachter hin größer) = cos el sin az·x − cos el cos az·y + sin el·z. Daten vorher auf einen
 * Kasten mit Seiten 1, 1, 0,8 normiert.
 */
export function projector(view: [number, number], xr: Range, yr: Range, zr: Range) {
  const az = view[0] * Math.PI / 180, el = view[1] * Math.PI / 180;
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const n = (v: number, r: Range, s: number) => ((v - r[0]) / (r[1] - r[0]) - 0.5) * s;
  return (x: number, y: number, z: number): [number, number, number] => {
    const u = n(x, xr, 1), v = n(y, yr, 1), w = n(z, zr, 0.8);
    return [ca * u + sa * v, -se * sa * u + se * ca * v + ce * w, ce * sa * u - ce * ca * v + se * w];
  };
}

interface Item { depth: number; draw: () => void }

export function drawPlot3On(g: Ctx2D, w: number, h: number, o: Three): Plotted {
  g.textAlign = 'left';
  const xs = [...o.surfaces.map(s => s.x), ...o.lines.map(l => l.x)];
  const ys = [...o.surfaces.map(s => s.y), ...o.lines.map(l => l.y)];
  const zs = [...o.surfaces.map(s => s.z), ...o.lines.map(l => l.z)];
  const xr = range(xs, o.xlim), yr = range(ys, o.ylim), zr = range(zs, o.zlim);
  // Farbbereich: Wertebereich von z der Flächen
  let clo = Infinity, chi = -Infinity;
  for (const s of o.surfaces) for (const v of s.z) if (Number.isFinite(v)) { clo = Math.min(clo, v); chi = Math.max(chi, v); }
  if (!(clo <= chi)) { clo = zr[0]; chi = zr[1]; }
  const P = projector(o.view, xr, yr, zr);

  // Platz: Überschrift oben, Farbskala rechts, Ränder für Beschriftungen
  let top = 10;
  if (o.title) {
    g.fillStyle = '#334'; g.font = '600 12px system-ui';
    const tb = richBox(g, o.title, o.interpreters?.title ?? 'tex');
    top = Math.max(26, Math.ceil(tb.a + tb.d + 10));
    tb.draw(g, Math.max(8, (w - tb.w) / 2), Math.max(16, Math.ceil(tb.a + 4)));
  }
  const barW = o.colorbar && o.surfaces.length ? 56 : 0;
  const area = { x: 58, y: top + 6, w: Math.max(40, w - 102 - barW), h: Math.max(40, h - top - 40) };
  const corners: [number, number, number][] = [];
  for (const x of xr) for (const y of yr) for (const z of zr) corners.push(P(x, y, z));
  const bx = [Math.min(...corners.map(c => c[0])), Math.max(...corners.map(c => c[0]))];
  const by = [Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[1]))];
  const scale = Math.min(area.w / (bx[1] - bx[0] || 1), area.h / (by[1] - by[0] || 1));
  const cx = area.x + area.w / 2 - scale * (bx[0] + bx[1]) / 2, cy = area.y + area.h / 2 + scale * (by[0] + by[1]) / 2;
  const S = (x: number, y: number, z: number): [number, number, number] => { const p = P(x, y, z); return [cx + scale * p[0], cy - scale * p[1], p[2]]; };

  // Hintere Wände: die, deren äußere Normale vom Betrachter weg zeigt (Tiefe der Wandmitte kleiner als die des Kastens)
  const mid = (r: Range) => (r[0] + r[1]) / 2, center = P(mid(xr), mid(yr), mid(zr))[2];
  const back = (axis: 0 | 1 | 2, side: 0 | 1) => {
    const q = [mid(xr), mid(yr), mid(zr)]; q[axis] = [xr, yr, zr][axis][side];
    return P(q[0], q[1], q[2])[2] < center - 1e-9;
  };
  const backSide = ([0, 1, 2] as const).map(a => (back(a, 0) ? 0 : back(a, 1) ? 1 : -1));
  const ranges = [xr, yr, zr], ticks = ranges.map(r => niceTicks(r[0], r[1]));
  const pt = (a: number[]) => S(a[0], a[1], a[2]);
  const line = (p: number[], q: number[]) => { const a = pt(p), b = pt(q); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };

  // Wände mit Gitter
  g.lineWidth = 1;
  for (const axis of [0, 1, 2] as const) {
    const side = backSide[axis];
    if (side < 0) continue;
    const fixed = ranges[axis][side as 0 | 1], others = ([0, 1, 2] as const).filter(k => k !== axis);
    const corner = (u: number, v: number) => { const q = [0, 0, 0]; q[axis] = fixed; q[others[0]] = u; q[others[1]] = v; return q; };
    const [r0, r1] = [ranges[others[0]], ranges[others[1]]];
    const quad = [corner(r0[0], r1[0]), corner(r0[1], r1[0]), corner(r0[1], r1[1]), corner(r0[0], r1[1])].map(pt);
    g.fillStyle = '#ffffff'; g.beginPath(); quad.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill();
    if (o.grid !== false) {
      g.strokeStyle = '#e3e6ec';
      for (const t of ticks[others[0]]) line(corner(t, r1[0]), corner(t, r1[1]));
      for (const t of ticks[others[1]]) line(corner(r0[0], t), corner(r0[1], t));
    }
    g.strokeStyle = '#b8bec8';
    g.beginPath(); quad.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.stroke();
  }

  // Flächen und Linien nach Tiefe
  const items: Item[] = [];
  const inZ = (v: number) => v >= zr[0] - 1e-12 * (zr[1] - zr[0]) && v <= zr[1] + 1e-12 * (zr[1] - zr[0]);
  for (const s of o.surfaces) {
    const at = (i: number, j: number) => i * s.cols + j;
    const proj = s.x.map((_, k) => S(s.x[k], s.y[k], s.z[k]));
    for (let i = 0; i + 1 < s.rows; i++) for (let j = 0; j + 1 < s.cols; j++) {
      const k = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      const zv = k.map(q => s.z[q]);
      if (zv.some(v => !Number.isFinite(v) || !inZ(v)) || k.some(q => !Number.isFinite(s.x[q]) || !Number.isFinite(s.y[q]))) continue;
      const q = k.map(n => proj[n]), depth = (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4;
      const color = colormapColor(o.colormap, (zv[0] + zv[1] + zv[2] + zv[3]) / 4, clo, chi);
      items.push({
        depth, draw: () => {
          g.beginPath(); q.forEach((p, n) => (n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
          if (s.kind === 'surf') { g.fillStyle = color; g.fill(); g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 0.5; g.stroke(); }
          else { g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = color; g.lineWidth = 1; g.stroke(); }
        },
      });
    }
  }
  o.lines.forEach((l, n) => {
    const color = l.color ?? o.colors[n % o.colors.length], marker = l.style === 'o' || l.style === 'x';
    const p = l.x.map((_, k) => S(l.x[k], l.y[k], l.z[k]));
    for (let k = 0; k < p.length; k++) {
      const ok = (m: number) => Number.isFinite(l.x[m]) && Number.isFinite(l.y[m]) && Number.isFinite(l.z[m]);
      if (marker && ok(k)) items.push({
        depth: p[k][2] + 1e-6, draw: () => {
          g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath();
          if (l.style === 'o') g.arc(p[k][0], p[k][1], 3.5, 0, 2 * Math.PI);
          else { g.moveTo(p[k][0] - 3.5, p[k][1] - 3.5); g.lineTo(p[k][0] + 3.5, p[k][1] + 3.5); g.moveTo(p[k][0] + 3.5, p[k][1] - 3.5); g.lineTo(p[k][0] - 3.5, p[k][1] + 3.5); }
          g.stroke();
        },
      });
      if (!marker && k + 1 < p.length && ok(k) && ok(k + 1)) items.push({
        // etwas nach vorn, damit Linien auf einer Fläche sichtbar bleiben
        depth: (p[k][2] + p[k + 1][2]) / 2 + 1e-6, draw: () => {
          g.strokeStyle = color; g.lineWidth = l.width ?? 2; g.setLineDash(l.style === 'dash' ? [6, 4] : []);
          g.beginPath(); g.moveTo(p[k][0], p[k][1]); g.lineTo(p[k + 1][0], p[k + 1][1]); g.stroke(); g.setLineDash([]);
        },
      });
    }
  });
  items.sort((a, b) => a.depth - b.depth).forEach(it => it.draw());

  // Teilstriche und Beschriftungen an den vorderen Kanten: x und y unten, z an der linken senkrechten Kante
  const [sx, sy] = [cx + scale * P(mid(xr), mid(yr), mid(zr))[0], cy - scale * P(mid(xr), mid(yr), mid(zr))[1]];
  const zLow = zr[0];
  const front = (axis: 0 | 1) => { const s = backSide[axis]; return ranges[axis][s === 0 ? 1 : 0]; };
  g.font = '11px system-ui'; g.fillStyle = '#667'; g.strokeStyle = '#99a'; g.lineWidth = 1;
  // Beschriftungen, die schon stehen: eine neue, die eine davon überdeckt, entfällt (Ecken, an denen zwei Achsen enden)
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  const label = (text: string, at: [number, number], dir: [number, number], ip: Interpreter | undefined, bold = false) => {
    if (!text) return;
    g.font = bold ? '12px system-ui' : '11px system-ui'; g.fillStyle = bold ? '#334' : '#667';
    const b = richBox(g, text, ip ?? 'tex');
    const x = at[0] + dir[0] - b.w / 2 + dir[0] / Math.max(1, Math.hypot(...dir)) * b.w / 2;
    const y = at[1] + dir[1] + (b.a - b.d) / 2, box = { x: x - 2, y: y - b.a - 1, w: b.w + 4, h: b.a + b.d + 2 };
    if (taken.some(r => r.x < box.x + box.w && box.x < r.x + r.w && r.y < box.y + box.h && box.y < r.y + r.h)) return;
    taken.push(box);
    b.draw(g, x, y);
  };
  const out = (p: [number, number, number], d = 12): [number, number] => {
    const vx = p[0] - sx, vy = p[1] - sy, n = Math.hypot(vx, vy) || 1;
    return [(vx / n) * d, (vy / n) * d];
  };
  const steep = Math.abs(o.view[1]) > 89.5;
  ([0, 1] as const).forEach(axis => {
    const other = axis === 0 ? 1 : 0, at = front(other as 0 | 1);
    const q = (t: number) => { const v = [0, 0, zLow]; v[axis] = t; v[other] = at; return pt(v); };
    const e0 = q(ranges[axis][0]), e1 = q(ranges[axis][1]);
    if (Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) < 20) return;
    g.strokeStyle = '#99a'; g.beginPath(); g.moveTo(e0[0], e0[1]); g.lineTo(e1[0], e1[1]); g.stroke();
    for (const t of ticks[axis]) {
      const p = q(t), d = out(p, 14);
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + d[0] * 0.3, p[1] + d[1] * 0.3); g.stroke();
      label(fmt(t), [p[0], p[1]], d, 'none');
    }
    const m = q(mid(ranges[axis]));
    label((axis === 0 ? o.xlabel : o.ylabel) ?? '', [m[0], m[1]], out(m, 34), axis === 0 ? o.interpreters?.xlabel : o.interpreters?.ylabel, true);
  });
  if (!steep) {
    // senkrechte Kante ganz links
    let best: number[] | undefined, bestX = Infinity;
    for (const x of xr) for (const y of yr) { const p = S(x, y, zr[0]); if (p[0] < bestX - 1e-6) { bestX = p[0]; best = [x, y]; } }
    const q = (t: number) => pt([best![0], best![1], t]);
    for (const t of ticks[2]) {
      const p = q(t);
      g.strokeStyle = '#99a'; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] - 4, p[1]); g.stroke();
      label(fmt(t), [p[0] - 6, p[1]], [-12, 0], 'none');
    }
    if (o.zlabel) {
      const m = q(mid(zr));
      g.save(); g.translate(m[0] - 38, m[1]); g.rotate(-Math.PI / 2);
      g.font = '12px system-ui'; g.fillStyle = '#334';
      const b = richBox(g, o.zlabel, o.interpreters?.zlabel ?? 'tex'); b.draw(g, -b.w / 2, 0);
      g.restore();
    }
  }

  // Farbskala
  if (barW) {
    const x0 = w - barW + 6, y0 = area.y + 4, hh = area.h - 8, n = 64;
    for (let k = 0; k < n; k++) { g.fillStyle = colormapColor(o.colormap, clo + (chi - clo) * (k + 0.5) / n, clo, chi); g.fillRect(x0, y0 + hh * (1 - (k + 1) / n), 14, hh / n + 0.5); }
    g.strokeStyle = '#99a'; g.beginPath(); g.rect(x0, y0, 14, hh); g.stroke();
    g.font = '11px system-ui'; g.fillStyle = '#667'; g.textAlign = 'left';
    for (const t of niceTicks(clo, chi)) if (t >= clo && t <= chi) { const y = y0 + hh * (1 - (t - clo) / (chi - clo || 1)); g.fillText(fmt(t), x0 + 18, y + 4); }
  }

  // Legende der Raumkurven mit Namen
  const named = o.lines.map((l, n) => ({ l, n })).filter(e => e.l.label);
  if (named.length) {
    g.font = '11px system-ui'; g.textAlign = 'left';
    const lw = Math.max(...named.map(e => g.measureText(e.l.label).width)) + 34, x0 = w - barW - lw - 8;
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(x0, top + 4, lw, named.length * 16 + 6);
    named.forEach((e, k) => {
      const y = top + 14 + k * 16;
      g.strokeStyle = e.l.color ?? o.colors[e.n % o.colors.length]; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x0 + 6, y); g.lineTo(x0 + 24, y); g.stroke();
      g.fillStyle = '#334'; g.fillText(e.l.label, x0 + 28, y + 4);
    });
  }

  // Für Messlinien und Zeichnungen gibt es in 3D keine Achsenabbildung: Pixel bleiben Pixel
  return { x: v => v, y: v => v, px: v => v, py: v => v, xlim: xr, ylim: yr, area };
}
