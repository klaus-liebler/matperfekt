// Nordic PPK2: Befehle, Kalibrierung, Dekoder (Lücken, fehlende Bytes), Aufzeichnung mit Ereignissen an D0…D7 und die
// Steuerung an einer nachgebildeten Schnittstelle. Kein Mitschnitt eines echten Geräts, siehe docs/ppk2.md.
import { describe, expect, it } from 'vitest';
import { defaultCalibration, packWord, parseCalibration, Ppk2Decoder, Ppk2Device, ppk2Cmd, SAMPLE_RATE } from '../src/hw/ppk2';
import type { LimitLine } from '../src/hw/limits';
import { CHUNK, charge, MAX_CHUNKS, PowerRecording } from '../src/hw/power-recording';
import { PowerProfiler } from '../src/hw/power-profiler';
import type { SerialPortLike } from '../src/hw/esp-flasher';

const META = 'Calibrated: 1\nR0: 1000.0\nR1: 100.0\nR2: 10.0\nR3: 1.0\nR4: 0.05\nGS0: 1.0\nGI0: 1.0\nO0: 4.0\nO2: nan\nS0: 0.0\nI0: 0.0\nUG0: 1.0\nHW: 9173\nIA: 56\nEND\n';
const bytes = (words: number[]) => { const b = new Uint8Array(words.length * 4), v = new DataView(b.buffer); words.forEach((w, k) => v.setUint32(4 * k, w, true)); return b; };
const ramp = (n: number, from = 0, logic = 0, adc = (k: number) => 100 + k) => Array.from({ length: n }, (_, k) => packWord(adc(k), 2, from + k & 63, logic));
const decode = (data: Uint8Array, chunk = 64, cal = defaultCalibration()) => {
  const got: { a: number; d: number; filled: boolean }[] = [], d = new Ppk2Decoder(cal, 3.3, (a, l, filled) => got.push({ a, d: l, filled }));
  for (let i = 0; i < data.length; i += chunk) d.push(data.subarray(i, i + chunk));
  return { got, d };
};
/** Strom im Bereich 2 ohne Kalibrierung */
const amps = (adc: number) => { const x = adc * 4 * 1.8 / 163840 / 10.15; return x * (1 * x + 1); };

describe('PPK2: Befehle und Kalibrierung', () => {
  it('Befehlsbytes; Spannungen außerhalb 0,8…5 V lehnt die App ab', () => {
    expect([ppk2Cmd.start(), ppk2Cmd.stop(), ppk2Cmd.meta(), ppk2Cmd.power(true), ppk2Cmd.power(false)]).toEqual([[6], [7], [0x19], [0x0c, 1], [0x0c, 0]]);
    expect([ppk2Cmd.mode('ampere'), ppk2Cmd.mode('source')]).toEqual([[0x11, 1], [0x11, 2]]);
    expect([ppk2Cmd.voltage(800), ppk2Cmd.voltage(3300), ppk2Cmd.voltage(5000)]).toEqual([[0x0d, 3, 32], [0x0d, 12, 228], [0x0d, 19, 136]]);
    for (const v of [799, 5001, NaN]) expect(() => ppk2Cmd.voltage(v)).toThrow('nicht zwischen');
  });
  it('liest die Kalibrierung; nan und R = 0 lassen die Vorgabe', () => {
    const c = parseCalibration(META.replace('R3: 1.0', 'R3: 0.0'));
    expect(c).toMatchObject({ calibrated: true, hw: '9173' });
    expect(c.R).toEqual([1000, 100, 10, 0.94, 0.05]);
    expect([c.O[0], c.O[2], c.GS[0]]).toEqual([4, 0, 1]);
    expect(parseCalibration('Unsinn\nEND').calibrated).toBe(false);
  });
});

