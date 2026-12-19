// Nordic Power Profiler Kit II (PPK2) über Web Serial: Befehle, Kalibrierung, Umrechnung der Messwerte (docs/ppk2.md).
// Nordic veröffentlicht kein Protokoll; Aufbau nach den Quellen in docs/ppk2.md, eigene Umsetzung, am Gerät noch nicht geprüft.
import type { SerialPortLike } from './esp-flasher';
import { serialApi, type SerialApi } from './webserial';

export const PPK2_FILTER = { usbVendorId: 0x1915, usbProductId: 0xc00a };
export const SAMPLE_RATE = 100_000;
/** Einstellbare Spannung in mV */
export const MV_MIN = 800, MV_MAX = 5000;
export type Ppk2Mode = 'source' | 'ampere';

/** Befehle an das Gerät, ohne Rahmen und ohne Antwort (außer meta) */
export const ppk2Cmd = {
  start: () => [0x06],
  stop: () => [0x07],
  /** Ausgang (Quelle) bzw. Verbindung VIN – VOUT (Amperemeter) schalten */
  power: (on: boolean) => [0x0c, on ? 1 : 0],
  /** Spannung in mV, höherwertiges Byte zuerst */
  voltage: (mV: number) => { if (!(mV >= MV_MIN && mV <= MV_MAX)) throw new Error(`Spannung ${mV} mV liegt nicht zwischen ${MV_MIN} und ${MV_MAX} mV`); const v = Math.round(mV); return [0x0d, v >> 8, v & 255]; },
  mode: (m: Ppk2Mode) => [0x11, m === 'ampere' ? 1 : 2],
  meta: () => [0x19],
};

/** Kalibrierung je Messbereich 0…4 (0: kleinste Ströme) */
export interface Calibration { R: number[]; O: number[]; GS: number[]; GI: number[]; S: number[]; I: number[]; UG: number[]; calibrated: boolean; hw?: string }
/** Messwiderstände in Ω ohne Kalibrierung */
const R_DEFAULT = [1031.64, 101.65, 10.15, 0.94, 0.043];
const five = (v: number) => [v, v, v, v, v];
export const defaultCalibration = (): Calibration => ({ R: [...R_DEFAULT], O: five(0), GS: five(1), GI: five(1), S: five(0), I: five(0), UG: five(1), calibrated: false });

/** Antwort auf meta: Zeilen „Name: Wert“, am Ende END. Unlesbare Werte (nan) und R = 0 lassen die Vorgabe stehen. */
export function parseCalibration(text: string): Calibration {
  const c = defaultCalibration();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z]+)(\d?)\s*:\s*(\S+)/.exec(line);
    if (!m) continue;
    const [, name, index, value] = m, v = Number(value);
    if (index && +index < 5 && ['R', 'O', 'GS', 'GI', 'S', 'I', 'UG'].includes(name)) {
      if (Number.isFinite(v) && !(name === 'R' && v === 0)) (c[name as 'R'])[+index] = v;
    } else if (name === 'Calibrated') c.calibrated = v === 1;
    else if (name === 'HW') c.hw = value;
  }
  return c;
}

/** Spannung an einem ADC-Schritt; der 14-Bit-Wert zählt vierfach */
const ADC_VOLT = 1.8 / 163840;

/** Wort des Geräts (u32 LE): Bit 0…13 ADC, 14…16 Messbereich, 18…23 laufende Nummer, 24…31 Eingänge D0…D7 */
export const counterOf = (w: number) => w >>> 18 & 63;
export const packWord = (adc: number, range: number, counter: number, logic: number) => ((logic << 24 | (counter & 63) << 18 | range << 14 | adc) >>> 0);

/** So viele Wörter braucht das Aufsetzen auf den Datenstrom (0,64 ms) */
const PROBE = 64;

/**
 * Macht aus dem Bytestrom Messwerte. onSample bekommt Strom in A, D0…D7 und ob der Wert nur ein Lückenfüller ist.
 * An der laufenden Nummer erkennt der Dekoder Lücken: Er füllt sie mit dem letzten Wert auf, damit die Zeitachse stimmt
 * (Länge nur bis auf Vielfache von 64 Messwerten bekannt). Zählt die Nummer nicht, geht es ohne Prüfung weiter.
 */
