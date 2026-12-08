// Fenster der App „Kennlinie erstellen“ (Doppelklick auf den Block „Kennlinie messen“, Ribbon Apps ▸ Kennlinie erstellen).
// Links die Einstellungen (Parameter des Blocks), rechts y(t) mit u(t) und die Kennlinie y(u), unten Ergebnis und Export.
// Start lässt das Modell in Echtzeit laufen (mit dem verbundenen Gerät); der Ablauf selbst steht in engine/characteristic.ts.
// Den Takt gibt die Echtzeit vor (onTick bei jedem Schritt, auch im Hintergrund), nicht ein Zeitgeber des Fensters:
// So greifen die Grenzen auch, wenn MatPerfekt nicht vorn liegt.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { ParamValue } from '../engine/block';
import type { ScopeWindowState } from '../engine/model';
import { Sweep, csvOf, inverseOf, lookupOf, scriptOf, settingsOf, settingsProblem, type SweepPoint } from '../engine/characteristic';
import { drawPlot, type PlotSeries } from './scope';
import { styleFor, subscribeStyles } from './style-store';
import { chooseStyle } from './style-dialog';

/** Was das Fenster vom Modell-Editor braucht */
export interface SweepHost {
  /** Parameter des Blocks, Ausdrücke ausgerechnet */
  params(): Record<string, ParamValue>;
  /** Parameter so, wie sie im Block stehen (Ausdrücke als Text) */
  raw(): Record<string, ParamValue>;
  setParam(name: string, v: ParamValue): void;
  /** Echtzeit starten (verbindet bei Bedarf das Gerät). Antwort: Text, wo es läuft, oder undefined, wenn nicht */
  start(): Promise<string | undefined>;
  running(): boolean;
  /** Messwerte y des Blocks seit Beginn des Laufs (Ringpuffer) */
  samples(): { t: number[]; y: number[] } | undefined;
  /** Stellwert setzen (wirkt im nächsten Schritt) */
  set(u: number): void;
  /** Echtzeit beenden: Ausgänge des Geräts aus */
  finish(reason: string): void;
  exportBlock(name: string, x: number[], y: number[]): void;
  toWorkspace(code: string): void;
  saveFile(name: string, text: string): Promise<string>;
}

/** Ergebnisse je Block, damit sie nach Schließen und Öffnen noch da sind */
const memory = new Map<string, Sweep>();

const FIELDS: { name: string; label: string; unit?: string; check?: boolean; text?: boolean }[] = [
  { name: 'u_Start', label: 'u Start' }, { name: 'u_Ende', label: 'u Ende' }, { name: 'Schrittweite', label: 'Schrittweite' },
  { name: 'Rueckweg', label: 'Rückweg (Hysterese)', check: true },
  { name: 'T_Summe', label: 'T_Σ geschätzt', unit: 's' }, { name: 'Mittelung', label: 'Mittelung', unit: 's' },
  { name: 'Intelligent', label: 'Intelligenter Modus', check: true },
  { name: 'y_Min', label: 'y Min', text: true }, { name: 'y_Max', label: 'y Max', text: true }, { name: 'Abstand', label: 'Abstand zur Grenze' },
  { name: 'Startwert', label: 'Sicherer Stellwert' },
];

/** Vorgaben der Zahlenfelder (wie im Block) */
const FALLBACK: Record<string, number> = { u_Start: 0, u_Ende: 4095, Schrittweite: 256, T_Summe: 2, Mittelung: 1, Abstand: 0, Startwert: 0 };

