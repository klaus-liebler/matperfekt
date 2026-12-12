// Sendeliste und Signale der CAN-Messung (can/txlist.ts, can/signals.ts), Schreiben mit der DBC (hw/dbc-view.ts)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameText, type CanFrame } from '../src/hw/can';
import { CanHub } from '../src/hw/can-hub';
import { decodeSignal, encodeSignal, parseDbcView } from '../src/hw/dbc-view';
import { CanSession } from '../src/can/session';
import { classicBits, reduce, SignalStore, valueAt, variableNames, xyPairs } from '../src/can/signals';
import { signalRange, txFrame } from '../src/can/txlist';
import { TraceDbc } from '../src/can/trace';
import { CANOPEN_EXAMPLE, NEW_MEASUREMENT, parseMeasurement, type Measurement, type TxRow } from '../src/can/measurement';
import { runs } from '../src/engine/runs';

// Dieselbe DBC und dieselben Vektoren wie DbcTests.cs
const DBC = `BU_: Motor Anzeige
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
`;

beforeEach(() => { vi.useFakeTimers(); runs.reset(); });
afterEach(() => { vi.useRealTimers(); });
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const dbc = new TraceDbc();
dbc.set('virtuell0', DBC);
const row = (r: Partial<TxRow>): TxRow => ({ kanal: 'virtuell0', botschaft: '123#01', zyklusMs: 0, aktiv: true, ...r });
const text = (r: Partial<TxRow>, n = 0) => frameText(txFrame(row(r), dbc, n));

async function setup(change: (m: Measurement) => void) {
  const s = new CanSession(new CanHub(20000)), m = structuredClone(NEW_MEASUREMENT), logs: string[] = [];
  s.onLog = t => logs.push(t);
  m.kanaele[0].dbc = ['motor.dbc'];
  change(m);
  const apply = () => s.apply(structuredClone(m), async () => DBC);
  await apply();
  const frames = () => Array.from({ length: s.hub.ring.size }, (_, i) => s.hub.ring.get(i));
  return { s, m, logs, apply, frames };
}

describe('DBC schreiben (wie DbcCore.cs)', () => {
  it('dieselben Vektoren wie DbcTests.cs', () => {
    expect(text({ botschaft: 'Motor', signale: { Drehzahl: 1000, Temp: 25, Gang: 3 } })).toBe('100#A00F410300000000');
    expect(text({ botschaft: 'Motor', signale: { Temp: -50 } }).slice(8, 10)).toBe('F6');
    expect(text({ botschaft: 'Lenkung', signale: { Winkel: -12.3, Status: 0xabc } })).toBe('200#FF850ABC00000000');
    expect(text({ botschaft: 'Messwert', signale: { Wert: 1.5 } })).toBe('300#0000C03F00000000');
    expect(text({ botschaft: 'Diagnose', signale: { Seite: 0, Spannung: 12.5 } })).toBe('00000200#00D4300000000000');
    // Werte einer anderen Multiplexer-Seite gehen nicht mit hinaus
    expect(text({ botschaft: 'Diagnose', signale: { Seite: 1, Spannung: 12.5, Strom: -2.5 } })).toBe('00000200#0106FF0000000000');
    expect(text({ botschaft: 'Motor', signale: { Gang: 20, Drehzahl: 0.1 } })).toBe('100#0000000F00000000');
  });
  it('begrenzt, rundet, hin und zurück', () => {
    const [m, l] = parseDbcView(DBC), d = new Uint8Array(8);
    for (const [s, v] of [[m.signals[0], 16383.75], [m.signals[1], -168], [l.signals[0], -3276.8], [l.signals[0], 3276.7]] as const) { encodeSignal(s, d, v); expect(decodeSignal(s, d)).toBeCloseTo(v, 9); }
    encodeSignal(m.signals[1], d, 1e9); expect(decodeSignal(m.signals[1], d)).toBe(87);
    encodeSignal(m.signals[1], d, NaN); expect(decodeSignal(m.signals[1], d)).toBe(-40);
    expect(() => encodeSignal(l.signals[1], new Uint8Array(2), 1)).toThrow('reicht über die 2 Datenbytes');
    expect(signalRange(m.signals[1])).toEqual({ min: -168, max: 87 });
  });
});

