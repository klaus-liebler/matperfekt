// CAN: Ports der Blöcke aus dem DBC-Text, Echtzeitlauf mit einem Adapter, Treiber slcan (Web Serial) und
// gs_usb/candleLight (WebUSB) gegen nachgebildete Adapter. Die Blöcke selbst prüft CanBlockTests.cs im Kern.
import { afterEach, describe, expect, it } from 'vitest';
import './core';
import { candumpLine, frameText, onCanFrame, packFrames, setCanAdapter, unpackFrames, type CanAdapter, type CanFrame } from '../src/hw/can';
import { parseSlcan, slcanCommand, SlcanAdapter } from '../src/hw/slcan';
import { adapterName, bitTiming, decodeFrame, encodeFrame, GsUsbAdapter, GS_FRAME, type BtConst } from '../src/hw/gs-usb';
import { CAN_DBC, byType, canSignals } from '../src/engine/library';
import { describe as describeFrame, parseDbcView } from '../src/hw/dbc-view';
import { parseFrameText } from '../src/ui/can-trace';
import { AggregatedTrace, candumpText, dataText, TraceDbc } from '../src/can/trace';
import { resolve, inputsOf, outputsOf } from '../src/engine/block';
import { canChannels, Realtime } from '../src/engine/realtime';
import { CanRing, hub, VirtualCanAdapter, VirtualCanBus } from '../src/hw/can-hub';
import { VirtualCar } from '../src/can/diag-virtual';
import type { SerialPortLike } from '../src/hw/esp-flasher';
import type { Model } from '../src/engine/model';

const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
const bytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16));

describe('CAN-Blöcke: Ports aus der DBC', () => {
  it('je Signal der Botschaft ein Port, wie im Kern gezählt', () => {
    expect(canSignals(CAN_DBC, 'Motor')).toEqual(['Drehzahl', 'Temp', 'Gang']);
    expect(canSignals(CAN_DBC, 'sollwert')).toEqual(['Drehzahl_Soll']);
    expect(canSignals(CAN_DBC, '')).toEqual(['Drehzahl', 'Temp', 'Gang']);   // leer: die erste
    expect(canSignals(CAN_DBC, 'Gibtsnicht')).toEqual([]);
    const rx = byType.get('CanReceive')!, tx = byType.get('CanSend')!;
    expect(outputsOf(rx, resolve(rx, {}))).toBe(3);
    expect(outputsOf(rx, resolve(rx, { Zaehler_ausgeben: 1 }))).toBe(4);
    expect(inputsOf(tx, resolve(tx, {}))).toBe(1);
    expect(inputsOf(tx, resolve(tx, { Botschaft: 'Motor' }))).toBe(3);
    // Name und DBC gehen als Text an den Kern
    expect(resolve(tx, {}).s).toEqual({ DBC: CAN_DBC, Botschaft: 'Sollwert', Kanal: '' });
  });
  it('Botschaften wie candump und gepackt für den Kern', () => {
    const f: CanFrame = { t: 1.5, id: 0x1234567, ext: true, data: bytes('DEADBEEF') };
    expect(frameText(f)).toBe('01234567#DEADBEEF');
    expect(frameText({ id: 0x12, ext: false, data: new Uint8Array(), rtr: true })).toBe('012#R');
    expect(candumpLine(f)).toBe('(1.500000) can0 01234567#DEADBEEF');
    const back = unpackFrames(packFrames([f, { t: 2, id: 0x7ff, ext: false, data: new Uint8Array() }]));
    expect(back.map(frameText)).toEqual(['01234567#DEADBEEF', '7FF#']);
    expect(back[0].t).toBe(1.5);
    // Kanalnummer im Merker (wie CanBus.Pack): Bit 0 = 29 Bit, darüber die Nummer
    const p = packFrames([f], () => 2);
    expect(p[2]).toBe(5);
    expect(unpackFrames(p, ['', 'can1', 'virtuell0'])[0]).toMatchObject({ ext: true, ch: 'virtuell0' });
    expect(unpackFrames(packFrames([f]), ['', 'can1'])[0].ch).toBeUndefined();
  });
});

