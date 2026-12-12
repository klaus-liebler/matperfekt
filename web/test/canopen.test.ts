import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanFrame } from '../src/hw/can';
import { VirtualCanBus } from '../src/hw/can-hub';
import { classify, cob, dataType, decodeValue, describeFrame, emcyFrame, emcyText, encodeValue, errorRegisterText, nmtFrame, parseEmcy, stateName, syncFrame } from '../src/can/canopen/protocol';
import { abortText, crc16, SdoClient, SdoError, SdoServer, type SdoDictionary } from '../src/can/canopen/sdo';
import { cloneOd, EdsError, odNumber, odVar, parseEds, parseIni, parseNumber, setOdValue, valueText, writeDcf } from '../src/can/canopen/eds';
import { decodePdo, encodePdo, getBits, pdoByCobId, pdoConfigs, setBits } from '../src/can/canopen/pdo';
import { sdoDictionary, VirtualCanopenNode } from '../src/can/canopen/node';
import { CanopenMaster, type CanPort } from '../src/can/canopen/master';
import { FCU_BITRATE, FCU_NODE_ID, fcuDictionary, FcuNode } from '../src/can/canopen/fcu';

const f = (id: number, data: number[], extra: Partial<CanFrame> = {}): CanFrame => ({ t: 0, id, ext: false, data: Uint8Array.from(data), ...extra });

/** Port an einem virtuellen Bus (wie ein zweiter Teilnehmer) */
function busPort(bus: VirtualCanBus) {
  const cbs = new Set<(f: CanFrame) => void>(), sent: CanFrame[] = [], seen: CanFrame[] = [];
  const me = { receive: (fr: CanFrame) => { seen.push(fr); cbs.forEach(cb => cb(fr)); } };
  bus.attach(me);
  const port: CanPort = { send: fr => { sent.push({ ...fr, t: 0 } as CanFrame); bus.transmit(me, fr); }, subscribe: cb => { cbs.add(cb); return () => cbs.delete(cb); } };
  return { port, sent, seen };
}

describe('CANopen: Kennungen, NMT, EMCY, Datentypen', () => {
  it('ordnet Kennungen der vorbelegten Zuordnung zu', () => {
    expect(classify(0)).toEqual({ kind: 'nmt' });
    expect(classify(0x80)).toEqual({ kind: 'sync' });
    expect(classify(0x81 + 0x1f)).toEqual({ kind: 'emcy', node: 0x20 });
    expect(classify(0x1a0)).toEqual({ kind: 'tpdo', node: 0x20, pdo: 1 });
    expect(classify(0x4a0)).toEqual({ kind: 'tpdo', node: 0x20, pdo: 4 });
    expect(classify(0x220)).toEqual({ kind: 'rpdo', node: 0x20, pdo: 1 });
    expect(classify(0x5a0)).toEqual({ kind: 'sdo-tx', node: 0x20 });
    expect(classify(0x620)).toEqual({ kind: 'sdo-rx', node: 0x20 });
    expect(classify(0x720)).toEqual({ kind: 'heartbeat', node: 0x20 });
    expect(classify(0x7e5)).toEqual({ kind: 'lss' });
    expect(classify(0x720, true)).toEqual({ kind: 'other' });
    expect([cob.tpdo(5, 2), cob.rpdo(5, 4), cob.sdoTx(5), cob.sdoRx(5), cob.heartbeat(5), cob.emcy(5)]).toEqual([0x285, 0x505, 0x585, 0x605, 0x705, 0x85]);
  });
  it('baut NMT und SYNC und beschreibt sie', () => {
    expect(Array.from(nmtFrame('start', 0x20).data)).toEqual([1, 0x20]);
    expect(describeFrame({ ...nmtFrame('resetNode'), t: 0 })).toBe('NMT Reset Knoten → alle');
    expect(syncFrame().data.length).toBe(0);
    expect(describeFrame({ ...syncFrame(3), t: 0 })).toBe('SYNC 3');
    expect(stateName(0x85)).toBe('Operational');
    expect(describeFrame(f(0x720, [0]))).toBe('Boot-up Knoten 32');
    expect(describeFrame(f(0x720, [0x7f]))).toBe('Heartbeat Knoten 32: Pre-Operational');
  });
  it('zerlegt EMCY mit Klartext', () => {
    const e = parseEmcy({ ...emcyFrame(0x20, 0x8130, 0x11), t: 1 }, 0x20);
    expect(e.code).toBe(0x8130);
    expect(e.text).toBe('Life Guard oder Heartbeat ausgefallen');
    expect(errorRegisterText(0x11)).toBe('allgemein, Kommunikation');
    expect(emcyText(0x4210)).toBe('Gerätetemperatur');
    expect(emcyText(0x5123)).toBe('Hardware des Geräts');
    expect(describeFrame({ ...emcyFrame(0x20, 0x3210, 0x05), t: 0 })).toBe('EMCY Knoten 32: 3210h Spannung im Gerät, Register allgemein, Spannung');
  });
  it('wandelt Werte little-endian, auch vorzeichenbehaftet und 64 Bit', () => {
    const i16 = dataType(0x03)!, u32 = dataType(0x07)!, u64 = dataType(0x1b)!, r32 = dataType(0x08)!, vs = dataType(0x09)!;
    expect(Array.from(encodeValue(i16, -2))).toEqual([0xfe, 0xff]);
    expect(decodeValue(i16, Uint8Array.of(0xfe, 0xff))).toBe(-2);
    expect(decodeValue(u32, Uint8Array.of(0x55, 0x43, 0x46, 0))).toBe(0x464355);
    expect(decodeValue(u64, encodeValue(u64, 2n ** 63n))).toBe(2n ** 63n);
    expect(decodeValue(r32, encodeValue(r32, 1.5))).toBe(1.5);
    expect(decodeValue(vs, encodeValue(vs, 'FCU'))).toBe('FCU');
    expect(() => encodeValue(dataType(0x05)!, 256)).toThrow(RangeError);
  });
});

