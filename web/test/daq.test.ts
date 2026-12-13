// Messkarte: Blöcke des Messstroms aus firmware/common/mt_daq.c (über test/daq_harness.c) mit hw/daq.ts entpacken.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { hostCc } from './host-cc';
import { DAQ_BLOCK_PAIRS, DaqFlag, DaqMeter, DaqStats, daqLosses, daqPairs, daqVolts, parseDaqBlock, testPatternErrors } from '../src/hw/daq';

const fw = resolve(__dirname, '../../firmware');
let blocks: Uint8Array[] = [];

beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'mt-daq-'));
  const exe = hostCc().build(join(dir, 'daq'), ['-std=c11', '-Wall', '-Wextra', '-Werror', '-I', join(fw, 'common'),
    join(fw, 'test/daq_harness.c'), join(fw, 'common/mt_daq.c')]);
  const out = hostCc().run(exe, [], Buffer.alloc(0));
  // je Block eine Zeile Hex-Text (daq_harness.c)
  blocks = out.toString('latin1').split(/\r?\n/).filter(l => l.trim()).map(l => new Uint8Array(Buffer.from(l.trim(), 'hex')));
}, 180000);

describe('Messkarte: Blöcke des Messstroms', () => {
  it('Testmuster: voller Block mit 168 Wertepaaren in 512 Byte, Umlauf bei 4096', () => {
    expect(blocks[0].length).toBe(512);
    const b = parseDaqBlock(blocks[0]);
    expect(b).toMatchObject({ first: 4000, count: DAQ_BLOCK_PAIRS, flags: 0, format: 0 });
    expect(testPatternErrors(b)).toBe(0);
    expect(b.in1[95]).toBe(4095);
    expect(b.in1[96]).toBe(0);   // 4096 mod 4096
    expect(b.in2[96]).toBe(4095);
  });

  it('letzter Block ist kürzer und trägt den Schalter', () => {
    const b = parseDaqBlock(blocks[1]);
    expect(blocks[1].length).toBe(8 + 15);
    expect(b).toMatchObject({ first: 4168, count: 5, flags: DaqFlag.Last });
    expect(testPatternErrors(b)).toBe(0);
  });

  it('packt die Registerwörter von ADC1/ADC2 (je 12 Bit, Rest abgeschnitten)', () => {
    const b = parseDaqBlock(blocks[2]);
    expect(b).toMatchObject({ first: 77, count: 100, flags: DaqFlag.Lost });
    for (let i = 0; i < 100; i++) {
      expect(b.in1[i]).toBe((37 * i) & 0xfff);
      expect(b.in2[i]).toBe((4095 - ((11 * i) % 4096)) & 0xfff);
    }
    expect(testPatternErrors(b)).toBeGreaterThan(0);
  });

  it('weist unstimmige Blöcke zurück', () => {
    expect(() => parseDaqBlock(blocks[1].subarray(0, 20))).toThrow(/erwartet/);
    expect(() => parseDaqBlock(new Uint8Array(4))).toThrow(/zu kurz/);
  });

  it('Messer zählt Durchsatz, Fehlendes, Verworfenes und Musterfehler', () => {
    const m = new DaqMeter(true);
    expect(m.feed(blocks[0], 0)).toEqual([]);  // ab 4000, der Messer erwartet aber 0: wartet auf die Vorgänger
    expect(m.feed(blocks[1], 10)).toEqual([]);
    expect(m.flush().map(b => b.first)).toEqual([4000, 4168]);  // Ende der Messung: 0…3999 fehlen
    expect(m.missing).toBe(4000);
    expect(m.reordered).toBe(0);
    expect(m.errors).toBe(0);
    expect(m.last).toBe(true);
    expect(m.pairs).toBe(173);
    expect(m.bytesPerSecond).toBeCloseTo((535 - 535 / 2) / 0.01, 6);
    m.feed(blocks[2], 20);     // Verlust am Gerät gemeldet, Muster passt nicht, kam nach einem späteren an
    expect(m.flush()).toEqual([]);  // liegt vor dem schon Herausgegebenen: übergangen
    expect(m.reordered).toBe(1);
    expect(m.errors).toBeGreaterThan(0);
  });

  // Testmuster-Block wie mt_daq_test_block (Kopf: u32 erstes Paar, u16 Zahl, u8 Schalter, u8 Format; je Paar 3 Byte)
  const block = (first: number, count = DAQ_BLOCK_PAIRS, flags = 0) => {
    const b = new Uint8Array(8 + 3 * count), v = new DataView(b.buffer);
    v.setUint32(0, first, true); v.setUint16(4, count, true); b[6] = flags;
    for (let i = 0; i < count; i++) {
      const a = (first + i) & 0xfff, c = 4095 - a;
      b.set([a & 0xff, (a >> 8) | ((c & 0x0f) << 4), c >> 4], 8 + 3 * i);
    }
    return b;
  };
  const n = (k: number) => k * DAQ_BLOCK_PAIRS;

  it('sortiert vertauscht ankommende Blöcke ohne Verlust (mehrere offene USB-Übertragungen)', () => {
    // Am WeAct G431 unter Chrome/Windows: das Ende paralleler transferIn kommt nicht immer der Reihe nach
    const m = new DaqMeter(true), out: number[] = [];
    for (const k of [0, 2, 1, 3, 5, 6, 4, 7]) for (const b of m.feed(block(n(k), DAQ_BLOCK_PAIRS, k === 7 ? DaqFlag.Last : 0), k)) out.push(b.first);
    expect(out).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map(n));
    expect(m.last).toBe(true);
    expect({ missing: m.missing, dropped: m.dropped, reordered: m.reordered, errors: m.errors }).toEqual({ missing: 0, dropped: 0, reordered: 2, errors: 0 });
    expect(daqLosses(m)).toBe('fehlend: 0 Wertepaare, vertauscht angekommen: 2 Blöcke');
  });

  it('gibt einen fehlenden Block erst nach dem Fenster verloren; zu spät ankommend wird er übergangen', () => {
    const m = new DaqMeter(true, 3), out: number[] = [];
    const feed = (k: number, flags = 0) => { for (const b of m.feed(block(n(k), DAQ_BLOCK_PAIRS, flags), 0)) out.push(b.first / DAQ_BLOCK_PAIRS); };
    feed(0); feed(2); feed(3); feed(4);
    expect(out).toEqual([0]);            // wartet noch auf 1
    feed(5);                             // mehr als 3 warten: 1 gilt als verloren
    expect(out).toEqual([0, 2, 3, 4, 5]);
    expect(m.missing).toBe(DAQ_BLOCK_PAIRS);
    feed(1);                             // kommt doch noch: zu spät, nicht doppelt
    feed(9, DaqFlag.Lost);               // das Gerät hat 6…8 verworfen und meldet es
    expect(m.flush().map(b => b.first)).toEqual([n(9)]);
    expect(out).toEqual([0, 2, 3, 4, 5]);
    expect({ missing: m.missing, dropped: m.dropped }).toEqual({ missing: 4 * DAQ_BLOCK_PAIRS, dropped: 1 });
    expect(daqLosses(m)).toBe(`fehlend: ${4 * DAQ_BLOCK_PAIRS} Wertepaare (Gerät hat 1× verworfen), vertauscht angekommen: 1 Blöcke`);
  });

  it('Messen: genau Rate · Dauer Wertepaare, im Strom wie im Block; das Gerät kürzt den letzten Block', () => {
    expect(daqPairs(false, 10000, 1)).toBe(10000);   // früher Strom ohne Grenze: je nach Zeitpunkt 10080 oder 10248
    expect(daqPairs(false, 250000, 10)).toBe(2500000);
    expect(daqPairs(true, 10000, 1)).toBe(2688);
    expect(daqPairs(true, 1, 0.1)).toBe(1);
    // Strom mit Grenze 10000: 59 volle Blöcke und ein letzter mit 88 Paaren, Schalter „letzter“
    const block = (first: number, count: number, flags: number) => {
      const b = new Uint8Array(8 + 3 * count), v = new DataView(b.buffer);
      v.setUint32(0, first, true); v.setUint16(4, count, true); b[6] = flags;
      return b;
    };
    const meter = new DaqMeter(false);
    for (let k = 0; k < 59; k++) meter.feed(block(k * DAQ_BLOCK_PAIRS, DAQ_BLOCK_PAIRS, 0), k);
    meter.feed(block(59 * DAQ_BLOCK_PAIRS, 10000 - 59 * DAQ_BLOCK_PAIRS, DaqFlag.Last), 60);
    meter.flush();
    expect([meter.pairs, meter.last, meter.missing]).toEqual([10000, true, 0]);
  });

  it('Kennwerte je Eingang über mehrere Blöcke (Messen im Gerätemonitor)', () => {
    const stats = new DaqStats();
    expect(stats.channel(0)).toEqual({ n: 0, min: 0, max: 0, mean: 0 });
    stats.add({ first: 0, count: 2, flags: 0, format: 0, in1: Uint16Array.from([100, 300]), in2: Uint16Array.from([4095, 0]) });
    stats.add({ first: 2, count: 1, flags: 0, format: 0, in1: Uint16Array.from([200]), in2: Uint16Array.from([2048]) });
    expect(stats.channel(0)).toEqual({ n: 3, min: 100, max: 300, mean: 200 });
    expect(stats.channel(1)).toEqual({ n: 3, min: 0, max: 4095, mean: (4095 + 2048) / 3 });
    expect(daqVolts(4095)).toBeCloseTo(3.3, 6);
    expect(daqVolts(0)).toBe(0);
  });
});
