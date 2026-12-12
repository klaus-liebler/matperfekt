// Modus OBD-2 (can/obd.ts, can/diag-services.ts, can/diag-vehicle.ts) am virtuellen Fahrzeug
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanFrame } from '../src/hw/can';
import { CanHub, VirtualCanBus } from '../src/hw/can-hub';
import { busPort } from '../src/hw/diag/port';
import { IsoTpLink } from '../src/hw/diag/isotp';
import { describeService, DiagClient, dtcCode, dtcText, hexBytes, isReadOnly, ObdTester, parseMonitorTests, parseObdDtcs, parseUdsDtcs, PIDS, pidValue } from '../src/can/diag-services';
import { BUILTIN_VEHICLES, parseVehicle, settingBlocked } from '../src/can/diag-vehicle';
import { CanSession } from '../src/can/session';
import { NEW_MEASUREMENT, NEW_OBD, parseMeasurement, type Measurement } from '../src/can/measurement';
import type { VirtualCar } from '../src/can/diag-virtual';
import pidTable from '../src/can/diag-tables/obd-pids.json';
import monitorTable from '../src/can/diag-tables/obd-monitor.json';
import services from '../src/can/diag-tables/dienste.json';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
/** Vorgang mit weiterlaufender Uhr zu Ende bringen */
async function done<T>(p: Promise<T>, ms = 60_000): Promise<T> {
  let open = true;
  const q = p.finally(() => { open = false; }); q.catch(() => {});
  for (let t = 0; open && t < ms; t += 10) await vi.advanceTimersByTimeAsync(10);
  return q;
}
async function setup(change: (m: Measurement) => void = () => {}) {
  const s = new CanSession(new CanHub(20000)), m = structuredClone(NEW_MEASUREMENT), logs: string[] = [];
  s.onLog = t => logs.push(t);
  m.steuergeraete = [{ art: 'obd', kanal: 'virtuell0' }]; m.obd = { ...structuredClone(NEW_OBD), vorlage: 'VIRTUELL' };
  change(m);
  await s.apply(m, async () => { throw new Error('gibt es nicht'); }); await s.startMeasurement();
  const sent = () => Array.from({ length: s.hub.ring.size }, (_, i) => s.hub.ring.get(i)).filter(f => f.tx);
  return { s, m, logs, sent, car: [...s.ecus.values()][0] as VirtualCar };
}

describe('Tabellen', () => {
  it.each(pidTable.pids.map(p => [p.pid, p] as const))('PID %s: Beispielantwort', (_, p) => {
    const d = p.beispiel.daten.match(/../g)!.map(x => parseInt(x, 16));
    expect(d.length).toBe(p.bytes);
    expect(pidValue(PIDS.get(parseInt(p.pid, 16))!, d)).toBeCloseTo(p.beispiel.wert, 5);
    expect(p.quelle in pidTable.quellen).toBe(true);
  });
  it('bekannte Werte und Quellen je Zeile', () => {
    expect(pidValue(PIDS.get(0x0c)!, [0x1a, 0xf8])).toBe(1726);
    expect(pidValue(PIDS.get(0x05)!, [0])).toBe(-40);
    expect(services.zeilen.every(z => z.quelle in services.quellen)).toBe(true);
  });
  it('Fehlercodes und Trace-Text', () => {
    expect([dtcCode(3, 1), dtcCode(0xc1, 0x58), dtcText('P0301'), dtcText('U0158'), dtcText('P1234')]).toEqual(['P0301', 'U0158', 'Zündung oder Fehlzündungen', 'Netzwerk', 'Antrieb, herstellereigen']);
    const codes = (...d: number[]) => parseObdDtcs(Uint8Array.from(d), '').map(x => x.code);
    expect([codes(0x43, 0), codes(0x43, 2, 3, 1, 4, 0x20), codes(0x43, 3, 1, 0, 0)]).toEqual([[], ['P0301', 'P0420'], ['P0301']]);
    expect(parseUdsDtcs(Uint8Array.of(0x59, 2, 255, 0x90, 0, 0x11, 9))).toMatchObject([{ code: 'B1000-11', art: 'liegt an, gespeichert' }]);
    expect(describeService(Uint8Array.of(0x41, 0x0c, 0x1a, 0xf8))).toBe('Antwort 01 aktuelle Daten, PID 0C Motordrehzahl = 1726 1/min');
    expect(describeService(Uint8Array.of(0x7f, 0x22, 0x31))).toContain('abgelehnt: Kennung lesen, 31h');
  });
});