describe('SDO', () => {
  /** Client und Server direkt verbunden */
  function pair(entries: Record<string, Uint8Array>, ro: string[] = []) {
    const dict: SdoDictionary = {
      read: (i, s) => { const v = entries[`${i}:${s}`]; if (!v) throw 0x06020000; return v; },
      write: (i, s, d) => { if (ro.includes(`${i}:${s}`)) throw 0x06010002; entries[`${i}:${s}`] = d; },
    };
    let toClient: (d: Uint8Array) => void = () => {};
    const server = new SdoServer(dict, d => toClient(d));
    const client = new SdoClient({ send: d => server.receive(d), onReceive: cb => { toClient = cb; return () => {}; } });
    return { client, server, entries };
  }
  const text = (s: string) => new TextEncoder().encode(s);

  it('liest und schreibt beschleunigt', async () => {
    const { client, entries } = pair({ [`${0x1017}:0`]: Uint8Array.of(0xe8, 0x03) });
    expect(Array.from(await client.upload(0x1017, 0))).toEqual([0xe8, 0x03]);
    await client.download(0x1017, 0, Uint8Array.of(0xf4, 0x01));
    expect(Array.from(entries[`${0x1017}:0`])).toEqual([0xf4, 0x01]);
  });
  it('liest und schreibt segmentiert', async () => {
    const { client, entries } = pair({ [`${0x1008}:0`]: text('Factory Control Unit') });
    expect(new TextDecoder().decode(await client.upload(0x1008, 0))).toBe('Factory Control Unit');
    await client.download(0x2000, 0, text('ein längerer Text über mehrere Segmente'));
    expect(new TextDecoder().decode(entries[`${0x2000}:0`])).toBe('ein längerer Text über mehrere Segmente');
  });
  it('überträgt im Block mit CRC', async () => {
    const big = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 0xff);
    const { client, entries } = pair({ [`${0x2001}:0`]: big });
    client.blockSize = 16;
    expect(Array.from(await client.upload(0x2001, 0, 'block'))).toEqual(Array.from(big));
    await client.download(0x2002, 0, big, 'block');
    expect(Array.from(entries[`${0x2002}:0`])).toEqual(Array.from(big));
    expect(crc16(text('123456789'))).toBe(0x31c3);
  });
  it('meldet Abbrüche mit Klartext', async () => {
    const { client } = pair({ [`${0x1000}:0`]: new Uint8Array(4) }, [`${0x1000}:0`]);
    const e = await client.download(0x1000, 0, new Uint8Array(4)).catch(x => x as SdoError);
    expect(e).toBeInstanceOf(SdoError);
    expect((e as SdoError).code).toBe(0x06010002);
    expect(abortText(0x06010002)).toBe('Objekt kann nur gelesen werden');
    const e2 = await client.upload(0x1234, 0).catch(x => x as SdoError);
    expect((e2 as SdoError).message).toContain('Objekt gibt es nicht');
  });
  it('bricht nach der Wartezeit ab', async () => {
    vi.useFakeTimers();
    try {
      const sent: Uint8Array[] = [];
      const client = new SdoClient({ send: d => { sent.push(d); }, onReceive: () => () => {} });
      const p = client.upload(0x1000, 0).catch(x => x as SdoError);
      await vi.advanceTimersByTimeAsync(1001);
      expect(((await p) as SdoError).code).toBe(0x05040000);
      expect(sent.at(-1)![0]).toBe(0x80);
    } finally { vi.useRealTimers(); }
  });
});

