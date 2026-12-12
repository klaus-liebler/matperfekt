// Diagnoseschicht (hw/diag, can/diag-*): ISO-TP, J1939 mit Transportprotokoll und Adressvergabe, virtuelle Steuergeräte
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanFrame } from '../src/hw/can';
import { CanHub, VirtualCanBus } from '../src/hw/can-hub';
import { busPort, channelPort, type DiagPort } from '../src/hw/diag/port';
import { describeIsoTp, IsoTpLink, IsoTpMonitor, parseIsoTp, stMinMs } from '../src/hw/diag/isotp';
import { buildId, decodeName, describeJ1939, encodeName, J1939Monitor, J1939Node, nameBytes, nameFromBytes, parseId, PGN, type J1939Message } from '../src/hw/diag/j1939';
import { dtcBytes, ObdEcu } from '../src/can/diag-virtual';
import { encodeFaults } from '../src/can/isobus';
import { VirtualSprayer } from '../src/can/isobus-virtual';
import { CanSession } from '../src/can/session';
import { NEW_MEASUREMENT, parseMeasurement } from '../src/can/measurement';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i * 7 & 255);
const log = (bus: VirtualCanBus) => { const all: CanFrame[] = []; bus.attach({ receive: f => all.push(f) }); return all; };
/** Port, der einzelne gesendete Botschaften verschluckt */
const lossy = (p: DiagPort, drop: (d: Uint8Array) => boolean): DiagPort => ({ ...p, send: f => drop(f.data) ? undefined : p.send(f) });

describe('ISO-TP', () => {
  const pair = (opt = {}, wrap: (p: DiagPort) => DiagPort = p => p) => {
    const bus = new VirtualCanBus(() => Date.now()), seen = log(bus), got: Uint8Array[] = [], errors: string[] = [];
    const a = new IsoTpLink(wrap(busPort(bus)), { txId: 0x7e0, rxId: 0x7e8 }), b = new IsoTpLink(busPort(bus), { txId: 0x7e8, rxId: 0x7e0, ...opt });
    b.onMessage = d => got.push(d); b.onError = e => errors.push(e.message);
    return { a, b, seen, got, errors };
  };
  it('zerlegt Rahmen und beschreibt sie', () => {
    expect(parseIsoTp(Uint8Array.of(2, 1, 0x0c, 0x55))).toEqual({ kind: 'single', data: Uint8Array.of(1, 0x0c) });
    expect(parseIsoTp(Uint8Array.of(0, 1))).toBeUndefined();
    expect(parseIsoTp(Uint8Array.of(0x50))).toBeUndefined();
    expect(describeIsoTp(Uint8Array.of(0x10, 20, 0, 0, 0, 0, 0, 0))).toBe('Anfang einer langen Botschaft, 20 Byte');
    expect(describeIsoTp(Uint8Array.of(0x30, 0, 10))).toBe('Flusssteuerung: weiter, Block ohne Grenze, Abstand 10 ms');
    expect([0, 127, 0x80, 0xf1, 0xf9, 0xff].map(stMinMs)).toEqual([0, 127, 127, 1, 1, 127]);
  });
  it.each([1, 7, 8, 13, 14, 200, 4095])('überträgt %i Byte', async n => {
    const { a, got, seen } = pair({ blockSize: 8 });
    const monitor = new IsoTpMonitor(), p = a.send(bytes(n));
    await vi.runAllTimersAsync(); await p;
    expect(got).toEqual([bytes(n)]);
    expect(seen.map(f => monitor.feed(f)).filter(Boolean)).toEqual([bytes(n)]);
  });
  it('hält den Mindestabstand ein und fragt nach jedem Block', async () => {
    const { a, seen } = pair({ blockSize: 2, stMin: 10 });
    const p = a.send(bytes(40)); // Anfang 6 Byte, 5 Fortsetzungen
    await vi.runAllTimersAsync(); await p;
    expect(seen.filter(f => f.id === 0x7e8).length).toBe(3);
    const t = seen.filter(f => f.data[0] >> 4 === 2).map(f => f.t * 1000);
    for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(9.9);
  });
  it('meldet fehlende Flusssteuerung, Überlauf, verlorene und ausbleibende Fortsetzung', async () => {
    const alone = new IsoTpLink(busPort(new VirtualCanBus()), { txId: 1, rxId: 2 });
    const e1 = expect(alone.send(bytes(20))).rejects.toThrow('keine Flusssteuerung');
    await vi.runAllTimersAsync(); await e1;
    await expect(pair({ maxLength: 100 }).a.send(bytes(101))).rejects.toThrow('Überlauf');
    const lost = pair({}, p => lossy(p, d => d[0] === 0x22));
    await lost.a.send(bytes(40));
    expect(lost.errors).toEqual(['ISO-TP: Folgenummer 3 statt 2']);
    const end = pair({}, p => lossy(p, d => d[0] === 0x25));
    await end.a.send(bytes(40));
    await vi.runAllTimersAsync();
    expect(end.errors[0]).toContain('Fortsetzung fehlt nach 34 von 40 Byte');
    expect([lost.got, end.got]).toEqual([[], []]);
  });
  it('an einem Kanal „nur mithören“ scheitert das Senden', async () => {
    const hub = new CanHub(100), s = new CanSession(hub), m = structuredClone(NEW_MEASUREMENT);
    m.kanaele[0].nurMithoeren = true;
    await s.apply(m, async () => '');
    const l = new IsoTpLink(channelPort(hub, 'virtuell0'), { txId: 1, rxId: 2 });
    await expect(l.send(bytes(3))).rejects.toThrow('hört nur mit');
    await expect(l.send(bytes(30))).rejects.toThrow('hört nur mit');
  });
});