export class Ppk2Decoder {
  /** Aufgefüllte Messwerte */
  lost = 0;
  /** Nummer zählt: Lücken werden erkannt */
  counted = false;
  private rest = new Uint8Array(0);
  private synced = false;
  private everCounted = false;
  private next = -1;
  private amps = 0;
  private logic = 0;
  // Beim Umschalten des Messbereichs entstehen kurze Spitzen: drei Werte lang gilt das gleitende Mittel
  private range = -1;
  private settle = 0;
  private since = 0;
  private fast = NaN;
  private slow = NaN;

  /** volts: eingestellte Spannung, geht in die Kalibrierung ein */
  constructor(private cal: Calibration, private volts: number, private onSample: (amps: number, logic: number, filled: boolean) => void) {}

  push(bytes: Uint8Array) {
    let b = bytes;
    if (this.rest.length) { b = new Uint8Array(this.rest.length + bytes.length); b.set(this.rest); b.set(bytes, this.rest.length); }
    const v = new DataView(b.buffer, b.byteOffset, b.length);
    let at = 0;
    for (;;) {
      if (!this.synced) {
        if (b.length - at < PROBE * 4 + 3) break;
        const k = this.probe(v, at);
        if (k === undefined && this.everCounted) { for (let i = 0; i < PROBE; i++) this.fill(); if (this.next >= 0) this.next = this.next + PROBE & 63; at += PROBE * 4; continue; }
        this.counted = k !== undefined;
        this.everCounted ||= this.counted;
        at += k ?? 0;
        this.synced = true;
      }
      if (b.length - at < 4) break;
      const w = v.getUint32(at, true), n = counterOf(w);
      if (this.counted) {
        if (this.next >= 0 && n !== this.next) {
          // Echte Lücke nur, wenn es danach richtig weiterzählt; sonst fehlen einzelne Bytes
          if (b.length - at < 8) break;
          if (counterOf(v.getUint32(at + 4, true)) !== (n + 1 & 63)) { this.synced = false; continue; }
          for (let gap = n - this.next & 63; gap > 0; gap--) this.fill();
        }
        this.next = n + 1 & 63;
      }
      this.amps = this.current(w); this.logic = w >>> 24;
      this.onSample(this.amps, this.logic, false);
      at += 4;
    }
    this.rest = b.slice(at);
  }

  /** Versatz 0…3, bei dem die Nummer fast immer um eins weiterzählt */
  private probe(v: DataView, at: number): number | undefined {
    for (let k = 0; k < 4; k++) {
      let good = 0;
      for (let i = 1; i < PROBE; i++) if (counterOf(v.getUint32(at + k + 4 * i, true)) === (counterOf(v.getUint32(at + k + 4 * i - 4, true)) + 1 & 63)) good++;
      if (good > PROBE * 0.8) return k;
    }
    return undefined;
  }
  private fill() { this.lost++; this.onSample(this.amps, this.logic, true); }

  private current(w: number): number {
    const c = this.cal, r = Math.min(w >>> 14 & 7, 4);
    const raw = ((w & 0x3fff) * 4 - c.O[r]) * (ADC_VOLT / c.R[r]);
    const a = c.UG[r] * (raw * (c.GS[r] * raw + c.GI[r]) + c.S[r] * this.volts + c.I[r]);
    const fast = Number.isNaN(this.fast) ? a : this.fast + 0.18 * (a - this.fast), slow = Number.isNaN(this.slow) ? a : this.slow + 0.06 * (a - this.slow);
    if (this.range >= 0 && r !== this.range) { this.settle = 3; this.since = 0; } else this.since++;
    this.range = r;
    // Die ersten zwei Werte im gröbsten Bereich sind unbrauchbar und gehen auch nicht ins Mittel ein
    if (!(this.settle > 0 && r === 4 && this.since < 2)) { this.fast = fast; this.slow = slow; }
    if (this.settle <= 0) return a;
    this.settle--;
    return r === 4 ? this.slow : this.fast;
  }
}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Das verbundene Gerät. Beim Öffnen hält es eine laufende Messung an und schaltet den Ausgang aus. */
export class Ppk2Device {
  calibration = defaultCalibration();
  onData: (bytes: Uint8Array) => void = () => {};
  /** reason fehlt beim gewollten Trennen */
  onClose: (reason?: string) => void = () => {};
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private writer?: WritableStreamDefaultWriter<Uint8Array>;
  private running = false;
  private text?: string;

