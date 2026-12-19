// Messung mit dem USB-Leistungsmesser (hw/alientek-c2.ts): hält Verbindung, Verläufe, Energie und das Rohdaten-Log.
// Nur Logik; die Ansicht workspaces/power-view.ts zeichnet, der Block „USB-Leistungsmesser“ liest über read().
import { sensorKey } from '../engine/sensors';
import { createFilter, type FilterSettings, type SignalFilter } from './signal-filter';
import { LimitMonitor, LimitStats, type LimitLine, type RangeStats } from './limits';
import { C2Device, hexByte, hexText, infoTexts, C2Cmd, parseFrame, parseMeasurement, type C2Values } from './alientek-c2';

export interface PowerLog { t: number[]; u: number[]; i: number[]; p: number[]; dp: number[]; dm: number[]; cc1: number[]; cc2: number[] }
/** Gefilterte Werte für Anzeige und Linien, gleich lang wie die Verläufe; lo/hi nur beim Min/Max-Band */
export interface Shown { values: number[][]; lo?: number[][]; hi?: number[][] }
export const CHANNELS = [{ key: 'u', label: 'Spannung', unit: 'V', floor: 1e-3 }, { key: 'i', label: 'Strom', unit: 'A', floor: 2e-4 }, { key: 'p', label: 'Leistung', unit: 'W', floor: 1e-3 }] as const;
const COLUMNS = ['u', 'i', 'p', 'dp', 'dm', 'cc1', 'cc2'] as const;
export interface RawPacket { t: number; out: boolean; bytes: Uint8Array; note: string; odd: boolean }

/** Bei 50 Werten/s knapp 3 Stunden; darüber fällt das älteste Zehntel weg (Energie und Ladung zählen weiter) */
export const MAX_SAMPLES = 500_000;
/** Letzte Pakete im Rohdaten-Log (40 s); auffällige stehen zusätzlich in einer eigenen Liste, sonst wären sie gleich wieder weg */
export const MAX_RAW = 2000, MAX_ODD = 500;
/** Längere Lücken zählen nicht in Energie und Ladung */
const MAX_GAP_S = 1;
/** So lange ohne Messpaket gilt der letzte Wert noch */
const STALE_S = 2;

/** Schlüssel der Blockausgänge U, I, P für den Simulationskern; Chip 31 gibt es im Protokoll der Boards nicht
 *  (gleich gebaut in dotnet/MatPerfekt.Compiler/Simulation/Library.cs, PowerMeterBlock) */
export const powerKey = (k: number) => sensorKey({ chip: 31, bus: 0, addr: 0, index: 0 }, k);

type Log = (text: string, level?: 'info' | 'warn' | 'error') => void;

export class PowerMeter {
  data: PowerLog = empty();
  last?: C2Values;
  /** Datenbytes des letzten Messpakets, zum Prüfen der Offsets */
  lastData?: Uint8Array;
  /** Wh und Ah seit dem Beginn der Messung */
  energy = 0;
  charge = 0;
  /** Gerätename und Seriennummer, soweit das Gerät sie gemeldet hat */
  info: string[] = [];
  count = 0;
  /** Pakete, die nicht zum Rahmen passen (Prüfsumme, Länge) */
  errors = 0;
  /** Gültige Pakete, deren Bedeutung die App nicht kennt */
  unknown = 0;
  raw: RawPacket[] = [];
  odd: RawPacket[] = [];
  onLog: Log = () => {};
  /** Grenz-, Warn- und Alarmlinien (channel wie CHANNELS) */
  readonly limits = new LimitMonitor();
  filter: FilterSettings = { kind: 'none', tau: 0.5, k: 4 };
  /** Linien prüfen Rohwerte statt der gefilterten */
  limitsRaw = false;
  /** Messwerte werden aufgezeichnet; sonst gelten sie nur als Momentanwerte (und für den Block) */
  recording = true;
  /** Zählt weiter, wenn Kennzahlen von Zeitbereichen neu zu rechnen sind */
  revision = 0;
  private lines: LimitLine[] = [];
  private filters: SignalFilter[] = [];
  private filtered?: Shown;
  private dev?: C2Device;
  private t0 = 0;
  private tLast = -Infinity;
  private watchdog?: ReturnType<typeof setInterval>;
  private silent = false;
  private reported = new Set<string>();
  private listeners = new Set<() => void>();

  constructor(private now: () => number = () => performance.now() / 1000) {}

  get connected() { return !!this.dev; }
  /** Aufzeichnung da und beendet */
  get stopped() { return !this.recording && this.data.t.length > 0; }
  /** Verbunden, und es kommen Messwerte */
  get live() { return this.connected && !!this.last && this.now() - this.tLast < STALE_S; }
  get name() { return this.info.find(s => /C2/.test(s)) ?? 'ALIENTEK C2'; }
  /** Messpakete je Sekunde, über die letzten 50 */
  get rate() { const t = this.data.t, n = Math.min(50, t.length - 1), d = n > 0 ? t[t.length - 1] - t[t.length - 1 - n] : 0; return this.live && d > 0 ? n / d : 0; }
  /** Verbunden, getrennt oder Messung neu begonnen */
  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private changed() { for (const l of this.listeners) l(); }

