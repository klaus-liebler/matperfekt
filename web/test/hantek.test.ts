// Hantek 6022BE: Firmware (als 8051-Code ausgeführt), Raten, Umrechnung, Aufnahme und Abgleich an einem nachgebildeten USB-Gerät.
// Am echten Gerät geprüft wird mit der Prüfliste in docs/oszilloskop.md.
import { beforeEach, describe, expect, it } from 'vitest';
import { waveform } from '../src/logic/fx2';
import { Hantek, hardwareRate, loadCalibration, scopeFirmware, stepOf, type Config } from '../src/osc/hantek';
import { Oscilloscope } from '../src/osc/oscilloscope';
import { RANGES, RATES, type Input } from '../src/osc/source';

/** Führt den Anfang der Firmware aus: genau die Befehle, die sie benutzt; bis zum Warten auf den Rechner (JNB). Liefert SFR und externe Register. */
function run(code: Uint8Array) {
  const sfr = new Map<number, number>(), ext = new Map<number, number[]>();
  let pc = 0, a = 0, dptr = 0;
  for (let n = 0; n < 10000; n++) {
    const op = code[pc], b = code[pc + 1], c = code[pc + 2];
    if (op === 0x00) pc++;
    else if (op === 0x02) pc = b << 8 | c;
    else if (op === 0x90) { dptr = b << 8 | c; pc += 3; }
    else if (op === 0x74) { a = b; pc += 2; }
    else if (op === 0x75) { sfr.set(b, c); pc += 3; }
    else if (op === 0xf0) { ext.set(dptr, [...ext.get(dptr) ?? [], a]); pc++; }
    else if (op === 0xe0) pc++;
    else if (op === 0x30) return { sfr, ext };
    else throw new Error(`Befehl ${op.toString(16)} bei ${pc}`);
  }
  throw new Error('kein Ende');
}

/** Gerät, das nach der geladenen Firmware Rate, Breite und Bereiche kennt und signal(Kanal, t) in V abtastet */
class FakeScope {
  opened = false; log: string[] = []; full = false; stallAfter = Infinity; gone = false;
  ram = new Uint8Array(0x4000);
  configuration = { interfaces: [{ claimed: false, alternates: [{ alternateSetting: 1, endpoints: [{ endpointNumber: 6, direction: 'in', type: 'bulk' }] }] }] };
  vendorId = 0x04b4; productId = 0x6022;
  zero = [0, 0]; gain = [1, 1];
  private cfg = { rate: 1e6, width: 1, step: [1, 1] }; private t = 0; private sent = 0; private epoch = 0;
  constructor(public signal: (ch: number, t: number) => number) {}
  async open() { if (this.gone) throw new Error('weg'); this.opened = true; }
  async close() { this.opened = false; this.epoch++; this.log.push('zu'); }
  async selectConfiguration() { /* schon da */ }
  async claimInterface() { /* schon da */ }
  async selectAlternateInterface() { this.log.push('alt'); }
  async controlTransferOut(s: { value: number }, d: Uint8Array) {
    if (s.value === 0xe600) { if (!d[0]) this.boot(); this.log.push(`reset${d[0]}`); } else { this.ram.set(d, s.value); if (!s.value) this.log.push('code'); }
    return { status: 'ok' };
  }
  async controlTransferIn() { return { status: 'ok', data: new DataView(Uint8Array.of(this.full ? 3 : 2, 0).buffer) }; }
  private boot() {
    const { sfr, ext } = run(this.ram), last = (r: number) => ext.get(r)!.at(-1)!, w = Array.from({ length: 32 }, (_, k) => last(0xe400 + k));
    const dp = w.slice(8, 16).findIndex(o => o & 1), ticks = w.slice(0, dp).reduce((x, v) => x + (v || 256), 0) + 1, mux = sfr.get(0xa0)!;
    const step = (m: number) => [0.008, 0.02, 0.04, 0.004][m]; // Y0 ±1 V, Y1 ±2,5 V, Y2 ±5 V, Y3 ±0,5 V
    this.cfg = { rate: 48e6 / ticks, width: last(0xe61a) & 1 ? 2 : 1, step: [step(mux >> 2 & 7), step(mux >> 5 & 7)] };
    this.sent = 0; this.full = false;
  }
  async transferIn(_: number, size: number) {
    const epoch = this.epoch;
    if (!this.opened) throw new Error('zu');
    const before = this.sent;
    if ((this.sent += size) > this.stallAfter) { this.full = true; return new Promise(() => { /* kommt nie */ }); }
    const n = size / this.cfg.width, t0 = this.t, d = new Uint8Array(size);
    this.t += n / this.cfg.rate;
    for (let i = 0; i < n; i++) for (let k = 0; k < this.cfg.width; k++) d[i * this.cfg.width + k] = Math.max(0, Math.min(255, Math.round(128 + this.zero[k] + this.gain[k] * this.signal(k, t0 + i / this.cfg.rate) / this.cfg.step[k])));
    d.fill(255, 0, Math.max(0, 2048 - before)); // Reste der vorigen Aufnahme, wie am echten Gerät
    await new Promise(r => setTimeout(r, 0));
    if (epoch !== this.epoch) throw new Error('abgebrochen');
    return { status: 'ok', data: new DataView(d.buffer) };
  }
}
const connect = async (f: FakeScope) => { Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { usb: { getDevices: async () => [f] } } }); return Hantek.request(); };
const on = (range: number, probe = 1): Input => ({ on: true, range, probe }), off: Input = { on: false, range: 1, probe: 1 };
const mean = (d: Float32Array) => d.reduce((a, b) => a + b, 0) / d.length;
beforeEach(() => { const m = new Map<string, string>(); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } } }); });

