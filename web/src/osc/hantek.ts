// Hantek 6022BE über WebUSB: Cypress FX2LP mit Zweikanal-Wandler AD9288. Grundlage ist die Firmware aus logic/fx2.ts (eigener Code nach
// dem Handbuch des FX2LP); sie wird bei Bedarf ins RAM geschrieben, der EEPROM des Geräts bleibt unberührt.
// Belegung nach sigrok.org/wiki/Hantek_6022BE, nur als Beschreibung benutzt:
//   Port B: Wandler A (CH1), Port D: Wandler B (CH2), beide mit Versatz 0x80; CTL2: Takt des Wandlers
//   PC2…4 und PC5…7: Verstärkung CH1 und CH2; PC0, PC1: Leuchtdiode (PC0 allein: grün); PA7: Ausgang zum Abgleich der Tastköpfe
import { firmware, Fx2State, Fx2Usb, LEFTOVER, PACKET } from '../logic/fx2';
import { RANGES, type Block, type Input, type ScopeSource } from './source';

export const HANTEK_FILTERS: USBDeviceFilter[] = [{ vendorId: 0x04b4, productId: 0x6022 }, { vendorId: 0x04b5, productId: 0x6022 }];
export const HANTEK_NONE_HINT = 'Kein Oszilloskop ausgewählt. Fehlt es in der Liste: USB-Kabel prüfen; unter Windows muss WinUSB als Treiber eingetragen sein (docs/oszilloskop.md).';

/** Eingang des Umschalters 74HC4051 je Bereich ±0,5, 1, 2,5, 5 V */
const MUX = [3, 0, 1, 2];
/** Volt je Stufe an der Buchse: 4, 8, 20, 40 mV, also etwas mehr als der Nennbereich */
export const stepOf = (range: number) => range * 1.024 / 128;
/** Langsamer darf der Wandler nicht laufen (Datenblatt AD9288: mindestens 1 MS/s). Kleinere Raten entstehen durch Mitteln. */
const SLOWEST = 1e6;
/** Werte am Anfang einer Aufnahme, die verworfen werden: Wandler und Verstärker schwingen ein */
const SETTLE = 512;

export interface Config { rate: number; /** 2: beide Kanäle, 1: nur CH1 */ width: 1 | 2; ranges: number[] }
/** Rate am Wandler und Anzahl Werte, die zu einem gemittelt werden */
export function hardwareRate(rate: number): { rate: number; mean: number } { const mean = Math.max(1, Math.ceil(SLOWEST / rate)); return { rate: rate * mean, mean }; }

/** Firmware des Logikanalysators, dazu Verstärkung, Leuchtdiode, Wandlertakt und 1 kHz am Ausgang für den Tastkopfabgleich */
export function scopeFirmware(c: Config): Uint8Array<ArrayBuffer> {
  const mux = c.ranges.map(r => { const k = RANGES.indexOf(r); if (k < 0) throw new Error(`Eingangsbereich ±${r} V gibt es nicht`); return MUX[k]; });
  const mov = (sfr: number, v: number) => [0x75, sfr, v], reload = 65536 - 48e6 / 12 / 2000; // Timer 2 zählt CLKOUT/12, je Halbperiode ein Überlauf
  return firmware(c.rate, {
    wide: c.width === 2, clock: 1 << 2,
    setup: [...mov(0xa0, mux[0] << 2 | mux[1] << 5 | 1), ...mov(0xb4, 0xff), ...mov(0xb2, 0x80), // IOC, OEC, OEA
      ...mov(0xca, reload & 0xff), ...mov(0xcb, reload >> 8), ...mov(0xcc, reload & 0xff), ...mov(0xcd, reload >> 8), ...mov(0xc8, 0x04), ...mov(0xa8, 0xa0)], // RCAP2, T2, T2CON: TR2, IE: EA und ET2
    timer2: [0xb2, 0x87, 0xc2, 0xcf, 0x32], // CPL PA7; CLR TF2; RETI
  });
}