  async connect(dev: C2Device) {
    await this.disconnect();
    this.dev = dev;
    this.info = []; this.last = undefined; this.lastData = undefined; this.silent = false;
    this.raw = []; this.odd = []; this.reported.clear();
    this.reset();
    dev.onPacket = (b, out) => { if (this.dev === dev) this.packet(b, out); };
    dev.onClose = reason => { if (this.dev === dev) this.closed(reason); };
    try { await dev.start(); }
    catch (e) { await dev.close(); throw e; }
    if (this.dev !== dev) throw new Error('Verbindung zum C2 gleich wieder verloren');
    this.watchdog = setInterval(() => this.watch(), 1000);
    this.changed();
  }
  async disconnect() { await this.dev?.close(); }
  private closed(reason?: string) {
    clearInterval(this.watchdog);
    this.dev = undefined;
    this.halt();
    this.onLog(reason ? `Verbindung zum C2 verloren: ${reason}` : 'C2 getrennt', reason ? 'error' : 'info');
    this.changed();
  }
  private watch() {
    const quiet = this.now() - Math.max(this.tLast, this.t0) > STALE_S;
    if (quiet && !this.silent) this.onLog('Der C2 schickt keine Messwerte. Rohdaten ansehen; hilft nichts, den C2 ab- und wieder anstecken.', 'warn');
    if (quiet) this.limits.idle();
    this.silent = quiet;
  }

  /** Aufzeichnung beenden; der C2 misst weiter, Verläufe und Statistik bleiben stehen */
  stop() { this.halt(); this.changed(); }
  private halt() { this.recording = false; this.revision++; this.limits.idle(); }
  /** Neue Aufzeichnung: Verläufe, Energie und Ladung auf null */
  reset() {
    this.recording = true;
    this.data = empty(); this.energy = this.charge = 0; this.count = this.errors = this.unknown = 0;
    this.t0 = this.now(); this.tLast = -Infinity;
    this.refilter();
    this.changed();
  }

  /** Werte zum Zeichnen: gefiltert oder die Verläufe selbst */
  get shown(): Shown { return this.filtered ?? { values: [this.data.u, this.data.i, this.data.p] }; }
  setFilter(f: FilterSettings) { this.filter = f; this.refilter(); this.changed(); }
  /** raw: Rohwerte prüfen, damit auch eine weggefilterte Spitze zählt */
  setLimits(lines: LimitLine[], raw = this.limitsRaw) { this.lines = lines; this.limitsRaw = raw; this.relimit(); this.changed(); }
  /** Filter und Linienstatistik über alle gespeicherten Werte neu rechnen */
  private refilter() {
    const d = this.data, raw = [d.u, d.i, d.p];
    this.filters = CHANNELS.flatMap(c => createFilter(this.filter, c.floor) ?? []);
    const band = this.filter.kind === 'envelope';
    this.filtered = this.filters.length ? { values: [[], [], []], ...(band && { lo: [[], [], []], hi: [[], [], []] }) } : undefined;
    if (this.filtered) for (let k = 0; k < d.t.length; k++) this.filterOne(d.t[k], raw.map(a => a[k]));
    this.relimit();
  }
  private filterOne(t: number, v: number[]): number[] {
    const f = this.filtered;
    if (!f) return v;
    return this.filters.map((s, c) => { const y = s.push(t, v[c]); f.values[c].push(y); f.lo?.[c].push(s.lo!); f.hi?.[c].push(s.hi!); return y; });
  }
  private relimit() {
    this.limits.set(this.lines, this.data.t, this.checked);
    if (!this.recording) this.limits.idle();
    this.revision++;
  }
  /** Werte, die die Linien prüfen */
  private get checked() { const d = this.data; return this.limitsRaw ? [d.u, d.i, d.p] : this.shown.values; }
  /** Nummern der Messwerte im Bereich a … b in s */
  private within(a: number, b: number): [number, number] {
    const t = this.data.t, find = (v: number) => { let i = 0, j = t.length; while (i < j) { const m = i + j >> 1; if (t[m] < v) i = m + 1; else j = m; } return i; };
    return [find(a), find(b + 1e-9)];
  }
  /** Linienstatistik und Kennzahlen (aus Rohwerten) nur für den Bereich a … b in s, unabhängig von der laufenden Statistik */
  rangeLimits(a: number, b: number): LimitStats[] {
    const [i, j] = this.within(a, b), t = this.data.t, v = this.checked;
    return this.lines.map(line => { const s = new LimitStats(line); for (let k = i; k < j; k++) s.push(t[k], v[line.channel][k]); s.end(b); return s; });
  }
  rangeStats(a: number, b: number): RangeStats | undefined {
    const [i, j] = this.within(a, b), d = this.data;
    if (j <= i) return undefined;
    const values = [d.u, d.i, d.p].map(y => {
      let q = 0, min = Infinity, max = -Infinity;
      for (let k = i; k < j; k++) { const v = y[k]; q += v; if (v < min) min = v; if (v > max) max = v; }
      return { mean: q / (j - i), min, max };
    });
    let charge = 0, energy = 0;
    for (let k = i + 1; k < j; k++) { const dt = d.t[k] - d.t[k - 1]; if (dt <= MAX_GAP_S) { charge += (d.i[k - 1] + d.i[k]) / 2 * dt; energy += (d.p[k - 1] + d.p[k]) / 2 * dt; } }
    return { values, charge, energy };
  }