describe('Sendeliste', () => {
  it('Zähler, Zufall, unbekannte Botschaft', () => {
    expect(text({ botschaft: '123#0000', zaehlerByte: 1 }, 258)).toBe('123#0002');
    const f = txFrame(row({ botschaft: 'Motor', zufall: true, signale: { Temp: 25 }, zaehlerByte: 7 }), dbc, 5, d => d.fill(0xee));
    expect(frameText(f)).toBe('100#EEEE41EEEEEEEE05');
    expect(() => text({ botschaft: 'Fehlt' })).toThrow('steht nicht in der DBC');
  });
  it('sendet zyklisch erst auf Befehl und endet mit der Messung', async () => {
    const { s, frames, apply, m } = await setup(x => { x.sendeliste = [row({ botschaft: '100#00', zyklusMs: 10, zaehlerByte: 0 }), row({ botschaft: '200#00', zyklusMs: 100 }), row({ botschaft: '300#00', zyklusMs: 10, aktiv: false }), row({ botschaft: '400#00', taste: 'a' })]; });
    expect(() => s.tx.start()).toThrow('Erst die Messung starten');
    await s.startMeasurement(); await run(500);
    expect(frames()).toEqual([]);
    s.tx.start(); await run(995);
    const n = (id: number) => frames().filter(f => f.id === id).length;
    expect([n(0x100), n(0x200), n(0x300), n(0x400)]).toEqual([100, 10, 0, 0]);
    expect(frames().filter(f => f.id === 0x100).map(f => f.data[0]).slice(0, 3)).toEqual([0, 1, 2]);
    expect([s.tx.key('A'), s.tx.key('b'), n(0x400)]).toEqual([true, false, 1]);
    // Wert ändern, während es läuft: Zähler zählt weiter
    m.sendeliste![1].zyklusMs = 50; await apply(); await run(100);
    expect(s.tx.state[0].count).toBeGreaterThan(105);
    s.stopMeasurement();
    const total = frames().length; await run(1000);
    expect([s.tx.cyclic, frames().length]).toEqual([false, total]);
  });
  it('gesperrter Kanal: einmal gemeldet, dann still', async () => {
    const { s, logs, frames } = await setup(x => { x.kanaele[0].nurMithoeren = true; x.sendeliste = [row({ zyklusMs: 10 })]; });
    await s.startMeasurement(); s.tx.start(); await run(500);
    expect(frames()).toEqual([]);
    expect(logs.filter(l => l.includes('hört nur mit')).length).toBe(1);
    await expect(s.tx.sendRow(0)).rejects.toThrow('hört nur mit');
  });
  it('die Datei wird geprüft', () => {
    const { m, errors } = parseMeasurement(JSON.stringify({ sendeliste: [{ botschaft: '1#' }, {}, { botschaft: '1#', zyklusMs: 1, zaehlerByte: 99, taste: 'ab', signale: { a: 'x' } }], signale: { liste: ['a', 'a'], fensterS: -1, darstellung: 'x' } }));
    expect(m.sendeliste).toEqual([{ kanal: 'virtuell0', botschaft: '1#', zyklusMs: 0, aktiv: false }, { kanal: 'virtuell0', botschaft: '1#', zyklusMs: 0, aktiv: false }]);
    expect(m.signale).toEqual({ liste: ['a'], fensterS: 20, darstellung: 'getrennt' });
    const g = parseMeasurement(JSON.stringify({ signale: { anzeigen: { a: { art: 'rund', max: 10 }, b: { art: 'torte' }, c: { art: 'lampe', schwelle: 'x' } } } }));
    expect([g.m.signale!.anzeigen, g.errors.length]).toEqual([{ a: { art: 'rund', max: 10 } }, 2]);
    expect(errors.length).toBe(7);
  });
});