const num = (v: number, d = 4) => (Number.isFinite(v) ? String(+v.toPrecision(d)).replace('.', ',') : '–');
const duration = (s: number) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${(s / 3600).toFixed(1)} h`);

@customElement('characteristic-window')
export class CharacteristicWindow extends LitElement {
  @property() name = '';
  @property({ attribute: false }) pos: ScopeWindowState = { x: 40, y: 40, w: 860, h: 560 };
  /** Schlüssel des Blocks im Modell */
  key = '';
  host!: SweepHost;
  onClose: () => void = () => {};
  onState: (s: ScopeWindowState) => void = () => {};
  @state() sweep?: Sweep;
  @state() private status = '';
  @state() private starting = false;
  @state() private size: 'normal' | 'max' = 'normal';
  private lastT = -Infinity;
  private drawn = 0;
  private ro = new ResizeObserver(() => this.draw());
  private unstyle?: () => void;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.unstyle ??= subscribeStyles(() => this.requestUpdate()); this.sweep ??= memory.get(this.key); }
  disconnectedCallback() { super.disconnectedCallback(); this.unstyle?.(); this.unstyle = undefined; }
  protected firstUpdated() { this.ro.observe(this); this.addEventListener('mousedown', () => this.front()); }
  protected updated() { this.draw(); }
  front() { this.style.zIndex = String(1 + Math.max(0, ...[...this.ownerDocument.querySelectorAll<HTMLElement>('scope-window, mechanics-window, characteristic-window')].filter(w => w !== this).map(w => +w.style.zIndex))); }
  /** Schließen beendet eine laufende Messung: sicherer Stellwert, Echtzeit aus */
  close() { if (this.sweep?.running) this.stop(); this.ro.disconnect(); this.remove(); }
  get running() { return !!this.sweep?.running; }

  async start() {
    const s = settingsOf(this.host.params()), problem = settingsProblem(s);
    if (problem) { this.status = problem; return; }
    this.starting = true;
    this.status = 'Echtzeit starten …';
    let where: string | undefined;
    try { where = await this.host.start(); } finally { this.starting = false; }
    if (!where) { this.status = 'Echtzeit ließ sich nicht starten (Meldungen unten im Modell-Editor)'; return; }
    const sw = new Sweep(s);
    this.sweep = sw;
    memory.set(this.key, sw);
    const data = this.host.samples();
    this.lastT = data?.t.at(-1) ?? -Infinity;
    this.host.set(sw.start(Number.isFinite(this.lastT) ? this.lastT : 0));
    this.status = `Messung läuft${where}`;
  }

  /** Bei jedem Schritt der Echtzeit (model-app.ts): neue Messwerte verarbeiten, Stellwert nachführen, Grenzen prüfen */
  tick() {
    const sw = this.sweep;
    if (!sw?.running) return;
    if (!this.host.running()) { sw.abort('Echtzeit beendet (Verbindung verloren oder Modell geändert)'); this.ended(); return; }
    const d = this.host.samples();
    if (!d) return;
    let i = d.t.length;
    while (i > 0 && d.t[i - 1] > this.lastT) i--;
    const before = sw.u;
    for (; i < d.t.length && sw.running; i++) { this.lastT = d.t[i]; sw.feed(d.t[i], d.y[i]); }
    if (sw.u !== before) this.host.set(sw.u);
    if (!sw.running) { this.ended(); return; }
    if (performance.now() - this.drawn > 250) this.requestUpdate();
  }

  stop() {
    if (!this.sweep?.running) return;
    this.sweep.stop();
    this.ended();
  }

  private ended() {
    const sw = this.sweep!;
    this.host.set(sw.s.uSafe);
    this.host.finish(sw.message);
    this.status = sw.message;
    this.requestUpdate();
  }

  private draw() {
    const sw = this.sweep, [ct, cu] = [...this.querySelectorAll<HTMLCanvasElement>('.cw-plot canvas')];
    if (!ct?.clientWidth) return;
    this.drawn = performance.now();
    const style = styleFor(this.pos.style) ?? null, tr = sw?.trace ?? { t: [], y: [], u: [] };
    const every = Math.max(1, Math.ceil(tr.t.length / 3000)), pick = (a: number[]) => a.filter((_, i) => i % every === 0);
    const t0 = tr.t[0] ?? 0, tt = pick(tr.t).map(v => v - t0);
    drawPlot(ct, tr.t.length ? [{ x: tt, y: pick(tr.y), label: 'y' }, { x: tt, y: pick(tr.u), label: 'u', axis: 'right' }] : [],
      { style, title: 'Verlauf', xlabel: 't in s', ylabel: 'y', ylabel2: 'u', xUnit: 's', lines: this.limitLines() });
    const pts = sw?.points ?? [], series: PlotSeries[] = [];
    const up = pts.filter(p => p.dir === 'auf'), down = pts.filter(p => p.dir === 'ab');
    if (up.length) series.push({ x: up.map(p => p.u), y: up.map(p => p.y), label: 'Hinweg', style: 'o-', neg: up.map(p => p.sd), pos: up.map(p => p.sd) });
    if (down.length) series.push({ x: down.map(p => p.u), y: down.map(p => p.y), label: 'Rückweg', style: 's--' });
    if (sw?.running && tr.y.length) series.push({ x: [sw.u], y: [tr.y[tr.y.length - 1]], label: 'jetzt', style: 'x', nolegend: true });
    drawPlot(cu, series, { style, title: 'Kennlinie', xlabel: 'u', ylabel: 'y', lines: this.limitLines() });
  }

  private limitLines() {
    const s = settingsOf(this.host.params());
    return [...(s.yMax !== undefined ? [{ y: s.yMax, text: 'y Max', color: '#c00000' }] : []), ...(s.yMin !== undefined ? [{ y: s.yMin, text: 'y Min', color: '#c00000' }] : [])];
  }

  private field(f: typeof FIELDS[number]) {
    const raw = this.host.raw()[f.name], disabled = this.running || this.starting;
    if (f.check) return html`<label class="cw-check"><input type="checkbox" data-param=${f.name} ?disabled=${disabled} .checked=${Number(raw) > 0}
      @change=${(e: Event) => this.host.setParam(f.name, +(e.target as HTMLInputElement).checked)}> ${f.label}</label>`;
    return html`<label>${f.label}${f.unit ? html` <small>in ${f.unit}</small>` : nothing}<input type="text" data-param=${f.name} ?disabled=${disabled}
      .value=${typeof raw === 'number' ? num(raw, 12) : String(raw ?? '')} placeholder=${f.text ? 'leer: keine' : ''}
      @change=${(e: Event) => this.change(f, (e.target as HTMLInputElement).value)}></label>`;
  }

  private change(f: typeof FIELDS[number], text: string) {
    const t = text.trim(), n = Number(t.replace(',', '.'));
    // Textfelder (Grenzen) bleiben Text; Zahlenfelder: Zahl oder Ausdruck im Workspace
    // Leeres Zahlenfeld: wieder die Vorgabe
    this.host.setParam(f.name, f.text ? t : !t ? FALLBACK[f.name] ?? 0 : Number.isFinite(n) ? n : t);
    this.requestUpdate();
  }

  private moveWindow(e: MouseEvent, resize: boolean) {
    if (e.button || this.size === 'max' || (e.target as Element).closest('button')) return;
    e.preventDefault();
    const p = this.pos, box = this.parentElement!, w = this.ownerDocument.defaultView!;
    const move = (ev: MouseEvent) => {
      const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
      this.pos = resize ? { ...p, w: Math.max(520, p.w + dx), h: Math.max(360, p.h + dy) }
        : { ...p, x: Math.max(0, Math.min(box.clientWidth - 80, p.x + dx)), y: Math.max(0, Math.min(box.clientHeight - 30, p.y + dy)) };
    };
    const up = () => { w.removeEventListener('mousemove', move); w.removeEventListener('mouseup', up); if (this.pos !== p) this.onState(this.pos); };
    w.addEventListener('mousemove', move); w.addEventListener('mouseup', up);
  }

  private async pickStyle() {
    const before = this.pos.style;
    const r = await chooseStyle(this.ownerDocument, before, c => { this.pos = { ...this.pos, style: c?.path }; }, false);
    this.pos = { ...this.pos, style: r === undefined ? before : r?.path };
    this.onState(this.pos);
  }

  private async exportCsv(pts: SweepPoint[]) {
    try { this.status = `Gespeichert: ${await this.host.saveFile(`${this.name.replace(/[^\p{L}\p{N}_-]/gu, '_')}-kennlinie.csv`, csvOf(pts))}`; }
    catch (e) { this.status = `Speichern fehlgeschlagen: ${(e as Error).message}`; }
  }
  private async copyScript(pts: SweepPoint[]) {
    try { await navigator.clipboard.writeText(scriptOf(pts)); this.status = 'Skript in der Zwischenablage'; } catch { this.status = 'Zwischenablage nicht erreichbar'; }
  }

  private progress(sw: Sweep) {
    const learned = sw.learned !== undefined ? `, gelernt: eingeschwungen nach ${num(sw.learned, 2)} s` : sw.s.smart ? ', lernt noch' : '';
    return html`<div class="cw-progress"><progress max="1" .value=${sw.progress}></progress>
      <span>Stufe ${Math.min(sw.index + 1, sw.plan.length)} von ${sw.plan.length} · u = ${num(sw.u)} · Wartezeit je Stufe ${num(sw.wait, 3)} s${learned} · noch etwa ${duration(sw.remaining)}</span></div>`;
  }

  render() {
    const { x, y, w, h } = this.pos, full = this.size === 'max', sw = this.sweep, pts = sw?.points ?? [];
    Object.assign(this.style, full ? { left: '0', top: '0', width: '100%', height: '100%' } : { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const inv = inverseOf(pts), done = !!pts.length && !sw?.running;
    let problem: string | undefined;
    try { problem = settingsProblem(settingsOf(this.host.params())); } catch (e) { problem = (e as Error).message; }
    const b = (label: string, title: string, run: () => void, disabled = false, cls = '') =>
      html`<button class=${cls} title=${title} ?disabled=${disabled} @click=${run}>${label}</button>`;
    return html`
      <header @mousedown=${(e: MouseEvent) => this.moveWindow(e, false)} @dblclick=${() => (this.size = full ? 'normal' : 'max')}>
        <b>${this.name}</b>
        ${b('□', 'Maximieren', () => (this.size = full ? 'normal' : 'max'))}
        ${b('×', 'Schließen (eine laufende Messung endet mit dem sicheren Stellwert)', () => this.onClose())}</header>
      <nav>
        ${sw?.running ? b('■ Stopp', 'Messung beenden: sofort sicherer Stellwert, Echtzeit aus', () => this.stop(), false, 'cw-stop')
          : b('▶ Start', problem ?? 'Echtzeit starten und die Kennlinie messen', () => void this.start(), !!problem || this.starting, 'cw-start')}
        <i></i>${b('Stil …', 'Plot-Stil der beiden Diagramme', () => void this.pickStyle())}
        <span class="cw-hw">HW-Test ausstehend: an einer realen Strecke noch nicht erprobt</span>
      </nav>
      <div class="cw-body">
        <form class="cw-settings" @submit=${(e: Event) => e.preventDefault()}>${FIELDS.map(f => this.field(f))}
          ${problem ? html`<small class="cw-problem">${problem}</small>` : nothing}</form>
        <div class="cw-plots"><div class="cw-plot"><canvas></canvas></div><div class="cw-plot"><canvas></canvas></div></div>
      </div>
      ${sw?.running ? this.progress(sw) : nothing}
      ${pts.length ? html`<div class="cw-result">
        <table><thead><tr><th>u</th><th>y</th><th>Streuung</th><th>Wartezeit</th><th>Richtung</th></tr></thead>
          <tbody>${pts.map(p => html`<tr class=${p.steady ? '' : 'cw-unsteady'} title=${p.steady ? '' : 'Nicht eingeschwungen (Höchstwartezeit erreicht)'}><td>${num(p.u)}</td><td>${num(p.y, 5)}</td><td>${num(p.sd, 2)}</td><td>${num(p.wait, 3)} s</td><td>${p.dir}</td></tr>`)}</tbody></table>
        <div class="cw-export">
          ${b('CSV speichern', 'Messpunkte als CSV in den Projektordner', () => void this.exportCsv(pts), !done)}
          ${b('In den Workspace', 'Variablen kennlinie_u, kennlinie_y (und _ab für den Rückweg)', () => this.host.toWorkspace(scriptOf(pts, 'kennlinie', false)), !done)}
          ${b('Als Block „Kennlinie“', 'Block „Kennlinie“ (Lookup) mit u → y ins Modell, Mittel aus Hin- und Rückweg', () => { const l = lookupOf(pts); this.host.exportBlock('Kennlinie', l.x, l.y); }, !done)}
          ${b('Umkehrkennlinie als Block', inv ? 'Block „Kennlinie“ mit y → u ins Modell (Linearisierung vor dem Stellglied)' : 'Nur bei streng monotoner Kennlinie', () => inv && this.host.exportBlock('Umkehrkennlinie', inv.x, inv.y), !done || !inv)}
          ${b('Skript kopieren', 'C#-Skript mit den Messpunkten und dem Diagramm in die Zwischenablage', () => void this.copyScript(pts), !done)}
        </div></div>` : nothing}
      <footer>${this.status || (sw?.notes.length ? sw.notes.at(-1) : 'Eingang y vom Messglied, Ausgang u ans Stellglied. Start misst in Echtzeit mit dem verbundenen Gerät')}${sw?.notes.length ? html` <span class="cw-notes" title=${sw.notes.join('\n')}>(${sw.notes.length} Hinweis${sw.notes.length > 1 ? 'e' : ''})</span>` : nothing}</footer>
      ${full ? nothing : html`<span class="sw-grip" @mousedown=${(e: MouseEvent) => this.moveWindow(e, true)}></span>`}`;
  }
}

declare global { interface HTMLElementTagNameMap { 'characteristic-window': CharacteristicWindow } }
