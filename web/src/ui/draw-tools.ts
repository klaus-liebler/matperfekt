// Werkzeugleiste und Maus für Zeichnungen in Diagrammen, gemeinsam für Scope-Fenster und Skript-Bilder:
// Gerade (zwei Griffe, Umschalt: waagerecht/senkrecht), Tangente (runder Griff = Berührpunkt, gleitet auf der Kurve;
// Leisten oben am Band = Ränder des kleinen Ausgleichsfensters für die Steigung), Wendepunkt suchen, Löschen (Entf), Rückgängig (Strg+Z), Export als PNG und SVG.
// Die Zeichnungen gehören dem Gastgeber (Scope: Modelldatei, Skript: je Diagramm); hier nur Bedienung und Verlauf.
import { html, type TemplateResult } from 'lit';
import { toolIcon } from './tool-icons';
import type { GuideLine, Plotted } from './scope';
import { valueAt, defaultTangentWindow, edgeHandleY, findInflection, fmt, handlesOf, maxTangentWindow, infiniteLines, paintDrawings, type Curve, type Drawing, type LabelBox, type PaintOptions, type Pt } from './drawings';
import type { Ctx2D } from './scope';
import type { LimitRole } from '../hw/limits';

/** Ein Teilbild auf einer Canvas: Index (wie in drawings), Lage in Pixeln, Kurven für Tangenten, Hilfslinien für Schnittpunkte */
export interface DrawAxis { index: number; plotted: Plotted; curves: Curve[]; guides?: GuideLine[] }
export interface DrawHost {
  /** Teilbilder auf der Canvas (Koordinaten wie im Canvas-Element) */
  axes(canvas: HTMLCanvasElement): DrawAxis[];
  /** Zeichnungen je Teilbild */
  get(): Drawing[][];
  /** speichern und neu zeichnen */
  set(d: Drawing[][]): void;
  /** nur neu zeichnen (Auswahl, Werkzeug) */
  redraw(): void;
}

type Tool = LimitRole | 'line' | 'hline' | 'vline' | 'tangent' | 'inflection';
/** Nächster Griff höchstens 9 px vom Mauszeiger; keiner: −1 */
function nearestHandle(hs: Pt[], p: Plotted, mx: number, my: number) {
  let best = -1, dist = 9;
  hs.forEach((h, k) => { const r = Math.hypot(p.px(h.x) - mx, p.py(h.y) - my); if (r <= dist) { dist = r; best = k; } });
  return best;
}
const copy = (d: Drawing[][]): Drawing[][] => JSON.parse(JSON.stringify(d));
/** Eingabe im Wertfeld: „0,632“, „0.632“, „y = 0,632“, „1,5 s“, „-2e-3“; nichts Lesbares: undefined */
export function parseValue(s: string): number | undefined {
  const m = /[-+−]?\s*\d[\d.,]*(?:[eE][-+]?\d+)?|[-+−]?\s*[.,]\d+(?:[eE][-+]?\d+)?/.exec(s.slice(s.indexOf('=') + 1));
  if (!m) return undefined;
  let t = m[0].replace(/\s/g, '').replace('−', '-');
  // Komma als Dezimalzeichen; mit Komma und Punkt zusammen: der Punkt trennt Tausender
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
}

export class DrawTools {
  tool?: Tool;
  selected?: { axis: number; index: number };
  private history: string[] = [];
  constructor(private host: DrawHost) {}

  get canUndo() { return this.history.length > 0; }
  private all() { return copy(this.host.get()); }
  /** Stand vor einer Änderung merken */
  private remember() { this.history.push(JSON.stringify(this.host.get())); if (this.history.length > 50) this.history.shift(); }
  undo() {
    const s = this.history.pop();
    if (s === undefined) return;
    this.selected = undefined;
    this.host.set(JSON.parse(s));
  }
  remove() {
    const s = this.selected;
    if (!s) return;
    this.remember();
    const d = this.all();
    d[s.axis]?.splice(s.index, 1);
    this.selected = undefined;
    this.host.set(d);
  }
  choose(t: Tool) { this.tool = this.tool === t ? undefined : t; this.host.redraw(); }

