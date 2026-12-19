// Zoom der Ansichten „Bearbeiten“ und „PDF-Vorschau“ der App „LaTeX“: Stufen, Mausrad, gemerkter Wert je Ansicht und
// Verschieben des Ausschnitts, sodass die Stelle unter dem Mauszeiger (sonst die Mitte) stehen bleibt.
export type ZoomView = 'wysiwyg' | 'pdf';
export const ZOOM_MIN = 0.5, ZOOM_MAX = 4;
const STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
/** Nächste Stufe über (dir 1) oder unter (dir -1) z; am Rand die letzte */
export function stepZoom(z: number, dir: 1 | -1): number {
  return dir > 0 ? STEPS.find(s => s > z + 0.005) ?? ZOOM_MAX : [...STEPS].reverse().find(s => s < z - 0.005) ?? ZOOM_MIN;
}
/** Strg+Mausrad bzw. Zwei-Finger-Zoom, gleiche Schrittweite wie im Blockdiagramm (ui/diagram.ts) */
export const wheelZoom = (z: number, deltaY: number) => clampZoom(z * Math.exp(-deltaY / 500));

const key = (v: ZoomView) => `matperfekt.latex.zoom.${v}`;
export function loadZoom(v: ZoomView): number {
  try { const z = Number(localStorage.getItem(key(v))); return z > 0 ? clampZoom(z) : 1; } catch { return 1; }
}
export function saveZoom(v: ZoomView, z: number) { try { localStorage.setItem(key(v), String(z)); } catch { /* privat */ } }

/** apply ändert die Größe von el; danach scrollen, bis dieselbe Stelle von el wieder am Punkt at (Fensterkoordinaten) liegt */
export function zoomAround(scroller: HTMLElement, el: HTMLElement, apply: () => void, at?: { x: number; y: number }) {
  const s = scroller.getBoundingClientRect(), a = el.getBoundingClientRect();
  const x = at?.x ?? s.left + scroller.clientWidth / 2, y = at?.y ?? s.top + scroller.clientHeight / 2;
  const fx = a.width ? (x - a.left) / a.width : 0, fy = a.height ? (y - a.top) / a.height : 0;
  apply();
  const b = el.getBoundingClientRect();
  scroller.scrollLeft += b.left + fx * b.width - x;
  scroller.scrollTop += b.top + fy * b.height - y;
}
