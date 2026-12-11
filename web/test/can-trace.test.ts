// App „CAN-Analyse“ ohne Oberfläche: Dokument CAN-Messung (can/measurement.ts), Trace je Kennung und fortlaufend,
// Filter, Zeitdarstellung (can/trace.ts) und die laufende Messung am Hub mit virtuellen Kanälen (can/session.ts).
import { describe, expect, it } from 'vitest';
import { freeChannelName, measurementText, NEW_MEASUREMENT, parseMeasurement } from '../src/can/measurement';
import { AggregatedTrace, candumpText, changedBytes, dataText, idText, parseFilterText, RollingTrace, timeText, TraceDbc, traceFilter } from '../src/can/trace';
import { CanSession } from '../src/can/session';
import { CanHub, CanRing, VirtualCanAdapter } from '../src/hw/can-hub';
import type { CanFrame } from '../src/hw/can';
import { parseFrameText } from '../src/ui/can-trace';

const bytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16));
const F = (t: number, id: number, data = '', more: Partial<CanFrame> = {}): CanFrame => ({ t, id, ext: id > 0x7ff, data: bytes(data), ch: 'can0', ...more });

const DBC = `BO_ 256 Motor: 8 Motor
 SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
BO_ 512 Sollwert: 8 Anzeige
 SG_ Drehzahl_Soll : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Motor
`;

describe('Dokument CAN-Messung', () => {
  it('neue Messung, Rundlauf und fehlende Angaben', () => {
    const { m, errors } = parseMeasurement(measurementText(NEW_MEASUREMENT));
    expect(errors).toEqual([]);
    expect(m).toEqual(NEW_MEASUREMENT);
    const leer = parseMeasurement('{}');
    expect(leer.errors).toEqual([]);
    expect(leer.m.kanaele.map(c => c.name)).toEqual(['virtuell0']);
    expect(freeChannelName(m, 'virtuell')).toBe('virtuell1');
  });
  it('meldet Fehler und behält unbekannte Felder', () => {
    const { m, errors } = parseMeasurement(JSON.stringify({
      format: 'x', puffer: 5, trace: { modus: 'quer' }, spaeter: { a: 1 },
      kanaele: [{ name: 'can0', adapter: 'gs_usb' }, { name: 'can0', adapter: 'slcan' }, { name: '1x', adapter: 'virtuell' }, { name: 'pcan', adapter: 'pcan' }],
    }));
    expect(errors).toEqual([
      'format: „x“ unbekannt, erwartet „matperfekt-can/1“', 'trace.modus: „quer“ (kennung oder fortlaufend)', 'puffer: ganze Zahl von 100 bis 2 000 000',
      'kanaele[1].name: „can0“ doppelt', 'kanaele[2].name: „1x“ (Buchstaben, Ziffern, _ und -)', 'kanaele[3].adapter: „pcan“ (virtuell, gs_usb oder slcan)']);
    expect(m.kanaele).toHaveLength(1);
    expect(m.kanaele[0]).toMatchObject({ name: 'can0', adapter: 'gs_usb', bitrate: 500000, dbc: [] });
    expect(m.spaeter).toEqual({ a: 1 });
    expect(parseMeasurement('{').errors[0]).toMatch(/^kein gültiges JSON/);
  });
});

