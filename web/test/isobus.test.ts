// Modus ISOBUS (can/isobus.ts, hw/diag/ddop.ts, ETP in hw/diag/j1939.ts) an der virtuellen Feldspritze
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanFrame } from '../src/hw/can';
import { CanHub, VirtualCanBus } from '../src/hw/can-hub';
import { busPort, type DiagPort } from '../src/hw/diag/port';
import { describeJ1939, J1939Monitor, J1939Node, PGN, type J1939Message } from '../src/hw/diag/j1939';
import { encodeDdop, parseDdop, type DdopObject } from '../src/hw/diag/ddop';
import { display, displayText, encodeFaults, nameText, parseFaults, parseProcessData, processData } from '../src/can/isobus';
import { sectionAt, sectionSetpoints } from '../src/can/isobus-sections';
import { sprayerDdop, VirtualSprayer } from '../src/can/isobus-virtual';
import { CanSession } from '../src/can/session';
import { NEW_ISOBUS, NEW_MEASUREMENT, parseMeasurement, type Measurement } from '../src/can/measurement';
import table from '../src/can/diag-tables/isobus.json';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);
async function done<T>(p: Promise<T>, ms = 20_000): Promise<T> {
  let open = true;
  const q = p.finally(() => { open = false; }); q.catch(() => {});
  for (let t = 0; open && t < ms; t += 10) await run(10);
  return q;
}
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i * 7 & 255);

async function setup(opts: { sprayer?: boolean; change?: (m: Measurement) => void } = {}) {
  const s = new CanSession(new CanHub(20000)), m = structuredClone(NEW_MEASUREMENT), logs: string[] = [];
  s.onLog = t => logs.push(t);
  if (opts.sprayer !== false) m.steuergeraete = [{ art: 'j1939', kanal: 'virtuell0' }];
  opts.change?.(m);
  await s.apply(m, async () => ''); await s.startMeasurement();
  const sent = () => Array.from({ length: s.hub.ring.size }, (_, i) => s.hub.ring.get(i)).filter(f => f.tx);
  return { s, m, logs, sent, net: s.isobus, dev: [...s.ecus.values()][0] as unknown as VirtualSprayer, bus: s.virtualBus() };
}

describe('erweitertes Transportprotokoll', () => {
  const pair = async (wrap: (p: DiagPort) => DiagPort = p => p) => {
    const bus = new VirtualCanBus(), all: CanFrame[] = [], got: J1939Message[] = [];
    bus.attach({ receive: f => all.push(f) });
    const a = new J1939Node(wrap(busPort(bus)), { name: { identity: 1 }, address: 0x80 }), b = new J1939Node(busPort(bus), { name: { identity: 2 }, address: 0x90 });
    b.onMessage = m => got.push(m);
    a.start(); b.start(); await run(300);
    return { a, b, all, got };
  };
  it.each([1786, 5000])('überträgt %i Byte, auch mitgehört', async n => {
    const { a, all, got } = await pair();
    await done(a.send(0xcb00, bytes(n), 0x90));
    expect(got.map(m => m.data)).toEqual([bytes(n)]);
    const mon = new J1939Monitor();
    expect(all.map(f => mon.feed(f)).find(m => m?.long)?.data).toEqual(bytes(n));
    expect(all.some(f => describeJ1939(f).includes('16 Pakete ab 17'))).toBe(true);
    await expect(a.send(0xcb00, bytes(n))).rejects.toThrow('höchstens 1785 Byte');
  });
  it('verlorenes Paket bricht ab, fehlende Gegenstelle auch', async () => {
    let k = 0;
    const { a, got } = await pair(p => ({ ...p, send: f => (f.id >>> 16 & 255) === 0xc7 && ++k === 20 ? undefined : p.send(f) }));
    await expect(done(a.send(0xcb00, bytes(2000), 0x90))).rejects.toThrow('falsche Folgenummer');
    expect(got).toEqual([]);
    await expect(done(a.send(0xcb00, bytes(2000), 0x91))).rejects.toThrow('antwortet nicht');
  });
});

