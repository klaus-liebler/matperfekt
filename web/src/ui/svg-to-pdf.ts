// SVG aus dem DOM (Blockschaltbild, Schaltplan) → PDF über PdfContext. Die Formen und Texte kommen mit ihren berechneten
// Stilen (CSS-Klassen der Editoren), deshalb muss das SVG im Dokument hängen (es darf unsichtbar sein, aber nicht
// display: none). Unterstützt: g, path, rect, circle, ellipse, line, polyline, polygon, text/tspan, marker-end,
// Transformationen; Bilder, Muster, Verläufe und foreignObject fallen weg.
import { PdfContext } from './pdf-context';

/** SVG-Pfaddaten → Befehle auf dem Kontext (absolute Koordinaten, Bögen als Ellipsenbögen) */
export function tracePath(g: PdfContext, d: string): { end?: [number, number]; dir?: number } {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g) ?? [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, prev = '';
  let last: [number, number] | undefined, dir: number | undefined;
  const n = () => Number(tok[i++]);
  const to = (nx: number, ny: number) => { if (nx !== x || ny !== y) dir = Math.atan2(ny - y, nx - x); x = nx; y = ny; last = [x, y]; };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase() && cmd !== 'z' && cmd !== 'Z', C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'M': { const nx = ox + n(), ny = oy + n(); g.moveTo(nx, ny); x = nx; y = ny; sx = x; sy = y; last = [x, y]; cmd = rel ? 'l' : 'L'; break; }
      case 'L': { const nx = ox + n(), ny = oy + n(); g.lineTo(nx, ny); to(nx, ny); break; }
      case 'H': { const nx = ox + n(); g.lineTo(nx, y); to(nx, y); break; }
      case 'V': { const ny = oy + n(); g.lineTo(x, ny); to(x, ny); break; }
      case 'C': { const x1 = ox + n(), y1 = oy + n(), x2 = ox + n(), y2 = oy + n(), nx = ox + n(), ny = oy + n(); g.bezierCurveTo(x1, y1, x2, y2, nx, ny); cx = x2; cy = y2; dir = Math.atan2(ny - y2, nx - x2); x = nx; y = ny; last = [x, y]; break; }
      case 'S': { const r1 = /[CS]/.test(prev) ? [2 * x - cx, 2 * y - cy] : [x, y]; const x2 = ox + n(), y2 = oy + n(), nx = ox + n(), ny = oy + n(); g.bezierCurveTo(r1[0], r1[1], x2, y2, nx, ny); cx = x2; cy = y2; dir = Math.atan2(ny - y2, nx - x2); x = nx; y = ny; last = [x, y]; break; }
      case 'Q': { const qx = ox + n(), qy = oy + n(), nx = ox + n(), ny = oy + n(); g.quadraticCurveTo(qx, qy, nx, ny); cx = qx; cy = qy; dir = Math.atan2(ny - qy, nx - qx); x = nx; y = ny; last = [x, y]; break; }
      case 'T': { const qx = /[QT]/.test(prev) ? 2 * x - cx : x, qy = /[QT]/.test(prev) ? 2 * y - cy : y, nx = ox + n(), ny = oy + n(); g.quadraticCurveTo(qx, qy, nx, ny); cx = qx; cy = qy; dir = Math.atan2(ny - qy, nx - qx); x = nx; y = ny; last = [x, y]; break; }
      case 'A': {
        const rx0 = Math.abs(n()), ry0 = Math.abs(n()), rotDeg = n(), large = n(), sweep = n(), nx = ox + n(), ny = oy + n();
        arcTo(g, x, y, rx0, ry0, rotDeg, !!large, !!sweep, nx, ny);
        to(nx, ny); break;
      }
      case 'Z': g.closePath(); x = sx; y = sy; break;
      default: i++;
    }
    prev = C;
  }
  return { end: last, dir };
}

/** Elliptischer Bogen der SVG-Form (Endpunkt-Parameter) → Mittelpunktform (SVG 1.1, Anhang F.6.5) */
function arcTo(g: PdfContext, x1: number, y1: number, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, x2: number, y2: number) {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) { g.lineTo(x2, y2); return; }
  const phi = (rotDeg * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
  const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (f * rx * yp) / ry, cyp = (-f * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const a0 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let da = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && da > 0) da -= 2 * Math.PI;
  if (sweep && da < 0) da += 2 * Math.PI;
  g.ellipse(cx, cy, rx, ry, phi, a0, a0 + da, !sweep);
}

const px = (v: string | null | undefined, fallback = 0) => { const x = parseFloat(v ?? ''); return Number.isFinite(x) ? x : fallback; };
const attr = (e: Element, k: string) => px(e.getAttribute(k));

