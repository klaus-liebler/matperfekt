// Diagramme aus Skripten und Befehlen. Steht neben dem Skript und im Panel unten.
// „Messen“ legt in jedes Teilbild zwei Messlinien zum Ziehen; darunter stehen die Werte an den Linien und die
// Statistik über den Bereich dazwischen (dieselbe Tabelle wie im Scope-Fenster).
import { LitElement, html, nothing } from 'lit';
import { customElement, queryAll } from 'lit/decorators.js';
import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
import { scripts } from '../script/engine';
import type { Axes, Figure } from '../script/host';
import { measureTable } from '../ui/measure-table';
import { drawPlot, type Plotted } from '../ui/scope';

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

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.unsubscribe = scripts.subscribe(() => this.requestUpdate()); this.ro.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); this.ro.disconnect(); }
  protected updated() { this.draw(); }

  private draw() {
    this.figEls?.forEach((el, i) => el.querySelectorAll('canvas').forEach((c, k) => {
      const a = scripts.figures[i]?.axes[k];
      if (!a) return;
      const p = drawPlot(c, a.series, { title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale, cursors: this.cursors.get(a),
        lines: a.lines, bands: a.bands, fills: a.fills, points: a.points, handles: a.handles, equal: a.equal });
      if (p) this.plotted.set(a, p);
    }));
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

  /** Zieht die nähere Messlinie im Teilbild a. */
  private grab(e: MouseEvent, a: Axes) {
    const c = this.cursors.get(a), p = this.plotted.get(a), canvas = e.currentTarget as HTMLCanvasElement;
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
    return html`${scripts.figures.length ? nothing : html`<p class="hint">Diagramme aus Skripten und Befehlen erscheinen hier.</p>`}${scripts.figures.map(f => html`
      <div class="sa-fig" style=${`grid-template-rows: ${f.title ? 'auto ' : ''}repeat(${f.rows}, minmax(0, 1fr)); grid-template-columns: repeat(${f.cols}, minmax(0, 1fr)); height: ${(f.title ? 24 : 0) + Math.max(260, Math.min(4, f.rows) * 210)}px`}>
        ${f.title ? html`<h4 style="grid-column: 1 / -1">${f.title}</h4>` : nothing}
        ${f.axes.map(a => html`<canvas class=${this.measuring.has(f) ? 'measure' : ''} style=${`grid-row: ${a.row + 1 + (f.title ? 1 : 0)} / span ${a.rowSpan}; grid-column: ${a.col + 1} / span ${a.colSpan}`}
          @mousedown=${(e: MouseEvent) => this.grab(e, a)}></canvas>`)}
        <button class=${`sa-fig-tool${this.measuring.has(f) ? ' on' : ''}`} title="Zwei Messlinien zum Ziehen, mit Werten und Statistik dazwischen" @click=${() => this.measure(f)}>Messen</button>
      </div>${this.renderMeasure(f)}`)}`;
  }
}
