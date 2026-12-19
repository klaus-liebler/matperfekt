// Ansicht „Power Profiler (PPK2)“ im Tab „Gerät“ (docs/ppk2.md): Stromverlauf mit den Eingängen D0…D7 auf derselben
// Zeitachse, Kennzahlen eines Ausschnitts, Energie je Ereignis, Filter und Grenz-, Warn- und Alarmlinien (ui/line-board.ts). Logik in hw/power-profiler.ts und hw/power-recording.ts.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { confirmDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import { reduce } from '../can/signals';
import type { DrawAxis } from '../ui/draw-tools';
import { duration, LineBoard } from '../ui/line-board';
import { drawPlotOn, type Ctx2D, type Plotted } from '../ui/scope';
import { download } from '../ui/export-image';
import { SAMPLE_RATE, type Ppk2Mode } from '../hw/ppk2';
import { charge, type Phase, type PhaseStats } from '../hw/power-recording';
import { profiler } from '../hw/power-profiler';

const SPANS = [0.1, 1, 5, 10, 60, 300, 0];
const LANE = 16;
const PLOT_HINT = 'Ziehen: Ausschnitt auswählen. Mausrad: Zeitachse dehnen, mit Umschalt verschieben.';
const CSV_ROWS = 500_000, WORKSPACE_ROWS = 100_000;
/** Ab dieser Spannung fragt „Ausgang ein“ nach: 3,3-V-Schaltungen nehmen darüber Schaden */
const ASK_ABOVE_MV = 3600;
/** Glättungszeiten in s; unter dieser Bildbreite zeigt der Verlauf immer Einzelwerte (gefiltert gibt es einen Wert je ms) */
const TAUS = [0.005, 0.02, 0.1, 0.5, 1], RAW_BELOW_S = 0.2;
/** Der Verlauf steht fest in mA, damit Linien beim Umschalten der Einheit nicht springen */
const MA = 1000, MIN_SPAN_MA = 0.002, COLOR = '#2563eb';
const NAMES = 'mp.ppk2.names';

