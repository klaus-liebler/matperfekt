// Tutorial-Ansicht wie das Regelungstechnik-Labor: links die Kapitel und Versuche, daneben die Erklärspalte,
// rechts der Experimentierbereich (Flächen, Diagramme, Linienschreiber, Messwerte, Bedienelemente).
// Ohne Ribbon und Projekt: läuft allein, z. B. mit ?openAndShow=tutorials/regelungstechnik.json (main.ts).
import './tutorial.css';
import { SceneView } from '../anim/scene';
import { DiagramEditor } from '../ui/diagram';
import { drawPlot, type Plotted } from '../ui/scope';
import type { Axes, Figure } from '../script/host';
import type { Model } from '../engine/model';
import { Experiment, type ControlState, type StripState } from './experiment';
import { allExperiments, type Tutorial, type TutorialExperiment } from './tutorial';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** K_PR → K mit tiefgestelltem PR (wie in rt_labor) */
export const indices = (s: string) => esc(s).replace(/([A-Za-zΔωφα])_([A-Za-z0-9∞%Σ]+)/g, '<i>$1</i><sub>$2</sub>');
/** Zahl mit Dezimalkomma */
const number = (v: number, digits: number) => (Number.isFinite(v) ? v.toFixed(Math.max(0, digits)) : '—').replace('.', ',').replace('-', '−');
const neu = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export class TutorialApp {
  readonly el = neu('div', 'tut');
  private nav = neu('nav', 'tut-nav');
  private page = neu('main', 'tut-page');
  private text = neu('section', 'tut-text');
  private stage = neu('section', 'tut-stage');
  private area = neu('div', 'tut-area');
  private values = neu('dl', 'tut-values');
  private panel = neu('div', 'tut-panel');
  private message = neu('div', 'tut-message');
  private exp = new Experiment();
  private current?: TutorialExperiment;
  private scenes = new Map<number, SceneView>();
  /** Show(m): ein Blockschaltbild je Versuch, nur zum Ansehen (Maus und Tasten erreichen es nicht) */
  private diagram?: { svg: SVGSVGElement; editor: DiagramEditor; version: number };
  private plotted = new Map<HTMLCanvasElement, { axes: Axes; plot?: Plotted }>();
  private stripCanvases = new Map<number, HTMLCanvasElement>();
  private frame = 0;
  private dirty = true;
  private layoutKey = '';
  private panelKey = '';
  private resize = new ResizeObserver(() => { this.dirty = true; this.redrawFigures(); });

  constructor(readonly tutorial: Tutorial) {
    const list = allExperiments(tutorial);
    this.nav.innerHTML = `<header><button type="button" class="tut-menu" aria-expanded="false">Inhalt</button><strong>${esc(tutorial.title)}</strong></header>
      <ol class="tut-toc">${tutorial.chapters.map(c => `<li><details name="kapitel"><summary>${esc(c.title)}</summary><ul>${
        c.experiments.map(x => `<li><a href="#${x.id}">${esc(x.title)}</a></li>`).join('')}</ul></details></li>`).join('')}</ol>
      <footer><button type="button" data-go="-1">Zurück</button><button type="button" data-go="1">Weiter</button>
      <button type="button" class="tut-only" aria-pressed="false">Nur Versuch</button></footer>`;
    const menu = this.nav.querySelector('.tut-menu')!;
    menu.addEventListener('click', () => this.fold(!this.nav.classList.contains('open')));
    this.nav.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => b.addEventListener('click', () => {
      const i = list.findIndex(x => x.id === this.current?.id) + Number(b.dataset.go);
      if (list[i]) location.hash = list[i].id;
    }));
    const only = this.nav.querySelector('.tut-only')!;
    only.addEventListener('click', () => only.setAttribute('aria-pressed', String(this.el.classList.toggle('tut-no-text'))));
    this.stage.append(this.message, this.area, this.values, this.panel);
    this.page.append(this.text, this.stage);
    this.el.append(this.nav, this.page);
    this.resize.observe(this.area);
    this.exp.subscribe(() => this.sync());
    this.exp.onFrame = () => { this.dirty = true; };
    this.exp.onOpen = id => { if (allExperiments(this.tutorial).some(x => x.id === id)) location.hash = id; };
    window.addEventListener('hashchange', () => this.show());
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.loop()));
  }

  private fold(open: boolean) { this.nav.classList.toggle('open', open); this.nav.querySelector('.tut-menu')!.setAttribute('aria-expanded', String(open)); }

  /** Zeigt den Versuch aus dem Hash (#boot), sonst den ersten */
  show() {
    const list = allExperiments(this.tutorial), x = list.find(e => e.id === decodeURIComponent(location.hash.slice(1))) ?? list[0];
    if (x === this.current) return;
    this.current = x;
    document.title = `${x.title} – ${this.tutorial.title}`;
    this.text.innerHTML = `<h1>${esc(x.title)}</h1>${x.text}${x.tasks.length ? `<div class="tut-tasks"><h2>Ausprobieren</h2><ol>${x.tasks.map(a => `<li>${a}</li>`).join('')}</ol></div>` : ''}`;
    for (const a of this.nav.querySelectorAll('a')) {
      const here = a.hash === `#${x.id}`;
      if (here) { a.setAttribute('aria-current', 'page'); a.closest('details')!.open = true; a.scrollIntoView({ block: 'nearest' }); }
      else a.removeAttribute('aria-current');
    }
    const i = list.indexOf(x);
    this.nav.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => { b.disabled = !list[i + Number(b.dataset.go)]; });
    this.fold(false);
    this.scenes.clear();
    this.layoutKey = this.panelKey = '';
    this.exp.start(x.script);
    this.loop();
  }

  /** Zustand des Versuchs in die Seite übernehmen; der Aufbau ändert sich nur bei neuen Elementen */
  private sync() {
    const e = this.exp;
    const msg = e.error ? `<strong>Fehler im Versuch:</strong> ${esc(e.error)}` : e.loading ? `${esc(e.loading.label)}${e.loading.progress ? ` (${esc(e.loading.progress)})` : ''}` : e.running ? esc(e.status || 'Versuch wird vorbereitet …') : '';
    this.message.innerHTML = msg;
    this.message.className = `tut-message${e.error ? ' error' : ''}`;
    this.message.hidden = !msg;
    this.layout();
    this.values.innerHTML = e.readouts.map(r => `<div><dt>${indices(r.name)}</dt><dd class="${r.ok === undefined ? '' : r.ok ? 'ok' : 'bad'}">${indices(r.text)}</dd></div>`).join('');
    this.renderPanel();
    this.dirty = true;
    this.redrawFigures();
  }

  /** Flächen, Linienschreiber und Diagramme in der Reihenfolge des Skripts */
  private layout() {
    const e = this.exp, key = JSON.stringify(e.items.map(i => (i.kind === 'scene' ? `s${i.id}:${i.weight}` : i.kind === 'strip' ? `p${i.id}` : i.kind === 'model' ? 'm' : `f${e.figures.map(f => `${f.rows}x${f.cols}:${f.axes.length}`).join()}`)));
    this.showModel();
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.area.replaceChildren();
    this.plotted.clear();
    this.stripCanvases.clear();
    for (const item of e.items) {
      if (item.kind === 'scene') {
        const box = neu('div', 'tut-scene'), c = neu('canvas');
        box.style.flexGrow = String(item.weight);
        box.append(c);
        this.area.append(box);
        let v = this.scenes.get(item.id);
        if (!v || v.scene !== item.scene) {
          try { v = new SceneView(c, item.scene); }
          catch (err) { e.error = (err as Error).message; continue; }
          this.scenes.set(item.id, v);
        } else {
          // Neues Canvas, gleiche Fläche: Zustand (Spuren) behalten
          const old = v;
          v = new SceneView(c, item.scene);
          v.step(old.values as Record<string, number>);
          this.scenes.set(item.id, v);
        }
        v.onClick = (a, id) => this.click(a, id);
      } else if (item.kind === 'model') {
        const box = neu('div', 'tut-model');
        box.append(this.modelView(item.model).svg);
        this.area.append(box);
        this.showModel();
      } else if (item.kind === 'strip') {
        const box = neu('div', 'tut-plot'), c = neu('canvas');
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
    const item = this.exp.items.find(i => i.kind === 'model');
    if (!item || item.kind !== 'model') return;
    const d = this.modelView(item.model);
    if (d.version === item.version) return;
    d.version = item.version;
    d.editor.open(structuredClone(item.model));
    requestAnimationFrame(() => d.editor.fit());
  }

  private figureBox(f: Figure) {
    const box = neu('div', 'tut-figure');
    box.style.gridTemplateRows = `repeat(${f.rows}, minmax(0, 1fr))`;
    box.style.gridTemplateColumns = `repeat(${f.cols}, minmax(0, 1fr))`;
    box.style.flexGrow = String(Math.max(1, f.rows));
    f.axes.forEach((a, k) => {
      const cell = neu('div', 'tut-cell'), c = neu('canvas');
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
        this.exp.set(hit.h.id, [hit.h.x, hit.h.y]);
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
    entry.plot = drawPlot(c, a.series, { title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale,
      lines: a.lines, bands: a.bands, fills: a.fills, points: a.points, handles: a.handles, equal: a.equal }) ?? entry.plot;
  }

  private redrawFigures() {
    // Neue Diagramme (neue Achsen-Objekte nach jedem Neuberechnen) in die vorhandenen Canvas übernehmen
    const axes = this.exp.figures.flatMap(f => f.axes);
    let k = 0;
    for (const [c, entry] of this.plotted) { const a = axes[k++]; if (a) entry.axes = a; this.drawAxes(c); }
  }

  private drawStrip(c: HTMLCanvasElement, s: StripState) {
    const end = Math.max(s.t.at(-1) ?? 0, s.window);
    drawPlot(c, s.names.map((name, k) => ({ x: s.t, y: s.v[k], label: name, color: s.colors[k] || undefined, style: s.styles[k] || undefined })), {
      title: s.title, xlabel: s.xlabel, xlim: [end - s.window, end], ylim: s.ylim, bands: s.bands });
  }

  private renderPanel() {
    const e = this.exp, key = JSON.stringify(e.controls.map(c => [c.kind, c.name, c.enabled, 'options' in c ? c.options : 0, c.kind === 'slider' ? [c.min, c.max, c.unit, c.log] : 0]));
    if (key !== this.panelKey) {
      this.panelKey = key;
      this.panel.replaceChildren();
      let buttons: HTMLElement | undefined;
      for (const c of e.controls) {
        if (c.kind === 'handle') continue;
        if (c.kind === 'button') {
          if (!buttons) { buttons = neu('div', 'tut-control tut-buttons'); this.panel.append(buttons); }
          const b = neu('button', '', indices(c.name));
          b.type = 'button';
          b.disabled = !c.enabled;
          b.addEventListener('click', () => this.exp.press(c.name));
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
    const id = `tc-${Math.random().toString(36).slice(2, 8)}`;
    if (c.kind === 'slider') {
      const el = neu('div', 'tut-control', `<label for="${id}">${indices(c.name)}</label><input type="range" id="${id}" min="0" max="1000" step="1">
        <span class="tut-field"><input type="text" inputmode="decimal"><span>${esc(c.unit)}</span></span>`);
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
        this.exp.set(c.name, v);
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
      const el = neu('div', 'tut-control tut-choice', `<label for="${id}">${indices(c.name)}</label><select id="${id}">${c.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>`);
      const s = el.querySelector('select')!;
      s.value = c.value;
      s.disabled = !c.enabled;
      s.addEventListener('change', () => this.exp.set(c.name, s.value));
      el.dataset.name = c.name;
      Object.assign(el, { update: (n: ControlState) => { if (n.kind === 'choice' && document.activeElement !== s) s.value = n.value; } });
      return el;
    }
    const el = neu('label', 'tut-control tut-toggle', `<input type="checkbox"> <span>${indices(c.name)}</span>`);
    const box = el.querySelector('input')!;
    box.checked = c.kind === 'toggle' && c.value;
    box.disabled = !c.enabled;
    box.addEventListener('change', () => this.exp.set(c.name, box.checked));
    el.dataset.name = c.name;
    Object.assign(el, { update: (n: ControlState) => { if (n.kind === 'toggle') box.checked = n.value; } });
    return el;
  }

  /** Klick auf ein Objekt einer Fläche: Erklärung zeigen und/oder Signale setzen */
  private click(a: { text?: string; set?: Record<string, unknown> }, id?: string) {
    if (a.text) {
      let tip = this.stage.querySelector<HTMLElement>('.tut-tip');
      if (!tip) { tip = neu('div', 'tut-tip'); this.stage.prepend(tip); }
      tip.innerHTML = a.text;
    }
    if (a.set) for (const [k, v] of Object.entries(a.set)) this.exp.set(k, v);
    if (id) this.exp.click(id);
  }

  /** Bildtakt: Takt an den Versuch, Flächen und Linienschreiber zeichnen */
  private loop() {
    if (this.frame) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      this.exp.tick(dt);
      if (this.dirty) {
        this.dirty = false;
        for (const [id, v] of this.scenes) {
          if (this.exp.sceneResets.delete(id)) v.reset();
          v.step(this.exp.signals);
          v.draw();
        }
        for (const [id, c] of this.stripCanvases) { const s = this.exp.strips.get(id); if (s) this.drawStrip(c, s); }
      }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private stop() { cancelAnimationFrame(this.frame); this.frame = 0; }

  /** Für Tests: Zustand des laufenden Versuchs */
  get experiment() { return this.exp; }
}