describe('Firmware', () => {
  it('Wandlertakt: halbe Periode high, dann low, Abtasten am Ende', () => {
    for (const r of RATES) {
      const hw = hardwareRate(r).rate, ticks = 48e6 / hw, w = waveform(ticks, 4), dp = [...w.subarray(8, 16)].findIndex(o => o & 1);
      expect(Number.isInteger(ticks) && hw >= 1e6, String(r)).toBe(true);
      const level = [...w.subarray(0, dp)].flatMap((len, k) => new Array<number>(len).fill(w[16 + k])).concat(w[16 + dp]);
      expect(level).toEqual([...new Array<number>(ticks / 2).fill(4), ...new Array<number>(ticks / 2).fill(0)]);
      expect(w[8 + dp]).toBe(3);
    }
  });
  it('setzt Verstärkung, Leuchtdiode, Datenbreite, IFCLK-Ausgang aus, 1 kHz an PA7', () => {
    const c: Config = { rate: 1e6, width: 2, ranges: [0.5, 5] }, code = scopeFirmware(c), { sfr, ext } = run(code);
    expect(sfr.get(0xa0)).toBe(3 << 2 | 2 << 5 | 1); expect(sfr.get(0xb4)).toBe(0xff); expect(sfr.get(0xb2)).toBe(0x80);
    expect(ext.get(0xe61a)!.at(-1)).toBe(9); expect(run(scopeFirmware({ ...c, width: 1 })).ext.get(0xe61a)!.at(-1)).toBe(8);
    expect(ext.get(0xe601)![0] & 0x20).toBe(0); // CTL2 und IFCLK hängen zusammen: nur einer darf treiben
    expect(ext.get(0xe6c3)!.at(-1)).toBe(0); expect(ext.get(0xe6c2)!.at(-1)).toBe(0);
    expect(4e6 / (65536 - (sfr.get(0xcb)! << 8 | sfr.get(0xca)!)) / 2).toBe(1000);
    expect([...code.subarray(0x2b, 0x30)]).toEqual([0xb2, 0x87, 0xc2, 0xcf, 0x32]);
    expect(code.length).toBeLessThan(0x3fff);
    expect(() => scopeFirmware({ ...c, ranges: [2, 5] })).toThrow('Eingangsbereich');
  });
});

