// Signalverlauf mit der Maus zeichnen (Block „Signalverlauf“, Eigenschaftenfenster): Klick auf freie Fläche setzt einen
// Punkt, Ziehen verschiebt ihn (zwischen den Nachbarn, auf ein Raster; Umschalt: ohne Raster), Doppelklick löscht ihn.
import { html, svg } from 'lit';
import { signalPolyline } from '../engine/signal-editor';

export interface SignalView { t: number[]; y: number[]; stairs: boolean; end: number }
/** done: Maus losgelassen (dann ein Rückgängig-Schritt) */
export type SignalChange = (t: number[], y: number[], done: boolean) => void;

const W = 260, H = 150, L = 34, R = 8, T = 8, B = 20;

/** Runde Schrittweite (1, 2, 5 · 10^k) für etwa n Schritte über span */
export function niceStep(span: number, n = 10): number {
  const raw = (span || 1) / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
const fmt = (v: number) => String(+v.toPrecision(4));

/** Achsenbereich zu den Punkten: Zeit ab 0 bis 20 % hinter den letzten Punkt, Werte mit Rand */
export function signalRange(t: number[], y: number[]) {
  const t1 = Math.max(...t, 0), lo = Math.min(...y, 0), hi = Math.max(...y, lo + 1e-9), pad = (hi - lo || 1) * 0.15;
  return { t0: 0, t1: t1 + Math.max(t1 * 0.2, 0.5), y0: lo - pad, y1: hi + pad };
}

/** Punkt an die Stelle setzen, Zeit zwischen den Nachbarn halten */
export function movePoint(t: number[], y: number[], i: number, ti: number, yi: number): { t: number[]; y: number[] } {
  const lo = i > 0 ? t[i - 1] : 0, hi = i < t.length - 1 ? t[i + 1] : Infinity;
  const nt = [...t], ny = [...y];
  nt[i] = Math.min(Math.max(ti, lo), hi); ny[i] = yi;
  return { t: nt, y: ny };
}
/** Neuen Punkt an der richtigen Stelle einfügen; liefert auch seinen Index */
export function insertPoint(t: number[], y: number[], ti: number, yi: number): { t: number[]; y: number[]; i: number } {
  let i = t.findIndex(v => v > ti);
  if (i < 0) i = t.length;
  return { t: [...t.slice(0, i), Math.max(0, ti), ...t.slice(i)], y: [...y.slice(0, i), yi, ...y.slice(i)], i };
}

/** Letzter Druck auf einen Punkt, für den Doppelklick */
let last = { i: -1, at: 0 };

export function signalDraw(v: SignalView, change: SignalChange) {
  const { t, y } = v, r = signalRange(t, y);
  const px = (a: number) => L + (a - r.t0) / (r.t1 - r.t0) * (W - L - R), py = (b: number) => H - B - (b - r.y0) / (r.y1 - r.y0) * (H - T - B);
  let line = '';
  try { const s = signalPolyline(t, y, v.stairs, v.end); line = 'M' + s.x.map((a, k) => `${px(a).toFixed(1)} ${py(s.y[k]).toFixed(1)}`).join('L'); } catch { /* ungültig: nur Punkte */ }
  const dt = niceStep(r.t1 - r.t0, 6), dy = niceStep(r.y1 - r.y0, 4);
  const ticksT = Array.from({ length: Math.floor((r.t1 - r.t0) / dt) + 1 }, (_, k) => k * dt);
  const ticksY = Array.from({ length: Math.floor(r.y1 / dy) - Math.ceil(r.y0 / dy) + 1 }, (_, k) => (Math.ceil(r.y0 / dy) + k) * dy);

  /** Mausposition in Zeit und Wert, auf das feine Raster gerundet (ohne Umschalt) */
  const at = (e: PointerEvent | MouseEvent, range = r) => {
    const s = e.currentTarget as SVGSVGElement, m = s.getScreenCTM()!.inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    let a = range.t0 + (p.x - L) / (W - L - R) * (range.t1 - range.t0), b = range.y0 + (H - B - p.y) / (H - T - B) * (range.y1 - range.y0);
    if (!e.shiftKey) { const st = niceStep(range.t1 - range.t0, 40), sy = niceStep(range.y1 - range.y0, 40); a = Math.round(a / st) * st; b = Math.round(b / sy) * sy; }
    return { a: +Math.max(0, a).toPrecision(6), b: +b.toPrecision(6) };
  };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    const s = e.currentTarget as SVGSVGElement, hit = (e.target as Element).closest('[data-i]');
    let cur = { t, y }, i: number;
    if (hit) {
      i = Number(hit.getAttribute('data-i'));
      // Doppelklick auf einen Punkt löscht ihn (dblclick träfe wegen der Zeigererfassung das ganze Feld)
      const again = last.i === i && e.timeStamp - last.at < 500;
      last = { i, at: e.timeStamp };
      if (again && t.length > 1) { e.preventDefault(); change(t.filter((_, k) => k !== i), y.filter((_, k) => k !== i), true); last = { i: -1, at: 0 }; return; }
    }
    else { const p = at(e), n = insertPoint(t, y, p.a, p.b); cur = n; i = n.i; change(n.t, n.y, false); }
    e.preventDefault();
    s.setPointerCapture(e.pointerId);
    const range = r; // beim Ziehen fest, sonst springt die Achse unter der Maus
    let moved = !hit;
    const move = (m: PointerEvent) => { const p = at(m, range); moved = true; cur = movePoint(cur.t, cur.y, i, p.a, p.b); change(cur.t, cur.y, false); };
    const up = () => { s.removeEventListener('pointermove', move); s.removeEventListener('pointerup', up); s.removeEventListener('pointercancel', up); if (moved) { last = { i: -1, at: 0 }; change(cur.t, cur.y, true); } };
    s.addEventListener('pointermove', move); s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
  };
  return html`<svg class="ma-signal" viewBox="0 0 ${W} ${H}" role="img" aria-label="Signalverlauf zeichnen" @pointerdown=${down}>
    ${ticksT.map(a => svg`<path class="grid" d="M${px(a)} ${T}V${H - B}"/><text class="tick" x=${px(a)} y=${H - 6} text-anchor="middle">${fmt(a)}</text>`)}
    ${ticksY.map(b => svg`<path class="grid ${b === 0 ? 'zero' : ''}" d="M${L} ${py(b)}H${W - R}"/><text class="tick" x=${L - 3} y=${py(b) + 3} text-anchor="end">${fmt(b)}</text>`)}
    <path class="axes" d="M${L} ${T}V${H - B}H${W - R}"/>
    <path class="sig" d=${line}/>
    ${t.map((a, k) => svg`<circle data-i=${k} cx=${px(a)} cy=${py(y[k])} r="4.5"><title>${fmt(a)} s: ${fmt(y[k])}</title></circle>`)}
  </svg>`;
}
