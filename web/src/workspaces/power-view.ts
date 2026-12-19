// Ansicht „USB-Leistungsmesser“ im Tab „Gerät“ (docs/alientek-c2.md): Messwerte, Verläufe von U, I, P und die Rohdaten
// zum Prüfen der Offsets. Logik in hw/power-meter.ts; gezeichnet wird mit ui/scope.ts wie beim Scope.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { log } from '../log';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import { reduce } from '../can/signals';
import { drawPlotOn, type Ctx2D } from '../ui/scope';
import { download } from '../ui/export-image';
import type { DrawAxis } from '../ui/draw-tools';
import { LineBoard } from '../ui/line-board';
import { measureTable } from '../ui/measure-table';
import { C2_FIELDS, fieldValue, hexByte, hexText } from '../hw/alientek-c2';
import { CHANNELS, powerMeter as meter } from '../hw/power-meter';
import { TAUS } from '../hw/signal-filter';

const WINDOWS = [10, 30, 60, 300, 0];
const fmt = (v: number | undefined, digits: number) => v === undefined ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const RAW_ROWS = 200;
const PLOT_HINT = 'Mausrad: Zeitachse dehnen, mit Umschalt verschieben.';
/** Kleinster gezeigter Bereich je Verlauf: sonst füllt die letzte Stelle eines ruhigen Signals das Bild */
const MIN_SPAN = [0.05, 0.01, 0.05];
const COLORS = ['#2563eb', '#d97706', '#16a34a'];

@customElement('power-view')
export class PowerView extends LitElement {
  @property({ attribute: false }) close!: () => void;
  @state() private tick = 0;
  @state() private span = 30;
  @state() private raw = false;
  @state() private onlyOdd = false;
  /** Fester Ausschnitt in s; ohne ihn läuft die Anzeige mit, nach dem Stoppen zeigt sie alles */
  @state() private view?: [number, number];
  private readonly board = new LineBoard({
    source: meter, title: 'Leistungsmesser', key: 'mp.c2', file: 'leistung', channels: [...CHANNELS], taus: TAUS, filter: { kind: 'step', tau: 0.5, k: 4 },
    show: { value: (k, v) => `${fmt(v, 4)} ${CHANNELS[k].unit}`, charge: v => `${fmt(v / 3.6, 3)} mAh`, energy: v => `${fmt(v / 3.6, 3)} mWh` },
    canvas: () => this.canvas, end: () => meter.data.t.at(-1) ?? 0, paint: (g, w, h, cursors) => this.paint(g, w, h, cursors), update: () => this.requestUpdate(),
  });
  @query('canvas') private canvas?: HTMLCanvasElement;
  private timer = 0;
  private off?: () => void;
  private ro = new ResizeObserver(() => this.board.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.timer = window.setInterval(() => { if (this.offsetParent) this.tick++; }, 200);
    this.off = meter.onChange(() => this.tick++);
    this.board.connect(this);
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.off?.(); this.ro.disconnect(); }
  protected firstUpdated() { this.canvas!.addEventListener('wheel', e => { e.preventDefault(); this.view = this.board.wheel(e, this.range(), 0.1) ?? (meter.stopped ? undefined : [0, meter.data.t.at(-1) ?? 1]); }, { passive: false }); }
  protected willUpdate() { if (this.board.sync()) this.view = undefined; }
  protected updated() { this.board.draw(); }

  /** Gezeigter Ausschnitt in s */
  private range(): [number, number] {
    if (this.view) return this.view;
    const t = meter.data.t, first = t[0] ?? 0, end = t.at(-1) ?? 0;
    if (meter.stopped) return [first, Math.max(end, first + 0.1)];
    const from = this.span ? Math.max(0, end - this.span) : first;
    return [from, Math.max(end, from + (this.span || 1))];
  }

