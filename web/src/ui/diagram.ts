import { byType } from '../engine/library';
import type { Model, BlockInstance } from '../engine/model';
import { inputsOf, outputsOf, resolve, type BlockType, type ParamValue } from '../engine/block';

const NS = 'http://www.w3.org/2000/svg';
const W = 100, H = 50;
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.appendChild(e);
  return e;
};
// Fehlt ein Blocktyp (z. B. C#-Block nach Neukompilierung entfernt), wird ein Platzhalter gezeichnet.
const typeOf = (t: string): BlockType => byType.get(t) ?? { type: t, label: `⚠ ${t}`, category: '', inputs: 0, outputs: 0, directFeedthrough: false, params: [], output() {} };
/** Größe, Ports und Beschriftung eines Blocks (Ports können von Parametern abhängen, z. B. Scope-Eingänge). */
function geom(b: BlockInstance) {
  const bt = typeOf(b.type);
  let text = bt.label ?? bt.type, ni = 0, no = 0;
  try {
    const r = resolve(bt, b.params);
    ni = inputsOf(bt, r); no = outputsOf(bt, r);
    text = bt.text?.(r) ?? text;
  } catch { /* ungültige Parameter: Platzhalter zeichnen */ }
  const w = Math.max(W, Math.min(320, text.length * 7 + 24));
  const h = Math.max(H, Math.max(ni, no) * 18 + 8);
  return { bt, text, ni, no, w, h };
}
const portY = (n: number, i: number, h = H) => (h * (i + 1)) / (n + 1);

export class DiagramEditor {
  selected: { kind: 'block' | 'line'; id: string | number } | null = null;
  onSelect: (b: BlockInstance | null) => void = () => {};
  /** Nach jeder Änderung des Modells durch den Benutzer (für Rückgängig und automatisches Speichern). */
  onChange: () => void = () => {};
  private counter = 1;

