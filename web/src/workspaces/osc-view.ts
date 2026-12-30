// Ansicht „Oszilloskop“: Zeitdarstellung mit Trigger, Messwerte, 3D-Spektrum. Steuerung: osc/oscilloscope.ts
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { COLS, oscilloscope as osc, ROWS, SPANS, TDIVS, VDIVS, XDIV, YDIV, type Channel } from '../osc/oscilloscope';
import { DEMOS } from '../osc/source';
import type { Slope } from '../osc/analysis';
import { log } from '../log';
import { scripts } from '../script/engine';
import type { Spectrum3D, View3D } from '../ui/spectrum3d';

const COLORS = ['#facc15', '#22d3ee'], GRAB = 26;
const num = (v: number, digits = 4) => v.toLocaleString('de-DE', { maximumSignificantDigits: digits });
const si = (v: number, unit: string, digits = 4) => { const a = Math.abs(v), [f, p] = a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : a >= 1 || a < 1e-12 ? [1, ''] : a >= 0.9995e-3 ? [1e-3, 'm'] : a >= 0.9995e-6 ? [1e-6, 'µ'] : [1e-9, 'n']; return `${num(v / f, digits)} ${p}${unit}`; };
const volt = (v: number) => (Math.abs(v) < 5e-4 ? '0 V' : si(v, 'V', 3));

@customElement('osc-view')
export class OscView extends LitElement {
  @property({ attribute: false }) close!: () => void;
  @state() private tick = 0;
  @state() private layout: 'beide' | 'zeit' | 'spektrum' = 'beide';
  @state() private no3d = '';
  @query('.osc-time canvas') private canvas!: HTMLCanvasElement;
  @query('.osc-3d') private host!: HTMLElement;
  private spec3d?: Spectrum3D;
  private off?: () => void;
  private ro = new ResizeObserver(() => this.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.off = osc.onChange(() => this.tick++); this.ro.observe(this); if (this.hasUpdated) void this.load3d(); }
  disconnectedCallback() { super.disconnectedCallback(); this.off?.(); this.ro.disconnect(); osc.onRow = undefined; this.spec3d?.dispose(); this.spec3d = undefined; }
  protected firstUpdated() { this.canvas.addEventListener('wheel', e => this.wheel(e), { passive: false }); void this.load3d(); }
  protected updated() { this.draw(); this.axes(); }

  private async load3d() {
    try {
      const m = await import('../ui/spectrum3d');
      if (!this.isConnected || this.spec3d) return;
      this.spec3d = new m.Spectrum3D(this.host, COLS, ROWS);
      this.axes();
      osc.onRow = r => { this.axes(); this.spec3d?.push(r); };
    } catch (e) { this.no3d = `3D-Darstellung nicht verfügbar (WebGL): ${(e as Error).message}`; }
  }
  private axes() { const s = osc.spec, [bottom, top] = osc.levels(); this.spec3d?.setAxes({ span: s.span, seconds: s.seconds, bottom, top, label: `${osc.demo.id}/${s.ch}` }); }