/** Nachgebildeter Adapter: merkt sich, was gesendet wird */
class FakeAdapter implements CanAdapter {
  readonly name = 'Nachbildung'; readonly kind = 'virtual' as const; open = true;
  sent: Omit<CanFrame, 't'>[] = [];
  onFrame?: (f: CanFrame) => void;
  async start() {}
  async send(f: Omit<CanFrame, 't'>) { this.sent.push(f); this.onFrame?.({ ...f, t: 0, tx: true }); }
  async close() { this.open = false; }
}

describe('CAN in Echtzeit', () => {
  afterEach(() => setCanAdapter(undefined));
  const B = (id: string, type: string, params: Record<string, string | number> = {}) => ({ id, type, x: 0, y: 0, params });
  const model: Model = {
    stopTime: 10, step: 0.01,
    blocks: [B('W', 'Constant', { Wert: 1000 }), B('TX', 'CanSend'), B('RX', 'CanReceive', { Zaehler_ausgeben: 1 }),
      B('N', 'ToWorkspace', { Variable: 'n' }), B('Z', 'ToWorkspace', { Variable: 'z' })],
    lines: [{ from: { block: 'W', port: 0 }, to: { block: 'TX', port: 0 } }, { from: { block: 'RX', port: 0 }, to: { block: 'N', port: 0 } },
      { from: { block: 'RX', port: 3 }, to: { block: 'Z', port: 0 } }],
  };
  it('bringt Botschaften vom Bus in den Lauf und sendet, was die Blöcke schicken', async () => {
    const a = new FakeAdapter();
    setCanAdapter(a);
    const seen: CanFrame[] = [];
    const off = onCanFrame(f => seen.push(f));
    let t = 0;
    const r = new Realtime(model, undefined, () => t);
    // Steuergerät „Motor“ meldet 1000 1/min, 25 °C, Gang 3
    a.onFrame!({ t: 0, id: 0x100, ext: false, data: bytes('A00F410300000000') });
    t = 100; r.tick(); await r.settled;
    expect(r.result.recorded.get('N')!.at(-1)).toBe(1000);
    expect(r.result.recorded.get('Z')!.at(-1)).toBe(1);
    // Sollwert alle 10 ms (GenMsgCycleTime): 1000 1/min = 4000 · 0,25 → A0 0F
    expect(a.sent.length).toBe(10);
    expect(frameText(a.sent[0])).toBe('200#A00F000000000000');
    // Das Echo der eigenen Botschaften geht ans Trace-Fenster, nicht zurück in den Lauf
    expect(seen.filter(f => f.tx).length).toBe(10);
    a.onFrame!({ t: 0.1, id: 0x100, ext: false, data: bytes('401F410300000000') });
    t = 200; r.tick(); await r.settled;
    expect(r.result.recorded.get('N')!.at(-1)).toBe(2000);
    expect(r.result.recorded.get('Z')!.at(-1)).toBe(2);
    r.stop(); off();
  });
  it('Parameter Kanal: jeder Block hört und sendet auf seinem Kanal im Hub', async () => {
    hub.reset();
    const bus = new VirtualCanBus(), ecu = new VirtualCanAdapter(bus), mine = new VirtualCanAdapter(bus);
    hub.add('can0', new FakeAdapter());
    hub.add('virtuell0', mine);
    const sentByEcu: CanFrame[] = [];
    ecu.onFrame = f => { if (!f.tx) sentByEcu.push(f); };
    const two: Model = { ...model, blocks: model.blocks.map(b => (b.id === 'RX' || b.id === 'TX' ? { ...b, params: { ...b.params, Kanal: 'virtuell0' } } : b)) };
    expect(canChannels(two)).toEqual(['', 'virtuell0']);
    let t = 0;
    const r = new Realtime(two, undefined, () => t);
    // Auf can0 kommt die Botschaft nicht beim Block an, auf virtuell0 schon
    hub.channel('can0')!.adapter.onFrame!({ t: 0, id: 0x100, ext: false, data: bytes('401F410300000000') });
    t = 50; r.tick(); await r.settled;
    expect(r.result.recorded.get('Z')!.at(-1)).toBe(0);
    await ecu.send({ id: 0x100, ext: false, data: bytes('A00F410300000000') });
    t = 100; r.tick(); await r.settled;
    expect(r.result.recorded.get('N')!.at(-1)).toBe(1000);
    expect(r.result.recorded.get('Z')!.at(-1)).toBe(1);
    // Gesendet wird auf virtuell0, can0 bleibt leer
    expect(sentByEcu.length).toBeGreaterThan(0);
    expect(frameText(sentByEcu[0])).toBe('200#A00F000000000000');
    expect((hub.channel('can0')!.adapter as FakeAdapter).sent.length).toBe(0);
    r.stop(); hub.reset();
  });
  it('„OBD-PID lesen“ fragt das virtuelle Fahrzeug ab', async () => {
    hub.reset();
    const bus = new VirtualCanBus(), car = new VirtualCar(bus);
    hub.add('virtuell0', new VirtualCanAdapter(bus)); car.start();
    const obd: Model = { stopTime: 10, step: 0.01,
      blocks: [B('D', 'ObdPidRead', { Periode: 0.1, Kanal: 'virtuell0' }), B('T', 'ObdPidRead', { PID: '05', Periode: 0.1, Kanal: 'virtuell0' }), B('X', 'ObdPidRead', { PID: '0B', Periode: 0.1, Kanal: 'virtuell0' }),
        ...['d', 't', 'x'].map(v => B(v, 'ToWorkspace', { Variable: v }))],
      lines: [{ from: { block: 'D', port: 0 }, to: { block: 'd', port: 0 } }, { from: { block: 'T', port: 0 }, to: { block: 't', port: 0 } }, { from: { block: 'X', port: 1 }, to: { block: 'x', port: 0 } }] };
    let t = 0;
    const r = new Realtime(obd, undefined, () => t), last = (id: string) => r.result.recorded.get(id)!.at(-1);
    const run = async (ms: number) => { for (let i = 0; i < ms; i += 20) { t += 20; r.tick(); await r.settled; await new Promise(f => setTimeout(f, 1)); } };
    await run(300);
    expect([last('d'), last('t'), last('x')]).toEqual([850, 88, 0x11]);   // 0B kennt das Fahrzeug nicht: abgelehnt
    car.engine.values.rpm = 3000; await run(300);
    expect(last('d')).toBe(3000);
    car.stop(); await run(1500);
    expect([last('d'), last('x')]).toEqual([3000, 0x11]);
    r.stop(); hub.reset();
  });
  it('ohne Adapter bleibt alles in der Simulation (Rückschleife)', async () => {
    let t = 0;
    const loop: Model = { ...model, lines: [model.lines[0], model.lines[1]],
      blocks: model.blocks.filter(b => b.id !== 'Z').map(b => (b.id === 'RX' ? { ...b, params: { Botschaft: 'Sollwert' } } : b)) };
    const r = new Realtime(loop, undefined, () => t);
    t = 100; r.tick(); await r.settled;
    expect(r.result.recorded.get('N')!.at(-1)).toBe(1000);
    r.stop();
  });
});