describe('PPK2: Dekoder', () => {
  it('rechnet in Ampere um und liefert D0…D7 im selben Messwert, in beliebigen Stücken', () => {
    const data = bytes(ramp(200, 5, 0xa1));
    for (const chunk of [1, 7, 64, 800]) {
      const { got, d } = decode(data, chunk);
      expect([got.length, d.lost, d.counted]).toEqual([200, 0, true]);
      expect(got[0].a).toBeCloseTo(amps(100), 12); expect(got[199].a).toBeCloseTo(amps(299), 12);
      expect(got.every(g => g.d === 0xa1)).toBe(true);
    }
  });
  it('Offset und Spannungsanteil der Kalibrierung', () => {
    const c = defaultCalibration(); c.O[2] = 400; c.S[2] = 1e-3;
    expect(decode(bytes(ramp(80, 0, 0, () => 100)), 64, c).got[0].a).toBeCloseTo(3.3e-3, 12);
  });
  it('füllt Lücken auf, die Zeitachse bleibt', () => {
    const w = ramp(300); w.splice(150, 16); // ein USB-Paket fehlt
    const { got, d } = decode(bytes(w));
    expect([got.length, d.lost]).toEqual([300, 16]);
    expect(got.slice(150, 166).every(g => g.filled && g.a === got[149].a)).toBe(true);
    expect(got[166].a).toBeCloseTo(amps(266), 12);
  });
  it('setzt nach fehlenden Bytes und Müll am Anfang neu auf', () => {
    const b = bytes(ramp(600)), cut = new Uint8Array([...b.subarray(0, 801), ...b.subarray(803)]);
    const { got } = decode(cut);
    expect(got).toHaveLength(600);
    expect(got[599].a).toBeCloseTo(amps(699), 12);
    const lead = decode(new Uint8Array([1, 2, 3, ...b]));
    expect([lead.got.length, lead.d.lost]).toEqual([600, 0]);
  });
  it('ohne zählende Nummer: alle Werte, aber keine Lückenprüfung', () => {
    const { got, d } = decode(bytes(Array.from({ length: 200 }, () => packWord(50, 1, 0, 0))));
    expect([got.length, d.lost, d.counted]).toEqual([200, 0, false]);
  });
  it('dämpft die Spitze beim Umschalten des Messbereichs, danach gilt wieder der Messwert', () => {
    const w = Array.from({ length: 200 }, (_, k) => packWord(k === 100 ? 16000 : k < 100 ? 1000 : 100, k < 100 ? 2 : 3, k & 63, 0));
    const { got } = decode(bytes(w)), raw = (adc: number, R: number) => { const x = adc * 4 * 1.8 / 163840 / R; return x * (x + 1); };
    expect(got[100].a).toBeLessThan(raw(16000, 0.94) * 0.2);
    expect(got[103].a).toBeCloseTo(raw(100, 0.94), 12);
  });
});

