// Sensoren an I2C und 1-Wire: Treiber der Firmware (firmware/common/mt_sensor.c) gegen nachgebildete Chips
// (firmware/test/sensor_harness.c), Prüfungen der App (engine/sensors.ts) und die Blöcke im Simulationskern.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { hostCc } from './host-cc';
import { simulate } from './core';
import { boardOf } from '../src/engine/boards';
import { ioProblems } from '../src/engine/io';
import { byType } from '../src/engine/library';
import { outputsOf, resolve as resolveParams } from '../src/engine/block';
import { chipById, I2C_CHIPS, sensorKey, sensorList } from '../src/engine/sensors';
import type { Model } from '../src/engine/model';

const fw = resolve(__dirname, '../../firmware');
let exe = '';
beforeAll(() => {
  exe = hostCc().build(join(mkdtempSync(join(tmpdir(), 'mt-sensor-')), 'sensor'), ['-std=c11', '-Wall', '-Wextra', '-Werror', '-I', join(fw, 'common'),
    join(fw, 'test/sensor_harness.c'), join(fw, 'common/mt_sensor.c'), '-lm']);
}, 120000);

/** Läuft ms Millisekunden; Ergebnis: Meldung von mt_sensor_check und je Sensor Zustand und Werte */
function run(ms: number, ...list: string[]) {
  const [check, ...rows] = hostCc().run(exe, [String(ms), ...list], '').toString().trim().split(/\r?\n/);
  return { check, sensors: rows.filter(r => !r.startsWith('fresh')).map(r => { const [status, k, ...v] = r.split(' ').map(Number); return { status, k, v }; }) };
}

describe('Treiber der Sensoren (C, gegen nachgebildete Chips)', () => {
  it('BME280: Rechenbeispiel aus dem Datenblatt (25,08 °C, 1006,53 hPa), BMP280 ohne Feuchte', () => {
    const r = run(1000, '4:1:0:0', '4:2:119:0');
    expect(r.check).toBe('ok');
    expect(r.sensors[0].v[0]).toBeCloseTo(25.08, 2);
    expect(r.sensors[0].v[1]).toBeCloseTo(1006.53, 1);
    expect(r.sensors[0].v[2]).toBeGreaterThan(0);
    expect(r.sensors[1].v[2]).toBe(0);
  });
  it('liefert je Chip die erwarteten Werte', () => {
    const a = run(3000, '1:2:0:0', '2:1:0:0', '3:1:0:0', '5:1:0:0', '6:1:0:0', '7:1:0:0');
    const b = run(3000, '8:1:0:0', '9:1:0:0', '10:1:0:1', '11:1:0:0', '12:1:0:0', '13:2:0:0');
    const all = [...a.sensors, ...b.sensors];
    expect(all.every(s => s.status === 0)).toBe(true);
    expect(all.map(s => s.v.map(v => Math.round(v * 100) / 100))).toEqual([
      [25, 50], [25, 50], [400],
      all[3].v.map(v => Math.round(v * 100) / 100),   // BME680: unten auf Plausibilität geprüft
      [400, 12], [26, 50],
      [0, 0, 9.81, 9.99, 0, 0, 25], [0, 0, 9.81, 10, -10, 0, 35], [0.53, 24.94], [500], [1, 2.05, 0, 4], [1000, 400, 350, 250]]);
    const [t, p, rh, gas] = all[3].v;
    expect(t).toBeCloseTo(25, 0);
    expect(p).toBeGreaterThan(900); expect(p).toBeLessThan(1100);
    expect(rh).toBeGreaterThan(0); expect(rh).toBeLessThan(100);
    expect(gas).toBeGreaterThan(1); expect(gas).toBeLessThan(10000);
    // Zahl der Werte wie in der App
    expect(all.map(s => s.k)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(c => chipById(c)!.values.length));
  });
  it('DS18B20: ROM-Suche über zwei Fühler am Pin, Nummer in Suchreihenfolge; DS2482 als Brücke', () => {
    const r = run(3000, '14:26:0:0', '14:26:0:1', '14:26:0:2', '15:1:0:0');
    expect(r.sensors.map(s => [s.status, s.v[0]])).toEqual([[0, -10.125], [0, 21.5], [2, 0], [0, 30.0625]]);
  });
  it('meldet fehlende Chips und prüft die Liste', () => {
    expect(run(1000, '3:2:0:0', '14:27:0:0').sensors.map(s => s.status)).toEqual([2, 2]);
    expect(run(10, '2:1:0:0', '1:1:0:0').check).toBe('Zwei Sensoren an derselben I2C-Adresse');
    expect(run(10, '14:26:0:0', '14:26:0:0').check).toMatch(/denselben DS18B20/);
    expect(run(10, ...Array(7).fill('3:1:0:0')).check).toBe('Zu viele Sensoren');
    expect(run(10, '99:1:0:0').check).toMatch(/Unbekannter Sensor-Chip/);
  });
});

