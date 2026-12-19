// Ansicht „USB-Leistungsmesser“ im Tab „Gerät“ (docs/alientek-c2.md): Messwerte, Verläufe von U, I, P und die Rohdaten
// zum Prüfen der Offsets. Logik in hw/power-meter.ts; gezeichnet wird mit ui/scope.ts wie beim Scope.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { log } from '../log';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import { reduce } from '../can/signals';
import { drawStackedOn } from '../ui/scope';
import { download } from '../ui/export-image';
import { C2_FIELDS, fieldValue, hexByte, hexText } from '../hw/alientek-c2';
import { powerMeter as meter, type RawPacket } from '../hw/power-meter';

const WINDOWS = [10, 30, 60, 300, 0];
const fmt = (v: number | undefined, digits: number) => v === undefined ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const RAW_ROWS = 200;

@customElement('power-view')
export class PowerView extends LitElement {
  @property({ attribute: false }) close!: () => void;
  @state() private tick = 0;
  @state() private span = 30;
  @state() private raw = false;
  @state() private onlyOdd = false;
  /** Angehaltene Anzeige: rechter Rand, Rohdaten und letztes Paket; gemessen wird weiter */
  @state() private frozen?: { end: number; raw: RawPacket[]; data?: Uint8Array };
  @query('canvas') private canvas?: HTMLCanvasElement;
  private timer = 0;
  private off?: () => void;
  private ro = new ResizeObserver(() => this.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.timer = window.setInterval(() => { if (this.offsetParent) this.tick++; }, 200);
    this.off = meter.onChange(() => this.tick++);
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.off?.(); this.ro.disconnect(); }
  protected updated() { this.draw(); }

  private draw() {
    const c = this.canvas, d = meter.data;
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d')!;
    c.width = w * dpr; c.height = h * dpr;
    g.scale(dpr, dpr);
    const end = this.frozen?.end ?? d.t.at(-1) ?? 0, from = this.span ? Math.max(0, end - this.span) : d.t[0] ?? 0;
    const cut = (y: number[], label: string) => ({ ...reduce({ t: d.t, y }, from, end, Math.max(200, Math.round(w))), label });
    drawStackedOn(g, w, h, [cut(d.u, 'Spannung in V'), cut(d.i, 'Strom in A'), cut(d.p, 'Leistung in W')], [0, 1, 2], { xUnit: ' s', xlim: [from, Math.max(end, from + (this.span || 1))] });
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
      <div class="pw-values ${meter.live ? '' : 'pw-stale'}">
        ${box('Spannung', `${fmt(v?.u, 4)} V`)}${box('Strom', `${fmt(v?.i, 4)} A`)}${box('Leistung', `${fmt(v?.p, 4)} W`)}
        ${box('Energie', `${fmt(meter.energy * 1000, 3)} mWh`)}${box('Ladung', `${fmt(meter.charge * 1000, 3)} mAh`)}
        ${box('D+', `${fmt(v?.dp, 3)} V`, true)}${box('D−', `${fmt(v?.dm, 3)} V`, true)}${box('CC1', `${fmt(v?.cc1, 3)} V`, true)}${box('CC2', `${fmt(v?.cc2, 3)} V`, true)}
      </div>
      <div class="pw-plot"><canvas></canvas></div>
      ${this.raw ? this.rawView() : nothing}`;
  }
}
