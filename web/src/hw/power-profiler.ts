// Steuerung des PPK2: Verbindung, Betriebsart, Spannung, Ausgang, Messung. Nur Logik; Ansicht in workspaces/ppk2-view.ts.
import { MV_MAX, MV_MIN, Ppk2Decoder, ppk2Cmd, SAMPLE_RATE, type Ppk2Device, type Ppk2Mode } from './ppk2';
import { PowerRecording } from './power-recording';

type Log = (text: string, level?: 'info' | 'warn' | 'error') => void;
const SILENT_S = 2;

export class PowerProfiler {
  mode: Ppk2Mode = 'source';
  /** Quelle: Ausgangsspannung; Amperemeter: Spannung der fremden Versorgung, nur für die Rechnung */
  mV = 3300;
  /** Ausgang an */
  power = false;
  measuring = false;
  rec = new PowerRecording(3.3);
  onLog: Log = () => {};
  private dev?: Ppk2Device;
  private decoder?: Ppk2Decoder;
  private listeners = new Set<() => void>();
  private watchdog?: ReturnType<typeof setInterval>;
  private marks: { t: number; n: number }[] = [];
  private tData = 0;
  private warned = { silent: false, lost: false };

  constructor(private now: () => number = () => performance.now() / 1000) {}

  get connected() { return !!this.dev; }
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
    this.decoder = new Ppk2Decoder(d.calibration, this.mV / 1000, (a, logic) => this.rec.add(a, logic));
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
  private halt() { clearInterval(this.watchdog); this.measuring = false; }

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
