// Ansicht „Signale“ der CAN-Messung (docs/can-signale.md): links Auswahl mit Suche, rechts Werte und Verläufe.
// Logik in can/signals.ts; gezeichnet wird mit ui/scope.ts wie beim Scope.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { log } from '../log';
import { scripts } from '../script/engine';
import type { CanSession } from '../can/session';
import { NEW_SIGNALS, type Measurement, type SignalsDef } from '../can/measurement';
import { reduce, valueAt, variableNames, xyPairs, type Series } from '../can/signals';
import { drawPlotOn, drawStackedOn, type Ctx2D, type PlotSeries, type Plotted } from '../ui/scope';
import { saveImage } from '../ui/export-image';

export const WINDOWS = [5, 10, 20, 60, 300, 0];
const fmt = (v: number | undefined) => v === undefined || !Number.isFinite(v) ? '–' : (+v.toPrecision(6)).toLocaleString('de-DE', { maximumFractionDigits: 6 });
const label = (s: Series) => s.unit ? `${s.key} in ${s.unit}` : s.key;

@customElement('signals-view')
export class SignalsView extends LitElement {
  @property({ attribute: false }) session!: CanSession;
  @property({ attribute: false }) edit!: (change: (m: Measurement) => void) => Promise<void>;
  @state() private tick = 0;
  @state() private search = '';
  @state() private cursor?: number;
  @query('canvas') private canvas?: HTMLCanvasElement;
  private timer = 0;
  private plots: (Plotted | undefined)[] = [];
  private ro = new ResizeObserver(() => this.draw());
  /** Rechter Rand bei angehaltener Anzeige */
  private frozen?: number;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.timer = window.setInterval(() => { if (!this.session.paused) this.tick++; }, 200); this.ro.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.ro.disconnect(); }

  get def(): SignalsDef { return this.session.m?.signale ?? NEW_SIGNALS; }
  change(patch: Partial<SignalsDef>) { return this.edit(m => { m.signale = { ...structuredClone(NEW_SIGNALS), ...m.signale, ...patch }; }); }
  private toggle(key: string) { const l = this.def.liste; return this.change({ liste: l.includes(key) ? l.filter(k => k !== key) : [...l, key] }); }

  /** Bis wohin gemessen ist */
  private get end() {
    const last = Math.max(0, ...this.session.signals.chosen().map(s => s.t[s.t.length - 1] ?? 0));
    return this.session.running ? Math.max(last, this.session.signals.time()) : last;
  }
  private range(): [number, number] {
    let end = this.end;
    if (this.session.paused) end = this.frozen ??= end; else this.frozen = undefined;
    const w = this.def.fensterS;
    return [w ? Math.max(0, end - w) : 0, Math.max(end, w || 1)];
  }

  private paint(g: Ctx2D, w: number, h: number, screen: boolean): (Plotted | undefined)[] {
    const chosen = this.session.signals.chosen(), [from, to] = this.range(), d = this.def.darstellung, empty = { title: 'Links Signale wählen', xlim: [from, to] as [number, number] };
    if (!chosen.length) return [drawPlotOn(g, w, h, [], empty)];
    if (d === 'xy') {
      const [x, ...ys] = chosen;
      if (!ys.length) return [drawPlotOn(g, w, h, [], { title: 'XY: mindestens zwei Signale wählen, das erste ist x' })];
      return [drawPlotOn(g, w, h, ys.map(y => ({ ...xyPairs(x, y, from), label: label(y) })), { xlabel: label(x) })];
    }
    const series: PlotSeries[] = chosen.map(s => ({ ...reduce(s, from, to, Math.max(200, Math.round(w))), label: label(s) }));
    const opts = { xUnit: ' s', xlim: [from, to] as [number, number], cursors: screen && this.cursor !== undefined ? [this.cursor] : [] };
    return d === 'getrennt' && series.length > 1 ? drawStackedOn(g, w, h, series, series.map((_, i) => i), opts) : [drawPlotOn(g, w, h, series, opts)];
  }
  private draw() {
    const c = this.canvas;
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    this.plots = this.paint(g, w, h, true);
  }
  protected updated() { this.draw(); }

  private setCursor(e: MouseEvent) {
    const p = this.plots.find(x => x);
    if (!p || this.def.darstellung === 'xy') return;
    const t = p.x(e.offsetX);
    this.cursor = t < p.xlim[0] || t > p.xlim[1] || this.cursor !== undefined && Math.abs(p.px(this.cursor) - e.offsetX) < 5 ? undefined : t;
  }

  async saveImage(kind: 'png' | 'svg') {
    const c = this.canvas;
    if (c) await saveImage(kind, this.session.title, c.clientWidth, c.clientHeight, g => { this.paint(g, c.clientWidth, c.clientHeight, false); });
  }
  /** Je Signal eine TimeSeries */
  toWorkspace() {
    const list = this.session.signals.chosen().filter(s => s.t.length), names = variableNames(list.map(s => s.key));
    if (!list.length) { log('CAN', 'Noch keine Werte zu den gewählten Signalen', 'warn'); return; }
    list.forEach((s, i) => scripts.store([...s.t], { [names[i]]: [...s.y] }));
    log('CAN', `In den Workspace: ${names.join(', ')}`);
  }

  render() {
    void this.tick;
    const st = this.session.signals, liste = this.def.liste, words = this.search.toLowerCase().split(/\s+/).filter(Boolean);
    const info = new Map(st.available().map(a => [a.key, a.unit]));
    // Gewählte zuerst, auch wenn es sie gerade nicht gibt
    const all = [...liste, ...[...info.keys()].filter(k => !liste.includes(k))].filter(k => words.every(w => k.toLowerCase().includes(w)));
    return html`<div class="sg-pick"><input type="search" class="sg-search" placeholder="Signal suchen" .value=${this.search} @input=${(e: Event) => { this.search = (e.target as HTMLInputElement).value; }}>
        <div class="sg-list">${all.slice(0, 500).map(k => html`<label class=${info.has(k) ? '' : 'co-off'} title=${info.has(k) ? '' : 'Gibt es gerade nicht (DBC oder Modus fehlt)'}><input type="checkbox" .checked=${liste.includes(k)} @change=${() => void this.toggle(k)}> ${k}${info.get(k) ? html` <span class="co-off">${info.get(k)}</span>` : nothing}</label>`)}
          ${all.length > 500 ? html`<div class="co-hint">${all.length - 500} weitere, bitte suchen</div>` : nothing}</div></div>
      <div class="sg-main">
        ${liste.length ? html`<div class="sg-values"><table class="log-table"><thead><tr><th>Signal</th><th>Wert</th>${this.cursor !== undefined ? html`<th>bei ${fmt(this.cursor)} s</th>` : nothing}<th>Minimum</th><th>Maximum</th><th>Werte</th></tr></thead>
          <tbody>${liste.map(k => { const s = st.series.get(k); return html`<tr><td>${k}</td><td class="ob-value">${fmt(s?.last)} ${s?.unit ?? info.get(k) ?? ''}</td>${this.cursor !== undefined ? html`<td class="ob-value">${fmt(s && this.cursor <= this.end ? valueAt(s, this.cursor) : undefined)}</td>` : nothing}<td>${fmt(s?.min)}</td><td>${fmt(s?.max)}</td><td>${s?.count ?? 0}</td></tr>`; })}</tbody></table></div>` : nothing}
        <div class="sg-plot"><canvas title="Klick setzt oder entfernt die Messlinie" @click=${(e: MouseEvent) => this.setCursor(e)}></canvas></div></div>`;
  }
}