  constructor(private svg: SVGSVGElement, public model: Model) {
    window.addEventListener('keydown', e => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected && !this.svg.closest('[hidden]') && !(e.target instanceof HTMLInputElement)
        && !(e.target as HTMLElement).closest?.('#monaco')) this.deleteSelected();
    });
    svg.addEventListener('mousedown', e => { if (e.target === svg) { this.select(null); } });
    svg.addEventListener('dragover', e => e.preventDefault());
    svg.addEventListener('drop', e => {
      e.preventDefault();
      const type = e.dataTransfer?.getData('text/plain');
      if (type) { const p = this.pt(e); this.addBlock(type, p.x - W / 2, p.y - H / 2); }
    });
    this.syncCounter();
    this.render();
  }

  /** Nach dem Laden eines Modells: neue Block-IDs nicht doppelt vergeben. */
  syncCounter() {
    for (const b of this.model.blocks) { const n = parseInt(b.id.replace(/\D/g, '')) || 0; if (n >= this.counter) this.counter = n + 1; }
  }

  private pt(e: MouseEvent) { const r = this.svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  addBlock(type: string, x: number, y: number) {
    const bt = byType.get(type)!;
    const params: Record<string, ParamValue> = {};
    bt.params.forEach(p => (params[p.name] = Array.isArray(p.default) ? [...p.default] : p.default));
    const b = { id: `${(bt.label ?? type).replace(/[^A-Za-z0-9]/g, '')}${this.counter++}`, type, x: Math.round(x / 10) * 10, y: Math.round(y / 10) * 10, params };
    this.model.blocks.push(b);
    this.select({ kind: 'block', id: b.id });
    this.onChange();
  }

  deleteSelected() {
    if (!this.selected) return;
    const s = this.selected!;
    if (s.kind === 'block') {
      this.model.blocks = this.model.blocks.filter(b => b.id !== s.id);
      this.model.lines = this.model.lines.filter(l => l.from.block !== s.id && l.to.block !== s.id);
    } else this.model.lines.splice(s.id as number, 1);
    this.select(null);
    this.onChange();
  }

  select(s: DiagramEditor['selected']) {
    this.selected = s;
    this.onSelect(s?.kind === 'block' ? this.model.blocks.find(b => b.id === s.id) ?? null : null);
    this.render();
  }

  render() {
    this.svg.replaceChildren();
    const find = (id: string) => this.model.blocks.find(b => b.id === id);
    this.model.lines.forEach((l, i) => {
      const a = find(l.from.block), b = find(l.to.block);
      if (!a || !b) return;
      const ga = geom(a), gb = geom(b);
      const x1 = a.x + ga.w, y1 = a.y + portY(ga.no, l.from.port, ga.h);
      const x2 = b.x, y2 = b.y + portY(gb.ni, l.to.port, gb.h);
      const dx = Math.max(40, Math.abs(x2 - x1) / 2);
      const path = el('path', { d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`,
        class: 'line' + (this.selected?.kind === 'line' && this.selected.id === i ? ' sel' : ''), 'marker-end': 'url(#arr)' }, this.svg);
      path.addEventListener('mousedown', e => { e.stopPropagation(); this.select({ kind: 'line', id: i }); });
    });
    const defs = el('defs', {}, this.svg);
    const m = el('marker', { id: 'arr', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, defs);
    el('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#3b4252' }, m);

    for (const b of this.model.blocks) {
      const { text, ni, no, w, h } = geom(b);
      const g = el('g', { class: 'blk' + (this.selected?.kind === 'block' && this.selected.id === b.id ? ' sel' : '') + (b.type.startsWith('cs:') ? ' cs' : ''), transform: `translate(${b.x},${b.y})` }, this.svg);
      el('rect', { width: w, height: h }, g);
      el('text', { x: w / 2, y: h / 2 + 4, 'text-anchor': 'middle' }, g).textContent = text;
      el('text', { x: w / 2, y: h + 13, 'text-anchor': 'middle', class: 'lbl' }, g).textContent = b.id;
      g.addEventListener('mousedown', e => this.dragBlock(e, b));
      for (let i = 0; i < ni; i++) el('circle', { cx: 0, cy: portY(ni, i, h), r: 5, class: 'port', 'data-in': `${b.id}:${i}` }, g);
      for (let i = 0; i < no; i++) {
        const c = el('circle', { cx: w, cy: portY(no, i, h), r: 5, class: 'port' }, g);
        c.addEventListener('mousedown', e => this.dragLine(e, b, i));
      }
    }
  }

  private dragBlock(e: MouseEvent, b: BlockInstance) {
    if ((e.target as Element).classList.contains('port')) return;
    e.stopPropagation();
    this.select({ kind: 'block', id: b.id });
    const s = this.pt(e), ox = b.x, oy = b.y;
    const move = (ev: MouseEvent) => { const p = this.pt(ev); b.x = Math.round((ox + p.x - s.x) / 10) * 10; b.y = Math.round((oy + p.y - s.y) / 10) * 10; this.render(); };
    const up = () => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      if (b.x !== ox || b.y !== oy) this.onChange();
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  }

  private dragLine(e: MouseEvent, b: BlockInstance, port: number) {
    e.stopPropagation();
    const gb = geom(b);
    const x1 = b.x + gb.w, y1 = b.y + portY(gb.no, port, gb.h);
    const tmp = el('path', { class: 'tmp' }, this.svg);
    const move = (ev: MouseEvent) => { const p = this.pt(ev); tmp.setAttribute('d', `M${x1},${y1} L${p.x},${p.y}`); };
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      const target = (ev.target as Element).getAttribute?.('data-in');
      if (target) {
        const cut = target.lastIndexOf(':'), block = target.slice(0, cut), p = target.slice(cut + 1);
        this.model.lines = this.model.lines.filter(l => !(l.to.block === block && l.to.port === +p)); // ein Eingang = eine Leitung
        this.model.lines.push({ from: { block: b.id, port }, to: { block, port: +p } });
        this.onChange();
      }
      this.render();
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  }
}