describe('virtueller Bus', () => {
  it('Antwort während der Zustellung: alle sehen Anfrage vor Antwort', () => {
    const bus = new VirtualCanBus(), first = log(bus), answerer = { receive: (f: CanFrame) => { if (f.id === 1) bus.transmit(answerer, { id: 2, ext: false, data: bytes(0) }); } };
    bus.attach(answerer);
    const last = log(bus);
    bus.transmit(undefined, { id: 1, ext: false, data: bytes(0) });
    expect([first.map(f => f.id), last.map(f => f.id)]).toEqual([[1, 2], [1, 2]]);
  });
});

describe('J1939', () => {
  const node = (bus: VirtualCanBus, identity: number, address = 0x80, arbitrary = true) => {
    const n = new J1939Node(busPort(bus), { name: { identity, industryGroup: 2, arbitrary }, address }), got: J1939Message[] = [];
    n.onMessage = m => got.push(m); n.start();
    return { n, got };
  };
  it('zerlegt und baut Kennungen', () => {
    expect(parseId(0x0cf00401)).toEqual({ priority: 3, pgn: 0xf004, source: 1, dest: 255 });
    expect(parseId(0x18ea80f9)).toEqual({ priority: 6, pgn: 0xea00, source: 0xf9, dest: 0x80 });
    for (const id of [0x0cf00401, 0x18ea80f9, 0x19f80500]) expect(buildId(parseId(id))).toBe(id);
  });
  it('NAME: 64 Bit hin und zurück', () => {
    const n = { identity: 0x1abcde, manufacturer: 1234, ecuInstance: 5, functionInstance: 17, function: 130, deviceClass: 99, deviceClassInstance: 9, industryGroup: 2, arbitrary: true };
    expect(decodeName(nameFromBytes(nameBytes(encodeName(n))))).toEqual(n);
    expect(() => encodeName({ function: 256 })).toThrow('function');
  });
  it('Adressvergabe: kleinerer NAME behält, der andere weicht aus oder bleibt ohne Adresse', async () => {
    const bus = new VirtualCanBus(), a = node(bus, 10), b = node(bus, 5, 0x80, false), c = node(bus, 99, 0x80, false);
    expect(a.n.state).toBe('beansprucht');
    await vi.advanceTimersByTimeAsync(300);
    expect([a.n.address, b.n.address, c.n.address]).toEqual([0x81, 0x80, 0xfe]);
    expect([a.n.state, b.n.state, c.n.state]).toEqual(['aktiv', 'aktiv', 'ohne Adresse']);
    expect([...a.n.members]).toEqual([[0x80, b.n.name]]);
    expect([...b.n.members]).toEqual([[0x81, a.n.name]]);
    await expect(c.n.send(0xff00, [1])).rejects.toThrow('keine gültige Adresse');
  });
  it('lange Botschaften: Rundruf und mit Verbindung, auch mitgehört', async () => {
    const bus = new VirtualCanBus(), a = node(bus, 1, 0x80), b = node(bus, 2, 0x90), c = node(bus, 3, 0xa0), all = log(bus);
    await vi.advanceTimersByTimeAsync(300);
    const p = a.n.send(0xfeca, bytes(30));
    await vi.advanceTimersByTimeAsync(1000); await p;
    await a.n.send(0xef00, bytes(1785), 0x90);
    expect(b.got.map(m => [m.pgn, m.data.length])).toEqual([[0xfeca, 30], [0xef00, 1785]]);
    expect(b.got[1].data).toEqual(bytes(1785));
    expect(c.got.map(m => m.pgn)).toEqual([0xfeca]);
    const mon = new J1939Monitor();
    expect(all.map(f => mon.feed(f)).filter(m => m?.long).map(m => m!.data.length)).toEqual([30, 1785]);
  });
  it('Gegenstelle fehlt, verliert ein Paket oder kennt die Anfrage nicht', async () => {
    const bus = new VirtualCanBus(), a = node(bus, 1, 0x80), b = node(bus, 2, 0x90), all = log(bus);
    await vi.advanceTimersByTimeAsync(300);
    const gone = expect(a.n.send(0xef00, bytes(20), 0x55)).rejects.toThrow('55h antwortet nicht');
    await vi.advanceTimersByTimeAsync(1300); await gone;
    const l = new J1939Node(lossy(busPort(bus), d => d[0] === 2 && d.length === 8 && d[1] === bytes(9)[7]), { name: { identity: 4 }, address: 0x20 });
    l.start(); await vi.advanceTimersByTimeAsync(300);
    await expect(l.send(0xef00, bytes(30), 0x90)).rejects.toThrow('falsche Folgenummer');
    expect(b.got).toEqual([]);
    await a.n.request(0xfeda, 0x90);
    expect(describeJ1939(all.at(-1)!)).toContain('Bestätigung');
  });
  it('beschreibt Botschaften', () => {
    const d = (id: number, ...data: number[]) => describeJ1939({ t: 0, id, ext: true, data: Uint8Array.from(data) });
    expect(d(0x18eafff9, 0xca, 0xfe, 0)).toBe('EA00h Anfrage, F9h → alle: FECAh DM1 aktive Fehler');
    expect(d(0x1cecff80, 32, 30, 0, 5, 255, 0xca, 0xfe, 0)).toBe('EC00h TP Verwaltung, 80h → alle: Rundruf, 30 Byte in 5 Paketen (FECAh DM1 aktive Fehler)');
  });
});