describe('Filter im Trace', () => {
  const nameOf = (f: CanFrame) => (f.id === 0x100 ? 'Motor' : f.id === 0x200 ? 'Sollwert' : '');
  const pass = (text: string, frames: CanFrame[], more = {}) => frames.filter(traceFilter({ text, kanal: '', richtung: 'alle', ...more }, nameOf).test).map(f => f.id);
  const all = [F(0, 0x100), F(0, 0x123), F(0, 0x200, '', { tx: true }), F(0, 0x18DAF110, '', { ch: 'can1' })];
  it('Kennung, Bereich, Maske, Name, Ausschluss', () => {
    expect(pass('', all)).toEqual([0x100, 0x123, 0x200, 0x18DAF110]);
    expect(pass('123', all)).toEqual([0x123]);
    expect(pass('0x200', all)).toEqual([0x200]);
    expect(pass('100-1FF', all)).toEqual([0x100, 0x123]);
    expect(pass('18DA00F1/1FFF00FF', [F(0, 0x18DA10F1), F(0, 0x18DB33F1)])).toEqual([0x18DA10F1]);
    expect(pass('motor, 123', all)).toEqual([0x100, 0x123]);
    expect(pass('!Sollwert', all)).toEqual([0x100, 0x123, 0x18DAF110]);
    expect(pass('=Dead', [F(0, 0xDEAD)])).toEqual([]);   // „=“: Name statt Kennung
    expect(parseFilterText('1FF-100').error).toMatch(/Anfang größer/);
  });
  it('Kanal und Richtung', () => {
    expect(pass('', all, { kanal: 'can1' })).toEqual([0x18DAF110]);
    expect(pass('', all, { richtung: 'tx' })).toEqual([0x200]);
    expect(pass('', all, { richtung: 'rx' })).toEqual([0x100, 0x123, 0x18DAF110]);
  });
});

describe('Darstellung', () => {
  it('Zeit, Daten, Kennung, geänderte Bytes', () => {
    expect(timeText('absolut', 12.5, 10)).toBe('12.500000');
    expect(timeText('relativ', 12.5, 10)).toBe('2.500000');
    expect(timeText('delta', 12.5, 10, 12.49)).toBe('10.0 ms');
    expect(timeText('delta', 12.5, 10)).toBe('–');
    expect(dataText(F(0, 1, 'DEADBEEF'))).toBe('DE AD BE EF');
    expect(dataText(F(0, 1, '', { rtr: true }))).toBe('Anfrage (RTR)');
    expect(dataText(F(0, 1, '00'.repeat(12), { fd: true, brs: true }))).toMatch(/\(FD, BRS\)$/);
    expect(idText({ id: 0x12, ext: false })).toBe('012');
    expect(idText({ id: 0x12, ext: true })).toBe('00000012');
    expect(changedBytes(bytes('0102'), bytes('0103'))).toEqual([false, true]);
    expect(changedBytes(bytes('0102'))).toEqual([true, true]);
    expect(changedBytes(bytes('0102'), bytes('01'))).toEqual([true, true]);
  });
  it('DBC je Kanal: Name und Klartext', () => {
    const d = new TraceDbc();
    expect(d.set('can0', DBC)).toBe(2);
    expect(d.name(F(0, 0x100))).toBe('Motor');
    expect(d.name({ ...F(0, 0x100), ch: 'can1' })).toBe('');
    expect(d.meaning(F(0, 0x100, 'A00F000000000000'))).toContain('Drehzahl');
    d.set('', DBC);                      // für alle Kanäle
    expect(d.name({ ...F(0, 0x200), ch: 'can1' })).toBe('Sollwert');
  });
});

describe('Trace je Kennung', () => {
  it('eine Zeile je Kanal und Kennung, Abstand, vorige Daten', () => {
    const t = new AggregatedTrace();
    t.add(F(0, 0x200, '01')); t.add(F(0.01, 0x100, '0102')); t.add(F(0.02, 0x100, '0103'));
    t.add({ ...F(0.03, 0x100, '09'), ch: 'can1' }); t.add(F(0.04, 0x18DAF110, '', {}));
    const rows = t.rows();
    expect(rows.map(r => `${r.ch} ${idText(r)} ${r.count}`)).toEqual(['can0 100 2', 'can0 200 1', 'can0 18DAF110 1', 'can1 100 1']);
    expect(rows[0].period).toBeCloseTo(10);
    expect([...rows[0].prev!]).toEqual([1, 2]);
    expect(t.rows(f => f.id === 0x200).length).toBe(1);
  });
});

