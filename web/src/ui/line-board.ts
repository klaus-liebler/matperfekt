// Bedienung über laufenden Messwerten, gemeinsam für die Ansichten der Leistungsmesser (power-view.ts, ppk2-view.ts):
// Filterwahl, Zeichenwerkzeuge, Grenz-, Warn- und Alarmlinien mit Statistik, Farbe und Ton, zwei Messlinien.
// Rechnen tun hw/signal-filter.ts und hw/limits.ts; die Ansicht zeichnet die Verläufe und reicht die Achsen herein.
import { html, nothing, type TemplateResult } from 'lit';
import { log } from '../log';
import { FILTERS, SENSITIVITIES, type FilterKind, type FilterSettings } from '../hw/signal-filter';
import { LIMIT_LABEL, type LimitLine, type LimitMonitor, type LimitRole } from '../hw/limits';
import { beep, unlockSound } from './alarm-sound';
import { DrawTools, type DrawAxis } from './draw-tools';
import { paintDrawings, validDrawings, type Drawing } from './drawings';
import { saveImage } from './export-image';
import type { Ctx2D } from './scope';
import { toolIcon } from './tool-icons';

/** Was die Messung können muss (hw/power-meter.ts, hw/power-profiler.ts) */
export interface LineSource {
  readonly limits: LimitMonitor;
  readonly filter: FilterSettings;
  readonly limitsRaw: boolean;
  setFilter(f: FilterSettings): void;
  setLimits(lines: LimitLine[], raw?: boolean): void;
}
export interface LineBoardHost {
  source: LineSource;
  /** Name im Protokoll, Vorsilbe im Browser-Speicher, Dateiname der Bilder */
  title: string; key: string; file: string;
  /** Verläufe von oben; scale: Wert im Diagramm je Wert der Messung (mA im Bild, A in der Messung: 1000) */
  channels: { label: string; unit: string; scale?: number }[];
  taus: number[];
  filter: FilterSettings;
  canvas(): HTMLCanvasElement | undefined;
  /** Ende der Messwerte in s */
  end(): number;
  /** Verläufe zeichnen, ohne Zeichnungen */
  paint(g: Ctx2D, w: number, h: number, cursors?: [number, number]): DrawAxis[];
  update(): void;
}

const stored = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return undefined; } };
const fmt = (v: number, digits: number) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const value = (v: number) => v.toLocaleString('de-DE', { maximumSignificantDigits: 4 });
export const duration = (s: number) => s < 0.1 ? `${value(s * 1000)} ms` : s < 60 ? `${fmt(s, s < 10 ? 2 : 1)} s` : `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ''}${Math.floor(s / 60) % 60} min ${Math.floor(s % 60)} s`;

export class LineBoard {
  /** Rohwerte blass hinter den gefilterten */
  ghost = false;
  cursors?: [number, number];
  axes: DrawAxis[] = [];
  /** Zeichnungen je Verlauf; Waagrechte und Grenzlinien bleiben gemerkt */
  private drawings: Drawing[][];
  readonly tools: DrawTools;

  constructor(private h: LineBoardHost) {
    const d = stored(`${h.key}.lines`);
    this.drawings = h.channels.map((_, k) => validDrawings(d) ? d[k] ?? [] : []);
    this.tools = new DrawTools({ axes: () => this.axes, get: () => this.drawings, set: l => { this.drawings = l; this.linesChanged(); }, redraw: () => { this.draw(); h.update(); } });
  }
  private get muted() { return localStorage.getItem(`${this.h.key}.mute`) === '1'; }
  private scale(channel: number) { return this.h.channels[channel].scale ?? 1; }

  /** Beim Öffnen der Ansicht: gemerkte Einstellungen anwenden, Ton und Meldungen anschließen (bleiben, wenn die andere Ansicht vorn ist) */
  connect(view: HTMLElement) {
    const { source, channels, key, title, taus } = this.h, logged = new Map<string, number>();
    source.limits.onBeep = level => { if (!this.muted) beep(level); };
    source.limits.onViolation = ({ line }, v) => {
      const c = channels[line.channel], s = this.scale(line.channel), id = `${line.channel} ${line.role}`, now = performance.now();
      if (now - (logged.get(id) ?? -Infinity) < 5000) return; // am Rand hin und her: nicht jede einzelne
      logged.set(id, now);
      log(title, `${LIMIT_LABEL[line.role]}: ${c.label} ${value(v * s)} ${c.unit} ${line.under ? 'unter' : 'über'} ${value(line.y * s)} ${c.unit}`, line.role === 'alarm' ? 'error' : 'warn');
    };
    view.addEventListener('pointerdown', unlockSound);
    unlockSound(); // die Ansicht öffnet sich nach einem Klick
    const f = stored(`${key}.filter`) as FilterSettings | null | undefined;
    source.setFilter(f && FILTERS.some(x => x.kind === f.kind) && taus.includes(f.tau) && SENSITIVITIES.some(([k]) => k === f.k) ? f : this.h.filter);
    this.linesChanged(localStorage.getItem(`${key}.limitsRaw`) === '1');
  }

