// Prüft die TypeScript-Seite gegen die echte C-Implementierung der Firmware (den C-Compiler sucht host-cc.ts: cc, MT_CC oder emcc aus .NET).
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hostCc } from './host-cc';
import { beforeAll, describe, expect, it } from 'vitest';
import { deviceModel } from '../src/engine/device-model';
import { DaqMode, DaqRun, encode, FrameDecoder, withCrc, type DaqConfig, type DeviceMessage } from '../src/hw/protocol';
import { servoConfig, servoUs, SERVO_MODE } from '../src/engine/io';

const fw = resolve(__dirname, '../../firmware');
let exe = '', small = '';
/** Ohne cc im Pfad: mit Emscripten vorab übersetztes host_harness.js (MT_HARNESS) und die Fassung für kleine Geräte (MT_HARNESS_SMALL) */
const js = process.env.MT_HARNESS, jsSmall = process.env.MT_HARNESS_SMALL;
/** Wie die Firmware des Arduino Mega (firmware/mega2560/platformio.ini): kleine Puffer, keine Modelle */
export const SMALL = ['-DMT_NO_MODELS', '-DMT_CRC', '-DMT_MAX_PAYLOAD=240', '-DMT_MAX_IO=16'];
beforeAll(() => {
  if (js) return;
  const dir = mkdtempSync(join(tmpdir(), 'mt-'));
  exe = join(dir, 'harness'); small = join(dir, 'harness-small');
  const cc = (out: string, extra: string[], files: string[]) => hostCc().build(out, ['-std=c11', '-Wall', '-Wextra', '-Werror', ...extra, '-I', join(fw, 'common'),
    join(fw, 'test/host_harness.c'), join(fw, 'common/mt_protocol.c'), ...files, '-lm']);
  exe = cc(exe, [], [join(fw, 'common/mp_model.c'), join(fw, 'common/mp_vm.c')]);
  small = cc(small, SMALL, []);
}, 180000);

function run(frames: Uint8Array[], ticks = 1000, tiny = false): DeviceMessage[] {
  const input = Buffer.concat(frames.map(f => Buffer.from(tiny ? withCrc(f) : f)));
  const script = tiny ? jsSmall : js;
  if (js && tiny && !jsSmall) throw new Error('MT_HARNESS_SMALL fehlt (mit SMALL übersetzt)');
  const out: Buffer = script ? execFileSync(process.execPath, [script, String(ticks)], { input }) : hostCc().run(tiny ? small : exe, [String(ticks)], input);
  const msgs: DeviceMessage[] = [];
  const dec = new FrameDecoder(tiny);
  // in kleinen Stücken dekodieren, wie bei USB-Transfers
  for (let i = 0; i < out.length; i += 13) dec.push(new Uint8Array(out.subarray(i, i + 13)), m => msgs.push(m));
  return msgs;
}

describe('Sensoren an I2C und 1-Wire (Protokoll)', () => {
  const bme = { chip: 4, bus: 1, addr: 0x76, index: 0 }, ds = { chip: 14, bus: 26, addr: 0, index: 1 };
  it('SENSOR_CONFIG: Bestätigung mit Takt 0, dann alle 200 ms die letzten Werte', () => {
    const m = run([encode.sensorConfig([bme, ds])], 450).filter(x => x.type === 'sensorValues');
    expect(m[0]).toEqual({ type: 'sensorValues', tick: 0, sensors: [{ status: 0, values: [40, 41, 42] }, { status: 0, values: [140, 141, 142] }] });
    expect(m.map(x => x.type === 'sensorValues' && x.tick)).toEqual([0, 199, 399]);
  });
  it('IO_CONFIG und leeres SENSOR_CONFIG halten die Sensoren an, Fehler des Treibers als ERROR', () => {
    expect(run([encode.sensorConfig([bme]), encode.ioConfig([], 1, 0)], 450).filter(x => x.type === 'sensorValues')).toHaveLength(1);
    expect(run([encode.sensorConfig([bme]), encode.sensorConfig([])], 450).filter(x => x.type === 'sensorValues').map(x => x.type === 'sensorValues' && x.sensors.length)).toEqual([1, 0]);
    expect(run([encode.sensorConfig([{ chip: 99, bus: 1, addr: 0, index: 0 }])], 0)[0]).toMatchObject({ type: 'error', code: 5, message: 'Unbekannter Sensor-Chip' });
  });
  it('Geräte ohne Sensor-Anschlüsse (Arduino Mega) lehnen ab', () => {
    expect(run([encode.sensorConfig([bme])], 0, true)[0]).toMatchObject({ type: 'error', code: 4, message: expect.stringMatching(/keine Sensor-Anschlüsse/) });
  });
});