/** Abgleich je Kanal und Bereich: Nullpunkt in Stufen, Faktor der Verstärkung */
export interface Calibration { zero: number[][]; gain: number[][] }
const KEY = 'mp.osc.hantek', LIMIT_ZERO = 40, LIMIT_GAIN = 0.2;
const blank = (): Calibration => ({ zero: [0, 1].map(() => RANGES.map(() => 0)), gain: [0, 1].map(() => RANGES.map(() => 1)) });
export function loadCalibration(): Calibration {
  const c = blank();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Calibration> | null;
    for (const ch of [0, 1]) RANGES.forEach((_, k) => {
      const z = s?.zero?.[ch]?.[k], g = s?.gain?.[ch]?.[k];
      if (typeof z === 'number' && Math.abs(z) <= LIMIT_ZERO) c.zero[ch][k] = z;
      if (typeof g === 'number' && Math.abs(g - 1) <= LIMIT_GAIN) c.gain[ch][k] = g;
    });
  } catch { /* ohne Abgleich */ }
  return c;
}

/** Bytes des Geräts → Spannungen; je mean Werte einer. Die Aufnahme beginnt bei Byte from */
export function toBlock(d: Uint8Array, from: number, n: number, mean: number, rate: number, width: 1 | 2, inputs: Input[], cal: Calibration): Block {
  const clipped: boolean[] = [];
  const ch = inputs.map((c, k) => {
    if (!c.on || k >= width) return undefined;
    const r = RANGES.indexOf(c.range), scale = stepOf(c.range) * c.probe * cal.gain[k][r], zero = 128 + cal.zero[k][r], out = new Float32Array(n);
    let lo = 255, hi = 0;
    for (let i = 0, p = from + k; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < mean; j++, p += width) { const v = d[p]; sum += v; if (v < lo) lo = v; if (v > hi) hi = v; }
      out[i] = (sum / mean - zero) * scale;
    }
    clipped[k] = lo === 0 || hi === 255;
    return out;
  });
  return { rate, ch, clipped };
}

class Stalled extends Error {}
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Laufende Aufnahme: die letzten Bytes in einem Ringspeicher */
interface Stream { key: string; ring: Uint8Array; count: number; last: number; stopping: boolean; error?: Error; pending: number }

export class Hantek extends Fx2Usb implements ScopeSource {
  readonly name = 'Hantek 6022BE';
  readonly device = true;
  calibration = loadCalibration();
  private loaded = '';
  private stream?: Stream;
  private slowBefore = false;
  private closed = false;
  private queue: Promise<unknown> = Promise.resolve();
  private constructor(dev: USBDevice) {
    super(dev, 'Das Oszilloskop', 'Unter Windows muss WinUSB als Treiber eingetragen sein (docs/oszilloskop.md); die Hantek-Software, OpenHantek und andere Tabs müssen geschlossen sein.');
  }
  static async request(): Promise<Hantek> {
    const d = new Hantek(await Fx2Usb.pick(HANTEK_FILTERS));
    await d.open();
    return d;
  }

  /** Nacheinander: Bild, Spektrum und Abgleich teilen sich das Gerät */
  private exclusive<T>(f: () => Promise<T>): Promise<T> { const p = this.queue.then(f); this.queue = p.catch(() => { /* meldet p */ }); return p; }

  read(rate: number, n: number, inputs: Input[]) { return this.exclusive(() => this.acquire(rate, n, inputs, this.calibration)); }

  private async acquire(rate: number, n: number, inputs: Input[], cal: Calibration, fresh = false): Promise<Block> {
    if (this.closed) throw new Error('Das Oszilloskop ist getrennt');
    const hw = hardwareRate(rate), ranges = inputs.map(i => i.range), both: Config = { rate: hw.rate, width: 2, ranges };
    // Das Spektrum braucht nur einen Kanal; läuft schon eine Aufnahme mit beiden, kommt es daraus, sonst begänne sie jedes Mal neu
    const width = inputs[1].on || !fresh && this.stream?.key === JSON.stringify(both) ? 2 : 1, c: Config = { ...both, width };
    // Langsame Zeitablenkung: durchgehend aufnehmen, sonst dauerte jedes Bild so lange wie sein Inhalt. Wechselt sie sich mit schnellen
    // Aufnahmen ab (Bild schnell, Spektrum langsam), einzeln, denn ein Neustart kostet die ganze Vorgeschichte.
    const slow = hw.rate === SLOWEST, continuous = slow && this.slowBefore && !fresh;
    this.slowBefore = slow && !fresh;
    for (let attempt = 1; ; attempt++) {
      try {
        await this.open();
        const need = n * hw.mean * width;
        if (!continuous) { await this.endStream(); const skip = LEFTOVER + SETTLE * width; return toBlock(await this.burst(c, skip + need), skip, n, hw.mean, rate, width, inputs, cal); }
        return toBlock(await this.latest(c, need), 0, n, hw.mean, rate, width, inputs, cal);
      } catch (e) {
        // Lücke: neu ansetzen; geschlossen, damit keine alten Übertragungen übrig sind
        await this.abort();
        if (!(e instanceof Stalled) || this.closed) throw e;
        if (attempt === 3) throw new Error(`${e.message} Das Gerät direkt am Rechner statt am Hub anstecken.`);
      }
    }
  }