describe('Dienst 06: Antwort', () => {
  const p = (...d: number[]) => parseMonitorTests(Uint8Array.of(0x46, ...d));
  it('9 Byte je Prüfung, Skalierung, Vorzeichen, Grenzen', () => {
    expect(p(1, 7, 0x0b, 0, 120, 0, 0, 1, 44, 1, 8, 0x0b, 4, 0xb0, 2, 0x58, 4, 0x4c)).toMatchObject([
      { monitor: 'Lambdasonde Bank 1, Sensor 1', test: 'kleinste Sondenspannung', value: 0.12, min: 0, max: 0.3, unit: 'V', ok: true },
      { value: 1.2, min: 0.6, max: 1.1, ok: false }]);
    expect(p(0x21, 0x80, 0x96, 0xff, 0x9c, 0xff, 0, 0, 100)[0]).toMatchObject({ test: 'Prüfung 80h', value: -10, unit: '°C', ok: true });
    expect(p(0x21, 1, 0x16, 2, 0xbc, 0, 0, 255, 255)[0].value).toBe(30);   // 700 · 0,1 − 40
  });
  it('nicht belegte Skalierung bleibt Rohwert, unbekannter Aufbau ist ein Fehler', () => {
    expect(p(0xe1, 0x80, 0x84, 0xff, 0x38, 0xfc, 0x18, 3, 0xe8)[0]).toMatchObject({ monitor: 'Überwachung E1h', scaled: false, value: -200, min: -1000, max: 1000, ok: true });
    expect(() => p(1, 7, 0x0b, 0)).toThrow('unbekannten Aufbau');
    expect(() => p()).toThrow('unbekannten Aufbau');
  });
  it('Tabelle: Quelle je Zeile, keine Nummer doppelt', () => {
    for (const [l, k] of [[monitorTable.ueberwachungen, 'mid'], [monitorTable.pruefungen, 'tid'], [monitorTable.skalierungen, 'id']] as const) {
      expect(new Set(l.map(x => (x as Record<string, unknown>)[k])).size).toBe(l.length);
      expect(l.every(x => x.quelle in monitorTable.quellen)).toBe(true);
    }
  });
  it('Trace-Text', () => {
    expect(describeService(Uint8Array.of(0x42, 0x0c, 0, 0x1a, 0xf8))).toBe('Antwort 02 Momentaufnahme zum Fehler, PID 0C Motordrehzahl, Aufnahme 0 = 1726 1/min');
    expect(describeService(Uint8Array.of(6, 0xa2))).toBe('Anfrage 06 Ergebnisse der Überwachung, A2 Fehlzündungen Zylinder 1');
  });
});

