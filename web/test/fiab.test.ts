// Factory in a Box: Blöcke auf dem Registermodell der FCU (engine/fiab.ts), Protokoll gegen ein nachgebildetes Gerät, das sich wie
// factory_in_a_box/firmware_factory_control_unit/src/usb_registers.hpp verhält, und der Lauf in Echtzeit mit dem C#-Kern.
import { describe, expect, it } from 'vitest';
import { simulate } from './core';
import { deviceModel } from '../src/engine/device-model';
import { inputsOf, outputsOf as portsOut, resolve } from '../src/engine/block';
import { FIAB_ACTUATORS, FIAB_SENSORS, fiabActuator, fiabKey, fiabSetup, fiabValues, type FiabSetup } from '../src/engine/fiab';
import { byType } from '../src/engine/library';
import type { BlockInstance, Model } from '../src/engine/model';
import { newTwin, outputsOf } from '../src/engine/output-once';
import { Realtime, type Hardware } from '../src/engine/realtime';
import { firmwareProblem, FCU_FIRMWARE } from '../src/hw/firmware-check';
import { encode, FrameDecoder, type DeviceMessage } from '../src/hw/protocol';

const B = (id: string, type: string, params: BlockInstance['params'] = {}): BlockInstance => ({ id, type, x: 0, y: 0, params });
const M = (blocks: BlockInstance[], lines: [string, number, string, number][] = [], more: Partial<Model> = {}): Model =>
  ({ stopTime: 1, step: 0.01, blocks, lines: lines.map(([a, p, b, q]) => ({ from: { block: a, port: p }, to: { block: b, port: q } })), ...more });

/** Die FCU am anderen Ende des Kabels: Register, Einrichtung, sichere Werte. Die Zeit stellt der Test */
class FakeFcu {
  input = new Array<number>(600).fill(0);
  holding = new Array<number>(600).fill(0);
  /** Geschriebene Register, in der Reihenfolge */
  writes: [number, number[]][] = [];
  private ranges: { table: number; start: number; count: number }[] = [];
  private outputs: { start: number; count: number; flags: number; safe: number[]; last?: string; touched?: boolean }[] = [];
  onMessage: (m: DeviceMessage) => void = () => {};
  private decoder = new FrameDecoder();
  receive(f: Uint8Array) {
    const v = new DataView(f.buffer, f.byteOffset), type = f[1];
    expect([f[0], v.getUint16(2, true)]).toEqual([0xa5, f.length - 4]);
    let o = 4;
    const u8 = () => f[o++], u16 = () => { o += 2; return v.getUint16(o - 2, true); };
    if (type === 1) this.send(0x81, [3, 0xe8, 3, 0, 0, 0, 0, ...['FactoryControl Unit', FCU_FIRMWARE, 'fcu'].flatMap(s => [s.length, ...new TextEncoder().encode(s)])]);
    if (type === 4) this.release();
    if (type === 0x13) {
      this.release();
      expect(u16()).toBeGreaterThanOrEqual(10);
      expect(u16()).toBeGreaterThanOrEqual(100);
      this.ranges = Array.from({ length: u8() }, () => ({ table: u8(), start: u16(), count: u8() }));
      this.outputs = Array.from({ length: u8() }, () => { const start = u16(), count = u8(), flags = u8(); return { start, count, flags, safe: Array.from({ length: count }, u16) }; });
      expect(o).toBe(f.length);
      this.values();
    }
    if (type === 0x14) {
      for (const q of this.outputs) {
        const value = Array.from({ length: q.count }, u16), key = value.join();
        if (key === q.last) continue;
        q.last = key;
        if (!(q.flags & 2) || value.some(x => x)) this.put(q.start, value), q.touched = true;
      }
      expect(o).toBe(f.length);
    }
  }
  values() {
    const r = this.ranges.flatMap(q => (q.table ? this.holding : this.input).slice(q.start, q.start + q.count));
    this.send(0x8d, [0, 0, 0, 0, r.length, ...r.flatMap(x => [x & 255, x >> 8])]);
  }
  private put(start: number, value: number[]) { this.writes.push([start, value]); value.forEach((x, k) => { this.holding[start + k] = x; }); }
  private release() {
    for (const q of this.outputs.reverse()) if (q.touched && q.flags & 1) this.put(q.start, q.safe);
    this.outputs = []; this.ranges = [];
  }
  private send(type: number, p: number[]) {
    const f = new Uint8Array([0xa5, type, p.length & 255, p.length >> 8, ...p]);
    for (let i = 0; i < f.length; i += 64) this.decoder.push(f.slice(i, i + 64), m => this.onMessage(m));
  }
}
/** Was der Gerätemonitor tut (ui/monitor.ts), ohne DOM */
function connect(fcu: FakeFcu, model: Model): Hardware {
  const setup = fiabSetup(model.blocks)!, read = new Map<number, number>();
  fcu.onMessage = m => { if (m.type === 'regValues') for (const [k, v] of fiabValues(setup, m.registers)!) read.set(k, v); };
  fcu.receive(encode.regConfig(setup.ranges, setup.outputs, 10, 500));
  return { connected: true, read: k => read.get(k), write: v => fcu.receive(encode.regWrite(v)), release: () => fcu.receive(encode.stop()) };
}

