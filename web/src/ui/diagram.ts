// Blockdiagramm: Blöcke ziehen und verbinden, Leitungen verlegen (routing.ts), Zoom und Verschieben.
import { byType } from '../engine/library';
import type { BlockInstance, Diagram, Line, Shape, ShapeType } from '../engine/model';
import { physicalPort, resolve, type BlockType, type Domain, type ParamValue } from '../engine/block';
import { GRID, junctions, manualPath, moveSegment, routeAll, routeOf, type Pt, type Wire } from './routing';
import { bounds, drawOrder, drawShape, SHAPES } from './shapes';
import { copySelection, deleteSelection, emptySelection, moveSelection, paste, rectOf, selectAll, selectInRect, selectionSize, snapshot, toggle, union, type Clip, type Rect, type Selection } from './selection';
import { portsOf } from '../engine/submodel';
import { look, portY, type Look } from './symbols';
import { wrapText } from './wrap-text';
import { clampSize, frameOf, rotated, type Frame } from './block-frame';

/** Zwei Klicks auf denselben Block innerhalb dieser Zeit sind ein Doppelklick (Modelleditor) */
export const DBL_CLICK_MS = 400;

const NS = 'http://www.w3.org/2000/svg';
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.appendChild(e);
  return e;
};
// Fehlt ein Blocktyp (z. B. C#-Block nach Neukompilierung entfernt), wird ein Platzhalter gezeichnet.
const typeOf = (t: string): BlockType => byType.get(t) ?? { type: t, label: `⚠ ${t}`, category: '', inputs: 0, outputs: 0, directFeedthrough: false, params: [] };
const snap = (v: number) => Math.round(v / GRID) * GRID;
const netOf = (l: Line) => `${l.from.block}:${l.from.port}`;
const sameEnd = (a: Line['to'], b: Line['to']) => a.block === b.block && a.port === b.port;
/** Längstes waagerechtes Stück */
const longest = (p: readonly Pt[]) => p.slice(1).map((b, i) => ({ a: p[i], b, length: p[i][1] === b[1] ? Math.abs(b[0] - p[i][0]) : -1 })).sort((s, t) => t.length - s.length)[0];
const mid = (s: { a: Pt; b: Pt }) => [(s.a[0] + s.b[0]) / 2, s.a[1]];

type Item = { kind: 'block' | 'line' | 'shape'; id: string | number };
/** Lage eines Größengriffs je Richtung: 0 links/oben, 1 rechts/unten, 0.5 Kantenmitte */
type Side = 0 | 0.5 | 1;
/** Vier Ecken und vier Kantenmitten */
const HANDLES: readonly (readonly [Side, Side])[] = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];
const cursorOf = (hx: Side, hy: Side) => hx === 0.5 ? 'ns' : hy === 0.5 ? 'ew' : hx === hy ? 'nwse' : 'nesw';
/** Zwischenablage für Strg+C/V, über Modelle und Submodelle hinweg */
let clipboard: Clip | undefined;
const adding = (e: MouseEvent | KeyboardEvent) => e.ctrlKey || e.metaKey || e.shiftKey;

/** Verfolgt die Maus bis zum Loslassen. */
function drag(move: (e: MouseEvent) => void, up: (e: MouseEvent) => void) {
  const end = (e: MouseEvent) => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', end); up(e); };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
}

export class DiagramEditor {
  /** Markierte Blöcke, Leitungen und Grafik (Mehrfachauswahl: Rahmen, Strg/Umschalt + Klick, Strg+A) */
  sel: Selection = emptySelection();
  /** Das eine markierte Element, sonst (nichts oder mehrere) null */
  get selected(): Item | null {
    if (selectionSize(this.sel) !== 1) return null;
    const [b] = this.sel.blocks, [l] = this.sel.lines, [s] = this.sel.shapes;
    return b !== undefined ? { kind: 'block', id: b } : l !== undefined ? { kind: 'line', id: l } : { kind: 'shape', id: s };
  }
  /** Zahl der markierten Elemente */
  get count() { return selectionSize(this.sel); }
  private space = false;
  private pasted = 0;
  private lastDown?: { id: string; at: number };
  onSelect: (b: BlockInstance | null) => void = () => {};
  /** Nach jeder Änderung des Modells durch den Benutzer (für Rückgängig und automatisches Speichern). */
  onChange: () => void = () => {};
  /** Menü der markierten Leitung (Schaltfläche "…", Rechtsklick) */
  onLineMenu: (l: Line, x: number, y: number) => void = () => {};
  /** Doppelklick auf einen Block */
  onOpen: (b: BlockInstance) => void = () => {};
  onRename: (l: Line) => void = () => {};
  /** Block heißt jetzt anders (vor onChange) */
  onBlockRenamed: (b: BlockInstance, old: string) => void = () => {};
  onZoom: () => void = () => {};
  /** Kurzer Hinweis an den Benutzer (Statuszeile) */
  onHint: (text: string) => void = text => console.warn(text);
  /** Fehler eines Blocks, etwa eine undefinierte Variable */
  problem: (b: BlockInstance) => string | undefined = () => undefined;
  /** Parameter mit ausgerechneten Ausdrücken */
  numeric: (b: BlockInstance) => Record<string, ParamValue> = b => b.params;
  /** Pin, wie er auf dem Block steht (Board des Modells) */
  pinTag?: (pin: number) => string;
  /** Bedienelemente im Block */
  /** Einfacher Klick auf einen Block (nicht der zweite eines Doppelklicks) */
  onBlockClick: (b: BlockInstance) => void = () => {};
  widget: (b: BlockInstance, g: Element) => void = () => {};
  /** Signalwert an einem Ausgang (schrittweise Simulation) */
  value: (block: string, port: number) => number | number[] | undefined = () => undefined;
  /** Signalbreite am Ausgang (Vektorsignale aus dem letzten Lauf); breite Leitungen zeichnen dicker und mit Zahl */
  width: (block: string, port: number) => number = () => 1;
  /** Abtastzeit-Farben: CSS-Klasse eines Blocks und einer Leitung (nach ihrer Quelle), undefined: aus */
  rate: (b: BlockInstance) => string | undefined = () => undefined;
  lineRate: (l: Line) => string | undefined = () => undefined;
  private view = { x: 20, y: 20, k: 1 };
  private fitting = false;
  private looks = new Map<string, Look>();
  /** Lage je Block (Größe, Drehung, Spiegeln), aus looks und BlockInstance */
  private frames = new Map<string, Frame>();
  private paths: Pt[][] = [];
  private layout = '';

