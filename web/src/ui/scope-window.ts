// Anzeigefenster eines Scope-Blocks: frei verschiebbar, mit Achsen und Messung, abdockbar in ein Browserfenster.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import type { ScopeWindowState } from '../engine/model';
import { rangeStats, valueAt } from './measure';
import { DARK_SERIES, drawPlot, type Plotted } from './scope';

export interface ScopeData { t: number[]; s: number[][]; n: string[] }

const num = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(5)) : '–');
@customElement('scope-window')
export class ScopeWindow extends LitElement {
  @property({ attribute: false }) data: ScopeData = { t: [], s: [], n: [] };
  @property() name = '';
  @property() status = '';
  @property({ attribute: false }) pos: ScopeWindowState = { x: 40, y: 40, w: 520, h: 360 };
  @property({ type: Boolean }) stepping = false;
  /** Einheit der x-Achse: Zeit beim Scope, Frequenz bei der FFT-Senke */
  @property() xUnit = ' s';
  /** run, forward, back oder stop */
  onCommand: (c: 'run' | 'forward' | 'back' | 'stop') => void = () => {};
  onClose: () => void = () => {};
  /** Position oder Achsen geändert */
  onState: (s: ScopeWindowState) => void = () => {};
  @state() private size: 'normal' | 'min' | 'max' = 'normal';
  @state() private axes = false;
  @state() private cursors?: [number, number];
  @query('canvas') private canvas?: HTMLCanvasElement;
  private plot?: Plotted;
  private ro = new ResizeObserver(() => this.draw());
  private popup?: Window;

  protected createRenderRoot() { return this; }
  protected firstUpdated() {
    this.ro.observe(this);
    this.addEventListener('mousedown', () => { if (!this.popup) this.front(); });
  }
  /** Über die anderen Scope-Fenster legen. Umhängen mitten im Klick würde ihn verschlucken. */
  front() { this.style.zIndex = String(1 + Math.max(0, ...[...this.ownerDocument.querySelectorAll<HTMLElement>('scope-window')].filter(w => w !== this).map(w => +w.style.zIndex))); }
  close() { this.ro.disconnect(); this.remove(); const p = this.popup; this.popup = undefined; p?.close(); }

  protected updated() { this.draw(); }

  private draw() {
    if (!this.canvas?.clientWidth) return;
    const { t, s, n } = this.data, { xlim, ylim } = this.pos;
    this.plot = drawPlot(this.canvas, s.map((y, k) => ({ x: t, y, label: n[k] })), { xUnit: this.xUnit, title: n.length === 1 ? n[0] : undefined, xlim, ylim, dark: true, cursors: this.cursors });
  }

  private change(s: Partial<ScopeWindowState>) { this.pos = { ...this.pos, ...s }; this.onState(this.pos); }

  /** Verfolgt die Maus im Fenster, in dem das Scope gerade steht. */
  private drag(e: MouseEvent, move: (dx: number, dy: number, e: MouseEvent) => void, done = () => {}) {
    e.preventDefault();
    const w = this.ownerDocument.defaultView!, m = (ev: MouseEvent) => move(ev.clientX - e.clientX, ev.clientY - e.clientY, ev);
    const up = () => { w.removeEventListener('mousemove', m); w.removeEventListener('mouseup', up); done(); };
    w.addEventListener('mousemove', m);
    w.addEventListener('mouseup', up);
  }
  private moveWindow(e: MouseEvent, resize: boolean) {
    if (e.button || this.popup || this.size === 'max' || (e.target as Element).closest('button')) return;
    const p = this.pos, box = this.parentElement!;
    this.drag(e, (dx, dy) => {
      this.pos = resize ? { ...p, w: Math.max(320, p.w + dx), h: Math.max(220, p.h + dy) }
        : { ...p, x: Math.max(0, Math.min(box.clientWidth - 80, p.x + dx)), y: Math.max(0, Math.min(box.clientHeight - 30, p.y + dy)) };
    }, () => { if (this.pos !== p) this.onState(this.pos); });
  }

