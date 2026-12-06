// Mehrfachauswahl im Blockdiagramm: Blöcke, Leitungen und Grafik gemeinsam markieren, verschieben, löschen, kopieren.
// Reine Funktionen auf dem Diagramm (ohne DOM), damit sie sich ohne Browser prüfen lassen (test/selection.test.ts).
import type { BlockInstance, Diagram, Line, Shape } from '../engine/model';
import type { Pt } from './routing';

export interface Selection { blocks: Set<string>; lines: Set<number>; shapes: Set<number> }
export type Rect = { x: number; y: number; w: number; h: number };
/** Zwischenablage: Blöcke mit den Leitungen zwischen ihnen und Grafik */
export interface Clip { blocks: BlockInstance[]; lines: Line[]; shapes: Shape[] }

export const emptySelection = (): Selection => ({ blocks: new Set(), lines: new Set(), shapes: new Set() });
export const selectionSize = (s: Selection) => s.blocks.size + s.lines.size + s.shapes.size;
const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const contains = (r: Rect, b: Rect) => inside(r, b.x, b.y) && inside(r, b.x + b.w, b.y + b.h);
/** Rechteck aus zwei Ecken in beliebiger Lage */
export const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }): Rect =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

/**
 * Was ein aufgezogener Rahmen erfasst: Blöcke und Grafik ganz im Rahmen, Leitungen zwischen erfassten Blöcken
 * und Leitungen, deren Verlauf ganz im Rahmen liegt.
 */
export function selectInRect(d: Diagram, r: Rect, blockRect: (b: BlockInstance) => Rect, paths: readonly Pt[][], shapeRect: (s: Shape) => Rect): Selection {
  const s = emptySelection();
  for (const b of d.blocks) if (contains(r, blockRect(b))) s.blocks.add(b.id);
  d.lines.forEach((l, i) => {
    const p = paths[i];
    if ((s.blocks.has(l.from.block) && s.blocks.has(l.to.block)) || (p?.length && p.every(([x, y]) => inside(r, x, y)))) s.lines.add(i);
  });
  (d.shapes ?? []).forEach((sh, i) => { if (contains(r, shapeRect(sh))) s.shapes.add(i); });
  return s;
}

/** Vereinigung (Strg/Umschalt + Rahmen) */
export const union = (a: Selection, b: Selection): Selection =>
  ({ blocks: new Set([...a.blocks, ...b.blocks]), lines: new Set([...a.lines, ...b.lines]), shapes: new Set([...a.shapes, ...b.shapes]) });

/** Nimmt ein Element hinzu oder heraus (Strg/Umschalt + Klick) */
export function toggle(s: Selection, kind: 'block' | 'line' | 'shape', id: string | number): Selection {
  const n = union(s, emptySelection()), set = (kind === 'block' ? n.blocks : kind === 'line' ? n.lines : n.shapes) as Set<string | number>;
  if (set.has(id)) set.delete(id); else set.add(id);
  return n;
}

/** Alles im Diagramm */
export const selectAll = (d: Diagram): Selection =>
  ({ blocks: new Set(d.blocks.map(b => b.id)), lines: new Set(d.lines.map((_, i) => i)), shapes: new Set((d.shapes ?? []).map((_, i) => i)) });

/**
 * Verschiebt die markierten Blöcke und Grafiken um dx, dy (Vielfache des Rasters). Leitungen zwischen zwei verschobenen
 * Blöcken nehmen ihren von Hand verlegten Verlauf mit; alle anderen sucht der Router neu.
 */
export function moveSelection(d: Diagram, s: Selection, dx: number, dy: number, from?: { blocks: Map<string, [number, number]>; shapes: Map<number, [number, number]>; routes: Map<number, readonly number[]> }) {
  const start = from ?? snapshot(d, s);
  for (const b of d.blocks) { const p = start.blocks.get(b.id); if (p) { b.x = p[0] + dx; b.y = p[1] + dy; } }
  (d.shapes ?? []).forEach((sh, i) => { const p = start.shapes.get(i); if (p) { sh.x = p[0] + dx; sh.y = p[1] + dy; } });
  // route: abwechselnd x, y, x, … (routing.ts, manualPath)
  for (const [i, r] of start.routes) d.lines[i].route = r.map((v, k) => v + (k % 2 ? dy : dx));
  return start;
}
/** Ausgangslage für moveSelection beim Ziehen (jede Mausbewegung rechnet vom Anfang aus) */
export function snapshot(d: Diagram, s: Selection) {
  const blocks = new Map(d.blocks.filter(b => s.blocks.has(b.id)).map(b => [b.id, [b.x, b.y] as [number, number]]));
  const shapes = new Map((d.shapes ?? []).flatMap((sh, i) => (s.shapes.has(i) ? [[i, [sh.x, sh.y] as [number, number]] as const] : [])));
  const routes = new Map(d.lines.flatMap((l, i) => (l.route && blocks.has(l.from.block) && blocks.has(l.to.block) ? [[i, [...l.route]] as const] : [])));
  return { blocks, shapes, routes };
}

/** Löscht die Auswahl: Blöcke mit allen ihren Leitungen, markierte Leitungen und Grafik. */
export function deleteSelection(d: Diagram, s: Selection) {
  d.lines = d.lines.filter((l, i) => !s.lines.has(i) && !s.blocks.has(l.from.block) && !s.blocks.has(l.to.block));
  d.blocks = d.blocks.filter(b => !s.blocks.has(b.id));
  if (d.shapes) d.shapes = d.shapes.filter((_, i) => !s.shapes.has(i));
}

/** Kopie der Auswahl: Blöcke (mit Submodell-Inhalt), Leitungen zwischen ihnen, Grafik */
export function copySelection(d: Diagram, s: Selection): Clip {
  const clone = <T>(v: T): T => structuredClone(v);
  return {
    blocks: d.blocks.filter(b => s.blocks.has(b.id)).map(clone),
    lines: d.lines.filter(l => s.blocks.has(l.from.block) && s.blocks.has(l.to.block)).map(clone),
    shapes: (d.shapes ?? []).filter((_, i) => s.shapes.has(i)).map(clone),
  };
}

/** Freier Name: Basis ohne Zahl am Ende, dann die nächste freie Nummer (Verstärkung → Verstärkung1) */
export function freeName(taken: Set<string>, id: string): string {
  if (!taken.has(id)) return id;
  const base = id.replace(/\d+$/, '');
  for (let n = 1; ; n++) if (!taken.has(base + n)) return base + n;
}

/** Fügt die Zwischenablage um dx, dy versetzt ein, mit neuen Namen. Liefert die Auswahl des Eingefügten. */
export function paste(d: Diagram, c: Clip, dx: number, dy: number): Selection {
  const s = emptySelection(), taken = new Set(d.blocks.map(b => b.id)), names = new Map<string, string>();
  for (const b of c.blocks) {
    const id = freeName(taken, b.id);
    taken.add(id); names.set(b.id, id); s.blocks.add(id);
    d.blocks.push({ ...structuredClone(b), id, x: b.x + dx, y: b.y + dy });
  }
  for (const l of c.lines) {
    s.lines.add(d.lines.length);
    const n = structuredClone(l);
    n.from.block = names.get(l.from.block)!; n.to.block = names.get(l.to.block)!;
    if (n.route) n.route = n.route.map((v, k) => v + (k % 2 ? dy : dx));
    d.lines.push(n);
  }
  for (const sh of c.shapes) { (d.shapes ??= []).push({ ...structuredClone(sh), x: sh.x + dx, y: sh.y + dy }); s.shapes.add(d.shapes.length - 1); }
  return s;
}