describe('EDS und DCF', () => {
  const small = `[DeviceInfo]
VendorName=Test
ProductName=Kleiner Knoten
ProductNumber=0x10
BaudRate_250=1
BaudRate_500=1
NrOfTXPDO=1

[MandatoryObjects]
SupportedObjects=2
1=0x1000
2=0x1018

[OptionalObjects]
SupportedObjects=2
1=0x1800
2=0x1A00

[ManufacturerObjects]
SupportedObjects=1
1=0x2000

[1000]
ParameterName=Device type
ObjectType=0x7
DataType=0x0007
AccessType=ro
DefaultValue=0x191
PDOMapping=0

[1018]
ParameterName=Identity
ObjectType=0x9
SubNumber=2

[1018sub0]
ParameterName=Highest sub-index supported
ObjectType=0x7
DataType=0x0005
AccessType=ro
DefaultValue=1

[1018sub1]
ParameterName=Vendor-ID
ObjectType=0x7
DataType=0x0007
AccessType=ro
DefaultValue=0x1234

[1800]
ParameterName=TPDO communication parameter 1
ObjectType=0x9
SubNumber=3

[1800sub0]
ParameterName=Highest sub-index supported
ObjectType=0x7
DataType=0x0005
AccessType=ro
DefaultValue=2

[1800sub1]
ParameterName=COB-ID
ObjectType=0x7
DataType=0x0007
AccessType=rw
DefaultValue=$NODEID+0x180

[1800sub2]
ParameterName=Transmission type
ObjectType=0x7
DataType=0x0005
AccessType=rw
DefaultValue=1

[1A00]
ParameterName=TPDO mapping parameter 1
ObjectType=0x9
SubNumber=3

[1A00sub0]
ParameterName=Number
ObjectType=0x7
DataType=0x0005
AccessType=rw
DefaultValue=2

[1A00sub1]
ParameterName=Mapped 1
ObjectType=0x7
DataType=0x0007
AccessType=rw
DefaultValue=0x20000108

[1A00sub2]
ParameterName=Mapped 2
ObjectType=0x7
DataType=0x0007
AccessType=rw
DefaultValue=0x20000210

[2000]
ParameterName=Werte
ObjectType=0x9
SubNumber=3

[2000sub0]
ParameterName=Highest sub-index supported
ObjectType=0x7
DataType=0x0005
AccessType=ro
DefaultValue=2

[2000sub1]
ParameterName=Schalter
ObjectType=0x7
DataType=0x0005
AccessType=rw
DefaultValue=3
PDOMapping=1

[2000sub2]
ParameterName=Temperatur
ObjectType=0x7
DataType=0x0003
AccessType=rw
LowLimit=-400
HighLimit=1500
DefaultValue=-12
PDOMapping=1
`;
  it('liest Zahlen mit $NODEID', () => {
    expect(parseNumber('$NODEID+0x180', 5)).toBe(0x185);
    expect(parseNumber('0x80000000')).toBe(0x80000000);
    expect(parseNumber('010')).toBe(8);
    expect(() => parseNumber('abc')).toThrow(EdsError);
    expect(parseIni('; Kopf\n[A]\nx=1').comments).toEqual(['Kopf']);
  });
  it('liest ein Verzeichnis mit Werten und Grenzen', () => {
    const od = parseEds(small, { nodeId: 5 });
    expect(od.info.bitrates).toEqual([250, 500]);
    expect(od.info.productName).toBe('Kleiner Knoten');
    expect(od.objects.size).toBe(5);
    expect(odNumber(od, 0x1800, 1)).toBe(0x185);
    expect(odNumber(od, 0x2000, 2)).toBe(-12);
    expect(odVar(od, 0x2000, 2)!.pdo).toBe(true);
    expect(() => setOdValue(od, 0x2000, 2, 2000)).toThrow(/über der Grenze/);
    setOdValue(od, 0x2000, 2, '250');
    expect(odNumber(od, 0x2000, 2)).toBe(250);
    expect(() => parseEds('[MandatoryObjects]\nSupportedObjects=1\n1=0x1000\n')).toThrow(/\[1000\] fehlt/);
  });
  it('schreibt eine DCF, die wieder dieselben Werte liefert', () => {
    const od = parseEds(small, { nodeId: 5 });
    setOdValue(od, 0x2000, 1, 9);
    const dcf = writeDcf(od, { nodeId: 5, bitrate: 500 });
    expect(dcf).toContain('[DeviceComissioning]\nNodeID=5');
    expect(dcf).toContain('DefaultValue=$NODEID+0x180');
    const back = parseEds(dcf);
    expect(back.nodeId).toBe(5);
    expect(back.bitrate).toBe(500);
    expect(odNumber(back, 0x2000, 1)).toBe(9);
    expect(odVar(back, 0x2000, 1)!.changed).toBe(true);
    expect(odNumber(back, 0x1800, 1)).toBe(0x185);
    expect(back.info.productName).toBe('Kleiner Knoten');
  });
  it('kopiert ein Verzeichnis für eine andere Node-ID', () => {
    const od = parseEds(small, { nodeId: 5 }), c = cloneOd(od, 7);
    expect(odNumber(c, 0x1800, 1)).toBe(0x187);
    expect(odNumber(od, 0x1800, 1)).toBe(0x185);
  });
  it('liest PDOs und zerlegt Botschaften', () => {
    const od = parseEds(small, { nodeId: 5 });
    const [p] = pdoConfigs(od);
    expect(p).toMatchObject({ dir: 'tx', num: 1, cobId: 0x185, valid: true, transmission: 1, bytes: 3 });
    expect(p.map.map(e => e.name)).toEqual(['Schalter', 'Temperatur']);
    expect(Array.from(encodePdo(p))).toEqual([3, 0xf4, 0xff]);
    expect(decodePdo(p, Uint8Array.of(1, 0x10, 0)).map(v => v.text)).toEqual(['1', '16']);
    expect(pdoByCobId(od).get(0x185)).toEqual(p);
    const d = new Uint8Array(2);
    setBits(d, 3, 6, Uint8Array.of(0x2d));
    expect(Array.from(getBits(d, 3, 6))).toEqual([0x2d]);
    expect(valueText(odVar(od, 0x1800, 1)!, undefined, true)).toBe('0x00000185');
  });
});