describe('FiaB-Protokoll', () => {
  it('REG_CONFIG und REG_WRITE: Bytes wie im Host-Test der Firmware (usb_registers_test.cpp, MatPerfektsBytes)', () => {
    const hex = (f: Uint8Array) => [...f].map(x => x.toString(16).padStart(2, '0')).join(' ');
    expect(hex(encode.regConfig([{ table: 0, start: 240, count: 3 }, { table: 1, start: 110, count: 1 }], [{ reg: 201, count: 1, safe: [0x47e] }, { reg: 61, count: 2 }, { reg: 69, count: 1, command: true }], 10, 500)))
      .toBe('a5 13 22 00 0a 00 f4 01 02 00 f0 00 03 01 6e 00 01 03 c9 00 01 01 7e 04 3d 00 02 00 00 00 00 00 45 00 01 02 00 00');
    expect(hex(encode.regWrite([0x47f, 0xffff, 0xff00, 1]))).toBe('a5 14 08 00 7f 04 ff ff 00 ff 01 00');
  });
  it('INFO der FCU: Board und Firmware; eine zu alte Fassung wird mit dem Weg zum Flashen abgelehnt', () => {
    const fcu = new FakeFcu();
    let info: DeviceMessage | undefined;
    fcu.onMessage = m => { info = m; };
    fcu.receive(encode.hello());
    expect(info).toMatchObject({ type: 'info', info: { board: 'fcu', firmware: FCU_FIRMWARE, name: 'FactoryControl Unit' } });
    expect(firmwareProblem({ board: 'fcu', firmware: FCU_FIRMWARE })).toBeUndefined();
    expect(firmwareProblem({ board: 'fcu', firmware: '0.10.0' })).toBeUndefined();
    expect(firmwareProblem({ board: 'fcu', firmware: '0.1.9' })).toContain('FCU neu bauen und flashen (docs/fiab.md');
  });
  it('alle Blöcke zusammen bleiben in den Grenzen der Firmware (32 Bereiche, 200 Register, 32 Ausgänge, 64-Byte-Pakete)', () => {
    const s = fiabSetup([...FIAB_SENSORS, ...FIAB_ACTUATORS].map(t => B(t.type, t.type)))!;
    expect(s.ranges.length).toBeLessThanOrEqual(32);
    expect(s.ranges.reduce((n, r) => n + r.count, 0)).toBeLessThanOrEqual(200);
    expect(s.outputs.length).toBeLessThanOrEqual(32);
  });
});

