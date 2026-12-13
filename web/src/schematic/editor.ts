// Zeichenfläche des Schaltplans (SVG): Bauteile platzieren, drehen, spiegeln, verschieben (Leitungen gehen mit),
// Leitungen rechtwinklig ziehen, Netznamen, Masse und SPICE-Anweisungen setzen, Zoom und Verschieben der Ansicht,
// nach dem Rechnen Sonden auf Netze und Quellen. Der Inhalt gehört dem Dokument; jede fertige Änderung meldet onChange.
import { GRID, inside, key, place, samePt, type Flag, type Note, type Part, type PartKind, type Pt, type Rot, type Schematic, type Wire } from './model';
import { connectivity, junctions, netAt, pinsOf, tidyWires, type Net } from './netlist';
import { SYMBOLS, symbolOf } from './symbols';

const NS = 'http://www.w3.org/2000/svg';
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.appendChild(e);
  return e;
};
const snap = (v: number) => Math.round(v / GRID) * GRID;

export type Ref = { t: 'part' | 'wire' | 'flag' | 'note'; i: number };
export type Mode = { m: 'select' } | { m: 'wire'; from?: Pt } | { m: 'place'; part: Part } | { m: 'flag'; name: string } | { m: 'note'; text: string; comment?: boolean } | { m: 'probe' };

export interface EditorHost {
  /** commit: als Schritt zum Rückgängigmachen eintragen (Ende einer Bewegung, Platzieren …) */
  onChange(s: Schematic): void;
  onSelect(): void;
  /** Doppelklick auf ein Element: Wert, Name oder Text bearbeiten */
  onEdit(r: Ref): void;
  /** Sonde: Netz (Knotenspannung) oder Quelle (Strom) */
  onProbe(signal: string): void;
  /** Netz unter der Maus (Statuszeile) */
  onHover(text: string): void;
  /** Modus geändert (Ribbon zeigt den aktiven Befehl) */
  onMode(): void;
}

/** Text eines Bauteils/Netznamens/Kommentars: Breite grob aus der Zeichenzahl (für Rahmen beim Markieren) */
const textWidth = (s: string, size = 13) => s.length * size * 0.6;

export class SchematicEditor {
  s: Schematic;
  sel: Ref[] = [];
  mode: Mode = { m: 'select' };
  view = { x: 0, y: 0, k: 1 };
  /** Signale mit Sonde (werden hervorgehoben) */
  probes: string[] = [];
  /** Knotenspannungen aus .op, am Netz angeschrieben */
  opValues?: Map<string, number>;
  private cursor: Pt = [0, 0];
  private nets = new Map<string, Net>();
  private hoverNet?: Net;
  private drag?: { start: Pt; moved: boolean; kind: 'move' | 'rect' | 'pan'; base?: Schematic; px?: number; py?: number; vx?: number; vy?: number };
  private rect?: [Pt, Pt];
  private root: SVGGElement;

  constructor(private svg: SVGSVGElement, s: Schematic, private host: EditorHost) {
    this.s = s;
    svg.innerHTML = '';
    const defs = el('defs', {}, svg);
    const pat = el('pattern', { id: 'sch-grid', width: GRID, height: GRID, patternUnits: 'userSpaceOnUse' }, defs);
    // Raster 2M (Anschlüsse) kräftiger, Modul M fein (DIN EN 60617: M = 2,5 mm)
    el('circle', { cx: 0, cy: 0, r: 0.9, class: 'sch-griddot' }, pat);
    for (const [x, y] of [[8, 0], [0, 8], [8, 8]]) el('circle', { cx: x, cy: y, r: 0.45, class: 'sch-griddot fine' }, pat);
    this.root = el('g', {}, svg);
    svg.addEventListener('mousedown', e => this.down(e));
    svg.addEventListener('mousemove', e => this.move(e));
    svg.addEventListener('mouseup', e => this.up(e));
    svg.addEventListener('wheel', e => this.wheel(e), { passive: false });
    svg.addEventListener('contextmenu', e => { e.preventDefault(); if (this.mode.m !== 'select') this.setMode({ m: 'select' }); });
    svg.addEventListener('mouseleave', () => { this.hoverNet = undefined; this.render(); });
    this.render();
  }

  /** Neuer Inhalt (Rückgängig, anderes Dokument); Auswahl bleibt, soweit es die Elemente noch gibt */
  load(s: Schematic, keepView = true) {
    this.s = s;
    this.sel = this.sel.filter(r => r.i < this.list(r.t).length);
    if (!keepView) this.fit();
    this.render();
  }

  private list(t: Ref['t']): unknown[] { return t === 'part' ? this.s.parts : t === 'wire' ? this.s.wires : t === 'flag' ? this.s.flags : this.s.notes; }

