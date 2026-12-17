// Anzeigefenster eines Scope-Blocks: frei verschiebbar, mit Achsen und Messung, abdockbar in ein Browserfenster.
// Zeichnen wie in Skript-Bildern (ui/draw-tools.ts): Geraden, Tangenten, Schnittpunkte; gespeichert im Modell (window.drawings).
// PNG und SVG zeichnen das Diagramm hell auf weißem Grund nach (für Berichte), mit den Zeichnungen; mit Plot-Stil (Knopf
// „Stil“, Pfad im Modell unter window.style) so, wie der Stil es vorgibt.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import type { ScopeWindowState } from '../engine/model';
import { measureTable } from './measure-table';
import { drawPlotOn, drawStackedOn, type Ctx2D, type PlotOptions, type Plotted } from './scope';
import { resolveStyle, type PlotStyle } from './plot-style';
import { styleError, styleFor, subscribeStyles } from './style-store';
import { chooseStyle } from './style-dialog';
import { DrawTools, type DrawAxis } from './draw-tools';
import { toolIcon } from './tool-icons';
import { paintDrawings } from './drawings';
import { saveImage } from './export-image';

/** Zeitfenster zum Auswählen im Scope-Fenster (s); 0: alles */
export const SPANS = [0, 1, 2, 5, 10, 20, 60];

/** Rollendes Zeitfenster: die letzten span Sekunden (feste Breite, beginnt frühestens bei t[0]) und der erste Index darin.
 *  span ≤ 0 oder leere Daten: undefined (alles zeigen). */
export function spanWindow(t: readonly number[], span: number): { lo: number; hi: number; i0: number } | undefined {
  if (!(span > 0) || !t.length) return undefined;
  const end = t[t.length - 1], lo = Math.max(t[0], end - span);
  let a = 0, b = t.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (t[m] < lo) a = m + 1; else b = m; }
  return { lo, hi: lo + span, i0: Math.max(0, a - 1) };
}

/** group: Achse je Linie (Scope mit einer Achse je Eingang), sonst alle in einem Diagramm */
export interface ScopeData { t: number[]; s: number[][]; n: string[]; group?: number[] }

/** Dunkles Scope (Simulink-Optik) statt hell wie die übrige Oberfläche; gilt für alle Scope-Fenster und bleibt gemerkt */
const DARK_KEY = 'matperfekt.scopeDark';

@customElement('scope-window')
export class ScopeWindow extends LitElement {
  @property({ attribute: false }) data: ScopeData = { t: [], s: [], n: [] };
  @property() name = '';
  @property() status = '';
  @property({ attribute: false }) pos: ScopeWindowState = { x: 40, y: 40, w: 520, h: 360 };
  @property({ type: Boolean }) stepping = false;
  /** Einheit der x-Achse: Zeit beim Scope, Frequenz bei der FFT-Senke */
  @property() xUnit = ' s';
  /** Zeitfenster aus dem Parameter des Scopes (s, 0: alles), wenn im Fenster keins gewählt ist */
  @property({ type: Number }) defaultSpan = 0;
  /** XY-Graph: Beschriftung der Achsen, gleich skaliert (Kreise bleiben rund) */
  @property({ attribute: false }) xy?: { xlabel: string; ylabel: string; equal: boolean };
  /** Gezeigtes Zeitfenster (s), 0: alles */
  get span() { return this.xUnit === ' s' ? this.pos.span ?? this.defaultSpan : 0; }
  /** run, forward, back oder stop */
  onCommand: (c: 'run' | 'forward' | 'back' | 'stop') => void = () => {};
  onClose: () => void = () => {};
  /** Position oder Achsen geändert */
  onState: (s: ScopeWindowState) => void = () => {};
  @state() private size: 'normal' | 'min' | 'max' = 'normal';
  @state() dark = localStorage.getItem(DARK_KEY) === '1';
  @state() private axes = false;
  @state() private cursors?: [number, number];
  @query('canvas') private canvas?: HTMLCanvasElement;
  private plot?: Plotted;
  /** Achsen der letzten Zeichnung, für Zeichenwerkzeuge (und Tests) */
  drawAxes: DrawAxis[] = [];
  readonly tools = new DrawTools({
    axes: () => this.drawAxes,
    get: () => this.pos.drawings ?? [],
    set: d => this.change({ drawings: d.some(l => l?.length) ? d : undefined }),
    redraw: () => { this.draw(); this.requestUpdate(); },
  });
  /** Zahl der gezeichneten Achsen (für Tests) */
  axesCount = 0;
  private ro = new ResizeObserver(() => this.draw());
  private popup?: Window;

