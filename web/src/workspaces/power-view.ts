// Ansicht „USB-Leistungsmesser“ im Tab „Gerät“ (docs/alientek-c2.md): Messwerte, Verläufe von U, I, P und die Rohdaten
// zum Prüfen der Offsets. Logik in hw/power-meter.ts; gezeichnet wird mit ui/scope.ts wie beim Scope.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { log } from '../log';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import { reduce } from '../can/signals';
import { drawPlotOn, type Ctx2D } from '../ui/scope';
import { download, saveImage } from '../ui/export-image';
import { DrawTools, type DrawAxis } from '../ui/draw-tools';
import { paintDrawings, validDrawings, type Drawing } from '../ui/drawings';
import { measureTable } from '../ui/measure-table';
import { toolIcon } from '../ui/tool-icons';
import { beep, unlockSound } from '../ui/alarm-sound';
import { C2_FIELDS, fieldValue, hexByte, hexText } from '../hw/alientek-c2';
import { CHANNELS, powerMeter as meter, type RawPacket } from '../hw/power-meter';
import { FILTERS, SENSITIVITIES, TAUS, type FilterKind, type FilterSettings } from '../hw/signal-filter';
import { LIMIT_LABEL, type LimitLine, type LimitRole } from '../hw/limits';

const WINDOWS = [10, 30, 60, 300, 0];
const fmt = (v: number | undefined, digits: number) => v === undefined ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const RAW_ROWS = 200;
const FILTER_KEY = 'mp.c2.filter', LINES_KEY = 'mp.c2.lines', RAW_KEY = 'mp.c2.limitsRaw', MUTE_KEY = 'mp.c2.mute';
/** Kleinster gezeigter Bereich je Verlauf: sonst füllt die letzte Stelle eines ruhigen Signals das Bild */
const MIN_SPAN = [0.05, 0.01, 0.05];
const COLORS = ['#2563eb', '#d97706', '#16a34a'];
const stored = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return undefined; } };
/** Gemerkter Filter; beim ersten Mal der Sprungfilter */
function storedFilter(): FilterSettings {
  const f = stored(FILTER_KEY) as FilterSettings | null | undefined;
  return f && FILTERS.some(x => x.kind === f.kind) && TAUS.includes(f.tau) && SENSITIVITIES.some(([k]) => k === f.k) ? f : { kind: 'step', tau: 0.5, k: 4 };
}
const duration = (s: number) => s < 60 ? `${fmt(s, s < 10 ? 2 : 1)} s` : `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ''}${Math.floor(s / 60) % 60} min ${Math.floor(s % 60)} s`;

@customElement('power-view')
export class PowerView extends LitElement {
  @property({ attribute: false }) close!: () => void;
  @state() private tick = 0;
  @state() private span = 30;
  @state() private raw = false;
  @state() private onlyOdd = false;
  /** Angehaltene Anzeige: rechter Rand, Rohdaten und letztes Paket; gemessen wird weiter */
  @state() private frozen?: { end: number; raw: RawPacket[]; data?: Uint8Array };
  /** Rohwerte blass hinter den gefilterten */
  @state() private ghost = false;
  @state() private muted = localStorage.getItem(MUTE_KEY) === '1';
  @state() private cursors?: [number, number];
  /** Zeichnungen je Verlauf (Spannung, Strom, Leistung); Waagrechte und Grenzlinien bleiben gemerkt */
  private drawings: Drawing[][] = (() => { const d = stored(LINES_KEY); return validDrawings(d) ? d.slice(0, 3) : []; })();
  private axes: DrawAxis[] = [];
  readonly tools = new DrawTools({
    axes: () => this.axes,
    get: () => this.drawings,
    set: d => { this.drawings = d; this.linesChanged(); },
    redraw: () => { this.draw(); this.requestUpdate(); },
  });
  @query('canvas') private canvas?: HTMLCanvasElement;
  private timer = 0;
  private off?: () => void;
  private ro = new ResizeObserver(() => this.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.timer = window.setInterval(() => { if (this.offsetParent) this.tick++; }, 200);
    this.off = meter.onChange(() => this.tick++);
    meter.limits.onBeep = level => { if (!this.muted) beep(level); };
    meter.limits.onViolation = ({ line }, v) => {
      const c = CHANNELS[line.channel], key = `${line.channel} ${line.role}`, now = performance.now();
      if (now - (this.logged.get(key) ?? -Infinity) < 5000) return; // am Rand hin und her: nicht jede einzelne
      this.logged.set(key, now);
      log('Leistungsmesser', `${LIMIT_LABEL[line.role]}: ${c.label} ${fmt(v, 4)} ${c.unit} ${line.under ? 'unter' : 'über'} ${fmt(line.y, 4)} ${c.unit}`, line.role === 'alarm' ? 'error' : 'warn');
    };
    this.addEventListener('pointerdown', unlockSound);
    unlockSound(); // die Ansicht öffnet sich nach einem Klick
    meter.setFilter(storedFilter());
    this.linesChanged(localStorage.getItem(RAW_KEY) === '1');
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.off?.(); this.ro.disconnect(); meter.limits.onBeep = meter.limits.onViolation = () => {}; }
  private logged = new Map<string, number>();
  protected updated() { this.draw(); }