  private measure() {
    const t = this.data.t, a = this.pos.xlim?.[0] ?? t[0] ?? 0, b = this.pos.xlim?.[1] ?? t[t.length - 1] ?? 1;
    this.cursors = this.cursors ? undefined : [a + (b - a) / 3, a + (b - a) * 2 / 3];
  }
  /** Zieht die nähere Messlinie. */
  private grab(e: MouseEvent) {
    if (!this.cursors || !this.plot || e.button) return;
    const left = this.canvas!.getBoundingClientRect().left, at = (ev: MouseEvent) => this.plot!.x(ev.clientX - left);
    const i = Math.abs(at(e) - this.cursors[0]) <= Math.abs(at(e) - this.cursors[1]) ? 0 : 1;
    const set = (ev: MouseEvent) => { const c = [...this.cursors!] as [number, number]; c[i] = at(ev); this.cursors = c; };
    set(e);
    this.drag(e, (_x, _y, ev) => set(ev));
  }
  /** Mausrad: Zeitachse um den Mauszeiger dehnen */
  private wheel(e: WheelEvent) {
    e.preventDefault();
    if (!this.plot) return;
    const x = this.plot.x(e.clientX - this.canvas!.getBoundingClientRect().left), [a, b] = this.plot.xlim, f = Math.exp(e.deltaY / 500);
    const t = this.data.t, lo = Math.max(t[0], x - (x - a) * f), hi = Math.min(t[t.length - 1], x + (b - x) * f);
    this.change({ xlim: lo <= t[0] && hi >= t[t.length - 1] ? undefined : [lo, hi] });
  }

  /** In ein eigenes Browserfenster, etwa auf dem zweiten Bildschirm. */
  private undock() {
    const home = this.parentElement!, p = this.popup = window.open('', '', `popup,width=${this.pos.w},height=${this.pos.h}`) ?? undefined;
    if (!p) { this.status = 'Der Browser hat das Fenster blockiert: bitte Pop-ups für diese Seite erlauben'; return; }
    p.document.title = this.name;
    for (const s of document.querySelectorAll('style, link[rel=stylesheet]')) {
      const copy = p.document.importNode(s, true);
      if (s instanceof HTMLLinkElement) copy.setAttribute('href', s.href);
      p.document.head.append(copy);
    }
    p.document.body.style.margin = '0';
    p.document.body.append(this);
    this.ro.observe(this);
    this.size = 'normal';
    p.addEventListener('resize', () => this.draw());
    // Fenster geschlossen: zurück in den Editor
    const back = () => { if (this.popup !== p) return; this.popup = undefined; home.append(this); this.requestUpdate(); };
    p.addEventListener('pagehide', back);
    window.addEventListener('pagehide', () => p.close(), { once: true });
    this.requestUpdate();
  }

  private limit(axis: 'xlim' | 'ylim', i: 0 | 1, label: string) {
    return html`<label>${label}<input placeholder="auto" .value=${live(String(this.pos[axis]?.[i] ?? ''))} @change=${(e: Event) => {
      const s = (e.target as HTMLInputElement).value.trim().replace(',', '.'), v = s && Number.isFinite(+s) ? +s : null, l: [number | null, number | null] = [...(this.pos[axis] ?? [null, null])];
      l[i] = v;
      this.change({ [axis]: l[0] === null && l[1] === null ? undefined : l });
    }}></label>`;
  }

