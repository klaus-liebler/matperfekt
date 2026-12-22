// Ansicht „Logikanalysator“: Aufnahme mit Trigger, Zeitdiagramm mit Cursorn, Protokoll-Decoder, Dateien. Steuerung: logic/analyzer.ts
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { analyzer, type ActiveDecoder } from '../logic/analyzer';
import type { Cond } from '../logic/capture';
import { DECODERS, type Ann } from '../logic/decoders';
import { rateText, readRaw, readSr, readVcd, writeCsv, writeSr, writeVcd } from '../logic/formats';
import { FX2_NONE_HINT, Fx2Device, RATES } from '../logic/fx2';
import { DEMO_NAMES, DemoSource } from '../logic/signals';
import { log } from '../log';
import { download } from '../project/browser-folders';
import { project } from '../project/project';
import { scripts } from '../script/engine';

const HEAD = 24, ROW = 34, LANE = 20, SNAP = 8, LIST = 500, WORKSPACE_ROWS = 100_000;
const COLORS = ['#64748b', '#a16207', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#2563eb', '#9333ea'];
const FILL = { data: '#2563eb', control: '#64748b', error: '#dc2626' };
const LIMITS = [1e3, 1e4, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7, 1e8, 5e8];
const CONDS: [Cond, string][] = [['', '–'], ['0', 'low'], ['1', 'high'], ['r', '↑'], ['f', '↓'], ['e', '↕']];

const time = (s: number, digits = 5) => { const a = Math.abs(s), [f, u] = a >= 1 || a < 1e-12 ? [1, 's'] : a >= 1e-3 ? [1e-3, 'ms'] : a >= 1e-6 ? [1e-6, 'µs'] : [1e-9, 'ns']; return `${(s / f).toLocaleString('de-DE', { maximumSignificantDigits: digits })} ${u}`; };
const freq = (hz: number) => { const [f, u] = hz >= 1e6 ? [1e6, 'MHz'] : hz >= 1e3 ? [1e3, 'kHz'] : [1, 'Hz']; return `${(hz / f).toLocaleString('de-DE', { maximumSignificantDigits: 5 })} ${u}`; };
const count = (n: number) => (n >= 1e6 ? `${n / 1e6} Mio.` : n.toLocaleString('de-DE'));

@customElement('logic-view')
export class LogicView extends LitElement {
  @property({ attribute: false }) close!: () => void;
  @state() private tick = 0;
  /** Erster sichtbarer Abtastwert und Abtastwerte je Pixel; ohne view die ganze Aufnahme */
  @state() private view?: { from: number; spp: number };
  @state() private cursors?: [number, number];
  @state() private hover = '';
  @state() private selected?: number;
  @state() private filter = '';
  @query('canvas') private canvas?: HTMLCanvasElement;
  @query('input[type=file]') private file!: HTMLInputElement;
  private pulse?: { ch: number; a: number; b: number };
  private off?: () => void;
  private timer = 0;
  private shown?: object;
  private ro = new ResizeObserver(() => this.draw());

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.off = analyzer.onChange(() => this.tick++);
    this.timer = window.setInterval(() => { if (analyzer.running && this.offsetParent) this.tick++; }, 150);
    this.ro.observe(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); this.off?.(); clearInterval(this.timer); this.ro.disconnect(); }
  protected firstUpdated() { this.canvas!.addEventListener('wheel', e => this.wheel(e), { passive: false }); }
  protected willUpdate() { if (this.shown !== analyzer.capture) { this.shown = analyzer.capture; this.view = this.cursors = this.pulse = undefined; this.hover = ''; } }
  protected updated() { this.draw(); }

  private get width() { return this.canvas?.clientWidth || 1; }
  private window(): { from: number; spp: number } {
    const cap = analyzer.capture;
    return this.view ?? { from: 0, spp: Math.max(1, analyzer.running && !analyzer.waiting ? analyzer.settings.limit : cap?.n ?? 1) / this.width };
  }
  private x(i: number) { const v = this.window(); return (i - v.from) / v.spp; }
  private sampleAt(px: number) { const v = this.window(); return v.from + px * v.spp; }
  private visible() { return [0, 1, 2, 3, 4, 5, 6, 7].filter(k => !analyzer.settings.hidden[k]); }
  private seconds(i: number) { const c = analyzer.capture!; return (i - (c.trigger ?? 0)) / c.rate; }

  private draw() {
    const c = this.canvas, cap = analyzer.capture;
    if (!c?.clientWidth) return;
    const w = c.clientWidth, ch = this.visible(), h = HEAD + ch.length * ROW + analyzer.decoders.reduce((a, d) => a + d.decoder.rows.length * LANE + 4, 0) + 4;
    const dpr = devicePixelRatio || 1, g = c.getContext('2d')!;
    c.style.height = `${h}px`; c.width = w * dpr; c.height = h * dpr; g.scale(dpr, dpr);
    const ink = getComputedStyle(this).color;
    g.font = '11px sans-serif'; g.fillStyle = g.strokeStyle = ink; g.textBaseline = 'middle';
    if (!cap?.n) { g.globalAlpha = 0.6; g.fillText(analyzer.waiting ? 'Wartet auf den Trigger …' : 'Noch keine Aufnahme', 12, HEAD + 16); return; }
    const { from, spp } = this.window(), zero = cap.trigger ?? 0;
    // Teilung, Null ist der Trigger
    const step = this.step();
    for (let k = Math.ceil((from - zero) / cap.rate / step); ; k++) {
      const x = (k * step * cap.rate + zero - from) / spp;
      if (x > w) break;
      g.globalAlpha = 0.12; g.fillRect(Math.round(x), HEAD - 4, 1, h);
    }
    // Kanäle: je Pixelspalte ODER und UND der Abtastwerte einschließlich des ersten der nächsten Spalte
    const cols: [number, number][] = [];
    for (let x = 0; x < w; x++) {
      const a = Math.floor(from + x * spp), b = Math.floor(from + (x + 1) * spp) + 1;
      cols.push(b <= 0 || a >= cap.n ? [-1, 0] : cap.range(a, b));
    }
    ch.forEach((k, r) => {
      const top = HEAD + r * ROW + 7, bottom = HEAD + (r + 1) * ROW - 5, m = 1 << k;
      g.globalAlpha = 0.12; g.fillStyle = ink; g.fillRect(0, HEAD + (r + 1) * ROW, w, 1);
      g.globalAlpha = 1; g.fillStyle = COLORS[k];
      for (let x = 0; x < w;) {
        const kind = (x0: number) => { const [or, and] = cols[x0]; return or < 0 ? 3 : or & m ? (and & m ? 1 : 2) : 0; }, q = kind(x);
        let e = x + 1; while (e < w && kind(e) === q) e++;
        if (q === 1) g.fillRect(x, top, e - x, 1.5); else if (q === 0) g.fillRect(x, bottom - 1.5, e - x, 1.5); else if (q === 2) g.fillRect(x, top, e - x, bottom - top);
        x = e;
      }
      if (this.pulse?.ch === k) {
        const a = this.x(this.pulse.a), b = this.x(this.pulse.b), y = (top + bottom) / 2;
        g.fillStyle = ink; g.globalAlpha = 0.8; g.fillRect(Math.max(0, a), y, Math.min(w, b) - Math.max(0, a), 1); g.fillRect(a, y - 4, 1, 9); g.fillRect(b, y - 4, 1, 9);
      }
    });
    // Decoder: Einträge als Balken; was zusammen unter 2 Pixel breit ist, als ein Strich
    let y = HEAD + ch.length * ROW + 4;
    for (const d of analyzer.decoders) {
      d.decoder.rows.forEach((_, r) => { this.lane(g, d.rows[r] ?? [], y + r * LANE, w); });
      y += d.decoder.rows.length * LANE + 4;
      g.globalAlpha = 0.12; g.fillStyle = ink; g.fillRect(0, y - 3, w, 1);
    }
    this.axis(g, w, ink);
    const mark = (i: number, color: string, label: string) => {
      const x = this.x(i);
      if (x < -20 || x > w) return;
      g.globalAlpha = 1; g.fillStyle = color; g.fillRect(x, 0, 1.5, h);
      const tw = g.measureText(label).width + 8; g.fillRect(x, HEAD - 11, tw, 13); g.fillStyle = '#fff'; g.fillText(label, x + 4, HEAD - 4);
    };
    if (cap.trigger !== undefined) mark(cap.trigger, '#dc2626', 'T');
    this.cursors?.forEach((i, k) => mark(i, '#0891b2', 'AB'[k]));
  }

  /** Zeitachse; bleibt oben stehen, wenn die Kanäle gescrollt sind */
  private axis(g: CanvasRenderingContext2D, w: number, ink: string) {
    const cap = analyzer.capture!, { from, spp } = this.window(), zero = cap.trigger ?? 0, top = this.querySelector('.la-main')?.scrollTop ?? 0;
    g.globalAlpha = 1; g.fillStyle = getComputedStyle(this).backgroundColor; g.fillRect(0, top, w, HEAD - 4);
    g.fillStyle = ink; g.globalAlpha = 0.8;
    const step = this.step();
    for (let k = Math.ceil((from - zero) / cap.rate / step); ; k++) {
      const x = (k * step * cap.rate + zero - from) / spp;
      if (x > w) break;
      g.fillText(time(k * step || 0), x + 3, top + 9);
    }
  }
  private step() { const raw = this.window().spp / analyzer.capture!.rate * 110, p10 = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(m => m * p10).find(s => s >= raw)!; }

  private lane(g: CanvasRenderingContext2D, anns: Ann[], y: number, w: number) {
    const { from, spp } = this.window(), end = from + w * spp, H = LANE - 3;
    let lo = 0, hi = anns.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (anns[m].b < from) lo = m + 1; else hi = m; }
    let last = -1;
    for (let k = lo; k < anns.length && anns[k].a <= end; k++) {
      const a = anns[k], x0 = (a.a - from) / spp, x1 = (a.b - from) / spp;
      if (x1 < last + 1) continue; // liegt ganz im schon gezeichneten Strich
      const left = Math.max(x0, -2, last), width = Math.max(1, Math.min(x1, w + 2) - left - 0.5);
      g.globalAlpha = width < 4 ? 0.55 : 0.9; g.fillStyle = FILL[a.kind]; g.fillRect(left, y, width, H);
      last = left + width;
      if (width < 9) continue;
      const t = a.text.find(s => g.measureText(s).width <= width - 5);
      if (t) { g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillText(t, left + (width - g.measureText(t).width) / 2, y + H / 2 + 0.5); }
    }
  }

  // ---- Bedienung ----
  private setView(from: number, spp: number) {
    const cap = analyzer.capture;
    if (!cap?.n) return;
    const w = this.width, s = Math.max(0.02, Math.min(cap.n / w, spp));
    this.view = s * w >= cap.n * 0.999 ? undefined : { from: Math.max(-0.5 * w * s, Math.min(cap.n - 0.9 * w * s, from)), spp: s };
  }
  private zoom(f: number, px = this.width / 2) { const v = this.window(), at = v.from + px * v.spp; this.setView(at - px * v.spp * f, v.spp * f); }
  private show(a: number, b: number) { const len = Math.max(20, b - a) * 6; this.setView((a + b) / 2 - len / 2, len / this.width); }
  private wheel(e: WheelEvent) {
    if (!analyzer.capture?.n) return;
    e.preventDefault();
    const d = e.deltaY || e.deltaX, v = this.window();
    if (e.shiftKey) this.setView(v.from + Math.sign(d) * 0.12 * this.width * v.spp, v.spp); else this.zoom(d > 0 ? 1.3 : 1 / 1.3, e.offsetX);
  }
  private down(e: PointerEvent) {
    if (e.button || !analyzer.capture?.n) return;
    const c = this.canvas!, x0 = e.offsetX, v = this.window(), grab = this.cursors?.findIndex(i => Math.abs(this.x(i) - x0) < 6) ?? -1;
    c.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      if (grab >= 0) { const n = [...this.cursors!] as [number, number]; n[grab] = this.snap(m.offsetX, m.offsetY); this.cursors = n; }
      else if (Math.abs(m.offsetX - x0) > 2) this.setView(v.from - (m.offsetX - x0) * v.spp, v.spp);
    };
    const up = () => { for (const [t, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) c.removeEventListener(t, f as EventListener); };
    c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  private channelAt(y: number) { return this.visible()[Math.floor((y - HEAD) / ROW)]; }
  /** Abtastwert unter der Maus, an der nächsten Flanke des Kanals dort eingerastet */
  private snap(px: number, py: number): number {
    const cap = analyzer.capture!, i = Math.max(0, Math.min(cap.n - 1, Math.round(this.sampleAt(px)))), k = this.channelAt(py);
    if (py < HEAD || k === undefined) return i;
    const near = [cap.start(i, 1 << k), cap.next(i, 1 << k)].filter(e => e > 0 && e < cap.n && Math.abs(this.x(e) - px) <= SNAP).sort((a, b) => Math.abs(a - i) - Math.abs(b - i));
    return near[0] ?? i;
  }
  private moveHover(e: PointerEvent) {
    const cap = analyzer.capture, k = this.channelAt(e.offsetY), i = Math.floor(this.sampleAt(e.offsetX));
    if (!cap?.n || analyzer.running || e.buttons) return;
    this.pulse = undefined;
    if (e.offsetY < HEAD || i < 0 || i >= cap.n) { this.hover = ''; return; }
    if (k === undefined) { this.hover = this.annAt(i, e.offsetY); return; }
    const m = 1 << k, a = cap.start(i, m), b = cap.next(i, m);
    let t = `${analyzer.settings.names[k]} ${cap.at(i) & m ? 'high' : 'low'} bei ${time(this.seconds(i), 7)}`;
    if (a > 0 && b < cap.n) {
      this.pulse = { ch: k, a, b };
      t += `, Breite ${time((b - a) / cap.rate)}`;
      const p = cap.next(b, m);
      if (p < cap.n) t += `, Periode ${time((p - a) / cap.rate)} (${freq(cap.rate / (p - a))}), ${cap.at(i) & m ? 'Tastgrad' : 'low-Anteil'} ${(100 * (b - a) / (p - a)).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
    }
    this.hover = t;
  }
  private annAt(i: number, py: number): string {
    let y = HEAD + this.visible().length * ROW + 4;
    for (const d of analyzer.decoders) {
      const r = Math.floor((py - y) / LANE);
      if (r >= 0 && r < d.decoder.rows.length) { const a = d.rows[r]?.find(x => x.a <= i && x.b > i); return a ? `${d.decoder.rows[r]}: ${a.text[0]}` : ''; }
      y += d.decoder.rows.length * LANE + 4;
    }
    return '';
  }
  private toggleCursors() { const v = this.window(), w = this.width; this.cursors = this.cursors ? undefined : [Math.round(v.from + w * v.spp / 3), Math.round(v.from + 2 * w * v.spp / 3)]; }

  private async run(f: () => Promise<unknown>) { try { await f(); } catch (e) { log('Logikanalysator', (e as Error).message, 'error'); } this.tick++; }
  /** Aus dem Klick-Handler aufrufen: Die Auswahl des Browsers braucht die Geste */
  async connect() {
    if (!Fx2Device.supported()) { log('Logikanalysator', 'Dieser Browser kann kein WebUSB (Chrome oder Edge nehmen)', 'error'); return; }
    await this.run(async () => {
      try { await analyzer.connect(await Fx2Device.request()); log('Logikanalysator', 'Verbunden'); }
      catch (e) { if ((e as Error).name === 'NotFoundError') log('Logikanalysator', FX2_NONE_HINT); else throw e; }
    });
  }
  private demo() { return this.run(async () => { await analyzer.connect(new DemoSource()); analyzer.set({ names: [...DEMO_NAMES] }); if (analyzer.settings.rate < 4e6) analyzer.set({ rate: 4e6 }); await analyzer.start(); }); }

  private async open(f?: File) {
    if (!f) return;
    this.file.value = '';
    await this.run(async () => {
      const ext = /\.([^.]+)$/.exec(f.name)?.[1].toLowerCase();
      let note = '';
      if (ext === 'vcd') { const r = readVcd(await f.text()); note = r.note; await analyzer.load(r.cap); }
      else {
        const d = new Uint8Array(await f.arrayBuffer());
        if (ext === 'sr') { const r = await readSr(d); note = r.note; await analyzer.load(r.cap); }
        else { await analyzer.load(readRaw(d, analyzer.settings.rate)); note = `rohe Bytes, als Abtastrate gilt die eingestellte: ${rateText(analyzer.settings.rate)}`; }
      }
      log('Logikanalysator', `${f.name}: ${count(analyzer.capture!.n)} Werte mit ${freq(analyzer.capture!.rate)}${note ? ` (${note})` : ''}`);
    });
  }
  private name(what: string, ext: string) { return `logik-${what}${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`; }
  private async text(name: string, text: string, note = '') {
    if (project.ready) await project.write(name, text); else download(new Blob([text], { type: 'text/plain' }), name);
    log('Logikanalysator', `Gespeichert: ${name}${note}`);
  }
  private portion(): [number, number] {
    const cap = analyzer.capture!, v = this.window(), [a, b] = this.cursors ? [Math.min(...this.cursors), Math.max(...this.cursors)] : [v.from, v.from + v.spp * this.width];
    return [Math.max(0, Math.floor(a)), Math.min(cap.n, Math.ceil(b))];
  }
  private save(kind: string) {
    const cap = analyzer.capture;
    if (!kind) return;
    if (!cap?.n) { log('Logikanalysator', 'Noch keine Aufnahme', 'warn'); return; }
    void this.run(async () => {
      if (kind === 'sr') { const n = this.name('', 'sr'); download(new Blob([writeSr(cap) as BlobPart]), n); log('Logikanalysator', `Gespeichert: ${n} (öffnet auch PulseView)`); }
      else if (kind === 'bin') { const n = this.name('', 'bin'); download(new Blob([cap.slice(0, cap.n)]), n); log('Logikanalysator', `Gespeichert: ${n}, ein Byte je Wert, ${rateText(cap.rate)}`); }
      else if (kind === 'vcd') await this.text(this.name('', 'vcd'), writeVcd(cap));
      else if (kind === 'csv') { const n = this.name('', 'csv'), r = writeCsv(cap, ...this.portion()); await this.text(n, r.text, `, ${r.rows} Flanken${r.cut ? ' (abgeschnitten)' : ''}. Im Skript: var T = Readtable("${n}");`); }
      else {
        const [a, b] = this.portion(), step = Math.max(1, Math.ceil((b - a) / WORKSPACE_ROWS)), t: number[] = [], series: Record<string, number[]> = {}, ch = this.visible();
        for (const k of ch) series[`logik_D${k}`] = [];
        for (let i = a; i < b; i += step) { t.push(this.seconds(i)); const v = cap.at(i); for (const k of ch) series[`logik_D${k}`].push(v >> k & 1); }
        scripts.store(t, series);
        log('Logikanalysator', `In den Workspace: ${Object.keys(series).join(', ')} (${t.length} Werte${step > 1 ? `, nur jeder ${step}. Abtastwert` : ''})`);
      }
    });
  }
  private saveAnns(d: ActiveDecoder) {
    const cap = analyzer.capture!, q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = d.rows.flat().sort((x, y) => x.a - y.a).map(a => `${this.seconds(a.a).toFixed(9)};${((a.b - a.a) / cap.rate).toFixed(9)};${q(d.decoder.rows[a.row])};${q(a.text[0])}`);
    void this.run(() => this.text(this.name(`${d.decoder.id}-`, 'csv'), `t_s;Dauer_s;Zeile;Text\n${rows.join('\n')}\n`, `, ${rows.length} Einträge`));
  }

  // ---- Darstellung ----
  private left() {
    const s = analyzer.settings;
    const put = <T,>(list: T[], k: number, v: T) => list.map((x, i) => (i === k ? v : x));
    return html`<div class="la-left"><div style="height:${HEAD}px" class="la-head"><span>Kanal</span><span>Trigger</span></div>
      ${this.visible().map(k => html`<div class="la-ch" style="height:${ROW}px"><i style="background:${COLORS[k]}">${k}</i>
        <input aria-label="Name für Kanal ${k}" .value=${s.names[k]} @change=${(e: Event) => analyzer.set({ names: put(s.names, k, (e.target as HTMLInputElement).value || `D${k}`) })}>
        <select class="la-trigger" aria-label="Trigger für Kanal ${k}" title="Bedingung für den Trigger; alle gewählten müssen gleichzeitig zutreffen" ?disabled=${analyzer.running} @change=${(e: Event) => analyzer.set({ conds: put(s.conds, k, (e.target as HTMLSelectElement).value as Cond) })}>${CONDS.map(([v, t]) => html`<option value=${v} ?selected=${s.conds[k] === v}>${t}</option>`)}</select>
        <button title="Kanal ausblenden" @click=${() => analyzer.set({ hidden: put(s.hidden, k, true) })}>×</button></div>`)}
      ${analyzer.decoders.map(d => html`<div class="la-dec ${this.selected === d.key ? 'on' : ''}" style="height:${d.decoder.rows.length * LANE + 4}px" title="Klick: Einstellungen und Liste" @click=${() => { this.selected = this.selected === d.key ? undefined : d.key; this.filter = ''; }}>
        <b>${d.decoder.title}${d.busy ? ' …' : d.note ? ' ⚠' : ''}</b><span>${d.decoder.rows.map(r => html`<small style="height:${LANE}px">${r}</small>`)}</span></div>`)}
    </div>`;
  }
  private panel() {
    const d = analyzer.decoders.find(x => x.key === this.selected), names = analyzer.settings.names;
    if (!d) return nothing;
    const f = this.filter.toLowerCase(), list: Ann[] = [];
    let total = 0;
    const all = d.rows.flat();
    if (d.rows.length > 1) all.sort((x, y) => x.a - y.a);
    for (const a of all) if (!f || a.text[0].toLowerCase().includes(f)) { total++; if (list.length < LIST) list.push(a); }
    const change = (o: Record<string, unknown>, id: string, v: unknown) => { o[id] = v; analyzer.update(d); };
    return html`<div class="la-panel"><div class="can-bar"><b>${d.decoder.title}</b>
        ${d.decoder.channels.map(c => html`<label>${c.label} <select @change=${(e: Event) => change(d.channels, c.id, +(e.target as HTMLSelectElement).value)}><option value="-1" ?selected=${(d.channels[c.id] ?? -1) < 0}>${c.optional ? 'ohne' : 'wählen …'}</option>${names.map((n, k) => html`<option value=${k} ?selected=${d.channels[c.id] === k}>${n === `D${k}` ? n : `D${k}: ${n}`}</option>`)}</select></label>`)}
        ${d.decoder.options.map(o => html`<label>${o.label} ${o.choices ? html`<select @change=${(e: Event) => change(d.options, o.id, (e.target as HTMLSelectElement).value)}>${o.choices.map(([v, t]) => html`<option value=${v} ?selected=${(d.options[o.id] ?? o.def) === v}>${t}</option>`)}</select>`
          : html`<input class="la-num" .value=${d.options[o.id] ?? o.def} @change=${(e: Event) => change(d.options, o.id, (e.target as HTMLInputElement).value.trim())}>`}</label>`)}
        <input type="search" placeholder="Einträge filtern" .value=${this.filter} @input=${(e: Event) => { this.filter = (e.target as HTMLInputElement).value; }}>
        <button class="ui-btn" ?disabled=${!all.length} @click=${() => this.saveAnns(d)}>Liste als CSV</button>
        <button class="ui-btn" @click=${() => analyzer.remove(d)}>Decoder entfernen</button>
        <span class="can-count">${d.busy ? 'dekodiert … ' : ''}${total > LIST ? `${LIST} von ${total.toLocaleString('de-DE')}` : total} Einträge</span></div>
      ${d.note ? html`<p class="la-note">${d.note}</p>` : nothing}
      <div class="la-list"><table class="log-table"><thead><tr><th>Zeit</th><th>Dauer</th><th>Zeile</th><th>Inhalt</th></tr></thead><tbody>
        ${list.map(a => html`<tr class=${a.kind === 'error' ? 'la-error' : ''} @click=${() => this.show(a.a, a.b)}><td>${time(this.seconds(a.a), 8)}</td><td>${time((a.b - a.a) / analyzer.capture!.rate, 4)}</td><td>${d.decoder.rows[a.row]}</td><td>${a.text[0]}</td></tr>`)}
      </tbody></table></div></div>`;
  }

  render() {
    void this.tick;
    const a = analyzer, s = a.settings, cap = a.capture, on = a.running, hidden = s.hidden.some(Boolean), trig = s.conds.some(Boolean);
    const pick = (e: Event) => { const t = e.target as HTMLSelectElement, v = t.value; t.value = ''; return v; };
    const cur = this.cursors, dt = cur && cap ? Math.abs(cur[1] - cur[0]) / cap.rate : 0;
    return html`<div class="can-bar">
        <b>${a.source ? a.source.name : 'Kein Gerät'}</b>
        ${a.source ? html`<button class="ui-btn la-off" @click=${() => void this.run(() => a.disconnect())}>Trennen</button>` : html`<button class="ui-btn la-connect" title="Saleae-Nachbau (FX2LP, 0925:3881) über WebUSB" @click=${() => void this.connect()}>Verbinden</button><button class="ui-btn la-demo" title="Ohne Gerät ausprobieren: nachgebildete Signale (UART, SPI, I²C, PWM, CAN)" @click=${() => void this.demo()}>Demo</button>${/Windows/.test(navigator.userAgent) ? html`<a href="tools/matperfekt-la-treiber.exe" download title="Einmalig starten, wenn das Gerät in der Auswahl fehlt oder sich nicht öffnen lässt (braucht Administratorrechte)">Windows-Treiber</a>` : nothing}`}
        <label>Abtastrate <select class="la-rate" ?disabled=${on} @change=${(e: Event) => a.set({ rate: +(e.target as HTMLSelectElement).value })}>${RATES.map(r => html`<option value=${r} ?selected=${r === s.rate}>${freq(r)}</option>`)}</select></label>
        <label>Werte <select class="la-limit" ?disabled=${on} title="Umfang der Aufnahme" @change=${(e: Event) => a.set({ limit: +(e.target as HTMLSelectElement).value })}>${LIMITS.map(n => html`<option value=${n} ?selected=${n === s.limit}>${count(n)} (${time(n / s.rate, 3)})</option>`)}</select></label>
        ${trig ? html`<label>Vorlauf <select class="la-pre" ?disabled=${on} title="Anteil der Aufnahme vor dem Trigger" @change=${(e: Event) => a.set({ ratio: +(e.target as HTMLSelectElement).value })}>${[0, 0.1, 0.25, 0.5, 0.75, 0.9].map(r => html`<option value=${r} ?selected=${r === s.ratio}>${100 * r} %</option>`)}</select></label>` : nothing}
        <button class="ui-btn la-run" ?disabled=${!a.source} @click=${() => void this.run(() => (on ? a.stop() : a.start()))}>${on ? 'Anhalten' : 'Aufnehmen'}</button>
        <select class="la-add" ?disabled=${on} title="Protokoll-Decoder hinzufügen" @change=${(e: Event) => { const id = pick(e); if (id) this.selected = a.add(id).key; }}><option value="">Decoder …</option>${DECODERS.map(d => html`<option value=${d.id}>${d.title}</option>`)}</select>
        <button class="ui-btn" title="Vergrößern (Mausrad)" @click=${() => this.zoom(0.5)}>+</button><button class="ui-btn" title="Verkleinern (Mausrad)" @click=${() => this.zoom(2)}>−</button>
        <button class="ui-btn" title="Ganze Aufnahme zeigen" @click=${() => { this.view = undefined; }}>Alles</button>
        ${cap?.trigger !== undefined ? html`<button class="ui-btn" title="Zum Trigger springen" @click=${() => { const spp = this.window().spp / (this.view ? 1 : 20); this.setView(cap.trigger! - this.width * spp / 2, spp); }}>Trigger</button>` : nothing}
        <button class="ui-btn la-cursors" ?disabled=${!cap?.n} title="Zwei Messlinien; ziehen, sie rasten an Flanken ein" @click=${() => this.toggleCursors()}>${cur ? 'Cursor aus' : 'Cursor'}</button>
        ${hidden ? html`<button class="ui-btn" @click=${() => a.set({ hidden: s.hidden.map(() => false) })}>Alle Kanäle</button>` : nothing}
        <button class="ui-btn" ?disabled=${on} title="sigrok/PulseView (.sr), VCD oder rohe Bytes" @click=${() => this.file.click()}>Öffnen</button><input type="file" hidden accept=".sr,.vcd,.bin,.raw" @change=${() => void this.open(this.file.files?.[0])}>
        <select class="la-save" ?disabled=${on || !cap?.n} title="CSV und Workspace: Bereich zwischen den Cursorn, sonst das Bild" @change=${(e: Event) => this.save(pick(e))}><option value="">Speichern …</option><option value="sr">sigrok/PulseView (.sr)</option><option value="vcd">VCD</option><option value="csv">CSV (Flanken im Bild)</option><option value="bin">rohe Bytes (.bin)</option><option value="ws">In den Workspace</option></select>
        <button class="ui-btn" @click=${() => this.close()}>Schließen</button>
      </div>
      <div class="la-info">${on ? (a.waiting ? 'Wartet auf den Trigger …' : `Nimmt auf: ${count(Math.round((cap?.n ?? 0) / 1e4) * 1e4)} von ${count(s.limit)} Werten`)
        : cur ? html`<b>A</b> ${time(this.seconds(cur[0]), 7)} <b>B</b> ${time(this.seconds(cur[1]), 7)} <b>Abstand</b> ${time(dt, 6)}${dt ? ` (${freq(1 / dt)})` : ''}`
          : cap?.n ? `${cap.n.toLocaleString('de-DE')} Werte, ${freq(cap.rate)}, ${time(cap.seconds)}` : 'Verbinden oder Demo, dann Aufnehmen. Oder eine Datei öffnen.'}<span>${this.hover}</span></div>
      <div class="la-main" @scroll=${() => this.draw()}>${this.left()}<div class="la-plot"><canvas title="Mausrad: Zeitachse dehnen, mit Umschalt verschieben. Ziehen: verschieben." @pointerdown=${(e: PointerEvent) => this.down(e)} @pointermove=${(e: PointerEvent) => this.moveHover(e)} @pointerleave=${() => { this.pulse = undefined; this.hover = ''; }}></canvas></div></div>
      ${this.panel()}`;
  }
}