  private draw() {
    const c = this.canvas;
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d')!;
    c.width = w * dpr; c.height = h * dpr;
    g.scale(dpr, dpr);
    this.axes = this.paint(g, w, h, this.cursors);
    for (const a of this.axes) this.tools.paint(g, a.index, a.plotted, a.curves, { xUnit: ' s' });
  }
  private paint(g: Ctx2D, w: number, h: number, cursors?: [number, number]): DrawAxis[] {
    const d = meter.data, shown = meter.shown, raw = [d.u, d.i, d.p], each = h / 3, columns = Math.max(200, Math.round(w));
    const end = this.frozen?.end ?? d.t.at(-1) ?? 0, from = this.span ? Math.max(0, end - this.span) : d.t[0] ?? 0, xlim: [number, number] = [from, Math.max(end, from + (this.span || 1))];
    const cut = (y: number[]) => reduce({ t: d.t, y }, from, end, columns);
    return CHANNELS.flatMap((ch, k) => {
      const main = cut(shown.values[k]), ghost = this.ghost && shown.values[k] !== raw[k] ? cut(raw[k]) : undefined;
      const band = shown.lo && { lo: cut(shown.lo[k]), hi: cut(shown.hi![k]) };
      // Grenzen: alles Gezeigte samt Waagrechten, aber nie enger als MIN_SPAN
      let lo = Infinity, hi = -Infinity;
      for (const y of [main.y, ghost?.y, band?.lo.y, band?.hi.y, (this.drawings[k] ?? []).flatMap(l => l.kind === 'hline' ? l.y : [])]) for (const v of y ?? []) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (lo > hi) lo = hi = 0;
      const pad = Math.max((hi - lo) * 0.06, (MIN_SPAN[k] - (hi - lo)) / 2), color = COLORS[k], label = `${ch.label} in ${ch.unit}`;
      g.save(); g.translate(0, k * each);
      const p = drawPlotOn(g, w, each, [...(ghost ? [{ ...ghost, label: 'Rohwerte', color: '#cbd5e1', width: 1 }] : []), { ...main, label, color }], { xUnit: ' s', xlim, ylim: [lo - pad, hi + pad], cursors,
        // Band als Vieleck: oben hin, unten zurück (lo und hi haben nach dem Ausdünnen eigene Zeitpunkte)
        patches: band && [{ x: [...band.hi.x, ...band.lo.x.slice().reverse()], y: [...band.hi.y, ...band.lo.y.slice().reverse()], color, alpha: 0.22, edge: 'none' }] });
      g.restore();
      const dy = k * each;
      return p ? [{ index: k, plotted: { ...p, py: (v: number) => p.py(v) + dy, y: (px: number) => p.y(px - dy), area: { ...p.area, y: p.area.y + dy } }, curves: [{ x: main.x, y: main.y, label, color }] }] : [];
    });
  }
  private image(kind: 'png' | 'svg' | 'pdf') {
    const c = this.canvas!, w = c.clientWidth, h = c.clientHeight;
    void saveImage(kind, 'leistung', w, h, g => { for (const a of this.paint(g, w, h)) paintDrawings(g, a.plotted, this.drawings[a.index] ?? [], a.curves, { xUnit: ' s' }); });
  }