/** Nachgebildeter serieller Port mit slcan-Firmware */
function slcanPort(reject = '') {
  const written: string[] = [];
  let push: (b: Uint8Array) => void = () => {};
  const readable = new ReadableStream<Uint8Array>({ start(c) { push = b => c.enqueue(b); } });
  const enc = new TextEncoder();
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      const c = new TextDecoder().decode(chunk).replace('\r', '');
      written.push(c);
      if (/^[tTrRdDbB]/.test(c)) push(enc.encode('z\r'));
      else push(enc.encode(reject && c.startsWith(reject) ? '\x07' : '\r'));
    },
  });
  const port: SerialPortLike = { open: async () => {}, close: async () => {}, readable, writable, setSignals: async () => {}, getInfo: () => ({ usbVendorId: 0x16d0, usbProductId: 0x117e }) };
  return { port, written, receive: (s: string) => push(enc.encode(s)) };
}

describe('slcan (Web Serial)', () => {
  it('Befehle und Zeilen', () => {
    expect(slcanCommand({ id: 0x123, ext: false, data: bytes('DEADBEEF') })).toBe('t1234DEADBEEF');
    expect(slcanCommand({ id: 0x1abcdef, ext: true, data: bytes('01') })).toBe('T01ABCDEF101');
    expect(slcanCommand({ id: 0x7ff, ext: false, data: new Uint8Array(2), rtr: true })).toBe('r7FF2');
    expect(() => slcanCommand({ id: 1, ext: false, data: new Uint8Array(10) })).toThrow('10 Byte geht nicht');
    expect(frameText({ ...parseSlcan('t1234DEADBEEF')! })).toBe('123#DEADBEEF');
    expect(frameText({ ...parseSlcan('T01ABCDEF2BEEF1A2B')! })).toBe('01ABCDEF#BEEF');   // mit Zeitstempel dahinter
    expect(parseSlcan('r7FF2')).toMatchObject({ id: 0x7ff, rtr: true });
    expect(parseSlcan('z')).toBeUndefined();
    expect(parseSlcan('t1239')).toBeUndefined();
    expect(parseSlcan('t12380011')).toBeUndefined();
  });
  it('CAN FD: Befehle d/D/b/B mit DLC', () => {
    const d12 = Uint8Array.from({ length: 12 }, (_, i) => i);
    expect(slcanCommand({ id: 0x123, ext: false, data: d12 })).toBe('d1239000102030405060708090A0B');
    expect(slcanCommand({ id: 0x123, ext: false, data: bytes('01'), fd: true, brs: true })).toBe('b123101');
    expect(slcanCommand({ id: 0x1abcdef, ext: true, data: new Uint8Array(64), brs: true })).toMatch(/^B01ABCDEFF0{128}$/);
    expect(() => slcanCommand({ id: 1, ext: false, data: new Uint8Array(0), fd: true, rtr: true })).toThrow('RTR');
    const f = parseSlcan('b1239000102030405060708090A0B')!;
    expect(f).toMatchObject({ id: 0x123, ext: false, fd: true, brs: true });
    expect(f.data.length).toBe(12);
    expect(frameText(f)).toBe('123##1000102030405060708090A0B');
    expect(frameText(parseSlcan('D01ABCDEF2BEEF')!)).toBe('01ABCDEF##0BEEF');
    expect(parseSlcan('d123900')).toBeUndefined();   // 12 Byte angekündigt, 1 geliefert
  });
  it('öffnet mit Bitrate, empfängt, sendet mit Echo', async () => {
    const p = slcanPort(), a = await SlcanAdapter.connect(p.port, () => 0);
    const got: CanFrame[] = [];
    a.onFrame = f => got.push(f);
    await a.start(500000);
    expect(p.written).toEqual(['C', 'S6', 'O']);
    p.receive('t1002A00F\rT000003001FF\r');
    await new Promise(r => setTimeout(r, 0));
    expect(got.map(frameText)).toEqual(['100#A00F', '00000300#FF']);
    await a.send({ id: 0x200, ext: false, data: bytes('0102') });
    expect(p.written.at(-1)).toBe('t20020102');
    expect(got.at(-1)).toMatchObject({ id: 0x200, tx: true });
    await a.close();
    expect(p.written.at(-1)).toBe('C');
    expect(a.open).toBe(false);
  });
  it('nur mithören, Fehler und unbekannte Bitrate', async () => {
    const p = slcanPort(), a = await SlcanAdapter.connect(p.port, () => 0);
    await a.start(125000, true);
    expect(p.written).toEqual(['C', 'S4', 'L']);
    await expect(a.start(333000)).rejects.toThrow('kennt 333000');
    const q = slcanPort('S'), b = await SlcanAdapter.connect(q.port, () => 0);
    await expect(b.start(500000)).rejects.toThrow('lehnt „S6“ ab');
  });
  it('WeAct: nur mithören mit M1, wieder normal mit M0', async () => {
    const p = slcanPort('L'), a = await SlcanAdapter.connect(p.port, () => 0);
    await a.start(500000, true);
    expect(p.written).toEqual(['C', 'S6', 'L', 'M1', 'O']);
    p.written.length = 0;
    await a.start(500000);
    expect(p.written).toEqual(['C', 'S6', 'M0', 'O']);
    // Ohne Bus meldet WeAct jede gesendete Botschaft mit \x07: einmal je Sekunde als Fehler
    const errors: string[] = [];
    a.onError = m => errors.push(m);
    p.receive('\x07\x07\x07');
    await new Promise(r => setTimeout(r, 0));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch('Senden gescheitert');
  });
  it('CAN FD: Datenbitrate mit Y, Senden mit BRS', async () => {
    const p = slcanPort(), a = await SlcanAdapter.connect(p.port, () => 0);
    const got: CanFrame[] = [];
    a.onFrame = f => got.push(f);
    await a.start(500000, false, 2000000);
    expect(p.written).toEqual(['C', 'S6', 'Y2', 'O']);
    await a.send({ id: 0x100, ext: false, data: new Uint8Array(16) });
    expect(p.written.at(-1)).toBe('b100A' + '00'.repeat(16));
    expect(got.at(-1)).toMatchObject({ fd: true, brs: true, tx: true });
    await a.send({ id: 0x101, ext: false, data: bytes('01') });   // klassisch bleibt klassisch
    expect(p.written.at(-1)).toBe('t101101');
    await expect(a.start(500000, false, 8000000)).rejects.toThrow('Datenbitrate');
    const q = slcanPort('Y'), b = await SlcanAdapter.connect(q.port, () => 0);
    await expect(b.start(500000, false, 2000000)).rejects.toThrow('kann der Adapter FD');
  });
});