describe('Factory Control Unit (EDS der FCU)', () => {
  it('hat Identität, Node-ID und Bitrate wie im Konzept der FCU', () => {
    const od = fcuDictionary();
    expect(FCU_NODE_ID).toBe(0x20);
    expect(FCU_BITRATE).toBe(500_000);
    expect(od.info.bitrates).toEqual([500]);
    expect(odNumber(od, 0x1000, 0)).toBe(0);
    expect(odNumber(od, 0x1018, 2)).toBe(0x464355);
    expect(odNumber(od, 0x1018, 3)).toBe(1);
    expect(decodeValue(odVar(od, 0x1008, 0)!.type, odVar(od, 0x1008, 0)!.value)).toBe('Factory Control Unit');
    expect(odNumber(od, 0x1014, 0)).toBe(0xa0);
    // Anwendungsbereich mit denselben Indizes wie bei EtherCAT
    expect(od.objects.get(0x6032)!.name).toBe('CAN-Bus (inputs)');
    expect(odVar(od, 0x6032, 5)!.name).toBe('CAN_BUS_STATE');
    expect(odVar(od, 0x7028, 1)!.access).toBe('rw');
  });
  it('hat vier gültige PDOs je Richtung, weitere ungültig, alle höchstens 8 Byte', () => {
    const all = pdoConfigs(fcuDictionary());
    const tx = all.filter(p => p.dir === 'tx'), rx = all.filter(p => p.dir === 'rx');
    expect(tx.filter(p => p.valid).map(p => p.cobId)).toEqual([0x1a0, 0x2a0, 0x3a0, 0x4a0]);
    expect(rx.filter(p => p.valid).map(p => p.cobId)).toEqual([0x220, 0x320, 0x420, 0x520]);
    expect(all.every(p => p.bytes <= 8 && p.map.every(e => e.v))).toBe(true);
    expect(tx[2].map.map(e => e.name)).toEqual(['CAN_TX_COUNT', 'CAN_RX_COUNT']);
  });
});