describe('Anfrage und Antwort', () => {
  const pair = () => {
    const bus = new VirtualCanBus(), ecu = new IsoTpLink(busPort(bus), { txId: 0x7e8, rxId: 0x7e0 });
    return { ecu, bus, c: new DiagClient(busPort(bus), 0x7e0, 0x7e8) };
  };
  it('„Antwort folgt“ verlängert die Wartezeit, fremde Antworten zählen nicht', async () => {
    const { ecu, c } = pair();
    ecu.onMessage = () => { void ecu.send(Uint8Array.of(0x41, 5, 1)); void ecu.send(Uint8Array.of(0x7f, 1, 0x78)); setTimeout(() => void ecu.send(Uint8Array.of(0x41, 0x0c, 1, 2)), 3000); };
    expect([...await done(c.request([1, 0x0c]))]).toEqual([0x41, 0x0c, 1, 2]);
  });
  it('ohne Antwort, abgelehnt, nicht bestätigt', async () => {
    const { ecu, c, bus } = pair(), seen: CanFrame[] = [];
    await expect(done(c.request([1, 0]))).rejects.toThrow('Keine Antwort von 7E8h');
    ecu.onMessage = q => void ecu.send(Uint8Array.of(0x7f, q[0], 0x22));
    await expect(done(c.request([0x22, 1, 2]))).rejects.toThrow('Bedingungen nicht erfüllt');
    bus.attach({ receive: f => seen.push(f) });
    for (const q of [[4], [0x2e, 6, 0, 1], [0x31, 1], [0x27, 1], [0x10, 3], [0x10, 2], [0x11, 1], [0x14, 255, 255, 255], [0x2f, 1]]) {
      expect(isReadOnly(q)).toBe(false);
      await expect(c.request(q)).rejects.toThrow('braucht eine Bestätigung');
    }
    expect(seen).toEqual([]);
  });
  it('29 Bit: Antwort von 18DAF110h', async () => {
    const bus = new VirtualCanBus(), t = new ObdTester(busPort(bus), true), p = busPort(bus);
    p.subscribe(f => { if (f.id === 0x18db33f1 || f.id === 0x18da10f1) void p.send({ id: 0x18daf110, ext: true, data: Uint8Array.of(6, 0x41, 0, 0, 0, 0, 1, 0) }); });
    expect([...(await done(t.requestAll([1, 0]))).keys()]).toEqual([0x18daf110]);
    expect((await done(t.ecus.get(0x18daf110)!.request([1, 0]))).length).toBe(6);
    await expect(t.requestAll([4])).rejects.toThrow('nur Lesen');
  });
});

describe('Fahrzeugvorlagen', () => {
  it('mitgelieferte: lesbar; Sicherheit und SFD2 gesperrt', () => {
    const a = parseVehicle(BUILTIN_VEHICLES.ALHAMBRA.text), i = parseVehicle(BUILTIN_VEHICLES.ID7.text), v = parseVehicle(BUILTIN_VEHICLES.VIRTUELL.text);
    expect(a.ecus.filter(e => e.gesperrt).map(e => e.adresse)).toEqual(['15', '44', '13', '03', '04', '25', '53']);
    expect(a.settings.map(s => settingBlocked(a, s))).toEqual(['CAN-Kennungen des Steuergeräts unbekannt']);
    expect([a.versatz, a.nurLesen, i.nurLesen?.slice(0, 5)]).toEqual([0x6a, undefined, 'SFD2:']);
    expect(settingBlocked(v, v.settings[0])).toBeUndefined();
    expect(settingBlocked({ ...v, nurLesen: i.nurLesen }, v.settings[0])).toContain('SFD2');
  });
  it('sicherheitsrelevante Geräte sind auch ohne Vermerk gesperrt, Fehler werden genannt', () => {
    const v = (ecu: object) => parseVehicle(JSON.stringify({ format: 'matperfekt-diag/1', steuergeraete: [ecu] })).ecus[0].gesperrt;
    expect(v({ adresse: '99', name: 'Airbag hinten' })).toContain('gesperrt');
    expect(v({ adresse: '15', name: 'x' })).toContain('gesperrt');
    expect(v({ adresse: '16', name: 'Lenksäulenelektronik' })).toBeUndefined();
    expect(() => v({ anfrage: 'zz' })).toThrow('steuergeraete[0].anfrage');
    expect(() => parseVehicle('{}')).toThrow('keine Fahrzeugvorlage');
  });
});