  draw() {
    const c = this.h.canvas();
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d')!;
    c.width = w * dpr; c.height = h * dpr;
    g.scale(dpr, dpr);
    this.axes = this.h.paint(g, w, h, this.cursors);
    for (const a of this.axes) this.tools.paint(g, a.index, a.plotted, a.curves, { xUnit: ' s' });
  }
  private image(kind: 'png' | 'svg' | 'pdf') {
    const c = this.h.canvas()!, w = c.clientWidth, h = c.clientHeight;
    void saveImage(kind, this.h.file, w, h, g => { for (const a of this.h.paint(g, w, h)) paintDrawings(g, a.plotted, this.drawings[a.index] ?? [], a.curves, { xUnit: ' s' }); });
  }
  /** Lage der Waagrechten eines Verlaufs: gehören mit ins Bild */
  levels(channel: number) { return (this.drawings[channel] ?? []).flatMap(d => d.kind === 'hline' ? d.y : []); }

  /** Linien merken und der Messung geben */
  private linesChanged(raw?: boolean) {
    const keep = this.h.channels.map((_, k) => (this.drawings[k] ?? []).filter(d => d.kind === 'hline'));
    localStorage.setItem(`${this.h.key}.lines`, JSON.stringify(keep));
    this.h.source.setLimits(keep.flatMap((list, channel) => list.flatMap((d): LimitLine[] => d.kind === 'hline' && d.role ? [{ channel, y: d.y / this.scale(channel), role: d.role, under: d.under }] : [])), raw);
  }
  /** Linie aus der Tabelle ändern (ohne change: löschen) */
  private edit(channel: number, index: number, change?: Partial<{ role: LimitRole; under: boolean; y: number }>) {
    this.drawings = this.h.channels.map((_, k) => (this.drawings[k] ?? []).flatMap((d, i) => k !== channel || i !== index ? [d] : change && d.kind === 'hline' ? [{ ...d, ...change }] : []));
    this.tools.selected = undefined;
    this.linesChanged();
    this.h.update();
  }
  private setFilter(f: Partial<FilterSettings>) { const n = { ...this.h.source.filter, ...f }; localStorage.setItem(`${this.h.key}.filter`, JSON.stringify(n)); this.h.source.setFilter(n); }

  private measure() {
    const p = this.axes[0]?.plotted;
    if (!p) return;
    const a = Math.max(0, p.xlim[0]), b = Math.min(p.xlim[1], this.h.end() || p.xlim[1]);
    this.cursors = this.cursors ? undefined : [a + (b - a) / 3, a + (b - a) * 2 / 3];
    this.h.update();
  }
  /** Maus im Diagramm: erst Zeichnungen, dann die nähere Messlinie (reach: höchstens so viele Pixel entfernt). true: verbraucht */
  down(e: MouseEvent, reach = Infinity): boolean {
    const c = this.h.canvas()!, p = this.axes[0]?.plotted;
    if (this.tools.down(e, c)) return true;
    if (!this.cursors || !p || e.button) return false;
    const left = () => c.getBoundingClientRect().left, at = (ev: MouseEvent) => this.axes[0].plotted.x(ev.clientX - left());
    const far = this.cursors.map(t => Math.abs(p.px(t) - (e.clientX - left()))), i = far[0] <= far[1] ? 0 : 1;
    if (far[i] > reach) return false;
    e.preventDefault();
    const move = (ev: MouseEvent) => { const n = [...this.cursors!] as [number, number]; n[i] = at(ev); this.cursors = n; this.h.update(); };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
    move(e); addEventListener('mousemove', move); addEventListener('mouseup', up);
    return true;
  }
  dblclick(e: MouseEvent) { this.tools.dblclick(e, this.h.canvas()!); }
  key(e: KeyboardEvent) { if (this.tools.key(e)) { e.preventDefault(); e.stopPropagation(); } }
  hint(e: MouseEvent) { return this.tools.hint(e, this.h.canvas()!); }

  /** Klasse für den Hintergrund des Diagramms */
  get signal() { const l = this.h.source.limits.level; return l === 2 ? 'pw-alarm' : l === 1 ? 'pw-warn' : ''; }

