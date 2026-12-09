// Modellbau-Servo: Pulsbreite aus dem Winkel (gleiche Rechnung wie mt_servo_us in der Firmware, dort geprüft in
// protocol.test.ts), Pins und Timer am Gerät, Wert für den Ausgang. Der Block selbst zeichnet nur den Winkel auf.
import { describe, expect, it } from 'vitest';
import { ESP32S3, ioPins, ioProblems, servoConfig, servoUs, SERVO_MODE, toOutput, Cap, type IoCaps } from '../src/engine/io';
import type { BlockInstance } from '../src/engine/model';

const servo = (id: string, params: Record<string, number> = {}): BlockInstance => ({ id, type: 'Servo', x: 0, y: 0, params });
const pwm = (id: string, Pin: number, Frequenz: number): BlockInstance => ({ id, type: 'PwmOut', x: 0, y: 0, params: { Pin, Frequenz } });

describe('Modellbau-Servo', () => {
  it('Pulsbreite: 0° = MinPuls, 180° = MaxPuls, dazwischen linear, gerundet und begrenzt', () => {
    expect([0, 90, 180].map(d => servoUs(1000, 2000, d))).toEqual([1000, 1500, 2000]);
    expect(servoUs(1000, 2000, 45)).toBe(1250);
    expect(servoUs(1000, 2000, 1)).toBe(1006);        // 5,56 µs je Grad
    expect(servoUs(1000, 2000, 300)).toBe(2000);      // begrenzt
    expect(servoUs(1000, 2000, -20)).toBe(1000);
    expect(servoUs(500, 2500, 90.4)).toBe(1500);      // auf ganze Grad gerundet
    expect(servoUs(2000, 1000, 1)).toBe(1994);        // umgekehrte Richtung
  });

  it('Standard wie Arduino Servo.write und Simulink „Standard Servo Write“: 0° = 544 µs, 90° = 1472 µs, 180° = 2400 µs', () => {
    const f = ioPins([servo('Klappe')])[0].freq, lo = f % 65536, hi = Math.floor(f / 65536);
    expect([lo, hi]).toEqual([544, 2400]);
    expect([0, 90, 180].map(d => servoUs(lo, hi, d))).toEqual([544, 1472, 2400]);
    // Arduino: map(angle, 0, 180, 544, 2400) rechnet ganzzahlig abgeschnitten, hier gerundet: höchstens 1 µs Unterschied
    for (let d = 0; d <= 180; d++) expect(Math.abs(servoUs(lo, hi, d) - (544 + Math.trunc((2400 - 544) * d / 180)))).toBeLessThanOrEqual(1);
  });

  it('Pins am Gerät: Modus 12, Ausgang, Pulsbreiten im Feld freq; Standard Pin 2', () => {
    expect(ioPins([servo('Klappe')])).toEqual([{ block: 'Klappe', pin: 2, mode: SERVO_MODE, freq: 544 + 2400 * 65536, output: true }]);
    expect(ioPins([servo('K', { Pin: 5, MinPuls: 500, MaxPuls: 2500 })])[0].freq).toBe(servoConfig(500, 2500));
    expect(servoConfig(500, 2500) % 65536).toBe(500);
  });

  it('ESP32-S3: alle Servos teilen sich einen Timer mit 50 Hz, der zählt wie eine weitere PWM-Frequenz', () => {
    expect(ioProblems([servo('S1', { Pin: 2 }), servo('S2', { Pin: 3 }), pwm('Lüfter', 4, 25000 / 2)], ESP32S3).size).toBe(0);
    const four = [1000, 2000, 3000, 4000].map((f, i) => pwm('P' + i, 10 + i, f));
    expect(ioProblems(four, ESP32S3).size).toBe(0);
    const p = ioProblems([...four, servo('S')], ESP32S3);
    expect(p.get('S')).toBe('Das Gerät kann nur 4 verschiedene PWM-Frequenzen gleichzeitig, das Modell braucht 5 (die Servos brauchen einen eigenen Timer mit 50 Hz)');
    // auch ein PWM-Ausgang mit 50 Hz teilt den Timer nicht: andere Auflösung
    expect(ioProblems([pwm('P', 4, 50), servo('S')], ESP32S3).size).toBe(0);
  });

  it('meldet Pulsbreiten außerhalb 400 … 2600 µs, Pins ohne Servo und zu viele Kanäle', () => {
    expect(ioProblems([servo('S', { MinPuls: 300 })], ESP32S3).get('S')).toBe('Pulsbreiten müssen zwischen 400 und 2600 µs liegen');
    expect(ioProblems([servo('S', { Pin: 0 })], ESP32S3).get('S')).toMatch(/^Pin 0 geht nicht als Servo\. Möglich: 1, 2/);
    const nine = Array.from({ length: 9 }, (_, i) => servo('S' + i, { Pin: 1 + i }));
    expect(ioProblems(nine, ESP32S3).get('S0')).toBe('Das Gerät hat nur 8 PWM-Ausgänge (Servos mitgezählt)');
    // ältere Firmware meldet keine Servos
    const old: IoCaps = { ...ESP32S3, pins: ESP32S3.pins.map(p => ({ ...p, caps: p.caps & ~Cap.SERVO })) };
    expect(ioProblems([servo('S')], old).get('S')).toContain('Firmware zu alt');
  });

  it('feste Timer (Gruppen): ein Servo neben einem PWM-Ausgang derselben Gruppe ist ein Konflikt', () => {
    const caps: IoCaps = { timers: 4, channels: 8, minHz: 30, maxHz: 31000, pins: [{ pin: 11, caps: Cap.PWM | Cap.SERVO, group: 1 }, { pin: 12, caps: Cap.PWM | Cap.SERVO, group: 1 }] };
    expect(ioProblems([pwm('P', 11, 25000), servo('S', { Pin: 12 })], caps).get('P')).toBe('Pin 11 (25000 Hz) und Pin 12 (S, Servo, 50 Hz) hängen an demselben Timer und haben immer dieselbe Frequenz');
  });

  it('Wert für den Ausgang: ganze Grad 0 … 180', () => {
    expect([-5, 0, 44.6, 180, 999].map(v => toOutput(SERVO_MODE, v))).toEqual([0, 0, 45, 180, 180]);
  });
});