  protected createRenderRoot() { return this; }
  private unstyle?: () => void;
  connectedCallback() { super.connectedCallback(); this.unstyle ??= subscribeStyles(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.unstyle?.(); this.unstyle = undefined; }
  /** Plot-Stil des Fensters (aus dem Projekt; im Editor geändert: sofort) */
  get plotStyle(): PlotStyle | null { return styleFor(this.pos.style) ?? null; }
  protected firstUpdated() {
    this.ro.observe(this);
    this.addEventListener('mousedown', () => { if (!this.popup) this.front(); });
  }
  /** Über die anderen Scope-Fenster legen. Umhängen mitten im Klick würde ihn verschlucken. */
  front() { this.style.zIndex = String(1 + Math.max(0, ...[...this.ownerDocument.querySelectorAll<HTMLElement>('scope-window, mechanics-window')].filter(w => w !== this).map(w => +w.style.zIndex))); }
  close() { this.ro.disconnect(); this.remove(); const p = this.popup; this.popup = undefined; p?.close(); }

  protected updated() { this.draw(); }

  private draw() {
    const c = this.canvas;
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    const plots = this.paint(g, w, h, true);
    this.plot = plots.find(p => p);
    this.axesCount = plots.length;
    const dark = resolveStyle(this.plotStyle, this.dark).dark;
    this.drawAxes.forEach(a => this.tools.paint(g, a.index, a.plotted, a.curves, { dark, xUnit: this.xUnit, style: this.plotStyle }));
  }

  /** Diagramm in einen Zeichenkontext (Bildschirm hell oder dunkel nach Wahl, Export hell, außer der Stil sagt anderes); merkt die Achsen für die Zeichenwerkzeuge */
  private paint(g: Ctx2D, w: number, h: number, screen: boolean) {
    const style = this.plotStyle, dark = screen && this.dark;
    const { group } = this.data, { ylim } = this.pos, { t, s, n, xlim } = this.visible(), series = s.map((y, k) => ({ x: t, y, label: n[k] }));
    const opts: PlotOptions = { xUnit: this.xUnit, title: n.length === 1 && !this.xy ? n[0] : undefined, xlim, ylim, dark, style, cursors: screen ? this.cursors : undefined, ...this.xy };
    // Eine Achse je Eingang: untereinander, die Zeitachse ist überall gleich (Messlinien und Zoom wie sonst)
    const stacked = !!group && new Set(group).size > 1, axes = stacked ? [...new Set(group)].sort((a, b) => a - b) : [0];
    const plots = stacked ? drawStackedOn(g, w, h, series, group!, opts) : [drawPlotOn(g, w, h, series, opts)];
    // Tangenten auf den ganzen Daten, nicht nur dem sichtbaren Ausschnitt
    const d = this.data, palette = resolveStyle(style, dark).series;
    this.drawAxes = plots.flatMap((p, i) => (p ? [{ index: i, plotted: p, curves: d.s.flatMap((y, k) => (!stacked || group![k] === axes[i] ? [{ x: d.t, y, label: d.n[k], color: palette[k % palette.length] }] : [])) }] : []));
    return plots;
  }

  /** Als Bild speichern: helles Diagramm in Fenstergröße mit Zeichnungen (ohne Griffe) */
  save(kind: 'png' | 'svg' | 'pdf') {
    const c = this.canvas, w = c?.clientWidth || this.pos.w, h = c?.clientHeight || this.pos.h, keep = this.drawAxes;
    const done = saveImage(kind, this.name, w, h, g => {
      this.paint(g, w, h, false);
      this.drawAxes.forEach(a => paintDrawings(g, a.plotted, this.pos.drawings?.[a.index] ?? [], a.curves, { xUnit: this.xUnit, style: this.plotStyle }));
    });
    this.drawAxes = keep;
    return done;
  }

  /** Daten und Zeitachse im gewählten Zeitfenster; feste Achsengrenzen (Zoom, „Achsen“) gehen vor */
  private visible(): ScopeData & { xlim?: [number | null, number | null] } {
    const d = this.data, win = this.pos.xlim ? undefined : spanWindow(d.t, this.span);
    if (!win) return { ...d, xlim: this.pos.xlim };
    return { ...d, t: d.t.slice(win.i0), s: d.s.map(y => y.slice(win.i0)), xlim: [win.lo, win.hi] };
  }

  /** Hell/dunkel für alle offenen Scope-Fenster umschalten und merken */
  private setDark(on: boolean) {
    localStorage.setItem(DARK_KEY, on ? '1' : '0');
    for (const w of [this, ...document.querySelectorAll<ScopeWindow>('scope-window')]) w.dark = on;
  }

  /** Dialog „Stil“: Auswahl wirkt sofort und kommt ins Modell; Abbrechen stellt den vorigen Stil her */
  async pickStyle() {
    const before = this.pos.style;
    const r = await chooseStyle(this.ownerDocument, before, c => this.change({ style: c?.path }), this.dark);
    if (r === undefined && this.pos.style !== before) this.change({ style: before });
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
    const v = this.visible(), t = v.t, a = v.xlim?.[0] ?? t[0] ?? 0, b = Math.min(v.xlim?.[1] ?? Infinity, t[t.length - 1] ?? 1);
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
    const { t, s, n } = this.visible();
    const palette = resolveStyle(this.plotStyle, this.dark).series;
    return measureTable(s.map((y, k) => ({ label: n[k], x: t, y, color: palette[k % palette.length] })), this.cursors, { unit: this.xUnit, time: this.xUnit === ' s' });
  }

  render() {
    this.classList.toggle('sw-dark', this.dark);
    const { x, y, w, h } = this.pos, full = !!this.popup || this.size === 'max';
    Object.assign(this.style, full ? { left: '0', top: '0', width: '100%', height: this.popup ? '100vh' : '100%' }
      : { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: this.size === 'min' ? 'auto' : `${h}px` });
    // Symbol und Text (schmales Fenster: nur Symbol, siehe model-app.css); Knöpfe ohne Symbol (◁ ▶ × …) bleiben, wie sie sind
    const b = (label: string, title: string, run: () => void, on = false, disabled = false) => {
      const icon = toolIcon(label), tip = icon ? `${label}: ${title}` : title;
      return html`<button class=${(on ? 'on' : '') + (icon ? ' has-icon' : '')} title=${tip} aria-label=${tip} ?disabled=${disabled} @click=${run}>${icon}${label}</button>`;
    };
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
          ${this.tools.toolbar('', () => this.canvas ?? undefined, kind => void this.save(kind))}
          ${this.xUnit === ' s' ? html`<label class="sw-span" title="Zeitfenster: nur die letzten so vielen Sekunden zeigen, die Zeitachse rollt mit">
            <select @change=${(e: Event) => { const v = Number((e.target as HTMLSelectElement).value); this.change({ span: v === this.defaultSpan ? undefined : v, xlim: undefined }); }}>
              ${[...new Set([...SPANS, this.span])].sort((a, b) => a - b).map(v => html`<option value=${v} ?selected=${v === this.span}>${v ? `${v} s` : 'alles'}</option>`)}
            </select></label>` : nothing}
          <i></i>
          ${b('Dunkel', 'Dunkles Scope wie in Simulink (Export bleibt hell); gilt für alle Scope-Fenster. Ein Plot-Stil mit Grundlage geht vor', () => this.setDark(!this.dark), this.dark)}
          ${b('Stil', `Plot-Style aus dem Projekt wählen (*.mpstyle.json, auch in Unterordnern); gilt auch für den Export${this.pos.style ? ` – jetzt: ${this.pos.style}${styleError(this.pos.style) ? ` (${styleError(this.pos.style)})` : ''}` : ''}`, () => void this.pickStyle(), !!this.pos.style)}
          ${this.popup ? b('Andocken', 'Zurück in den Editor', () => this.popup!.close()) : b('Abdocken', 'Eigenes Browserfenster, etwa für den zweiten Bildschirm', () => this.undock())}
        </nav>
        ${this.axes ? html`<div class="sw-axes">${this.limit('xlim', 0, 't von')}${this.limit('xlim', 1, 'bis')}${this.limit('ylim', 0, 'y von')}${this.limit('ylim', 1, 'bis')}</div>` : nothing}
        <div class="sw-plot"><canvas tabindex="0" class=${this.cursors ? 'measure' : ''} @mousedown=${(e: MouseEvent) => { if (!this.tools.down(e, this.canvas!)) this.grab(e); }}
          @dblclick=${(e: MouseEvent) => this.tools.dblclick(e, this.canvas!)}
          @mousemove=${(e: MouseEvent) => { const c = e.currentTarget as HTMLCanvasElement; c.title = this.tools.hint(e, c); }}
          @keydown=${(e: KeyboardEvent) => { if (this.tools.key(e)) { e.preventDefault(); e.stopPropagation(); } }} @wheel=${(e: WheelEvent) => this.wheel(e)}></canvas></div>
        ${this.renderMeasure()}
        <footer>${this.status}</footer>
        ${full ? nothing : html`<span class="sw-grip" @mousedown=${(e: MouseEvent) => this.moveWindow(e, true)}></span>`}`}`;
  }
}