describe('virtuelle Steuergeräte', () => {
  it('OBD-2: Drehzahl, VIN über mehrere Botschaften, Fehlerspeicher, unbekannter Dienst', async () => {
    const bus = new VirtualCanBus(), ecu = new ObdEcu(bus); ecu.start();
    const got: number[][] = [], t = new IsoTpLink(busPort(bus), { txId: 0x7e0, rxId: 0x7e8 });
    t.onMessage = d => got.push([...d]);
    const ask = async (...q: number[]) => { await t.send(Uint8Array.from(q)); await vi.advanceTimersByTimeAsync(5); return got.at(-1)!; };
    expect(await ask(1, 0x0c)).toEqual([0x41, 0x0c, 850 * 4 >> 8, 850 * 4 & 255]);
    expect(await ask(1, 0)).toEqual([0x41, 0, 0x98, 0x18, 0x80, 0]);
    expect(String.fromCharCode(...(await ask(9, 2)).slice(3))).toBe(ecu.vin);
    expect(await ask(3)).toEqual([0x43, 1, 3, 1]);
    expect(await ask(0x23, 0xf1, 0x90)).toEqual([0x7f, 0x23, 0x11]);
    expect(await ask(0x22, 0xf1, 0x90)).toEqual([0x62, 0xf1, 0x90, ...new TextEncoder().encode(ecu.vin)]);
    await ask(4);
    expect(await ask(3)).toEqual([0x43, 0]);
    expect(dtcBytes('U0100')).toEqual([0xc1, 0]);
    expect(() => dtcBytes('X')).toThrow('Kein Fehlercode');
    const n = got.length; ecu.stop(); await t.send(Uint8Array.of(1, 0x0c)); expect(got.length).toBe(n);
  });
  it('J1939: DM1 jede Sekunde, Softwarekennung auf Anfrage', async () => {
    const bus = new VirtualCanBus(), dev = new VirtualSprayer(bus), got: J1939Message[] = [];
    const t = new J1939Node(busPort(bus), { name: { identity: 7 }, address: 0xf9 }); t.onMessage = m => got.push(m);
    t.start(); dev.start();
    await vi.advanceTimersByTimeAsync(2500);
    expect(got.filter(m => m.pgn === PGN.dm1).map(m => m.data)).toEqual([encodeFaults(dev.faults), encodeFaults(dev.faults)]);
    expect([...t.members.keys()]).toEqual([0x80]);
    await t.request(PGN.softwareId, 0x80); await vi.advanceTimersByTimeAsync(10);
    expect(new TextDecoder().decode(got.at(-1)!.data.slice(1))).toBe('MatPerfekt virtuell*');
    expect([...encodeFaults([])]).toEqual([0, 255, 0, 0, 0, 0, 255, 255]);
  });
  it('in der Messung: starten und enden mit ihr, Trace deutet und setzt zusammen', async () => {
    const s = new CanSession(new CanHub(1000)), m = structuredClone(NEW_MEASUREMENT);
    m.steuergeraete = [{ art: 'obd', kanal: 'virtuell0' }]; m.trace.protokoll = 'isotp';
    await s.apply(m, async () => ''); await s.startMeasurement();
    const t = new IsoTpLink(channelPort(s.hub, 'virtuell0'), { txId: 0x7e0, rxId: 0x7e8 });
    await t.send(Uint8Array.of(9, 2)); await vi.advanceTimersByTimeAsync(50);
    expect(s.diag.long.map(l => [l.from, l.data.length])).toEqual([['7E8h', 20]]);
    expect(s.diag.describe(s.hub.ring.get(0))).toBe('Anfrage 09 Fahrzeugdaten');
    m.steuergeraete = []; await s.apply(m, async () => '');
    expect(s.ecus.size).toBe(0);
    m.steuergeraete = [{ art: 'j1939', kanal: 'virtuell0' }]; m.trace.protokoll = 'j1939'; await s.apply(m, async () => '');
    expect(s.diag.long).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.diag.long[0]).toMatchObject({ from: '80h', title: 'FECAh DM1 aktive Fehler' });
    s.stopMeasurement();
    expect(s.ecus.size).toBe(0);
  });
  it('echter Kanal: Steuergerät läuft nicht; falsche Angaben werden gemeldet', async () => {
    const s = new CanSession(new CanHub(100)), m = structuredClone(NEW_MEASUREMENT), logs: string[] = [];
    s.onLog = t => logs.push(t);
    m.kanaele[0] = { ...m.kanaele[0], name: 'can0', adapter: 'slcan' }; m.steuergeraete = [{ art: 'obd', kanal: 'can0' }];
    await s.apply(m, async () => ''); await s.startMeasurement();
    expect(s.ecus.size).toBe(0);
    expect(logs.join()).toContain('nur an einem virtuellen Kanal');
    const r = parseMeasurement(JSON.stringify({ trace: { protokoll: 'x' }, steuergeraete: [{ art: 'y', kanal: 'a' }, null] }));
    expect(r.errors.length).toBe(3);
    expect(r.m.trace.protokoll).toBe('ohne');
  });
});
