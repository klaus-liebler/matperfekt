// Ansicht „Power Profiler (PPK2)“ im Tab „Gerät“ (docs/ppk2.md): Stromverlauf mit den Eingängen D0…D7 auf derselben
// Zeitachse, Kennzahlen eines Ausschnitts und Energie je Ereignis. Logik in hw/power-profiler.ts und hw/power-recording.ts.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { confirmDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import { drawPlotOn, type Plotted } from '../ui/scope';
import { download } from '../ui/export-image';
import { SAMPLE_RATE, type Ppk2Mode } from '../hw/ppk2';
import { charge, type Phase, type PhaseStats } from '../hw/power-recording';
import { profiler } from '../hw/power-profiler';

const SPANS = [0.1, 1, 5, 10, 60, 300, 0];
const LANE = 16;
const CSV_ROWS = 500_000, WORKSPACE_ROWS = 100_000;
/** Ab dieser Spannung fragt „Ausgang ein“ nach: 3,3-V-Schaltungen nehmen darüber Schaden */
const ASK_ABOVE_MV = 3600;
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
  private plot?: Plotted;
  private timer = 0;
  private off?: () => void;
  private ro = new ResizeObserver(() => this.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.timer = window.setInterval(() => { if (this.offsetParent && profiler.measuring) this.tick++; }, 200);
    this.off = profiler.onChange(() => this.tick++);
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.off?.(); this.ro.disconnect(); }
  protected firstUpdated() { this.canvas!.addEventListener('wheel', e => this.wheel(e), { passive: false }); }
  protected updated() { this.draw(); }

  /** Gezeigter Ausschnitt in s */
  private range(): [number, number] {
    const end = profiler.rec.seconds;
    return this.view ?? (this.span ? [Math.max(0, end - this.span), Math.max(end, this.span)] : [0, Math.max(end, 0.001)]);
  }
  /** Ausschnitt für Kennzahlen und Export: die Auswahl, sonst das ganze Bild */
  private portion(): [number, number] { const [a, b] = this.selection ?? this.range(); return [a * SAMPLE_RATE, b * SAMPLE_RATE]; }

  private draw() {
    const c = this.canvas, rec = profiler.rec;
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d')!;
    c.width = w * dpr; c.height = h * dpr; g.scale(dpr, dpr);
    const [from, to] = this.range(), e = rec.envelope(from * SAMPLE_RATE, to * SAMPLE_RATE, Math.max(200, w));
    const lanes = this.lanes(), top = h - lanes.length * LANE;
    let peak = 0;
    for (const v of e.hi) if (v > peak) peak = v;
    const [scale, unit] = peak >= 1 ? [1, 'A'] : peak >= 1e-3 ? [1e3, 'mA'] : [1e6, 'µA'];
    const x: number[] = [], y: number[] = [];
    e.t.forEach((t, k) => { x.push(t); y.push(e.lo[k] * scale); if (e.hi[k] !== e.lo[k]) { x.push(t); y.push(e.hi[k] * scale); } });
    const phases = this.channel >= 0 ? rec.channels[this.channel].phases.filter(p => p.high === this.high && p.b > from * SAMPLE_RATE && p.a < to * SAMPLE_RATE) : [];
    const bands = [...(phases.length <= 400 ? phases.map(p => ({ x: [p.a / SAMPLE_RATE, p.b / SAMPLE_RATE] as [number, number] })) : []),
      ...(this.selection ? [{ x: this.selection, color: 'rgba(37,99,235,0.18)' }] : [])];
    this.plot = drawPlotOn(g, w, top, [{ x, y, label: `Strom in ${unit}` }], { xUnit: ' s', xlim: [from, to], bands });
    const p = this.plot;
    if (!p) return;
    const ink = getComputedStyle(this).color;
    g.font = '11px sans-serif';
    lanes.forEach((ch, row) => {
      const y0 = top + row * LANE + 3, hh = LANE - 6, bit = 1 << ch;
      g.globalAlpha = 1; g.fillStyle = ink;
      g.fillText(`D${ch}`, p.area.x - 22, y0 + hh);
      g.globalAlpha = ch === this.channel ? 0.9 : 0.55;
      e.t.forEach((t, k) => {
        const a = p.px(t), b = p.px(e.t[k + 1] ?? Math.min(to, rec.seconds)), width = Math.max(1, b - a);
        // voll: high, Strich unten: low, halbe Höhe: beides in dieser Spalte
        if (e.and[k] & bit) g.fillRect(a, y0, width, hh); else if (e.or[k] & bit) g.fillRect(a, y0 + hh / 2, width, hh / 2); else g.fillRect(a, y0 + hh - 1, width, 1);
      });
    });
    g.globalAlpha = 1;
  }
  private lanes() { return [0, 1, 2, 3, 4, 5, 6, 7].filter(c => profiler.rec.moved >> c & 1); }

  private wheel(e: WheelEvent) {
    if (!this.plot) return;
    e.preventDefault();
    const [a, b] = this.range(), end = Math.max(profiler.rec.seconds, 1e-3);
    const delta = e.deltaY || e.deltaX; // mit Umschalt rollen manche Browser waagrecht
    if (e.shiftKey) { const d = (b - a) * 0.15 * Math.sign(delta); this.view = [a + d, b + d]; return; }
    const at = this.plot.x(e.offsetX), f = delta > 0 ? 1.25 : 0.8;
    const len = Math.max(20 / SAMPLE_RATE, (b - a) * f);
    if (len >= end && delta > 0) { this.view = [0, end]; return; }
    const from = at - (at - a) / (b - a) * len;
    this.view = [from, from + len];
  }
  private drag(e: PointerEvent) {
    if (!this.plot || e.button) return;
    const c = this.canvas!, x0 = e.offsetX, at = (px: number) => Math.max(0, Math.min(profiler.rec.seconds, this.plot!.x(px)));
    this.view = this.range(); // sonst läuft das Bild unter der Maus weg
    const t0 = at(x0);
    c.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { if (Math.abs(m.offsetX - x0) > 3) { const t = at(m.offsetX); this.selection = [Math.min(t0, t), Math.max(t0, t)]; } };
    const up = (m: PointerEvent) => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); if (Math.abs(m.offsetX - x0) <= 3) this.selection = undefined; };
    c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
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
        <button class="ui-btn ppk-run" ?disabled=${!p.connected} title=${p.measuring ? 'Messung anhalten; der Ausgang bleibt, wie er ist' : 'Neue Aufzeichnung beginnen; die bisherige geht verloren'} @click=${() => void this.startStop()}>${p.measuring ? 'Messung anhalten' : 'Messen'}</button>
        <select title="Zeitfenster der mitlaufenden Anzeige" @change=${(e: Event) => { this.span = +(e.target as HTMLSelectElement).value; this.live(); }}>${SPANS.map(w => html`<option value=${w} ?selected=${w === this.span}>${w ? `${w.toLocaleString('de-DE')} s` : 'alles'}</option>`)}</select>
        <button class="ui-btn" title="Auswahl aufheben, Anzeige läuft wieder mit" ?disabled=${!this.view && !this.selection} @click=${() => this.live()}>Mitlaufen</button>
        <button class="ui-btn" title="Auswahl bildfüllend" ?disabled=${!this.selection} @click=${() => { this.view = this.selection; }}>Auswahl vergrößern</button>
        <button class="ui-btn" title="Auswahl oder Bild als CSV, höchstens 500 000 Zeilen" @click=${() => void this.save('strom')}>Strom als CSV</button>
        <button class="ui-btn" title="Alle Ereignisse an D0…D7 mit Dauer, Ladung, Energie" @click=${() => void this.save('ereignisse')}>Ereignisse als CSV</button>
        <button class="ui-btn" title="Auswahl oder Bild als Zeitreihen ppk_I, ppk_P, ppk_D0 …" @click=${() => this.toWorkspace()}>In den Workspace</button>
        <span class="can-count">${rec.seconds.toLocaleString('de-DE', { maximumFractionDigits: 1 })} s${p.lost ? html`, <span class="sb-warn">${p.lost} Werte aufgefüllt</span>` : ''}${p.unchecked ? ', Lücken nicht erkennbar' : ''}${p.calibrated ? '' : ', nicht kalibriert'}</span>
        <button class="ui-btn" title="Ausgang aus, trennen und Ansicht schließen" @click=${() => this.close()}>Schließen</button>
      </div>
      <div class="pw-values ${p.measuring ? '' : 'pw-stale'}">
        ${box('Strom (0,1 s)', si(now?.mean, 'A'))}${box('Ladung gesamt', `${si(rec.n ? charge(rec.q) / 3600 : undefined, 'Ah')}`)}${box('Energie gesamt', si(rec.n ? rec.energy(rec.q) : undefined, 'J'))}${box('Spitze gesamt', si(rec.max, 'A'))}
      </div>
      <div class="pw-values ppk-part">
        ${box(this.selection ? 'Auswahl' : 'Bild', si(s && (s.to - s.from) / SAMPLE_RATE, 's'), true)}${box('Mittel', si(s?.mean, 'A'), true)}${box('Minimum', si(s?.min, 'A'), true)}${box('Maximum', si(s?.max, 'A'), true)}${box('Ladung', si(s && charge(s.q), 'As'), true)}${box('Energie', si(s && rec.energy(s.q), 'J'), true)}
      </div>
      <div class="pw-plot"><canvas title="Ziehen: Ausschnitt auswählen. Mausrad: Zeitachse dehnen, mit Umschalt verschieben." @pointerdown=${(e: PointerEvent) => this.drag(e)}></canvas></div>
      <div class="ppk-events">${this.events()}</div>`;
  }
}

function read(key: string): string[] { try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.map(s => typeof s === 'string' ? s : '') : []; } catch { return []; } }
