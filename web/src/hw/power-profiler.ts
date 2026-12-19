// Steuerung des PPK2: Verbindung, Betriebsart, Spannung, Ausgang, Messung. Nur Logik; Ansicht in workspaces/ppk2-view.ts.
import { MV_MAX, MV_MIN, Ppk2Decoder, ppk2Cmd, SAMPLE_RATE, type Ppk2Device, type Ppk2Mode } from './ppk2';
import { BLOCK, charge, PowerRecording } from './power-recording';
import { createFilter, type FilterSettings, type SignalFilter } from './signal-filter';
import { LimitMonitor, LimitStats, type LimitLine, type RangeStats } from './limits';

type Log = (text: string, level?: 'info' | 'warn' | 'error') => void;
const SILENT_S = 2;
/** Filter und Linien arbeiten in Abschnitten von 1 ms: Der Filter bekommt deren Mittel, die Linien ohne Filter jeden Einzelwert */
const STEP = 100;
/** Kleinste Änderung in A, die der Filter als Sprung nimmt */
const FLOOR = 1e-6;
/** Gefilterter Strom in A über t in s, je ms ein Wert; lo/hi nur beim Min/Max-Band */
export interface FilteredCurrent { t: number[]; y: number[]; lo?: number[]; hi?: number[] }
/** Gefilterte Werte so lange wie Einzelwerte (5 Minuten) */
const MAX_FILTERED = 300_000;

export class PowerProfiler {
  mode: Ppk2Mode = 'source';
  /** Quelle: Ausgangsspannung; Amperemeter: Spannung der fremden Versorgung, nur für die Rechnung */
  mV = 3300;
  /** Ausgang an */
  power = false;
  measuring = false;
  rec = new PowerRecording(3.3);
  onLog: Log = () => {};
  /** Grenz-, Warn- und Alarmlinien über dem Strom in A */
  readonly limits = new LimitMonitor();
  /** Bis hier (s) ist die Linienstatistik aus 10-ms-Abschnitten geschätzt: nach einer Änderung, wenn Einzelwerte schon fehlen */
  limitsCoarse = 0;
  /** Zählt weiter, wenn Kennzahlen von Zeitbereichen neu zu rechnen sind */
  revision = 0;
  limitsRaw = false;
  filter: FilterSettings = { kind: 'none', tau: 0.02, k: 4 };
  filtered?: FilteredCurrent;
  private lines: LimitLine[] = [];
  private smooth?: SignalFilter;
  /** Min/Max-Band: gleitendes Minimum und Maximum der Einzelwerte */
  private band?: [SignalFilter, SignalFilter];
  private dev?: Ppk2Device;
  private decoder?: Ppk2Decoder;
  private listeners = new Set<() => void>();
  private watchdog?: ReturnType<typeof setInterval>;
  private marks: { t: number; n: number }[] = [];
  private tData = 0;
  private warned = { silent: false, lost: false };

  constructor(private now: () => number = () => performance.now() / 1000) {}

  get connected() { return !!this.dev; }
  /** Aufzeichnung da und beendet */
  get stopped() { return !this.measuring && this.rec.n > 0; }
  get lost() { return this.decoder?.lost ?? 0; }
  /** Nummer der Messwerte zählt nicht: Lücken blieben unbemerkt */
  get unchecked() { return this.measuring && this.rec.n > 1000 && !this.decoder?.counted; }
  get calibrated() { return !this.dev || this.dev.calibration.calibrated; }
  /** Einstellbar nur bei ausgeschaltetem Ausgang und ohne Messung */
  get locked() { return this.power || this.measuring; }
  /** Messwerte je Sekunde, aus den letzten Sekunden */
  get rate() { const a = this.marks[0], b = this.marks.at(-1); return this.measuring && a && b && b.t > a.t ? (b.n - a.n) / (b.t - a.t) : 0; }
  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private changed() { for (const l of this.listeners) l(); }

