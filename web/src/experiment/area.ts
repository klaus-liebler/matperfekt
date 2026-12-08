// Versuchsbereich: Animationsflächen, Blockschaltbild (Show), Linienschreiber und Diagramme in der Reihenfolge des
// Skripts, darunter Messwerte und Bedienelemente. Zeigt eine ExperimentSession (session.ts) und gibt ihr den Takt für
// Live. Genutzt von der Tutorial-Ansicht (ganze Seite) und vom Skript-Editor neben dem Skript (dort ohne Diagramme,
// die zeichnet script-figures.ts mit seinen Werkzeugen).
import './experiment.css';
import { SceneView } from '../anim/scene';
import { DiagramEditor } from '../ui/diagram';
import { drawPlot, type Plotted } from '../ui/scope';
import { axesOptions, seriesOf } from '../ui/figure-render';
import type { Axes, Figure } from '../script/host';
import type { Model } from '../engine/model';
import type { ControlState, ExperimentSession, StripState } from './session';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** K_PR → K mit tiefgestelltem PR (wie in rt_labor) */
export const indices = (s: string) => esc(s).replace(/([A-Za-zΔωφα])_([A-Za-z0-9∞%Σ]+)/g, '<i>$1</i><sub>$2</sub>');
/** Zahl mit Dezimalkomma */
const number = (v: number, digits: number) => (Number.isFinite(v) ? v.toFixed(Math.max(0, digits)) : '—').replace('.', ',').replace('-', '−');
const neu = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export interface AreaOptions {
  /** Diagramme selbst zeichnen (Tutorial); im Skript-Editor zeichnet sie script-figures.ts */
  figures: boolean;
  /** schmal neben dem Skript: kleinere Schrift, Bedienelemente einspaltig */
  compact?: boolean;
}

export class ExperimentArea {
  readonly el = neu('div', 'exp');
  private area = neu('div', 'exp-area');
  private values = neu('dl', 'exp-values');
  private panel = neu('div', 'exp-panel');
  private scenes = new Map<number, SceneView>();
  /** Wie oft eine Fläche schon zurückgesetzt wurde (Scene.Reset) */
  private resets = new Map<number, number>();
  /** Show(m): ein Blockschaltbild je Versuch, nur zum Ansehen (Maus und Tasten erreichen es nicht) */
  private diagram?: { svg: SVGSVGElement; editor: DiagramEditor; version: number };
  private plotted = new Map<HTMLCanvasElement, { axes: Axes; plot?: Plotted }>();
  private stripCanvases = new Map<number, HTMLCanvasElement>();
  private frame = 0;
  private dirty = true;
  private layoutKey = '';
  private panelKey = '';
  private resize = new ResizeObserver(() => { this.dirty = true; this.redrawFigures(); });
  private off: (() => void)[] = [];

  constructor(readonly session: ExperimentSession, private readonly opts: AreaOptions) {
    if (opts.compact) this.el.classList.add('compact');
    this.el.append(this.area, this.values, this.panel);
    this.resize.observe(this.area);
    this.off.push(session.subscribe(() => this.sync()), session.onFrame(() => { this.dirty = true; }));
    this.sync();
  }

  /** Ansicht abbauen (Skript-Editor: Element entfernt) */
  dispose() { this.stop(); this.resize.disconnect(); for (const f of this.off) f(); this.off = []; }

  /** Neuer Versuch: Flächen und Aufbau vergessen */
  clear() { this.scenes.clear(); this.resets.clear(); this.layoutKey = this.panelKey = ''; }

  /** Zustand der Sitzung in die Seite übernehmen; der Aufbau ändert sich nur bei neuen Elementen */
  sync() {
    const e = this.session;
    this.el.hidden = !this.opts.figures && !e.visible;
    this.layout();
    this.values.innerHTML = e.readouts.map(r => `<div><dt>${indices(r.name)}</dt><dd class="${r.ok === undefined ? '' : r.ok ? 'ok' : 'bad'}">${indices(r.text)}</dd></div>`).join('');
    this.renderPanel();
    this.dirty = true;
    this.redrawFigures();
    if (e.live || this.scenes.size || this.stripCanvases.size) this.loop();
  }