describe('Gerätebeschreibung', () => {
  it('liest Objekte und rechnet Werte um', () => {
    const p = parseDdop(sprayerDdop()), boom = p.elements[1], rate = p.values(boom)[1];
    expect([p.device!.name, p.elements.map(e => e.name)]).toEqual(['MatPerfekt Spritze', ['Spritze', 'Gestänge', 'Behälter', ...[1, 2, 3, 4, 5, 6].map(i => `Abschnitt ${i}`)]]);
    expect(displayText(p, rate, 2_000_000)).toBe('200,0 l/ha');
    expect(encodeDdop([...p.objects.values()])).toEqual(sprayerDdop());
    const plain = { kind: 'DPD', id: 9, ddi: 1, properties: 0, trigger: 0, name: '', presentation: 0xffff } as const;
    expect(display(p, plain, 250)).toEqual({ value: 2.5, unit: 'mm³/m²', decimals: 2 });
  });
  it('Version 4: erweiterte Strukturkennung hinter dem Gerät', () => {
    const d = sprayerDdop(), at = new TextDecoder('latin1').decode(d).indexOf('DET');
    expect(parseDdop(Uint8Array.of(...d.subarray(0, at), 2, 65, 66, ...d.subarray(at))).objects.size).toBe(29);
    expect(parseDdop(Uint8Array.of(...d.subarray(0, at), 0, ...d.subarray(at))).objects.size).toBe(29);
  });
  it('meldet kaputte Beschreibungen', () => {
    const d = sprayerDdop();
    expect(() => parseDdop(d.subarray(0, d.length - 3))).toThrow('endet mitten');
    expect(() => parseDdop(Uint8Array.of(...d, 88, 88, 88, 1, 0))).toThrow('unbekanntes Objekt');
    expect(() => parseDdop(new Uint8Array(0))).toThrow('ohne Gerät');
    const twice: DdopObject = { kind: 'DVP', id: 20, offset: 0, scale: 1, decimals: 0, unit: '' };
    expect(() => parseDdop(Uint8Array.of(...d, ...encodeDdop([twice])))).toThrow('doppelt');
  });
});

describe('Zerlegen', () => {
  it('Fehler, Prozessdaten, NAME, Tabelle', () => {
    const f = [{ spn: 520192, fmi: 3, count: 1 }, { spn: 100, fmi: 1, count: 126 }];
    expect(parseFaults(encodeFaults(f))).toEqual(f);
    expect(parseFaults(encodeFaults([]))).toEqual([]);
    expect(parseProcessData(processData(3, 0x123, 0x4567, -5))).toEqual({ cmd: 3, element: 0x123, ddi: 0x4567, value: -5 });
    const n = { identity: 1, manufacturer: 0, ecuInstance: 0, functionInstance: 0, function: 130, deviceClass: 0, deviceClassInstance: 0, industryGroup: 2, arbitrary: true };
    expect([nameText(n), nameText({ ...n, function: 128, deviceClass: 6 }), nameText({ ...n, industryGroup: 1 })]).toEqual(['Task Controller', 'Pflanzenschutzspritze, Mengenregelung', 'Funktion 130']);
    expect(table.zeilen.every(z => z.quelle in table.quellen)).toBe(true);
  });
});