/** Nachgebildeter candleLight-Adapter (gs_usb) */
function candle(fclk: number) {
  const controls: { req: number; data: number[] }[] = [], out: Uint8Array[] = [];
  const queue: Uint8Array[] = [];
  let wake: () => void = () => {};
  const bt: number[] = [0, fclk, 1, 16, 1, 8, 4, 1, 1024, 1];
  const dev = {
    configuration: { interfaces: [{ interfaceNumber: 0, alternate: { endpoints: [{ type: 'bulk', direction: 'in', endpointNumber: 1 }, { type: 'bulk', direction: 'out', endpointNumber: 2 }] } }] },
    productName: 'canable gs_usb',
    open: async () => {}, close: async () => {}, selectConfiguration: async () => {}, claimInterface: async () => {}, releaseInterface: async () => {},
    controlTransferOut: async (s: { request: number }, d: Uint32Array) => { controls.push({ req: s.request, data: [...d] }); return { status: 'ok' }; },
    controlTransferIn: async (s: { request: number }) => ({ status: 'ok', data: s.request === 4 ? new DataView(new Uint32Array(bt).buffer) : undefined }),
    transferOut: async (_ep: number, d: Uint8Array) => {
      out.push(d);
      queue.push(d.slice()); wake();   // Echo mit derselben echo_id
      return { status: 'ok' };
    },
    transferIn: async () => {
      while (!queue.length) await new Promise<void>(r => { wake = r; });
      const d = queue.shift()!;
      return { status: 'ok', data: new DataView(d.buffer) };
    },
  };
  return { dev: dev as unknown as USBDevice, controls, out, receive: (f: Uint8Array) => { queue.push(f); wake(); } };
}

