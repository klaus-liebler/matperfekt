// Prüft die TypeScript-Seite gegen die echte C-Implementierung der Firmware (mit gcc kompiliert).
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { encode, FrameDecoder, type DeviceMessage } from '../src/hw/protocol';

const fw = resolve(__dirname, '../../firmware');
let exe = '';
beforeAll(() => {
  exe = join(mkdtempSync(join(tmpdir(), 'mt-')), 'harness');
  execFileSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', '-I', join(fw, 'common'),
    join(fw, 'test/host_harness.c'), join(fw, 'common/mt_protocol.c'), '-o', exe]);
});

function run(frames: Uint8Array[], ticks = 1000): DeviceMessage[] {
  const input = Buffer.concat(frames.map(f => Buffer.from(f)));
  const out: Buffer = execFileSync(exe, [String(ticks)], { input });
  const msgs: DeviceMessage[] = [];
  const dec = new FrameDecoder();
  // in kleinen Stücken dekodieren, wie bei USB-Transfers
  for (let i = 0; i < out.length; i += 13) dec.push(new Uint8Array(out.subarray(i, i + 13)), m => msgs.push(m));
  return msgs;
}

describe('Monitor & Tune Protokoll', () => {
  it('beantwortet HELLO und LIST', () => {
    const m = run([encode.hello(), encode.list()], 0);
    expect(m[0]).toEqual({ type: 'info', info: { version: 1, baseRateHz: 1000, nSignals: 4, nParams: 3, name: 'Host-Test' } });
    expect(m[1]).toEqual({ type: 'signals', signals: ['a', 'b', 'c', 'd'].map((name, id) => ({ id, name })) });
    expect(m[2].type).toBe('params');
    if (m[2].type === 'params') expect(m[2].params[1]).toEqual({ id: 1, value: 2, min: -5, max: 5, name: 'Ki' });
  });

  it('begrenzt Parameter und meldet Fehler', () => {
    const m = run([encode.setParam(0, 99), encode.setParam(1, -1.5), encode.setParam(7, 1)], 0);
    expect(m[0]).toEqual({ type: 'paramValue', id: 0, value: 10 });
    expect(m[1]).toEqual({ type: 'paramValue', id: 1, value: -1.5 });
    expect(m[2]).toMatchObject({ type: 'error', code: 3 });
  });

  it('resynchronisiert nach Müllbytes', () => {
    const m = run([new Uint8Array([1, 2, 3, 0x42]), encode.hello()], 0);
    expect(m[0].type).toBe('info');
  });

  it('streamt ausgewählte Signale lückenlos mit Dezimierung', () => {
    const dec = 5, mask = 0b1011; // Signale a, b, d
    const m = run([encode.start(dec, mask)], 1000);
    const data = m.flatMap(x => (x.type === 'data' ? [x.data] : []));
    expect(data.length).toBeGreaterThan(1);
    let expectTick = 0;
    data.forEach((d, i) => {
      expect(d.seq).toBe(i);
      expect(d.nSignals).toBe(3);
      expect(d.tick).toBe(expectTick);
      for (let j = 0; j < d.nSamples; j++) {
        const t = d.tick + j * dec;
        expect(Array.from(d.values.subarray(j * 3, j * 3 + 3))).toEqual([t * 10, t * 10 + 1, t * 10 + 3]);
      }
      expectTick += d.nSamples * dec;
      expect(4 + 8 + d.values.length * 4).toBeLessThanOrEqual(512);
    });
    expect(expectTick).toBe(1000); // 200 Samples, alle angekommen
  });

  it('lehnt leere Maske ab', () => {
    expect(run([encode.start(1, 0)], 10)[0]).toMatchObject({ type: 'error', code: 4 });
  });
});