  /** Flächen, Linienschreiber und Diagramme in der Reihenfolge des Skripts */
  private layout() {
    const e = this.session, items = this.opts.figures ? e.items : e.items.filter(i => i.kind !== 'figures');
    const key = JSON.stringify(items.map(i => (i.kind === 'scene' ? `s${i.id}:${i.weight}` : i.kind === 'strip' ? `p${i.id}` : i.kind === 'model' ? 'm' : `f${e.figures.map(f => `${f.rows}x${f.cols}:${f.axes.length}`).join()}`)));
    this.showModel();
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.area.replaceChildren();
    this.area.hidden = !items.length && !!this.opts.compact;
    this.plotted.clear();
    this.stripCanvases.clear();
    for (const item of items) {
      if (item.kind === 'scene') {
        const box = neu('div', 'exp-scene'), c = neu('canvas');
        box.style.flexGrow = String(item.weight);
        box.append(c);
        this.area.append(box);
        let v = this.scenes.get(item.id);
        if (!v || v.scene !== item.scene) {
          try { v = new SceneView(c, item.scene); }
          catch (err) { e.error = (err as Error).message; continue; }
          this.scenes.set(item.id, v);
          this.resets.set(item.id, e.sceneResets.get(item.id) ?? 0);
        } else {
          // Neues Canvas, gleiche Fläche: Zustand (Spuren) behalten
          const old = v;
          v = new SceneView(c, item.scene);
          v.step(old.values as Record<string, number>);
          this.scenes.set(item.id, v);
        }
        v.onClick = (a, id) => this.click(a, id);
      } else if (item.kind === 'model') {
        const box = neu('div', 'exp-model');
        box.append(this.modelView(item.model).svg);
        this.area.append(box);
        this.showModel();
      } else if (item.kind === 'strip') {
        const box = neu('div', 'exp-plot'), c = neu('canvas');
        box.append(c);
        this.area.append(box);
        this.stripCanvases.set(item.id, c);
      } else {
        for (const f of e.figures) this.area.append(this.figureBox(f));
      }
    }
  }

