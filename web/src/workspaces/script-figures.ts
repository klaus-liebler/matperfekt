// Diagramme aus Skripten und Befehlen. Steht neben dem Skript und im Panel unten.
// „Messen“ legt in jedes Teilbild zwei Messlinien zum Ziehen; darunter stehen die Werte an den Linien und die
// Statistik über den Bereich dazwischen (dieselbe Tabelle wie im Scope-Fenster).
// Zeichnen (ui/draw-tools.ts): Geraden und Tangenten mit Schnittpunkten, je Diagramm gemerkt (auch über einen neuen Lauf,
// solange Nummer und Titel gleich bleiben); PNG und SVG mit den Zeichnungen.
// Skripte mit Interact bekommen darüber ihre Bedienelemente und Messwerte; Griffe (Handle) lassen sich ziehen.
import { LitElement, html, nothing } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { customElement, queryAll } from 'lit/decorators.js';
import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
import { scripts } from '../script/engine';
import type { Axes, Figure } from '../script/host';
import { measureTable } from '../ui/measure-table';
import { drawPlot, type Plotted } from '../ui/scope';
import { axesOptions, paintFigure, seriesOf } from '../ui/figure-render';
import { DrawTools } from '../ui/draw-tools';
import { paintDrawings, type Drawing } from '../ui/drawings';
import { saveImage } from '../ui/export-image';
import type { ControlState } from '../tutorial/experiment';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** K_P → K mit tiefgestelltem P (wie in den Tutorials) */
const label = (s: string) => unsafeHTML(esc(s).replace(/([A-Za-zΔωφα])_([A-Za-z0-9∞%Σ]+)/g, '<i>$1</i><sub>$2</sub>'));
/** Zahl mit Dezimalkomma */
const number = (v: number, digits: number) => (Number.isFinite(v) ? v.toFixed(Math.max(0, digits)) : '—').replace('.', ',');

/** Beschriftung der x-Achse nach Zeit in Sekunden? Dann zeigt die Tabelle auch 1/Δt. */
const isTime = (xlabel: string) => /^\s*(t|zeit|time)\b|\(s\)|\bin s\b|\[s\]/i.test(xlabel);