  private constructor(readonly port: SerialPortLike) {}

  static supported(api = serialApi()) { return !!api; }
  /** Schon freigegebenes PPK2 ohne Dialog, sonst Auswahl des Browsers. Aus dem Klick-Handler aufrufen. */
  static async request(api: SerialApi = serialApi()!): Promise<Ppk2Device> {
    const known = (await api.getPorts()).filter(p => { const i = p.getInfo(); return i.usbVendorId === PPK2_FILTER.usbVendorId && i.usbProductId === PPK2_FILTER.usbProductId; });
    // Manche PPK2 melden zwei Schnittstellen, nur eine antwortet
    for (const p of known) try { return await Ppk2Device.open(p); } catch { /* nächste */ }
    return Ppk2Device.open(await api.requestPort({ filters: [PPK2_FILTER] }));
  }

  static async open(port: SerialPortLike): Promise<Ppk2Device> {
    const d = new Ppk2Device(port);
    // Baudrate ohne Wirkung (USB); 400 kB/s brauchen mehr als die 255 Byte Puffer der Vorgabe
    await port.open({ baudRate: 115200, bufferSize: 1 << 20 });
    d.running = true;
    d.reader = port.readable!.getReader(); d.writer = port.writable!.getWriter();
    void d.loop();
    try {
      await port.setSignals({ dataTerminalReady: true }).catch(() => {});
      await d.send(ppk2Cmd.stop());
      await d.send(ppk2Cmd.power(false));
      await wait(150); // Reste einer früheren Messung verwerfen
      d.calibration = parseCalibration(await d.meta());
    } catch (e) { await d.release(); throw e; }
    return d;
  }

  async send(bytes: number[]) {
    if (!this.writer) throw new Error('Verbindung zum PPK2 verloren');
    await this.writer.write(new Uint8Array(bytes));
  }

  private async meta(): Promise<string> {
    for (let n = 0; n < 3; n++) {
      this.text = '';
      await this.send(ppk2Cmd.meta());
      for (let k = 0; k < 20; k++) {
        await wait(50);
        if (/\bEND\b/.test(this.text)) { const t = this.text; this.text = undefined; return t; }
      }
    }
    throw new Error('Das PPK2 antwortet nicht. Stehen in der Auswahl zwei Einträge, den anderen nehmen; Power Profiler von Nordic schließen und das PPK2 neu anstecken.');
  }

  private async loop() {
    let reason = 'Gerät abgezogen';
    try {
      for (;;) {
        const { value, done } = await this.reader!.read();
        if (done) break;
        if (this.text !== undefined) this.text += String.fromCharCode(...value);
        else this.onData(value);
      }
    } catch (e) { reason = (e as Error).message; }
    if (this.running) { await this.release(); this.onClose(reason); }
  }

  private async release() {
    this.running = false;
    try { await this.reader?.cancel(); } catch { /* schon weg */ }
    try { this.reader?.releaseLock(); this.writer?.releaseLock(); } catch { /* ignorieren */ }
    this.reader = this.writer = undefined;
    await this.port.close().catch(() => {});
  }

  /** Messung aus, Ausgang aus, Schnittstelle frei */
  async close() {
    if (!this.running) return;
    try { await this.send(ppk2Cmd.stop()); await this.send(ppk2Cmd.power(false)); } catch { /* Gerät evtl. schon weg */ }
    await this.release();
    this.onClose();
  }
}
