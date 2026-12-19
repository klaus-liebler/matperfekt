// Bedienung über laufenden Messwerten, gemeinsam für die Ansichten der Leistungsmesser (power-view.ts, ppk2-view.ts):
// Filterwahl, Zeichenwerkzeuge, Grenz-, Warn- und Alarmlinien mit Statistik, Farbe und Ton, zwei Messlinien, nach dem Stoppen Statistikbereiche.
// Rechnen tun hw/signal-filter.ts und hw/limits.ts; die Ansicht zeichnet die Verläufe und reicht die Achsen herein.
import { html, nothing, type TemplateResult } from 'lit';
import { log } from '../log';
import { FILTERS, SENSITIVITIES, type FilterKind, type FilterSettings } from '../hw/signal-filter';
import { LIMIT_LABEL, type LimitLine, type LimitMonitor, type LimitRole, type LimitStats, type RangeStats } from '../hw/limits';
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
  /** Aufzeichnung da und beendet */
  readonly stopped: boolean;
  /** ändert sich, wenn Kennzahlen von Bereichen neu zu rechnen sind */
  readonly revision: number;
  rangeLimits(a: number, b: number): LimitStats[];
  rangeStats(a: number, b: number): RangeStats | undefined;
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
  /** Beschriftung in der Statistik: Wert einer Messgröße, Ladung in As, Energie in J */
  show: { value(channel: number, v: number): string; charge(v: number): string; energy(v: number): string };
  /** Ausgewählter Ausschnitt in s, der zum Statistikbereich werden kann */
  selection?(): [number, number] | undefined;
  /** Verläufe zeichnen, ohne Zeichnungen */
  paint(g: Ctx2D, w: number, h: number, cursors?: [number, number]): DrawAxis[];
  update(): void;
}

const stored = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return undefined; } };
const fmt = (v: number, digits: number) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const value = (v: number) => v.toLocaleString('de-DE', { maximumSignificantDigits: 4 });
export const duration = (s: number) => s < 0.1 ? `${value(s * 1000)} ms` : s < 60 ? `${fmt(s, s < 10 ? 2 : 1)} s` : `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ''}${Math.floor(s / 60) % 60} min ${Math.floor(s % 60)} s`;

/** Statistikbereich in s */
interface Range { id: number; a: number; b: number; name: string }
interface RangeResult { key: string; stats?: RangeStats; limits: LimitStats[] }
const RANGE_COLORS = ['124,58,237', '8,145,178', '219,39,119', '101,163,13', '234,88,12'];
const rangeColor = (r: Range) => RANGE_COLORS[(r.id - 1) % RANGE_COLORS.length];
const EDGE_PX = 5;
/** „0,1 A“ und „0,2 A“: gleiche Einheit nur einmal */
const spread = (a: string, b: string) => `${a.split(' ')[1] === b.split(' ')[1] ? a.split(' ')[0] : a} … ${b}`;

export class LineBoard {
  ranges: Range[] = [];
  /** Nächstes Ziehen im Diagramm legt einen Bereich an */
  private adding = false;
  private dragging = false;
  private ids = 0;
  private results = new Map<number, RangeResult>();
  private wasStopped?: boolean;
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

  /** Vor jedem Zeichnen der Ansicht. true: Aufzeichnung wurde gerade beendet. Eine neue Aufzeichnung verwirft die Bereiche. */
  sync(): boolean {
    const stopped = this.h.source.stopped, ended = stopped && this.wasStopped === false;
    if (!stopped) { this.ranges = []; this.ids = 0; this.results.clear(); this.adding = false; }
    this.wasStopped = stopped;
    return ended;
  }