/** Matrix eines Elements in Pixeln des Wurzel-SVG (Ursprung oben links, viewBox eingerechnet) */
function matrixOf(e: SVGGraphicsElement, root: SVGSVGElement): DOMMatrix {
  const m = e.getScreenCTM(), r = root.getScreenCTM();
  if (!m || !r) return new DOMMatrix();
  return r.inverse().multiply(m);
}

/** Zeichnet den Ausschnitt box (Pixel des SVG, Vorgabe: ganze Fläche) in eine PDF-Seite gleicher Größe */
export function svgToPdf(svg: SVGSVGElement, box?: { x: number; y: number; w: number; h: number }, background: string | null = 'white'): Uint8Array {
  const r = svg.getBoundingClientRect(), b = box ?? { x: 0, y: 0, w: r.width, h: r.height };
  const g = new PdfContext(b.w, b.h), base = new DOMMatrix([1, 0, 0, 1, -b.x, -b.y]);
  const draw = (e: Element) => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return;
    const tag = e.localName;
    if (tag === 'defs' || tag === 'marker' || tag === 'clipPath' || tag === 'mask' || tag === 'pattern' || tag === 'foreignObject' || tag === 'image' || tag === 'title' || tag === 'style') return;
    if (tag === 'g' || tag === 'svg' || tag === 'a') { for (const c of e.children) draw(c); return; }
    const m = base.multiply(matrixOf(e as SVGGraphicsElement, svg));
    g.save();
    g.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    g.globalAlpha = Number(cs.opacity || 1);
    if (tag === 'text') drawText(g, e as SVGTextElement, cs);
    else {
      g.beginPath();
      let track: { end?: [number, number]; dir?: number } = {};
      if (tag === 'path') track = tracePath(g, e.getAttribute('d') ?? '');
      else if (tag === 'rect') {
        const x = attr(e, 'x'), y = attr(e, 'y'), rw = attr(e, 'width'), rh = attr(e, 'height');
        let rx = px(e.getAttribute('rx'), NaN), ry = px(e.getAttribute('ry'), NaN);
        if (Number.isNaN(rx)) rx = Number.isNaN(ry) ? 0 : ry; if (Number.isNaN(ry)) ry = rx;
        rx = Math.min(rx, rw / 2); ry = Math.min(ry, rh / 2);
        if (rw <= 0 || rh <= 0) { g.restore(); return; }
        if (rx > 0) {
          g.moveTo(x + rx, y); g.lineTo(x + rw - rx, y); g.ellipse(x + rw - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
          g.lineTo(x + rw, y + rh - ry); g.ellipse(x + rw - rx, y + rh - ry, rx, ry, 0, 0, Math.PI / 2);
          g.lineTo(x + rx, y + rh); g.ellipse(x + rx, y + rh - ry, rx, ry, 0, Math.PI / 2, Math.PI);
          g.lineTo(x, y + ry); g.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, 1.5 * Math.PI); g.closePath();
        } else g.rect(x, y, rw, rh);
      } else if (tag === 'circle') { g.arc(attr(e, 'cx'), attr(e, 'cy'), attr(e, 'r'), 0, 2 * Math.PI); g.closePath(); }
      else if (tag === 'ellipse') { g.ellipse(attr(e, 'cx'), attr(e, 'cy'), attr(e, 'rx'), attr(e, 'ry'), 0, 0, 2 * Math.PI); g.closePath(); }
      else if (tag === 'line') { const x1 = attr(e, 'x1'), y1 = attr(e, 'y1'), x2 = attr(e, 'x2'), y2 = attr(e, 'y2'); g.moveTo(x1, y1); g.lineTo(x2, y2); track = { end: [x2, y2], dir: Math.atan2(y2 - y1, x2 - x1) }; }
      else if (tag === 'polyline' || tag === 'polygon') {
        const p = (e.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
        for (let k = 0; k + 1 < p.length; k += 2) (k ? g.lineTo(p[k], p[k + 1]) : g.moveTo(p[k], p[k + 1]));
        if (tag === 'polygon') g.closePath();
        else if (p.length >= 4) track = { end: [p[p.length - 2], p[p.length - 1]], dir: Math.atan2(p[p.length - 1] - p[p.length - 3], p[p.length - 2] - p[p.length - 4]) };
      } else { g.restore(); return; }
      paint(g, cs, tag !== 'line' && tag !== 'polyline' || cs.fill !== 'none');
      const marker = cs.getPropertyValue('marker-end') || e.getAttribute('marker-end');
      const mm = /url\(["']?#([^"')]+)["']?\)/.exec(marker ?? '');
      if (mm && track.end && track.dir !== undefined) drawMarker(g, svg, mm[1], track.end, track.dir, px(cs.strokeWidth, 1));
    }
    g.restore();
  };
  for (const c of svg.children) draw(c);
  return g.toBytes(background);
}