  /** Linien merken und der Messung geben */
  private linesChanged(raw?: boolean) {
    const keep = [0, 1, 2].map(k => (this.drawings[k] ?? []).filter(d => d.kind === 'hline'));
    localStorage.setItem(LINES_KEY, JSON.stringify(keep));
    meter.setLimits(keep.flatMap((list, channel) => list.flatMap((d): LimitLine[] => d.kind === 'hline' && d.role ? [{ channel, y: d.y, role: d.role, under: d.under }] : [])), raw);
  }
  /** Linie aus der Tabelle ändern (undefined: löschen) */
  private edit(channel: number, index: number, change?: Partial<{ role: LimitRole; under: boolean; y: number }>) {
    this.drawings = [0, 1, 2].map(k => (this.drawings[k] ?? []).flatMap((d, i) => k !== channel || i !== index ? [d] : change && d.kind === 'hline' ? [{ ...d, ...change }] : []));
    this.tools.selected = undefined;
    this.linesChanged();
  }
  private setFilter(f: Partial<FilterSettings>) { const n = { ...meter.filter, ...f }; localStorage.setItem(FILTER_KEY, JSON.stringify(n)); meter.setFilter(n); }

  private measure() {
    const p = this.axes[0]?.plotted;
    if (!p) return;
    const [a] = p.xlim, b = Math.min(p.xlim[1], meter.data.t.at(-1) ?? p.xlim[1]);
    this.cursors = this.cursors ? undefined : [a + (b - a) / 3, a + (b - a) * 2 / 3];
  }
  /** Maus im Diagramm: erst Zeichnungen, sonst die nähere Messlinie ziehen */
  private down(e: MouseEvent) {
    const c = this.canvas!, p = this.axes[0]?.plotted;
    if (this.tools.down(e, c) || !this.cursors || !p || e.button) return;
    e.preventDefault();
    const at = (ev: MouseEvent) => this.axes[0].plotted.x(ev.clientX - c.getBoundingClientRect().left), i = Math.abs(at(e) - this.cursors[0]) <= Math.abs(at(e) - this.cursors[1]) ? 0 : 1;
    const move = (ev: MouseEvent) => { const n = [...this.cursors!] as [number, number]; n[i] = at(ev); this.cursors = n; };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
    move(e); addEventListener('mousemove', move); addEventListener('mouseup', up);
  }
  private measureView() {
    if (!this.cursors) return nothing;
    const d = meter.data, v = meter.shown.values;
    return html`<div class="pw-measure">${measureTable(CHANNELS.map((c, k) => ({ label: `${c.label} (${c.unit})`, x: d.t, y: v[k], color: COLORS[k] })), this.cursors, { unit: ' s', time: true })}</div>`;
  }