  setMode(m: Mode) {
    this.mode = m;
    if (m.m !== 'select') this.sel = [];
    // Tasten (Esc, Strg+R …) gehen an das Blatt, auch wenn der Befehl aus dem Ribbon kam
    if (m.m !== 'select') (this.svg.parentElement as HTMLElement | null)?.focus({ preventScroll: true });
    this.svg.style.cursor = m.m === 'select' ? 'default' : m.m === 'probe' ? 'crosshair' : 'copy';
    this.render();
    this.host.onMode();
    this.host.onSelect();
  }

  /** Bauteil zum Platzieren: hängt an der Maus, bis Klick (danach gleich das nächste) oder Esc */
  startPlace(kind: PartKind, value?: string, pins?: string[]) {
    const sym = symbolOf({ kind, pins });
    this.setMode({ m: 'place', part: { kind, name: this.freeName(sym.prefix), value: value ?? sym.value, x: this.cursor[0], y: this.cursor[1], ...(kind === 'IC' && pins ? { pins } : {}) } });
  }

  /** Freier Name mit Präfix; wish: gewünschter Name (beim Einfügen), wenn er noch frei ist */
  freeName(prefix: string, wish?: string) {
    if (wish && !this.s.parts.some(p => p.name.toUpperCase() === wish.toUpperCase())) return wish;
    let n = 1;
    while (this.s.parts.some(p => p.name.toUpperCase() === `${prefix}${n}`)) n++;
    return `${prefix}${n}`;
  }

  // ---------- Ansicht ----------
  private toSheet(e: MouseEvent): Pt {
    const r = this.svg.getBoundingClientRect();
    return [(e.clientX - r.left - this.view.x) / this.view.k, (e.clientY - r.top - this.view.y) / this.view.k];
  }
  zoom(f: number, at?: Pt) {
    const r = this.svg.getBoundingClientRect(), [cx, cy] = at ?? [r.width / 2, r.height / 2];
    const k = Math.min(8, Math.max(0.1, this.view.k * f));
    this.view.x = cx - (cx - this.view.x) * k / this.view.k;
    this.view.y = cy - (cy - this.view.y) * k / this.view.k;
    this.view.k = k;
    this.render();
  }
  fit() {
    const b = this.bounds(), r = this.svg.getBoundingClientRect();
    if (!b || r.width < 10) { this.view = { x: 40, y: 40, k: 1 }; this.render(); return; }
    const pad = 48, k = Math.min(1.5, Math.max(0.1, Math.min((r.width - 2 * pad) / Math.max(1, b[2] - b[0]), (r.height - 2 * pad) / Math.max(1, b[3] - b[1]))));
    this.view = { k, x: (r.width - (b[2] - b[0]) * k) / 2 - b[0] * k, y: (r.height - (b[3] - b[1]) * k) / 2 - b[1] * k };
    this.render();
  }
  private bounds(): [number, number, number, number] | undefined {
    const xs: number[] = [], ys: number[] = [];
    const addPt = ([x, y]: Pt) => { xs.push(x); ys.push(y); };
    for (const p of this.s.parts) {
      const sym = symbolOf(p), [x0, y0, x1, y1] = sym.box, a = place(p, [x0, y0]), b = place(p, [x1, y1]);
      addPt(a); addPt(b);
      // Name und Wert gehören dazu, sonst schneidet „Einpassen“ sie ab
      const [tx, ty] = place(p, sym.text), w = Math.max(textWidth(p.name), textWidth(p.value)), cx = (a[0] + b[0]) / 2;
      addPt([tx < cx - 1 ? tx - w : tx + w, ty + 14]);
    }
    for (const w of this.s.wires) { addPt(w.a); addPt(w.b); }
    for (const f of this.s.flags) addPt([f.x, f.y]);
    for (const n of this.s.notes) { const lines = n.text.split('\n'); addPt([n.x, n.y - 12]); addPt([n.x + Math.max(...lines.map(l => textWidth(l))), n.y + 16 * lines.length]); }
    return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : undefined;
  }

  // ---------- Bearbeiten ----------
  private changed() { this.render(); this.host.onChange(this.s); }

  deleteSelected() {
    if (!this.sel.length) return;
    const drop = (t: Ref['t']) => new Set(this.sel.filter(r => r.t === t).map(r => r.i));
    const [p, w, f, n] = (['part', 'wire', 'flag', 'note'] as const).map(drop);
    this.s.parts = this.s.parts.filter((_, i) => !p.has(i));
    this.s.wires = this.s.wires.filter((_, i) => !w.has(i));
    this.s.flags = this.s.flags.filter((_, i) => !f.has(i));
    this.s.notes = this.s.notes.filter((_, i) => !n.has(i));
    this.sel = [];
    this.host.onSelect();
    this.changed();
  }