/** Fläche und Rand nach den berechneten Stilen */
function paint(g: PdfContext, cs: CSSStyleDeclaration, fillable: boolean) {
  const fill = cs.fill, stroke = cs.stroke;
  const withAlpha = (c: string, a: number) => (a >= 1 ? c : c.replace(/^rgb\(([^)]*)\)$/, `rgba($1, ${a})`));
  if (fillable && fill && fill !== 'none' && !fill.startsWith('url(')) { g.fillStyle = withAlpha(fill, Number(cs.fillOpacity || 1)); g.fill(cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'); }
  if (stroke && stroke !== 'none' && !stroke.startsWith('url(')) {
    g.strokeStyle = withAlpha(stroke, Number(cs.strokeOpacity || 1));
    g.lineWidth = px(cs.strokeWidth, 1);
    g.setLineDash(cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(v => px(v)) : []);
    g.stroke();
  }
}

/** Pfeilspitze (marker-end mit orient=auto, markerUnits=userSpaceOnUse oder strokeWidth) */
function drawMarker(g: PdfContext, svg: SVGSVGElement, id: string, end: [number, number], dir: number, strokeWidth: number) {
  const m = svg.querySelector(`marker#${CSS.escape(id)}`) as SVGMarkerElement | null;
  if (!m) return;
  const vb = m.viewBox.baseVal, mw = attr(m, 'markerWidth') || 3, mh = attr(m, 'markerHeight') || 3;
  const units = m.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 : strokeWidth;
  const k = vb && vb.width ? Math.min((mw * units) / vb.width, (mh * units) / vb.height) : units;
  const orient = m.getAttribute('orient') ?? '0', angle = orient.startsWith('auto') ? dir : (Number(orient) * Math.PI) / 180;
  for (const c of m.querySelectorAll('path, polygon, circle, rect')) {
    const cs = getComputedStyle(c);
    g.save();
    g.translate(end[0], end[1]); g.rotate(angle); g.scale(k, k); g.translate(-attr(m, 'refX'), -attr(m, 'refY'));
    g.beginPath();
    if (c.localName === 'path') tracePath(g, c.getAttribute('d') ?? '');
    else if (c.localName === 'polygon') { const p = (c.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number); for (let q = 0; q + 1 < p.length; q += 2) (q ? g.lineTo(p[q], p[q + 1]) : g.moveTo(p[q], p[q + 1])); g.closePath(); }
    else if (c.localName === 'circle') g.arc(attr(c, 'cx'), attr(c, 'cy'), attr(c, 'r'), 0, 2 * Math.PI);
    else g.rect(attr(c, 'x'), attr(c, 'y'), attr(c, 'width'), attr(c, 'height'));
    const fill = cs.fill && cs.fill !== 'none' ? cs.fill : (getComputedStyle(m).fill || '#000');
    g.fillStyle = fill; g.fill();
    g.restore();
  }
}

/** Text mit Schrift, Ausrichtung (text-anchor) und Grundlinie; tspan mit eigener Position werden einzeln gesetzt */
function drawText(g: PdfContext, t: SVGTextElement, cs: CSSStyleDeclaration) {
  const font = (s: CSSStyleDeclaration) => `${s.fontStyle === 'italic' || s.fontStyle === 'oblique' ? 'italic ' : ''}${Number(s.fontWeight) >= 600 || s.fontWeight === 'bold' ? 'bold ' : ''}${px(s.fontSize, 12)}px ${s.fontFamily || 'sans-serif'}`;
  const set = (s: CSSStyleDeclaration) => {
    g.font = font(s);
    const a = s.textAnchor; g.textAlign = a === 'middle' ? 'center' : a === 'end' ? 'right' : 'left';
    const b = s.dominantBaseline || s.alignmentBaseline;
    g.textBaseline = b === 'middle' || b === 'central' ? 'middle' : b === 'hanging' || b === 'text-before-edge' ? 'top' : 'alphabetic';
    const fill = s.fill && s.fill !== 'none' ? s.fill : null;
    g.fillStyle = fill ?? 'transparent';
  };
  const spans = [...t.children].filter(c => c.localName === 'tspan') as SVGTSpanElement[];
  const x0 = attr(t, 'x'), y0 = attr(t, 'y');
  if (!spans.length) { set(cs); g.fillText((t.textContent ?? '').replace(/\s+/g, ' '), x0 + attr(t, 'dx'), y0 + attr(t, 'dy')); return; }
  // tspans: mit x/y absolut, sonst hinter dem vorigen
  let x = x0, y = y0;
  for (const s of spans) {
    const scs = getComputedStyle(s);
    if (s.hasAttribute('x')) x = attr(s, 'x');
    if (s.hasAttribute('y')) y = attr(s, 'y');
    x += attr(s, 'dx'); y += attr(s, 'dy');
    set(scs);
    const text = (s.textContent ?? '').replace(/\s+/g, ' ');
    g.fillText(text, x, y);
    if (g.textAlign === 'left') x += g.measureText(text).width;
  }
}
