// Ansicht „Oszilloskop“: Zeitdarstellung mit Trigger, Messwerte, 3D-Spektrum. Steuerung: osc/oscilloscope.ts
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { COLS, oscilloscope as osc, ROWS, SPANS, TDIVS, VDIVS, XDIV, YDIV, type Channel } from '../osc/oscilloscope';
import { writeCsv } from '../osc/files';
import { fixed, Readout } from '../osc/readout';
import { Hantek, HANTEK_NONE_HINT } from '../osc/hantek';
import { DEMOS, RANGES } from '../osc/source';
import type { Slope } from '../osc/analysis';
import { log } from '../log';
import { download } from '../project/browser-folders';
import { project } from '../project/project';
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
  /** Abgleich aufgeklappt; Text: läuft gerade */
  @state() private cal = false;
  @state() private calBusy = '';
  @state() private calCh = 0;
  @state() private calVolt = '4';
  @query('.osc-time canvas') private canvas!: HTMLCanvasElement;
  @query('.osc-3d') private host!: HTMLElement;
  private spec3d?: Spectrum3D;
  /** Laufende Messwerte: feste Stellen, Einheit mit Hysterese */
  private live = new Readout();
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
  private axes() { const s = osc.spec, [bottom, top] = osc.levels(); this.spec3d?.setAxes({ span: s.span, seconds: s.seconds, bottom, top, label: `${osc.source?.device ? 'device' : osc.demo.id}/${s.ch}` }); }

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
    else { g.fillStyle = '#94a3b8'; g.fillText(osc.source ? 'Wartet auf den Trigger …' : 'Oszilloskop verbinden oder Demo starten', 40, h / 2 - 14); }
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
    this.drawCursors(g, w, h);
    let x = 34;
    const foot = (text: string, color: string) => { g.fillStyle = color; g.fillText(text, x, h - 12); x += g.measureText(text).width + 14; };
    foot(`${si(osc.tdiv, 's', 3)}/div`, '#cbd5e1');
    osc.channels.forEach((ch, k) => { if (ch.on) foot(`${volt(ch.vdiv)}/div`, COLORS[k]); });
    if (f) foot(si(f.rate, 'S/s'), '#cbd5e1');
    if (f) { g.textAlign = 'right'; g.fillStyle = f.triggered ? '#4ade80' : '#fb923c'; g.fillText(!osc.running ? 'Angehalten' : f.triggered ? 'Getriggert' : 'Auto, kein Trigger', w - 34, 14); g.textAlign = 'left'; }
  }
  private tx(t: number, w: number) { return w / 2 + (osc.hpos + t / osc.tdiv) * w / XDIV; }
  private drawCursors(g: CanvasRenderingContext2D, w: number, h: number) {
    const c = osc.cursors, ch = osc.channels[c.ch];
    const line = (x0: number, y0: number, x1: number, y1: number, color: string) => { g.strokeStyle = color; g.lineWidth = 1.2; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); };
    const label = (text: string, x: number, y: number, color: string) => { const b = g.measureText(text).width + 8; g.fillStyle = color; g.fillRect(x, y - 8, b, 16); g.fillStyle = '#0b1220'; g.fillText(text, x + 4, y + 0.5); };
    if (c.time) c.t.forEach((t, k) => { const x = this.tx(t, w); line(x, 0, x, h, '#f0abfc'); label('AB'[k], Math.min(w - 18, x + 1), 34, '#f0abfc'); });
    if (c.volt && ch.on) c.v.forEach((v, k) => { const y = this.y(ch, v, h); line(0, y, w, y, COLORS[c.ch]); label('12'[k], w - 56, y, COLORS[c.ch]); });
  }
  /** Messlinie unter der Maus: neuer Wert beim Ziehen */
  private cursorAt(px: number, py: number): { across: boolean; move: (dx: number, dy: number) => void } | undefined {
    const c = osc.cursors, { w, h } = this.size, ch = osc.channels[c.ch];
    // liegen beide übereinander, die zweite: Sie liegt oben
    const near = (d: number[]) => { const k = d[1] <= d[0] ? 1 : 0; return d[k] <= 6 ? k : undefined; };
    const a = c.time ? near(c.t.map(t => Math.abs(this.tx(t, w) - px))) : undefined;
    if (a !== undefined) { const t0 = c.t[a]; return { across: true, move: dx => { c.t[a] = t0 + dx * XDIV / w * osc.tdiv; } }; }
    const b = c.volt && ch.on ? near(c.v.map(v => Math.abs(this.y(ch, v, h) - py))) : undefined;
    if (b !== undefined) { const v0 = c.v[b]; return { across: false, move: (_, dy) => { c.v[b] = v0 - dy * YDIV / h * ch.vdiv; } }; }
    return undefined;
  }
  private hover(e: PointerEvent) { if (!e.buttons) { const c = this.cursorAt(e.offsetX, e.offsetY); this.canvas.style.cursor = c && e.offsetX >= GRAB && e.offsetX <= this.size.w - GRAB ? (c.across ? 'ew-resize' : 'ns-resize') : ''; } }
  private readout() {
    const c = osc.cursors, val = (t: string, v: string) => html`<span>${t} <b>${v}</b></span>`, u = (k: number, t: number) => { const v = osc.valueAt(k, t); return v === undefined ? '–' : V(`${k}${t === c.t[0] ? 'A' : 'B'}`, v); }, V = (key: string, v: number) => this.live.show(`cursor${key}`, v, 'V', { signed: true });
    if (!c.time && !c.volt) return nothing;
    const dt = c.t[1] - c.t[0], sec = (key: string, t: number) => this.live.show(`cursor${key}`, t, 's', { digits: 3, signed: true });
    return html`<div class="can-bar osc-cursors">
      ${c.time ? html`${val('A', sec('A', c.t[0]))}${val('B', sec('B', c.t[1]))}${val('Δt', sec('Δt', dt))}${val('1/Δt', Math.abs(dt) < 1e-12 ? '–' : this.live.show('1/Δt', 1 / Math.abs(dt), 'Hz', { digits: 3 }))}
        ${osc.channels.map((ch, k) => (ch.on ? html`<span style="border-bottom:2px solid ${COLORS[k]}">CH${k + 1} bei A <b>${u(k, c.t[0])}</b> bei B <b>${u(k, c.t[1])}</b></span>` : nothing))}` : nothing}
      ${c.volt ? html`${val('U1', V('U1', c.v[0]))}${val('U2', V('U2', c.v[1]))}${val('ΔU', V('ΔU', c.v[1] - c.v[0]))}` : nothing}</div>`;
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
    let move: (dx: number, dy: number) => void, cur: ReturnType<OscView['cursorAt']>;
    if (x0 > w - GRAB) { const l = t.level; move = (_, dy) => { t.level = l - dy * YDIV / h * tc.vdiv; }; }
    else if (x0 < GRAB) {
      const near = osc.channels.filter(k => k.on).sort((a, b) => Math.abs(this.y(a, 0, h) - y0) - Math.abs(this.y(b, 0, h) - y0))[0], o = near?.offset;
      if (!near) return;
      move = (_, dy) => { near.offset = Math.max(-4, Math.min(4, o - dy * YDIV / h)); };
    } else if ((cur = this.cursorAt(x0, y0))) move = cur.move;
    else { const p = osc.hpos; move = dx => { osc.hpos = Math.max(-5, Math.min(5, p + dx * XDIV / w)); }; }
    c.setPointerCapture(e.pointerId);
    const on = (m: PointerEvent) => { move(m.offsetX - x0, m.offsetY - y0); osc.changed(); };
    const up = () => { c.removeEventListener('pointermove', on); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); };
    c.addEventListener('pointermove', on); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }

  private async run(f: () => unknown) { try { await f(); } catch (e) { log('Oszilloskop', (e as Error).message, 'error'); } }
  /** Aus dem Klick-Handler aufrufen: Die Auswahl des Browsers braucht die Geste */
  private connect() {
    if (!Hantek.supported()) { log('Oszilloskop', 'Dieser Browser kann kein WebUSB (Chrome oder Edge nehmen)', 'error'); return; }
    void this.run(async () => {
      try { await osc.startDevice(await Hantek.request()); log('Oszilloskop', 'Verbunden: Hantek 6022BE'); }
      catch (e) { if ((e as Error).name === 'NotFoundError') log('Oszilloskop', HANTEK_NONE_HINT); else throw e; }
    });
  }
  private name(ext: string) { return `oszi-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`; }
  private save(kind: string) {
    const f = osc.frame;
    if (!kind) return;
    if (!f) { log('Oszilloskop', 'Noch kein Bild', 'warn'); return; }
    void this.run(async () => {
      if (kind === 'ws') { this.store(); return; }
      if (kind === 'csv') {
        const n = this.name('csv'), r = writeCsv(f, osc.channels.map((_, k) => `CH${k + 1}`));
        if (project.ready) await project.write(n, r.text); else download(new Blob([r.text], { type: 'text/csv' }), n);
        log('Oszilloskop', `Gespeichert: ${n}, ${r.rows.toLocaleString('de-DE')} Werte. Im Skript: var T = Readtable("${n}");`);
        return;
      }
      const n = this.name('png'), b = await new Promise<Blob | null>(res => { this.canvas.toBlob(res); });
      if (!b) throw new Error('Das Bild lässt sich nicht speichern');
      if (project.ready) await project.writeMany([[n, new Uint8Array(await b.arrayBuffer())]]); else download(b, n);
      log('Oszilloskop', `Gespeichert: ${n}`);
    });
  }
  private async calibrate(busy: string, f: (d: Hantek) => Promise<string>) {
    const d = osc.source;
    if (!(d instanceof Hantek) || this.calBusy) return;
    this.calBusy = busy;
    try { log('Oszilloskop', await f(d)); } catch (e) { log('Oszilloskop', (e as Error).message, 'error'); } finally { this.calBusy = ''; }
  }
  private calibration() {
    if (!this.cal || !(osc.source instanceof Hantek)) return nothing;
    const c = osc.source.calibration, done = c.zero.flat().some(Boolean), gains = c.gain.map((g, k) => `CH${k + 1} ${g.map(x => num(x, 4)).join(' / ')}`).join('; ');
    const gain = () => this.calibrate('Verstärkung wird gemessen …', async d => {
      const v = Number(this.calVolt.replace(',', '.'));
      if (!this.calVolt.trim() || !Number.isFinite(v)) throw new Error('Spannung in V eingeben');
      return `Verstärkung CH${this.calCh + 1} abgeglichen für ${(await d.calibrateGain(this.calCh, v)).map(r => `±${num(r)} V`).join(', ')}`;
    });
    return html`<div class="osc-cal"><b>Abgleich</b>
      <span>1. Beide Tastköpfe (1:1) an Masse klemmen: <button class="ui-btn osc-zero" ?disabled=${!!this.calBusy} @click=${() => void this.calibrate('Nullpunkt wird gemessen …', async d => { await d.calibrateZero(); return 'Nullpunkt abgeglichen, alle Bereiche'; })}>Nullpunkt messen</button></span>
      <span>2. Gemessene Gleichspannung anlegen, nacheinander etwa 0,4, 0,8, 2 und 4 V: ${this.select('', '', osc.channels.map((_, k) => [k, `CH${k + 1}`] as const), this.calCh, v => { this.calCh = v; })}
        <input class="osc-volt" aria-label="Angelegte Spannung in V" .value=${this.calVolt} @input=${(e: Event) => { this.calVolt = (e.target as HTMLInputElement).value; }}> V <button class="ui-btn osc-gain" ?disabled=${!!this.calBusy} @click=${() => void gain()}>Verstärkung messen</button></span>
      <button class="ui-btn" ?disabled=${!!this.calBusy} @click=${() => { if (osc.source instanceof Hantek) osc.source.resetCalibration(); this.requestUpdate(); }}>Zurücksetzen</button>
      <small>${this.calBusy || `Nullpunkt ${done ? 'abgeglichen' : 'nicht abgeglichen'}. Faktoren für ±${RANGES.map(r => num(r)).join(' / ')} V: ${gains}`}</small></div>`;
  }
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
    const m = c.on ? osc.frame?.measures[k] : undefined, val = (t: string, v: string) => html`<span>${t} <b>${v}</b></span>`, V = (key: string, v: number, signed = false) => this.live.show(key + k, v, 'V', { signed });
    return html`<div class="osc-ch" style="--ch:${COLORS[k]}"><label class="osc-name"><input type="checkbox" .checked=${c.on} @change=${(e: Event) => { c.on = (e.target as HTMLInputElement).checked; osc.changed(); }}><i>${k + 1}</i>${c.name}</label>
      ${this.select(`osc-vdiv${k + 1}`, '', VDIVS.map(v => [v, `${volt(v)}/div`] as const), c.vdiv, v => { c.vdiv = v; }, 'Empfindlichkeit')}
      ${this.select('', '', [[1, '1:1'], [10, '10:1']] as const, c.probe, v => { c.probe = v; }, 'Teiler des Tastkopfs')}
      ${m ? html`${val('Vss', V('Vss', m.vpp))}${val('Mittel', V('Mittel', m.mean, true))}${val('eff', V('eff', m.rms))}${val('f', m.freq ? this.live.show(`f${k}`, m.freq, 'Hz', { digits: 3 }) : '–')}${val('Tastgrad', m.duty !== undefined ? `${fixed(100 * m.duty, 1)} %` : '–')}${m.clipped ? html`<em title="Signal größer als der Eingangsbereich: V/div erhöhen oder Tastkopf 10:1">übersteuert</em>` : nothing}` : nothing}</div>`;
  }

  render() {
    void this.tick;
    const t = osc.trigger, s = osc.spec, spec = (p: Partial<typeof s>) => { osc.spec = { ...osc.spec, ...p }; }, chans = osc.channels.map((c, k) => [k, `CH${k + 1}`] as const);
    return html`<div class="can-bar">
        <b>${osc.source?.name ?? 'Kein Signal'}</b>
        ${osc.source ? nothing : html`<button class="ui-btn osc-connect" title="Hantek 6022BE über WebUSB" @click=${() => this.connect()}>Verbinden</button>`}
        ${osc.source?.device ? nothing : html`<select class="osc-demo" title="Nachgebildetes Signal, ohne Gerät" @change=${(e: Event) => { const d = DEMOS[(e.target as HTMLSelectElement).selectedIndex]; if (osc.source) void this.run(() => osc.startDemo(d)); else { osc.demo = d; osc.changed(); } }}>${DEMOS.map(d => html`<option ?selected=${d === osc.demo}>${d.title}</option>`)}</select>`}
        ${osc.source ? html`<button class="ui-btn osc-run" @click=${() => (osc.running ? osc.stop() : osc.start())}>${osc.running ? 'Anhalten' : 'Start'}</button><button class="ui-btn osc-off" @click=${() => void this.run(() => osc.disconnect())}>${osc.source.device ? 'Trennen' : 'Demo beenden'}</button>${osc.source.device ? html`<button class="ui-btn osc-adjust" aria-pressed=${this.cal} title="Nullpunkt und Verstärkung des Geräts abgleichen" @click=${() => { this.cal = !this.cal; }}>Abgleich</button>` : nothing}` : html`<button class="ui-btn osc-start" @click=${() => void this.run(() => osc.startDemo())}>Demo starten</button>`}
        ${this.select('osc-tdiv', 'Zeit', TDIVS.map(v => [v, `${si(v, 's', 3)}/div`] as const), osc.tdiv, v => { osc.tdiv = v; }, 'Zeitablenkung (Mausrad im Bild)')}
        ${this.select('osc-tch', 'Trigger', chans, t.ch, v => { t.ch = v; })}
        ${this.select<Slope>('osc-slope', '', [['r', '↑'], ['f', '↓']], t.slope, v => { t.slope = v; }, 'Flanke')}
        ${this.select('osc-mode', '', [['auto', 'Auto'], ['normal', 'Normal'], ['single', 'Einzeln']] as const, t.mode, v => { t.mode = v; }, 'Auto: Bild auch ohne Trigger. Normal: Bild nur mit Trigger. Einzeln: nach dem ersten Trigger anhalten')}
        <span class="osc-level">Pegel <b>${this.live.show('Pegel', t.level, 'V', { signed: true })}</b></span>
        ${this.select('osc-cur', 'Cursor', [['', 'aus'], ['t', 'Zeit'], ['v', 'Spannung'], ['tv', 'beide']] as const, `${osc.cursors.time ? 't' : ''}${osc.cursors.volt ? 'v' : ''}` as '' | 't' | 'v' | 'tv', v => { osc.showCursors(v.includes('t'), v.includes('v')); }, 'Messlinien, im Bild ziehen')}
        ${osc.cursors.volt ? this.select('osc-curch', 'an', chans, osc.cursors.ch, v => { osc.showCursors(osc.cursors.time, true, v); }, 'Kanal der Spannungslinien') : nothing}
        <select class="osc-save" ?disabled=${!osc.frame} title="Letzter Block: Bild mit etwas Rand" @change=${(e: Event) => { const s = e.target as HTMLSelectElement, v = s.value; s.value = ''; this.save(v); }}><option value="">Speichern …</option><option value="csv">CSV (alle Werte)</option><option value="png">Bild (PNG)</option><option value="ws">In den Workspace</option></select>
        <span class="osc-layout">${([['zeit', 'Zeit'], ['beide', 'Beide'], ['spektrum', '3D-Spektrum']] as const).map(([v, n]) => html`<button class="ui-btn" aria-pressed=${this.layout === v} @click=${() => { this.layout = v; }}>${n}</button>`)}</span>
        <button class="ui-btn" @click=${() => this.close()}>Schließen</button>
      </div>
      ${this.calibration()}
      <div class="osc-channels">${osc.channels.map((c, k) => this.channel(c, k))}</div>
      ${this.readout()}
      <div class="osc-main ${this.layout}">
        <div class="osc-time"><canvas title="Mausrad: Zeit/div, mit Umschalt V/div. Ziehen: Trigger verschieben, am linken Rand die Nulllinie, am rechten den Triggerpegel" @pointermove=${(e: PointerEvent) => this.hover(e)} @pointerdown=${(e: PointerEvent) => this.down(e)}></canvas></div>
        <div class="osc-spec"><div class="can-bar">
          ${this.select('osc-sch', '3D-Spektrum', chans, s.ch, v => spec({ ch: v }))}
          ${this.select('osc-span', 'bis', SPANS.map(v => [v, si(v, 'Hz')] as const), s.span, v => spec({ span: v }))}
          ${this.select('', 'Verlauf', [5, 10, 20, 60].map(v => [v, `${v} s`] as const), s.seconds, v => spec({ seconds: v }))}
          ${this.select('', 'Dynamik', [40, 60, 80].map(v => [v, `${v} dB`] as const), s.dynamic, v => spec({ dynamic: v }))}
          <span class="osc-layout">${([['schraeg', 'Schräg'], ['vorn', 'Vorn'], ['oben', 'Oben']] as [View3D, string][]).map(([v, n]) => html`<button class="ui-btn" title="Blickrichtung; frei drehen mit der Maus" @click=${() => this.spec3d?.view(v)}>${n}</button>`)}</span>
          <span class="osc-peak">${osc.peak ? html`Spitze <b>${this.live.show('Spitze', osc.peak.f, 'Hz', { digits: 3 })}</b> <b>${fixed(osc.peak.db, 1, 3, true)} dBV</b>` : nothing}</span></div>
          <div class="osc-3d">${this.no3d ? html`<p>${this.no3d}</p>` : nothing}</div></div>
      </div>`;
  }
}