describe('Signale', () => {
  const KEY = 'virtuell0/Motor.Drehzahl';
  const motor = (n: number) => ({ id: 0x100, ext: false, data: Uint8Array.from([n * 4 & 255, n * 4 >> 8, 0, 0, 0, 0, 0, 0]) });
  it('Verlauf aus der DBC, nachgeholt aus dem Puffer, Lauf im Daten-Inspektor', async () => {
    const { s, m, apply } = await setup(() => {});
    await run(3000); await s.startMeasurement(); await run(1000);
    await s.send(motor(800)); await run(500);
    m.signale = { liste: [KEY], fensterS: 20, darstellung: 'getrennt' }; await apply();
    await s.send(motor(900)); await run(500);
    const x = s.signals.series.get(KEY)!;
    expect([x.y, x.min, x.max, x.last, x.unit]).toEqual([[800, 900], 800, 900, 900, '1/min']);
    expect(x.t[0]).toBeCloseTo(1, 2); expect(x.t[1]).toBeCloseTo(1.5, 2);
    s.title = 'pruefstand'; s.stopMeasurement();
    expect(runs.list.map(r => [r.model, r.signals.map(q => q.name)])).toEqual([['pruefstand', [`${KEY} [1/min]`]]]);
    // Nach dem Stopp bleibt der Verlauf stehen, ein neuer Start beginnt bei null
    expect(s.signals.series.get(KEY)!.count).toBe(2);
    await s.startMeasurement();
    expect(s.signals.series.get(KEY)!.count).toBe(0);
    s.stopMeasurement();
    expect(runs.list.length).toBe(1);
  });
  it('Multiplexer: nur die eigene Seite', async () => {
    const { s } = await setup(x => { x.signale = { liste: ['virtuell0/Diagnose.Strom'], fensterS: 20, darstellung: 'getrennt' }; });
    await s.startMeasurement();
    await s.send({ id: 0x200, ext: true, data: Uint8Array.of(0, 0xd4, 0x30) }); await s.send({ id: 0x200, ext: true, data: Uint8Array.of(1, 6, 0xff) });
    expect(s.signals.chosen()[0].y).toEqual([-2.5]);
    s.stopMeasurement();
  });
  it('Bits einer Botschaft mit Stopfbits', () => {
    const f = (id: number, data: number[], ext = false) => classicBits({ id, ext, data: Uint8Array.from(data) });
    // Ohne Stopfbits 47 + 8n und 67 + 8n; höchstens (34 + 8n − 1)/4 bzw. (54 + 8n − 1)/4 kommen dazu
    for (const [id, d, ext] of [[0x555, [0x55, 0x55], false], [0x123, [1, 2, 3, 4, 5, 6, 7, 8], false], [0, [0, 0, 0, 0, 0, 0, 0, 0], false], [0x18daf110, [0xff, 0xff], true]] as const) {
      const base = (ext ? 67 : 47) + 8 * d.length, n = f(id, [...d], ext);
      expect(n).toBeGreaterThanOrEqual(base); expect(n).toBeLessThanOrEqual(base + Math.floor(((ext ? 54 : 34) + 8 * d.length - 1) / 4));
    }
    // Von Hand: 15 Nullen bis zum DLC (1000) geben 3 Stopfbits, die 67 Nullen danach 13; in den 15 Bit CRC höchstens 3 weitere
    const zero = f(0, [0, 0, 0, 0, 0, 0, 0, 0]);
    expect(zero).toBeGreaterThanOrEqual(111 + 16); expect(zero).toBeLessThanOrEqual(111 + 19);
  });
  it('Buslast: 100 Botschaften je Sekunde bei 500 kbit/s', async () => {
    const { s } = await setup(x => { x.sendeliste = [row({ botschaft: '123#1122334455667788', zyklusMs: 10 })]; x.signale = { liste: ['virtuell0/Buslast'], fensterS: 20, darstellung: 'getrennt' }; });
    await s.startMeasurement(); s.tx.start(); await run(3000);
    const bits = classicBits({ id: 0x123, ext: false, data: Uint8Array.of(0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88) });
    expect(s.signals.chosen()[0].last).toBeCloseTo(bits * 100 / 500000 * 100, 1);
    s.tx.stop(); await run(1500);
    expect(s.signals.chosen()[0].last).toBe(0);
    s.stopMeasurement();
  });
  it('Werte aus OBD-2 und ISOBUS sind Signale', async () => {
    const { s } = await setup(x => { x.steuergeraete = [{ art: 'obd', kanal: 'virtuell0' }]; x.obd = { kanal: '', vorlage: '', pids: [0x0c], zyklusMs: 100 }; });
    await s.startMeasurement();
    const p = s.obd.connect(); await run(5000); await p;
    s.obd.startLive(); await run(1000); s.obd.stopLive();
    const rpm = s.signals.available().find(a => a.key.startsWith('OBD/'))!;
    expect(s.signals.series.get(rpm.key)!.last).toBe(850);
    s.stopMeasurement();
  });
  it('Werte vom Task Controller und aus CANopen-PDOs sind Signale', async () => {
    const { s } = await setup(x => { Object.assign(x, structuredClone(CANOPEN_EXAMPLE)); x.steuergeraete = [{ art: 'j1939', kanal: 'virtuell0' }]; });
    await s.startMeasurement(); s.isobus.join(); await run(500);
    const p = s.isobus.startTc(); await run(8000); await p;
    expect(s.signals.series.get('ISOBUS/80h/1 Sollmenge')).toMatchObject({ last: 200, unit: 'l/ha' });
    expect(s.signals.series.get('ISOBUS/80h/2 Füllstand')).toMatchObject({ last: 1800, unit: 'l' });
    s.canopen.master!.nmt('start', 0x20); await run(2000);
    const pdo = s.signals.available().filter(k => k.key.startsWith('CANopen/32/'));
    expect(pdo.length).toBeGreaterThan(0);
    s.stopMeasurement();
  });
  it('Zeichnen und Weitergeben: verdichten, Wert am Cursor, XY, Namen', () => {
    const t = Array.from({ length: 10000 }, (_, i) => i / 1000), y = t.map((_, i) => i === 5000 ? 99 : 0), r = reduce({ t, y }, 2, 8, 100);
    expect(r.x.length).toBeLessThanOrEqual(200); expect(Math.max(...r.y)).toBe(99);
    expect(r.x.every((v, i) => !i || v > r.x[i - 1])).toBe(true);
    expect(reduce({ t: [0, 1, 2, 3], y: [1, 2, 3, 4] }, 1.5, 1.8, 100)).toEqual({ x: [1, 2], y: [2, 3] });
    expect([valueAt({ t: [1, 2], y: [5, 6] }, 0.5), valueAt({ t: [1, 2], y: [5, 6] }, 1.9)]).toEqual([undefined, 5]);
    expect(xyPairs({ t: [1, 3], y: [10, 30] }, { t: [0, 2, 3], y: [1, 2, 3] })).toEqual({ x: [10, 30], y: [2, 3] });
    expect(variableNames(['a/Motor.Drehzahl', 'b/Motor.Drehzahl', 'ISOBUS/80h/2 Füllstand'])).toEqual(['Motor_Drehzahl', 'Motor_Drehzahl_2', 's_80h_2_Fuellstand']);
  });
  it('neu verbundener Adapter: Zeit läuft weiter', async () => {
    let now = 100; const s = new CanSession(new CanHub(100), () => now * 1000);
    const m = { ...structuredClone(NEW_MEASUREMENT), signale: { liste: [KEY], fensterS: 20, darstellung: 'getrennt' as const } };
    m.kanaele[0].dbc = ['x']; await s.apply(m, async () => DBC); s.signals.restart(); s.signals.configure(s.m!, s.hub.ring, false);
    const f = (t: number): CanFrame => ({ ...motor(1), t, ch: 'virtuell0' });
    now = 101; s.signals.frame(f(51)); now = 110; s.signals.frame(f(2)); now = 111; s.signals.frame(f(3));
    expect(s.signals.series.get(KEY)!.t).toEqual([1, 10, 11]);
  });
});

