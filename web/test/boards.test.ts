// Board-Profile: Der Arduino Mega 2560 kann, was seine Firmware (firmware/mega2560/src/io.cpp) einrichtet, die
// Pin-Prüfung im Eigenschaftenfenster meldet Konflikte mit Timer 5 (Servos), Pins ohne PWM und zu viele Servos.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARDS, boardOf, G431_CAPTURE_VALUES, MEGA2560, MEGA_PWM, stmPin, stmPinName } from '../src/engine/boards';
import { Cap, ESP32S3, ioPins, ioProblems, MAX_TIMER_SERVOS } from '../src/engine/io';
import { parse as parseModel, serialize } from '../src/model-io';
import type { BlockInstance } from '../src/engine/model';

const io = readFileSync(resolve(__dirname, '../../firmware/mega2560/src/io.cpp'), 'utf8');
const blk = (id: string, type: string, params: Record<string, number>): BlockInstance => ({ id, type, x: 0, y: 0, params });

describe('Board-Profile', () => {
  it('Mega: dieselben Pins und PWM-Timer wie in der Firmware', () => {
    const table = io.slice(io.indexOf('static const mt_pin_t pins[]'), io.indexOf('};', io.indexOf('static const mt_pin_t pins[]')));
    const fw = [...table.matchAll(/(PWM_PIN|PWM_CNT|D_CNT|D|A)\((\d+)(?:, (\d))?\)/g)].map(m => ({ pin: +m[2], pwm: m[1].startsWith('PWM') ? +m[3] : 255, ai: m[1] === 'A', cnt: m[1].endsWith('CNT') }));
    expect(fw.map(p => p.pin)).toEqual(MEGA2560.pins.map(p => p.pin));
    for (const p of fw) {
      const caps = MEGA2560.pins.find(x => x.pin === p.pin)!;
      expect(caps.group, `Pin ${p.pin}`).toBe(p.pwm);
      expect(!!(caps.caps & Cap.AI), `Pin ${p.pin}`).toBe(p.ai);
      expect(caps.caps & Cap.SERVO).toBe(Cap.SERVO);
      expect(!!(caps.caps & Cap.CNT), `Pin ${p.pin} Pulszähler`).toBe(p.cnt);
    }
    expect(Object.values(MEGA_PWM).flat().sort((a, b) => a - b)).toEqual(fw.filter(p => p.pwm !== 255).map(p => p.pin));
    expect(io).toMatch(/6, 15, 1, 40000,/);   // Timer, Kanäle, Frequenzen wie MEGA2560
    expect([MEGA2560.timers, MEGA2560.channels, MEGA2560.minHz, MEGA2560.maxHz]).toEqual([6, 15, 1, 40000]);
    expect(io).toMatch(new RegExp(`#define MAX_SERVOS ${MAX_TIMER_SERVOS}`));
  });

  it('Pulszähler (Drehzahl) nur an den Interrupt-Pins des Mega, nicht am ESP32-S3', () => {
    expect(ioProblems([blk('n', 'PulseIn', { Pin: 2 }), blk('m', 'PulseIn', { Pin: 21 })], MEGA2560).size).toBe(0);
    expect(ioProblems([blk('n', 'PulseIn', { Pin: 4 })], MEGA2560).get('n')).toMatch(/Pin 4/);
    expect(ioProblems([blk('n', 'PulseIn', { Pin: 2 })], ESP32S3).get('n')).toMatch(/Pulszähler|kann/);
  });

  it('Mega: Lüfter mit 25 kHz, Servo und Höhensensor gehen zusammen; Timer-5-Pins nicht neben Servos', () => {
    const ok = [blk('Lüfter', 'PwmOut', { Pin: 11, Frequenz: 25000 }), blk('Klappe', 'Servo', { Pin: 9 }), blk('Höhe', 'AnalogIn', { Pin: 54 })];
    expect(ioProblems(ok, MEGA2560).size).toBe(0);
    const p = ioProblems([blk('L', 'PwmOut', { Pin: 44, Frequenz: 25000 }), blk('S', 'Servo', { Pin: 9 })], MEGA2560);
    expect(p.get('L')).toBe('Pin 44 hängt am Timer der Servos: als PWM-Ausgang nicht zusammen mit Servos nutzbar (PWM-Pins dieses Timers: 44, 45, 46)');
    // mit den Namen der Platine
    expect(ioProblems([blk('L', 'PwmOut', { Pin: 44 }), blk('S', 'Servo', { Pin: 9 })], MEGA2560, BOARDS.mega2560.pinName).get('L'))
      .toBe('D44 hängt am Timer der Servos: als PWM-Ausgang nicht zusammen mit Servos nutzbar (PWM-Pins dieses Timers: D44, D45, D46)');
    expect(p.get('S')).toContain('Pin 44 hängt am Timer der Servos');
    // zwei Frequenzen auf einem Timer
    expect(ioProblems([blk('A', 'PwmOut', { Pin: 2, Frequenz: 1000 }), blk('B', 'PwmOut', { Pin: 3, Frequenz: 25000 })], MEGA2560).get('A'))
      .toBe('Pin 2 (1000 Hz) und Pin 3 (B, 25000 Hz) hängen an Timer 3 und haben immer dieselbe Frequenz');
    // Standard und eigene Frequenz auf einem Timer
    expect(ioProblems([blk('A', 'PwmOut', { Pin: 11 }), blk('B', 'PwmOut', { Pin: 12, Frequenz: 1000 })], MEGA2560, BOARDS.mega2560.pinName).get('A'))
      .toBe('D11 (Standard, 490 Hz) und D12 (B, 1000 Hz) hängen an Timer 1 und haben immer dieselbe Frequenz');
  });

  it('Mega: Pins ohne PWM, ohne Analog, Pin 0/1 und zu viele Servos werden gemeldet', () => {
    expect(ioProblems([blk('L', 'PwmOut', { Pin: 14 })], MEGA2560).get('L')).toBe('Pin 14 geht nicht als PWM-Ausgang. Möglich: 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46');
    // Timer 0 und 2 nur mit Standardfrequenz
    expect(ioProblems([blk('L', 'PwmOut', { Pin: 9, Frequenz: 1000 })], MEGA2560, BOARDS.mega2560.pinName).get('L'))
      .toBe('D9 hängt an Timer 2: nur die Standardfrequenz 490 Hz (Frequenz 0). Eigene Frequenz an D2, D3, D5, D6, D7, D8, D11, D12, D44, D45, D46');
    expect(ioProblems([blk('L', 'PwmOut', { Pin: 9 }), blk('M', 'PwmOut', { Pin: 13 })], MEGA2560).size).toBe(0);
    expect(ioProblems([blk('H', 'AnalogIn', { Pin: 1 })], MEGA2560).get('H')).toMatch(/^Pin 1 geht nicht als analoger Eingang\. Möglich: 54, 55/);
    expect(ioProblems([blk('T', 'DigitalIn', { Pin: 0 })], MEGA2560).get('T')).toMatch(/^Pin 0 geht nicht/);
    const servos = Array.from({ length: 9 }, (_, i) => blk('S' + i, 'Servo', { Pin: 22 + i }));
    expect(ioProblems(servos, MEGA2560).get('S0')).toBe(`Das Gerät kann höchstens ${MAX_TIMER_SERVOS} Servos ansteuern`);
    expect(ioProblems(servos.slice(0, 8), MEGA2560).size).toBe(0);
    expect(ioProblems([blk('E', 'EncoderIn', { PinA: 2, PinB: 3 })], MEGA2560).get('E')).toMatch(/geht nicht als Inkrementalgeber/);
  });

  it('Board aus INFO oder Modell: unbekannt/leer = ESP32-S3; Hinweise und Namen der Pins', () => {
    expect(boardOf(undefined).id).toBe('esp32s3');
    expect(boardOf('mega2560').caps).toBe(MEGA2560);
    expect(boardOf('esp32s3').caps).toBe(ESP32S3);
    const mega = BOARDS.mega2560;
    expect([mega.transport, mega.models, mega.pinName(54), mega.pinName(13)]).toEqual(['serial', false, 'A0', 'D13']);
    expect(mega.pinNote(55)).toContain('A1');
    expect(mega.pinNote(45)).toContain('Timer 5');
    expect(mega.captureRate(100, 2)).toBeUndefined();
    expect(mega.captureRate(300, 1)).toContain('1000 Hz geteilt');
    expect(mega.captureRate(1000, 8)).toContain('4000 Hz');
    expect(BOARDS.esp32s3.captureRate(1000, 1)).toBeUndefined();
  });

  it('Beispiel schwebekoerper-mega: Lüfter, Störklappe und Höhensensor passen zum Mega, nicht zum ESP32-S3', () => {
    const doc = parseModel(readFileSync(resolve(__dirname, '../../examples/schwebekörper/schwebekoerper-mega.mpm.json'), 'utf8'));
    expect(doc.model.board).toBe('mega2560');
    const types = doc.model.blocks.map(b => b.type);
    expect(types).toEqual(expect.arrayContaining(['PwmOut', 'Servo', 'AnalogIn', 'PID']));
    expect(ioProblems(doc.model.blocks, boardOf(doc.model.board).caps)).toEqual(new Map());
    expect(ioProblems(doc.model.blocks, ESP32S3).get('Höhe')).toMatch(/Pin 54 geht nicht als analoger Eingang/);
    // Wie DFRS_Strecke_26a: Kalibrierung der Klappe 90° (Schieber 0 … 180°), zur Klappe addiert vor dem Servo (544 … 2400 µs);
    // Relais des Lüfters an D4 fest ein
    const cal = doc.model.blocks.find(b => b.id === 'Kalibrierung Klappe')!;
    expect([cal.type, cal.params.Startwert, cal.params.Min, cal.params.Max]).toEqual(['VariableValue', 90, 0, 180]);
    const into = (id: string) => doc.model.lines.filter(l => l.to.block === id).map(l => l.from.block).sort();
    expect([into('Klappe + Kalibrierung'), into('Störklappe'), into('Relais D4')]).toEqual([['Kalibrierung Klappe', 'Klappe'], ['Klappe + Kalibrierung'], ['Ventilator ein']]);
    expect(ioPins(doc.model.blocks).filter(p => p.output).map(p => [p.block, p.pin])).toEqual(expect.arrayContaining([['Lüfter', 5], ['Störklappe', 9], ['Relais D4', 4]]));
    expect(doc.model.blocks.find(b => b.id === 'Störklappe')!.params).toMatchObject({ MinPuls: 544, MaxPuls: 2400 });
    // Farbige Bereiche, jeder Block in genau einem
    const areas = doc.model.shapes!.filter(s => s.title);
    expect(areas.map(a => a.title)).toEqual(['Eingabe', 'Regler', 'Regelstrecke (Arduino Mega)', 'Ausgabe']);
    for (const b of doc.model.blocks) expect(areas.filter(a => b.x > a.x && b.x < a.x + a.w && b.y > a.y && b.y < a.y + a.h).length).toBe(1);
  });

  it('Beispiel mega-blink: Puls → LED „L“ an Pin 13, am Arduino Mega 2560 geprüft (test:hw:mega blink)', () => {
    const doc = parseModel(readFileSync(resolve(__dirname, '../../examples/modelle/mega-blink.mpm.json'), 'utf8'));
    expect([doc.model.board, doc.model.untilStop]).toEqual(['mega2560', undefined]);   // Echtzeit läuft bis Stopp
    expect(ioPins(doc.model.blocks)).toEqual([{ block: 'LED L', pin: 13, mode: 2, freq: 0, output: true }]);
    expect(ioProblems(doc.model.blocks, boardOf(doc.model.board).caps)).toEqual(new Map());
    expect(boardOf('mega2560').pinNote(13)).toMatch(/LED „L“/);
  });

  it('Beispiele g431-blink und g431-analog: Pins passen zum WeAct G431 Core', () => {
    const blink = parseModel(readFileSync(resolve(__dirname, '../../examples/modelle/g431-blink.mpm.json'), 'utf8'));
    expect(blink.model.board).toBe('stm32g431-weact');
    expect(ioPins(blink.model.blocks).map(p => [p.block, stmPinName(p.pin), p.output])).toEqual([['LED PC6', 'PC6', true]]);
    expect(ioProblems(blink.model.blocks, boardOf(blink.model.board).caps)).toEqual(new Map());
    const analog = parseModel(readFileSync(resolve(__dirname, '../../examples/modelle/g431-analog.mpm.json'), 'utf8'));
    expect(ioPins(analog.model.blocks).map(p => [stmPinName(p.pin), p.output]).sort()).toEqual([['PA0', false], ['PA8', true]]);
    expect(ioProblems(analog.model.blocks, boardOf(analog.model.board).caps)).toEqual(new Map());
  });

  it('Modelldatei: Board wird gespeichert (nur wenn nicht ESP32-S3) und geprüft', () => {
    const doc = { name: 'S', csharp: '', model: { stopTime: 30, step: 0.01, board: 'mega2560', blocks: [], lines: [] } };
    expect(parseModel(serialize(doc)).model.board).toBe('mega2560');
    expect(parseModel(serialize({ ...doc, model: { ...doc.model, board: 'esp32s3' } })).model.board).toBeUndefined();
    expect(() => parseModel(serialize({ ...doc, model: { ...doc.model, board: 'uno' } }))).toThrow('Board uno gibt es nicht');
  });
});