describe('Monitor & Tune Protokoll', () => {
  it('beantwortet HELLO und LIST', () => {
    const m = run([encode.hello(), encode.list()], 0);
    expect(m[0]).toEqual({ type: 'info', info: { version: 3, baseRateHz: 1000, nSignals: 4, nParams: 3, name: 'Host-Test', firmware: '' } });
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

  it('INFO ohne Fassung (ältere Firmware) und Bootloader-Wunsch ohne Unterstützung', () => {
    const old = new FrameDecoder(), got: DeviceMessage[] = [];
    old.push(new Uint8Array([0xa5, 0x81, 12, 0, 3, 0xe8, 3, 0, 0, 1, 0, 4, 0x41, 0x6c, 0x74, 0x21]), m => got.push(m));
    expect(got[0]).toEqual({ type: 'info', info: { version: 3, baseRateHz: 1000, nSignals: 1, nParams: 0, name: 'Alt!' } });
    expect(run([encode.bootloader()], 0)[0]).toMatchObject({ type: 'error', code: 4, message: expect.stringMatching(/Bootloader/) });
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

  it('Ein- und Ausgänge: auflisten, einrichten, schreiben, lesen', () => {
    const pins = [{ pin: 3, mode: 4, freq: 1000 }, { pin: 1, mode: 3, freq: 0 }];
    const m = run([encode.ioList(), encode.ioConfig(pins, 10, 0), encode.ioWrite([9999])], 25);
    expect(m[0]).toEqual({ type: 'ioPins', caps: { timers: 4, channels: 8, minHz: 20, maxHz: 19531, pins: [{ pin: 1, caps: 15, group: 255 }, { pin: 2, caps: 3, group: 0 }, { pin: 3, caps: 8, group: 1 }] } });
    expect(m[1]).toEqual({ type: 'ioValues', tick: 0, values: [1000] });
    expect(m.slice(2)).toEqual([{ type: 'ioValues', tick: 9, values: [5095] }, { type: 'ioValues', tick: 19, values: [5095] }]); // begrenzt auf 4095
  });

  it('schaltet Ausgänge ab, wenn der Browser schweigt', () => {
    const m = run([encode.ioConfig([{ pin: 3, mode: 4, freq: 1000 }, { pin: 1, mode: 3, freq: 0 }], 100, 250), encode.ioWrite([500])], 400);
    expect(m.map(x => x.type === 'ioValues' && x.values[0])).toEqual([1000, 1500, 1500, 1000, 1000]);
  });

  it('Servo: Winkel begrenzt auf 180°, Pulsbreite nach mt_servo_us, ohne Lebenszeichen keine Pulse statt 0°', () => {
    // Der Test-Treiber merkt sich beim Servo die Pulsbreite in µs; der analoge Eingang an Pin 1 liefert 1000 + diesen Wert
    const conf = (min: number, max: number) => [{ pin: 3, mode: SERVO_MODE, freq: servoConfig(min, max) }, { pin: 1, mode: 3, freq: 0 }];
    const at = (deg: number, min = 1000, max = 2000) => (run([encode.ioConfig(conf(min, max), 10, 0), encode.ioWrite([deg])], 15).at(-1) as { values: number[] }).values[0] - 1000;
    for (const [deg, min, max] of [[0, 1000, 2000], [45, 1000, 2000], [90, 1000, 2000], [1, 1000, 2000], [999, 1000, 2000], [1, 2000, 1000], [37, 500, 2500]])
      expect(at(deg, min, max), `${deg}° bei ${min} … ${max} µs`).toBe(servoUs(min, max, Math.min(deg, 180)));
    const m = run([encode.ioConfig(conf(1000, 2000), 100, 250), encode.ioWrite([90])], 400);
    expect(m.map(x => x.type === 'ioValues' && x.values[0])).toEqual([1000, 2500, 2500, 1000, 1000]);
  });

  it('misst in den Speicher und liefert alles in der richtigen Reihenfolge', () => {
    const m = run([encode.capture([1, 2], 20000, 1000)], 10), values: number[] = [];
    for (const x of m) if (x.type === 'capture') { expect(x.offset).toBe(values.length); expect(x.total).toBe(2000); values.push(...x.values); }
    expect(values).toEqual(Array.from({ length: 2000 }, (_, i) => i));
    expect(run([encode.capture([1], 20000, 6000)], 10)).toMatchObject([{ type: 'error', code: 5 }]);
  });

  it('Ringpuffer: misst bis CAPTURE_END, dann die neuesten Werte, die ältesten zuerst', () => {
    expect(run([encode.capture([1, 2], 20000, 100, true)], 10).filter(x => x.type === 'capture')).toEqual([]);
    const m = run([encode.capture([1, 2], 20000, 100, true), encode.captureEnd()], 10), values: number[] = [];
    for (const x of m) if (x.type === 'capture') { expect(x.total).toBe(2 * 99); values.push(...x.values); }
    expect(values).toEqual(Array.from({ length: 198 }, (_, i) => 2 * 151 + i)); // gemessen 250 je Pin: Zeilen 151 bis 249
  });

  it('meldet falsche Pins und Längen', () => {
    const m = run([encode.ioConfig([{ pin: 9, mode: 1, freq: 0 }], 10, 0), encode.ioWrite([1]), encode.ioConfig([], 0, 0)], 50);
    expect(m.map(x => x.type === 'error' && x.code)).toEqual([5, 4, 4]);
  });

  it('lehnt leere Maske ab', () => {
    expect(run([encode.start(1, 0)], 10)[0]).toMatchObject({ type: 'error', code: 4 });
  });

  describe('kleines Gerät (Arduino Mega: Rahmen bis 240 Byte, keine Modelle)', () => {
    it('meldet sein Board und den Timer der Servos; Modelle lehnt es mit Hinweis auf Echtzeit ab', () => {
      const m = run([encode.hello(), encode.ioList(), ...encode.modelLoad(new Uint8Array(100))], 0, true);
      expect(m[0]).toMatchObject({ type: 'info', info: { board: 'klein', name: 'Host-Test' } });
      expect(m[1]).toMatchObject({ type: 'ioPins', caps: { servoGroup: 1, pins: [{ pin: 1 }, { pin: 2 }, { pin: 3 }] } });
      expect(m[2]).toMatchObject({ type: 'error', code: 6, message: expect.stringContaining('Echtzeit') });
    });

    it('Aufzeichnung in Stücken, die in die kleinen Rahmen passen; Streaming ebenso', () => {
      const m = run([encode.capture([1, 2], 20000, 1000)], 10, true), values: number[] = [];
      for (const x of m) if (x.type === 'capture') { expect(x.values.length).toBeLessThanOrEqual(116); values.push(...x.values); }
      expect(values).toEqual(Array.from({ length: 2000 }, (_, i) => i));
      const d = run([encode.start(1, 0b1111)], 200, true).filter(x => x.type === 'data');
      expect(d.length).toBeGreaterThan(0);
      for (const x of d) if (x.type === 'data') expect(12 + 4 * x.data.values.length).toBeLessThanOrEqual(240);
    });
  });

  describe('Modell laden', () => {
    const b = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 0, params });
    const l = (from: string, to: string) => ({ from: { block: from, port: 0 }, to: { block: to, port: 0 } });
    const step = (pins: boolean) => ({ stopTime: 1, step: 0.002,
      blocks: [b('x', 'VariableValue', { Startwert: 3 }), b('k', 'Gain', { K: 2 }), b('w', 'ToWorkspace', { Variable: 'y' }), ...(pins ? [b('a', 'PwmOut', { Pin: 1 })] : []),
        // mehr als eine Nachricht
        ...Array.from({ length: 80 }, (_, i) => b('s' + i, 'Sine'))],
      lines: [l('x', 'k'), l('k', 'w'), ...(pins ? [l('k', 'a')] : [])] });
    const load = (pins = false) => encode.modelLoad(deviceModel(step(pins)).image);

    it('rechnet es, streamt die Signale und stellt Parameter', () => {
      expect(load().length).toBeGreaterThan(1);
      const m = run([...load(), encode.hello(), encode.list(), encode.start(1, 1), encode.setParam(0, 5), encode.modelRun(0)], 200);
      expect(m.filter(x => x.type === 'error')).toEqual([]);
      expect(m[0]).toEqual({ type: 'modelState', running: false, tick: 0, us: 0, message: '' });
      expect(m[1]).toMatchObject({ info: { baseRateHz: 500, nSignals: 1 } });
      expect(m[2]).toEqual({ type: 'signals', signals: [{ id: 0, name: 'y' }] });
      const data = m.flatMap(x => (x.type === 'data' ? [...x.data.values] : []));
      expect(data.length).toBeGreaterThan(80);
      expect(data.every(v => v === 10)).toBe(true);
    });

    it('hält ohne Lebenszeichen an und gibt die Pins frei', () => {
      const m = run([...load(true), encode.modelRun(50)], 300);
      expect(m.at(-1)).toMatchObject({ type: 'modelState', running: false, tick: 25, message: expect.stringContaining('Browser') });
    });

    it('lehnt Beschädigtes und Unpassendes ab', () => {
      const [first, second] = load();
      for (const frames of [[second], [first, first.slice(), second, second], [...encode.modelLoad(new Uint8Array([1, 2, 3]))], [encode.modelRun(0)]])
        expect(run(frames, 5).find(x => x.type === 'error'), String(frames.length)).toMatchObject({ code: 6 });
      expect(run([...load(), encode.ioConfig([], 1, 0)], 5).at(-1)).toMatchObject({ type: 'error', code: 5 });
    });

    it('kehrt nach dem Entladen zum eigenen Modell zurück', () => {
      const m = run([...load(), ...encode.modelLoad(new Uint8Array()), encode.hello()], 5);
      expect(m.at(-1)).toMatchObject({ type: 'info', info: { nSignals: 4 } });
    });
  });
});

describe('Messkarte (DAQ_CONFIG, DAQ_START, DAQ_STOP, DAQ_STATE)', () => {
  const test: DaqConfig = { rateHz: 0, inputs: 3, outputs: 0, mode: DaqMode.Test, pairs: 0, oversampling: 0, sampleTime: 0 };
  const states = (m: DeviceMessage[]) => m.flatMap(x => (x.type === 'daqState' ? [x.daq] : []));

  it('richtet ein, startet, meldet etwa alle 200 ms und hält an', () => {
    const m = run([encode.daqConfig({ ...test, rateHz: 48000 }), encode.daqStart(), encode.daqStop()], 0);
    expect(states(m).map(s => s.state)).toEqual([DaqRun.Ready, DaqRun.Running, DaqRun.Off]);
    expect(states(m)[0]).toEqual({ state: DaqRun.Ready, rateHz: 48000, clockPpm: -1234, pairs: 0, fillPermille: 250 });
    const running = run([encode.daqConfig(test), encode.daqStart()], 1000);
    expect(states(running).length).toBe(2 + 5);   // Antworten auf CONFIG und START, dann alle 200 Takte
    expect(states(running).at(-1)!.pairs).toBeGreaterThan(0);
  });

  it('meldet Fehler des Treibers, falsche Länge und START ohne CONFIG', () => {
    const m = run([encode.daqConfig({ ...test, mode: DaqMode.Stream }), encode.daqStart(),
      encode.daqConfig({ ...test, inputs: 4 }), new Uint8Array([0xa5, 0x0e, 1, 0, 0])], 0);
    expect(m.map(x => x.type === 'error' ? x.message : x.type)).toEqual(['Bisher nur das Testmuster',
      'Messkarte erst mit DAQ_CONFIG einrichten', 'Eingang gibt es nicht', 'DAQ_CONFIG erwartet 13 Byte']);
  });

  it('IO-Monitor und Aufzeichnen halten die Messkarte an; Geräte ohne Messkarte lehnen ab', () => {
    const m = run([encode.daqConfig(test), encode.daqStart(), encode.ioConfig([{ pin: 1, mode: 3, freq: 0 }], 1000, 0), encode.daqStop()], 0);
    expect(states(m).map(s => s.state)).toEqual([DaqRun.Ready, DaqRun.Running, DaqRun.Off]);
    expect(states(run([encode.daqConfig(test), encode.daqStart()], 1000)).at(-1)!.state).toBe(DaqRun.Running);
    expect(run([encode.daqConfig(test)], 0, true)[0]).toMatchObject({ type: 'error', message: expect.stringMatching(/keine Messkarte/) });
  });
});