  /** Zeile mit Filter und Ton */
  filterBar(note: unknown = nothing): TemplateResult {
    const { source, taus, update } = this.h, f = source.filter, info = FILTERS.find(x => x.kind === f.kind)!, pick = (e: Event) => (e.target as HTMLSelectElement).value, on = (e: Event) => (e.target as HTMLInputElement).checked;
    return html`<div class="can-bar">
      <label title=${info.title}>Filter <select class="pw-filter" @change=${(e: Event) => this.setFilter({ kind: pick(e) as FilterKind })}>${FILTERS.map(x => html`<option value=${x.kind} title=${x.title} ?selected=${x.kind === f.kind}>${x.label}</option>`)}</select></label>
      ${f.kind === 'none' ? nothing : html`<label title="Glättungszeit: länger ist ruhiger">über <select class="pw-tau" @change=${(e: Event) => this.setFilter({ tau: +pick(e) })}>${taus.map(t => html`<option value=${t} ?selected=${t === f.tau}>${t < 0.1 ? `${t * 1000} ms` : `${t.toLocaleString('de-DE')} s`}</option>`)}</select></label>`}
      ${info.sensitive ? html`<label title="Wie weit ein Wert aus dem Rauschen ragen muss, um als Sprung zu gelten. fein: auch kleine, grob: nur große">Sprünge <select @change=${(e: Event) => this.setFilter({ k: +pick(e) })}>${SENSITIVITIES.map(([k, label]) => html`<option value=${k} ?selected=${k === f.k}>${label}</option>`)}</select></label>` : nothing}
      ${f.kind === 'none' ? nothing : html`<label title="Ungefilterte Messwerte blass dahinter"><input type="checkbox" .checked=${this.ghost} @change=${(e: Event) => { this.ghost = on(e); update(); }}> Rohwerte dahinter</label>
        <label title="Grenz-, Warn- und Alarmlinien mit jedem Rohwert vergleichen: Auch kurze, weggefilterte Spitzen lösen aus"><input type="checkbox" .checked=${source.limitsRaw} @change=${(e: Event) => { const raw = on(e); localStorage.setItem(`${this.h.key}.limitsRaw`, raw ? '1' : '0'); this.linesChanged(raw); }}> Linien prüfen Rohwerte</label>`}
      <label title="Warn- und Alarmton"><input type="checkbox" class="pw-sound" .checked=${!this.muted} @change=${(e: Event) => { localStorage.setItem(`${this.h.key}.mute`, on(e) ? '0' : '1'); if (on(e)) beep(1); update(); }}> Ton</label>
      ${note}
      ${this.signal ? html`<b class="pw-signal" role="alert">${source.limits.level === 2 ? 'ALARM' : 'WARNUNG'}</b>` : nothing}
    </div>`;
  }
  /** Zeile mit Linien, Messlinien und Zeichenwerkzeugen */
  toolBar(): TemplateResult {
    return html`<div class="sa-fig-tools pw-tools">${this.tools.limitBar()}<i></i><button class="has-icon ${this.cursors ? 'on' : ''}" title="Messen: zwei senkrechte Messlinien zum Ziehen, mit Werten, Differenz, Mittel, Minimum und Maximum. Am besten bei angehaltener Anzeige." @click=${() => this.measure()}>${toolIcon('Messen')}Messen</button><i></i>${this.tools.toolbar('', () => this.h.canvas(), kind => this.image(kind))}</div>`;
  }
  /** Tabelle der Grenz-, Warn- und Alarmlinien */
  limitTable(): TemplateResult | typeof nothing {
    const stats = [...this.h.source.limits.stats], rows: TemplateResult[] = [];
    this.h.channels.forEach((c, channel) => (this.drawings[channel] ?? []).forEach((d, index) => {
      if (d.kind !== 'hline' || !d.role) return;
      const s = stats.shift();
      if (!s) return;
      const share = (t: number) => s.total ? `${duration(t)} (${fmt(100 * t / s.total, 1)} %)` : '–';
      rows.push(html`<tr class=${s.violated ? `pw-row-${d.role}` : ''}>
        <td>${c.label}</td>
        <td><select aria-label="Art der Linie" @change=${(e: Event) => this.edit(channel, index, { role: (e.target as HTMLSelectElement).value as LimitRole })}>${(Object.keys(LIMIT_LABEL) as LimitRole[]).map(r => html`<option value=${r} ?selected=${r === d.role}>${LIMIT_LABEL[r]}</option>`)}</select></td>
        <td><select aria-label="Verletzt bei" @change=${(e: Event) => this.edit(channel, index, { under: (e.target as HTMLSelectElement).value === 'u' })}><option value="o" ?selected=${!d.under}>über</option><option value="u" ?selected=${!!d.under}>unter</option></select></td>
        <td><input type="number" step="any" aria-label="Wert der Linie" .value=${String(+d.y.toPrecision(5))} @change=${(e: Event) => { const v = (e.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) this.edit(channel, index, { y: v }); }}> ${c.unit}</td>
        <td>${share(s.above)}</td><td>${share(s.below)}</td><td>${s.hits}</td><td>${s.hits ? duration(s.longest) : '–'}</td><td>${s.worst === undefined ? '–' : `${value(s.worst * this.scale(channel))} ${c.unit}`}</td>
        <td><button class="ui-btn" title="Linie löschen" @click=${() => this.edit(channel, index)}>×</button></td></tr>`);
    }));
    return rows.length ? html`<div class="pw-limits"><table class="log-table"><thead><tr><th>Größe</th><th>Linie</th><th>verletzt</th><th>Wert</th><th>Zeit darüber</th><th>Zeit darunter</th><th title="Wie oft eine Verletzung begann">Verletzungen</th><th>längste</th><th title="Am weitesten jenseits der Linie">Extremwert</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : nothing;
  }
}