  /**
   * Wendepunkt: gewählte Tangente dorthin (Fensterbreite bleibt). Sonst neue Wendetangente: bei einer Kurve sofort, bei
   * mehreren wartet das Werkzeug auf einen Klick auf die gewünschte Kurve (target: Teilbild und Kurve aus diesem Klick)
   */
  inflection(canvas: HTMLCanvasElement, target?: { axis: number; series: number }) {
    const axes = this.host.axes(canvas), s = this.selected, d = this.all();
    const sel = s && d[s.axis]?.[s.index];
    const ax = axes.find(a => a.index === (target ? target.axis : sel ? s!.axis : axes[0]?.index));
    if (!ax) return;
    const own = sel?.kind === 'tangent' && !target;
    if (!own && !target && (axes.length > 1 || ax.curves.length > 1)) { this.tool = 'inflection'; this.host.redraw(); return; }
    const t: Extract<Drawing, { kind: 'tangent' }> = own ? sel : { kind: 'tangent', series: target?.series ?? 0, at: 0, from: 0, to: 0 };
    const c = ax.curves[t.series];
    if (!c) return;
    const span = ax.plotted.xlim[1] - ax.plotted.xlim[0];
    const width = own ? Math.min(Math.abs(t.to - t.from), maxTangentWindow(span)) : defaultTangentWindow(c, span);
    const at = findInflection(c, width);
    if (at === undefined) return;
    this.remember();
    Object.assign(t, { at, from: at - width / 2, to: at + width / 2 });
    if (!own) { (d[ax.index] ??= []).push(t); this.selected = { axis: ax.index, index: d[ax.index].length - 1 }; }
    this.tool = undefined;
    this.host.set(d);
  }

  /** Gewählte Tangente auf die nächste (step 1) oder vorige Kurve desselben Teilbilds setzen; Berührstelle und Fenster bleiben */
  otherCurve(canvas: HTMLCanvasElement, step = 1): boolean {
    const s = this.selected, d = this.all(), t = s && d[s.axis]?.[s.index];
    const ax = s && this.host.axes(canvas).find(a => a.index === s.axis);
    if (t?.kind !== 'tangent' || !ax || ax.curves.length < 2) return false;
    this.remember();
    t.series = (t.series + step + ax.curves.length) % ax.curves.length;
    this.host.set(d);
    return true;
  }