describe('Modus ISOBUS an der virtuellen Feldspritze', () => {
  it('teilnehmen: Teilnehmer mit Software und Produkt, aktive Fehler', async () => {
    const { net } = await setup();
    net.join(); await run(2500);
    expect(net.node!.state).toBe('aktiv');
    expect(net.members.get(0x80)).toMatchObject({ software: 'MatPerfekt virtuell', product: 'SPR-1, MatPerfekt, Feldspritze 24 m', self: false });
    expect(net.members.get(0xf7)).toMatchObject({ self: true });
    expect(net.members.get(0x80)!.active!.map(f => f.spn)).toEqual([520192, 520193]);
  });
  it('Fehler lesen und löschen', async () => {
    const { net } = await setup();
    net.join(); await run(500);
    await done(net.readFaults(0x80));
    expect(net.members.get(0x80)!.former).toEqual([{ spn: 520194, fmi: 13, count: 5 }]);
    await done(net.clearFaults(0x80, 'aktive'));
    expect(net.members.get(0x80)).toMatchObject({ active: [], former: [{ spn: 520194 }] });
    await done(net.clearFaults(0x80, 'frühere'));
    expect(net.members.get(0x80)!.former).toEqual([]);
  });
  it('Task Controller: Gerät meldet sich an, Werte kommen, Sollwert wird gesetzt', async () => {
    const { net, dev, logs } = await setup();
    net.join(); await run(300);
    await done(net.startTc()); await run(1500);
    const c = net.clients.get(0x80)!;
    expect([c.state, c.version, dev.connected]).toEqual(['aktiv', 3, true]);
    expect(c.values.get('2|72')).toBe(1_800_000);
    const v = net.prepareValue(0x80, 1, 1, 150);
    expect(v.text).toBe('Sollmenge: 200,0 l/ha → 150,0 l/ha');
    expect(dev.values.get('1|1')).toBe(2_000_000);
    await done(net.writeValue(v));
    expect(dev.values.get('1|1')).toBe(1_500_000);
    expect(() => net.prepareValue(0x80, 1, 2, 1)).toThrow('nicht einstellbar');
    expect(() => net.prepareValue(0x80, 1, 1, 1e9)).toThrow('außerhalb');
    await expect(done(net.writeValue(net.prepareValue(0x80, 1, 1, 900)))).rejects.toThrow('statt 9000000');
    await run(10000);
    expect(c.state).toBe('aktiv');
    dev.stop(); await run(9000);
    expect(c.state).toBe('abgemeldet');
    expect(logs.join()).toContain('meldet sich nicht mehr');
  });
  it('Version 4: Sollwert mit Bestätigung, Ablehnung mit Grund; große Beschreibung über ETP', async () => {
    const { net, bus } = await setup({ sprayer: false });
    const more: DdopObject[] = Array.from({ length: 150 }, (_, i) => ({ kind: 'DVP', id: 1000 + i, offset: 0, scale: 1, decimals: 0, unit: 'x' }));
    const dev = new VirtualSprayer(bus, undefined, 4, Uint8Array.of(...sprayerDdop(), ...encodeDdop(more)));
    dev.start(); net.join(); await run(300);
    await done(net.startTc()); await run(2000);
    expect(net.clients.get(0x80)).toMatchObject({ state: 'aktiv', version: 4 });
    expect(net.clients.get(0x80)!.pool!.length).toBeGreaterThan(1785);
    await done(net.writeValue(net.prepareValue(0x80, 1, 1, 180)));
    expect(dev.values.get('1|1')).toBe(1_800_000);
    await expect(done(net.writeValue(net.prepareValue(0x80, 1, 1, 900)))).rejects.toThrow('lehnt den Sollwert ab: Wert außerhalb des Bereichs');
    dev.stop();
  });
  it('Teilbreiten: erst Automatik, dann einzeln und alle; nur die gewählten ändern sich', async () => {
    const { net, dev, logs, sent } = await setup();
    net.join(); await run(300); await done(net.startTc()); await run(1500);
    const boom = () => net.booms(0x80)[0], states = () => boom().sections.map(s => s.state);
    expect(boom()).toMatchObject({ element: 1, name: 'Gestänge', auto: false, autoSettable: true, switchable: true });
    expect(boom().sections.map(s => [s.nr, s.name, s.width])).toEqual([1, 2, 3, 4, 5, 6].map(i => [i, `Abschnitt ${i}`, 4000]));
    expect(states()).toEqual([1, 1, 1, 1, 1, 1]);
    const before = sent().length;
    expect(() => net.prepareSections(0x80, 1, [3], false)).toThrow('steht auf Hand');
    expect(() => net.prepareSections(0x80, 2, [1], false)).toThrow('keine Abschnitte');
    expect(() => net.prepareValue(0x80, 1, 290, 0)).toThrow('einzeln schalten');
    const auto = net.prepareValue(0x80, 1, 160, 1);
    expect(auto.text).toBe('Abschnittssteuerung: Hand → Automatik');
    expect(sent().length).toBe(before);
    await done(net.writeValue(auto));
    expect(dev.auto).toBe(true);
    expect(() => net.prepareSections(0x80, 1, [7], false)).toThrow('Abschnitt 7 gibt es nicht (1 … 6)');
    const v = net.prepareSections(0x80, 1, [3], false);
    expect(v.text).toBe('Abschnitt 3: an → aus');
    expect(dev.wanted[2]).toBe(true);
    await done(net.writeSections(v));
    expect(states()).toEqual([1, 1, 0, 1, 1, 1]);
    await done(net.writeSections(net.prepareSections(0x80, 1, [6], false)));
    expect(dev.wanted).toEqual([true, true, false, true, true, false]);
    await done(net.writeSections(net.prepareSections(0x80, 1, [], true)));
    expect(dev.wanted.every(Boolean)).toBe(true);
    // Hauptschalter aus: Sollwert kommt an, das Gerät bleibt aber zu
    dev.master = false; await run(1500);
    expect(states()).toEqual([0, 0, 0, 0, 0, 0]);
    await expect(done(net.writeSections(net.prepareSections(0x80, 1, [1], true)))).rejects.toThrow('Abschnitt 1 meldet „aus“. Ist der Hauptschalter');
    expect(dev.wanted.every(Boolean)).toBe(true);
    expect(logs.join()).toContain('Abschnitte an 80h geschaltet');
    // Gerät neu angemeldet: ein altes „Ja“ gilt nicht mehr; ohne Task Controller geht die Spritze auf Hand
    dev.master = true; await run(1500);
    const old = net.prepareSections(0x80, 1, [1], false);
    net.stopTc(); await run(9000);
    expect(dev.auto).toBe(false);
    await done(net.startTc()); await run(2000);
    await expect(done(net.writeSections(old))).rejects.toThrow('neu angemeldet');
  });
  it('Teilbreiten rechnen: über 16 Abschnitte, oberstes Bit, Fehler und fehlende', () => {
    const b = { element: 1, name: 'x', autoSettable: true, switchable: true, sections: Array.from({ length: 18 }, (_, i) => ({ nr: i + 1, name: '', state: i === 4 ? 2 : i === 17 ? 0 : 1 })) };
    const { words } = sectionSetpoints(b, undefined, [16], false);
    expect(words.map(w => w.ddi)).toEqual([290, 291]);
    expect(Array.from({ length: 16 }, (_, i) => sectionAt(words[0].raw, i))).toEqual([1, 1, 1, 1, 3, ...Array(10).fill(1), 0]);
    expect(Array.from({ length: 16 }, (_, i) => sectionAt(words[1].raw, i))).toEqual([1, 0, ...Array(14).fill(3)]);
    expect(parseProcessData(processData(3, 1, 291, words[1].raw)).value).toBe(words[1].raw);
    expect(words[1].raw).toBeLessThan(0);
    expect(sectionSetpoints(b, [...Array(17).fill(0), 1], [1], true).states).toEqual([1, ...Array(16).fill(0), 1]);
  });
  it('kaputte Beschreibung wird abgelehnt', async () => {
    const { net, bus, logs } = await setup({ sprayer: false });
    const dev = new VirtualSprayer(bus, undefined, 3, sprayerDdop().subarray(0, 100));
    dev.start(); net.join(); await run(300);
    await done(net.startTc()); await run(2000);
    expect([dev.connected, net.clients.get(0x80)!.state]).toEqual([false, 'meldet sich']);
    expect(logs.join()).toContain('endet mitten');
    dev.stop();
  });
  it('nur ein Task Controller am Bus', async () => {
    const { net, bus, logs } = await setup({ sprayer: false });
    const other = new J1939Node(busPort(bus), { name: { identity: 9, function: 130, industryGroup: 2, arbitrary: true }, address: 0xf0 });
    const status = () => other.send(PGN.processData, [0xfe, 255, 255, 255, 0, 0, 0, 255], 255, 3);
    other.start(); net.join(); await run(300);
    const p = net.startTc(), q = expect(p).rejects.toThrow('schon ein Task Controller (F0h)');
    await run(1000); await status(); await run(5000); await q;
    expect(net.tcOn).toBe(false);
    await run(7000); await done(net.startTc());
    expect(net.tcOn).toBe(true);
    await status();
    expect(net.tcOn).toBe(false);
    expect(logs.join()).toContain('der eigene ist aus');
    other.stop();
  });
  it('Maschinendaten, nur mithören, Ende mit der Messung', async () => {
    const { s, net, bus, sent } = await setup({ sprayer: false });
    const t = new J1939Node(busPort(bus), { name: { identity: 3 }, address: 0x10 });
    t.start(); net.join(); await run(300);
    await t.send(PGN.wheelSpeed, [0xc4, 0x09, 0, 0, 0, 0, 0, 0]); await t.send(PGN.groundSpeed, [0xff, 0xff, 0, 0, 0, 0, 0, 0]);
    expect(net.machine.rad).toBeCloseTo(9, 6);
    expect(net.machine.boden).toBeUndefined();
    await done(net.startTc());
    s.stopMeasurement(); const n = sent().length; await run(10000);
    expect([net.node, net.tcOn, sent().length]).toEqual([undefined, false, n]);
    expect(() => net.join()).toThrow('Erst die Messung starten');
    t.stop();
    const quiet = await setup({ change: m => { m.kanaele[0].nurMithoeren = true; } });
    quiet.net.join(); await run(1000);
    expect([quiet.net.node, quiet.sent().length]).toEqual([undefined, 0]);
    expect(quiet.logs.join()).toContain('hört nur mit');
  });
  it('Abschnitt isobus wird geprüft', () => {
    const { m, errors } = parseMeasurement(JSON.stringify({ isobus: { adresse: 300, zyklusMs: 1, kanal: 2 } }));
    expect(errors.length).toBe(3);
    expect(m.isobus).toEqual(NEW_ISOBUS);
  });
});
