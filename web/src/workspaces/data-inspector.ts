// Daten-Inspektor (Simulation Data Inspector light) im Panel unten: links die Läufe (engine/runs.ts), daneben die Signale
// der gewählten Läufe, rechts das Diagramm. Überlagern: alle gewählten Signale aller gewählten Läufe in einem Diagramm.
// Vergleichen: zwei Läufe, ein Signal; oben beide Verläufe, unten die Differenz mit dem Toleranzband (wie im SDI).
// CSV exportiert die gewählten Signale der gewählten Läufe.
import { LitElement, html, nothing } from 'lit';
import { customElement, queryAll, state } from 'lit/decorators.js';
import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
import { compare, runs, runsCsv, type Run } from '../engine/runs';
import { drawPlot, type PlotSeries } from '../ui/scope';

@customElement('data-inspector')
export class DataInspector extends LitElement {
  /** gewählte Läufe (id) und Signale (Name) */
  @state() private checked = new Set<number>();
  @state() private signals = new Set<string>();
  @state() private mode: 'overlay' | 'compare' = 'overlay';
  @state() private absTol = 0;
  @state() private relTol = 0.01;
  @queryAll('canvas.di-plot') private canvases!: NodeListOf<HTMLCanvasElement>;
  private unsubscribe?: () => void;
  private ro = new ResizeObserver(() => this.draw());
  private known = new Set<number>();

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.unsubscribe = runs.subscribe(() => this.onRuns());
    this.onRuns();
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); this.ro.disconnect(); }

  /** Nach einem neuen Lauf sind die beiden neuesten gewählt (der neue gegen den vorigen); entfernte fallen aus der Auswahl */
  private onRuns() {
    const fresh = runs.list.filter(r => !this.known.has(r.id));
    for (const r of fresh) this.known.add(r.id);
    this.checked = fresh.length ? new Set(runs.list.slice(-2).map(r => r.id)) : new Set([...this.checked].filter(id => runs.list.some(r => r.id === id)));
    if (![...this.signals].some(n => this.names().includes(n))) { const first = this.names()[0]; this.signals = first ? new Set([first]) : new Set(); }
    this.requestUpdate();
  }

  private selectedRuns(): Run[] { return runs.list.filter(r => this.checked.has(r.id)); }
  private names(): string[] { return [...new Set(this.selectedRuns().flatMap(r => r.signals.map(s => s.name)))]; }

  private toggle<T>(set: Set<T>, v: T): Set<T> { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; }

  protected updated() { this.draw(); }

  private draw() {
    const [top, bottom] = [...this.canvases];
    if (!top) return;
    const sel = this.selectedRuns(), names = [...this.signals];
    const color = (r: Run) => SERIES[runs.list.indexOf(r) % SERIES.length];
    if (this.mode === 'compare') {
      const c = this.comparison();
      if (!c) { drawPlot(top, [], { title: 'Zwei Läufe und ein Signal wählen' }); if (bottom) drawPlot(bottom, []); return; }
      const { base, other, sb, so, r } = c;
      drawPlot(top, [{ x: sb.t, y: sb.y, label: base.label, color: color(base) }, { x: so.t, y: so.y, label: other.label, color: color(other), style: 'dash' }],
        { title: sb.name, xlabel: 't in s' });
      if (bottom) drawPlot(bottom, [{ x: r.t, y: r.diff, label: 'Differenz', color: r.ok ? '#15803d' : '#b91c1c' }],
        { title: `Differenz (${other.label} − ${base.label})`, xlabel: 't in s',
          fills: [{ x: r.t, y0: r.tol.map(v => -v), y1: r.tol, color: 'rgba(34,197,94,0.15)', label: 'Toleranz' }] });
      return;
    }
    const series: PlotSeries[] = [];
    const multi = sel.length > 1;
    for (const r of sel) for (const s of r.signals) if (names.includes(s.name))
      series.push({ x: s.t, y: s.y, label: multi ? `${r.label}: ${s.name}` : s.name, color: multi && names.length === 1 ? color(r) : undefined });
    drawPlot(top, series, { title: series.length ? undefined : 'Läufe und Signale links wählen', xlabel: 't in s' });
  }

  /** Basis = älterer, Vergleich = neuerer der beiden gewählten Läufe; erstes gewähltes Signal */
  private comparison() {
    const sel = this.selectedRuns(), name = [...this.signals][0];
    if (sel.length !== 2 || !name) return undefined;
    const [base, other] = sel, sb = base.signals.find(s => s.name === name), so = other.signals.find(s => s.name === name);
    if (!sb || !so) return undefined;
    return { base, other, sb, so, r: compare(sb, so, this.absTol, this.relTol) };
  }

  private exportCsv() {
    const text = runsCsv(this.selectedRuns(), [...this.signals]);
    if (!text) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = 'laeufe.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private renderResult() {
    const c = this.comparison();
    if (!c) return html`<p class="hint">Für den Vergleich genau zwei Läufe und ein Signal wählen.</p>`;
    const { r } = c, n = (v: number) => (+v.toPrecision(4)).toLocaleString('de-DE');
    return html`<p class=${r.ok ? 'di-ok' : 'di-bad'} data-result>${r.ok ? 'Innerhalb der Toleranz' : `${r.outside} von ${r.t.length} Punkten außerhalb der Toleranz`}:
      größte Abweichung ${n(r.maxDiff)} bei t = ${n(r.maxAt)} s</p>`;
  }

  render() {
    if (!runs.list.length) return html`<p class="hint di-empty">Jeder Lauf eines Modells erscheint hier. Dann lassen sich Läufe überlagern, zwei Läufe vergleichen und die Signale als CSV exportieren.</p>`;
    const names = this.names();
    return html`<div class="di">
      <div class="di-runs">
        <div class="di-head"><b>Läufe</b> <button @click=${() => runs.clear()} title="Alle Läufe aus dem Speicher entfernen">Alle löschen</button></div>
        ${[...runs.list].reverse().map(r => html`<label class="di-run" data-run=${r.id} title=${r.changes.length ? r.changes.join('\n') : 'keine Änderung zum vorigen Lauf'}>
          <input type="checkbox" .checked=${this.checked.has(r.id)} @change=${() => (this.checked = this.toggle(this.checked, r.id))}>
          <span class="di-dot" style="background:${SERIES[runs.list.indexOf(r) % SERIES.length]}"></span>
          <span><span>${r.label}</span> <small>${r.at.toLocaleTimeString('de-DE')}</small>${r.changes.length ? html`<br><small class="di-changes">${r.changes.slice(0, 3).join(', ')}${r.changes.length > 3 ? ' …' : ''}</small>` : nothing}</span>
          <button title="Lauf entfernen" @click=${(e: Event) => { e.preventDefault(); runs.remove(r.id); }}>✕</button></label>`)}
      </div>
      <div class="di-signals">
        <div class="di-head"><b>Signale</b></div>
        ${names.map(n => html`<label data-signal=${n}><input type="checkbox" .checked=${this.signals.has(n)} @change=${() => (this.signals = this.toggle(this.signals, n))}> ${n}</label>`)}
      </div>
      <div class="di-main">
        <div class="di-tools">
          <label><input type="radio" name="di-mode" .checked=${this.mode === 'overlay'} @change=${() => (this.mode = 'overlay')}> Überlagern</label>
          <label><input type="radio" name="di-mode" .checked=${this.mode === 'compare'} @change=${() => (this.mode = 'compare')}> Vergleichen</label>
          ${this.mode === 'compare' ? html`<label>abs. Toleranz <input class="di-abs" type="number" min="0" step="any" .value=${String(this.absTol)} @change=${(e: Event) => (this.absTol = Math.max(0, Number((e.target as HTMLInputElement).value) || 0))}></label>
            <label>rel. Toleranz in % <input class="di-rel" type="number" min="0" step="any" .value=${String(this.relTol * 100)} @change=${(e: Event) => (this.relTol = Math.max(0, Number((e.target as HTMLInputElement).value) || 0) / 100)}></label>` : nothing}
          <button class="di-csv" ?disabled=${!this.checked.size || !this.signals.size} @click=${() => this.exportCsv()}>CSV</button>
        </div>
        ${this.mode === 'compare' ? this.renderResult() : nothing}
        <canvas class="di-plot"></canvas>
        ${this.mode === 'compare' ? html`<canvas class="di-plot"></canvas>` : nothing}
      </div>
    </div>`;
  }
}