  draw() {
    const c = this.h.canvas();
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d')!;
    c.width = w * dpr; c.height = h * dpr;
    g.scale(dpr, dpr);
    this.axes = this.h.paint(g, w, h, this.cursors);
    this.paintRanges(g, this.axes);
    for (const a of this.axes) this.tools.paint(g, a.index, a.plotted, a.curves, { xUnit: ' s' });
  }
  private image(kind: 'png' | 'svg' | 'pdf') {
    const c = this.h.canvas()!, w = c.clientWidth, h = c.clientHeight;
    void saveImage(kind, this.h.file, w, h, g => { const axes = this.h.paint(g, w, h); this.paintRanges(g, axes); for (const a of axes) paintDrawings(g, a.plotted, this.drawings[a.index] ?? [], a.curves, { xUnit: ' s' }); });
  }
  private title(r: Range) { return r.name || `Bereich ${r.id}`; }
  private paintRanges(g: Ctx2D, axes: DrawAxis[]) {
    axes.forEach(({ plotted: p }, row) => this.ranges.forEach(r => {
      const { x, y, w, h } = p.area, a = Math.max(x, p.px(r.a)), b = Math.min(x + w, p.px(r.b)), color = rangeColor(r);
      if (b < a) return;
      g.fillStyle = `rgba(${color},0.13)`; g.fillRect(a, y, b - a, h);
      g.fillStyle = `rgb(${color})`;
      for (const t of [r.a, r.b]) { const px = p.px(t); if (px >= x && px <= x + w) g.fillRect(px - 0.5, y, 1, h); }
      if (row) return;
      g.font = '11px sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(a + 2, y + 1, g.measureText(this.title(r)).width + 4, 13);
      g.fillStyle = `rgb(${color})`; g.fillText(this.title(r), a + 4, y + 11);
    }));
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
  /** Knopf „Statistikbereich“: eine Auswahl sofort, sonst den nächsten im Diagramm gezogenen Ausschnitt */
  private chooseRange() {
    const s = this.h.selection?.();
    this.tools.tool = undefined;
    if (s && s[1] > s[0]) this.ranges = [...this.ranges, { id: ++this.ids, a: s[0], b: s[1], name: '' }];
    else this.adding = !this.adding;
    this.h.update();
  }
  private changeRange(id: number, change?: Partial<Range>) {
    const end = this.h.end(), clip = (t: number) => Math.max(0, Math.min(end, t));
    this.ranges = this.ranges.flatMap(r => {
      if (r.id !== id) return [r];
      if (!change) return [];
      const n = { ...r, ...change };
      return [{ ...n, a: clip(Math.min(n.a, n.b)), b: clip(Math.max(n.a, n.b)) }];
    });
    if (!change) this.results.delete(id);
    this.h.update();
  }
  /** Neuen Bereich aufziehen oder eine Kante verschieben; true: verbraucht */
  private downRange(e: MouseEvent): boolean {
    const c = this.h.canvas()!, p = this.axes[0]?.plotted;
    if (!p || e.button || this.tools.tool || !this.h.source.stopped) return false;
    const x = (m: MouseEvent) => m.clientX - c.getBoundingClientRect().left, x0 = e.clientX, fresh = this.adding;
    let id = this.ids + 1, anchor = p.x(x(e));
    if (!fresh) {
      const edges = this.ranges.flatMap(r => [{ id: r.id, t: r.a, other: r.b }, { id: r.id, t: r.b, other: r.a }]).map(k => ({ ...k, d: Math.abs(p.px(k.t) - x(e)) })).sort((a, b) => a.d - b.d);
      if (!edges.length || edges[0].d > EDGE_PX) return false;
      id = edges[0].id; anchor = edges[0].other;
    }
    e.preventDefault(); c.focus();
    const move = (m: MouseEvent) => {
      if (!this.dragging) {
        if (Math.abs(m.clientX - x0) <= 3) return;
        if (fresh) { this.ids = id; this.ranges = [...this.ranges, { id, a: anchor, b: anchor, name: '' }]; }
        this.dragging = true;
      }
      this.changeRange(id, { a: anchor, b: p.x(x(m)) });
    };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); if (this.dragging) this.adding = false; this.dragging = false; this.h.update(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
    return true;
  }
  /** Kennzahlen eines Bereichs (0: ganze Aufzeichnung); beim Ziehen bleiben die alten stehen */
  private result(id: number, a: number, b: number): RangeResult {
    const key = `${a} ${b} ${this.h.source.revision}`, old = this.results.get(id);
    if (old && (old.key === key || this.dragging)) return old;
    const n: RangeResult = { key, stats: this.h.source.rangeStats(a, b), limits: id ? this.h.source.rangeLimits(a, b) : [] };
    this.results.set(id, n);
    return n;
  }
  /** Mausrad: neuer Ausschnitt, gedehnt um die Mausposition, mit Umschalt verschoben. undefined: ganze Aufzeichnung */
  wheel(e: WheelEvent, [a, b]: [number, number], min: number): [number, number] | undefined {
    const p = this.axes[0]?.plotted, delta = e.deltaY || e.deltaX; // mit Umschalt rollen manche Browser waagrecht
    if (!p) return [a, b];
    if (e.shiftKey) { const d = (b - a) * 0.15 * Math.sign(delta); return [a + d, b + d]; }
    const at = p.x(e.offsetX), len = Math.max(min, (b - a) * (delta > 0 ? 1.25 : 0.8));
    if (len >= this.h.end() && delta > 0) return undefined;
    const from = at - (at - a) / (b - a) * len;
    return [from, from + len];
  }

  /** Maus im Diagramm: erst Zeichnungen und Statistikbereiche, dann die nähere Messlinie (reach: höchstens so viele Pixel entfernt). true: verbraucht */
  down(e: MouseEvent, reach = Infinity): boolean {
    const c = this.h.canvas()!, p = this.axes[0]?.plotted;
    if ((this.adding && this.downRange(e)) || this.tools.down(e, c) || this.downRange(e)) return true;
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
  key(e: KeyboardEvent) {
    const cancel = e.key === 'Escape' && this.adding;
    if (cancel) { this.adding = false; this.h.update(); }
    if (cancel || this.tools.key(e)) { e.preventDefault(); e.stopPropagation(); }
  }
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
    return html`<div class="sa-fig-tools pw-tools">${this.tools.limitBar()}<i></i><button class="has-icon ${this.cursors ? 'on' : ''}" title="Messen: zwei senkrechte Messlinien zum Ziehen, mit Werten, Differenz, Mittel, Minimum und Maximum. Am besten bei angehaltener Anzeige." @click=${() => this.measure()}>${toolIcon('Messen')}Messen</button>
      <button class="has-icon pw-range-add ${this.adding ? 'on' : ''}" ?disabled=${!this.h.source.stopped} title="Statistikbereich: Zeitbereich im Diagramm aufziehen, für den alle Statistiken getrennt gerechnet werden; beliebig viele, Kanten lassen sich verschieben. Geht nach dem Stoppen der Aufzeichnung." @click=${() => this.chooseRange()}>${toolIcon('Statistikbereich')}Statistikbereich</button><i></i>${this.tools.toolbar('', () => this.h.canvas(), kind => this.image(kind))}</div>`;
  }
  /** Feld mit den Momentanwerten offen (bleibt gemerkt) */
  get valuesOpen() { return localStorage.getItem(`${this.h.key}.values`) !== '0'; }
  private openValues(on: boolean) { localStorage.setItem(`${this.h.key}.values`, on ? '1' : '0'); this.h.update(); }
  valuesToggle() { return html`<label title="Feld mit den Momentanwerten zeigen"><input type="checkbox" class="pw-values-on" .checked=${this.valuesOpen} @change=${(e: Event) => this.openValues((e.target as HTMLInputElement).checked)}> Momentanwerte</label>`; }
  valuesClose() { return html`<button class="pw-values-off" title="Momentanwerte schließen; wieder öffnen mit dem Häkchen „Momentanwerte“ oben" aria-label="Momentanwerte schließen" @click=${() => this.openValues(false)}>×</button>`; }

  /** Nach dem Stoppen: Kennzahlen der ganzen Aufzeichnung und je Statistikbereich */
  rangeTable(): TemplateResult | typeof nothing {
    if (!this.h.source.stopped) return nothing;
    const { channels, show } = this.h, end = this.h.end();
    const time = (r: Range, k: 'a' | 'b') => html`<input type="number" step="any" aria-label="${k === 'a' ? 'Beginn' : 'Ende'} in s" .value=${String(+r[k].toFixed(5))} @change=${(e: Event) => { const v = (e.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) this.changeRange(r.id, { [k]: v }); }}> s`;
    const cells = ({ stats: s }: RangeResult) => html`${channels.map((_, k) => html`<td>${s ? show.value(k, s.values[k].mean) : '–'}</td><td>${s ? spread(show.value(k, s.values[k].min), show.value(k, s.values[k].max)) : '–'}</td>`)}<td>${s ? show.charge(s.charge) : '–'}</td><td>${s ? show.energy(s.energy) : '–'}</td>`;
    return html`<div class="pw-ranges"><table class="log-table"><thead><tr><th>Statistik</th><th>von</th><th>bis</th><th>Dauer</th>${channels.map(c => html`<th>${c.label} (Mittel)</th><th>min … max</th>`)}<th>Ladung</th><th>Energie</th><th></th></tr></thead><tbody>
      <tr><td><b>Gesamt</b></td><td>0 s</td><td>${duration(end)}</td><td>${duration(end)}</td>${cells(this.result(0, 0, end))}<td></td></tr>
      ${this.ranges.map(r => html`<tr><td><span class="pw-dot" style="background:rgb(${rangeColor(r)})"></span><input class="pw-name" aria-label="Name des Bereichs" placeholder="Bereich ${r.id}" .value=${r.name} @change=${(e: Event) => this.changeRange(r.id, { name: (e.target as HTMLInputElement).value.trim() })}></td>
        <td>${time(r, 'a')}</td><td>${time(r, 'b')}</td><td>${duration(r.b - r.a)}</td>${cells(this.result(r.id, r.a, r.b))}<td><button class="ui-btn" title="Bereich löschen" @click=${() => this.changeRange(r.id)}>×</button></td></tr>`)}
    </tbody></table></div>`;
  }

  /** Tabelle der Grenz-, Warn- und Alarmlinien; mit Statistikbereichen hat jede Linie eine Zeile je Bereich */
  limitTable(): TemplateResult | typeof nothing {
    const stats = [...this.h.source.limits.stats], rows: TemplateResult[] = [], parts = this.ranges.map(r => ({ r, limits: this.result(r.id, r.a, r.b).limits }));
    let line = -1;
    this.h.channels.forEach((c, channel) => (this.drawings[channel] ?? []).forEach((d, index) => {
      if (d.kind !== 'hline' || !d.role) return;
      const s = stats.shift();
      line++;
      if (!s) return;
      const result = (s: LimitStats) => {
        const share = (t: number) => s.total ? `${duration(t)} (${fmt(100 * t / s.total, 1)} %)` : '–';
        return html`<td>${share(s.above)}</td><td>${share(s.below)}</td><td>${s.hits}</td><td>${s.hits ? duration(s.longest) : '–'}</td><td>${s.worst === undefined ? '–' : `${value(s.worst * this.scale(channel))} ${c.unit}`}</td>`;
      };
      rows.push(html`<tr class=${s.violated ? `pw-row-${d.role}` : ''}>
        <td>${c.label}</td>
        <td><select aria-label="Art der Linie" @change=${(e: Event) => this.edit(channel, index, { role: (e.target as HTMLSelectElement).value as LimitRole })}>${(Object.keys(LIMIT_LABEL) as LimitRole[]).map(r => html`<option value=${r} ?selected=${r === d.role}>${LIMIT_LABEL[r]}</option>`)}</select></td>
        <td><select aria-label="Verletzt bei" @change=${(e: Event) => this.edit(channel, index, { under: (e.target as HTMLSelectElement).value === 'u' })}><option value="o" ?selected=${!d.under}>über</option><option value="u" ?selected=${!!d.under}>unter</option></select></td>
        <td><input type="number" step="any" aria-label="Wert der Linie" .value=${String(+d.y.toPrecision(5))} @change=${(e: Event) => { const v = (e.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) this.edit(channel, index, { y: v }); }}> ${c.unit}</td>
        ${parts.length ? html`<td>Gesamt</td>` : nothing}${result(s)}
        <td><button class="ui-btn" title="Linie löschen" @click=${() => this.edit(channel, index)}>×</button></td></tr>`);
      for (const { r, limits } of parts) if (limits[line]) rows.push(html`<tr class="pw-part"><td colspan="4"></td><td><span class="pw-dot" style="background:rgb(${rangeColor(r)})"></span>${this.title(r)}</td>${result(limits[line])}<td></td></tr>`);
    }));
    return rows.length ? html`<div class="pw-limits"><table class="log-table"><thead><tr><th>Größe</th><th>Linie</th><th>verletzt</th><th>Wert</th>${parts.length ? html`<th>Bereich</th>` : nothing}<th>Zeit darüber</th><th>Zeit darunter</th><th title="Wie oft eine Verletzung begann">Verletzungen</th><th>längste</th><th title="Am weitesten jenseits der Linie">Extremwert</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : nothing;
  }
}