describe('PPK2: Aufzeichnung', () => {
  /** 1 ms high mit 20 mA, 4 ms low mit 1 mA an D2; beginnt mitten in low */
  const pulses = (n: number) => { const r = new PowerRecording(3); for (let k = 0; k < n; k++) { const on = k % 500 >= 400; r.add(on ? 0.02 : 0.001, on ? 4 : 0); } return r; };

  it('Ereignisse: Dauer, Ladung, Energie, Spitze; angefangene Abschnitte zählen nicht', () => {
    const r = pulses(5000), { high, low, phases } = r.channels[2];
    expect(r.moved).toBe(4);
    expect([high.n, low.n, phases.length]).toEqual([9, 9, 18]);
    expect([phases[0].a, phases[0].b, phases[0].high]).toEqual([400, 500, true]);
    expect(charge(phases[0].q)).toBeCloseTo(20e-6, 9);       // 20 mA · 1 ms
    expect(r.energy(high.q / high.n)).toBeCloseTo(60e-6, 9); // · 3 V
    expect(r.energy(low.q / low.n)).toBeCloseTo(12e-6, 9);
    expect([high.peak, low.peak, high.tMin, high.tMax]).toEqual([0.02, 0.001, 100, 100]);
  });
  it('Kennzahlen eines Ausschnitts stimmen über Blockgrenzen', () => {
    const r = pulses(12_345), s = r.stats(350, 12_010)!;
    let q = 0; for (let k = 350; k < 12_010; k++) q += k % 500 >= 400 ? 0.02 : 0.001;
    expect(s.q).toBeCloseTo(q, 5);
    expect(s.min).toBeCloseTo(0.001, 8); expect(s.max).toBeCloseTo(0.02, 8);
    expect(r.stats(0, 12_345)!.q).toBeCloseTo(r.q, 5);
    expect(r.stats(5, 5)).toBeUndefined();
  });
  it('Hüllkurve verliert auch kurze Spitzen nicht', () => {
    const r = new PowerRecording(3);
    for (let k = 0; k < 50_000; k++) r.add(k === 31_234 ? 0.5 : 0.001, k === 31_234 ? 1 : 0);
    for (const columns of [10, 300, 3000]) {
      const e = r.envelope(0, 50_000, columns);
      expect(Math.max(...e.hi)).toBeCloseTo(0.5, 6);
      expect(e.or.filter(o => o & 1)).toHaveLength(1);
      expect(e.t.every((t, k) => !k || t > e.t[k - 1])).toBe(true);
    }
  });
  it('hält Einzelwerte 5 Minuten, davor nur Blöcke; Summen bleiben vollständig', () => {
    const r = new PowerRecording(3), n = (MAX_CHUNKS + 2) * CHUNK + 10;
    for (let k = 0; k < n; k++) r.add(0.001, 0);
    expect(r.rawFrom).toBe(3 * CHUNK);
    expect(r.stats(1234, n)!.q / (n - 1000)).toBeCloseTo(0.001, 7);
    expect(r.envelope(0, 2000, 1000).t).toEqual([0, 0.01]);
    expect(r.envelope(0, n, 1000).hi.every(v => v > 0)).toBe(true);
    expect(r.table(0, n, 100).t[0]).toBe(3);
  }, 30_000);
  it('CSV für Strom und Ereignisse', () => {
    const r = pulses(2000), c = r.csv(0, 2000, 200);
    expect([c.step, c.count]).toEqual([10, 200]);
    expect(c.text.split('\n')[41]).toBe('0.00400;2.00000e-2;0;0;1;0;0;0;0;0');
    expect(r.eventsCsv(['', '', 'Fu;nk']).split('\n')[1]).toBe('D2;Fu nk;1;0.00400;0.00100;2.00000e-5;6.00000e-5;2.00000e-2;2.00000e-2');
  });
});

/** PPK2 an einer seriellen Schnittstelle */
function fake(o: { mute?: boolean } = {}) {
  let push!: (b: Uint8Array) => void, fail!: (e: Error) => void;
  const sent: number[][] = [], f = { sent, closed: false, push: (b: Uint8Array) => push(b), fail: (e: Error) => fail(e), port: {} as SerialPortLike };
  f.port = {
    readable: new ReadableStream<Uint8Array>({ start(c) { push = b => c.enqueue(b); fail = e => c.error(e); } }),
    writable: new WritableStream<Uint8Array>({ write(b) { sent.push([...b]); if (b[0] === 0x19 && !o.mute) { const t = new TextEncoder().encode(META); push(t.subarray(0, 30)); push(t.subarray(30)); } } }),
    open: async () => {}, close: async () => { f.closed = true; }, setSignals: async () => {}, getInfo: () => ({ usbVendorId: 0x1915, usbProductId: 0xc00a }),
  };
  return f;
}
const soon = () => new Promise(r => setTimeout(r, 10));