describe('gs_usb / candleLight (WebUSB)', () => {
  const F042: BtConst = { fclk: 48e6, tseg1Min: 1, tseg1Max: 16, tseg2Min: 1, tseg2Max: 8, sjwMax: 4, brpMin: 1, brpMax: 1024, brpInc: 1 };
  it('Bitzeit: Abtastpunkt bei 87,5 %', () => {
    // 48 MHz / (6 · 500 kbit/s) = 16 Zeitquanten: 1 + 13 + 2, Abtastpunkt 14/16. Mit 24 Quanten bräuchte Tseg1 20 (höchstens 16)
    expect(bitTiming(F042, 500000)).toEqual({ prop: 1, phase1: 12, phase2: 2, sjw: 2, brp: 6 });
    const t = bitTiming({ ...F042, fclk: 160e6, tseg1Max: 256, tseg2Max: 128, brpMax: 512 }, 1000000);
    expect((1 + t.prop + t.phase1) / (1 + t.prop + t.phase1 + t.phase2)).toBeCloseTo(0.875, 2);
    expect(160e6 / t.brp / (1 + t.prop + t.phase1 + t.phase2)).toBe(1e6);
    expect(() => bitTiming(F042, 33333)).toThrow('nicht genau');
  });
  it('Botschaften als gs_host_frame', () => {
    const b = encodeFrame({ id: 0x1abcdef, ext: true, data: bytes('0102') }, 7);
    expect(b.length).toBe(GS_FRAME);
    expect(hex(b)).toBe('07000000EFCDAB81020000000102000000000000');
    const d = decodeFrame(new DataView(b.buffer));
    expect(d.echo).toBe(7);
    expect(frameText(d.frame)).toBe('01ABCDEF#0102');
    expect(adapterName(48e6)).toMatch('CANable 1.0');
    expect(adapterName(160e6)).toMatch('CANable 2.0');
  });
  it('richtet ein, empfängt, sendet und erkennt das Echo', async () => {
    const c = candle(48e6), a = await GsUsbAdapter.connect(c.dev, () => 0);
    expect(a.name).toBe('CANable 1.0 (candleLight)');
    const got: CanFrame[] = [];
    a.onFrame = f => got.push(f);
    await a.start(500000);
    expect(c.controls.map(x => x.req)).toEqual([0, 2, 1, 2]);   // Format, Reset, Bitzeit, Start
    expect(c.controls[2].data).toEqual([1, 12, 2, 2, 6]);
    expect(c.controls[3].data).toEqual([1, 0]);
    const rx = encodeFrame({ id: 0x100, ext: false, data: bytes('A00F4103') }, 0xffffffff);
    c.receive(rx);
    await a.send({ id: 0x200, ext: false, data: bytes('A00F') });
    await new Promise(r => setTimeout(r, 0));
    expect(got.map(f => `${frameText(f)}${f.tx ? ' tx' : ''}`)).toEqual(['100#A00F4103', '200#A00F tx']);
    await a.close();
    expect(c.controls.at(-1)).toEqual({ req: 2, data: [0, 0] });
  });
});