  /** Drehen (90° im Uhrzeigersinn) bzw. Spiegeln: beim Platzieren das Bauteil an der Maus, sonst die markierten Bauteile.
   *  mirror: links/rechts (an der senkrechten Achse), mirrorV: oben/unten (= links/rechts und 180° gedreht) */
  rotate() { this.turn(p => { p.rot = (((p.rot ?? 0) + 90) % 360) as Rot; if (!p.rot) delete p.rot; }); }
  mirror() { this.turn(p => { if (p.mirror) delete p.mirror; else p.mirror = true; }); }
  mirrorV() { this.turn(p => { if (p.mirror) delete p.mirror; else p.mirror = true; p.rot = (((p.rot ?? 0) + 180) % 360) as Rot; if (!p.rot) delete p.rot; }); }
  private turn(f: (p: Part) => void) {
    if (this.mode.m === 'place') { f(this.mode.part); this.render(); return; }
    const parts = this.sel.filter(r => r.t === 'part').map(r => this.s.parts[r.i]);
    if (!parts.length) return;
    for (const p of parts) {
      // Leitungsenden an den alten Anschlüssen gehen zu den neuen
      const before = pinsOf(p);
      f(p);
      const after = pinsOf(p);
      for (const w of this.s.wires) for (const end of ['a', 'b'] as const) {
        const i = before.findIndex(q => samePt(q, w[end]));
        if (i >= 0) w[end] = after[i];
      }
    }
    this.tidy();
    this.changed();
  }

  /** Leitungen aufräumen (Nulllängen weg, Stücke auf einer Linie zusammen); ändert die Nummern, also Leitungen abwählen */
  private tidy() {
    const n = this.s.wires.length, before = JSON.stringify(this.s.wires);
    tidyWires(this.s);
    if (this.s.wires.length !== n || JSON.stringify(this.s.wires) !== before) this.sel = this.sel.filter(r => r.t !== 'wire');
  }