describe('PPK2: Gerät und Steuerung', () => {
  it('verbindet mit ausgeschaltetem Ausgang, liest die Kalibrierung, misst und trennt sauber', async () => {
    const f = fake(), p = new PowerProfiler(), dev = await Ppk2Device.open(f.port);
    expect(f.sent).toEqual([[7], [0x0c, 0], [0x19]]);
    expect(dev.calibration.R[1]).toBe(100);
    await p.connect(dev);
    expect(f.sent.slice(3)).toEqual([[0x11, 2], [0x0d, 12, 228]]);
    expect([p.connected, p.power]).toEqual([true, false]);
    await p.configure({ mV: 1800 });
    await p.start(); await p.setPower(true);
    expect(f.sent.slice(-3)).toEqual([[0x0d, 7, 8], [6], [0x0c, 1]]);
    await expect(p.configure({ mV: 5000 })).rejects.toThrow('Ausgang ausschalten');
    f.push(bytes(ramp(500))); await soon();
    expect([p.rec.n, p.rec.volts]).toEqual([500, 1.8]);
    await p.stop();
    f.push(bytes(ramp(500))); await soon();
    expect(p.rec.n).toBe(500); // Reste zählen nicht
    await expect(p.configure({ mV: 5000 })).rejects.toThrow('Ausgang ausschalten'); // Ausgang noch an
    await p.disconnect();
    expect(f.sent.slice(-2)).toEqual([[7], [0x0c, 0]]);
    expect([p.connected, p.power, f.closed, p.rec.n]).toEqual([false, false, true, 500]);
  });
  it('Spannung außerhalb des Bereichs ändert nichts', async () => {
    const p = new PowerProfiler();
    for (const mV of [700, 5100, NaN]) await expect(p.configure({ mV })).rejects.toThrow('zwischen');
    expect(p.mV).toBe(3300);
  });
  it('meldet das Abziehen und warnt, dass der Ausgang noch an sein kann', async () => {
    const f = fake(), p = new PowerProfiler(), logs: string[] = [];
    p.onLog = s => logs.push(s);
    await p.connect(await Ppk2Device.open(f.port)); await p.start();
    f.fail(new Error('The device has been lost.')); await soon();
    expect([p.connected, p.measuring, f.closed]).toEqual([false, false, true]);
    expect(logs.at(-1)).toContain('kann er es noch sein');
  });
  it('gibt die Schnittstelle frei, wenn nichts antwortet', async () => {
    const f = fake({ mute: true });
    await expect(Ppk2Device.open(f.port)).rejects.toThrow('antwortet nicht');
    expect(f.closed).toBe(true);
  });
});