  private paint(g: Ctx2D, w: number, h: number, cursors?: [number, number]): DrawAxis[] {
    const d = meter.data, shown = meter.shown, raw = [d.u, d.i, d.p], each = h / 3, columns = Math.max(200, Math.round(w));
    const [from, end] = this.range(), xlim: [number, number] = [from, end];
    const cut = (y: number[]) => reduce({ t: d.t, y }, from, end, columns);
    return CHANNELS.flatMap((ch, k) => {
      const main = cut(shown.values[k]), ghost = this.board.ghost && shown.values[k] !== raw[k] ? cut(raw[k]) : undefined;
      const band = shown.lo && { lo: cut(shown.lo[k]), hi: cut(shown.hi![k]) };
      // Grenzen: alles Gezeigte samt Waagrechten, aber nie enger als MIN_SPAN
      let lo = Infinity, hi = -Infinity;
      for (const y of [main.y, ghost?.y, band?.lo.y, band?.hi.y, this.board.levels(k)]) for (const v of y ?? []) { if (v < lo) lo = v; if (v > hi) hi = v; }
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

  private measureView() {
    const cursors = this.board.cursors;
    if (!cursors) return nothing;
    const d = meter.data, v = meter.shown.values;
    return html`<div class="pw-measure">${measureTable(CHANNELS.map((c, k) => ({ label: `${c.label} (${c.unit})`, x: d.t, y: v[k], color: COLORS[k] })), cursors, { unit: ' s', time: true })}</div>`;
  }

  private reset() { this.view = undefined; meter.reset(); }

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

  private packets() { return this.onlyOdd ? meter.odd : meter.raw; }
  private rawView() {
    const b = meter.lastData, field = (k: number) => C2_FIELDS.find(f => k >= f.at && k < f.at + f.bytes);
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
    const m = meter.last, shown = meter.recording ? meter.shown.values.map(a => a.at(-1)) : [m?.u, m?.i, m?.p];
    const v = meter.last, box = (label: string, text: string, small = false) => html`<div class="pw-value ${small ? 'pw-small' : ''}">${label}<b>${text}</b></div>`;
    return html`<div class="can-bar">
        <b>${meter.name}</b> ${meter.connected ? meter.live ? meter.stopped ? 'Aufzeichnung gestoppt' : `${fmt(meter.rate, 0)} Werte/s` : 'verbunden, keine Messwerte' : 'nicht verbunden'}
        <select title="Zeitfenster der mitlaufenden Anzeige" ?disabled=${meter.stopped} @change=${(e: Event) => { this.span = +(e.target as HTMLSelectElement).value; this.view = undefined; }}>${WINDOWS.map(w => html`<option value=${w} ?selected=${w === this.span}>${w ? `${w} s` : 'alles'}</option>`)}</select>
        <button class="ui-btn" title=${meter.stopped ? 'Ganze Aufzeichnung zeigen' : 'Anzeige läuft wieder mit'} ?disabled=${!this.view} @click=${() => { this.view = undefined; }}>${meter.stopped ? 'Alles zeigen' : 'Mitlaufen'}</button>
        ${meter.stopped ? nothing : html`<button class="ui-btn pw-stop" ?disabled=${!meter.data.t.length} title="Aufzeichnung beenden: zeigt den ganzen Verlauf mit Statistik; der C2 misst weiter" @click=${() => meter.stop()}>Aufzeichnung stoppen</button>`}
        <button class="ui-btn pw-new" ?disabled=${!meter.connected} title="Neue Aufzeichnung: Verläufe, Energie, Ladung und Statistik auf null; die bisherige geht verloren" @click=${() => this.reset()}>${meter.stopped ? 'Neue Aufzeichnung' : 'Neu beginnen'}</button>
        <button class="ui-btn" title="Alle Werte als CSV ins Projekt, ohne Projekt als Download" @click=${() => void this.save('csv')}>CSV speichern</button>
        <button class="ui-btn" title="Als Zeitreihen usb_U, usb_I, usb_P für Skripte" @click=${() => this.toWorkspace()}>In den Workspace</button>
        ${this.board.valuesToggle()}
        <label title="Pakete als Hex und Lage der Werte im Messpaket"><input type="checkbox" class="pw-raw-on" .checked=${this.raw} @change=${(e: Event) => { this.raw = (e.target as HTMLInputElement).checked; }}> Rohdaten</label>
        <span class="can-count">${meter.count} Werte${meter.errors ? `, ${meter.errors} ungültige Pakete` : ''}${meter.unknown ? `, ${meter.unknown} unbekannte` : ''}</span>
        <button class="ui-btn" title="Trennen und Ansicht schließen" @click=${() => this.close()}>Schließen</button>
      </div>
      ${this.board.filterBar()}
      ${this.board.toolBar()}
      ${this.board.valuesOpen ? html`<div class="pw-values ${meter.live ? '' : 'pw-stale'}">
        ${box('Spannung', `${fmt(shown[0], 4)} V`)}${box('Strom', `${fmt(shown[1], 4)} A`)}${box('Leistung', `${fmt(shown[2], 4)} W`)}
        ${box('Energie', `${fmt(meter.energy * 1000, 3)} mWh`)}${box('Ladung', `${fmt(meter.charge * 1000, 3)} mAh`)}
        ${box('D+', `${fmt(v?.dp, 3)} V`, true)}${box('D−', `${fmt(v?.dm, 3)} V`, true)}${box('CC1', `${fmt(v?.cc1, 3)} V`, true)}${box('CC2', `${fmt(v?.cc2, 3)} V`, true)}
        ${this.board.valuesClose()}</div>` : nothing}
      <div class="pw-plot ${this.board.signal}"><canvas tabindex="0" title=${PLOT_HINT} @mousedown=${(e: MouseEvent) => this.board.down(e)} @dblclick=${(e: MouseEvent) => this.board.dblclick(e)}
        @mousemove=${(e: MouseEvent) => { this.canvas!.title = this.board.hint(e) || PLOT_HINT; }} @keydown=${(e: KeyboardEvent) => this.board.key(e)}></canvas></div>
      <div class="pw-bottom">${this.measureView()}${this.board.rangeTable()}${this.board.limitTable()}</div>
      ${this.raw ? this.rawView() : nothing}`;
  }
}