  // ---- Zeitdarstellung ----
  private get size() { return { w: this.canvas.clientWidth, h: this.canvas.clientHeight }; }
  private y(c: Channel, v: number, h: number) { return h / 2 - (v / c.vdiv + c.offset) * h / YDIV; }
  private draw() {
    const c = this.canvas, { w, h } = this.size;
    if (!w || !h) return;
    const dpr = devicePixelRatio || 1, g = c.getContext('2d')!;
    c.width = w * dpr; c.height = h * dpr; g.scale(dpr, dpr);
    g.fillStyle = '#0b1220'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#94a3b8';
    for (let k = 1; k < XDIV; k++) { g.globalAlpha = k === XDIV / 2 ? 0.5 : 0.2; g.fillRect(Math.round(k * w / XDIV), 0, 1, h); }
    for (let k = 1; k < YDIV; k++) { g.globalAlpha = k === YDIV / 2 ? 0.5 : 0.2; g.fillRect(0, Math.round(k * h / YDIV), w, 1); }
    g.globalAlpha = 1; g.font = '600 12px system-ui, sans-serif'; g.textBaseline = 'middle';
    const f = osc.frame;
    if (f) osc.channels.forEach((ch, k) => { if (ch.on && f.ch[k]) this.trace(g, f.ch[k]!, ch, COLORS[k], w, h); });
    else { g.fillStyle = '#94a3b8'; g.fillText(osc.source ? 'Wartet auf den Trigger …' : 'Demo starten, um ein nachgebildetes Signal zu sehen', 40, h / 2 - 14); }
    // Nulllinien links, Triggerpegel rechts, Triggerzeitpunkt oben
    const tag = (x: number, y: number, dir: 1 | -1, color: string, text: string) => {
      g.fillStyle = color; g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + dir * 16, y - 8); g.lineTo(x + dir * 23, y); g.lineTo(x + dir * 16, y + 8); g.lineTo(x, y + 8); g.fill();
      g.fillStyle = '#0b1220'; g.textAlign = 'center'; g.fillText(text, x + dir * 9, y + 0.5); g.textAlign = 'left';
    };
    const clamp = (y: number) => Math.max(9, Math.min(h - 9, y));
    osc.channels.forEach((ch, k) => { if (ch.on) tag(0, clamp(this.y(ch, 0, h)), 1, COLORS[k], String(k + 1)); });
    const t = osc.trigger, tc = osc.channels[t.ch], ty = clamp(this.y(tc, t.level, h)), tx = w / 2 + osc.hpos * w / XDIV;
    g.globalAlpha = 0.5; g.strokeStyle = COLORS[t.ch]; g.setLineDash([4, 5]); g.beginPath(); g.moveTo(24, ty); g.lineTo(w - 24, ty); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    tag(w, ty, -1, COLORS[t.ch], 'T');
    g.fillStyle = '#f97316'; g.beginPath(); g.moveTo(tx - 7, 0); g.lineTo(tx + 7, 0); g.lineTo(tx, 11); g.fill();
    g.fillStyle = '#cbd5e1';
    g.fillText(`${si(osc.tdiv, 's', 3)}/div${f ? `   ${si(f.rate, 'S/s')}` : ''}`, 34, h - 12);
    if (f) { g.textAlign = 'right'; g.fillStyle = f.triggered ? '#4ade80' : '#fb923c'; g.fillText(!osc.running ? 'Angehalten' : f.triggered ? 'Getriggert' : 'Auto, kein Trigger', w - 34, 14); g.textAlign = 'left'; }
  }
  private trace(g: CanvasRenderingContext2D, d: Float32Array, c: Channel, color: string, w: number, h: number) {
    const f = osc.frame!, per = osc.tdiv * XDIV * f.rate / w, from = f.at - (0.5 + osc.hpos / XDIV) * w * per;
    g.strokeStyle = color; g.lineJoin = 'round'; g.beginPath();
    if (per <= 2) for (let i = Math.max(0, Math.floor(from)); i < d.length; i++) { const x = (i - from) / per; g.lineTo(x, this.y(c, d[i], h)); if (x > w) break; }
    else for (let x = 0; x < w; x++) { // je Pixelspalte Kleinst- und Größtwert, Anschluss an die Nachbarspalte
      let lo = Infinity, hi = -Infinity;
      for (let i = Math.max(0, Math.floor(from + x * per)); i <= from + (x + 1) * per && i < d.length; i++) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (lo <= hi) { g.lineTo(x + 0.5, this.y(c, hi, h)); g.lineTo(x + 0.5, this.y(c, lo, h) + 0.5); }
    }
    g.globalAlpha = 0.25; g.lineWidth = 5; g.stroke(); g.globalAlpha = 1; g.lineWidth = 1.5; g.stroke();
  }

  private step(list: number[], v: number, d: number) { return list[Math.max(0, Math.min(list.length - 1, list.indexOf(v) + d))]; }
  private wheel(e: WheelEvent) {
    const d = Math.sign(e.deltaY || e.deltaX);
    if (!d) return;
    e.preventDefault();
    if (e.shiftKey) { const c = osc.channels[osc.trigger.ch]; c.vdiv = this.step(VDIVS, c.vdiv, d); } else osc.tdiv = this.step(TDIVS, osc.tdiv, d);
    osc.changed();
  }
  /** Ziehen: rechts am Rand der Triggerpegel, links die Nulllinie des Kanals, sonst die Lage des Triggers im Bild */
  private down(e: PointerEvent) {
    if (e.button) return;
    const c = this.canvas, { w, h } = this.size, x0 = e.offsetX, y0 = e.offsetY, t = osc.trigger, tc = osc.channels[t.ch];
    let move: (dx: number, dy: number) => void;
    if (x0 > w - GRAB) { const l = t.level; move = (_, dy) => { t.level = l - dy * YDIV / h * tc.vdiv; }; }
    else if (x0 < GRAB) {
      const near = osc.channels.filter(k => k.on).sort((a, b) => Math.abs(this.y(a, 0, h) - y0) - Math.abs(this.y(b, 0, h) - y0))[0], o = near?.offset;
      if (!near) return;
      move = (_, dy) => { near.offset = Math.max(-4, Math.min(4, o - dy * YDIV / h)); };
    } else { const p = osc.hpos; move = dx => { osc.hpos = Math.max(-5, Math.min(5, p + dx * XDIV / w)); }; }
    c.setPointerCapture(e.pointerId);
    const on = (m: PointerEvent) => { move(m.offsetX - x0, m.offsetY - y0); osc.changed(); };
    const up = () => { c.removeEventListener('pointermove', on); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); };
    c.addEventListener('pointermove', on); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }

  private async run(f: () => unknown) { try { await f(); } catch (e) { log('Oszilloskop', (e as Error).message, 'error'); } }
  private store() {
    const f = osc.frame;
    if (!f) return;
    const n = f.ch.find(Boolean)!.length, names = ['osz_CH1', 'osz_CH2'].filter((_, k) => f.ch[k]);
    scripts.store(Array.from({ length: n }, (_, i) => (i - f.at) / f.rate), Object.fromEntries(names.map(s => [s, Array.from(f.ch[+s.slice(-1) - 1]!)])));
    log('Oszilloskop', `In den Workspace: ${names.join(', ')} (${n.toLocaleString('de-DE')} Werte, ${si(f.rate, 'S/s')})`);
  }

  // ---- Darstellung ----
  private select<T extends string | number>(cls: string, label: string, list: readonly (readonly [T, string])[], value: T, set: (v: T) => void, title = '') {
    return html`<label title=${title}>${label} <select class=${cls} @change=${(e: Event) => { set(list[(e.target as HTMLSelectElement).selectedIndex][0]); osc.changed(); }}>${list.map(([v, t]) => html`<option ?selected=${v === value}>${t}</option>`)}</select></label>`;
  }
  private channel(c: Channel, k: number) {
    const m = c.on ? osc.frame?.measures[k] : undefined, val = (t: string, v: string) => html`<span>${t} <b>${v}</b></span>`;
    return html`<div class="osc-ch" style="--ch:${COLORS[k]}"><label class="osc-name"><input type="checkbox" .checked=${c.on} @change=${(e: Event) => { c.on = (e.target as HTMLInputElement).checked; osc.changed(); }}><i>${k + 1}</i>${c.name}</label>
      ${this.select(`osc-vdiv${k + 1}`, '', VDIVS.map(v => [v, `${volt(v)}/div`] as const), c.vdiv, v => { c.vdiv = v; }, 'Empfindlichkeit')}
      ${this.select('', '', [[1, '1:1'], [10, '10:1']] as const, c.probe, v => { c.probe = v; }, 'Teiler des Tastkopfs')}
      ${m ? html`${val('Vss', volt(m.vpp))}${val('Mittel', volt(m.mean))}${val('eff', volt(m.rms))}${val('f', m.freq ? si(m.freq, 'Hz') : '–')}${val('Tastgrad', m.duty !== undefined ? `${num(100 * m.duty, 3)} %` : '–')}${m.clipped ? html`<em title="Signal größer als der Eingangsbereich: V/div erhöhen oder Tastkopf 10:1">übersteuert</em>` : nothing}` : nothing}</div>`;
  }

  render() {
    void this.tick;
    const t = osc.trigger, s = osc.spec, spec = (p: Partial<typeof s>) => { osc.spec = { ...osc.spec, ...p }; }, chans = osc.channels.map((c, k) => [k, `CH${k + 1}`] as const);
    return html`<div class="can-bar">
        <b>${osc.source?.name ?? 'Kein Signal'}</b>
        <select class="osc-demo" title="Nachgebildetes Signal, ohne Gerät" @change=${(e: Event) => { const d = DEMOS[(e.target as HTMLSelectElement).selectedIndex]; if (osc.source) void this.run(() => osc.startDemo(d)); else { osc.demo = d; osc.changed(); } }}>${DEMOS.map(d => html`<option ?selected=${d === osc.demo}>${d.title}</option>`)}</select>
        ${osc.source ? html`<button class="ui-btn osc-run" @click=${() => (osc.running ? osc.stop() : osc.start())}>${osc.running ? 'Anhalten' : 'Start'}</button>` : html`<button class="ui-btn osc-start" @click=${() => void this.run(() => osc.startDemo())}>Demo starten</button>`}
        ${this.select('osc-tdiv', 'Zeit', TDIVS.map(v => [v, `${si(v, 's', 3)}/div`] as const), osc.tdiv, v => { osc.tdiv = v; }, 'Zeitablenkung (Mausrad im Bild)')}
        ${this.select('osc-tch', 'Trigger', chans, t.ch, v => { t.ch = v; })}
        ${this.select<Slope>('osc-slope', '', [['r', '↑'], ['f', '↓']], t.slope, v => { t.slope = v; }, 'Flanke')}
        ${this.select('osc-mode', '', [['auto', 'Auto'], ['normal', 'Normal'], ['single', 'Einzeln']] as const, t.mode, v => { t.mode = v; }, 'Auto: Bild auch ohne Trigger. Normal: Bild nur mit Trigger. Einzeln: nach dem ersten Trigger anhalten')}
        <span class="osc-level">Pegel ${volt(t.level)}</span>
        <button class="ui-btn" ?disabled=${!osc.frame} title="Letzten Block als osz_CH1, osz_CH2 in den Workspace" @click=${() => this.store()}>In den Workspace</button>
        <span class="osc-layout">${([['zeit', 'Zeit'], ['beide', 'Beide'], ['spektrum', '3D-Spektrum']] as const).map(([v, n]) => html`<button class="ui-btn" aria-pressed=${this.layout === v} @click=${() => { this.layout = v; }}>${n}</button>`)}</span>
        <button class="ui-btn" @click=${() => this.close()}>Schließen</button>
      </div>
      <div class="osc-channels">${osc.channels.map((c, k) => this.channel(c, k))}</div>
      <div class="osc-main ${this.layout}">
        <div class="osc-time"><canvas title="Mausrad: Zeit/div, mit Umschalt V/div. Ziehen: Trigger verschieben, am linken Rand die Nulllinie, am rechten den Triggerpegel" @pointerdown=${(e: PointerEvent) => this.down(e)}></canvas></div>
        <div class="osc-spec"><div class="can-bar">
          ${this.select('osc-sch', '3D-Spektrum', chans, s.ch, v => spec({ ch: v }))}
          ${this.select('osc-span', 'bis', SPANS.map(v => [v, si(v, 'Hz')] as const), s.span, v => spec({ span: v }))}
          ${this.select('', 'Verlauf', [5, 10, 20, 60].map(v => [v, `${v} s`] as const), s.seconds, v => spec({ seconds: v }))}
          ${this.select('', 'Dynamik', [40, 60, 80].map(v => [v, `${v} dB`] as const), s.dynamic, v => spec({ dynamic: v }))}
          <span class="osc-layout">${([['schraeg', 'Schräg'], ['vorn', 'Vorn'], ['oben', 'Oben']] as [View3D, string][]).map(([v, n]) => html`<button class="ui-btn" title="Blickrichtung; frei drehen mit der Maus" @click=${() => this.spec3d?.view(v)}>${n}</button>`)}</span>
          <span class="osc-peak">${osc.peak ? html`Spitze <b>${si(osc.peak.f, 'Hz')}</b> ${num(osc.peak.db, 3)} dBV` : nothing}</span></div>
          <div class="osc-3d">${this.no3d ? html`<p>${this.no3d}</p>` : nothing}</div></div>
      </div>`;
  }
}