  /** Nimmt jedes Paket an. Was nicht passt, steht im Log und zählt, bricht aber nichts ab. */
  packet(bytes: Uint8Array, out = false) {
    const now = this.now(), t = now - this.t0;
    if (!this.recording) { this.unrecorded(now, bytes, out); return; }
    if (out) { this.keep({ t, out, bytes: bytes.slice(), note: 'Befehl', odd: false }); return; }
    let note: string, odd = true;
    try {
      const f = parseFrame(bytes), v = parseMeasurement(f);
      if (v) { this.sample(now, v); this.lastData = f.data; note = 'Messwerte'; odd = false; }
      else if (f.cmd === C2Cmd.Info) { this.info = infoTexts(f.data); note = `Geräteinfo: ${this.info.join(', ') || 'kein Text'}`; this.onLog(note); this.changed(); }
      else {
        this.unknown++;
        note = `unbekannt: Befehl ${hexByte(f.cmd)}, ${f.data.length} Datenbytes`;
        this.report(note, bytes);
      }
    } catch (e) {
      this.errors++;
      note = `ungültig: ${(e as Error).message}`;
      this.report('ungültiges Paket', bytes, note);
    }
    this.keep({ t, out, bytes: bytes.slice(), note, odd });
  }
  /** Ohne Aufzeichnung: nur der Momentanwert */
  private unrecorded(now: number, bytes: Uint8Array, out: boolean) {
    if (out) return;
    try { const v = parseMeasurement(parseFrame(bytes)); if (v) { this.last = v; this.tLast = now; } } catch { /* ungültige Pakete zählen nur in der Aufzeichnung */ }
  }
  /** Je Art nur einmal in die Ausgabe, sonst füllen 50 Pakete je Sekunde das Protokoll */
  private report(kind: string, bytes: Uint8Array, text = kind) {
    if (this.reported.has(kind)) return;
    this.reported.add(kind);
    this.onLog(`Paket ${text} (weitere dieser Art nur in den Rohdaten): ${hexText(bytes)}`, 'warn');
  }
  private keep(p: RawPacket) {
    this.raw.push(p);
    if (this.raw.length > MAX_RAW * 1.1) this.raw.splice(0, this.raw.length - MAX_RAW);
    if (p.odd || p.out) { this.odd.push(p); if (this.odd.length > MAX_ODD) this.odd.shift(); }
  }

  private sample(now: number, v: C2Values) {
    const dt = now - this.tLast, d = this.data;
    // Trapezregel zwischen zwei Messwerten
    if (this.count && this.last && dt <= MAX_GAP_S) { this.energy += (this.last.p + v.p) / 2 * dt / 3600; this.charge += (this.last.i + v.i) / 2 * dt / 3600; }
    this.last = v; this.tLast = now; this.count++;
    d.t.push(now - this.t0);
    for (const k of COLUMNS) d[k].push(v[k]);
    const raw = [v.u, v.i, v.p], shown = this.filterOne(now - this.t0, raw);
    this.limits.push(now - this.t0, this.limitsRaw ? raw : shown);
    if (d.t.length > MAX_SAMPLES) for (const a of [...Object.values(d) as number[][], ...Object.values(this.filtered ?? {}).flat() as number[][]]) a.splice(0, MAX_SAMPLES / 10);
  }

  /** Werte für den Block, Schlüssel und Wert im Wechsel; leer ohne Messung */
  read(): number[] { return this.live ? [this.last!.u, this.last!.i, this.last!.p].flatMap((v, k) => [powerKey(k), v]) : []; }

  csv() {
    const d = this.data, f = this.filtered?.values, lines = ['t_s;U_V;I_A;P_W;Dplus_V;Dminus_V;CC1_V;CC2_V' + (f ? ';U_gefiltert_V;I_gefiltert_A;P_gefiltert_W' : '')];
    for (let k = 0; k < d.t.length; k++) lines.push([d.t[k].toFixed(3), d.u[k].toFixed(5), d.i[k].toFixed(5), d.p[k].toFixed(6), ...[d.dp, d.dm, d.cc1, d.cc2].map(a => a[k].toFixed(3)), ...(f ?? []).map(a => a[k].toFixed(6))].join(';'));
    return lines.join('\n') + '\n';
  }
  rawText(list: RawPacket[] = this.raw) {
    return list.map(p => `${p.t.toFixed(3).padStart(10)} ${p.out ? '>' : '<'} ${hexText(p.bytes)}  ; ${p.note}`).join('\n') + '\n';
  }
}

function empty(): PowerLog { return { t: [], u: [], i: [], p: [], dp: [], dm: [], cc1: [], cc2: [] }; }

/** Der eine Leistungsmesser der App */
export const powerMeter = new PowerMeter();