// STM32G431: Pintabellen der App (engine/boards.ts) und der Firmware (firmware/stm32g431/src/board.hpp) gleich
const FREE_GROUP = 255;   // Pin ohne Timer (FREE in engine/boards.ts)
const hpp = readFileSync(resolve(__dirname, '../../firmware/stm32g431/src/board.hpp'), 'utf8');
const fwPins = (table: string) => {
  const start = hpp.indexOf(`inline constexpr std::array ${table}{`), body = hpp.slice(start, hpp.indexOf('};', start));
  return [...body.matchAll(/pin\(([A-G]), (\d+), ([A-Z |]+), (?:MP_TIM\((\d+), \d\)|MP_NO_TIM), (?:MP_ADC\(\d, \d+\)|MP_NO_ADC)(, true)?\)/g)].map(m => ({
    pin: stmPin(m[1], +m[2]), caps: m[3].split('|').map(c => c.trim()), timer: m[4] ? +m[4] : 0, outputOnly: !!m[5] }));
};

describe('Board-Profile STM32G431', () => {
  for (const [id, table] of [['stm32g431-mini', 'mini_pins'], ['stm32g431-weact', 'weact_pins']] as const) {
    it(`${id}: dieselben Pins, Fähigkeiten und PWM-Timer wie in der Firmware`, () => {
      const fw = fwPins(table), caps = BOARDS[id].caps;
      expect(fw.length).toBeGreaterThan(20);
      expect(caps.pins.map(p => p.pin)).toEqual(fw.map(p => p.pin));
      for (const p of fw) {
        const c = caps.pins.find(x => x.pin === p.pin)!, name = BOARDS[id].pinName(p.pin);
        expect(!!(c.caps & Cap.DI), `${name} DI`).toBe(p.caps.includes('DI'));
        expect(!!(c.caps & Cap.DO), `${name} DO`).toBe(p.caps.includes('DO'));
        expect(!!(c.caps & Cap.AI), `${name} AI`).toBe(p.caps.includes('AI'));
        expect(!!(c.caps & Cap.PWM) && !!(c.caps & Cap.SERVO), `${name} PWM`).toBe(p.caps.includes('PWM'));
        expect(c.group === FREE_GROUP ? 0 : c.group, `${name} Timer`).toBe(p.timer);
      }
      expect(caps.timers).toBe(new Set(fw.filter(p => p.timer).map(p => p.timer)).size);
      expect(caps.channels).toBe(fw.filter(p => p.timer).length);
      // Grenzen wie io_driver in firmware/stm32g431/src/io.cpp
      expect([caps.minHz, caps.maxHz]).toEqual([1, 40000]);
    });
  }

  it('Pinnummern, Namen, Weg, Flasher, Firmware-Ordner und Hinweise', () => {
    expect([stmPin('A', 0), stmPin('B', 0), stmPin('C', 13), stmPin('F', 1)]).toEqual([0, 16, 45, 81]);
    expect([stmPinName(0), stmPinName(27), stmPinName(45), stmPinName(81)]).toEqual(['PA0', 'PB11', 'PC13', 'PF1']);
    for (const id of ['stm32g431-mini', 'stm32g431-weact'] as const) {
      const b = BOARDS[id];
      expect([b.id, b.transport, b.flasher, b.firmware, b.models, b.captureValues]).toEqual([id, 'usb', 'dfu', 'stm32g431', true, G431_CAPTURE_VALUES]);
      expect(boardOf(id)).toBe(b);
      expect(b.captureRate(1000, 8)).toBeUndefined();
      expect(b.captureRate(300, 1)).toContain('1000 Hz geteilt');
      expect(b.captureRate(100, 9)).toContain('höchstens 8');
    }
    expect([BOARDS.esp32s3.flasher, BOARDS.mega2560.flasher, BOARDS.esp32s3.firmware, BOARDS.mega2560.firmware]).toEqual(['esp', 'stk500', 'esp32s3', 'mega2560']);
    const mini = BOARDS['stm32g431-mini'], weact = BOARDS['stm32g431-weact'];
    expect(mini.pinNote(stmPin('B', 14))).toContain('Servo-Ausgang 1');
    expect(mini.pinNote(stmPin('B', 11))).toContain('Motorspannung');
    expect(mini.pinNote(stmPin('B', 5))).toContain('Timer 17');
    expect(weact.pinNote(stmPin('C', 6))).toContain('LED');
    expect(weact.pinNote(stmPin('B', 8))).toContain('BOOT0');
    // Ausgänge über Treiber: kein Eingang; PB8 am WeAct nur Eingang
    expect(ioProblems([blk('T', 'DigitalIn', { Pin: stmPin('B', 14) })], mini.caps).get('T')).toMatch(/^Pin 30 geht nicht/);
    expect(ioProblems([blk('S', 'Servo', { Pin: stmPin('B', 14) }), blk('M', 'PwmOut', { Pin: stmPin('A', 6), Frequenz: 20000 })], mini.caps).size).toBe(0);
    expect(ioProblems([blk('L', 'DigitalOut', { Pin: stmPin('B', 8) })], weact.caps).get('L')).toMatch(/^Pin 24 geht nicht/);
  });

  it('Firmware meldet dieselben Board-Kennungen und hat dieselbe Grenze fürs Aufzeichnen', () => {
    expect(hpp).toContain('"stm32g431-mini"');
    expect(hpp).toContain('"stm32g431-weact"');
    const cmake = readFileSync(resolve(__dirname, '../../firmware/stm32g431/CMakeLists.txt'), 'utf8');
    expect(cmake).toMatch(new RegExp(`MP_CAPTURE_VALUES=${G431_CAPTURE_VALUES}(?!\\d)`));
  });
});