  /** Werte an den Messlinien; Min, Max, Mittel und Effektivwert nur über den Bereich zwischen den beiden Linien */
  private renderMeasure() {
    if (!this.cursors) return nothing;
    const { t, s, n } = this.data, [a, b] = this.cursors, dt = Math.abs(b - a), stats = s.map(y => rangeStats(t, y, a, b));
    const range = stats[0] ? `${num(stats[0].from)} … ${num(stats[0].to)}` : `${num(Math.min(a, b))} … ${num(Math.max(a, b))}`;
    return html`<table class="sw-measure"><thead><tr><th colspan="4">Δt = ${num(dt)} s, 1/Δt = ${num(1 / dt)} Hz</th>
        <th colspan="4" class="sw-range" title="Statistik nur zwischen den beiden Messlinien">Bereich ${range}${this.xUnit}</th></tr>
      <tr><th></th><th>t = ${num(a)}</th><th>t = ${num(b)}</th><th>Δ</th><th>Min</th><th>Max</th><th>Mittel</th><th>Effektiv</th></tr></thead>
      <tbody>${s.map((y, k) => {
        const [ya, yb] = [valueAt(t, y, a), valueAt(t, y, b)], st = stats[k];
        return html`<tr><td style="color:${DARK_SERIES[k % DARK_SERIES.length]}">${n[k]}</td>${[ya, yb, yb - ya, st.min, st.max, st.mean, st.rms].map(v => html`<td>${num(v)}</td>`)}</tr>`;
      })}</tbody></table>`;
  }

  render() {
    const { x, y, w, h } = this.pos, full = !!this.popup || this.size === 'max';
    Object.assign(this.style, full ? { left: '0', top: '0', width: '100%', height: this.popup ? '100vh' : '100%' }
      : { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: this.size === 'min' ? 'auto' : `${h}px` });
    const b = (label: string, title: string, run: () => void, on = false, disabled = false) =>
      html`<button class=${on ? 'on' : ''} title=${title} aria-label=${title} ?disabled=${disabled} @click=${run}>${label}</button>`;
    return html`
      ${this.popup ? nothing : html`<header @mousedown=${(e: MouseEvent) => this.moveWindow(e, false)} @dblclick=${() => (this.size = this.size === 'max' ? 'normal' : 'max')}>
        <b>${this.name}</b>
        ${b('–', 'Minimieren', () => (this.size = this.size === 'min' ? 'normal' : 'min'))}
        ${b('□', 'Maximieren', () => (this.size = this.size === 'max' ? 'normal' : 'max'))}
        ${b('×', 'Schließen', () => this.onClose())}</header>`}
      ${this.size === 'min' ? nothing : html`
        <nav>
          ${b('◁', 'Schritt zurück', () => this.onCommand('back'), false, !this.stepping)}
          ${b('▶', 'Simulieren', () => this.onCommand('run'))}
          ${b('▷', 'Schritt vor', () => this.onCommand('forward'))}
          ${b('■', 'Schrittweise Simulation beenden', () => this.onCommand('stop'), false, !this.stepping)}
          <i></i>
          ${b('Autoskalieren', 'Achsen an die Daten anpassen', () => this.change({ xlim: undefined, ylim: undefined }))}
          ${b('Achsen', 'Achsengrenzen einstellen', () => (this.axes = !this.axes), this.axes)}
          ${b('Messen', 'Zwei Messlinien zum Ziehen', () => this.measure(), !!this.cursors)}
          <i></i>
          ${this.popup ? b('Andocken', 'Zurück in den Editor', () => this.popup!.close()) : b('Abdocken', 'Eigenes Browserfenster, etwa für den zweiten Bildschirm', () => this.undock())}
        </nav>
        ${this.axes ? html`<div class="sw-axes">${this.limit('xlim', 0, 't von')}${this.limit('xlim', 1, 'bis')}${this.limit('ylim', 0, 'y von')}${this.limit('ylim', 1, 'bis')}</div>` : nothing}
        <div class="sw-plot"><canvas class=${this.cursors ? 'measure' : ''} @mousedown=${(e: MouseEvent) => this.grab(e)} @wheel=${(e: WheelEvent) => this.wheel(e)}></canvas></div>
        ${this.renderMeasure()}
        <footer>${this.status}</footer>
        ${full ? nothing : html`<span class="sw-grip" @mousedown=${(e: MouseEvent) => this.moveWindow(e, true)}></span>`}`}`;
  }
}