const sensorBlock = (id: string, params: Record<string, number | number[]>, type = 'I2cSensor') => ({ id, type, x: 0, y: 0, params });

describe('Sensoren in der App', () => {
  it('Blöcke: Ausgänge je Chip, im Kern dieselbe Zahl, ohne Gerät die Testwerte', () => {
    for (const [i, c] of I2C_CHIPS.entries()) {
      const bt = byType.get('I2cSensor')!;
      expect(outputsOf(bt, resolveParams(bt, { Chip: i })), c.name).toBe(c.values.length);
    }
    const m: Model = { stopTime: 0.02, step: 0.01, blocks: [sensorBlock('IMU', { Chip: 8, Testwerte: [1, 2, 3, 4, 5, 6, 7] }), sensorBlock('BME', { Chip: 3 }),
      sensorBlock('T', { Pin: 26, Nummer: 0, Testwert: 19.5 }, 'Ds18b20'),
      { id: 'a', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'a' } }, { id: 'b', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'b' } },
      { id: 'c', type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'c' } }],
    lines: [{ from: { block: 'IMU', port: 6 }, to: { block: 'a', port: 0 } }, { from: { block: 'BME', port: 1 }, to: { block: 'b', port: 0 } },
      { from: { block: 'T', port: 0 }, to: { block: 'c', port: 0 } }] };
    const r = simulate(m);
    expect([r.recorded.get('a')![0], r.recorded.get('b')![0], r.recorded.get('c')![0]]).toEqual([7, 1013.25, 19.5]);
  });
  it('Schlüssel der Werte liegen über allen Pinnummern und sind eindeutig', () => {
    const list = sensorList([sensorBlock('A', { Chip: 8 }), sensorBlock('B', { Chip: 3, Bus: 1, Adresse: 119 }), sensorBlock('C', { Pin: 26, Nummer: 3 }, 'Ds18b20')]);
    expect(list).toEqual([{ chip: 9, bus: 1, addr: 0x68, index: 0 }, { chip: 4, bus: 2, addr: 119, index: 0 }, { chip: 14, bus: 26, addr: 0, index: 3 }]);
    const keys = list.flatMap(c => [0, 1, 2, 3, 4, 5, 6].map(k => sensorKey(c, k)));
    expect(new Set(keys).size).toBe(keys.length);
    expect(Math.min(...keys)).toBeGreaterThanOrEqual(2 ** 30);
    expect(Math.max(...keys)).toBeLessThan(2 ** 31);
  });
  it('prüft Board, Bus, Pins und Adressen', () => {
    const mini = boardOf('stm32g431-mini').caps, weact = boardOf('stm32g431-weact').caps, esp = boardOf('esp32s3').caps;
    const p = (blocks: Parameters<typeof ioProblems>[0], caps = mini) => Object.fromEntries(ioProblems(blocks, caps, boardOf('stm32g431-mini').pinName));
    expect(p([sensorBlock('A', { Chip: 3 })])).toEqual({});
    expect(p([sensorBlock('A', { Chip: 3 })], esp).A).toMatch(/nur an den STM32G431/);
    expect(p([sensorBlock('A', { Chip: 3, Bus: 1 })], weact).A).toMatch(/I2C2 \(Grove\)/);
    expect(p([sensorBlock('A', { Chip: 10 }), sensorBlock('B', { Chip: 12 })]).A).toMatch(/TCS34725 an I2C1 0x29 hat dieselbe Adresse/);
    expect(p([sensorBlock('A', { Chip: 10 }), sensorBlock('B', { Chip: 12, Bus: 1 })])).toEqual({});
    expect(p([sensorBlock('A', { Chip: 3 }), { id: 'LED', type: 'DigitalOut', x: 0, y: 0, params: { Pin: 23 } }]).A).toMatch(/PB7 gehört zu I2C1 und ist schon LED/);
    expect(p([sensorBlock('T', { Pin: 26, Nummer: 0 }, 'Ds18b20'), { id: 'X', type: 'DigitalIn', x: 0, y: 0, params: { Pin: 26 } }]).T).toMatch(/PB10 benutzt auch X/);
    expect(p([sensorBlock('T', { Pin: 15, Nummer: 0 }, 'Ds18b20'), sensorBlock('A', { Chip: 3 })]).T).toMatch(/PA15 gehört zu I2C1/);
    expect(p([sensorBlock('T', { Pin: 27, Nummer: 0 }, 'Ds18b20')]).T).toMatch(/PB11 geht nicht für 1-Wire/);
    expect(p(Array.from({ length: 7 }, (_, i) => sensorBlock(`T${i}`, { Pin: 26, Nummer: i }, 'Ds18b20'))).T6).toMatch(/Höchstens 6/);
  });
});