describe('Anzeigen: Bereich der Skala', () => {
  it('aus der DBC, Prozent, sonst aufgerundet aus den Werten', () => {
    const dbc = new TraceDbc();
    dbc.set('virtuell0', 'BO_ 256 Motor: 8 ECU\n SG_ Drehzahl : 0|16@1+ (0.25,0) [0|8000] "1/min" X\n SG_ Temp : 16|8@1- (1,-40) [ -168 | 87 ] "C" X\n SG_ Roh : 32|8@1+ (1,0) [0|0] "" X\n');
    const s = new SignalStore(dbc, () => 0);
    expect([s.range('virtuell0/Motor.Drehzahl'), s.range('virtuell0/Motor.Temp'), s.range('virtuell0/Motor.Roh')]).toEqual([[0, 8000], [-168, 87], [0, 1]]);
    s.push('virtuell0/Buslast', '%', 3); s.push('OBD/Motordrehzahl', '1/min', 850); s.push('OBD/Motordrehzahl', '1/min', 3120); s.push('x/y', '', -7); s.push('x/null', '', 0);
    expect([s.range('virtuell0/Buslast'), s.range('OBD/Motordrehzahl'), s.range('x/y'), s.range('x/null')]).toEqual([[0, 100], [0, 3500], [-7, 0], [0, 1]]);
  });
});