@customElement('script-figures')
export class ScriptFigures extends LitElement {
  @queryAll('.sa-fig') private figEls!: NodeListOf<HTMLElement>;
  private unsubscribe?: () => void;
  private ro = new ResizeObserver(() => this.draw());
  /** Neue Diagramme (neuer Lauf) sind neue Objekte: Messlinien fangen dann von vorn an */
  private measuring = new WeakSet<Figure>();
  private cursors = new WeakMap<Axes, [number, number]>();
  private plotted = new WeakMap<Axes, Plotted>();
  /** Zeichnungen je Diagramm (Nummer und Titel), je Teilbild */
  private drawings = new Map<string, Drawing[][]>();
  private tools = new WeakMap<Figure, DrawTools>();
  private key(f: Figure) { return `${scripts.figures.indexOf(f)}|${f.title}`; }
  /** Werkzeuge des Diagramms f */
  toolsOf(f: Figure): DrawTools {
    let t = this.tools.get(f);
    if (!t) {
      t = new DrawTools({
        axes: canvas => {
          const a = f.axes[Number(canvas.dataset.axis)], p = a && this.plotted.get(a);
          return p ? [{ index: Number(canvas.dataset.axis), plotted: p, curves: seriesOf(a), guides: a.lines }] : [];
        },
        get: () => this.drawings.get(this.key(f)) ?? [],
        set: d => { this.drawings.set(this.key(f), d); this.requestUpdate(); },
        redraw: () => { this.draw(); this.requestUpdate(); },
      });
      this.tools.set(f, t);
    }
    return t;
  }

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.unsubscribe = scripts.subscribe(() => this.requestUpdate()); this.ro.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); this.ro.disconnect(); }
  protected updated() { this.draw(); }

  private draw() {
    this.figEls?.forEach((el, i) => el.querySelectorAll('canvas').forEach((c, k) => {
      const a = scripts.figures[i]?.axes[k];
      if (!a) return;
      const p = drawPlot(c, seriesOf(a), axesOptions(a, { cursors: this.cursors.get(a) }));
      if (p) { this.plotted.set(a, p); this.toolsOf(scripts.figures[i]).paint(c.getContext('2d')!, k, p, seriesOf(a), { guides: a.lines, xUnit: isTime(a.xlabel) ? ' s' : '' }); }
    }));
  }

  /** Figure als Datei: Größe wie auf dem Bildschirm, mit Zeichnungen (ohne Griffe), PNG in doppelter Pixeldichte */
  private save(f: Figure, kind: 'png' | 'svg', el: HTMLElement) {
    const canvases = [...el.querySelectorAll('canvas')], width = el.getBoundingClientRect().width;
    const cell = canvases.length ? canvases[0].clientHeight / (f.axes[0]?.rowSpan ?? 1) : 300;
    const d = this.drawings.get(this.key(f)) ?? [];
    return saveImage(kind, f.title || f.axes[0]?.title || '', width, (f.title ? 24 : 0) + cell * f.rows,
      g => paintFigure(g, f, width, cell, (k, p, a) => paintDrawings(g, p, d[k] ?? [], seriesOf(a), { guides: a.lines, xUnit: isTime(a.xlabel) ? ' s' : '' })));
  }

  /** Messlinien an oder aus; neu gesetzt bei einem und zwei Dritteln des sichtbaren Bereichs (bei log. Achse geometrisch) */
  private measure(f: Figure) {
    if (this.measuring.has(f)) { this.measuring.delete(f); f.axes.forEach(a => this.cursors.delete(a)); }
    else {
      this.measuring.add(f);
      for (const a of f.axes) {
        const p = this.plotted.get(a);
        if (!p) continue;
        const [lo, hi] = p.xlim, at = (q: number) => (p.log ? lo * (hi / lo) ** q : lo + (hi - lo) * q);
        this.cursors.set(a, [at(1 / 3), at(2 / 3)]);
      }
    }
    this.requestUpdate();
  }

  /** Zieht einen Griff (Interact) oder die nähere Messlinie im Teilbild a. */
  private grab(e: MouseEvent, a: Axes) {
    const c = this.cursors.get(a), p = this.plotted.get(a), canvas = e.currentTarget as HTMLCanvasElement;
    if (p && !e.button && a.handles?.length && this.drag(e, a, p, canvas)) return;
    const f = scripts.figures.find(x => x.axes.includes(a));
    if (f && this.toolsOf(f).down(e, canvas)) return;
    if (!c || !p || e.button) return;
    e.preventDefault();
    const at = (ev: MouseEvent) => p.x(ev.clientX - canvas.getBoundingClientRect().left), scale = (v: number) => (p.log ? Math.log10(v) : v);
    const i = Math.abs(scale(at(e)) - scale(c[0])) <= Math.abs(scale(at(e)) - scale(c[1])) ? 0 : 1;
    const set = (ev: MouseEvent) => { const n = [...this.cursors.get(a)!] as [number, number]; n[i] = at(ev); this.cursors.set(a, n); this.requestUpdate(); };
    set(e);
    const w = canvas.ownerDocument.defaultView!, up = () => { w.removeEventListener('mousemove', set); w.removeEventListener('mouseup', up); };
    w.addEventListener('mousemove', set);
    w.addEventListener('mouseup', up);
  }

  /** Griff in der Nähe des Mauszeigers ziehen; true: es gab einen */
  private drag(e: MouseEvent, a: Axes, p: Plotted, canvas: HTMLCanvasElement): boolean {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = (a.handles ?? []).map(h => ({ h, d: Math.hypot(p.px(h.x) - mx, p.py(h.y) - my) })).sort((x, y) => x.d - y.d)[0];
    if (!hit || hit.d > 16) return false;
    e.preventDefault();
    const w = canvas.ownerDocument.defaultView!;
    const move = (ev: MouseEvent) => {
      const rr = canvas.getBoundingClientRect();
      hit.h.x = p.x(ev.clientX - rr.left);
      hit.h.y = p.y(ev.clientY - rr.top);
      scripts.ui.set(hit.h.id, [hit.h.x, hit.h.y]);
      this.draw();
    };
    const up = () => { w.removeEventListener('mousemove', move); w.removeEventListener('mouseup', up); };
    w.addEventListener('mousemove', move);
    w.addEventListener('mouseup', up);
    return true;
  }

  private renderControl(c: ControlState) {
    if (c.kind === 'slider') {
      const pos = (v: number) => Math.round(1000 * (c.log ? Math.log(v / c.min) / Math.log(c.max / c.min) : (v - c.min) / (c.max - c.min)));
      const set = (v: number) => {
        if (!Number.isFinite(v)) return this.requestUpdate();
        v = Math.min(c.max, Math.max(c.min, Number(v.toFixed(c.digits))));
        scripts.ui.set(c.name, v);
        this.requestUpdate();
      };
      return html`<label class="sa-ui-control"><span>${label(c.name)}</span>
        <input type="range" min="0" max="1000" step="1" .value=${String(pos(c.value))} ?disabled=${!c.enabled}
          @input=${(e: Event) => { const a = Number((e.target as HTMLInputElement).value) / 1000; set(c.log ? c.min * (c.max / c.min) ** a : c.min + a * (c.max - c.min)); }}>
        <span class="sa-ui-field"><input type="text" inputmode="decimal" aria-label=${`${c.name}, Zahlenwert`} .value=${number(c.value, c.digits)} ?disabled=${!c.enabled}
          @focus=${(e: Event) => (e.target as HTMLInputElement).select()}
          @change=${(e: Event) => set(parseFloat((e.target as HTMLInputElement).value.replace(',', '.')))}>${c.unit ? html`<span>${c.unit}</span>` : nothing}</span></label>`;
    }
    if (c.kind === 'choice') return html`<label class="sa-ui-control sa-ui-choice"><span>${label(c.name)}</span>
      <select ?disabled=${!c.enabled} @change=${(e: Event) => { scripts.ui.set(c.name, (e.target as HTMLSelectElement).value); this.requestUpdate(); }}>
        ${c.options.map(o => html`<option ?selected=${o === c.value}>${o}</option>`)}</select></label>`;
    if (c.kind === 'toggle') return html`<label class="sa-ui-control sa-ui-toggle"><input type="checkbox" .checked=${c.value} ?disabled=${!c.enabled}
      @change=${(e: Event) => { scripts.ui.set(c.name, (e.target as HTMLInputElement).checked); this.requestUpdate(); }}> <span>${label(c.name)}</span></label>`;
    return nothing;
  }

  private renderUi() {
    const ui = scripts.ui;
    if (!ui.visible) return nothing;
    const buttons = ui.controls.filter(c => c.kind === 'button');
    return html`<div class="sa-ui">
      ${ui.controls.map(c => this.renderControl(c))}
      ${buttons.length ? html`<div class="sa-ui-buttons">${buttons.map(b => html`<button type="button" ?disabled=${!b.enabled || scripts.busy} @click=${() => ui.press(b.name)}>${label(b.name)}</button>`)}</div>` : nothing}
      ${ui.readouts.length ? html`<dl class="sa-ui-values">${ui.readouts.map(r => html`<div><dt>${label(r.name)}</dt><dd class=${r.ok === undefined ? '' : r.ok ? 'ok' : 'bad'}>${label(r.text)}</dd></div>`)}</dl>` : nothing}
    </div>`;
  }

  private renderMeasure(f: Figure) {
    if (!this.measuring.has(f)) return nothing;
    return html`<div class="sa-fig-measure">${f.axes.map((a, k) => {
      const c = this.cursors.get(a);
      if (!c || !a.series.length) return nothing;
      const series = a.series.map((s, j) => ({ label: s.label || `Linie ${j + 1}`, x: s.x, y: s.y, color: SERIES[j % SERIES.length] }));
      return html`${f.axes.length > 1 ? html`<h5>${a.title || `Teilbild ${k + 1}`}</h5>` : nothing}
        ${measureTable(series, c, { time: isTime(a.xlabel), xlabel: isTime(a.xlabel) ? undefined : a.xlabel || undefined, log: a.xscale === 'log', unit: isTime(a.xlabel) ? ' s' : '' })}`;
    })}</div>`;
  }

  render() {
    return html`${this.renderUi()}${scripts.figures.length || scripts.ui.visible ? nothing : html`<p class="hint">Diagramme aus Skripten und Befehlen erscheinen hier.</p>`}${scripts.figures.map(f => html`
      <div class="sa-fig-tools">
          <button class=${`sa-fig-tool${this.measuring.has(f) ? ' on' : ''}`} title="Zwei Messlinien zum Ziehen, mit Werten und Statistik dazwischen" @click=${() => this.measure(f)}>Messen</button>
          ${this.toolsOf(f).toolbar('sa-fig-tool', () => this.figEls[scripts.figures.indexOf(f)]?.querySelector('canvas') ?? undefined,
            kind => this.save(f, kind, this.figEls[scripts.figures.indexOf(f)]))}
        </div>
      <div class="sa-fig" style=${`grid-template-rows: ${f.title ? 'auto ' : ''}repeat(${f.rows}, minmax(0, 1fr)); grid-template-columns: repeat(${f.cols}, minmax(0, 1fr)); height: ${(f.title ? 24 : 0) + Math.max(260, Math.min(4, f.rows) * 210)}px`}>
        ${f.title ? html`<h4 style="grid-column: 1 / -1">${f.title}</h4>` : nothing}
        ${f.axes.map((a, k) => html`<canvas tabindex="0" data-axis=${k} class=${this.measuring.has(f) ? 'measure' : ''} style=${`grid-row: ${a.row + 1 + (f.title ? 1 : 0)} / span ${a.rowSpan}; grid-column: ${a.col + 1} / span ${a.colSpan}`}
          @mousedown=${(e: MouseEvent) => this.grab(e, a)} @keydown=${(e: KeyboardEvent) => { if (this.toolsOf(f).key(e)) { e.preventDefault(); e.stopPropagation(); } }}></canvas>`)}
      </div>${this.renderMeasure(f)}`)}`;
  }
}