describe('FiaB-Register', () => {
  const read = (type: string, set: Record<number, number>, hold: Record<number, number> = {}) => {
    const s: FiabSetup = fiabSetup([B('x', type)])!, v = fiabValues(s, s.ranges.flatMap(r => Array.from({ length: r.count }, (_, k) => (r.table ? hold : set)[r.start + k] ?? 0)))!;
    return s.keys.map(k => v.get(k.key));
  };
  it('Vorzeichen, 32 Bit (hohes Wort zuerst), Bits und Skalierung', () => {
    expect(read('FiabStepper1Ist', { 240: 0xffff, 241: 0xff00, 242: 0b101010 })).toEqual([-256, 1, 1, 1, 0]);
    expect(read('FiabVersorgung', { 110: 24012, 112: 0xfff6, 113: 1500 })).toEqual([24.012, -0.01, 1.5]);
    expect(read('FiabFuBandIst', { 303: 1, 304: 501, 308: 0xfe0c, 309: 1400, 312: 35, 313: 12 })).toEqual([-5, 1400, 0.35, 0.12, 1, 501]);
    expect(read('FiabWaegetransmitter', { 406: 1 << 8 | 1 << 11, 407: 1, 408: 2, 409: 0, 410: 250 })).toEqual([-250, 65538, 1]);
    expect(read('FiabRoArmIst', { 250: 2 }, { 110: 0xfffd })).toEqual([-3, 1, 0]);
  });
  it('Aktuatoren: Umrechnung und Grenzen', () => {
    const e = (type: string, v: number) => fiabActuator(type)!.encode(v);
    expect([e('FiabVentil1', 0.5), e('FiabVentil1', 0.4)]).toEqual([[1], [0]]);
    expect([e('FiabBand', 12.34), e('FiabBand', -1), e('FiabBand', 200)]).toEqual([[123], [0], [1000]]);
    expect([e('FiabStepper1Ziel', -2), e('FiabStepper1Ziel', 70000)]).toEqual([[0xffff, 0xfffe], [1, 4464]]);
    expect([e('FiabFuBand', 1050), e('FiabFuBand', 900), e('FiabFuBand', -100)]).toEqual([[1, 8192, 0x47f], [1, 0xc000, 0x47f], [1, 0xc000, 0x47e]]);
    expect([e('FiabRoArm', 3.2), e('FiabRoArm', -1)]).toEqual([[3], [0]]);
    for (const a of FIAB_ACTUATORS) expect([a.type, a.encode(0).length]).toEqual([a.type, a.outputs.reduce((n, o) => n + o.count, 0)]);
  });
});

describe('FiaB-Blöcke im Kern', () => {
  it('jeder Sensor: Zahl der Ausgänge, Schlüssel und Testwerte wie in Library.cs', async () => {
    for (const s of FIAB_SENSORS) {
      const bt = byType.get(s.type)!, n = portsOut(bt, resolve(bt, {})), test = s.values.map((_, k) => 10 + k);
      expect(n).toBe(s.values.length);
      const model = M([B('s', s.type, n === 1 ? { Testwert: 10 } : { Testwerte: test }), ...test.map((_, k) => B(`w${k}`, 'ToWorkspace', { Variable: `w${k}` }))], test.map((_, k) => ['s', k, `w${k}`, 0]));
      const r = simulate(model);
      expect([s.type, test.map((_, k) => r.recorded.get(`w${k}`)![0])]).toEqual([s.type, test]);
      let t = 0;
      const hw: Hardware = { connected: true, read: key => test.map((_, k) => fiabKey(s.type, k)).indexOf(key) + 100, write() {}, release() {} }, live = new Realtime(model, hw, () => t);
      t = 20; live.tick(); await live.settled;
      expect([s.type, test.map((_, k) => live.result.recorded.get(`w${k}`)!.at(-1))]).toEqual([s.type, test.map((_, k) => 100 + k)]);
      live.stop();
    }
  });
  it('jeder Aktuator wird aufgezeichnet, der Umrichter mit beiden Eingängen', () => {
    for (const a of FIAB_ACTUATORS) {
      const bt = byType.get(a.type)!;
      expect(inputsOf(bt, resolve(bt, {}))).toBe(a.inputs.length);
      const r = simulate(M([B('c', 'Constant', { Wert: 1 }), B('p', 'Constant', { Wert: -150 }), B('a', a.type)], [['c', 0, 'a', 0], ...(a.inputs.length > 1 ? [['p', 0, 'a', 1] as [string, number, string, number]] : [])]));
      expect([a.type, r.recorded.get('a')!.at(-1)]).toEqual([a.type, a.inputs.length > 1 ? 900 : 1]);
    }
  });
  it('laufen nicht auf einem Mikrocontroller', () => { expect(() => deviceModel(M([B('c', 'Constant'), B('a', 'FiabVentil1')], [['c', 0, 'a', 0]]))).toThrow(); });
});

