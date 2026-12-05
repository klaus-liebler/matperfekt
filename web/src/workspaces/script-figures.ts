// Diagramme aus Skripten und Befehlen. Steht neben dem Skript und im Panel unten.
import { LitElement, html, nothing } from 'lit';
import { customElement, queryAll } from 'lit/decorators.js';
import { scripts } from '../script/engine';
import { drawPlot } from '../ui/scope';

@customElement('script-figures')
export class ScriptFigures extends LitElement {
  @queryAll('.sa-fig') private figEls!: NodeListOf<HTMLElement>;
  private unsubscribe?: () => void;
  private ro = new ResizeObserver(() => this.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.unsubscribe = scripts.subscribe(() => this.requestUpdate()); this.ro.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); this.ro.disconnect(); }
  protected updated() { this.draw(); }

  private draw() {
    this.figEls?.forEach((el, i) => el.querySelectorAll('canvas').forEach((c, k) => {
      const a = scripts.figures[i]?.axes[k];
      if (a) drawPlot(c, a.series, { title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale });
    }));
  }

  render() {
    return html`${scripts.figures.length ? nothing : html`<p class="hint">Diagramme aus Skripten und Befehlen erscheinen hier.</p>`}${scripts.figures.map(f => html`
      <div class="sa-fig" style=${`grid-template-rows: ${f.title ? 'auto ' : ''}repeat(${f.rows}, minmax(0, 1fr)); grid-template-columns: repeat(${f.cols}, minmax(0, 1fr)); height: ${(f.title ? 24 : 0) + Math.max(260, Math.min(4, f.rows) * 210)}px`}>
        ${f.title ? html`<h4 style="grid-column: 1 / -1">${f.title}</h4>` : nothing}
        ${f.axes.map(a => html`<canvas style=${`grid-row: ${a.row + 1 + (f.title ? 1 : 0)} / span ${a.rowSpan}; grid-column: ${a.col + 1} / span ${a.colSpan}`}></canvas>`)}
      </div>`)}`;
  }
}