describe('DBC im Trace-Fenster (wie DbcCore.cs)', () => {
  // Dieselbe DBC und dieselben von Hand nachgerechneten Vektoren wie DbcTests.cs
  const db = parseDbcView(`BU_: Motor Anzeige
BO_ 256 Motor: 8 Motor
 SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
 SG_ Temp : 16|8@1- (1,-40) [-168|87] "°C" Anzeige
 SG_ Gang : 24|4@1+ (1,0) [0|15] "" Anzeige

BO_ 512 Lenkung: 8 Motor
 SG_ Winkel : 7|16@0- (0.1,0) [-3276.8|3276.7] "°" Anzeige
 SG_ Status : 19|12@0+ (1,0) [0|4095] "" Anzeige

BO_ 2147484160 Diagnose: 8 Motor
 SG_ Seite M : 0|8@1+ (1,0) [0|255] "" Anzeige
 SG_ Spannung m0 : 8|16@1+ (0.001,0) [0|65.535] "V" Anzeige
 SG_ Strom m1 : 8|16@1- (0.01,0) [-327.68|327.67] "A" Anzeige

BO_ 768 Messwert: 8 Motor
 SG_ Wert : 0|32@1- (1,0) [0|0] "" Anzeige
VAL_ 256 Gang 0 "Leerlauf" 1 "Erster" 2 "Zweiter" 3 "Dritter" ;
SIG_VALTYPE_ 768 Wert : 1;
`);
  const d = (id: number, h: string, ext = false) => describeFrame(db, { id, ext, data: bytes(h) });
  it('Intel, Motorola, Multiplexer, Float, Wertetabelle', () => {
    expect(db.map(m => m.name)).toEqual(['Motor', 'Lenkung', 'Diagnose', 'Messwert']);
    expect(db[2]).toMatchObject({ id: 0x200, ext: true });
    expect(d(0x100, '00004B0300000000')).toBe('Motor: Drehzahl = 0 1/min, Temp = 35 °C, Gang = 3 (Dritter)');
    expect(d(0x100, 'C012780300000000')).toBe('Motor: Drehzahl = 1200 1/min, Temp = 80 °C, Gang = 3 (Dritter)');
    expect(d(0x200, 'FF850ABC00000000')).toBe('Lenkung: Winkel = -12.3 °, Status = 2748');
    expect(d(0x200, '00D430', true)).toBe('Diagnose: Seite = 0, Spannung = 12.5 V');
    expect(d(0x200, '0106FF', true)).toBe('Diagnose: Seite = 1, Strom = -2.5 A');
    expect(d(0x300, '0000C03F00000000')).toBe('Messwert: Wert = 1.5');
    expect(d(0x7ff, '01')).toBeUndefined();
  });
});

