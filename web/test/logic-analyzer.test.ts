// Logikanalysator: Firmware (Aufbau), Aufnahme mit Trigger und Flankensuche, Decoder an nachgebildeten Signalen, Dateien.
// Am echten Gerät geprüft wird mit der Prüfliste in docs/logikanalysator.md.
import { describe, expect, it } from 'vitest';
import { Capture, Recorder, Trigger, type Cond } from '../src/logic/capture';
import { firmware, Fx2Device, RATES, timing, waveform } from '../src/logic/fx2';
import { crc8, decode, decoderById, guessBaud, guessChannels, type Ann } from '../src/logic/decoders';
import { parseRate, readSr, readVcd, writeCsv, writeSr, writeVcd } from '../src/logic/formats';
import { can, DEMO_NAMES, DEMO_PERIOD, demoLines, i2c, Line, oneWire, pwm, sample, spi, uart, ws2812 } from '../src/logic/signals';

const capture = (d: Uint8Array | number[], rate = 1e6) => { const c = new Capture(rate); c.append(Uint8Array.from(d)); return c; };
const lines = (l: (Line | undefined)[], rate: number, seconds: number) => capture(sample(l, rate, seconds), rate);
const run = (id: string, cap: Capture, ch: Record<string, number>, opt: Record<string, string> = {}) => {
  const out: Ann[] = [];
  for (const _ of decode(decoderById(id)!, cap, ch, opt, (row, a, b, text, kind = 'data') => out.push({ row, a, b, text, kind }))) void _;
  return out;
};
const texts = (a: Ann[], row = 0) => a.filter(x => x.row === row).map(x => x.text[0]);

describe('FX2LP', () => {
  it('Takte und Wellenform für alle Raten', () => {
    for (const r of RATES) {
      const { fast, ticks } = timing(r), w = waveform(ticks);
      expect((fast ? 48e6 : 30e6) / ticks).toBe(r);
      const dp = [...w.subarray(8, 16)].findIndex(o => o & 1);
      const wait = [...w.subarray(0, dp)].reduce((a, v) => a + (v || 256), 0);
      expect(wait + 1).toBe(ticks);
      expect(dp).toBeLessThanOrEqual(6);
      expect([w[dp], w[8 + dp], w[24 + dp]]).toEqual([0x38, 3, 0x36]);
    }
    expect(() => timing(48e6)).toThrow('geht mit diesem Gerät nicht');
  });
  it('Firmware passt ins RAM, Sprünge zeigen auf den Lesebefehl', () => {
    const f = firmware(24e6);
    expect(f.length).toBeLessThan(0x3fff);
    const jumps = [...f.keys()].filter(i => f[i] === 0x30 && (f[i + 1] === 0xe4 || f[i + 1] === 0xe7));
    expect(jumps.map(i => f[i + 3 + (f[i + 2] - 256)])).toEqual([0xe0, 0xe5]); // MOVX A,@DPTR und MOV A,GPIFTRIG
  });
  it('lädt, startet, meldet vollen Puffer und hält an', async () => {
    const log: string[] = []; let state = 2, resolve: ((r: unknown) => void)[] = [];
    const alternates = [{ alternateSetting: 0, endpoints: [] }, { alternateSetting: 1, endpoints: [{ endpointNumber: 6, direction: 'in', type: 'bulk' }] }];
    const dev = { vendorId: 0x925, productId: 0x3881, opened: false, configuration: { interfaces: [{ claimed: false, alternates }] },
      open: async () => { dev.opened = true; }, close: async () => { dev.opened = false; log.push('zu'); }, claimInterface: async () => {}, selectAlternateInterface: async (_: number, a: number) => { log.push(`alt${a}`); },
      controlTransferOut: async (s: { value: number }, d: Uint8Array) => { log.push(s.value === 0xe600 ? `reset${d[0]}` : 'code'); return { status: 'ok' }; },
      controlTransferIn: async () => ({ status: 'ok', data: new DataView(Uint8Array.of(state, 0).buffer) }),
      transferIn: (_: number, n: number) => new Promise(r => { log.push('in'); resolve.push(() => r({ status: 'ok', data: new DataView(new ArrayBuffer(n)) })); }) };
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { usb: { getDevices: async () => [dev] } } });
    const d = await Fx2Device.request();
    let got = 0, reason = '';
    await d.start(1e6, x => { got += x.length; }, r => { reason = r; });
    expect(log.slice(0, 5)).toEqual(['alt1', 'reset1', 'code', 'reset0', 'in']);
    resolve.shift()!(0);
    await new Promise(r => setTimeout(r, 0));
    expect(got).toBe(10240 - 2048); // ohne die Reste der vorigen Aufnahme
    state = 3;
    await new Promise(r => setTimeout(r, 1700));
    expect(reason).toContain('USB kam nicht nach');
    expect(log.at(-1)).toBe('zu');
    alternates.pop();
    await expect(d.start(1e6, () => {}, () => {})).rejects.toThrow('andere Firmware');
  });
});