  private async arm(c: Config) {
    const key = JSON.stringify(c);
    await this.load(key === this.loaded ? undefined : scopeFirmware(c));
    this.loaded = key;
    await this.reset(false);
  }
  private async stalled(): Promise<Stalled> {
    const s = await this.state().catch(() => 0);
    return new Stalled(s === Fx2State.Full ? 'USB kam nicht nach, der Puffer im Gerät war voll.' : `Das Oszilloskop liefert keine Daten (Zustand ${s}).`);
  }
  private async abort() { this.stream = undefined; this.loaded = ''; try { await this.dev.close(); } catch { /* abgezogen */ } }

  /** Genau so viele Bytes am Stück */
  private async burst(c: Config, bytes: number): Promise<Uint8Array> {
    // Möglichst eine einzige Übertragung: Zwischen zweien vergeht unter Windows manchmal mehr Zeit, als der Puffer im Gerät überbrückt
    // (2 KB, bei 24 MB/s 85 µs). Am Gerät gemessen: 64-KB-Stücke brechen ab 12 MB/s ab, 1 MB am Stück läuft auch mit 24 MB/s.
    const total = Math.ceil(bytes / PACKET) * PACKET, out = new Uint8Array(total), CHUNK = Math.min(total, 4 << 20);
    const pending: Promise<USBInTransferResult>[] = [], patience = 300 + 2000 * CHUNK / c.width / c.rate;
    let asked = 0, got = 0;
    const ask = () => { while (asked < total && pending.length < 4) { const size = Math.min(CHUNK, total - asked); pending.push(this.transfer(size)); asked += size; } };
    await this.arm(c);
    ask();
    while (got < total) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const r = await Promise.race([pending.shift()!, new Promise<undefined>(f => { timer = setTimeout(() => f(undefined), patience); })]);
      clearTimeout(timer);
      if (!r) throw await this.stalled();
      if (r.status !== 'ok' || !r.data) throw new Error(`USB meldet „${r.status}“`);
      if (got + r.data.byteLength > total || r.data.byteLength % PACKET) throw new Error('Das Oszilloskop liefert unvollständige Daten');
      out.set(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength), got);
      got += r.data.byteLength;
      if (!r.data.byteLength) throw new Error('Das Oszilloskop liefert keine Daten');
      ask();
    }
    return out;
  }

  /** Die letzten Bytes der durchgehenden Aufnahme; startet sie bei Bedarf */
  private async latest(c: Config, bytes: number): Promise<Uint8Array> {
    const key = JSON.stringify(c), skip = LEFTOVER + SETTLE * c.width;
    if (this.stream && (this.stream.key !== key || this.stream.ring.length < bytes)) await this.endStream();
    if (!this.stream) {
      const s: Stream = { key, ring: new Uint8Array(Math.max(1 << 20, 2 ** Math.ceil(Math.log2(bytes)))), count: 0, last: performance.now(), stopping: false, pending: 0 };
      await this.arm(c);
      s.last = performance.now();
      this.stream = s;
      // je Übertragung etwa 8 ms, zusammen 0,2 s Vorrat: So lange darf die Seite beschäftigt sein
      const size = 16 * PACKET * c.width;
      for (let k = 0; k < 24; k++) void this.pump(s, size);
    }
    const s = this.stream;
    while (s.count < skip + bytes) {
      if (s.error) throw s.error;
      if (this.closed) throw new Error('Das Oszilloskop ist getrennt');
      if (performance.now() - s.last > 1000) throw await this.stalled();
      await wait(5);
    }
    if (s.error) throw s.error;
    if (performance.now() - s.last > 1000) throw await this.stalled();
    const out = new Uint8Array(bytes), a = (s.count - bytes) % s.ring.length, first = Math.min(bytes, s.ring.length - a);
    out.set(s.ring.subarray(a, a + first)); out.set(s.ring.subarray(0, bytes - first), first);
    return out;
  }
  private async pump(s: Stream, size: number) {
    s.pending++;
    try {
      while (!s.stopping && this.stream === s) {
        const r = await this.transfer(size);
        if (this.stream !== s) return;
        if (r.status !== 'ok' || !r.data) throw new Error(`USB meldet „${r.status}“`);
        const d = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength), a = s.count % s.ring.length, first = Math.min(d.length, s.ring.length - a);
        s.ring.set(d.subarray(0, first), a); s.ring.set(d.subarray(first), 0);
        s.count += d.length; s.last = performance.now();
      }
    } catch (e) { s.error ??= new Error(`Verbindung zum Oszilloskop verloren: ${(e as Error).message}`); }
    finally { s.pending--; }
  }
  /** Keine neuen Übertragungen, die offenen auslaufen lassen; gelingt das nicht, schließen */
  private async endStream() {
    const s = this.stream;
    if (!s) return;
    s.stopping = true;
    for (const end = performance.now() + 600; s.pending && performance.now() < end; ) await wait(5);
    this.stream = undefined;
    if (s.pending || s.error) { await this.abort(); await this.open(); }
  }

  // ---- Abgleich ----
  private save(c: Calibration) { this.calibration = c; try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* nur für diese Sitzung */ } }
  resetCalibration() { this.save(blank()); }
  /** Mittelwert in Stufen ab 0x80 und Spanne, ohne Abgleich, über 100 ms (fünf Netzperioden) */
  private async raw(ch: number, range: number): Promise<{ mean: number; spread: number; clipped: boolean }> {
    const inputs = [0, 1].map(() => ({ on: true, range, probe: 1 })), b = await this.acquire(100e3, 10_000, inputs, blank(), true), d = b.ch[ch]!, lsb = stepOf(range);
    let lo = Infinity, hi = -Infinity, sum = 0;
    for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; sum += v; }
    return { mean: sum / d.length / lsb, spread: (hi - lo) / lsb, clipped: b.clipped![ch] };
  }
  /** Beide Eingänge liegen an Masse: Nullpunkt aller Bereiche */
  calibrateZero(): Promise<void> {
    return this.exclusive(async () => {
      const zero: number[][] = [[], []];
      for (const [k, range] of RANGES.entries()) for (const ch of [0, 1]) {
        const m = await this.raw(ch, range);
        if (m.spread > 12 || Math.abs(m.mean) > LIMIT_ZERO) throw new Error(`CH${ch + 1}, ±${String(range).replace('.', ',')} V: Da liegt keine Ruhe bei 0 V an (${m.mean.toFixed(0)} Stufen, Spanne ${m.spread.toFixed(0)}). Beide Tastköpfe an Masse klemmen.`);
        zero[ch][k] = m.mean;
      }
      this.save({ ...this.calibration, zero });
    });
  }
  /** An Kanal ch liegt die Gleichspannung volt an der Buchse: Verstärkung der Bereiche, die sie zu 40 … 95 % aussteuert */
  calibrateGain(ch: number, volt: number): Promise<number[]> {
    return this.exclusive(async () => {
      const fit = RANGES.filter(r => Math.abs(volt) >= 0.4 * r && Math.abs(volt) <= 0.95 * r), gain = this.calibration.gain.map(g => [...g]);
      if (!fit.length) throw new Error('Spannung zwischen 0,2 und 4,75 V anlegen');
      for (const range of fit) {
        const k = RANGES.indexOf(range), m = await this.raw(ch, range), g = volt / ((m.mean - this.calibration.zero[ch][k]) * stepOf(range));
        if (m.clipped || m.spread > 12 || !(Math.abs(g - 1) <= LIMIT_GAIN)) throw new Error(`CH${ch + 1}, ±${String(range).replace('.', ',')} V: Gemessen ${(volt / g).toFixed(2).replace('.', ',')} V statt ${String(volt).replace('.', ',')} V. Spannung, Kanal und Tastkopf (1:1) prüfen.`);
        gain[ch][k] = g;
      }
      this.save({ ...this.calibration, gain });
      return fit;
    });
  }

  async close() {
    this.closed = true;
    await this.exclusive(async () => {
      try { await this.endStream(); } catch { /* abgezogen */ }
      try { if (this.dev.opened) await this.reset(true); } catch { /* abgezogen */ }
      await this.abort();
    });
  }
}