  /** Taste im Diagramm; true: verarbeitet */
  key(e: KeyboardEvent): boolean {
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected) { this.remove(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && this.canUndo) { this.undo(); return true; }
    // Tab / Umschalt+Tab: gewählte Tangente auf die nächste / vorige Kurve
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && e.target instanceof HTMLCanvasElement && this.otherCurve(e.target, e.shiftKey ? -1 : 1)) return true;
    if (e.key === 'Escape' && (this.tool || this.selected)) { this.tool = undefined; this.selected = undefined; this.host.redraw(); return true; }
    return false;
  }

  /** Maus gedrückt auf der Canvas; true: Zeichnung getroffen oder neu angelegt (dann keine Messlinie ziehen) */
  down(e: MouseEvent, canvas: HTMLCanvasElement): boolean {
    if (e.button) return false;
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const axes = this.host.axes(canvas).filter(a => !a.plotted.log);
    const inside = (a: DrawAxis, m = 0) => mx >= a.plotted.area.x - m && mx <= a.plotted.area.x + a.plotted.area.w + m && my >= a.plotted.area.y - m && my <= a.plotted.area.y + a.plotted.area.h + m;
    const ax = axes.find(a => inside(a)) ?? axes.find(a => inside(a, 10));
    if (!ax) return false;
    const p = ax.plotted, d = this.all(), list = (d[ax.index] ??= []), at = (ev: MouseEvent): Pt => {
      const rr = canvas.getBoundingClientRect();
      return { x: p.x(ev.clientX - rr.left), y: p.y(ev.clientY - rr.top) };
    };
    // Griffe: die der gewählten Zeichnung zuerst
    const order = list.map((_, i) => i).sort((a, b) => Number(this.isSel(ax.index, b)) - Number(this.isSel(ax.index, a)));
    for (const i of order) {
      const k = nearestHandle(handlesOf(list[i], ax.curves, edgeHandleY(p), p), p, mx, my);
      if (k >= 0) return this.drag(e, canvas, ax.index, i, d, ev => this.moveHandle(list[i], k, at(ev), ev.shiftKey, p, ax.curves));
    }
    if (this.tool === 'line') {
      const a = at(e), line: Drawing = { kind: 'line', a, b: { ...a } };
      list.push(line);
      this.tool = undefined;
      return this.drag(e, canvas, ax.index, list.length - 1, d, ev => this.moveHandle(line, 1, at(ev), ev.shiftKey, p), () => {
        // nur geklickt: waagerechte Gerade
        if (Math.hypot(p.px(line.b.x) - p.px(line.a.x), p.py(line.b.y) - p.py(line.a.y)) < 4) line.b = { x: line.a.x + (p.xlim[1] - p.xlim[0]) / 4, y: line.a.y };
      });
    }
    if (this.tool === 'hline' || this.tool === 'vline' || this.tool === 'limit' || this.tool === 'warn' || this.tool === 'alarm') {
      const a = at(e), role = this.tool === 'hline' || this.tool === 'vline' ? undefined : this.tool;
      // Grenzlinie unter dem letzten Wert der Kurve: verletzt, wenn er darunter fällt
      const c = ax.curves[0], now = c && c.y[c.y.length - 1];
      const line: Drawing = this.tool === 'vline' ? { kind: 'vline', x: a.x } : { kind: 'hline', y: a.y, ...(role && { role, under: a.y < now }) };
      list.push(line);
      this.tool = undefined;
      return this.drag(e, canvas, ax.index, list.length - 1, d, ev => this.moveHandle(line, 0, at(ev), ev.shiftKey, p, ax.curves));
    }
    if (this.tool === 'inflection') {
      const k = this.nearestCurve(ax, at(e).x, my);
      if (k < 0) return false;
      e.preventDefault();
      canvas.focus();
      this.inflection(canvas, { axis: ax.index, series: k });
      return true;
    }
    if (this.tool === 'tangent') {
      const x = at(e).x, k = this.nearestCurve(ax, x, my);
      if (k < 0) return false;
      const w = defaultTangentWindow(ax.curves[k], p.xlim[1] - p.xlim[0]), t: Drawing = { kind: 'tangent', series: k, at: x, from: x - w / 2, to: x + w / 2 };
      list.push(t);
      this.tool = undefined;
      return this.drag(e, canvas, ax.index, list.length - 1, d, ev => this.moveHandle(t, 0, at(ev), false, p));
    }
    // Linie selbst: auswählen und als Ganzes verschieben (Tangente gleitet auf der Kurve)
    const lines = infiniteLines(list, ax.curves);
    const hit = lines.find(l => {
      if (l.vertical) return Math.abs(p.px(l.x0) - mx) <= 5;
      const x = p.x(mx), y = l.y0 + l.slope * (x - l.x0), x2 = p.x(mx + 1), y2 = l.y0 + l.slope * (x2 - l.x0);
      const dy = p.py(y2) - p.py(y);
      return Math.abs(p.py(y) - my) / Math.hypot(1, dy) <= 5;
    });
    if (hit) {
      const item = list[hit.source], start = at(e), orig = JSON.parse(JSON.stringify(item)) as Drawing;
      return this.drag(e, canvas, ax.index, hit.source, d, ev => {
        const m = at(ev), dx = m.x - start.x, dy = m.y - start.y;
        if (item.kind === 'line' && orig.kind === 'line') { item.a = { x: orig.a.x + dx, y: orig.a.y + dy }; item.b = { x: orig.b.x + dx, y: orig.b.y + dy }; }
        else if (item.kind === 'hline' && orig.kind === 'hline') item.y = orig.y + dy;
        else if (item.kind === 'vline' && orig.kind === 'vline') item.x = orig.x + dx;
        else if (item.kind === 'tangent' && orig.kind === 'tangent') Object.assign(item, { at: orig.at + dx, from: orig.from + dx, to: orig.to + dx });
      });
    }
    if (this.selected) { this.selected = undefined; this.host.redraw(); }
    return false;
  }

  /** Erklärung für das, was unter der Maus liegt (Tooltip der Canvas); leer: nichts */
  hint(e: MouseEvent, canvas: HTMLCanvasElement): string {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    for (const ax of this.host.axes(canvas)) {
      const p = ax.plotted, list = this.current()[ax.index] ?? [];
      for (const d of list) {
        const k = nearestHandle(handlesOf(d, ax.curves, edgeHandleY(p), p), p, mx, my);
        if (k < 0) continue;
        if (d.kind === 'line') return 'Endpunkt der Geraden: ziehen (mit Umschalt waagerecht oder senkrecht)';
        if (d.kind === 'hline') return 'Waagrechte: ziehen verschiebt sie; mit Umschalt rastet sie auf dem Wert der nächsten Kurve an der Mausposition ein';
        if (d.kind === 'vline') return 'Senkrechte: ziehen verschiebt sie; mit Umschalt rastet sie auf dem nächsten Abtastwert der Kurven ein';
        return k === 0
          ? 'Berührpunkt: ziehen, er gleitet auf der Kurve; die Tangente geht durch diesen Kurvenpunkt und hat dort die Steigung der Kurve'
          : 'Fensterrand (Leiste oben am Band): ziehen; die Steigung wird über die Werte zwischen den beiden Leisten (blasses Band) ausgeglichen (breiter: ruhiger bei Rauschen, schmaler: genauer an steilen Flanken; höchstens ein Zehntel des sichtbaren Bereichs)';
      }
    }
    return '';
  }

  private isSel(axis: number, i: number) { return this.selected?.axis === axis && this.selected.index === i; }

  /** Kurve, deren Wert bei x dem Mauszeiger am nächsten liegt (höchstens 40 px) */
  private nearestCurve(ax: DrawAxis, x: number, my: number) {
    let best = -1, dist = 40;
    ax.curves.forEach((c, k) => {
      let i = 0;
      while (i < c.x.length - 2 && c.x[i + 1] < x) i++;
      if (c.x.length < 2) return;
      const f = (x - c.x[i]) / (c.x[i + 1] - c.x[i] || 1), y = c.y[i] + (c.y[i + 1] - c.y[i]) * Math.min(1, Math.max(0, f));
      const dd = Math.abs(ax.plotted.py(y) - my);
      if (Number.isFinite(dd) && dd < dist) { dist = dd; best = k; }
    });
    return best;
  }

  private moveHandle(d: Drawing, k: number, m: Pt, snap: boolean, p: Plotted, curves: Curve[] = []) {
    // Waagrechte/Senkrechte: mit Umschalt auf Kurvenwert bzw. Abtastzeitpunkt einrasten
    if (d.kind === 'hline') {
      const ys = snap ? curves.map(c => valueAt(c, m.x)).filter((v): v is number => v !== undefined && Number.isFinite(v)) : [];
      d.y = ys.length ? ys.reduce((a, b) => (Math.abs(b - m.y) < Math.abs(a - m.y) ? b : a)) : m.y;
      return;
    }
    if (d.kind === 'vline') {
      let x = m.x;
      if (snap) for (const c of curves) { let best = Infinity; for (let i = 0; i < c.x.length; i++) if (Math.abs(c.x[i] - m.x) < Math.abs(best - m.x)) best = c.x[i]; if (Number.isFinite(best) && Math.abs(best - m.x) < Math.abs(x - m.x) + (x === m.x ? Infinity : 0)) x = best; }
      d.x = x;
      return;
    }
    if (d.kind === 'line') {
      const other = k === 0 ? d.b : d.a;
      if (snap) m = Math.abs(p.px(m.x) - p.px(other.x)) >= Math.abs(p.py(m.y) - p.py(other.y)) ? { x: m.x, y: other.y } : { x: other.x, y: m.y };
      if (k === 0) d.a = m; else d.b = m;
      return;
    }
    // Tangente: Berührpunkt verschiebt das Fenster mit, die Ränder bleiben auf ihrer Seite und das Fenster höchstens maxTangentWindow breit
    const gap = (p.xlim[1] - p.xlim[0]) * 1e-3, max = maxTangentWindow(p.xlim[1] - p.xlim[0]);
    if (k === 0) { const dx = m.x - d.at; d.at = m.x; d.from += dx; d.to += dx; }
    else if (k === 1) d.from = Math.max(Math.min(m.x, d.at - gap), d.to - max);
    else d.to = Math.min(Math.max(m.x, d.at + gap), d.from + max);
  }

  /** Ziehen mit der Maus; gespeichert (mit Rückgängig) erst beim Loslassen, wenn sich etwas geändert hat */
  private drag(e: MouseEvent, canvas: HTMLCanvasElement, axis: number, index: number, d: Drawing[][], move: (ev: MouseEvent) => void, done?: () => void) {
    e.preventDefault();
    canvas.focus();
    const before = JSON.stringify(this.host.get());
    this.selected = { axis, index };
    const w = canvas.ownerDocument.defaultView!;
    let pending = 0;
    const show = () => { pending = 0; this.preview = d; this.host.redraw(); };
    const mm = (ev: MouseEvent) => { move(ev); if (!pending) pending = w.requestAnimationFrame(show); };
    const up = () => {
      w.removeEventListener('mousemove', mm); w.removeEventListener('mouseup', up);
      if (pending) w.cancelAnimationFrame(pending);
      done?.();
      this.preview = undefined;
      if (JSON.stringify(d) !== before) { this.history.push(before); this.host.set(d); } else this.host.redraw();
    };
    w.addEventListener('mousemove', mm); w.addEventListener('mouseup', up);
    this.preview = d;
    this.host.redraw();
    return true;
  }
  /** Zeichnungen während des Ziehens (noch nicht gespeichert) */
  private preview?: Drawing[][];
  /** Was gerade zu zeichnen ist */
  current(): Drawing[][] { return this.preview ?? this.host.get(); }

  /** Griffe einer Zeichnung in Pixeln der Canvas (Tests ziehen daran) */
  handlePixels(canvas: HTMLCanvasElement, axis: number, index: number): [number, number][] {
    const ax = this.host.axes(canvas).find(a => a.index === axis), d = this.host.get()[axis]?.[index];
    return ax && d ? handlesOf(d, ax.curves, edgeHandleY(ax.plotted), ax.plotted).map(h => [ax.plotted.px(h.x), ax.plotted.py(h.y)]) : [];
  }

  /** Zeichnungen eines Teilbilds malen (Bildschirm: mit Griffen und Auswahl); die Beschriftungen merken für den Doppelklick */
  paint(g: Ctx2D, axis: number, p: Plotted, curves: Curve[], o: PaintOptions = {}) {
    this.labels.set(axis, paintDrawings(g, p, this.current()[axis] ?? [], curves, { ...o, handles: true, selected: this.selected?.axis === axis ? this.selected.index : undefined }));
  }
  /** Beschriftungen je Teilbild vom letzten Malen (Pixel der Canvas) */
  private labels = new Map<number, LabelBox[]>();

  /** Wertbeschriftung („y = …“, „t = …“) einer Waagrechten oder Senkrechten in Pixeln der Canvas (Tests doppelklicken darauf) */
  labelPixels(axis: number, index: number): { x: number; y: number; w: number; h: number } | undefined {
    const b = this.labels.get(axis)?.find(l => l.source === index);
    return b && { x: b.x, y: b.y, w: b.w, h: b.h };
  }

  /**
   * Doppelklick auf die Wertbeschriftung einer Waagrechten oder Senkrechten (Klaus, 9.12.2026): kleines Eingabefeld an der
   * Beschriftung, Enter übernimmt (Komma oder Punkt, Einheit und „y =“ dürfen stehen bleiben), Esc oder Klick daneben bricht ab.
   * true: Beschriftung getroffen
   */
  dblclick(e: MouseEvent, canvas: HTMLCanvasElement): boolean {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    for (const ax of this.host.axes(canvas)) {
      const b = this.labels.get(ax.index)?.find(l => l.source !== undefined && mx >= l.x - 3 && mx <= l.x + l.w + 3 && my >= l.y - 3 && my <= l.y + l.h + 3);
      const d = b && this.host.get()[ax.index]?.[b.source!];
      if (!b || !d || (d.kind !== 'hline' && d.kind !== 'vline')) continue;
      e.preventDefault();
      this.selected = { axis: ax.index, index: b.source! };
      this.host.redraw();
      this.openEditor(canvas, ax.index, b.source!, b, d.kind === 'hline' ? d.y : d.x, d.kind === 'hline' ? 'y' : 'x');
      return true;
    }
    return false;
  }

  /** Wert einer Waagrechten (y) bzw. Senkrechten (x) setzen, mit Rückgängig */
  setValue(axis: number, index: number, v: number) {
    const d = this.all(), item = d[axis]?.[index];
    if (!item || !Number.isFinite(v) || (item.kind !== 'hline' && item.kind !== 'vline')) return;
    this.remember();
    if (item.kind === 'hline') item.y = v; else item.x = v;
    this.selected = { axis, index };
    this.host.set(d);
  }

  private openEditor(canvas: HTMLCanvasElement, axis: number, index: number, b: LabelBox, value: number, name: 'x' | 'y') {
    const doc = canvas.ownerDocument, r = canvas.getBoundingClientRect(), inp = doc.createElement('input');
    inp.className = 'draw-value';
    inp.value = fmt(value);
    inp.title = `${name === 'y' ? 'y-Wert der Waagrechten' : 'Lage der Senkrechten'}: Enter übernimmt (Komma oder Punkt), Esc bricht ab`;
    inp.setAttribute('aria-label', inp.title);
    Object.assign(inp.style, { position: 'fixed', left: `${r.left + b.x}px`, top: `${r.top + b.y - 2}px`, width: `${Math.max(70, b.w + 16)}px`, height: `${b.h + 4}px`,
      zIndex: '1000', font: '12px system-ui, sans-serif', padding: '0 4px', boxSizing: 'border-box' });
    let done = false;
    const close = (apply: boolean) => {
      if (done) return;
      done = true;
      const v = parseValue(inp.value);
      inp.remove();
      if (apply && v !== undefined) this.setValue(axis, index, v);
      canvas.focus();
    };
    inp.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); close(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); close(false); }
    });
    inp.addEventListener('blur', () => close(false));
    inp.addEventListener('mousedown', ev => ev.stopPropagation());
    doc.body.append(inp);
    inp.focus(); inp.select();
  }

  /** Knöpfe für Grenz-, Warn- und Alarmlinie (Messansichten mit laufenden Werten) */
  limitBar(): TemplateResult {
    const b = (role: LimitRole, label: string, title: string) => html`<button class=${`has-icon${this.tool === role ? ' on' : ''}`} title=${`${label}: ${title}`} aria-label=${`${label}: ${title}`} @click=${() => this.choose(role)}>${toolIcon(label)}${label}</button>`;
    const how = 'ins Diagramm klicken, ziehen verschiebt, Doppelklick auf die Beschriftung setzt den Wert. Über dem Signal gesetzt: verletzt darüber, unter dem Signal: verletzt darunter (in der Tabelle umstellbar)';
    return html`${b('limit', 'Grenzlinie', `zählt, wie lange das Signal darüber und darunter liegt; ${how}`)}${b('warn', 'Warnlinie', `dazu gelber Hintergrund und Warnton; ${how}`)}${b('alarm', 'Alarmlinie', `dazu roter Hintergrund und Alarmton; ${how}`)}`;
  }

  /** Knöpfe: Gerade, Tangente, Wendepunkt, Löschen, Rückgängig, PNG, SVG. canvas: für den Wendepunkt (erstes Teilbild) */
  toolbar(cls: string, canvas: () => HTMLCanvasElement | undefined, save: (kind: 'png' | 'svg' | 'pdf') => void): TemplateResult {
    // Symbol und Text; wird die Leiste schmal, zeigt das CSS nur das Symbol (Container-Abfrage), der Tooltip nennt Name und Bedienung
    const b = (label: string, title: string, run: () => void, on = false, disabled = false) => {
      const icon = toolIcon(label);
      return html`<button class=${`${cls}${on ? ' on' : ''}${icon ? ' has-icon' : ''}`} title=${`${label}: ${title}`} aria-label=${`${label}: ${title}`} ?disabled=${disabled} @click=${run}>${icon}${label}</button>`;
    };
    const sel = this.selected && this.host.get()[this.selected.axis]?.[this.selected.index];
    return html`${b('Gerade', 'Gerade zeichnen: ziehen von Punkt zu Punkt, mit Umschalt waagerecht oder senkrecht; nur klicken: waagerecht', () => this.choose('line'), this.tool === 'line')}
      ${b('Waagrechte', 'Waagrechte Linie: in das Diagramm klicken (bei diesem y), ziehen verschiebt sie, mit Umschalt rastet sie auf einem Kurvenwert ein. Schnittpunkte mit den Kurven stehen mit Koordinaten im Bild (etwa 63 % → Zeitkonstante)', () => this.choose('hline'), this.tool === 'hline')}
      ${b('Senkrechte', 'Senkrechte Linie: in das Diagramm klicken (bei diesem t), ziehen verschiebt sie, mit Umschalt rastet sie auf einem Abtastwert ein. Die Werte der Kurven dort stehen im Bild', () => this.choose('vline'), this.tool === 'vline')}
      ${b('Tangente', 'Tangente an eine Kurve: auf die gewünschte Kurve klicken (bei mehreren die nächstgelegene; wechseln: Tab). Runder Griff = Berührpunkt (gleitet auf der Kurve, die Tangente hat dort die Steigung der Kurve); Leisten oben = Ränder des kleinen Ausgleichsfensters (blasses Band), über das die Steigung gegen Rauschen geglättet wird', () => this.choose('tangent'), this.tool === 'tangent')}
      ${b('Wendepunkt', sel?.kind === 'tangent' ? 'Gewählte Tangente an den Wendepunkt ihrer Kurve (Punkt größter Steigung) setzen, Fensterbreite bleibt' : 'Wendetangente legen (Punkt größter Steigung); bei mehreren Kurven danach die Kurve anklicken. Mit Waagerechten bei Anfangs- und Endwert ergeben die Schnittpunkte T_E und T_B', () => { const c = canvas(); if (c) this.inflection(c); }, this.tool === 'inflection')}
      ${b('Kurve ⇄', 'Gewählte Tangente auf die nächste Kurve setzen (Tab, zurück: Umschalt+Tab); Berührstelle und Fenster bleiben', () => { const c = canvas(); if (c) this.otherCurve(c); }, false, sel?.kind !== 'tangent')}
      ${b('Löschen', 'Gewählte Zeichnung löschen (Entf)', () => this.remove(), false, !sel)}
      ${b('↶', 'Rückgängig (Strg+Z)', () => this.undo(), false, !this.canUndo)}
      ${b('PNG', 'Als PNG-Bild speichern (mit Zeichnungen)', () => save('png'))}
      ${b('SVG', 'Als SVG-Grafik speichern (Vektorgrafik, z. B. für Berichte, mit Zeichnungen)', () => save('svg'))}
      ${b('PDF', 'Als PDF speichern (Vektorgrafik, z. B. für LaTeX, mit Zeichnungen)', () => save('pdf'))}`;
  }
}