describe('Aufnahme', () => {
  it('Bereich und Flankensuche wie die einfache Schleife, über Blockgrenzen', () => {
    const d = new Uint8Array(400_000).fill(4);
    for (const [a, b, v] of [[10, 300, 1], [255, 256, 2], [65536, 65537, 7], [131072, 200000, 5], [262143, 262145, 0], [399_999, 400_000, 1]]) d.fill(v, a, b);
    const c = new Capture(1e6);
    for (let k = 0, n = 1; k < d.length; k += n, n = n * 7 % 5003) c.append(d.subarray(k, k + n));
    expect(c.n).toBe(d.length);
    for (const mask of [1, 2, 4, 7, 128]) for (const i of [0, 9, 10, 254, 255, 256, 299, 300, 65535, 65536, 65537, 131071, 199_999, 262_142, 262_144, 399_998, 399_999]) {
      let n = i + 1; while (n < d.length && (d[n] & mask) === (d[i] & mask)) n++;
      let p = i; while (p > 0 && (d[p - 1] & mask) === (d[i] & mask)) p--;
      expect([mask, i, c.next(i, mask), c.start(i, mask)]).toEqual([mask, i, n, p]);
    }
    for (const [a, b] of [[0, 400_000], [3, 70_000], [300, 65_536], [256, 512], [262_100, 262_200]]) {
      const s = d.subarray(a, b);
      expect(c.range(a, b)).toEqual([s.reduce((x, y) => x | y, 0), s.reduce((x, y) => x & y, 255)]);
    }
    expect(c.slice(65_530, 65_540)).toEqual(d.slice(65_530, 65_540));
  });
  it('Trigger: Pegel und Flanken müssen zusammen zutreffen, auch über Stückgrenzen', () => {
    const t = (c: Cond[], ...parts: number[][]) => { const x = new Trigger(c); let off = 0; for (const p of parts) { const k = x.find(Uint8Array.from(p)); if (k >= 0) return off + k; off += p.length; } return -1; };
    expect(t(['r'], [1, 1, 0, 1])).toBe(3);
    expect(t(['r'], [1, 0], [1])).toBe(2);
    expect(t(['f', '1'], [1, 0, 3, 2])).toBe(3);
    expect(t(['e', '0'], [2, 3, 1, 0])).toBe(3);
    expect(t(['1'], [1])).toBe(0);
    expect(t(['r'], [1, 1])).toBe(-1);
  });
  it('Vorlauf: Anteil vor dem Trigger, Länge genau, Inhalt lückenlos', () => {
    for (const size of [1, 7, 64, 1000]) {
      const src = Uint8Array.from({ length: 1000 }, (_, k) => (k >= 500 ? 1 : 0) | (k % 97) << 1), r = new Recorder(1e6, 200, ['r'], 0.25);
      for (let k = 0; k < src.length; k += size) r.push(src.slice(k, k + size));
      expect([r.done, r.capture.n, r.capture.trigger]).toEqual([true, 200, 50]);
      expect(r.capture.slice(0, 200)).toEqual(src.slice(450, 650));
    }
    const early = new Recorder(1e6, 100, ['r'], 0.5);
    early.push(Uint8Array.from([0, 0, 1, 1]));
    expect([early.capture.trigger, early.capture.n]).toEqual([2, 4]);
  });
});