  private modelView(model: Model) {
    if (!this.diagram) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const editor = new DiagramEditor(svg, structuredClone(model));
      new ResizeObserver(() => editor.fit()).observe(svg);
      this.diagram = { svg, editor, version: -1 };
    }
    return this.diagram;
  }

  /** Neues Modell aus Show(): zeigen und einpassen (auch wenn sich nur Parameter geändert haben) */
  private showModel() {
    const item = this.session.items.find(i => i.kind === 'model');
    if (!item || item.kind !== 'model') return;
    const d = this.modelView(item.model);
    if (d.version === item.version) return;
    d.version = item.version;
    d.editor.open(structuredClone(item.model));
    requestAnimationFrame(() => d.editor.fit());
  }

  private figureBox(f: Figure) {
    const box = neu('div', 'exp-figure');
    box.style.gridTemplateRows = `repeat(${f.rows}, minmax(0, 1fr))`;
    box.style.gridTemplateColumns = `repeat(${f.cols}, minmax(0, 1fr))`;
    box.style.flexGrow = String(Math.max(1, f.rows));
    f.axes.forEach((a, k) => {
      const cell = neu('div', 'exp-cell'), c = neu('canvas');
      cell.style.gridRow = `${a.row + 1} / span ${a.rowSpan}`;
      cell.style.gridColumn = `${a.col + 1} / span ${a.colSpan}`;
      cell.append(c);
      box.append(cell);
      c.dataset.axes = String(k);
      this.plotted.set(c, { axes: a });
      if (a.handles?.length) this.draggable(c);
    });
    return box;
  }

  /** Griffe in Diagrammen ziehen (Handle in Ui.cs); Maus, Stift und Finger */
  private draggable(c: HTMLCanvasElement) {
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', ev => {
      const entry = this.plotted.get(c), p = entry?.plot;
      if (!entry || !p) return;
      const r = c.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
      const hit = (entry.axes.handles ?? []).map(h => ({ h, d: Math.hypot(p.px(h.x) - mx, p.py(h.y) - my) })).sort((a, b) => a.d - b.d)[0];
      if (!hit || hit.d > 16) return;
      ev.preventDefault();
      c.setPointerCapture(ev.pointerId);
      const move = (e: PointerEvent) => {
        const rr = c.getBoundingClientRect();
        hit.h.x = p.x(e.clientX - rr.left);
        hit.h.y = p.y(e.clientY - rr.top);
        this.session.set(hit.h.id, [hit.h.x, hit.h.y]);
        this.drawAxes(c);
      };
      const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); };
      c.addEventListener('pointermove', move);
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
    });
  }

  private drawAxes(c: HTMLCanvasElement) {
    const entry = this.plotted.get(c);
    if (!entry) return;
    const a = entry.axes;
    entry.plot = drawPlot(c, seriesOf(a), axesOptions(a)) ?? entry.plot;
  }

  private redrawFigures() {
    // Neue Diagramme (neue Achsen-Objekte nach jedem Neuberechnen) in die vorhandenen Canvas übernehmen
    const axes = this.session.figures.flatMap(f => f.axes);
    let k = 0;
    for (const [c, entry] of this.plotted) { const a = axes[k++]; if (a) entry.axes = a; this.drawAxes(c); }
  }

  private drawStrip(c: HTMLCanvasElement, s: StripState) {
    const end = Math.max(s.t.at(-1) ?? 0, s.window);
    drawPlot(c, s.names.map((name, k) => ({ x: s.t, y: s.v[k], label: name, color: s.colors[k] || undefined, style: s.styles[k] || undefined })), {
      title: s.title, xlabel: s.xlabel, xlim: [end - s.window, end], ylim: s.ylim, bands: s.bands });
  }

  private renderPanel() {
    const e = this.session, key = JSON.stringify(e.controls.map(c => [c.kind, c.name, c.enabled, 'options' in c ? c.options : 0, c.kind === 'slider' ? [c.min, c.max, c.unit, c.log] : 0]));
    if (key !== this.panelKey) {
      this.panelKey = key;
      this.panel.replaceChildren();
      let buttons: HTMLElement | undefined;
      for (const c of e.controls) {
        if (c.kind === 'handle') continue;
        if (c.kind === 'button') {
          if (!buttons) { buttons = neu('div', 'exp-control exp-buttons'); this.panel.append(buttons); }
          const b = neu('button', '', indices(c.name));
          b.type = 'button';
          b.disabled = !c.enabled;
          b.addEventListener('click', () => this.session.press(c.name));
          buttons.append(b);
          continue;
        }
        this.panel.append(this.control(c));
      }
    }
    // Werte, die das Skript gesetzt hat
    for (const c of e.controls) {
      const el = this.panel.querySelector<HTMLElement>(`[data-name="${CSS.escape(c.name)}"]`);
      (el as unknown as { update?: (c: ControlState) => void })?.update?.(c);
    }
  }

  private control(c: ControlState): HTMLElement {
    const id = `ec-${Math.random().toString(36).slice(2, 8)}`;
    if (c.kind === 'slider') {
      const el = neu('div', 'exp-control', `<label for="${id}">${indices(c.name)}</label><input type="range" id="${id}" min="0" max="1000" step="1">
        <span class="exp-field"><input type="text" inputmode="decimal"><span>${esc(c.unit)}</span></span>`);
      const [range, field] = el.querySelectorAll('input');
      field.setAttribute('aria-label', `${c.name}, Zahlenwert`);
      const pos = (v: number) => (c.log ? Math.log(v / c.min) / Math.log(c.max / c.min) : (v - c.min) / (c.max - c.min));
      const show = (v: number) => {
        range.value = String(Math.round(pos(v) * 1000));
        if (document.activeElement !== field) field.value = number(v, c.digits).replace('−', '-');
        range.setAttribute('aria-valuetext', `${number(v, c.digits)} ${c.unit}`);
      };
      const set = (v: number) => {
        v = Math.min(c.max, Math.max(c.min, Number(v.toFixed(c.digits))));
        (c as { value: number }).value = v;
        show(v);
        this.session.set(c.name, v);
      };
      range.addEventListener('input', () => { const a = Number(range.value) / 1000; set(c.log ? c.min * (c.max / c.min) ** a : c.min + a * (c.max - c.min)); });
      field.addEventListener('change', () => { const v = parseFloat(field.value.replace(',', '.')); set(Number.isNaN(v) ? c.value : v); field.blur(); });
      field.addEventListener('focus', () => field.select());
      range.disabled = field.disabled = !c.enabled;
      el.classList.toggle('off', !c.enabled);
      el.dataset.name = c.name;
      Object.assign(el, { update: (n: ControlState) => { if (n.kind === 'slider') show(n.value); } });
      show(c.value);
      return el;
    }
    if (c.kind === 'choice') {
      const el = neu('div', 'exp-control exp-choice', `<label for="${id}">${indices(c.name)}</label><select id="${id}">${c.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>`);
      const s = el.querySelector('select')!;
      s.value = c.value;
      s.disabled = !c.enabled;
      s.addEventListener('change', () => this.session.set(c.name, s.value));
      el.dataset.name = c.name;
      Object.assign(el, { update: (n: ControlState) => { if (n.kind === 'choice' && document.activeElement !== s) s.value = n.value; } });
      return el;
    }
    const el = neu('label', 'exp-control exp-toggle', `<input type="checkbox"> <span>${indices(c.name)}</span>`);
    const box = el.querySelector('input')!;
    box.checked = c.kind === 'toggle' && c.value;
    box.disabled = !c.enabled;
    box.addEventListener('change', () => this.session.set(c.name, box.checked));
    el.dataset.name = c.name;
    Object.assign(el, { update: (n: ControlState) => { if (n.kind === 'toggle') box.checked = n.value; } });
    return el;
  }

  /** Klick auf ein Objekt einer Fläche: Erklärung zeigen und/oder Signale setzen */
  private click(a: { text?: string; set?: Record<string, unknown> }, id?: string) {
    if (a.text) {
      let tip = this.el.querySelector<HTMLElement>('.exp-tip');
      if (!tip) { tip = neu('div', 'exp-tip'); this.el.prepend(tip); }
      tip.innerHTML = a.text;
    }
    if (a.set) for (const [k, v] of Object.entries(a.set)) this.session.set(k, v);
    if (id) this.session.click(id);
  }

  /** Bildtakt: Takt an die Sitzung, Flächen und Linienschreiber zeichnen; endet, wenn die Ansicht nicht mehr im Dokument ist */
  loop() {
    if (this.frame) return;
    const step = (now: number) => {
      if (!this.el.isConnected) { this.frame = 0; return; }
      this.session.tick(now);
      if (this.dirty) {
        this.dirty = false;
        for (const [id, v] of this.scenes) {
          const n = this.session.sceneResets.get(id) ?? 0;
          if (n !== (this.resets.get(id) ?? 0)) { this.resets.set(id, n); v.reset(); }
          v.step(this.session.signals);
          v.draw();
        }
        for (const [id, c] of this.stripCanvases) { const s = this.session.strips.get(id); if (s) this.drawStrip(c, s); }
      }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  stop() { cancelAnimationFrame(this.frame); this.frame = 0; }
}