  async connect(dev: Ppk2Device) {
    await this.disconnect();
    this.dev = dev; this.power = false;
    dev.onData = b => { if (this.dev === dev) this.data(b); };
    dev.onClose = reason => { if (this.dev === dev) this.closed(reason); };
    try { await this.apply(); } catch (e) { await dev.close(); throw e; }
    if (!dev.calibration.calibrated) this.onLog('Das PPK2 meldet keine gültige Kalibrierung, die Ströme sind ungenauer.', 'warn');
    this.changed();
  }
  async disconnect() { await this.dev?.close(); }
  private closed(reason?: string) {
    this.halt(); this.dev = undefined; this.power = false;
    this.onLog(reason ? `Verbindung zum PPK2 verloren: ${reason}. War der Ausgang an, kann er es noch sein.` : 'PPK2 getrennt, Ausgang aus', reason ? 'error' : 'info');
    this.changed();
  }
  private device() { if (!this.dev) throw new Error('Kein PPK2 verbunden'); return this.dev; }
  private async apply() { const d = this.device(); await d.send(ppk2Cmd.mode(this.mode)); await d.send(ppk2Cmd.voltage(this.mV)); }

  async configure(o: { mode?: Ppk2Mode; mV?: number }) {
    if (this.locked) throw new Error('Erst Messung anhalten und Ausgang ausschalten');
    const mV = Math.round(o.mV ?? this.mV);
    if (!(mV >= MV_MIN && mV <= MV_MAX)) throw new Error(`Die Spannung muss zwischen ${MV_MIN / 1000} V und ${MV_MAX / 1000} V liegen`);
    this.mode = o.mode ?? this.mode; this.mV = mV;
    if (this.dev) await this.apply();
    this.changed();
  }
  async setPower(on: boolean) {
    const d = this.device();
    if (on) { this.power = true; this.changed(); } // Einstellungen schon sperren, bevor Spannung anliegt
    try { await d.send(ppk2Cmd.power(on)); } catch (e) { this.power = false; this.changed(); throw e; }
    this.power = on;
    this.changed();
  }

  /** Beginnt eine neue Aufzeichnung */
  async start() {
    const d = this.device();
    if (this.measuring) return;
    this.rec = new PowerRecording(this.mV / 1000);
    this.decoder = new Ppk2Decoder(d.calibration, this.mV / 1000, (a, logic) => { if (this.rec.full) return; this.rec.add(a, logic); if (this.rec.n % STEP === 0) this.step(this.rec.n - STEP, true); });
    this.refilter();
    this.marks = []; this.warned = { silent: false, lost: false };
    this.measuring = true; this.tData = this.now();
    this.watchdog = setInterval(() => this.watch(), 1000);
    try { await d.send(ppk2Cmd.start()); } catch (e) { this.halt(); throw e; }
    this.changed();
  }
  async stop() {
    if (!this.measuring) return;
    this.halt();
    this.changed();
    await this.dev?.send(ppk2Cmd.stop());
  }
  private halt() { clearInterval(this.watchdog); this.measuring = false; this.revision++; this.limits.idle(); }

  setFilter(f: FilterSettings) { this.filter = f; this.refilter(); this.changed(); }
  /** raw: trotz Filter jeden Einzelwert prüfen */
  setLimits(lines: LimitLine[], raw = this.limitsRaw) { this.lines = lines; this.limitsRaw = raw; this.relimit(); this.changed(); }