  // ---------- Zwischenablage ----------
  private clip?: Pick<Schematic, 'parts' | 'wires' | 'flags' | 'notes'>;
  /** Markiertes kopieren (Leitungen, Bauteile, Netznamen, Texte) */
  copy(): boolean {
    const x = this.selected();
    if (!x.parts.length && !x.wires.length && !x.flags.length && !x.notes.length) return false;
    this.clip = structuredClone({ parts: x.parts, wires: x.wires, flags: x.flags, notes: x.notes });
    return true;
  }
  cut() { if (this.copy()) this.deleteSelected(); }
  /** Einfügen: linke obere Ecke an die Maus (bzw. um 2 Raster versetzt bei Duplizieren), Namen neu, Eingefügtes markiert */
  paste(offset?: Pt) {
    const c = this.clip;
    if (!c) return;
    const pts: Pt[] = [...c.parts.map(p => [p.x, p.y] as Pt), ...c.wires.flatMap(w => [w.a, w.b]), ...c.flags.map(f => [f.x, f.y] as Pt), ...c.notes.map(n => [n.x, n.y] as Pt)];
    const x0 = Math.min(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1]));
    const [dx, dy] = offset ?? [this.cursor[0] - x0, this.cursor[1] - y0];
    const s = this.s, add = structuredClone(c), base = { parts: s.parts.length, wires: s.wires.length, flags: s.flags.length, notes: s.notes.length };
    for (const p of add.parts) { p.x += dx; p.y += dy; p.name = this.freeName(SYMBOLS[p.kind].prefix, p.name); s.parts.push(p); }
    for (const w of add.wires) s.wires.push({ a: [w.a[0] + dx, w.a[1] + dy], b: [w.b[0] + dx, w.b[1] + dy] });
    for (const f of add.flags) s.flags.push({ ...f, x: f.x + dx, y: f.y + dy });
    for (const n of add.notes) s.notes.push({ ...n, x: n.x + dx, y: n.y + dy });
    this.sel = [...add.parts.map((_, i) => ({ t: 'part' as const, i: base.parts + i })), ...add.wires.map((_, i) => ({ t: 'wire' as const, i: base.wires + i })),
      ...add.flags.map((_, i) => ({ t: 'flag' as const, i: base.flags + i })), ...add.notes.map((_, i) => ({ t: 'note' as const, i: base.notes + i }))];
    this.host.onSelect();
    this.changed();
  }
  duplicate() { if (this.copy()) this.paste([2 * GRID, 2 * GRID]); }

  /** Markiertes um ein Raster verschieben (Pfeiltasten); Leitungen gehen mit */
  nudge(dx: number, dy: number) {
    if (!this.sel.length) return;
    this.s = this.moved(this.s, dx, dy);
    this.changed();
  }

  selected(): { parts: Part[]; flags: Flag[]; notes: Note[]; wires: Wire[] } {
    const of = <T>(t: Ref['t'], l: T[]) => this.sel.filter(r => r.t === t).map(r => l[r.i]).filter(Boolean);
    return { parts: of('part', this.s.parts), flags: of('flag', this.s.flags), notes: of('note', this.s.notes), wires: of('wire', this.s.wires) };
  }

  selectAll() {
    this.sel = [...this.s.parts.map((_, i) => ({ t: 'part' as const, i })), ...this.s.wires.map((_, i) => ({ t: 'wire' as const, i })),
      ...this.s.flags.map((_, i) => ({ t: 'flag' as const, i })), ...this.s.notes.map((_, i) => ({ t: 'note' as const, i }))];
    this.render(); this.host.onSelect();
  }

  /** Ganze Verbindung markieren: alle Leitungsstücke, die mit den gegebenen zusammenhängen (gemeinsames Ende oder
   *  T-Abzweig), bis zu den Anschlüssen der Bauteile. Gleichnamige Netze an anderer Stelle zählen nicht dazu. */
  selectConnection(start = this.sel.filter(r => r.t === 'wire').map(r => r.i)) {
    if (!start.length) return;
    const ws = this.s.wires, touch = (a: Wire, b: Wire) => [a.a, a.b].some(p => inside(p, b.a, b.b) || samePt(p, b.a) || samePt(p, b.b))
      || [b.a, b.b].some(p => inside(p, a.a, a.b));
    const seen = new Set(start), todo = [...start];
    while (todo.length) {
      const i = todo.pop()!;
      ws.forEach((w, k) => { if (!seen.has(k) && touch(ws[i], w)) { seen.add(k); todo.push(k); } });
    }
    this.sel = [...this.sel.filter(r => r.t !== 'wire'), ...[...seen].sort((a, b) => a - b).map(i => ({ t: 'wire' as const, i }))];
    this.render();
    this.host.onSelect();
  }

  key(e: KeyboardEvent): boolean {
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (this.mode.m === 'wire' && this.mode.from) this.mode = { m: 'wire' };
      else if (this.mode.m === 'select' && this.sel.length) { this.sel = []; this.host.onSelect(); }
      else this.setMode({ m: 'select' });
      this.render();
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { this.deleteSelected(); return true; }
    if (ctrl && k === 'r') { this.rotate(); return true; }
    if (ctrl && k === 'e') { this.mirror(); return true; }
    if (ctrl && k === 'a') { this.selectAll(); return true; }
    if (ctrl && k === 'c') { this.copy(); return true; }
    if (ctrl && k === 'x') { this.cut(); return true; }
    if (ctrl && k === 'v') { this.paste(); return true; }
    if (ctrl && k === 'd') { this.duplicate(); return true; }
    const arrows: Record<string, Pt> = { ArrowLeft: [-GRID, 0], ArrowRight: [GRID, 0], ArrowUp: [0, -GRID], ArrowDown: [0, GRID] };
    if (arrows[e.key] && this.sel.length && this.mode.m === 'select') { this.nudge(...arrows[e.key]); return true; }
    if (e.key === 'Home') { this.fit(); return true; }   // wie KiCad: ganzen Plan zeigen
    if (ctrl || e.altKey) return false;
    // wie KiCad: X spiegelt an der waagerechten Achse (oben/unten), Y an der senkrechten (links/rechts)
    if (k === 'x') { this.mirrorV(); return true; }
    if (k === 'y') { this.mirror(); return true; }
    if (k === 'w' || e.key === 'F3') { this.setMode({ m: 'wire' }); return true; }
    if (k === 'u') { this.selectConnection(); return true; }   // wie KiCad „Verbindung auswählen“
    if (k === 'g') { this.setMode({ m: 'flag', name: '0' }); return true; }
    const part = (Object.values(SYMBOLS).find(s => s.hotkey === k));
    if (part) { this.startPlace(part.kind); return true; }
    return false;
  }

  // ---------- Maus ----------
  private refOf(e: MouseEvent): Ref | undefined {
    const t = (e.target as Element).closest?.('[data-ref]');
    if (!t) return;
    const [kind, i] = t.getAttribute('data-ref')!.split(':');
    return { t: kind as Ref['t'], i: Number(i) };
  }
  private isSel(r: Ref) { return this.sel.some(x => x.t === r.t && x.i === r.i); }

  private down(e: MouseEvent) {
    (this.svg.parentElement as HTMLElement | null)?.focus({ preventScroll: true });
    const p = this.toSheet(e), g: Pt = [snap(p[0]), snap(p[1])];
    if (e.button === 1 || (e.button === 0 && e.shiftKey && e.altKey)) { e.preventDefault(); this.drag = { start: p, moved: false, kind: 'pan', px: e.clientX, py: e.clientY, vx: this.view.x, vy: this.view.y }; return; }
    if (e.button !== 0) return;
    const m = this.mode;
    if (m.m === 'place') {
      this.s.parts.push({ ...m.part, x: g[0], y: g[1] });
      this.host.onChange(this.s);
      m.part = { ...m.part, name: this.freeName(SYMBOLS[m.part.kind].prefix) };
      this.render();
      return;
    }
    if (m.m === 'flag') { this.s.flags.push({ x: g[0], y: g[1], name: m.name }); this.changed(); if (m.name !== '0') this.setMode({ m: 'select' }); return; }
    if (m.m === 'note') { this.s.notes.push({ x: g[0], y: g[1], text: m.text, ...(m.comment ? { comment: true } : {}) }); this.changed(); this.setMode({ m: 'select' }); return; }
    if (m.m === 'wire') { this.wireClick(g); return; }
    if (m.m === 'probe') {
      const r = this.refOf(e), part = r?.t === 'part' ? this.s.parts[r.i] : undefined;
      if (part && /^[VI]$/.test(part.kind)) { this.host.onProbe(`I(${part.name})`); return; }
      if (part && part.kind === 'R') { this.host.onProbe(`I(${part.name})`); return; }
      const net = this.netUnder(p);
      if (net) this.host.onProbe(net.name);
      return;
    }
    const r = this.refOf(e);
    // Doppelklick über e.detail beim Drücken: render() ersetzt die Elemente nach dem ersten Klick, dann schickt der
    // Browser weder click noch dblclick (Ziel von mousedown und mouseup verschieden)
    if (r && e.detail === 2 && !e.ctrlKey && !e.shiftKey) { if (r.t === 'wire') this.selectConnection([r.i]); else this.host.onEdit(r); return; }
    if (r) {
      if (e.ctrlKey || e.shiftKey) this.sel = this.isSel(r) ? this.sel.filter(x => !(x.t === r.t && x.i === r.i)) : [...this.sel, r];
      else if (!this.isSel(r)) this.sel = [r];
      this.drag = { start: g, moved: false, kind: 'move', base: structuredClone(this.s) };
    } else {
      if (!(e.ctrlKey || e.shiftKey)) this.sel = [];
      this.drag = { start: p, moved: false, kind: 'rect' };
    }
    this.render();
    this.host.onSelect();
  }

  /** Leitung: erster Klick setzt den Anfang, jeder weitere ein rechtwinkliges Stück (erst waagerecht oder senkrecht,
   *  je nach größerer Strecke). Endet auf einem Anschluss oder einer Leitung von selbst. */
  private wireClick(g: Pt) {
    if (this.mode.m !== 'wire') return;
    const from = this.mode.from;
    if (!from) { this.mode = { m: 'wire', from: g }; this.render(); return; }
    if (samePt(from, g)) { this.mode = { m: 'wire' }; this.render(); return; }
    const hitsExisting = this.connectsAt(g);
    for (const w of this.lPath(from, g)) this.s.wires.push(w);
    this.mode = hitsExisting ? { m: 'wire' } : { m: 'wire', from: g };
    this.tidy();
    this.changed();
  }
  private lPath(a: Pt, b: Pt): Wire[] {
    if (a[0] === b[0] || a[1] === b[1]) return [{ a, b }];
    const corner: Pt = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? [b[0], a[1]] : [a[0], b[1]];
    return [{ a, b: corner }, { a: corner, b }];
  }
  /** Gibt es dort schon einen Anschluss, ein Leitungsende/-stück oder einen Netznamen? */
  private connectsAt(p: Pt) {
    return this.s.parts.some(q => pinsOf(q).some(x => samePt(x, p))) || this.s.flags.some(f => f.x === p[0] && f.y === p[1])
      || this.s.wires.some(w => samePt(w.a, p) || samePt(w.b, p) || inside(p, w.a, w.b));
  }

  private move(e: MouseEvent) {
    const p = this.toSheet(e), g: Pt = [snap(p[0]), snap(p[1])];
    this.cursor = g;
    const d = this.drag;
    if (d?.kind === 'pan') { this.view.x = d.vx! + e.clientX - d.px!; this.view.y = d.vy! + e.clientY - d.py!; this.render(); return; }
    if (d?.kind === 'rect') { d.moved = true; this.rect = [d.start, p]; this.render(); return; }
    if (d?.kind === 'move' && d.base) {
      const dx = g[0] - d.start[0], dy = g[1] - d.start[1];
      if (!dx && !dy && !d.moved) return;
      d.moved = true;
      this.s = this.moved(d.base, dx, dy);
      this.render();
      return;
    }
    if (this.mode.m === 'place') { this.mode.part.x = g[0]; this.mode.part.y = g[1]; this.render(); return; }
    if (this.mode.m === 'wire' || this.mode.m === 'flag' || this.mode.m === 'note') { this.render(); return; }
    const net = this.netUnder(p);
    if (net !== this.hoverNet) {
      this.hoverNet = net;
      this.host.onHover(net ? `Netz ${net.name}${this.opValues?.has(net.name.toLowerCase()) ? ` = ${fmt(this.opValues.get(net.name.toLowerCase())!)} V` : ''}` : '');
      this.render();
    }
  }

  /** Verschiebt die Auswahl; Leitungsenden an verschobenen Anschlüssen und Netznamen gehen mit (Leitung dehnt sich) */
  private moved(base: Schematic, dx: number, dy: number): Schematic {
    const s = structuredClone(base);
    const pick = (t: Ref['t']) => new Set(this.sel.filter(r => r.t === t).map(r => r.i));
    const parts = pick('part'), wires = pick('wire'), flags = pick('flag'), notes = pick('note');
    const anchors = new Set<string>();
    base.parts.forEach((q, i) => { if (parts.has(i)) for (const pin of pinsOf(q)) anchors.add(key(pin)); });
    base.flags.forEach((f, i) => { if (flags.has(i)) anchors.add(key([f.x, f.y])); });
    base.wires.forEach((w, i) => { if (wires.has(i)) { anchors.add(key(w.a)); anchors.add(key(w.b)); } });
    const shift = (q: Pt): Pt => [q[0] + dx, q[1] + dy];
    s.parts.forEach((q, i) => { if (parts.has(i)) { q.x += dx; q.y += dy; } });
    s.flags.forEach((f, i) => { if (flags.has(i)) { f.x += dx; f.y += dy; } });
    s.notes.forEach((n, i) => { if (notes.has(i)) { n.x += dx; n.y += dy; } });
    const extra: Wire[] = [];
    s.wires.forEach((w, i) => {
      if (wires.has(i)) { w.a = shift(w.a); w.b = shift(w.b); return; }
      const ma = anchors.has(key(w.a)), mb = anchors.has(key(w.b));
      if (ma && mb) { w.a = shift(w.a); w.b = shift(w.b); return; }
      if (!ma && !mb) return;
      // Ein Ende geht mit: rechtwinklig bleiben. Das feste Ende behält seine Richtung, am Ende kommt ein Knick dazu.
      const end = ma ? 'a' : 'b', fixed = ma ? w.b : w.a, to = shift(w[end]);
      const horizontal = w.a[1] === w.b[1];
      const corner: Pt = horizontal ? [to[0], fixed[1]] : [fixed[0], to[1]];
      w[end] = corner;
      if (!samePt(corner, to)) extra.push({ a: corner, b: to });
    });
    s.wires.push(...extra);
    return s;
  }

  private up(_e: MouseEvent) {
    const d = this.drag;
    this.drag = undefined;
    if (!d) return;
    if (d.kind === 'rect' && this.rect) {
      const [[x0, y0], [x1, y1]] = this.rect, lo: Pt = [Math.min(x0, x1), Math.min(y0, y1)], hi: Pt = [Math.max(x0, x1), Math.max(y0, y1)];
      const inR = ([x, y]: Pt) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1];
      const add: Ref[] = [];
      this.s.parts.forEach((p, i) => { if (pinsOf(p).every(inR)) add.push({ t: 'part', i }); });
      this.s.wires.forEach((w, i) => { if (inR(w.a) && inR(w.b)) add.push({ t: 'wire', i }); });
      this.s.flags.forEach((f, i) => { if (inR([f.x, f.y])) add.push({ t: 'flag', i }); });
      this.s.notes.forEach((n, i) => { if (inR([n.x, n.y])) add.push({ t: 'note', i }); });
      this.sel = [...this.sel, ...add.filter(r => !this.isSel(r))];
      this.rect = undefined;
      this.render();
      this.host.onSelect();
      return;
    }
    if (d.kind === 'move' && d.moved) {
      // Nulllängen weg, Stücke auf einer Linie zusammenfassen
      this.tidy();
      this.changed();
    }
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    if (e.ctrlKey || Math.abs(e.deltaY) > 0 && !e.shiftKey) {
      const r = this.svg.getBoundingClientRect();
      this.zoom(Math.exp(-e.deltaY * 0.0015), [e.clientX - r.left, e.clientY - r.top]);
    } else { this.view.x -= e.deltaX || e.deltaY; this.render(); }
  }

  private netUnder(p: Pt): Net | undefined {
    const g: Pt = [snap(p[0]), snap(p[1])];
    if (Math.hypot(p[0] - g[0], p[1] - g[1]) > 6 && !this.s.wires.some(w => nearSeg(p, w.a, w.b) < 4)) return;
    const w = this.s.wires.find(w => nearSeg(p, w.a, w.b) < 4);
    const at: Pt = w ? (w.a[0] === w.b[0] ? [w.a[0], g[1]] : w.a[1] === w.b[1] ? [g[0], w.a[1]] : w.a) : g;
    return netAt(this.s, this.nets, at) ?? (w ? this.nets.get(key(w.a)) : undefined);
  }

  // ---------- Zeichnen ----------
  render() {
    this.nets = connectivity(this.s).netOf;
    const { x, y, k } = this.view, g = this.root;
    g.innerHTML = '';
    g.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    const r = this.svg.getBoundingClientRect();
    el('rect', { x: -x / k, y: -y / k, width: (r.width || 2000) / k, height: (r.height || 2000) / k, fill: 'url(#sch-grid)', class: 'sch-bg' }, g);
    const hot = new Set(this.hoverNet?.points.map(key) ?? []);
    const probed = new Set(this.probes.map(p => p.toLowerCase()));
    const netName = (pt: Pt) => this.nets.get(key(pt))?.name.toLowerCase();
    // Leitungen
    this.s.wires.forEach((w, i) => {
      const cls = ['sch-wire'];
      if (this.isSel({ t: 'wire', i })) cls.push('sel');
      if (hot.has(key(w.a))) cls.push('hot');
      const n = netName(w.a);
      if (n && (probed.has(n) || probed.has(`v(${n})`))) cls.push('probed');
      const grp = el('g', { 'data-ref': `wire:${i}` }, g);
      el('line', { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: 'sch-hit' }, grp);
      el('line', { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: cls.join(' ') }, grp);
    });
    for (const [jx, jy] of junctions(this.s)) el('circle', { cx: jx, cy: jy, r: 2.4, class: 'sch-junction' }, g); // 03-02-01 Verbindungspunkt
    // Bauteile
    this.s.parts.forEach((p, i) => this.drawPart(p, g, `part:${i}`, this.isSel({ t: 'part', i }), probed.has(`i(${p.name.toLowerCase()})`)));
    // Offene Anschlüsse: kleines Quadrat wie in LTspice
    const ends = new Map<string, number>();
    for (const w of this.s.wires) for (const q of [w.a, w.b]) ends.set(key(q), (ends.get(key(q)) ?? 0) + 1);
    for (const p of this.s.parts) for (const pin of pinsOf(p)) {
      const net = this.nets.get(key(pin));
      if (net && net.points.length < 2 && !net.named) el('rect', { x: pin[0] - 3, y: pin[1] - 3, width: 6, height: 6, class: 'sch-open' }, g);
    }
    // Netznamen und Masse
    this.s.flags.forEach((f, i) => this.drawFlag(f, g, `flag:${i}`, this.isSel({ t: 'flag', i })));
    // Texte
    this.s.notes.forEach((n, i) => {
      const t = el('text', { x: n.x, y: n.y, class: `sch-note${n.comment ? ' comment' : ''}${this.isSel({ t: 'note', i }) ? ' sel' : ''}`, 'data-ref': `note:${i}` }, g);
      n.text.split('\n').forEach((line, j) => { const s = el('tspan', { x: n.x, dy: j ? 16 : 0 }, t); s.textContent = line; });
    });
    // Arbeitspunkt (.op): Spannung je Netz an einem Punkt
    if (this.opValues) for (const net of new Set(this.nets.values())) {
      const v = this.opValues.get(net.name.toLowerCase());
      if (v === undefined || net.name === '0') continue;
      const [px, py] = net.points.reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
      el('text', { x: px + 4, y: py - 6, class: 'sch-op' }, g).textContent = `${fmt(v)} V`;
    }
    // Vorschau
    const m = this.mode;
    if (m.m === 'place') this.drawPart(m.part, g, '', false, false, true);
    if (m.m === 'wire') {
      el('circle', { cx: this.cursor[0], cy: this.cursor[1], r: 4, class: 'sch-cursor' }, g);
      if (m.from) for (const w of this.lPath(m.from, this.cursor)) el('line', { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: 'sch-wire ghost' }, g);
    }
    if (m.m === 'flag') this.drawFlag({ x: this.cursor[0], y: this.cursor[1], name: m.name }, g, '', false, true);
    if (m.m === 'note') el('text', { x: this.cursor[0], y: this.cursor[1], class: 'sch-note ghost' }, g).textContent = m.text.split('\n')[0];
    if (this.rect) {
      const [[x0, y0], [x1, y1]] = this.rect;
      el('rect', { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0), class: 'sch-rubber' }, g);
    }
  }

  private drawPart(p: Part, parent: SVGGElement, ref: string, sel: boolean, probed: boolean, ghost = false) {
    const sym = symbolOf(p);
    const o = place(p, [0, 0]), ex = place(p, [1, 0]), ey = place(p, [0, 1]);
    const grp = el('g', { class: `sch-part${sel ? ' sel' : ''}${ghost ? ' ghost' : ''}${probed ? ' probed' : ''}`, ...(ref ? { 'data-ref': ref } : {}) }, parent);
    const body = el('g', { transform: `matrix(${ex[0] - o[0]} ${ex[1] - o[1]} ${ey[0] - o[0]} ${ey[1] - o[1]} ${o[0]} ${o[1]})` }, grp);
    const [bx0, by0, bx1, by1] = sym.box;
    el('rect', { x: bx0, y: by0, width: bx1 - bx0, height: by1 - by0, class: 'sch-hit' }, body);
    for (const d of sym.paths) el('path', { d, class: 'sch-stroke' }, body);
    for (const d of sym.filled ?? []) el('path', { d, class: 'sch-fill' }, body);
    for (const c of sym.circles ?? []) el('circle', { cx: c.c[0], cy: c.c[1], r: c.r, class: 'sch-stroke' }, body);
    for (const mk of sym.marks ?? []) {
      const [mx, my] = place(p, mk.at);
      el('text', { x: mx, y: my + 3.5, class: 'sch-mark' }, grp).textContent = mk.text;
    }
    // Anschlussnamen im IC-Kasten aufrecht; die Leserichtung folgt der gedrehten Seite des Kastens
    for (const pt of sym.pinText ?? []) {
      const [px, py] = place(p, pt.at), dir = place(p, [pt.at[0] + (pt.side === 'l' ? 1 : -1), pt.at[1]]);
      const dx = dir[0] - px, dy = dir[1] - py;
      // waagrechte Seite: normal lesbar; gedreht: senkrecht, von unten nach oben zu lesen (wie KiCad)
      const flat = Math.abs(dx) >= Math.abs(dy);
      const anchor = flat ? (dx > 0 ? 'start' : 'end') : dy < 0 ? 'start' : 'end';
      el('text', { x: flat ? px : px + 3, y: flat ? py + 3 : py, class: 'sch-pintext', 'text-anchor': anchor, ...(flat ? {} : { transform: `rotate(-90 ${px + 3} ${py})` }) }, grp).textContent = pt.text;
    }
    // Name und Wert aufrecht neben dem Symbol: auf der Seite, auf die der Textpunkt nach dem Drehen zeigt
    const [tx0, ty0] = place(p, sym.text), [cx, cy] = place(p, [(bx0 + bx1) / 2, (by0 + by1) / 2]);
    const corners = [place(p, [bx0, by0]), place(p, [bx1, by1])], by0Sheet = Math.min(corners[0][1], corners[1][1]), by1Sheet = Math.max(corners[0][1], corners[1][1]);
    // Gedreht kann der Textpunkt unter oder über dem Symbol liegen: dann ganz darunter bzw. darüber schreiben
    const vertical = Math.abs(ty0 - cy) > Math.abs(tx0 - cx), tx = vertical ? cx : tx0;
    const ty = !vertical ? ty0 : ty0 > cy ? by1Sheet + 12 : by0Sheet - 18;
    const left = tx < cx - 1, t = el('text', { x: tx, y: ty, class: 'sch-label', 'text-anchor': vertical ? 'middle' : left ? 'end' : 'start' }, grp);
    el('tspan', { x: tx, dy: 0, class: 'sch-name' }, t).textContent = p.name;
    el('tspan', { x: tx, dy: 12, class: 'sch-value' }, t).textContent = p.value;
  }

  private drawFlag(f: Flag, parent: SVGGElement, ref: string, sel: boolean, ghost = false) {
    const grp = el('g', { class: `sch-flag${sel ? ' sel' : ''}${ghost ? ' ghost' : ''}`, ...(ref ? { 'data-ref': ref } : {}) }, parent);
    if (f.name === '0') {
      // Masse nach DIN EN 60617-2, 02-15-04 ohne Schraffur, Maße wie KiCad GND: Strich 1,27 mm (M), Balken 2M breit, dicker
      el('rect', { x: f.x - 10, y: f.y - 2, width: 20, height: 12, class: 'sch-hit' }, grp);
      el('path', { d: `M${f.x} ${f.y}V${f.y + 8}`, class: 'sch-stroke' }, grp);
      el('path', { d: `M${f.x - 8} ${f.y + 8}H${f.x + 8}`, class: 'sch-stroke ground' }, grp);
      return;
    }
    const w = textWidth(f.name, 12) + 8;
    el('rect', { x: f.x - 2, y: f.y - 16, width: w + 4, height: 16, class: 'sch-hit' }, grp);
    el('circle', { cx: f.x, cy: f.y, r: 2.5, class: 'sch-fill' }, grp);
    el('text', { x: f.x + 4, y: f.y - 4, class: 'sch-netname' }, grp).textContent = f.name;
  }

  /** Das ganze Blatt als SVG-Text (Export, Symbolübersicht) */
  svgText(): string {
    const b = this.bounds() ?? [0, 0, 100, 100], pad = 24;
    const clone = this.svg.cloneNode(true) as SVGSVGElement;
    const g = clone.querySelector('g')!;
    g.setAttribute('transform', `translate(${pad - b[0]} ${pad - b[1]})`);
    g.querySelector('.sch-bg')?.remove();
    clone.setAttribute('viewBox', `0 0 ${b[2] - b[0] + 2 * pad} ${b[3] - b[1] + 2 * pad}`);
    return clone.outerHTML;
  }
}

/** Abstand eines Punkts von einer Strecke */
function nearSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Spannung kurz: 3 signifikante Stellen */
export const fmt = (v: number) => Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(2) : Number(v.toPrecision(3)).toString();