describe('virtueller Knoten und Master', () => {
  let bus: VirtualCanBus;
  beforeEach(() => { vi.useFakeTimers(); bus = new VirtualCanBus(() => Date.now()); });
  afterEach(() => vi.useRealTimers());

  function setup() {
    const node = new FcuNode(bus);
    const { port, seen } = busPort(bus);
    const master = new CanopenMaster(port, undefined, () => bus.time());
    master.assign(FCU_NODE_ID, cloneOd(fcuDictionary()));
    node.start();
    return { node, master, seen };
  }

  it('meldet sich mit Boot-up und Heartbeat, folgt NMT', async () => {
    const { node, master, seen } = setup();
    expect(seen[0]).toMatchObject({ id: 0x720 });
    expect(Array.from(seen[0].data)).toEqual([0]);
    expect(master.nodes.get(0x20)!.state).toBe('Pre-Operational');
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen.filter(fr => fr.id === 0x720).map(fr => fr.data[0])).toEqual([0, 0x7f]);
    await master.nmt('start', 0x20);
    expect(node.state).toBe('Operational');
    await vi.advanceTimersByTimeAsync(1000);
    expect(master.nodes.get(0x20)!.state).toBe('Operational');
    await master.nmt('stop');
    expect(node.state).toBe('Stopped');
    await master.nmt('resetNode', 0x20);
    expect(node.state).toBe('Pre-Operational');
    expect(master.nodes.get(0x20)!.bootups).toBe(2);
    node.stop(); master.dispose();
  });
  it('beantwortet SDO: segmentiert, Identität, Zugriff verweigert', async () => {
    const { node, master } = setup();
    expect(await master.readValue(0x20, 0x1008, 0)).toBe('Factory Control Unit');
    expect(await master.readValue(0x20, 0x1018, 2)).toBe(0x464355);
    expect(await master.readValue(0x20, 0x6000, 3, 'block')).toBe(0);
    const e = await master.write(0x20, 0x1018, 1, 5).catch(x => x as SdoError);
    expect((e as SdoError).code).toBe(0x06010002);
    const e2 = await master.read(0x20, 0x5fff, 0).catch(x => x as SdoError);
    expect((e2 as SdoError).code).toBe(0x06020000);
    const e3 = await master.write(0x20, 0x1017, 0, Uint8Array.of(1, 2, 3)).catch(x => x as SdoError);
    expect((e3 as SdoError).code).toBe(0x06070012);
    await master.write(0x20, 0x1017, 0, 200);
    expect(odNumber(node.od, 0x1017, 0)).toBe(200);
    node.stop(); master.dispose();
  });
  it('sendet TPDOs ereignisgesteuert, übernimmt RPDOs nur in OPERATIONAL, Ausgänge 0 beim Verlassen', async () => {
    const { node, master, seen } = setup();
    const outputs: string[] = [];
    node.onOutputs = vs => outputs.push(vs.map(v => `${v.name}=${valueText(v)}`).join(','));
    const pdos: string[] = [];
    master.onPdo = e => pdos.push(`${e.cfg.cobId.toString(16)} ${e.values.map(v => `${v.name}=${v.text}`).join(' ')}`);
    // RPDO 3 der FCU: Motor-PWM (7028h:01, :02)
    bus.transmit(undefined, { id: 0x420, ext: false, data: Uint8Array.of(0x10, 0, 0x20, 0) });
    expect(odNumber(node.od, 0x7028, 1)).toBe(0);
    await master.nmt('start', 0x20);
    bus.transmit(undefined, { id: 0x420, ext: false, data: Uint8Array.of(0x10, 0, 0x20, 0) });
    expect(odNumber(node.od, 0x7028, 1)).toBe(0x10);
    expect(odNumber(node.od, 0x7028, 2)).toBe(0x20);
    await vi.advanceTimersByTimeAsync(250);
    expect(seen.some(fr => fr.id === 0x3a0)).toBe(true);
    expect(pdos.some(p => p.startsWith('3a0 CAN_TX_COUNT='))).toBe(true);
    expect(master.nodes.get(0x20)!.pdo.get(0x2a0)!.values.find(v => v.name === 'TIMER_TICK')!.value).toBeGreaterThan(0);
    await master.nmt('preOperational', 0x20);
    expect(odNumber(node.od, 0x7028, 1)).toBe(0);
    expect(outputs.at(-1)).toContain('=0');
    node.stop(); master.dispose();
  });
  it('sendet synchrone TPDOs auf SYNC', async () => {
    const { node, master, seen } = setup();
    await master.write(0x20, 0x1800, 1, 0x800001a0);
    await master.write(0x20, 0x1800, 2, 2);
    await master.write(0x20, 0x1800, 1, 0x1a0);
    await master.nmt('start', 0x20);
    const before = seen.filter(fr => fr.id === 0x1a0).length;
    await master.sync(); await master.sync(); await master.sync(); await master.sync();
    expect(seen.filter(fr => fr.id === 0x1a0).length - before).toBe(2);
    // Abbildung eines gültigen PDO ändern: verweigert
    const e = await master.write(0x20, 0x1a00, 1, 0x60000710).catch(x => x as SdoError);
    expect((e as SdoError).code).toBe(0x06010000);
    master.startSync(10);
    await vi.advanceTimersByTimeAsync(45);
    expect(master.syncRunning).toBe(true);
    master.stopSync();
    node.stop(); master.dispose();
  });
  it('überwacht den Master-Heartbeat (1016h): EMCY 8130h, Ausgänge 0, PRE-OPERATIONAL', async () => {
    const { node, master } = setup();
    const emcy: string[] = [];
    master.onEmcy = e => emcy.push(`${e.code.toString(16)} ${e.text}`);
    await master.write(0x20, 0x1016, 1, (0x01 << 16) | 300);
    await master.nmt('start', 0x20);
    bus.transmit(undefined, { id: 0x420, ext: false, data: Uint8Array.of(5, 0, 0, 0) });
    bus.transmit(undefined, { id: 0x701, ext: false, data: Uint8Array.of(5) });
    await vi.advanceTimersByTimeAsync(200);
    bus.transmit(undefined, { id: 0x701, ext: false, data: Uint8Array.of(5) });
    await vi.advanceTimersByTimeAsync(200);
    expect(emcy).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(emcy).toEqual(['8130 Life Guard oder Heartbeat ausgefallen']);
    expect(node.state).toBe('Pre-Operational');
    expect(odNumber(node.od, 0x7028, 1)).toBe(0);
    expect(odNumber(node.od, 0x1001, 0) & 0x10).toBe(0x10);
    expect(odNumber(node.od, 0x1003, 0)).toBe(1);
    expect(odNumber(node.od, 0x1003, 1)).toBe(0x8130);
    expect(master.emcyLog[0].node).toBe(0x20);
    node.stop(); master.dispose();
  });
  it('erkennt den Ausfall eines Knotens', async () => {
    const { node, master } = setup();
    master.watch(0x20, 1500);
    await vi.advanceTimersByTimeAsync(1100);
    expect(master.nodes.get(0x20)!.timedOut).toBe(false);
    node.stop();
    await vi.advanceTimersByTimeAsync(1600);
    expect(master.nodes.get(0x20)!.timedOut).toBe(true);
    master.dispose();
  });
  it('speichert Parameter (1010h) und stellt sie nach Reset wieder her', async () => {
    const { node, master } = setup();
    await master.write(0x20, 0x1017, 0, 500);
    await master.nmt('resetNode', 0x20);
    expect(odNumber(node.od, 0x1017, 0)).toBe(1000);
    await master.write(0x20, 0x1017, 0, 500);
    const e = await master.write(0x20, 0x1010, 1, 1).catch(x => x as SdoError);
    expect((e as SdoError).code).toBe(0x08000020);
    await master.write(0x20, 0x1010, 1, 0x65766173);
    await master.nmt('resetNode', 0x20);
    expect(odNumber(node.od, 0x1017, 0)).toBe(500);
    await master.write(0x20, 0x1011, 1, 0x64616f6c);
    await master.nmt('resetNode', 0x20);
    expect(odNumber(node.od, 0x1017, 0)).toBe(1000);
    node.stop(); master.dispose();
  });
  it('beantwortet Node Guarding mit wechselndem Toggle-Bit und schweigt in STOPPED auf SDO', async () => {
    const { node, master, seen } = setup();
    bus.transmit(undefined, { id: 0x720, ext: false, rtr: true, data: new Uint8Array() });
    bus.transmit(undefined, { id: 0x720, ext: false, rtr: true, data: new Uint8Array() });
    expect(seen.filter(fr => fr.id === 0x720 && !fr.rtr).slice(-2).map(fr => fr.data[0])).toEqual([0x7f, 0xff]);
    await master.nmt('stop', 0x20);
    const p = master.read(0x20, 0x1000, 0).catch(x => x as SdoError);
    await vi.advanceTimersByTimeAsync(1001);
    expect(((await p) as SdoError).code).toBe(0x05040000);
    node.stop(); master.dispose();
  });
  it('prüft Node-ID und Längen im Wörterbuch', () => {
    expect(() => new VirtualCanopenNode(bus, fcuDictionary(), { nodeId: 0 })).toThrow(RangeError);
    const d = sdoDictionary(fcuDictionary());
    expect(() => d.read(0x6000, 9)).toThrow();
    try { d.read(0x6000, 9); } catch (c) { expect(c).toBe(0x06090011); }
    try { d.write(0x1017, 0, Uint8Array.of(1)); } catch (c) { expect(c).toBe(0x06070013); }
  });
});