describe('Trace fortlaufend über dem Ringpuffer', () => {
  it('nimmt neue dazu, wirft herausgefallene weg, Abstand zur vorigen gleichen Kennung', () => {
    const ring = new CanRing(4), r = new RollingTrace(ring);
    for (let i = 0; i < 3; i++) ring.push(F(i, 0x100 + (i % 2)));
    expect(r.update()).toBe(true);
    expect(r.length).toBe(3);
    expect(r.at(2).prevT).toBe(0);          // 0x100 bei t = 0 und t = 2
    expect(r.update()).toBe(false);
    for (let i = 3; i < 6; i++) ring.push(F(i, 0x100 + (i % 2)));
    r.update();
    expect(r.length).toBe(4);
    expect(r.slice(0, 10).map(x => x.f.t)).toEqual([2, 3, 4, 5]);
    r.setFilter(f => f.id === 0x101);
    expect(r.slice(0, 10).map(x => x.f.t)).toEqual([3, 5]);
    ring.clear(); ring.push(F(9, 0x101));
    r.update();
    expect(r.slice(0, 10).map(x => x.f.t)).toEqual([9]);
  });
  it('Mitschnitt als candump-Log mit Kanalnamen', () => {
    const ring = new CanRing(10);
    ring.push(F(1.5, 0x100, 'DEAD')); ring.push({ ...F(2, 0x7FF, ''), ch: 'virtuell0' });
    expect(candumpText(ring)).toBe('(1.500000) can0 100#DEAD\n(2.000000) virtuell0 7FF#\n');
    expect(candumpText(ring, f => f.id === 1)).toBe('');
  });
});

describe('Laufende Messung mit virtuellen Kanälen', () => {
  it('legt Kanäle an, startet, sendet, filtert, schließt', async () => {
    let now = 0;
    const hub = new CanHub(1000), s = new CanSession(hub, () => now), logs: string[] = [];
    s.onLog = t => logs.push(t);
    const { m } = parseMeasurement(JSON.stringify({
      puffer: 500, filter: { text: '!7FF' },
      kanaele: [{ name: 'virtuell0', adapter: 'virtuell', dbc: ['motor.dbc'] }, { name: 'virtuell1', adapter: 'virtuell' }, { name: 'can0', adapter: 'gs_usb' }],
    }));
    await s.apply(m, async p => { if (p === 'motor.dbc') return DBC; throw new Error('fehlt'); });
    expect(hub.ring.capacity).toBe(500);
    expect(hub.channels.map(c => c.name)).toEqual(['virtuell0', 'virtuell1']);
    expect(s.state('can0')).toBe('nicht verbunden');
    await s.startMeasurement();
    expect(logs.at(-1)).toBe('Nicht verbunden: can0 (Adapter verbinden)');
    expect(s.state('virtuell0')).toBe('läuft');
    now = 1000;
    await s.send(parseFrameText('100#A00F'));             // ohne Kanal: der erste der Messung
    await s.send({ ...parseFrameText('7FF#'), ch: 'virtuell1' });
    // je Botschaft Echo am Absender und Empfang am anderen Kanal
    expect(s.trace.rows().map(r => `${r.ch} ${idText(r)} ${r.tx ? 'TX' : 'RX'}`)).toEqual(['virtuell0 100 TX', 'virtuell0 7FF RX', 'virtuell1 100 RX', 'virtuell1 7FF TX']);
    expect(s.trace.rows(s.filter).length).toBe(2);         // !7FF
    expect(s.dbc.name(s.trace.rows()[0].last)).toBe('Motor');
    s.rolling.update();
    expect(s.rolling.length).toBe(2);
    expect(s.start).toBe(1);
    // nur mithören sperrt das Senden
    m.kanaele[1].nurMithoeren = true;
    s.stopMeasurement();
    await s.startMeasurement();
    await expect(s.send({ ...parseFrameText('1#'), ch: 'virtuell1' })).rejects.toThrow(/hört nur mit/);
    // echten Adapter verbinden: hier ein virtueller als Nachbildung
    await s.connect('can0', async () => new VirtualCanAdapter());
    expect(s.state('can0')).toBe('läuft');
    await expect(s.connect('canX', async () => new VirtualCanAdapter())).rejects.toThrow(/steht nicht in der Messung/);
    s.clear();
    expect(s.trace.rows()).toEqual([]);
    expect(hub.ring.size).toBe(0);
    s.close();
    expect(hub.channels.map(c => c.name)).toEqual(['can0']);
  });
});