describe('Modus OBD-2 am virtuellen Fahrzeug', () => {
  it('suchen, Fehler lesen und löschen', async () => {
    const { s } = await setup(), o = s.obd;
    expect(await done(o.connect())).toBe(1);
    expect(o.ecus[0]).toMatchObject({ rx: 0x7e8, tx: 0x7e0, vin: 'MATPERFEKT0000001', pids: [1, 4, 5, 0x0c, 0x0d, 0x11] });
    await done(o.readDtcs());
    expect(o.ecus[0].dtcs!.map(d => [d.code, d.art])).toEqual([['P0301', 'gespeichert'], ['P0420', 'permanent']]);
    await done(o.clearDtcs());
    expect(o.ecus[0].dtcs!.map(d => d.code)).toEqual(['P0420']);
  });
  it('Momentaufnahme und Überwachung', async () => {
    const { s, car, sent } = await setup(), o = s.obd;
    await done(o.connect());
    expect(await done(o.readFreeze())).toBe(1);
    const f = o.ecus[0].freeze!;
    expect([f.nr, f.code, f.values.map(v => [v.name, Math.round(v.value!)])]).toEqual([0, 'P0301', [['Motorlast (berechnet)', 62], ['Kühlmitteltemperatur', 90], ['Motordrehzahl', 2400], ['Geschwindigkeit', 80], ['Drosselklappe', 35]]]);
    expect(await done(o.readMonitors())).toBe(car.engine.monitors.length);
    expect(o.ecus[0].monitors!.filter(m => !m.ok).map(m => [m.monitor, m.value, m.max])).toEqual([['Fehlzündungen Zylinder 1', 37, 20]]);
    // Nur gelesen: 01, 02, 06, 09
    expect([...new Set(sent().filter(x => x.data[0] >> 4 === 0).map(x => x.data[1]))].sort()).toEqual([1, 2, 6, 9]);
    await done(o.clearDtcs());
    expect([o.ecus[0].freeze, o.ecus[0].monitors]).toEqual([undefined, undefined]);
    expect(await done(o.readFreeze())).toBe(0);
    expect(o.ecus[0].freeze).toBeNull();
  });
  it('Momentaufnahme: Aufnahme 1, PID ohne Formel; Dienste, die ein Steuergerät nicht kennt', async () => {
    const { s, car } = await setup(), o = s.obd, old = car.engine.respond.bind(car.engine);
    car.engine.respond = q => q[0] === 2 ? (q[2] !== 1 ? undefined : q[1] === 0 ? Uint8Array.of(0x42, 0, 1, 0x40, 0, 0, 0) : q[1] === 2 ? Uint8Array.of(0x42, 2, 1, 1, 0x30) : Uint8Array.of(0x42, q[1], 1, 0xab, 0xcd)) : q[0] === 6 ? undefined : old(q);
    await done(o.connect());
    expect(await done(o.readFreeze())).toBe(1);
    expect(o.ecus[0].freeze).toMatchObject({ nr: 1, code: 'P0130', values: [] });
    car.engine.respond = (r => (q: Uint8Array) => q[0] === 2 && q[1] === 0 && q[2] === 1 ? Uint8Array.of(0x42, 0, 1, 0x20, 0, 0, 0) : r(q))(car.engine.respond);
    await done(o.readFreeze());
    expect(o.ecus[0].freeze!.values).toEqual([{ pid: 3, name: 'PID 03', unit: '', value: undefined, raw: 'AB CD' }]);
    expect(await done(o.readMonitors())).toBe(0);
  });
  it('Live-Daten: Auswahl, Min/Max, Ende mit der Messung', async () => {
    const { s, m, car, sent } = await setup(), o = s.obd;
    await done(o.connect());
    o.startLive(); await vi.advanceTimersByTimeAsync(100);
    expect([o.live.get(0x0c)?.value, o.live.get(5)?.value, o.live.has(0x11)]).toEqual([850, 88, false]);
    car.engine.values.rpm = 3000; await s.apply({ ...m, obd: { ...m.obd!, pids: [0x0c] } }, async () => '');
    await vi.advanceTimersByTimeAsync(1000);
    expect(o.live.get(0x0c)).toMatchObject({ value: 3000, min: 850, max: 3000 });
    expect(o.live.get(5)!.count).toBeLessThan(o.live.get(0x0c)!.count);
    s.stopMeasurement(); const n = sent().length;
    await vi.advanceTimersByTimeAsync(3000);
    expect([o.liveOn, o.connected, sent().length]).toEqual([false, false, n]);
  });
  it('Live-Daten enden, wenn das Steuergerät verschwindet', async () => {
    const { s, car, logs } = await setup();
    await done(s.obd.connect()); s.obd.startLive(); await vi.advanceTimersByTimeAsync(100);
    car.stop(); await vi.advanceTimersByTimeAsync(6000);
    expect(s.obd.liveOn).toBe(false);
    expect(logs.join()).toContain('Live-Daten beendet');
  });
  it('Fahrzeugscan liest nur und lässt sich speichern', async () => {
    const { s, sent } = await setup(), o = s.obd;
    expect(await done(o.scanVehicle())).toBe(3);
    expect(o.scan.map(r => [r.adresse, r.werte.at(-1)!.text])).toEqual([['01', 'MOTOR VIRTUELL'], ['46', 'KOMFORT VIRTUELL'], ['15', 'AIRBAG VIRTUELL']]);
    expect(o.scan[1].dtcs!.map(d => d.code)).toEqual(['B1000-11']);
    const first = new Set(sent().filter(f => f.data[0] >> 4 === 0).map(f => f.data[1]));
    expect([...first].sort()).toEqual([0x19, 0x22, 0x3e].sort());
    expect(Math.max(...sent().map(f => f.id))).toBe(0x7e0);
    const saved = JSON.parse(o.scanText());
    expect(saved.steuergeraete[0].kennungen_gelesen.F190).toBe('MATPERFEKT0000001');
    expect(parseVehicle(o.scanText()).ecus.length).toBe(3);
  });
  it('findet Steuergeräte, die nicht in der Vorlage stehen, und sperrt sie', async () => {
    const { s, m } = await setup();
    const t = JSON.parse(BUILTIN_VEHICLES.VIRTUELL.text); t.steuergeraete.splice(1, 1); t.einstellungen = [];
    await s.apply({ ...m, obd: { ...m.obd!, vorlage: 'mein.diag.json' } }, async () => JSON.stringify(t));
    await done(s.obd.scanVehicle());
    expect(s.obd.scan.at(-1)).toMatchObject({ tx: 0x710, rx: 0x77a, name: 'KOMFORT VIRTUELL', gefunden: true });
    expect(parseVehicle(s.obd.scanText()).ecus.at(-1)!.gesperrt).toContain('unbekannt');
  });
  it('Einstellung: lesen, schreiben, prüfen; geänderter Wert bricht ab', async () => {
    const { s, sent } = await setup(), o = s.obd, set = o.vehicle!.settings[0];
    const c = await done(o.prepareSetting(set, 0));
    expect([hexBytes(c.alt), hexBytes(c.neu)]).toEqual(['12 08 40', '12 00 40']);
    expect(sent().some(f => f.data[1] === 0x2e)).toBe(false);
    await done(o.writeSetting(c));
    expect(hexBytes((await done(o.prepareSetting(set, 1))).alt)).toBe('12 00 40');
    await expect(done(o.writeSetting(c))).rejects.toThrow('inzwischen geändert');
    o.vehicle!.ecus.find(e => e.adresse === '46')!.gesperrt = 'gesperrt (Test)';
    await expect(done(o.writeSetting(c))).rejects.toThrow('gesperrt (Test)');
    await expect(done(o.prepareSetting(set, 1))).rejects.toThrow('gesperrt (Test)');
  });
  it('ohne Messung, ohne Fahrzeug, nur mithören, abgebrochen', async () => {
    const none = await setup(m => { m.steuergeraete = []; });
    await expect(done(none.s.obd.connect())).rejects.toThrow('Kein Steuergerät antwortet');
    none.s.stopMeasurement();
    await expect(none.s.obd.connect()).rejects.toThrow('Erst die Messung starten');
    const quiet = await setup(m => { m.kanaele[0].nurMithoeren = true; });
    await expect(done(quiet.s.obd.connect())).rejects.toThrow('hört nur mit');
    await expect(done(quiet.s.obd.scanVehicle())).rejects.toThrow('hört nur mit');
    expect([quiet.s.obd.connected, quiet.s.obd.busy, quiet.sent().length]).toEqual([false, '', 0]);
    const cut = await setup(), p = cut.s.obd.connect(), q = expect(p).rejects.toThrow();
    cut.s.stopMeasurement(); await vi.advanceTimersByTimeAsync(5000); await q;
    expect([cut.s.obd.connected, cut.s.obd.busy]).toEqual([false, '']);
  });
  it('Abschnitt obd wird geprüft', () => {
    const { m, errors } = parseMeasurement(JSON.stringify({ obd: { pids: ['x'], zyklusMs: 1, vorlage: 3 } }));
    expect(errors.length).toBe(3);
    expect(m.obd).toEqual({ ...NEW_OBD, pids: [] });
  });
});