describe('Aufnahme', () => {
  const sine = (ch: number, t: number) => (ch ? 0.3 : 2 * Math.sin(2 * Math.PI * 1000 * t));
  it('Spannungen, Kanäle und Tastkopf stimmen; Firmware wird nur bei Änderung geladen', async () => {
    const f = new FakeScope(sine), d = await connect(f);
    const b = await d.read(12e6, 24000, [on(2.5), on(0.5, 10)]);
    expect(b.ch[0]!.length).toBe(24000);
    expect(Math.max(...b.ch[0]!)).toBeCloseTo(2, 1); expect(Math.min(...b.ch[0]!)).toBeCloseTo(-2, 1); expect(mean(b.ch[1]!)).toBeCloseTo(3, 1);
    expect(b.clipped).toEqual([false, false]);
    await d.read(12e6, 1000, [on(2.5), on(0.5, 10)]);
    expect(f.log.filter(x => x === 'code').length).toBe(1);
    const one = await d.read(24e6, 1000, [on(1), off]);
    expect(one.ch[1]).toBeUndefined(); expect(f.log.filter(x => x === 'code').length).toBe(2);
    const two = await d.read(12e6, 1000, [{ ...on(1), on: false }, on(0.5)]);
    expect(two.ch[0]).toBeUndefined(); expect(mean(two.ch[1]!)).toBeCloseTo(0.3, 2);
    expect((await d.read(12e6, 24000, [on(1), off])).clipped![0]).toBe(true);
    await d.close(); expect(f.opened).toBe(false);
    await expect(d.read(12e6, 10, [on(1), off])).rejects.toThrow('getrennt');
  });
  it('kleine Raten: gemittelt, ab dem zweiten Mal durchgehend und lückenlos, danach wieder einzeln', async () => {
    const f = new FakeScope(sine), d = await connect(f), rate = 100e3, n = 5000, inputs = [on(2.5), on(0.5)];
    await d.read(rate, n, inputs);
    for (let k = 0; k < 4; k++) {
      const s = (await d.read(rate, n, inputs)).ch[0]!;
      // Sinus ohne Sprung: x[i+1] + x[i-1] = 2·cos(ω)·x[i]
      const w = 2 * Math.cos(2 * Math.PI * 1000 / rate);
      let worst = 0; for (let i = 1; i < n - 1; i++) worst = Math.max(worst, Math.abs(s[i + 1] + s[i - 1] - w * s[i]));
      expect(worst).toBeLessThan(0.04); expect(Math.max(...s)).toBeCloseTo(2, 1);
    }
    expect(f.log.filter(x => x === 'reset0').length).toBe(2);
    // nur CH1 (Spektrum): aus derselben laufenden Aufnahme, ohne Neustart
    const only = (await d.read(rate, n, [on(2.5), { ...on(0.5), on: false }])).ch;
    expect(Math.max(...only[0]!)).toBeCloseTo(2, 1); expect(only[1]).toBeUndefined();
    expect(f.log.filter(x => x === 'reset0').length).toBe(2);
    await d.read(12e6, 1000, inputs);
    expect(f.log).not.toContain('zu');
    await d.close();
  });
  it('Lücke: setzt neu an, nach drei Versuchen eine Meldung; abgezogen: Meldung', async () => {
    const f = new FakeScope(sine), d = await connect(f);
    f.stallAfter = 100_000;
    const p = d.read(12e6, 200_000, [on(1), on(1)]);
    await expect(p).rejects.toThrow('USB kam nicht nach');
    expect(f.log.filter(x => x === 'reset0').length).toBe(3);
    f.stallAfter = Infinity;
    expect((await d.read(12e6, 200_000, [on(1), on(1)])).ch[0]!.length).toBe(200_000);
    f.gone = true; f.opened = false;
    await expect(d.read(12e6, 100, [on(1), on(1)])).rejects.toThrow('lässt sich nicht öffnen');
  }, 20_000);
  it('Steuerung: läuft mit dem Gerät, triggert, misst, Zeilen im Takt der Zeitachse', async () => {
    const f = new FakeScope(sine), o = new Oscilloscope(), errors: string[] = []; let rows = 0;
    o.onLog = (t, l) => { if (l === 'error') errors.push(t); }; o.onRow = () => { rows++; };
    const t0 = performance.now();
    await o.startDevice(await connect(f));
    o.trigger.level = 0;
    await expect.poll(() => o.frame?.triggered && rows > 10, { timeout: 5000 }).toBe(true);
    expect(o.frame!.measures[0]!.freq).toBeCloseTo(1000, -1); expect(o.frame!.measures[0]!.vpp).toBeCloseTo(4, 0);
    expect(rows).toBeLessThan((performance.now() - t0) / (o.spec.seconds * 1000 / 160) + 3);
    await o.disconnect(); expect(errors).toEqual([]); expect(f.opened).toBe(false);
  });
});

describe('Abgleich', () => {
  it('Nullpunkt und Verstärkung werden gemessen, gespeichert und angewendet; ein falscher Anschluss wird abgelehnt', async () => {
    let volt = [0, 0];
    const f = new FakeScope(ch => volt[ch]), d = await connect(f), inputs = [on(5), on(5)];
    f.zero = [5, -7]; f.gain = [1.06, 0.95];
    expect(Math.abs(mean((await d.read(2e6, 1000, inputs)).ch[1]!))).toBeGreaterThan(0.2);
    await d.calibrateZero();
    expect(mean((await d.read(2e6, 1000, inputs)).ch[1]!)).toBeCloseTo(0, 5);
    volt = [4, 4];
    expect(mean((await d.read(2e6, 1000, inputs)).ch[0]!)).toBeGreaterThan(4.15);
    expect(await d.calibrateGain(0, 4)).toEqual([5]);
    expect(mean((await d.read(2e6, 1000, inputs)).ch[0]!)).toBeCloseTo(4, 2);
    expect(loadCalibration().zero[0][RANGES.indexOf(5)]).toBeCloseTo(5, 5);
    await expect(d.calibrateZero()).rejects.toThrow('an Masse');
    await expect(d.calibrateGain(0, 2)).rejects.toThrow('statt 2 V');
    await expect(d.calibrateGain(0, 10)).rejects.toThrow('zwischen');
    d.resetCalibration(); expect(d.calibration.gain[0]).toEqual([1, 1, 1, 1]);
    expect(stepOf(5)).toBeCloseTo(0.04, 6);
    await d.close();
  });
});