describe('PPK2: Filter und Linien', () => {
  /** 1 s: 100 Zähler Ruhestrom, ab 0,5 s 1000; bei 0,2 s eine Spitze über 5 Messwerte (50 µs) */
  const load = () => bytes(ramp(SAMPLE_RATE, 0, 0, k => k >= 50_000 || k >= 20_000 && k < 20_005 ? 1000 : 100));
  const line = (role: LimitLine['role'], under = false): LimitLine => ({ channel: 0, y: amps(500), role, under });
  async function measured(setup: (p: PowerProfiler) => void) {
    const f = fake(), p = new PowerProfiler(), seen: string[] = [];
    p.limits.onViolation = s => seen.push(s.line.role); p.limits.onBeep = l => seen.push(`Ton ${l}`);
    const dev = await Ppk2Device.open(f.port);
    dev.calibration = defaultCalibration();
    await p.connect(dev); setup(p); await p.start();
    f.push(load()); await soon();
    return { p, seen };
  }
  it('ohne Filter löst eine Spitze von 50 µs aus, auf 10 µs genau gezählt', async () => {
    const { p, seen } = await measured(p => p.setLimits([line('alarm'), line('limit', true)]));
    const [a, l] = p.limits.stats;
    expect(seen).toEqual(['alarm', 'Ton 2', 'alarm', 'Ton 2']); // zweiter Ton bei 0,9 s: 0,7 s nach dem ersten
    expect([a.hits, p.limits.level]).toEqual([2, 2]);
    expect(a.above).toBeCloseTo(0.50004, 5); expect(a.below).toBeCloseTo(0.49995, 5); expect(a.longest).toBeCloseTo(0.49999, 5);
    expect(a.worst).toBeCloseTo(amps(1000), 9);
    expect([l.hits, l.above]).toEqual([2, a.above]);
    await p.stop();
    expect([p.limits.level, p.limits.stats[0].hits]).toEqual([0, 2]);
    await p.disconnect();
  });
  it('mit Sprungfilter: Spitze weg, Lastsprung in derselben Millisekunde; Rohwerte prüfen findet sie wieder', async () => {
    const { p } = await measured(p => { p.setFilter({ kind: 'median', tau: 0.02, k: 4 }); p.setLimits([line('warn')]); });
    expect(p.limits.stats[0].hits).toBe(1);
    p.setFilter({ kind: 'step', tau: 0.02, k: 4 });
    const y = p.filtered!.y;
    expect(y).toHaveLength(1000);
    expect(y[499]).toBeCloseTo(amps(100), 6); expect(y[500]).toBeCloseTo(amps(1000), 6);
    p.setLimits([line('warn')], true);
    expect(p.limits.stats[0].hits).toBe(2);
    expect(p.limits.stats[0].above).toBeCloseTo(0.50004, 5);
    await p.disconnect();
  });
  it('Statistikbereich: eigene Zählung und Kennzahlen, die Gesamtstatistik bleibt', async () => {
    const { p } = await measured(p => p.setLimits([line('alarm')]));
    expect([p.stopped, p.rangeLimits(0, 1)[0].hits]).toEqual([false, 2]);
    await p.stop();
    const [l] = p.rangeLimits(0.1, 0.3), s = p.rangeStats(0.1, 0.3)!, late = p.rangeLimits(0.6, 0.8)[0];
    expect([p.stopped, l.hits, p.limits.stats[0].hits]).toEqual([true, 1, 2]);
    expect(l.above).toBeCloseTo(5e-5, 9); expect(l.total).toBeCloseTo(0.2, 9); expect(l.longest).toBeCloseTo(5e-5, 9);
    expect([late.hits, late.below]).toEqual([1, 0]); expect(late.longest).toBeCloseTo(0.2, 9);
    expect(s.values[0].max).toBeCloseTo(amps(1000), 8); expect(s.charge).toBeCloseTo(amps(100) * 0.2 + (amps(1000) - amps(100)) * 5e-5, 8);
    expect(s.energy).toBeCloseTo(s.charge * 3.3, 12);
    p.setLimits([line('warn')]); // Linie nach dem Stoppen geändert: kein Alarm, gleiche Zahlen
    expect([p.limits.level, p.limits.stats[0].hits]).toEqual([0, 2]);
    await p.disconnect();
  });
  it('ohne Einzelwerte aus 10-ms-Blöcken geschätzt', () => {
    const p = new PowerProfiler(), r = p.rec = new PowerRecording(3.3);
    // alle 50 ms 5 ms lang 20 mA, 302 s: die ersten 2 s gibt es nicht mehr einzeln
    for (let k = 0; k < 302 * SAMPLE_RATE; k++) r.add(k % 5000 >= 4500 ? 0.02 : 1e-5, 0);
    p.setLimits([{ channel: 0, y: 0.01, role: 'limit' }]);
    expect(p.limitsCoarse).toBe(2);
    expect(p.limits.stats[0].hits).toBe(302 * 20);
    expect(p.limits.stats[0].above).toBeCloseTo(30.2, 2);
    const [l] = p.rangeLimits(0, 1);
    expect(l.hits).toBe(20); expect(l.above).toBeCloseTo(0.1, 4); expect(l.worst).toBeCloseTo(0.02, 6);
    // gefiltert: 300 000 Werte bleiben, davor Mittel je Block (11 mA)
    p.setFilter({ kind: 'median', tau: 0.005, k: 4 });
    expect(p.rangeLimits(0, 1)[0].total).toBeCloseTo(1, 9);
  }, 30_000);
  it('Min/Max-Band enthält die kurze Spitze', async () => {
    const { p } = await measured(p => p.setFilter({ kind: 'envelope', tau: 0.005, k: 4 }));
    const f = p.filtered!;
    expect(f.hi![199]).toBeCloseTo(amps(100), 9); expect(f.hi![200]).toBeCloseTo(amps(1000), 9); expect(f.hi![206]).toBeCloseTo(amps(100), 9);
    expect(f.lo![200]).toBeCloseTo(amps(100), 9);
    await p.disconnect();
  });
});