/** Zahl mit passender Vorsilbe: 0,0123 A → 12,3 mA */
export function si(v: number | undefined, unit: string, digits = 4): string {
  if (v === undefined || !Number.isFinite(v)) return `– ${unit}`;
  const a = Math.abs(v), steps: [number, string][] = [[1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n']];
  const [f, p] = steps.find(([s]) => a >= s * 0.9999999) ?? (a === 0 ? steps[0] : steps[3]);
  return `${(v / f).toLocaleString('de-DE', { maximumSignificantDigits: digits })} ${p}${unit}`;
}

@customElement('ppk2-view')
export class Ppk2View extends LitElement {
  @property({ attribute: false }) close!: () => void;
  @state() private tick = 0;
  @state() private span = 5;
  /** Fester Ausschnitt in s; ohne ihn läuft die Anzeige mit */
  @state() private view?: [number, number];
  @state() private selection?: [number, number];
  /** Eingang, dessen Abschnitte farbig sind und einzeln in der Tabelle stehen */
  @state() private channel = -1;
  @state() private high = true;
  private names: string[] = read(NAMES);
  @query('canvas') private canvas?: HTMLCanvasElement;
  private readonly board = new LineBoard({
    source: profiler, title: 'Power Profiler', key: 'mp.ppk2', file: 'ppk2', channels: [{ label: 'Strom', unit: 'mA', scale: MA }], taus: TAUS,
    // Vorgabe Rohwerte: Die Hüllkurve zeigt jede Spitze, und die Linien prüfen jeden Messwert
    filter: { kind: 'none', tau: 0.02, k: 4 },
    show: { value: (_, v) => si(v, 'A'), charge: v => si(v, 'As'), energy: v => si(v, 'J') }, selection: () => this.selection,
    canvas: () => this.canvas, end: () => profiler.rec.seconds, paint: (g, w, h, cursors) => this.paint(g, w, h, cursors), update: () => this.requestUpdate(),
  });
  private get plot(): Plotted | undefined { return this.board.axes[0]?.plotted; }
  private timer = 0;
  private off?: () => void;
  private ro = new ResizeObserver(() => this.board.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.timer = window.setInterval(() => { if (this.offsetParent && profiler.measuring) this.tick++; }, 200);
    this.off = profiler.onChange(() => this.tick++);
    this.board.connect(this);
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.off?.(); this.ro.disconnect(); }
  protected firstUpdated() { this.canvas!.addEventListener('wheel', e => this.wheel(e), { passive: false }); }
  protected willUpdate() { if (this.board.sync()) this.live(); }
  protected updated() { this.board.draw(); }

  /** Gezeigter Ausschnitt in s */
  private range(): [number, number] {
    const end = profiler.rec.seconds;
    return this.view ?? (this.span && !profiler.stopped ? [Math.max(0, end - this.span), Math.max(end, this.span)] : [0, Math.max(end, 0.001)]);
  }
  /** Ausschnitt für Kennzahlen und Export: die Auswahl, sonst das ganze Bild */
  private portion(): [number, number] { const [a, b] = this.selection ?? this.range(); return [a * SAMPLE_RATE, b * SAMPLE_RATE]; }

  private paint(g: Ctx2D, w: number, h: number, cursors?: [number, number]): DrawAxis[] {
    const rec = profiler.rec, [from, to] = this.range(), columns = Math.max(200, Math.round(w)), e = rec.envelope(from * SAMPLE_RATE, to * SAMPLE_RATE, columns);
    const lanes = this.lanes(), top = h - lanes.length * LANE, f = to - from >= RAW_BELOW_S && profiler.filtered?.t.length ? profiler.filtered : undefined;
    const raw: { x: number[]; y: number[] } = { x: [], y: [] }, main: { x: number[]; y: number[] } = f ? { x: [], y: [] } : raw;
    e.t.forEach((t, k) => {
      const into = f && t < f.t[0] ? [raw, main] : [raw]; // vor den gefilterten Werten: Hüllkurve
      for (const s of into) { s.x.push(t); s.y.push(e.lo[k] * MA); if (e.hi[k] !== e.lo[k]) { s.x.push(t); s.y.push(e.hi[k] * MA); } }
    });
    const cut = (y: number[]) => { const c = reduce({ t: f!.t, y }, from, to, columns); return { x: c.x, y: c.y.map(v => v * MA) }; };
    if (f) { const c = cut(f.y); for (let k = 0; k < c.x.length; k++) { main.x.push(c.x[k]); main.y.push(c.y[k]); } }
    const band = f?.lo && { lo: cut(f.lo), hi: cut(f.hi!) }, ghost = f && this.board.ghost;
    let lo = 0, hi = 0; // die Null gehört ins Bild
    for (const y of [main.y, ghost ? raw.y : [], band?.lo.y ?? [], band?.hi.y ?? [], this.board.levels(0)]) for (const v of y) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const pad = Math.max((hi - lo) * 0.06, (MIN_SPAN_MA - (hi - lo)) / 2);
    const phases = this.channel >= 0 ? rec.channels[this.channel].phases.filter(p => p.high === this.high && p.b > from * SAMPLE_RATE && p.a < to * SAMPLE_RATE) : [];
    const bands = [...(phases.length <= 400 ? phases.map(p => ({ x: [p.a / SAMPLE_RATE, p.b / SAMPLE_RATE] as [number, number] })) : []),
      ...(this.selection ? [{ x: this.selection, color: 'rgba(37,99,235,0.18)' }] : [])];
    const label = 'Strom in mA';
    const p = drawPlotOn(g, w, top, [...(ghost ? [{ ...raw, label: 'Rohwerte', color: '#cbd5e1', width: 1 }] : []), { ...main, label, color: COLOR }], { xUnit: ' s', xlim: [from, to], ylim: [lo - pad, hi + pad], bands, cursors,
      patches: band && [{ x: [...band.hi.x, ...band.lo.x.slice().reverse()], y: [...band.hi.y, ...band.lo.y.slice().reverse()], color: COLOR, alpha: 0.22, edge: 'none' }] });
    if (!p) return [];
    g.font = '11px sans-serif';
    lanes.forEach((ch, row) => {
      const y0 = top + row * LANE + 3, hh = LANE - 6, bit = 1 << ch;
      g.fillStyle = '#374151'; g.fillText(`D${ch}`, p.area.x - 22, y0 + hh);
      g.fillStyle = ch === this.channel ? '#1f2937' : '#6b7280';
      // voll: high, Strich unten: low, halbe Höhe: beides in dieser Spalte; gleiche Spalten als ein Rechteck
      const kind = (k: number) => e.and[k] & bit ? 2 : e.or[k] & bit ? 1 : 0, end = Math.min(to, rec.seconds);
      for (let k = 0; k < e.t.length;) {
        const v = kind(k), a = p.px(e.t[k]);
        while (++k < e.t.length && kind(k) === v);
        const width = Math.max(1, p.px(e.t[k] ?? end) - a), height = v === 2 ? hh : v === 1 ? hh / 2 : 1;
        g.fillRect(a, y0 + hh - height, width, height);
      }
    });
    return [{ index: 0, plotted: p, curves: [{ ...main, label, color: COLOR }] }];
  }
  private lanes() { return [0, 1, 2, 3, 4, 5, 6, 7].filter(c => profiler.rec.moved >> c & 1); }

  private wheel(e: WheelEvent) { e.preventDefault(); this.view = this.board.wheel(e, this.range(), 20 / SAMPLE_RATE) ?? (profiler.stopped ? undefined : [0, Math.max(profiler.rec.seconds, 1e-3)]); }
  /** Maus im Diagramm: Zeichnungen und Messlinien zuerst, sonst einen Ausschnitt aufziehen */
  private drag(e: MouseEvent) {
    if (this.board.down(e, 6) || !this.plot || e.button) return;
    e.preventDefault(); this.canvas!.focus();
    const left = this.canvas!.getBoundingClientRect().left, plot = this.plot, shown = this.range(), x0 = e.clientX;
    const at = (m: MouseEvent) => Math.max(0, Math.min(profiler.rec.seconds, plot.x(m.clientX - left))), t0 = at(e);
    const move = (m: MouseEvent) => {
      if (Math.abs(m.clientX - x0) <= 3) return;
      this.view = shown; // sonst läuft das Bild unter der Maus weg
      const t = at(m); this.selection = [Math.min(t0, t), Math.max(t0, t)];
    };
    const up = (m: MouseEvent) => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); if (Math.abs(m.clientX - x0) <= 3) this.selection = undefined; };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  }
  private measureView() {
    const c = this.board.cursors, rec = profiler.rec;
    if (!c || !rec.n) return nothing;
    const [a, b] = c, value = (t: number) => { const n = Math.floor(t * SAMPLE_RATE); return rec.stats(n, n + 1)?.mean; }, ia = value(a), ib = value(b), s = rec.stats(Math.min(a, b) * SAMPLE_RATE, Math.max(a, b) * SAMPLE_RATE);
    return html`<div class="pw-measure"><table class="log-table ppk-measure"><thead><tr><th>Messlinien</th><th>t₁ = ${a.toFixed(5)} s</th><th>t₂ = ${b.toFixed(5)} s</th><th>Δt = ${si(Math.abs(b - a), 's')}</th><th>Minimum</th><th>Maximum</th><th>Mittel</th><th>Ladung</th><th>Energie</th></tr></thead>
      <tbody><tr><td>Strom</td><td>${si(ia, 'A')}</td><td>${si(ib, 'A')}</td><td>${si(ia !== undefined && ib !== undefined ? ib - ia : undefined, 'A')}</td><td>${si(s?.min, 'A')}</td><td>${si(s?.max, 'A')}</td><td>${si(s?.mean, 'A')}</td><td>${si(s && charge(s.q), 'As')}</td><td>${si(s && rec.energy(s.q), 'J')}</td></tr></tbody></table></div>`;
  }
  private live() { this.view = this.selection = undefined; }
  private show(p: Phase) {
    const a = p.a / SAMPLE_RATE, b = p.b / SAMPLE_RATE, m = (b - a) * 0.2;
    this.view = [a - m, b + m]; this.selection = [a, b];
  }

  private async run(f: () => Promise<unknown>) { try { await f(); } catch (e) { log('Power Profiler', (e as Error).message, 'error'); } this.tick++; }
  private async togglePower() {
    const on = !profiler.power, volts = profiler.mV / 1000;
    if (on && profiler.mode === 'source' && profiler.mV > ASK_ABOVE_MV && !(await confirmDialog({
      title: `${volts.toLocaleString('de-DE')} V einschalten?`, message: 'Viele Schaltungen mit 3,3 V gehen bei dieser Spannung kaputt.', confirm: 'Einschalten', danger: true }))) return;
    await this.run(() => profiler.setPower(on));
  }
  private async startStop() {
    if (!profiler.measuring) this.live();
    await this.run(() => profiler.measuring ? profiler.stop() : profiler.start());
  }

  private async save(kind: 'strom' | 'ereignisse') {
    const rec = profiler.rec;
    if (!rec.n || (kind === 'ereignisse' && !rec.channels.some(c => c.phases.length))) { log('Power Profiler', kind === 'strom' ? 'Noch keine Daten' : 'Noch keine Ereignisse an D0…D7', 'warn'); return; }
    const name = `ppk2-${kind}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    let text: string, note = '';
    if (kind === 'strom') {
      const c = rec.csv(...this.portion(), CSV_ROWS);
      if (!c.count) { log('Power Profiler', 'Für diesen Ausschnitt gibt es keine Einzelwerte mehr (nur die letzten 5 Minuten)', 'warn'); return; }
      text = c.text; note = `, ${c.count} Zeilen${c.step > 1 ? `, je Zeile das Mittel aus ${c.step} Messwerten` : ''}`;
    } else text = rec.eventsCsv(this.names);
    await this.run(async () => {
      if (project.ready) await project.write(name, text); else download(new Blob([text], { type: 'text/plain' }), name);
      log('Power Profiler', `Gespeichert: ${name}${note}. Im Skript: var T = Readtable("${name}");`);
    });
  }
  private toWorkspace() {
    const x = profiler.rec.table(...this.portion(), WORKSPACE_ROWS);
    if (!x.t.length) { log('Power Profiler', 'Keine Einzelwerte in diesem Ausschnitt', 'warn'); return; }
    const series: Record<string, number[]> = { ppk_I: x.i, ppk_P: x.i.map(i => i * profiler.rec.volts) };
    for (const c of this.lanes()) series[`ppk_D${c}`] = x.d.map(d => d >> c & 1);
    scripts.store(x.t, series);
    log('Power Profiler', `In den Workspace: ${Object.keys(series).join(', ')} (${x.t.length} Werte${x.step > 1 ? `, je Wert das Mittel aus ${x.step} Messwerten` : ''})`);
  }

  private rename(c: number, name: string) { this.names[c] = name; localStorage.setItem(NAMES, JSON.stringify(this.names)); this.tick++; }

  private events() {
    const rec = profiler.rec, lanes = this.lanes(), mean = (s: PhaseStats, v: number) => s.n ? v / s.n : undefined;
    if (!lanes.length) return html`<p class="ppk-hint">Noch keine Flanken an D0…D7. Den GPIO des Prüflings an einen Eingang legen, dazu VCC und GND des Logikanschlusses mit Versorgung und Masse des Prüflings verbinden.</p>`;
    const list = this.channel >= 0 ? rec.channels[this.channel].phases : [], last: Phase[] = [];
    for (let k = list.length - 1; k >= 0 && last.length < 100; k--) if (list[k].high === this.high) last.push(list[k]);
    return html`<table class="log-table ppk-stats"><thead><tr><th>Eingang</th><th>Name</th><th>Pegel</th><th>Anzahl</th><th>Dauer (Mittel)</th><th>Dauer (min … max)</th><th>Energie je Ereignis</th><th>Energie (min … max)</th><th>Ladung je Ereignis</th><th>Strom (Mittel)</th><th>Spitze</th><th>Anteil</th></tr></thead><tbody>
        ${lanes.flatMap(c => [true, false].map(high => {
          const s = high ? rec.channels[c].high : rec.channels[c].low, on = this.channel === c && this.high === high;
          return html`<tr class=${on ? 'ppk-on' : ''} title="Klick: Abschnitte im Verlauf zeigen" @click=${() => { this.channel = on ? -1 : c; this.high = high; }}>
            <td>D${c}</td><td>${high ? html`<input aria-label="Name für D${c}" placeholder="z. B. Funk" .value=${this.names[c] ?? ''} @click=${(e: Event) => e.stopPropagation()} @change=${(e: Event) => this.rename(c, (e.target as HTMLInputElement).value)}>` : nothing}</td>
            <td>${high ? 'high' : 'low'}</td><td>${s.n}</td><td>${si(mean(s, s.samples / SAMPLE_RATE), 's')}</td><td>${s.n ? `${si(s.tMin / SAMPLE_RATE, 's', 3)} … ${si(s.tMax / SAMPLE_RATE, 's', 3)}` : '–'}</td>
            <td><b>${si(mean(s, rec.energy(s.q)), 'J')}</b></td><td>${s.n ? `${si(rec.energy(s.qMin), 'J', 3)} … ${si(rec.energy(s.qMax), 'J', 3)}` : '–'}</td><td>${si(mean(s, charge(s.q)), 'As')}</td>
            <td>${si(s.samples ? s.q / s.samples : undefined, 'A')}</td><td>${si(s.n ? s.peak : undefined, 'A')}</td><td>${rec.q > 0 && s.n ? `${(100 * s.q / rec.q).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %` : '–'}</td></tr>`;
        }))}
      </tbody></table>
      ${this.channel >= 0 ? html`<div class="can-bar"><b>${this.names[this.channel] || `D${this.channel}`}, ${this.high ? 'high' : 'low'}</b> die letzten ${last.length}; Klick zeigt den Abschnitt</div>
        <table class="log-table ppk-list"><thead><tr><th>Beginn</th><th>Dauer</th><th>Energie</th><th>Ladung</th><th>Strom (Mittel)</th><th>Spitze</th></tr></thead><tbody>
          ${last.map(p => html`<tr @click=${() => this.show(p)}><td>${(p.a / SAMPLE_RATE).toLocaleString('de-DE', { minimumFractionDigits: 5 })} s</td><td>${si((p.b - p.a) / SAMPLE_RATE, 's')}</td><td>${si(rec.energy(p.q), 'J')}</td><td>${si(charge(p.q), 'As')}</td><td>${si(p.q / (p.b - p.a), 'A')}</td><td>${si(p.peak, 'A')}</td></tr>`)}
        </tbody></table>` : nothing}`;
  }

  render() {
    void this.tick;
    const p = profiler, rec = p.rec, source = p.mode === 'source', s = rec.n ? rec.stats(...this.portion()) : undefined, now = rec.n ? rec.stats(rec.n - SAMPLE_RATE / 10, rec.n) : undefined;
    const box = (label: string, text: string, small = false) => html`<div class="pw-value ${small ? 'pw-small' : ''}">${label}<b>${text}</b></div>`;
    return html`<div class="can-bar">
        <b>PPK2</b> ${p.connected ? p.measuring ? `${Math.round(p.rate / 1000)} 000 Werte/s` : 'verbunden' : 'nicht verbunden'}
        <select title="Betriebsart; umstellen nur bei ausgeschaltetem Ausgang und ohne Messung" class="ppk-mode" ?disabled=${p.locked} @change=${(e: Event) => void this.run(() => p.configure({ mode: (e.target as HTMLSelectElement).value as Ppk2Mode }))}>
          <option value="source" ?selected=${source}>Quelle: PPK2 versorgt</option><option value="ampere" ?selected=${!source}>Amperemeter: fremde Versorgung</option></select>
        <label title=${source ? 'Ausgangsspannung 0,8 … 5 V; umstellen nur bei ausgeschaltetem Ausgang und ohne Messung' : 'Spannung der fremden Versorgung; das PPK2 misst sie nicht, die Energie wird damit gerechnet'}>${source ? 'Spannung' : 'Versorgung'}
          <input type="number" class="ppk-volt" min="0.8" max="5" step="0.1" ?disabled=${p.locked} .value=${String(p.mV / 1000)} @change=${(e: Event) => { const i = e.target as HTMLInputElement; void this.run(() => p.configure({ mV: i.valueAsNumber * 1000 })).then(() => { i.value = String(p.mV / 1000); }); }}> V</label>
        <button class="ui-btn ppk-power ${p.power ? 'ppk-hot' : ''}" ?disabled=${!p.connected} @click=${() => void this.togglePower()}>${p.power ? 'Ausgang aus' : source ? `Ausgang ein (${(p.mV / 1000).toLocaleString('de-DE')} V)` : 'Ausgang ein'}</button>
        <button class="ui-btn ppk-run" ?disabled=${!p.connected} title=${p.measuring ? 'Aufzeichnung beenden: zeigt den ganzen Verlauf mit Statistik; der Ausgang bleibt, wie er ist' : 'Neue Aufzeichnung beginnen; die bisherige geht verloren'} @click=${() => void this.startStop()}>${p.measuring ? 'Messung stoppen' : 'Messen'}</button>
        <select title="Zeitfenster der mitlaufenden Anzeige" ?disabled=${p.stopped} @change=${(e: Event) => { this.span = +(e.target as HTMLSelectElement).value; this.live(); }}>${SPANS.map(w => html`<option value=${w} ?selected=${w === this.span}>${w ? `${w.toLocaleString('de-DE')} s` : 'alles'}</option>`)}</select>
        <button class="ui-btn" title=${p.stopped ? 'Auswahl aufheben, ganze Aufzeichnung zeigen' : 'Auswahl aufheben, Anzeige läuft wieder mit'} ?disabled=${!this.view && !this.selection} @click=${() => this.live()}>${p.stopped ? 'Alles zeigen' : 'Mitlaufen'}</button>
        <button class="ui-btn" title="Auswahl bildfüllend" ?disabled=${!this.selection} @click=${() => { this.view = this.selection; }}>Auswahl vergrößern</button>
        <button class="ui-btn" title="Auswahl oder Bild als CSV, höchstens 500 000 Zeilen" @click=${() => void this.save('strom')}>Strom als CSV</button>
        <button class="ui-btn" title="Alle Ereignisse an D0…D7 mit Dauer, Ladung, Energie" @click=${() => void this.save('ereignisse')}>Ereignisse als CSV</button>
        <button class="ui-btn" title="Auswahl oder Bild als Zeitreihen ppk_I, ppk_P, ppk_D0 …" @click=${() => this.toWorkspace()}>In den Workspace</button>
        ${this.board.valuesToggle()}
        <span class="can-count">${rec.seconds.toLocaleString('de-DE', { maximumFractionDigits: 1 })} s${p.lost ? html`, <span class="sb-warn">${p.lost} Werte aufgefüllt</span>` : ''}${p.unchecked ? ', Lücken nicht erkennbar' : ''}${p.calibrated ? '' : ', nicht kalibriert'}</span>
        <button class="ui-btn" title="Ausgang aus, trennen und Ansicht schließen" @click=${() => this.close()}>Schließen</button>
      </div>
      ${this.board.filterBar(p.filtered && this.range()[1] - this.range()[0] < RAW_BELOW_S ? html`<span class="ppk-note">Ausschnitt unter 0,2 s: Einzelwerte</span>` : nothing)}
      ${this.board.toolBar()}
      ${this.board.valuesOpen ? html`<div class="pw-values ${p.measuring ? '' : 'pw-stale'}">
        ${box('Strom (0,1 s)', si(now?.mean, 'A'))}${box('Ladung gesamt', `${si(rec.n ? charge(rec.q) / 3600 : undefined, 'Ah')}`)}${box('Energie gesamt', si(rec.n ? rec.energy(rec.q) : undefined, 'J'))}${box('Spitze gesamt', si(rec.max, 'A'))}${this.board.valuesClose()}
      </div>
      <div class="pw-values ppk-part">
        ${box(this.selection ? 'Auswahl' : 'Bild', si(s && (s.to - s.from) / SAMPLE_RATE, 's'), true)}${box('Mittel', si(s?.mean, 'A'), true)}${box('Minimum', si(s?.min, 'A'), true)}${box('Maximum', si(s?.max, 'A'), true)}${box('Ladung', si(s && charge(s.q), 'As'), true)}${box('Energie', si(s && rec.energy(s.q), 'J'), true)}
      </div>` : nothing}
      <div class="pw-plot ${this.board.signal}"><canvas tabindex="0" title=${PLOT_HINT} @mousedown=${(e: MouseEvent) => this.drag(e)} @dblclick=${(e: MouseEvent) => this.board.dblclick(e)}
        @mousemove=${(e: MouseEvent) => { this.canvas!.title = this.board.hint(e) || PLOT_HINT; }} @keydown=${(e: KeyboardEvent) => this.board.key(e)}></canvas></div>
      <div class="ppk-events">${this.measureView()}${this.board.rangeTable()}${this.board.limitTable()}${p.limits.stats.length && (p.limitsCoarse > 0 || this.board.ranges.some(r => r.a * SAMPLE_RATE < rec.rawFrom)) ? html`<p class="ppk-hint">Vor ${duration(Math.max(p.limitsCoarse, rec.rawFrom / SAMPLE_RATE))} gibt es nur noch 10-ms-Abschnitte (Einzelwerte bleiben 5 Minuten): Zeit darüber, Anzahl und Dauer der Verletzungen sind dort geschätzt.</p>` : nothing}${this.events()}</div>`;
  }
}

function read(key: string): string[] { try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.map(s => typeof s === 'string' ? s : '') : []; } catch { return []; } }