  /** Abschnitt von 1 ms ab Messwert n filtern und gegen die Linien halten */
  private step(n: number, live: boolean) {
    const s = this.rec.slice(n, n + STEP), t = n / SAMPLE_RATE, f = this.filtered;
    if (f) {
      f.t.push(t); f.y.push(this.smooth!.push(t, s.mean));
      if (this.band) { const [lo, hi] = this.band; lo.push(t, s.lo); hi.push(t, s.hi); f.lo!.push(lo.lo!); f.hi!.push(hi.hi!); }
      if (f.t.length > MAX_FILTERED * 1.1) for (const a of [f.t, f.y, f.lo, f.hi]) a?.splice(0, a.length - MAX_FILTERED);
    }
    if (live && this.limits.stats.length) {
      const y = f && !this.limitsRaw ? f.y[f.y.length - 1] : undefined;
      for (const l of this.limits.stats) if (this.check(l, n, s, y) && l.line.role !== 'limit') this.limits.onViolation(l, y ?? (l.line.under ? s.lo : s.hi));
      this.limits.settle(t);
    }
  }
  private check(l: LimitStats, n: number, s: { lo: number; hi: number }, y?: number) {
    const t = n / SAMPLE_RATE;
    return y !== undefined ? l.push(t, y) : l.span(t, 1 / SAMPLE_RATE, STEP, s.lo, s.hi, k => this.rec.at(n + k));
  }
  /** Filter und Linienstatistik über die vorhandenen Einzelwerte neu rechnen */
  private refilter() {
    this.smooth = createFilter(this.filter, FLOOR);
    this.band = this.filter.kind === 'envelope' ? [createFilter(this.filter, FLOOR)!, createFilter(this.filter, FLOOR)!] : undefined;
    this.filtered = this.smooth && { t: [], y: [], ...(this.band && { lo: [], hi: [] }) };
    if (this.filtered) for (let n = this.rec.rawFrom; n + STEP <= this.rec.n; n += STEP) this.step(n, false);
    this.relimit();
  }
  private relimit() {
    const r = this.rec;
    this.limits.set(this.lines);
    this.limitsCoarse = this.lines.length ? r.rawFrom / SAMPLE_RATE : 0;
    for (const l of this.limits.stats) this.scan(l, 0, Math.floor(r.n / STEP) * STEP);
    this.limits.recalculated(this.measuring ? r.seconds : undefined);
    if (!this.measuring) this.limits.idle();
    this.revision++;
  }
  /** Messwerte a ≤ n < b gegen eine Linie: 10-ms-Blöcke auf einer Seite in einem Schritt, sonst Einzelwerte, ohne diese geschätzt */
  private scan(l: LimitStats, a: number, b: number) {
    const r = this.rec, f = this.limitsRaw ? undefined : this.filtered, y = l.line.y, dt = 1 / SAMPLE_RATE, from = r.rawFrom;
    if (f) {
      const first = f.t.length ? Math.round(f.t[0] * SAMPLE_RATE) : Infinity;
      for (let n = Math.ceil(a / STEP) * STEP; n < b;) {
        // vor den gefilterten Werten: Mittel je Block
        if (n < first) {
          const k = Math.floor(n / BLOCK), m = r.block(k);
          if (!m) break;
          l.push(n * dt, m.mean); n = Math.min(first, (k + 1) * BLOCK);
          continue;
        }
        const v = f.y[(n - first) / STEP];
        if (v === undefined) break;
        l.push(n * dt, v); n += STEP;
      }
      return;
    }
    for (let n = a; n < b;) {
      const m = n % BLOCK === 0 && n + BLOCK <= b ? r.block(n / BLOCK) : undefined;
      if (m && (m.lo > y || m.hi < y)) { l.span(n * dt, dt, BLOCK, m.lo, m.hi, () => m.mean); n += BLOCK; }
      else if (n >= from) { l.push(n * dt, r.at(n)); n++; }
      else { if (m) l.coarse(n * dt, BLOCK * dt, m.lo, m.hi, m.mean); n += BLOCK; }
    }
  }
  /** Linienstatistik und Kennzahlen nur für den Bereich a … b in s, unabhängig von der laufenden Statistik */
  rangeLimits(a: number, b: number): LimitStats[] {
    const [n, m] = this.rec.clip(a * SAMPLE_RATE, b * SAMPLE_RATE);
    return this.lines.map(line => { const l = new LimitStats(line); this.scan(l, n, m); l.end(m / SAMPLE_RATE); return l; });
  }
  rangeStats(a: number, b: number): RangeStats | undefined {
    const s = this.rec.stats(a * SAMPLE_RATE, b * SAMPLE_RATE);
    return s && { values: [s], charge: charge(s.q), energy: this.rec.energy(s.q) };
  }

  private data(bytes: Uint8Array) {
    if (!this.measuring) return; // Reste nach dem Anhalten
    this.decoder!.push(bytes);
    const t = this.now(), m = this.marks;
    this.tData = t;
    if (!m.length || t - m[m.length - 1].t > 0.1) { m.push({ t, n: this.rec.n }); if (m.length > 30) m.shift(); }
    if (this.rec.full) { this.onLog('Aufzeichnung voll (12 Stunden), Messung angehalten. Der Ausgang bleibt, wie er ist.', 'warn'); void this.stop().catch(() => {}); }
  }
  private watch() {
    if (this.lost && !this.warned.lost) { this.warned.lost = true; this.onLog('Messwerte gingen unterwegs verloren und sind aufgefüllt. Bei längeren Lücken stimmt die Zeitachse danach nicht mehr.', 'warn'); }
    const silent = this.now() - this.tData > SILENT_S;
    if (silent && !this.warned.silent) this.onLog(`Das PPK2 schickt keine Messwerte (erwartet ${SAMPLE_RATE}/s). Neu anstecken und verbinden.`, 'warn');
    this.warned.silent = silent;
  }
}

/** Das eine PPK2 der App */
export const profiler = new PowerProfiler();
