// Steuerung des Logikanalysators: Gerät, Aufnahme mit Einstellungen, geladene Dateien, Decoder. Ansicht: workspaces/logic-view.ts
import { MAX_SAMPLES, Recorder, type Capture, type Cond } from './capture';
import { decode, DECODERS, decoderById, guessChannels, type Ann, type Decoder } from './decoders';
import { RATES, type LogicSource } from './fx2';

const KEY = 'mp.logic', MAX_ANNS = 1_000_000;

export interface ActiveDecoder {
  key: number; decoder: Decoder;
  channels: Record<string, number>; options: Record<string, string>;
  /** Einträge je Zeile, nach Anfang sortiert */
  rows: Ann[][];
  busy: boolean; note: string;
}
interface Settings { rate: number; limit: number; ratio: number; conds: Cond[]; names: string[]; hidden: boolean[]; decoders: { id: string; channels: Record<string, number>; options: Record<string, string> }[] }

const eight = <T,>(v: unknown, d: (k: number) => T, ok: (x: unknown) => boolean): T[] => Array.from({ length: 8 }, (_, k) => (Array.isArray(v) && ok(v[k]) ? v[k] as T : d(k)));
function load(): Settings {
  let s: Partial<Settings> = {};
  try { s = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* Vorgaben */ }
  return {
    rate: RATES.includes(s.rate!) ? s.rate! : 1e6, limit: s.limit! >= 1000 && s.limit! <= MAX_SAMPLES ? s.limit! : 1e6, ratio: s.ratio! >= 0 && s.ratio! <= 0.95 ? s.ratio! : 0.1,
    conds: eight<Cond>(s.conds, () => '', x => typeof x === 'string' && ['', '0', '1', 'r', 'f', 'e'].includes(x)), names: eight(s.names, k => `D${k}`, x => typeof x === 'string'), hidden: eight(s.hidden, () => false, x => typeof x === 'boolean'),
    decoders: Array.isArray(s.decoders) ? s.decoders.filter(d => d && decoderById(d.id) && d.channels && d.options) : [],
  };
}

export class LogicAnalyzer {
  source?: LogicSource;
  capture?: Capture;
  settings = load();
  decoders: ActiveDecoder[] = [];
  running = false;
  onLog: (text: string, level?: 'info' | 'warn' | 'error') => void = () => {};
  private rec?: Recorder;
  private listeners = new Set<() => void>();
  private key = 0;
  private job = 0;

  constructor() { for (const d of this.settings.decoders) this.decoders.push({ key: ++this.key, decoder: decoderById(d.id)!, channels: d.channels, options: d.options, rows: [], busy: false, note: '' }); }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private changed() { for (const l of this.listeners) l(); }
  get waiting() { return this.running && !!this.rec?.waiting; }

  set(p: Partial<Settings>) { Object.assign(this.settings, p); if (this.capture && p.names) this.capture.names = p.names; this.save(); this.changed(); }
  private save() {
    this.settings.decoders = this.decoders.map(d => ({ id: d.decoder.id, channels: d.channels, options: d.options }));
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* nur für diese Sitzung */ }
  }

  async connect(s: LogicSource) { await this.disconnect(); this.source = s; this.changed(); }
  async disconnect() { if (this.running) await this.stop(); const s = this.source; this.source = undefined; await s?.close(); this.changed(); }

  async start() {
    if (this.running || !this.source) return;
    const { rate, limit, conds, ratio, names } = this.settings, rec = new Recorder(rate, limit, conds, ratio);
    rec.capture.names = names;
    this.job++;
    this.rec = rec; this.capture = rec.capture; this.running = true;
    for (const d of this.decoders) { d.rows = []; d.note = ''; d.busy = false; }
    this.changed();
    try {
      await this.source.start(rate, d => { if (this.rec !== rec || !this.running) return; rec.push(d); if (rec.done) void this.stop(); },
        reason => { if (this.rec !== rec) return; this.onLog(reason, 'error'); void this.stop(); });
    } catch (e) { this.running = false; this.changed(); throw e; }
  }
  async stop() {
    if (!this.running) return;
    this.running = false;
    if (this.rec?.waiting) this.onLog('Angehalten, bevor der Trigger kam: keine Aufnahme', 'warn');
    await this.source?.stop();
    this.changed();
    void this.decodeAll();
  }

  /** Aufnahme aus einer Datei */
  async load(cap: Capture) {
    if (this.running) await this.stop();
    this.rec = undefined; this.capture = cap;
    this.set({ names: Array.from({ length: 8 }, (_, k) => cap.names[k] || `D${k}`) });
    void this.decodeAll();
  }

  add(id: string): ActiveDecoder {
    const decoder = DECODERS.find(d => d.id === id)!;
    const d: ActiveDecoder = { key: ++this.key, decoder, channels: guessChannels(decoder, this.settings.names), options: Object.fromEntries(decoder.options.map(o => [o.id, o.def])), rows: [], busy: false, note: '' };
    this.decoders.push(d);
    this.update(d);
    return d;
  }
  remove(d: ActiveDecoder) { this.decoders = this.decoders.filter(x => x !== d); this.save(); this.changed(); }
  /** Nach einer Änderung an Kanälen oder Einstellungen neu dekodieren */
  update(d: ActiveDecoder) { this.save(); if (this.capture && !this.running) void this.decodeOne(d, this.job); this.changed(); }

  private async decodeAll() { const job = ++this.job; for (const d of [...this.decoders]) await this.decodeOne(d, job); }
  private runs = new WeakMap<ActiveDecoder, number>();
  private async decodeOne(d: ActiveDecoder, job: number) {
    const cap = this.capture, run = (this.runs.get(d) ?? 0) + 1;
    this.runs.set(d, run);
    d.rows = d.decoder.rows.map(() => []); d.note = '';
    if (!cap?.n) { d.busy = false; return; }
    d.busy = true;
    let count = 0;
    const live = () => job === this.job && this.runs.get(d) === run && this.decoders.includes(d), rows = d.rows;
    try {
      let t = performance.now();
      for (const _ of decode(d.decoder, cap, d.channels, d.options, (row, a, b, text, kind = 'data') => { count++; rows[row].push({ row, a, b, text, kind }); })) {
        void _;
        if (count > MAX_ANNS) { d.note = `nach ${MAX_ANNS.toLocaleString('de-DE')} Einträgen abgebrochen`; break; }
        if (performance.now() - t > 12) { this.changed(); await turn(); if (!live()) return; t = performance.now(); }
      }
    } catch (e) { d.note = (e as Error).message; }
    d.busy = false;
    this.changed();
  }
}
/** Andere Aufgaben der Seite vorlassen; anders als setTimeout im Hintergrund-Tab nicht gedrosselt */
const turn = () => new Promise<void>(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

export const analyzer = new LogicAnalyzer();