describe('FiaB in Echtzeit', () => {
  it('Lichtschranke schaltet Ventil und Band; Stopp setzt die sicheren Werte', async () => {
    const fcu = new FakeFcu(), model = M([B('l', 'FiabLichtschranke1'), B('g', 'Gain', { K: 50 }), B('v', 'FiabVentil1'), B('b', 'FiabBand'), B('f', 'FiabFuKompressor'), B('m', 'FiabRoArm')],
      [['l', 0, 'v', 0], ['l', 0, 'g', 0], ['g', 0, 'b', 0], ['l', 0, 'f', 0], ['g', 0, 'f', 1], ['l', 0, 'm', 0]]);
    let t = 0;
    const live = new Realtime(model, connect(fcu, model), () => t);
    const step = async () => { fcu.values(); t += 20; live.tick(); await live.settled; };
    await step();
    expect(fcu.writes).toEqual([[20, [0]], [40, [0]], [200, [1]], [202, [0]], [201, [0x47e]]]);   // Mission 0 ist kein Auftrag
    fcu.input[180] = 1; fcu.writes = [];
    await step(); await step();
    expect(fcu.writes).toEqual([[20, [1]], [40, [500]], [202, [8192]], [201, [0x47f]], [110, [1]]]);
    live.stop();
    expect([20, 40, 200, 201, 202, 110].map(r => fcu.holding[r])).toEqual([0, 0, 1, 0x47e, 0, 1]);
  });
});

describe('FiaB-Aktuator nur einmal je Modell', () => {
  it('derselbe Aktuator, und Umrichter gegen das PWM-Register seines Motors; Sensoren beliebig oft', () => {
    const twin = (...types: string[]) => newTwin(outputsOf(M(types.map((t, i) => B(`b${i}`, t)))))?.message;
    expect(twin('FiabVentil1', 'FiabVentil1')).toBe('Modell enthält bereits eine Instanz dieses Ausgangs!');
    expect(twin('FiabBand', 'FiabFuBand')).toBeDefined();
    expect(twin('FiabKompressor', 'FiabFuKompressor')).toBeDefined();
    expect(twin('FiabVentil1', 'FiabVentil2', 'FiabKompressor', 'FiabFuBand', 'DigitalOut', 'FiabDruck', 'FiabDruck')).toBeUndefined();
    expect(newTwin(outputsOf(M(FIAB_ACTUATORS.filter(a => !/Fu/.test(a.type)).map(a => B(a.type, a.type)))))).toBeUndefined();
    const inSub = M([B('S', 'Submodel'), B('v', 'FiabVentil1')]);
    inSub.blocks[0].sub = { blocks: [B('w', 'FiabVentil1')], lines: [] };
    expect(newTwin(outputsOf(inSub), outputsOf(M([inSub.blocks[0]])))?.message).toBe('Modell enthält bereits eine Instanz dieses Ausgangs im Submodell S!');
  });
});