  private limitView() {
    const stats = [...meter.limits.stats], rows: ReturnType<typeof html>[] = [];
    [0, 1, 2].forEach(channel => (this.drawings[channel] ?? []).forEach((d, index) => {
      if (d.kind !== 'hline' || !d.role) return;
      const s = stats.shift(), c = CHANNELS[channel];
      if (!s) return;
      const share = (t: number) => s.total ? `${duration(t)} (${fmt(100 * t / s.total, 1)} %)` : '–';
      rows.push(html`<tr class=${s.violated ? `pw-row-${d.role}` : ''}>
        <td>${c.label}</td>
        <td><select aria-label="Art der Linie" @change=${(e: Event) => this.edit(channel, index, { role: (e.target as HTMLSelectElement).value as LimitRole })}>${(Object.keys(LIMIT_LABEL) as LimitRole[]).map(r => html`<option value=${r} ?selected=${r === d.role}>${LIMIT_LABEL[r]}</option>`)}</select></td>
        <td><select aria-label="Verletzt bei" @change=${(e: Event) => this.edit(channel, index, { under: (e.target as HTMLSelectElement).value === 'u' })}><option value="o" ?selected=${!d.under}>über</option><option value="u" ?selected=${!!d.under}>unter</option></select></td>
        <td><input type="number" step="any" aria-label="Wert der Linie" .value=${String(+d.y.toPrecision(5))} @change=${(e: Event) => { const v = (e.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) this.edit(channel, index, { y: v }); }}> ${c.unit}</td>
        <td>${share(s.above)}</td><td>${share(s.below)}</td><td>${s.hits}</td><td>${s.hits ? duration(s.longest) : '–'}</td><td>${s.worst === undefined ? '–' : `${fmt(s.worst, 4)} ${c.unit}`}</td>
        <td><button class="ui-btn" title="Linie löschen" @click=${() => this.edit(channel, index)}>×</button></td></tr>`);
    }));
    return rows.length ? html`<div class="pw-limits"><table class="log-table"><thead><tr><th>Größe</th><th>Linie</th><th>verletzt</th><th>Wert</th><th>Zeit darüber</th><th>Zeit darunter</th><th title="Wie oft eine Verletzung begann">Verletzungen</th><th>längste</th><th title="Am weitesten jenseits der Linie">Extremwert</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : nothing;
  }

  private freeze() {
    this.frozen = this.frozen ? undefined : { end: meter.data.t.at(-1) ?? 0, raw: [...meter.raw], data: meter.lastData };
  }
  private reset() { this.frozen = undefined; meter.reset(); }

  /** Ins offene Projekt, sonst als Download */
  private async save(kind: 'csv' | 'txt') {
    if (kind === 'csv' ? !meter.data.t.length : !this.packets().length) { log('Leistungsmesser', 'Noch keine Daten', 'warn'); return; }
    const text = kind === 'csv' ? meter.csv() : meter.rawText(this.packets());
    const name = `leistung-${kind === 'txt' ? 'rohdaten-' : ''}${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${kind}`;
    try {
      if (project.ready) await project.write(name, text); else download(new Blob([text], { type: 'text/plain' }), name);
      log('Leistungsmesser', `Gespeichert: ${name}${kind === 'csv' ? `. Im Skript: var T = Readtable("${name}");` : ''}`);
    } catch (e) { log('Leistungsmesser', `Speichern: ${(e as Error).message}`, 'error'); }
  }
  private toWorkspace() {
    const d = meter.data;
    if (!d.t.length) { log('Leistungsmesser', 'Noch keine Daten', 'warn'); return; }
    scripts.store([...d.t], { usb_U: [...d.u], usb_I: [...d.i], usb_P: [...d.p] });
    log('Leistungsmesser', `In den Workspace: usb_U, usb_I, usb_P (${d.t.length} Werte)`);
  }

  private packets() { return this.onlyOdd ? meter.odd : this.frozen?.raw ?? meter.raw; }
  private rawView() {
    const b = this.frozen ? this.frozen.data : meter.lastData, field = (k: number) => C2_FIELDS.find(f => k >= f.at && k < f.at + f.bytes);
    return html`<div class="pw-raw">
      ${b ? html`<div class="can-bar"><b>Letztes Messpaket</b> Datenbytes ab 0 (im ganzen Paket + 3); farbig: ausgewertet</div>
        <div class="pw-bytes">${Array.from(b, (x, k) => { const f = field(k); return html`<span class=${f ? 'pw-hit' : ''} title=${f ? f.label : 'Bedeutung unbekannt'}><small>${k}</small>${hexByte(x)}</span>`; })}</div>
        <table class="log-table"><thead><tr><th>Wert</th><th>Offset</th><th>Bytes</th><th>Ergebnis</th></tr></thead><tbody>
          ${C2_FIELDS.map(f => html`<tr><td>${f.label}</td><td>${f.at} – ${f.at + f.bytes - 1}</td><td><code>${hexText(b.subarray(f.at, f.at + f.bytes))}</code></td><td>${fmt(fieldValue(b, f), f.bytes === 3 ? 5 : 3)} ${f.unit}</td></tr>`)}
        </tbody></table>` : nothing}
      <div class="can-bar"><b>Pakete</b> &lt; vom Gerät, &gt; zum Gerät, neueste oben
        <label><input type="checkbox" .checked=${this.onlyOdd} @change=${(e: Event) => { this.onlyOdd = (e.target as HTMLInputElement).checked; }}> nur Befehle und auffällige</label>
        <button class="ui-btn" @click=${() => void this.save('txt')}>Rohdaten speichern</button></div>
      <pre class="pw-log">${this.packets().slice(-RAW_ROWS).reverse().map(p => html`<div class=${p.out ? 'pw-out' : p.odd ? 'pw-odd' : ''}>${p.t.toFixed(3).padStart(9)} ${p.out ? '>' : '<'} ${hexText(p.bytes)}  ${p.note}</div>`)}</pre>
    </div>`;
  }

  render() {
    void this.tick;
    const shown = meter.shown.values.map(a => a.at(-1)), f = meter.filter, info = FILTERS.find(x => x.kind === f.kind)!;
    const signal = meter.limits.level === 2 ? 'pw-alarm' : meter.limits.level === 1 ? 'pw-warn' : '';
    const v = meter.last, box = (label: string, text: string, small = false) => html`<div class="pw-value ${small ? 'pw-small' : ''}">${label}<b>${text}</b></div>`;
    return html`<div class="can-bar">
        <b>${meter.name}</b> ${meter.connected ? meter.live ? `${fmt(meter.rate, 0)} Werte/s` : 'verbunden, keine Messwerte' : 'nicht verbunden'}
        <select title="Zeitfenster" @change=${(e: Event) => { this.span = +(e.target as HTMLSelectElement).value; }}>${WINDOWS.map(w => html`<option value=${w} ?selected=${w === this.span}>${w ? `${w} s` : 'alles'}</option>`)}</select>
        <button class="ui-btn" title="Anzeige anhalten; gemessen wird weiter" @click=${() => this.freeze()}>${this.frozen ? 'Weiter' : 'Anhalten'}</button>
        <button class="ui-btn" title="Verläufe, Energie und Ladung auf null" @click=${() => this.reset()}>Neu beginnen</button>
        <button class="ui-btn" title="Alle Werte als CSV ins Projekt, ohne Projekt als Download" @click=${() => void this.save('csv')}>CSV speichern</button>
        <button class="ui-btn" title="Als Zeitreihen usb_U, usb_I, usb_P für Skripte" @click=${() => this.toWorkspace()}>In den Workspace</button>
        <label title="Pakete als Hex und Lage der Werte im Messpaket"><input type="checkbox" class="pw-raw-on" .checked=${this.raw} @change=${(e: Event) => { this.raw = (e.target as HTMLInputElement).checked; }}> Rohdaten</label>
        <span class="can-count">${meter.count} Werte${meter.errors ? `, ${meter.errors} ungültige Pakete` : ''}${meter.unknown ? `, ${meter.unknown} unbekannte` : ''}</span>
        <button class="ui-btn" title="Trennen und Ansicht schließen" @click=${() => this.close()}>Schließen</button>
      </div>
      <div class="can-bar">
        <label title=${info.title}>Filter <select class="pw-filter" @change=${(e: Event) => this.setFilter({ kind: (e.target as HTMLSelectElement).value as FilterKind })}>${FILTERS.map(x => html`<option value=${x.kind} title=${x.title} ?selected=${x.kind === f.kind}>${x.label}</option>`)}</select></label>
        ${f.kind === 'none' ? nothing : html`<label title="Glättungszeit: länger ist ruhiger">über <select @change=${(e: Event) => this.setFilter({ tau: +(e.target as HTMLSelectElement).value })}>${TAUS.map(t => html`<option value=${t} ?selected=${t === f.tau}>${t.toLocaleString('de-DE')} s</option>`)}</select></label>`}
        ${info.sensitive ? html`<label title="Wie weit ein Wert aus dem Rauschen ragen muss, um als Sprung zu gelten. fein: auch kleine, grob: nur große">Sprünge <select @change=${(e: Event) => this.setFilter({ k: +(e.target as HTMLSelectElement).value })}>${SENSITIVITIES.map(([k, label]) => html`<option value=${k} ?selected=${k === f.k}>${label}</option>`)}</select></label>` : nothing}
        ${f.kind === 'none' ? nothing : html`<label title="Ungefilterte Messwerte blass dahinter"><input type="checkbox" .checked=${this.ghost} @change=${(e: Event) => { this.ghost = (e.target as HTMLInputElement).checked; }}> Rohwerte dahinter</label>
          <label title="Grenz-, Warn- und Alarmlinien mit jedem Rohwert vergleichen: Auch kurze, weggefilterte Spitzen lösen aus"><input type="checkbox" .checked=${meter.limitsRaw} @change=${(e: Event) => { const raw = (e.target as HTMLInputElement).checked; localStorage.setItem(RAW_KEY, raw ? '1' : '0'); this.linesChanged(raw); }}> Linien prüfen Rohwerte</label>`}
        <label title="Warn- und Alarmton"><input type="checkbox" class="pw-sound" .checked=${!this.muted} @change=${(e: Event) => { this.muted = !(e.target as HTMLInputElement).checked; localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); if (!this.muted) beep(1); }}> Ton</label>
        ${signal ? html`<b class="pw-signal" role="alert">${meter.limits.level === 2 ? 'ALARM' : 'WARNUNG'}</b>` : nothing}
      </div>
      <div class="sa-fig-tools pw-tools">${this.tools.limitBar()}<i></i><button class="has-icon ${this.cursors ? 'on' : ''}" title="Messen: zwei senkrechte Messlinien zum Ziehen, mit Werten, Differenz, Mittel, Minimum und Maximum. Am besten vorher „Anhalten“." @click=${() => this.measure()}>${toolIcon('Messen')}Messen</button><i></i>${this.tools.toolbar('', () => this.canvas, kind => this.image(kind))}</div>
      <div class="pw-values ${meter.live ? '' : 'pw-stale'}">
        ${box('Spannung', `${fmt(shown[0], 4)} V`)}${box('Strom', `${fmt(shown[1], 4)} A`)}${box('Leistung', `${fmt(shown[2], 4)} W`)}
        ${box('Energie', `${fmt(meter.energy * 1000, 3)} mWh`)}${box('Ladung', `${fmt(meter.charge * 1000, 3)} mAh`)}
        ${box('D+', `${fmt(v?.dp, 3)} V`, true)}${box('D−', `${fmt(v?.dm, 3)} V`, true)}${box('CC1', `${fmt(v?.cc1, 3)} V`, true)}${box('CC2', `${fmt(v?.cc2, 3)} V`, true)}
      </div>
      <div class="pw-plot ${signal}"><canvas tabindex="0" @mousedown=${(e: MouseEvent) => this.down(e)} @dblclick=${(e: MouseEvent) => this.tools.dblclick(e, this.canvas!)}
        @mousemove=${(e: MouseEvent) => { this.canvas!.title = this.tools.hint(e, this.canvas!); }} @keydown=${(e: KeyboardEvent) => { if (this.tools.key(e)) { e.preventDefault(); e.stopPropagation(); } }}></canvas></div>
      ${this.measureView()}${this.limitView()}
      ${this.raw ? this.rawView() : nothing}`;
  }
}