  constructor(private svg: SVGSVGElement, public model: Diagram) {
    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('keyup', e => { if (e.key === ' ') this.space = false; });
    // Leere Fläche: Rahmen aufziehen; mit mittlerer oder rechter Taste oder gedrückter Leertaste die Ansicht verschieben
    svg.addEventListener('mousedown', e => { if (e.target !== svg) return; if (e.button === 1 || e.button === 2 || this.space) this.pan(e); else if (!e.button) this.band(e); });
    svg.addEventListener('contextmenu', e => { if (e.target === svg) e.preventDefault(); });
    // Mausrad scrollt senkrecht, mit Umschalt waagerecht, mit Strg zoomt es (auch das Zwei-Finger-Zoomen am Touchpad)
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.zoom(Math.exp(-e.deltaY / 500), e); return; }
      const f = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.svg.clientHeight : 1;
      let dx = e.deltaX * f, dy = e.deltaY * f;
      if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
      this.scrollBy(dx, dy);
    };
    svg.addEventListener('wheel', wheel, { passive: false });
    this.bars = { h: this.bar('h', wheel), v: this.bar('v', wheel) };
    svg.addEventListener('dragover', e => e.preventDefault());
    svg.addEventListener('drop', e => {
      e.preventDefault();
      const type = e.dataTransfer?.getData('text/plain');
      if (type?.startsWith('shape:')) { const p = this.pt(e); this.addShape(type.slice(6) as ShapeType, p.x, p.y); }
      else if (type && byType.has(type)) { const p = this.pt(e), g = look(byType.get(type)!, {}); this.addBlock(type, p.x - g.w / 2, p.y - g.h / 2, true); }
    });
    new ResizeObserver(() => { if (this.fitting) this.fit(); else this.updateBars(); }).observe(svg);
    this.render();
  }

  /** Zeigt ein anderes Diagramm, etwa den Inhalt eines Submodells. */
  open(d: Diagram) { this.model = d; this.layout = ''; this.select(null); }

  // ---- Ansicht ------------------------------------------------------------------------------------
  get scale() { return this.view.k; }
  private pt(e: MouseEvent) { const r = this.svg.getBoundingClientRect(), v = this.view; return { x: (e.clientX - r.left - v.x) / v.k, y: (e.clientY - r.top - v.y) / v.k }; }

  /** Ohne Mausposition um die Mitte. */
  zoom(factor: number, e?: MouseEvent) {
    const r = this.svg.getBoundingClientRect(), v = this.view, k = Math.min(4, Math.max(0.2, v.k * factor));
    const px = e ? e.clientX - r.left : r.width / 2, py = e ? e.clientY - r.top : r.height / 2;
    this.view = { k, x: px - (px - v.x) * k / v.k, y: py - (py - v.y) * k / v.k };
    this.render();
    this.onZoom();
  }

  /** Originalgröße, um die Mitte */
  actualSize() { this.zoom(1 / this.view.k); }

  /** Raster zeigen. Eingerastet wird immer. */
  get grid() { return this.svg.classList.contains('grid'); }
  set grid(on: boolean) { this.svg.classList.toggle('grid', on); this.place(); }

  /** Das ganze Modell zeigen, höchstens in Originalgröße. */
  fit() {
    const { clientWidth: w, clientHeight: h } = this.svg;
    this.fitting = !w || !h; // noch nicht sichtbar: nachholen
    if (this.fitting) return;
    this.render();
    const box = this.box;
    if (box) {
      const { x0, y0 } = box, bw = box.x1 - x0, bh = box.y1 - y0;
      const k = Math.max(0.2, Math.min(1, (w - 60) / bw, (h - 60) / bh));
      this.view = { k, x: Math.round((w - bw * k) / 2 - x0 * k), y: Math.round((h - bh * k) / 2 - y0 * k) };
    } else this.view = { x: 20, y: 20, k: 1 };
    this.render();
    this.onZoom();
  }

  private pan(e: MouseEvent) {
    e.preventDefault();
    const { x, y } = this.view;
    drag(m => { this.view = { ...this.view, x: x + m.clientX - e.clientX, y: y + m.clientY - e.clientY }; this.place(); }, () => {});
  }
  private place() { const { x, y, k } = this.view; this.svg.querySelector(':scope > g')?.setAttribute('transform', `translate(${x},${y}) scale(${k})`);
    const g = GRID * 2 * k; this.svg.style.backgroundSize = `${g}px ${g}px`; this.svg.style.backgroundPosition = `${x}px ${y}px`; this.updateBars(); }

  // ---- Scrollleisten ------------------------------------------------------------------------------
  /** Ausdehnung des Modells (Blöcke mit Beschriftung, Leitungen, Grafik) in Modellkoordinaten, aus dem letzten render() */
  private box?: { x0: number; y0: number; x1: number; y1: number };
  /** Ausdehnung aus dem letzten render() (Export als PDF, paper/mp-graphics.ts) */
  get extentBox() { return this.box; }
  private bars: { h: HTMLDivElement; v: HTMLDivElement };
  private extent() {
    // Block samt Beschriftung: gezeichnete Ausdehnung (mehrzeilige Namen, Namen über oder neben dem Block), mindestens der Rahmen
    const drawn = new Map<string, DOMRect>();
    for (const g of this.svg.querySelectorAll<SVGGElement>('g.blk[data-block]')) { try { const r = g.getBBox(); if (r.width || r.height) drawn.set(g.dataset.block!, r); } catch { /* nicht gezeichnet */ } }
    const pts = [...this.paths.flat(), ...this.model.blocks.flatMap(b => {
      const g = this.frames.get(b.id)!, x = snap(b.x), y = snap(b.y), r = drawn.get(b.id);
      return [[x + Math.min(0, r?.x ?? 0), y + Math.min(0, r?.y ?? 0)], [x + Math.max(g.w, r ? r.x + r.width : 0), y + Math.max(g.h + 18, r ? r.y + r.height : 0)]] as Pt[];
    }),
      ...(this.model.shapes ?? []).flatMap(s => { const b = bounds(s); return [[b.x, b.y], [b.x + b.w, b.y + b.h]] as Pt[]; })];
    if (!pts.length) return undefined;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1 };
  }
  /**
   * Bereich einer Richtung in Bildschirmpunkten relativ zum Ursprung der Ansicht: das Modell mit Rand, vereinigt mit dem
   * Sichtbaren (u = Bildschirm − Verschiebung). at: sichtbarer Anfang, size: sichtbare Länge
   */
  private range(axis: 'h' | 'v') {
    const { k } = this.view, h = axis === 'h', size = h ? this.svg.clientWidth : this.svg.clientHeight, at = -(h ? this.view.x : this.view.y), m = 20;
    const b = this.box, a = b ? (h ? b.x0 : b.y0) * k - m : at, e = b ? (h ? b.x1 : b.y1) * k + m : at + size;
    return { at, size, a, e, lo: Math.min(a, at), hi: Math.max(e, at + size) };
  }
  /** Ansicht verschieben (Bildschirmpunkte), höchstens bis an den Rand des Modells; liegt die Ansicht schon außerhalb, nicht weiter weg */
  scrollBy(dx: number, dy: number) {
    const to = (axis: 'h' | 'v', d: number) => {
      const r = this.range(axis), lo = Math.min(r.a, r.e - r.size), hi = Math.max(r.a, r.e - r.size), t = r.at + d;
      return -Math.min(Math.max(t, Math.min(lo, r.at)), Math.max(hi, r.at));
    };
    this.view = { ...this.view, x: dx ? to('h', dx) : this.view.x, y: dy ? to('v', dy) : this.view.y };
    this.place();
  }
  /** Scrollleiste neben bzw. unter der Zeichenfläche: Schieber ziehen, Klick in die Leiste blättert */
  private bar(axis: 'h' | 'v', wheel: (e: WheelEvent) => void) {
    const bar = document.createElement('div'), thumb = document.createElement('div'), h = axis === 'h';
    bar.className = `dg-bar ${axis}`; thumb.className = 'dg-thumb';
    bar.append(thumb);
    bar.addEventListener('wheel', wheel, { passive: false });
    bar.addEventListener('mousedown', e => {
      if (e.button) return;
      e.preventDefault();
      const r = this.range(axis), total = r.hi - r.lo, len = h ? bar.clientWidth : bar.clientHeight;
      if (e.target !== thumb) { // blättern: eine Seite in Richtung des Klicks
        const t = thumb.getBoundingClientRect(), before = h ? e.clientX < t.left : e.clientY < t.top;
        this.scrollBy(h ? (before ? -0.9 : 0.9) * r.size : 0, h ? 0 : (before ? -0.9 : 0.9) * r.size);
        return;
      }
      const c0 = h ? e.clientX : e.clientY;
      drag(m => {
        const u = Math.min(Math.max(r.at + ((h ? m.clientX : m.clientY) - c0) * total / len, r.lo), r.hi - r.size);
        this.view = h ? { ...this.view, x: -u } : { ...this.view, y: -u };
        this.place();
      }, () => {});
    });
    return bar;
  }
  /** Leisten nur, wenn das Modell bei diesem Zoom nicht ganz zu sehen ist; sie liegen über dem Rand der Zeichenfläche */
  private updateBars() {
    const host = this.svg.parentElement;
    if (!host) return;
    for (const axis of ['h', 'v'] as const) {
      const bar = this.bars[axis], r = this.range(axis), total = r.hi - r.lo, show = r.size > 0 && total > r.size + 1;
      if (bar.parentElement !== host) host.append(bar);
      bar.hidden = !show;
      if (!show) continue;
      const s = this.svg, t = 10, h = axis === 'h', sr = s.getBoundingClientRect(), hr = host.getBoundingClientRect(), x = sr.left - hr.left, y = sr.top - hr.top;
      Object.assign(bar.style, h ? { left: `${x}px`, top: `${y + s.clientHeight - t}px`, width: `${s.clientWidth - t}px`, height: `${t}px` }
        : { left: `${x + s.clientWidth - t}px`, top: `${y}px`, width: `${t}px`, height: `${s.clientHeight - t}px` });
      const len = h ? s.clientWidth - t : s.clientHeight - t, size = Math.max(24, len * r.size / total), pos = (len - size) * (r.at - r.lo) / Math.max(1, total - r.size);
      Object.assign((bar.firstElementChild as HTMLElement).style, h ? { left: `${pos}px`, width: `${size}px`, top: '', height: '' } : { top: `${pos}px`, height: `${size}px`, left: '', width: '' });
      bar.title = h ? 'Waagerecht scrollen (Umschalt+Mausrad)' : 'Senkrecht scrollen (Mausrad)';
    }
  }

  /**
   * Wie drag(), aber am Rand der Zeichenfläche scrollt die Ansicht mit, solange die Maus dort steht (Block, Leitung,
   * Rahmen an den Rand ziehen). move rechnet über pt() in Modellkoordinaten und folgt so der verschobenen Ansicht.
   */
  private edgeDrag(move: (e: MouseEvent) => void, up: (e: MouseEvent) => void) {
    let last: MouseEvent | undefined, timer = 0;
    const tick = () => {
      timer = 0;
      if (!last) return;
      const r = this.svg.getBoundingClientRect(), E = 24, speed = 14;
      const dx = last.clientX < r.left + E ? -speed : last.clientX > r.right - E ? speed : 0, dy = last.clientY < r.top + E ? -speed : last.clientY > r.bottom - E ? speed : 0;
      if (!dx && !dy) return;
      this.view = { ...this.view, x: this.view.x - dx, y: this.view.y - dy };
      this.place();
      move(last);
      timer = window.setTimeout(tick, 30);
    };
    drag(e => { last = e; move(e); if (!timer) timer = window.setTimeout(tick, 150); }, e => { clearTimeout(timer); timer = 0; last = undefined; up(e); });
  }

  // ---- Modell ändern ------------------------------------------------------------------------------
  /** insert: auf eine Leitung abgelegt, dann dazwischen einfügen (wie in BORIS) */
  addBlock(type: string, x: number, y: number, insert = false) {
    const bt = byType.get(type)!;
    const params: Record<string, ParamValue> = {};
    bt.params.forEach(p => (params[p.name] = Array.isArray(p.default) ? [...p.default] : p.default));
    // Scope, Scope1, Scope2 …
    const base = type === 'SubIn' ? 'Eingang' : type === 'SubOut' ? 'Ausgang' : (bt.label ?? type).replace(/ \(.*/, '').replace(/[^\p{L}\p{N}]/gu, '');
    let id = base;
    for (let n = 1; this.model.blocks.some(b => b.id === id); n++) id = base + n;
    const b: BlockInstance = { id, type, x: snap(x), y: snap(y), params };
    if (type === 'SubIn' || type === 'SubOut') params.Nummer = 1 + Math.max(0, ...portsOf(this.model)[type === 'SubIn' ? 'in' : 'out'].map(o => Number(o.params.Nummer) || 0));
    if (type === 'Submodel') b.sub = {
      blocks: [{ id: 'Eingang', type: 'SubIn', x: 40, y: 60, params: { Nummer: 1 } }, { id: 'Ausgang', type: 'SubOut', x: 240, y: 60, params: { Nummer: 1 } }],
      lines: [{ from: { block: 'Eingang', port: 0 }, to: { block: 'Ausgang', port: 0 } }] };
    this.model.blocks.push(b);
    if (insert) this.insertIntoLine(b);
    this.select({ kind: 'block', id: b.id });
    this.onChange();
  }

  /**
   * Liegt der Block (noch ganz unverbunden, mit Ein- und Ausgang) auf einer Leitung, kommt er in sie hinein:
   * Quelle → Eingang 1, Ausgang 1 → altes Ziel. Der Block rückt so, dass die Leitung gerade durchläuft.
   */
  insertIntoLine(b: BlockInstance): boolean {
    const bt = byType.get(b.type);
    if (!bt || this.model.lines.some(l => l.from.block === b.id || l.to.block === b.id)) return false;
    const g = look(bt, b.params, this.numeric?.(b) ?? b.params, b.sub, b.ports, b.mask, this.pinTag);
    // gedrehte, gespiegelte oder vergrößerte Blöcke nicht automatisch einfügen: ihre Ports liegen nicht links und rechts auf einer Höhe
    if (!g.ni || !g.no || g.ports || !frameOf(g, b).plain) return false;
    const x0 = snap(b.x), y0 = snap(b.y), x1 = x0 + g.w, y1 = y0 + g.h;
    for (const [i, path] of this.paths.entries()) {
      const l = this.model.lines[i];
      if (!l || !path?.length) continue;
      for (let k = 0; k + 1 < path.length; k++) {
        const [[ax, ay], [bx, by]] = [path[k], path[k + 1]];
        const horizontal = ay === by, inside = horizontal
          ? ay >= y0 && ay <= y1 && Math.min(ax, bx) <= x1 && Math.max(ax, bx) >= x0
          : ax >= x0 && ax <= x1 && Math.min(ay, by) <= y1 && Math.max(ay, by) >= y0;
        if (!inside) continue;
        const to = l.to;
        l.to = { block: b.id, port: 0 };
        delete l.route;
        this.model.lines.push({ from: { block: b.id, port: 0 }, to });
        if (horizontal) b.y = snap(ay - portY(g.ni, 0, g.h));
        return true;
      }
    }
    return false;
  }

  /** An eine freie Stelle im sichtbaren Bereich (Doppelklick in der Bibliothek). */
  addBlockInView(type: string) {
    const v = this.view, x = snap((this.svg.clientWidth / 2 - v.x) / v.k - 30);
    let y = snap((this.svg.clientHeight / 2 - v.y) / v.k - 20);
    while (this.model.blocks.some(b => Math.abs(b.x - x) < 80 && Math.abs(b.y - y) < 60)) y += 70;
    this.addBlock(type, x, y);
  }

  addShape(type: ShapeType, x?: number, y?: number) {
    const v = this.view, s: Shape = { ...SHAPES[type].make(), x: 0, y: 0 };
    s.x = snap(x ?? (this.svg.clientWidth / 2 - v.x) / v.k - s.w / 2);
    s.y = snap(y ?? (this.svg.clientHeight / 2 - v.y) / v.k - s.h / 2);
    (this.model.shapes ??= []).push(s);
    this.select({ kind: 'shape', id: this.model.shapes.length - 1 });
    this.onChange();
  }

  /** Markierte Grafik ganz nach vorn oder hinten (Rechtecke bleiben unter Linien, Linien unter Texten) */
  arrange(front: boolean) {
    const list = this.model.shapes!, [s] = list.splice(this.selected!.id as number, 1);
    if (front) list.push(s); else list.unshift(s);
    this.select({ kind: 'shape', id: list.indexOf(s) });
    this.onChange();
  }

  /** Löscht alles Markierte in einem Schritt (ein Rückgängig) */
  deleteSelected() {
    if (!this.count) return;
    deleteSelection(this.model, this.sel);
    this.select(null);
    this.onChange();
  }

  /** Markiert alles (Strg+A) */
  selectAll() { this.setSelection(selectAll(this.model)); }
  /** Strg+C: Blöcke mit den Leitungen zwischen ihnen und Grafik */
  copy() { if (this.sel.blocks.size || this.sel.shapes.size) { clipboard = copySelection(this.model, this.sel); this.pasted = 0; } }
  /** Strg+V: versetzt einfügen, mit neuen Namen; das Eingefügte ist danach markiert */
  paste() {
    if (!clipboard) return;
    const d = 2 * GRID * ++this.pasted;
    this.setSelection(paste(this.model, clipboard, d, d));
    this.onChange();
  }
  /** Strg+D: markierte Blöcke verdoppeln */
  duplicate() { this.copy(); this.paste(); }
  /** Pfeiltasten: Auswahl um ein Raster (mit Umschalt um fünf) verschieben */
  nudge(dx: number, dy: number) {
    if (!this.sel.blocks.size && !this.sel.shapes.size) return;
    moveSelection(this.model, this.sel, dx, dy);
    this.render();
    this.onChange();
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (this.svg.closest('[hidden]') || !this.svg.isConnected || t.closest?.('input, textarea, select, dialog, .monaco-editor, [contenteditable], scope-window')) return;
    if (e.key === ' ') { this.space = true; return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.count) { e.preventDefault(); this.deleteSelected(); return; }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrow && !(e.ctrlKey || e.metaKey || e.altKey) && (this.sel.blocks.size || this.sel.shapes.size)) { e.preventDefault(); const k = GRID * (e.shiftKey ? 5 : 1); this.nudge(arrow[0] * k, arrow[1] * k); return; }
    // Strg+R dreht im Uhrzeigersinn, Strg+Umschalt+R dagegen, Strg+I spiegelt (wie Simulink)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && this.sel.blocks.size && (e.code === 'KeyR' || (e.code === 'KeyI' && !e.shiftKey))) {
      e.preventDefault();
      if (e.code === 'KeyR') this.rotateSelected(!e.shiftKey); else this.flipSelected();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const run = { a: () => this.selectAll(), c: () => this.copy(), x: () => { this.copy(); this.deleteSelected(); }, v: () => this.paste(), d: () => this.duplicate() }[e.key.toLowerCase()];
    if (run) { e.preventDefault(); run(); }
  }

  /** Der Name gehört zum Signal, also zu allen Leitungen desselben Ausgangs. */
  rename(l: Line, name: string) {
    for (const o of this.model.lines) if (netOf(o) === netOf(l)) { if (name) o.name = name; else delete o.name; }
    this.render();
    this.onChange();
  }

  /** Haltepunkt am Signal (alle Leitungen desselben Ausgangs); null entfernt ihn */
  setHalt(l: Line, halt: Line['halt'] | null) {
    for (const o of this.model.lines) if (netOf(o) === netOf(l)) { if (halt) o.halt = halt; else delete o.halt; }
    this.render();
    this.onChange();
  }

  /**
   * Benennt einen Block um. Gibt zurück, was dagegen spricht. Leer: keine Beschriftung, die bisherige Kennung (id) bleibt
   * intern für Leitungen, Skripte und Parameter (wie „Show Name“ aus in Simulink).
   */
  renameBlock(b: BlockInstance, name: string): string | undefined {
    const old = b.id;
    if (!name || name === old) {
      if (!name === !!b.hideName) return undefined;
      if (name) delete b.hideName; else b.hideName = true;
      this.render();
      this.onChange();
      return undefined;
    }
    delete b.hideName;
    if (name.includes('/')) return 'Der Schrägstrich trennt die Namen von Submodell und Block';
    if (this.model.blocks.some(o => o.id === name)) return `Im Modell gibt es schon einen Block "${name}"`;
    b.id = name;
    for (const l of this.model.lines) for (const end of [l.from, l.to]) if (end.block === old) end.block = name;
    this.onBlockRenamed(b, old);
    this.select({ kind: 'block', id: name });
    this.onChange();
    return undefined;
  }

  /** Eingabefeld über der Beschriftung. Enter übernimmt, Escape bricht ab. */
  private editName(b: BlockInstance, label: Element) {
    const r = label.getBoundingClientRect(), inp = Object.assign(document.createElement('input'), { className: 'ma-rename', value: b.hideName ? '' : b.id, spellcheck: false });
    const w = Math.max(90, r.width + 24);
    Object.assign(inp.style, { left: `${r.x + r.width / 2 - w / 2}px`, top: `${r.y - 4}px`, width: `${w}px` });
    let open = true;
    const close = () => { if (open) { open = false; inp.remove(); } };
    inp.addEventListener('input', () => inp.setCustomValidity(''));
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if (e.key !== 'Enter') return;
      const error = this.renameBlock(b, inp.value.trim());
      if (!error) { close(); return; }
      inp.setCustomValidity(error);
      inp.reportValidity();
    });
    inp.addEventListener('blur', () => { if (open) { const name = inp.value.trim(); close(); this.renameBlock(b, name); } });
    document.body.append(inp);
    inp.select();
  }

  /** Von Hand verlegte Leitung wieder selbst den Weg suchen lassen. */
  autoRoute(l: Line) { delete l.route; this.render(); this.onChange(); }

  select(s: Item | null) {
    this.setSelection(s ? toggle(emptySelection(), s.kind, s.id) : emptySelection());
  }
  setSelection(sel: Selection) {
    this.sel = sel;
    const s = this.selected;
    this.onSelect(s?.kind === 'block' ? this.model.blocks.find(b => b.id === s.id) ?? null : null);
    this.render();
  }

  // ---- Zeichnen -----------------------------------------------------------------------------------
  private port(end: Line['to'], out: boolean): Pt | undefined {
    const b = this.model.blocks.find(b => b.id === end.block), f = this.frames.get(end.block);
    if (!b || !f) return undefined;
    const q = f.port(out, end.port);
    return [snap(b.x) + q.x, snap(b.y) + q.y];
  }

  /** Richtung aus einem Port heraus (ungedreht: Ausgang [1, 0], Eingang [−1, 0]) */
  private portDir(end: Line['to'], out: boolean): Pt {
    const q = this.frames.get(end.block)?.port(out, end.port);
    return q ? [q.dx, q.dy] : [out ? 1 : -1, 0];
  }

  /** Domäne eines physikalischen Anschlusses (out: rechts), sonst undefined */
  private domain(end: Line['to'], out: boolean): Domain | undefined {
    const b = this.model.blocks.find(b => b.id === end.block), bt = b && byType.get(b.type);
    return b && bt?.physical ? physicalPort(bt, resolve(bt, b.params), end.port, out) : undefined;
  }

  /** Verlegt die Leitungen neu, wenn sich etwas bewegt hat. keep: diese bleiben, wie sie sind. */
  private route(keep?: (l: Line) => boolean) {
    const wires = this.model.lines.map((l): Wire | undefined => {
      const from = this.port(l.from, true), to = this.port(l.to, false);
      return from && to && { net: netOf(l), from, to, route: l.route, fromDir: this.portDir(l.from, true), toDir: this.portDir(l.to, false) };
    });
    const rects = this.model.blocks.map(b => { const g = this.frames.get(b.id)!; return { x: snap(b.x), y: snap(b.y), w: g.w, h: g.h }; });
    const layout = JSON.stringify([wires, rects]);
    if (layout !== this.layout) {
      const some = wires.map((w, i) => ({ w, i })).filter((x): x is { w: Wire; i: number } => !!x.w);
      const routed = routeAll(some.map(x => x.w), rects, some.map(x => (keep?.(this.model.lines[x.i]) ? this.paths[x.i] : undefined)));
      this.paths = wires.map(() => []);
      some.forEach((x, k) => (this.paths[x.i] = routed[k]));
      this.layout = keep ? '' : layout; // nach dem Ziehen noch einmal alle
    }
    return wires;
  }

  render(keep?: (l: Line) => boolean) {
    this.looks = new Map(this.model.blocks.map(b => [b.id, look(typeOf(b.type), b.params, this.numeric(b), b.sub, b.ports, b.mask, this.pinTag)]));
    this.frames = new Map(this.model.blocks.map(b => [b.id, frameOf(this.looks.get(b.id)!, b)]));
    const wires = this.route(keep), root = el('g', {});
    const m = el('marker', { id: 'arr', viewBox: '0 0 8 8', refX: 8, refY: 4, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto' }, el('defs', {}, root));
    el('path', { d: 'M0,0.5 L8,4 L0,7.5 z' }, m);

    const isSel = (kind: string, id: string | number) => ((kind === 'block' ? this.sel.blocks.has(id as string) : kind === 'line' ? this.sel.lines.has(id as number) : this.sel.shapes.has(id as number)) ? ' sel' : '');
    const single = this.count === 1;
    for (const i of drawOrder(this.model.shapes ?? [])) {
      const s = this.model.shapes![i], g = el('g', { class: `shape ${s.type}` + isSel('shape', i), 'data-shape': i }, root);
      drawShape(s, g, el);
      g.addEventListener('mousedown', e => this.dragShape(e, i));
      if (!isSel('shape', i) || !single) continue;
      if (s.type === 'text') { const b = bounds(s); el('rect', { x: b.x - 4, y: b.y - 2, width: b.w + 8, height: b.h + 4, class: 'frame' }, g); continue; }
      for (const [hx, hy] of s.type === 'line' ? [[0, 0], [1, 1]] as const : HANDLES) {
        const c = el('rect', { x: s.x + hx * s.w - 4, y: s.y + hy * s.h - 4, width: 8, height: 8, class: `handle ${cursorOf(hx, hy)}` }, g);
        c.addEventListener('mousedown', e => this.dragShape(e, i, hx, hy));
      }
    }
    const order = this.model.lines.map((_, i) => i).sort((a, b) => +!!isSel('line', a) - +!!isSel('line', b)); // markierte zuoberst
    for (const i of order) {
      const p = this.paths[i];
      if (!p?.length) continue;
      const l = this.model.lines[i], width = this.width(l.from.block, l.from.port);
      const rate = this.lineRate(l);
      // Physikalische Verbindung: ohne Richtung, also ohne Pfeil, in der Farbe der Domäne
      const dom = this.domain(l.to, false) ?? this.domain(l.from, true);
      const g = el('g', { class: 'line' + isSel('line', i) + (width > 1 ? ' vec' : '') + (rate ? ` ${rate}` : '') + (dom ? ` phys d-${dom}` : ''), 'data-line': i }, root);
      el('path', { d: 'M' + p.map(q => q.join(',')).join(' L'), ...(dom ? {} : { 'marker-end': 'url(#arr)' }) }, g);
      if (width > 1) el('text', { x: p[0][0] + 6, y: p[0][1] - 4, class: 'width' }, g).textContent = String(width);
      p.slice(1).forEach((q, k) => {
        const [a, b] = [p[k], q];
        const hit = el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: a[1] === b[1] ? 'hit h' : 'hit v' }, g);
        hit.addEventListener('mousedown', e => this.grabLine(e, i, k));
        hit.addEventListener('contextmenu', e => { e.preventDefault(); this.onLineMenu(this.model.lines[i], e.clientX, e.clientY); });
      });
    }
    const used = wires.flatMap((w, i) => (w ? [{ w, p: this.paths[i] }] : []));
    for (const [x, y] of junctions(used.map(u => u.w), used.map(u => u.p))) el('circle', { cx: x, cy: y, r: 2.5, class: 'dot' }, root);

    for (const b of this.model.blocks) {
      const { ni, no, svg } = this.looks.get(b.id)!, f = this.frames.get(b.id)!, { w, h } = f, problem = this.problem(b);
      const rate = this.rate(b);
      const g = el('g', { class: 'blk' + isSel('block', b.id) + (b.type.startsWith('cs:') ? ' cs' : '') + (problem ? ' bad' : '') + (rate ? ` ${rate}` : '') + (f.plain ? '' : ' placed'), transform: `translate(${snap(b.x)},${snap(b.y)})`, 'data-block': b.id }, root);
      if (f.plain) { g.innerHTML = svg; this.widget(b, g); }
      else {
        // Symbol ungedreht in natürlicher Größe zeichnen, dann strecken, spiegeln und drehen; Schrift bleibt lesbar
        const [a, bb, c, d, e, ff] = f.m, inner = el('g', { transform: `matrix(${a},${bb},${c},${d},${e},${ff}) scale(${f.sx},${f.sy})`, class: 'art-frame' }, g);
        inner.innerHTML = svg;
        this.widget(b, inner);
        for (const t of inner.querySelectorAll('text')) {
          const tx = Number(t.getAttribute('x') ?? 0), ty = Number(t.getAttribute('y') ?? 0);
          // Umkehrung der linearen Abbildung um den Ankerpunkt der Schrift (Drehung und Spiegelung sind orthogonal: transponiert)
          // Zuerst die Drehung zurück (transponiert), dann die Streckung: M·S·S⁻¹·Mᵀ = 1. Andersherum verzerrte die Schrift
          // bei gedrehten und ungleich gestreckten Blöcken (z. B. Konstante gedreht und breiter gezogen)
          t.setAttribute('transform', `translate(${tx},${ty}) scale(${1 / f.sx},${1 / f.sy}) matrix(${a},${c},${bb},${d},0,0) translate(${-tx},${-ty})`);
          // Schmaler gezogen als die Schrift: kürzen mit „…“, der ganze Text steht im Tooltip
          const full = t.textContent ?? '', fit = Math.floor((f.w - 4) / charWidth(t));
          if (full.length > fit && fit >= 1) { t.textContent = full.slice(0, Math.max(1, fit - 1)) + '…'; el('title', {}, t).textContent = full; }
        }
      }
      // Trefferfläche über den ganzen Blockrahmen, unter dem Symbol: Ein Klick neben einer schmalen Form (Dreieck der Verstärkung,
      // Linien-Symbole) wählt den Block trotzdem, wie in Simulink. fill none: im exportierten SVG unsichtbar, pointer-events per CSS
      g.insertBefore(el('rect', { class: 'hitbox', width: w, height: h, fill: 'none' }), g.firstChild);
      if (problem) el('title', {}, g).textContent = problem;
      // Senkrecht gedreht (Ports oben und unten): Name rechts neben den Block, sonst liefe die Leitung durch ihn
      // Eigene Ports (runder Summierer): Name dorthin, wo kein Port ist – unten, sonst oben, sonst rechts daneben
      const spots = this.looks.get(b.id)!.ports ? [...Array(ni).keys()].map(i => f.port(false, i)) : [];
      const below = spots.some(q => q.dy > 0), above = spots.some(q => q.dy < 0);
      const side = b.rot === 90 || b.rot === 270 || (below && above), top = below && !side, lx = side ? w + 8 : w / 2;
      // Lange Namen umbrechen (an _, Binnenmajuskeln oder nach Silben), damit sie nicht in Nachbarn laufen. Über dem Block wächst
      // der Text nach oben (letzte Zeile fest über der Oberkante), daneben mittig, darunter nach unten: nie in den Block hinein
      const lines = b.hideName ? [] : wrapText(b.id, Math.max(w + 30, 70), labelWidth), up = side ? (lines.length - 1) / 2 : top ? lines.length - 1 : 0;
      const name = el('text', { x: lx, y: side ? h / 2 + 4 : top ? -6 : h + 13, 'text-anchor': side ? 'start' : 'middle', class: 'lbl' }, g);
      lines.forEach((l, i) => { el('tspan', { x: lx, dy: `${i ? 1.15 : -1.15 * up}em` }, name).textContent = l; });
      name.addEventListener('mousedown', e => { if (e.detail === 2) { e.stopPropagation(); e.preventDefault(); this.editName(b, name); } });
      g.addEventListener('mousedown', e => this.dragBlock(e, b));
      const port = (out: boolean, i: number) => {
        const q = f.port(out, i), x = q.x, y = q.y, end = { block: b.id, port: i };
        // Pfeilspitze zeigt in Signalrichtung: am Ausgang nach außen, am Eingang nach innen
        const turn = (Math.atan2(out ? q.dy : -q.dy, out ? q.dx : -q.dx) * 180) / Math.PI;
        const dom = this.domain(end, out);
        if (dom) {
          // physikalischer Anschluss: Quadrat in der Farbe der Domäne
          el('rect', { x: x - 4, y: y - 4, width: 8, height: 8, class: `pport d-${dom}` }, g);
          const c = el('circle', { cx: x, cy: y, r: 7, class: 'port', [out ? 'data-out' : 'data-in']: `${b.id}:${i}`, 'data-phys': dom }, g);
          c.addEventListener('mousedown', e => this.dragLine(e, end, out));
          return;
        }
        // kleine Pfeilspitze an offenen Ports
        // Offener Eingang (außer am Scope): rechnet mit 0, meist ein Versehen. Darum orange und mit Hinweis
        if (!this.model.lines.some(l => sameEnd(out ? l.from : l.to, end))) {
          const warn = !out && b.type !== 'Scope';
          const a = el('path', { class: warn ? 'open warn' : 'open', d: out ? `M${x + 1},${y - 4} l5,4 l-5,4` : `M${x - 6},${y - 4} l5,4 l-5,4`, ...(turn ? { transform: `rotate(${turn},${x},${y})` } : {}) }, g);
          if (warn) el('title', {}, a).textContent = `Eingang ${i + 1} ist nicht verbunden und rechnet mit 0`;
        }
        const c = el('circle', { cx: x, cy: y, r: 7, class: 'port', [out ? 'data-out' : 'data-in']: `${b.id}:${i}` }, g);
        c.addEventListener('mousedown', e => this.dragLine(e, end, out));
      };
      for (let i = 0; i < ni; i++) port(false, i);
      for (let i = 0; i < no; i++) port(true, i);
      // einzeln markiert: Griffe an den Ecken und Kantenmitten zum Vergrößern
      if (isSel('block', b.id) && single) for (const [hx, hy] of HANDLES) {
        const c = el('rect', { x: hx * w - 4, y: hy * h - 4, width: 8, height: 8, class: `handle size ${cursorOf(hx, hy)}` }, g);
        el('title', {}, c).textContent = 'Größe ändern (ziehen); Strg+R dreht, Strg+I spiegelt';
        c.addEventListener('mousedown', ev => this.resizeBlock(ev, b, hx, hy));
      }
    }

    // Signalname einmal je Signal, am längsten waagerechten Stück
    const named = new Map<string, NonNullable<ReturnType<typeof longest>>>();
    this.model.lines.forEach((l, i) => {
      const s = l.name && this.paths[i]?.length ? longest(this.paths[i]) : undefined, old = named.get(netOf(l));
      if (s && (!old || s.length > old.length)) named.set(netOf(l), s);
    });
    for (const [net, s] of named) {
      const l = this.model.lines.find(l => netOf(l) === net)!, [x, y] = mid(s);
      const t = el('text', { x, y: y + 13, 'text-anchor': 'middle', class: 'signal' }, root);
      t.textContent = l.name!;
      t.addEventListener('mousedown', e => { e.stopPropagation(); if (e.detail === 2) this.onRename(l); else this.select({ kind: 'line', id: this.model.lines.indexOf(l) }); });
    }
    // Haltepunkte: roter Punkt am Ausgang, Bedingung als Tooltip
    for (const net of new Set(this.model.lines.filter(l => l.halt).map(netOf))) {
      const l = this.model.lines.find(o => netOf(o) === net)!, p = this.port(l.from, true);
      if (!p) continue;
      const c = el('circle', { cx: p[0] + 9, cy: p[1], r: 4.5, class: 'halt' }, root);
      el('title', {}, c).textContent = `Haltepunkt: ${l.halt!.op} ${l.halt!.value}`;
      c.addEventListener('mousedown', e => { e.stopPropagation(); this.select({ kind: 'line', id: this.model.lines.indexOf(l) }); });
    }
    for (const b of this.model.blocks) for (let i = 0; i < this.looks.get(b.id)!.no; i++) {
      const v = this.value(b.id, i), p = this.port({ block: b.id, port: i }, true)!;
      const fmt = (x: number) => String(+x.toPrecision(4));
      if (v !== undefined) el('text', { x: p[0] + 4, y: p[1] - 5, class: 'val' }, root).textContent =
        typeof v === 'number' ? fmt(v) : `[${v.slice(0, 3).map(fmt).join(' ')}${v.length > 3 ? ' …' : ''}]`;
    }

    const sel = this.selected?.kind === 'line' ? this.selected.id as number : -1, path = this.paths[sel];
    if (path?.length) {
      const [x, y] = mid(longest(path));
      const g = el('g', { class: 'more', transform: `translate(${x - 11},${y - 22})` }, root);
      el('rect', { width: 22, height: 15, rx: 4 }, g);
      for (const cx of [6, 11, 16]) el('circle', { cx, cy: 7.5, r: 1.5 }, g);
      el('title', {}, g).textContent = 'Signalname und weitere Befehle';
      g.addEventListener('mousedown', e => { e.stopPropagation(); this.onLineMenu(this.model.lines[sel], e.clientX, e.clientY); });
    }
    root.append(...root.querySelectorAll(':scope > .shape.text')); // Beschriftungen über den Blöcken
    this.svg.replaceChildren(root);
    this.box = this.extent();
    this.place();
  }

  // ---- Grafik -------------------------------------------------------------------------------------
  /** Verschiebt die Grafik oder, mit hx und hy, eine Ecke bzw. Kante (0 links/oben, 1 rechts/unten, 0.5 Kantenmitte: diese Richtung bleibt). */
  private dragShape(e: MouseEvent, i: number, hx?: Side, hy?: Side) {
    if (e.button) return;
    e.stopPropagation();
    if (hx === undefined && adding(e)) { this.setSelection(toggle(this.sel, 'shape', i)); return; }
    if (hx === undefined && this.sel.shapes.has(i) && this.count > 1) { this.dragGroup(e); return; }
    const s = this.model.shapes![i], old = { ...s }, p0 = this.pt(e);
    this.select({ kind: 'shape', id: i });
    this.edgeDrag(ev => {
      const p = this.pt(ev), dx = snap(p.x - p0.x), dy = snap(p.y - p0.y);
      if (hx === undefined) { s.x = old.x + dx; s.y = old.y + dy; } else {
        if (hx === 1) s.w = old.w + dx; else if (hx === 0) { s.x = old.x + dx; s.w = old.w - dx; }
        if (hy === 1) s.h = old.h + dy; else if (hy === 0) { s.y = old.y + dy; s.h = old.h - dy; }
      }
      this.render();
    }, () => { if (JSON.stringify(s) !== JSON.stringify(old)) this.onChange(); });
  }

  // ---- Maus ---------------------------------------------------------------------------------------
  private dragBlock(e: MouseEvent, b: BlockInstance) {
    if (e.button || (e.target as Element).classList.contains('port')) return;
    e.stopPropagation();
    // Doppelklick selbst erkennen: der erste Klick zeichnet den Block neu, dann zählt der Browser nicht weiter
    if (adding(e)) { this.lastDown = undefined; this.setSelection(toggle(this.sel, 'block', b.id)); return; }
    if (this.sel.blocks.has(b.id) && this.count > 1) { this.lastDown = undefined; this.dragGroup(e); return; }
    const again = this.lastDown?.id === b.id && e.timeStamp - this.lastDown.at < DBL_CLICK_MS;
    this.lastDown = again ? undefined : { id: b.id, at: e.timeStamp };
    if (!again) this.onBlockClick(b);
    this.select({ kind: 'block', id: b.id });
    if (again) { this.onOpen(b); return; }
    const s = this.pt(e), ox = snap(b.x), oy = snap(b.y);
    this.edgeDrag(ev => {
      const p = this.pt(ev), x = snap(ox + p.x - s.x), y = snap(oy + p.y - s.y);
      if (x === b.x && y === b.y) return;
      b.x = x; b.y = y;
      this.render(l => l.from.block !== b.id && l.to.block !== b.id);
    }, () => { if (b.x !== ox || b.y !== oy) { this.insertIntoLine(b); this.render(); this.onChange(); } });
  }

  /** Markierte Blöcke um 90° drehen (cw: im Uhrzeigersinn), jeder um seine Mitte */
  rotateSelected(cw = true) { this.turnSelected(b => { const r = rotated(b.rot, cw); if (r) b.rot = r; else delete b.rot; }); }
  /** Markierte Blöcke spiegeln (Eingänge rechts, Ausgänge links), jeder um seine Mitte */
  flipSelected() { this.turnSelected(b => { if (b.flip) delete b.flip; else b.flip = true; }); }
  private turnSelected(change: (b: BlockInstance) => void) {
    const list = this.model.blocks.filter(b => this.sel.blocks.has(b.id));
    if (!list.length) return;
    for (const b of list) {
      const g = this.looks.get(b.id), before = g && frameOf(g, b);
      if (!g || !before) continue;
      change(b);
      const after = frameOf(g, b);
      b.x = snap(snap(b.x) + (before.w - after.w) / 2); b.y = snap(snap(b.y) + (before.h - after.h) / 2);
    }
    // Leitungen an den gedrehten Blöcken neu suchen (ein von Hand verlegter Verlauf passt nicht mehr)
    for (const l of this.model.lines) if (l.route && (this.sel.blocks.has(l.from.block) || this.sel.blocks.has(l.to.block))) delete l.route;
    this.render();
    this.onChange();
  }

  /**
   * Block an einer Ecke oder Kantenmitte (hx, hy: 0 links/oben, 1 rechts/unten, 0.5 Mitte: diese Richtung bleibt) größer oder
   * kleiner ziehen; die gegenüberliegende Ecke bzw. Kante bleibt
   */
  private resizeBlock(e: MouseEvent, b: BlockInstance, hx: Side, hy: Side) {
    if (e.button) return;
    e.stopPropagation(); e.preventDefault();
    const g = this.looks.get(b.id)!, f0 = frameOf(g, b), x0 = snap(b.x), y0 = snap(b.y), s = this.pt(e);
    const turned = b.rot === 90 || b.rot === 270, before = JSON.stringify([b.size, b.x, b.y]);
    this.edgeDrag(ev => {
      const p = this.pt(ev), dw = hx === 0.5 ? 0 : (p.x - s.x) * (hx ? 1 : -1), dh = hy === 0.5 ? 0 : (p.y - s.y) * (hy ? 1 : -1);
      // Box im Diagramm → Größe des ungedrehten Blocks
      const [bw, bh] = [f0.w + dw, f0.h + dh], size = clampSize(g, turned ? bh : bw, turned ? bw : bh);
      if (size) b.size = size; else delete b.size;
      const f = frameOf(g, b);
      b.x = hx === 0 ? x0 + f0.w - f.w : x0; b.y = hy === 0 ? y0 + f0.h - f.h : y0;
      this.render(l => l.from.block !== b.id && l.to.block !== b.id);
    }, () => {
      if (JSON.stringify([b.size, b.x, b.y]) === before) return;
      for (const l of this.model.lines) if (l.route && (l.from.block === b.id || l.to.block === b.id)) delete l.route;
      this.render(); this.onChange();
    });
  }

  /** Alles Markierte gemeinsam ziehen. Leitungen zu Blöcken außerhalb sucht der Router neu, innere behalten ihren Verlauf. */
  private dragGroup(e: MouseEvent) {
    const s0 = this.pt(e), start = snapshot(this.model, this.sel);
    const moving = (l: Line) => this.sel.blocks.has(l.from.block) || this.sel.blocks.has(l.to.block);
    let last = '0,0';
    this.edgeDrag(ev => {
      const p = this.pt(ev), dx = snap(p.x - s0.x), dy = snap(p.y - s0.y);
      if (`${dx},${dy}` === last) return;
      last = `${dx},${dy}`;
      moveSelection(this.model, this.sel, dx, dy, start);
      this.render(l => !moving(l));
    }, () => { if (last !== '0,0') { this.render(); this.onChange(); } });
  }

  /** Rahmen auf der leeren Fläche aufziehen; mit Strg/Umschalt zur Auswahl hinzu. Ein Klick ohne Ziehen hebt die Auswahl auf. */
  private band(e: MouseEvent) {
    const add = adding(e), base = add ? this.sel : emptySelection(), a = this.pt(e);
    const box = el('rect', { class: 'band', x: a.x, y: a.y, width: 0, height: 0 }, this.svg.querySelector(':scope > g')!);
    let r: Rect | undefined;
    this.edgeDrag(ev => {
      r = rectOf(a, this.pt(ev));
      for (const [k, v] of Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h })) box.setAttribute(k, String(v));
    }, () => {
      box.remove();
      if (!r || (r.w * this.view.k < 4 && r.h * this.view.k < 4)) { if (!add && this.count) this.select(null); return; }
      const hit = selectInRect(this.model, r, b => { const g = this.frames.get(b.id)!; return { x: snap(b.x), y: snap(b.y), w: g.w, h: g.h }; }, this.paths, s => bounds(s));
      this.setSelection(union(base, hit));
    });
  }

  /** Leitung markieren; mit gedrückter Taste verschiebt sich das Stück k. */
  private grabLine(e: MouseEvent, i: number, k: number) {
    e.stopPropagation();
    if (!e.button && adding(e)) { this.setSelection(toggle(this.sel, 'line', i)); return; }
    const l = this.model.lines[i], base = this.paths[i], before = JSON.stringify(this.model.lines);
    this.select({ kind: 'line', id: i });
    if (e.button) return;
    if (e.detail === 2) { this.onRename(l); return; }
    const vertical = base[k][0] === base[k + 1][0], s = this.pt(e), start = vertical ? base[k][0] : base[k][1];
    // Leitungen desselben Signals, die sich das innere Stück teilen, gehen mit
    const trunk = this.model.lines.map((o, j) => ({ o, path: this.paths[j] })).filter(({ o, path }) => o !== l && netOf(o) === netOf(l)
      && k > 0 && k < base.length - 2 && k < path.length - 2 && path[k][0] === base[k][0] && path[k][1] === base[k][1] && path[k + 1][vertical ? 0 : 1] === start);
    this.edgeDrag(ev => {
      const p = this.pt(ev), v = snap(start + (vertical ? p.x - s.x : p.y - s.y));
      if (v === start && JSON.stringify(this.model.lines) === before) return;
      l.route = moveSegment(base, k, v);
      for (const t of trunk) t.o.route = moveSegment(t.path, k, v);
      this.render(o => o !== l && !trunk.some(t => t.o === o));
    }, () => {
      if (JSON.stringify(this.model.lines) === before) return;
      // überflüssige Knicke weglassen; eine gerade Leitung braucht keine Vorgabe
      for (const o of [l, ...trunk.map(t => t.o)]) {
        const from = this.port(o.from, true)!, to = this.port(o.to, false)!, path = manualPath({ net: '', from, to, route: o.route });
        o.route = path && routeOf(path);
        if (!o.route?.length) delete o.route;
      }
      this.render();
      this.onChange();
    });
  }

  /** Verbindung ziehen, vom Ausgang zum Eingang oder umgekehrt. */
  private dragLine(e: MouseEvent, start: Line['to'], out: boolean) {
    if (e.button) return;
    e.stopPropagation();
    const [x, y] = this.port(start, out)!;
    const tmp = el('path', { class: 'tmp' }, this.svg.querySelector(':scope > g')!);
    this.edgeDrag(ev => { const p = this.pt(ev), m = snap((x + p.x) / 2); tmp.setAttribute('d', `M${x},${y} H${m} V${p.y} H${p.x}`); }, ev => {
      const t = ev.target as Element, target = t.getAttribute?.(out ? 'data-in' : 'data-out');
      const same = this.domain(start, out) && t.getAttribute?.('data-phys') ? t.getAttribute(out ? 'data-out' : 'data-in') : null;
      const parse = (s: string) => { const cut = s.lastIndexOf(':'); return { block: s.slice(0, cut), port: +s.slice(cut + 1) }; };
      if (target) {
        const other = parse(target);
        const [from, to] = out ? [start, other] : [other, start];
        const name = this.model.lines.find(l => sameEnd(l.from, from))?.name;
        // ein Eingang = eine Leitung; physikalische Anschlüsse dürfen mehrere haben (alle derselbe Knoten)
        if (!this.domain(to, false)) this.model.lines = this.model.lines.filter(l => !sameEnd(l.to, to));
        if (!this.model.lines.some(l => sameEnd(l.from, from) && sameEnd(l.to, to))) this.model.lines.push({ from, to, ...(name && { name }) });
        this.sel = emptySelection();
        this.onChange();
      } else if (same) {
        // zwei physikalische Anschlüsse auf derselben Seite: über einen Anschluss, der schon mit einem von beiden verbunden ist
        const other = parse(same);
        const link = this.model.lines.find(l => (out ? [l.from] : [l.to]).some(e => sameEnd(e, other) || sameEnd(e, start)));
        if (link) {
          const anchor = out ? link.to : link.from, free = sameEnd(out ? link.from : link.to, start) ? other : start;
          this.model.lines.push(out ? { from: free, to: anchor } : { from: anchor, to: free });
          this.sel = emptySelection();
          this.onChange();
        } else this.onHint('Zwei Anschlüsse auf derselben Seite: erst einen davon mit etwas verbinden oder einen Verbindungspunkt (Physik: Wandler) dazwischen setzen');
      }
      this.render();
    });
  }
}

/** Breite eines Blocknamens (12px wie .blk text) zum Umbrechen */
let labelCtx: CanvasRenderingContext2D | null | undefined;
function labelWidth(s: string): number {
  labelCtx ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!labelCtx) return s.length * 6.5;
  labelCtx.font = '12px system-ui, sans-serif';
  return labelCtx.measureText(s).width;
}

/** Ungefähre Breite eines Zeichens der Blockschrift (Klassen wie in model-app.css) */
const charWidth = (t: Element) => (t.classList.contains('small') ? 5.6 : t.classList.contains('big') ? 10 : 7);