describe('Decoder', () => {
  it('UART: Baudrate erkennen, Parität, Störspitze, fehlendes Stoppbit', () => {
    const l = new Line(1, 1e-3), sent = [0x55, 0x00, 0xff, 0x4d, 0x0a];
    uart(l, sent, 115200);
    const c = lines([l], 4e6, 3e-3);
    expect(guessBaud(c, 1)).toBe(115200);
    expect(texts(run('uart', c, { rx: 0, tx: -1 }))).toEqual(['55', '00', 'FF', '4D', '0A']);
    expect(texts(run('uart', c, { rx: -1, tx: 0 }, { format: 'ascii' }), 1)).toEqual(['U', '\\0', '[FF]', 'M', '\\n']);
    const p = new Line(1, 1e-3); uart(p, [0x07, 0x08], 9600, 'even');
    const cp = lines([p], 1e6, 5e-3);
    expect(texts(run('uart', cp, { rx: 0 }, { baud: '9600', parity: 'even' }))).toEqual(['07', '08']);
    expect(texts(run('uart', cp, { rx: 0 }, { baud: '9600', parity: 'odd' }))).toEqual(['Paritätsfehler (07)', 'Paritätsfehler (08)']);
    const g = new Line(1, 1e-4); g.hold(0, 5e-6).hold(1, 3e-4); uart(g, [0x41], 9600); g.wait(1e-3); g.hold(0, 3e-3).hold(1, 1e-3);
    expect(texts(run('uart', lines([g], 1e6, 8e-3), { rx: 0 }, { baud: '9600' }))).toEqual(['41', 'Break']);
    expect(() => run('uart', lines([l], 200e3, 3e-3), { rx: 0 }, { baud: '115200' })).toThrow('Abtastrate zu niedrig');
  });
  it('SPI: Wörter je Auswahl, Bitfolge, unvollständiges Wort', () => {
    const [clk, mosi, miso, cs] = [new Line(0), new Line(0), new Line(0), new Line(1, 1e-5)];
    spi(clk, mosi, miso, cs, [0x9f, 0x01], [0x00, 0xef], 1e6);
    const c = lines([clk, mosi, miso, cs], 12e6, 5e-5), ch = { clk: 0, mosi: 1, miso: 2, cs: 3 }, a = run('spi', c, ch);
    expect([texts(a), texts(a, 1), texts(a, 2)]).toEqual([['9F', '01'], ['00', 'EF'], ['ausgewählt']]);
    expect(texts(run('spi', c, ch, { order: 'lsb' }))).toEqual(['F9', '80']);
    expect(texts(run('spi', c, ch, { bits: '12' }))).toEqual(['9F0', 'unvollständig: 4 von 12 Bit']);
    expect(texts(run('spi', c, { ...ch, cs: -1 }))).toEqual(['9F', '01']);
  });
  it('I²C: Adresse, Wiederholstart, NACK, Stopp', () => {
    const scl = new Line(1, 1e-4), sda = new Line(1);
    i2c(scl, sda, [[0x90, true], [0x00, true]], 100e3, false);
    i2c(scl, sda, [[0x91, true], [0x19, true], [0x80, false]], 100e3);
    i2c(scl, sda, [[0xa0, false]], 100e3);
    const a = run('i2c', lines([scl, sda], 1e6, 1.5e-3), { scl: 0, sda: 1 });
    expect(texts(a)).toEqual(['Start', 'Adresse 0x48 schreiben', 'ACK', '00', 'ACK', 'Start (wiederholt)', 'Adresse 0x48 lesen', 'ACK', '19', 'ACK', '80', 'NACK', 'Stopp', 'Start', 'Adresse 0x50 schreiben', 'NACK', 'Stopp']);
    expect(Math.max(...a.filter(x => x.text[0] === 'Stopp').map(x => x.b - x.a))).toBeLessThan(12); // ein Takt, nicht bis zum nächsten Start
    expect(texts(a, 1)).toEqual(['Schreiben 0x48: 00', 'Lesen 0x48: 19 80', 'Schreiben 0x50 (keine Antwort)']);
  });
  it('1-Wire: Anwesenheit, ROM mit CRC, DS18B20-Befehle', () => {
    expect(crc8([0x02, 0x1c, 0xb8, 0x01, 0, 0, 0, 0xa2])).toBe(0); // Beispiel aus Maxim Application Note 27
    const l = new Line(1, 1e-4);
    oneWire(l, [0x33, 0x02, 0x1c, 0xb8, 0x01, 0, 0, 0, 0xa2]); oneWire(l, [0xcc, 0x44]);
    const a = run('1wire', lines([l], 1e6, 12e-3), { dq: 0 });
    expect(texts(a).slice(0, 4)).toEqual(['Reset', 'Anwesenheitspuls', '33', '02']);
    expect(texts(a, 1)).toEqual(['Read ROM', 'ROM A200000001B81C02, CRC richtig', 'Skip ROM', 'Convert T']);
    const alone = new Line(1, 1e-4); alone.hold(0, 500e-6).hold(1, 2e-3).hold(0, 6e-6).set(1);
    expect(texts(run('1wire', lines([alone], 1e6, 3e-3), { dq: 0 }))).toEqual(['Reset', 'keine Antwort']);
  });
  it('CAN: 11 und 29 Bit, Bitstopfen, 1 % Taktabweichung, falsche CRC', () => {
    const l = new Line(1, 5e-5);
    can(l, 0x000, [0, 0, 0xff, 0xff], 495e3); can(l, 0x18ff1234, [1, 2, 3], 505e3, true); can(l, 0x7ff, [], 500e3);
    const a = run('can', lines([l], 12e6, 1.2e-3), { rx: 0 });
    expect(texts(a, 1)).toEqual(['0x000 [4] 00 00 FF FF', '0x18FF1234 (29 Bit) [3] 01 02 03', '0x7FF [0] ']);
    expect(a.filter(x => x.kind === 'error')).toEqual([]);
    const bad = new Line(1, 5e-5); can(bad, 0x123, [0x55], 500e3);
    const hit = bad.steps.findIndex(([t]) => t > 5e-5 + 24.5 * 2e-6); bad.steps[hit][1] ^= 1;
    expect(run('can', lines([bad], 12e6, 4e-4), { rx: 0 }).some(x => x.kind === 'error')).toBe(true);
  });
  it('LIN: Break, Kennung, klassische und erweiterte Prüfsumme', () => {
    const l = new Line(1, 1e-3), T = 1 / 19200, frame = (b: number[]) => { l.hold(0, 13 * T).hold(1, T); uart(l, [0x55, ...b], 19200); l.wait(1e-3); };
    frame([0x3c, 0x01, 0x02, 0xfc]); // ID 3C, Summe klassisch: ~(01+02)
    frame([0x50, 0x01, 0x02, 0xac]); // ID 10, Parität 01, erweitert: ~(50+01+02)
    frame([0x50, 0x01, 0x02, 0x00]);
    const a = run('lin', lines([l], 1e6, 20e-3), { rx: 0 });
    expect(texts(a, 1)).toEqual(['ID 3C: 01 02', 'ID 10: 01 02', 'ID 10: 01 02']);
    expect(texts(a).filter(t => t.startsWith('Prüf'))).toEqual(['Prüfsumme FC (klassisch)', 'Prüfsumme AC (erweitert)', 'Prüfsumme falsch (00)']);
  });
  it('PWM und WS2812', () => {
    const p = new Line(0, 1e-4); pwm(p, 1000, 0.3, 5e-3);
    const a = run('pwm', lines([p], 1e6, 5e-3), { x: 0 });
    expect([texts(a)[0], texts(a, 1)[0]]).toEqual(['30 %', '1 ms (1 kHz)']);
    const w = new Line(0, 1e-5); ws2812(w, [[255, 0, 1], [16, 32, 48]]); ws2812(w, [[1, 2, 3]]);
    expect(texts(run('ws2812', lines([w], 24e6, 3e-4), { din: 0 }))).toEqual(['LED 0: #FF0001', 'LED 1: #102030', 'Pause (Reset)', 'LED 0: #010203']);
  });
  it('erkennt die Kanäle des Demo-Geräts am Namen, alle Decoder ohne Fehler', () => {
    const c = lines(demoLines(), 12e6, DEMO_PERIOD);
    for (const [id, first] of [['uart', '4D'], ['spi', '9F'], ['i2c', 'Start'], ['can', 'Start'], ['pwm', '30 %']]) {
      const a = run(id, c, guessChannels(decoderById(id)!, DEMO_NAMES));
      expect([id, texts(a, id === 'uart' ? 1 : 0)[0], a.filter(x => x.kind === 'error').length]).toEqual([id, first, 0]);
    }
  });
});

