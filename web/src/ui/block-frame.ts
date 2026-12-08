// Lage eines Blocks im Diagramm: Größe (vom Nutzer gezogen), Drehung in 90°-Schritten und Spiegeln wie in Simulink
// (Strg+R, Strg+I). Das Symbol (ui/symbols.ts) zeichnet immer ungedreht in seiner natürlichen Größe w × h; hier entstehen
// daraus die Transformation, die umschließende Box und die Lage und Richtung jedes Ports. Alles bleibt auf dem 10-px-Raster.
import { portY, type Look } from './symbols';

export type Rotation = 0 | 90 | 180 | 270;
/** Was ein Block über seine Lage speichert (BlockInstance) */
export interface Placement { size?: [number, number]; rot?: Rotation; flip?: boolean }

const GRID = 10;
const snap = (v: number) => Math.round(v / GRID) * GRID;

export interface Frame {
  /** Größe des ungedrehten Blocks (natürlich oder gezogen) */
  W: number; H: number;
  /** Umschließende Box im Diagramm (gedreht) */
  w: number; h: number;
  /** Streckung des Symbols in x und y */
  sx: number; sy: number;
  /** Abbildung lokal (W × H) → Diagramm relativ zur linken oberen Ecke: [a, b, c, d, e, f] wie SVG matrix() */
  m: [number, number, number, number, number, number];
  /** Port: lokal (am Rand des W × H-Rechtecks), im Diagramm relativ zur Ecke und Richtung nach außen */
  port(out: boolean, i: number): { u: number; v: number; x: number; y: number; dx: number; dy: number };
  /** Ohne Drehung, Spiegeln und Streckung */
  plain: boolean;
}

/** Kleinste Größe: Breite 20, Höhe die natürliche (sonst rückten die Ports zu dicht) */
export const minSize = (g: Pick<Look, 'w' | 'h' | 'square'>): [number, number] => (g.square ? [g.w, g.h] : [Math.min(20, g.w), g.h]);

/** Gezogene Größe auf Raster und Mindestgröße bringen; undefined, wenn sie der natürlichen entspricht */
export function clampSize(g: Pick<Look, 'w' | 'h' | 'square'>, W: number, H: number): [number, number] | undefined {
  // quadratisch (runder Summierer): die größere Seite zählt, so bleibt der Kreis rund
  if (g.square) W = H = Math.max(W, H);
  const [mw, mh] = minSize(g), w = Math.max(mw, snap(W)), h = Math.max(mh, snap(H));
  return w === g.w && h === g.h ? undefined : [w, h];
}

export function frameOf(g: Pick<Look, 'w' | 'h' | 'ni' | 'no' | 'ports' | 'square'>, p: Placement = {}): Frame {
  let [W, H] = p.size ? [Math.max(minSize(g)[0], p.size[0]), Math.max(g.h, p.size[1])] : [g.w, g.h];
  if (g.square) W = H = Math.max(W, H);
  const rot = p.rot ?? 0, flip = !!p.flip;
  // linear: erst spiegeln (x → −x), dann im Uhrzeigersinn drehen (Bildschirm: y nach unten)
  const f = flip ? -1 : 1;
  const [a, b, c, d] = rot === 0 ? [f, 0, 0, 1] : rot === 90 ? [0, f, -1, 0] : rot === 180 ? [-f, 0, 0, -1] : [0, -f, 1, 0];
  const corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([u, v]) => [a * u + c * v, b * u + d * v]);
  const e = -Math.min(...corners.map(q => q[0])), ff = -Math.min(...corners.map(q => q[1]));
  const [w, h] = rot === 90 || rot === 270 ? [H, W] : [W, H];
  const sx = W / g.w, sy = H / g.h;
  const port = (out: boolean, i: number) => {
    // eigene Lage (runder Summierer): mit dem Block gestreckt, Richtung wie die Achse, an der er liegt
    const spot = (out ? g.ports?.out : g.ports?.in)?.[i];
    if (spot) {
      const u = spot.u * sx, v = spot.v * sy;
      return { u, v, x: a * u + c * v + e || 0, y: b * u + d * v + ff || 0, dx: a * spot.du + c * spot.dv || 0, dy: b * spot.du + d * spot.dv || 0 };
    }
    const n = out ? g.no : g.ni, u = out ? W : 0;
    const v = H === g.h ? portY(n, i, g.h) : snap(portY(n, i, g.h) * sy);
    const du = out ? 1 : -1;
    // || 0: keine −0 (Vergleiche und JSON)
    return { u, v, x: a * u + c * v + e || 0, y: b * u + d * v + ff || 0, dx: a * du || 0, dy: b * du || 0 };
  };
  return { W, H, w, h, sx, sy, m: [a, b, c, d, e, ff], port, plain: !rot && !flip && W === g.w && H === g.h };
}

/** Nächste Drehung: im Uhrzeigersinn (+90) oder dagegen */
export const rotated = (rot: Rotation | undefined, cw: boolean): Rotation => (((rot ?? 0) + (cw ? 90 : 270)) % 360) as Rotation;