describe('CANopen in der CAN-Messung', () => {
  it('liest den Abschnitt canopen mit Fehlermeldungen', async () => {
    const { parseMeasurement, CANOPEN_EXAMPLE, measurementText } = await import('../src/can/measurement');
    const ok = parseMeasurement(measurementText(CANOPEN_EXAMPLE));
    expect(ok.errors).toEqual([]);
    expect(ok.m.canopen!.knoten[0]).toMatchObject({ id: 32, eds: 'FCU', virtuell: true });
    const bad = parseMeasurement(JSON.stringify({ canopen: { syncMs: -1, knoten: [{ id: 0 }, { id: 5 }, { id: 5 }] } }));
    expect(bad.errors).toEqual(['canopen.syncMs: Zahl ≥ 0 erwartet', 'canopen.knoten[0].id: 1 … 127', 'canopen.knoten[2].id: 5 doppelt']);
    expect(bad.m.canopen!.knoten.map(k => k.id)).toEqual([5]);
    expect(parseMeasurement('{}').m.canopen).toBeUndefined();
  });
  it('baut das Netz einer Messung mit virtueller FCU auf, Trace-Spalte benennt PDOs', async () => {
    vi.useFakeTimers();
    try {
      const { CanHub } = await import('../src/hw/can-hub');
      const { CanSession } = await import('../src/can/session');
      const { CANOPEN_EXAMPLE } = await import('../src/can/measurement');
      const session = new CanSession(new CanHub(), () => Date.now());
      const logs: string[] = [];
      session.onLog = t => logs.push(t);
      await session.apply(structuredClone(CANOPEN_EXAMPLE), async () => '');
      expect(session.canopen.active).toBe(true);
      expect(session.canopen.virtualNodes.get(32)).toBeInstanceOf(FcuNode);
      await session.startMeasurement();
      const master = session.canopen.master!;
      expect(master.nodes.get(32)!.state).toBe('Pre-Operational');
      await master.nmt('start', 32);
      await vi.advanceTimersByTimeAsync(150);
      const tpdo = session.hub.ring.toArray().find(f => f.id === 0x3a0)!;
      expect(session.canopen.describe(tpdo)).toMatch(/^TPDO3 Knoten 32: CAN_TX_COUNT=\d+, CAN_RX_COUNT=\d+$/);
      expect(session.canopen.describe(session.hub.ring.toArray().find(f => f.id === 0)!)).toBe('NMT Start (Operational) → Knoten 32');
      // Änderung an anderer Stelle baut das Netz nicht neu (kein zweites Boot-up)
      await session.apply({ ...structuredClone(CANOPEN_EXAMPLE), trace: { modus: 'fortlaufend', zeit: 'relativ', geaenderteBytes: true, protokoll: 'ohne' } }, async () => '');
      expect(session.canopen.virtualNodes.get(32)!.state).toBe('Operational');
      // nur mithören: SDO-Lesen wirft
      session.hub.channel('virtuell0')!.listenOnly = true;
      await expect(master.read(32, 0x1000, 0)).rejects.toThrow(/hört nur mit/);
      session.close();
      expect(session.canopen.active).toBe(false);
      expect(logs).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it('Kanal fehlt: Netz nimmt den ersten; virtueller Knoten läuft nicht am echten Adapter', async () => {
    const { CanSession } = await import('../src/can/session');
    const { netChannel } = await import('../src/can/canopen/network');
    const { CANOPEN_EXAMPLE } = await import('../src/can/measurement');
    const { CanHub, VirtualCanAdapter } = await import('../src/hw/can-hub');
    // So bei Klaus: Beispiel fcu-netz, virtuell0 durch can0 (slcan) ersetzt, canopen.kanal steht noch auf virtuell0
    const m = structuredClone(CANOPEN_EXAMPLE);
    m.kanaele = [{ name: 'can0', adapter: 'slcan', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [] }];
    expect(netChannel(m)).toBe('can0');
    expect(netChannel({ ...m, canopen: { ...m.canopen!, kanal: 'can0' } })).toBe('can0');
    expect(netChannel({ ...m, canopen: { ...m.canopen!, kanal: '' } })).toBe('can0');
    const hub = new CanHub(), bus = new VirtualCanBus();
    hub.add('can0', new VirtualCanAdapter(bus), { bitrate: 500000 });   // steht für den echten Adapter
    const session = new CanSession(hub);
    const logs: string[] = [];
    session.onLog = t => logs.push(t);
    await session.apply(m, async () => '');
    expect(session.canopen.channel).toBe('can0');
    expect(session.canopen.virtualNodes.size).toBe(0);
    expect(session.canopen.skipped.get(32)).toMatch(/can0 ist slcan/);
    expect(logs.filter(l => l.includes('virtuell0'))).toHaveLength(1);
    await session.startMeasurement();
    // Heartbeat der echten FCU (Pre-Operational), wie im Trace bei Klaus: 720h 7F
    const fcu = new VirtualCanAdapter(bus);
    await fcu.send({ id: 0x720, ext: false, data: Uint8Array.of(0x7f) });
    expect(session.canopen.master!.nodes.get(32)!.state).toBe('Pre-Operational');
    expect(session.canopen.describe(session.hub.ring.toArray().find(f => f.id === 0x720)!)).toBe('Heartbeat Knoten 32: Pre-Operational');
    // Kanal in der Ansicht gewählt: gespeichert, keine Warnung mehr
    logs.length = 0;
    await session.apply({ ...m, canopen: { ...m.canopen!, kanal: 'can0' } }, async () => '');
    expect(logs.filter(l => l.includes('gibt es in der Messung nicht'))).toEqual([]);
    session.close();
  });
  it('Heartbeat-Flut über slcan (FCU ohne Bestätigung am Bus) meldet nicht jede Botschaft an die Oberfläche', async () => {
    const { CanSession } = await import('../src/can/session');
    const { CanHub } = await import('../src/hw/can-hub');
    const { SlcanAdapter } = await import('../src/hw/slcan');
    const { CANOPEN_EXAMPLE } = await import('../src/can/measurement');
    // Port eines slcan-Adapters, über den die FCU 10 000 Heartbeats je Sekunde schickt (in USB-Paketen zu 64 Byte)
    let push: (b: Uint8Array) => void = () => {};
    const readable = new ReadableStream<Uint8Array>({ start(c) { push = b => c.enqueue(b); } });
    const port = { open: async () => {}, close: async () => {}, readable, writable: new WritableStream<Uint8Array>(), setSignals: async () => {}, getInfo: () => ({}) };
    const a = await SlcanAdapter.connect(port, () => 0);
    const hub = new CanHub(200_000);
    hub.add('can0', a, { bitrate: 500000 });
    const m = structuredClone(CANOPEN_EXAMPLE);
    m.kanaele = [{ name: 'can0', adapter: 'slcan', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [] }];
    m.canopen!.kanal = 'can0'; m.canopen!.knoten[0].virtuell = false;
    const session = new CanSession(hub);
    await session.apply(m, async () => '');
    let changes = 0;
    session.onChange(() => changes++);
    const text = 't72017F\r'.repeat(10_000), bytes = new TextEncoder().encode(text);
    const t0 = performance.now();
    for (let i = 0; i < bytes.length; i += 64) { push(bytes.slice(i, i + 64)); await Promise.resolve(); }
    await vi.waitFor(() => expect(hub.ring.total).toBe(10_000));
    const ms = performance.now() - t0;
    expect(session.canopen.master!.nodes.get(32)!.state).toBe('Pre-Operational');
    expect(changes).toBeLessThanOrEqual(2);     // neuer Knoten bzw. Zustand, nicht 10 000-mal
    expect(ms).toBeLessThan(1000);              // eine Sekunde Flut in deutlich unter einer Sekunde verarbeitet
    session.close();
  });
  it('Beispiel fcu-netz: EDS als Projektdatei ergibt ebenfalls die virtuelle FCU', async () => {
    const fs = await import('node:fs');
    const { CanHub } = await import('../src/hw/can-hub');
    const { CanSession } = await import('../src/can/session');
    const { parseMeasurement } = await import('../src/can/measurement');
    const dir = new URL('../../examples/', import.meta.url);
    const { m, errors } = parseMeasurement(fs.readFileSync(new URL('canopen/fcu-netz.mpcan.json', dir), 'utf8'));
    expect(errors).toEqual([]);
    const session = new CanSession(new CanHub());
    await session.apply(m, async p => fs.readFileSync(new URL(p, dir), 'utf8'));
    expect(session.canopen.virtualNodes.get(32)).toBeInstanceOf(FcuNode);
    session.close();
  });
});

describe('CANopen-Blöcke in der Bibliothek', () => {
  it('zählt Ports aus der Abbildung wie der Kern und nimmt die FCU als Vorgabe', async () => {
    const { canopenMapNames } = await import('../src/engine/library');
    expect(canopenMapNames('# Kopf\n6032:01 UNSIGNED32 CAN_TX_COUNT\n\n6032:02 UNSIGNED32 CAN_RX_COUNT # Zähler\n7028:01 UNSIGNED16')).toEqual(['CAN_TX_COUNT', 'CAN_RX_COUNT', '7028:01']);
    const { CAN_BLOCKS } = await import('../src/engine/realtime');
    expect([...CAN_BLOCKS]).toContain('CanopenSdoRead');
    // Vorgabe des Empfangen-Blocks passt zur EDS der FCU (TPDO 3)
    const tpdo3 = pdoConfigs(fcuDictionary()).find(p => p.dir === 'tx' && p.num === 3)!;
    expect(tpdo3.map.map(e => `${e.index.toString(16)}:${e.sub} ${e.v!.type.name} ${e.name}`)).toEqual(['6032:1 UNSIGNED32 CAN_TX_COUNT', '6032:2 UNSIGNED32 CAN_RX_COUNT']);
    const rpdo3 = pdoConfigs(fcuDictionary()).find(p => p.dir === 'rx' && p.num === 3)!;
    expect(rpdo3.map.map(e => e.name)).toEqual(['CONVEYOR_PWM', 'COMPRESSOR_PWM']);
  });
});