describe('Dateien', () => {
  const cap = lines(demoLines(), 24e6, DEMO_PERIOD); cap.names = [...DEMO_NAMES];
  it('sigrok .sr hin und zurück', async () => {
    const { cap: c, note } = await readSr(writeSr(cap));
    expect([c.rate, c.n, c.names, note]).toEqual([24e6, cap.n, DEMO_NAMES, '']);
    expect(Buffer.compare(c.slice(0, c.n), cap.slice(0, cap.n))).toBe(0);
    expect([parseRate('24 MHz'), parseRate('500 kHz'), parseRate('1000000')]).toEqual([24e6, 5e5, 1e6]);
  });
  it('VCD hin und zurück; fremdes VCD mit dem Raster seiner Flanken', () => {
    const { cap: c } = readVcd(writeVcd(cap));
    expect([c.rate, c.n, c.names[1]]).toEqual([24e6, cap.n, 'SPI_CLK']);
    expect(Buffer.compare(c.slice(0, c.n), cap.slice(0, cap.n))).toBe(0);
    const v = readVcd('$timescale 1 us $end $var wire 1 ! clk $end $var wire 8 # bus [7:0] $end $enddefinitions $end #0 0! b0 # #10 1! #30 0! #40');
    expect([v.cap.rate, [...v.cap.slice(0, 9)], v.note]).toEqual([1e5, [0, 1, 1, 0], '1 Signale ausgelassen (höchstens 8, nur 1 Bit)']);
  });
  it('CSV: eine Zeile je Flanke, Zeit ab dem Trigger', () => {
    const c = capture([0, 0, 1, 1, 3], 1e3); c.trigger = 2;
    expect(writeCsv(c, 0, 5).text).toBe('t_s;D0;D1;D2;D3;D4;D5;D6;D7\n-0.002;0;0;0;0;0;0;0;0\n0;1;0;0;0;0;0;0;0\n0.002;1;1;0;0;0;0;0;0\n');
  });
});