describe('CAN-Trace (App CAN-Analyse)', () => {
  it('eine Zeile je Kennung mit Abstand und Klartext, Mitschnitt wie candump', () => {
    const t = new AggregatedTrace(), dbc = new TraceDbc(), ring = new CanRing(100);
    dbc.set('', CAN_DBC);
    const add = (f: CanFrame) => { t.add(f); ring.push(f); };
    for (let k = 0; k < 5; k++) add({ t: k * 0.02, id: 0x100, ext: false, data: bytes('A00F410300000000'), ch: 'can0' });
    add({ t: 0.05, id: 0x200, ext: false, data: bytes('A00F'), tx: true, ch: 'can0' });
    add({ t: 0.06, id: 0x1abcdef, ext: true, data: bytes('01'), ch: 'can0' });
    const rows = t.rows();
    expect(rows.map(r => [frameText(r.last), r.count, r.tx])).toEqual([['100#A00F410300000000', 5, false], ['200#A00F', 1, true], ['01ABCDEF#01', 1, false]]);
    expect(rows[0].period).toBeCloseTo(20, 6);
    expect(dataText(rows[1].last)).toBe('A0 0F');
    expect(dbc.meaning(rows[0].last)).toBe('Motor: Drehzahl = 1000 1/min, Temp = 25 °C, Gang = 3 (Dritter)');
    expect(dbc.meaning(rows[2].last)).toBe('');
    expect(candumpText(ring).split('\n')[0]).toBe('(0.000000) can0 100#A00F410300000000');
    t.clear();
    expect(t.rows()).toEqual([]);
  });
  it('Eingabe zum Senden wie candump', () => {
    expect(frameText(parseFrameText('123#DEADBEEF'))).toBe('123#DEADBEEF');
    expect(parseFrameText('1ABCDEF0#01')).toMatchObject({ id: 0x1abcdef0, ext: true });
    expect(parseFrameText('7ff#R')).toMatchObject({ id: 0x7ff, rtr: true });
    expect(() => parseFrameText('800#00')).toThrow('zu groß');
    expect(() => parseFrameText('123#ABC')).toThrow('ganze Bytes');
    expect(() => parseFrameText('hallo')).toThrow('Format');
    expect(parseFrameText('123##1' + '11'.repeat(12))).toMatchObject({ fd: true, brs: true, id: 0x123 });
    expect(parseFrameText('123##0AB')).toMatchObject({ fd: true, brs: false });
    expect(frameText(parseFrameText('123##0AB'))).toBe('123##0AB');
    expect(() => parseFrameText('123##1' + '11'.repeat(10))).toThrow('10 Byte');
    expect(() => parseFrameText('123#' + '11'.repeat(9))).toThrow('höchstens 8');
  });
});

describe('Beispielmodell can-netz', () => {
  it('Steuerung, Motor und Anzeige tauschen Botschaften ohne Adapter aus', async () => {
    const { readFileSync } = await import('node:fs');
    const { parse } = await import('../src/model-io');
    const { Simulator } = await import('./core');
    const m = parse(readFileSync(new URL('../../examples/modelle/can-netz.mpm.json', import.meta.url), 'utf8')).model;
    const r = new Simulator(m).run();
    const [soll, ist] = r.scopes.get('Scope')!;
    expect(soll.at(-1)).toBe(1500);
    // PT1 mit T = 0,5 s, 3 s nach dem Sprung: 1500 · (1 − e^−6) ≈ 1496, auf 0,25 1/min gerundet, zwei Busstrecken später
    expect(ist.at(-1)).toBeGreaterThan(1490);
    expect(ist.at(-1)).toBeLessThan(1500);
    expect(ist[Math.round(0.9 / m.step)]).toBe(0);
    expect(r.recorded.get('Botschaften')!.at(-1)).toBe(200);   // alle 20 ms in 4 s
  });
});
