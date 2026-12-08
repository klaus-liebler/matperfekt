// Pins wie auf der Platine (D11, A0) mit Port und Timer, PWM des Arduino Mega wie analogWrite im Arduino-Kern:
// Frequenz 0 = Arduino-Standard des Timers, Werte 0…4095 auf 8 Bit gerundet, 0 dauernd LOW, 255 dauernd HIGH.
// Beispiel für die Hilfe (docs/arduino-mega.md, Abschnitt „Pins und PWM“).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARDS, MEGA2560, MEGA_PORT, MEGA_PWM, MEGA_STD_HZ, megaTimer, pinChoices, pwm8 } from '../src/engine/boards';
import { Cap, ESP32S3, ioPins, PWM_HZ } from '../src/engine/io';
import type { BlockInstance } from '../src/engine/model';

const mega = BOARDS.mega2560;
const blk = (id: string, type: string, params: Record<string, number>): BlockInstance => ({ id, type, x: 0, y: 0, params });
const io = readFileSync(resolve(__dirname, '../../firmware/mega2560/src/io.cpp'), 'utf8');

describe('Arduino Mega: Pinnamen', () => {
  it('A0 ist Pin 54 (PF0), D11 ist PB5 an Timer 1', () => {
    expect([mega.pinName(54), mega.pinName(69), mega.pinName(11), mega.pinName(2)]).toEqual(['A0', 'A15', 'D11', 'D2']);
    expect(mega.pinLabel(54)).toBe('A0 · PF0');
    expect(mega.pinLabel(62)).toBe('A8 · PK0');
    expect(mega.pinLabel(11)).toBe('D11 · PB5 · Timer 1, 490 Hz');
    expect(mega.pinLabel(13)).toBe('D13 · PB7 · Timer 0, 977 Hz');
    expect(mega.pinLabel(22)).toBe('D22 · PA0');
    expect(MEGA_PORT).toHaveLength(70);
    expect(megaTimer(11)).toBe(1);
    expect(megaTimer(22)).toBeUndefined();
  });

  it('Hinweis zum Pin: analoger Eingang mit 10 Bit, PWM-Pins mit Standardfrequenz und Partnern am Timer', () => {
    expect(mega.pinNote(54)).toContain('A0 ist Pin 54 (PF0): analoger Eingang mit 10 Bit');
    expect(mega.pinNote(11)).toBe('PWM an Timer 1: Arduino-Standard 490 Hz, eigene Frequenz 1 Hz … 40 kHz möglich. Teilt die Frequenz mit D12');
    expect(mega.pinNote(9, Cap.SERVO)).toMatch(/^Servo an D9: Pulse 50 Hz aus Timer 5/);
    expect(mega.pinNote(9, Cap.SERVO)).not.toContain('490');
    expect(mega.pinNote(4)).toContain('Timer 0 zählt auch millis(), Frequenz fest');
    expect(mega.pinNote(13)).toMatch(/^An D13 sitzt die LED „L“ der Platine\. PWM an Timer 0/);
  });

  it('Auswahl im Eigenschaftenfenster: nur passende Pins, PWM nach Timer gruppiert', () => {
    const pwm = pinChoices(mega, Cap.PWM);
    expect(pwm.map(g => g.group)).toEqual([
      'Timer 3 · Standard 490 Hz (gleiche Frequenz)', 'Timer 0 · Standard 977 Hz, fest (gleiche Frequenz)', 'Timer 4 · Standard 490 Hz (gleiche Frequenz)',
      'Timer 2 · Standard 490 Hz, fest (gleiche Frequenz)', 'Timer 1 · Standard 490 Hz (gleiche Frequenz)', 'Timer 5 · Standard 490 Hz (gleiche Frequenz)']);
    expect(pwm.find(g => g.group.startsWith('Timer 1'))!.pins).toEqual([{ pin: 11, label: 'D11 · PB5 · Timer 1, 490 Hz' }, { pin: 12, label: 'D12 · PB6 · Timer 1, 490 Hz' }]);
    expect(pwm.find(g => g.group.startsWith('Timer 5'))!.pins[0].label).toBe('D44 · PL5 · Timer 5, 490 Hz (nicht mit Servos)');
    // Servo: Pulse aus Timer 5 an jedem Pin, keine PWM-Frequenz in der Auswahl
    const servo = pinChoices(mega, Cap.SERVO).flatMap(g => g.pins);
    expect(servo.find(p => p.pin === 9)!.label).toBe('D9 · PH6 · Servo 50 Hz (Timer 5)');
    expect(servo.find(p => p.pin === 54)!.label).toBe('A0 · PF0 · Servo 50 Hz (Timer 5)');
    expect(pinChoices(mega, Cap.DO).flatMap(g => g.pins).find(p => p.pin === 11)!.label).toBe('D11 · PB5');
    const ai = pinChoices(mega, Cap.AI);
    expect(ai).toHaveLength(1);
    expect(ai[0].pins.map(p => p.label).slice(0, 2)).toEqual(['A0 · PF0', 'A1 · PF1']);
    // ESP32-S3 und STM32G431: GPIO-Nummer mit ADC-Kanal bzw. Port mit Timer
    expect(BOARDS.esp32s3.pinLabel(4)).toBe('GPIO 4 · ADC1 Kanal 3');
    expect(BOARDS['stm32g431-weact'].pinLabel(6)).toBe('PA6 · Timer 3');
    expect(BOARDS.esp32s3.pinTag(4)).toBe('4');
  });
});

describe('Arduino Mega: PWM wie analogWrite', () => {
  it('Standardfrequenzen wie init() in wiring.c: Timer 0 Fast-PWM 976,6 Hz, sonst phasenkorrekt 490,2 Hz', () => {
    expect(MEGA_STD_HZ[0]).toBeCloseTo(976.5625, 4);
    for (const t of [1, 2, 3, 4, 5]) expect(MEGA_STD_HZ[t]).toBeCloseTo(490.196, 3);
    expect(MEGA_PWM).toEqual({ 0: [4, 13], 1: [11, 12], 2: [9, 10], 3: [2, 3, 5], 4: [6, 7, 8], 5: [44, 45, 46] });
    expect(Object.entries(MEGA2560.std!).filter(([, s]) => s.fixed).map(([t]) => +t)).toEqual([0, 2]);
  });

  it('Wert 0…4095 auf 8 Bit gerundet: 0 → 0 (dauernd LOW), 4095 → 255 (dauernd HIGH)', () => {
    expect([0, 8, 9, 2047, 2048, 4080, 4095, 5000, -3].map(pwm8)).toEqual([0, 0, 1, 127, 128, 254, 255, 255, 0]);
    // Firmware rechnet genauso (mt_pwm8) und schreibt mit analogWrite
    expect(io).toMatch(/\* 255 \+ 2047\) \/ 4095/);
    expect(io).toMatch(/analogWrite\(c->pin, mt_pwm8\(v\)\)/);
    expect(io).toMatch(/_BV\(WGM10\); \*t->tccrb = _BV\(CS11\) \| _BV\(CS10\)/);
  });

  it('Frequenz 0 bleibt beim Mega 0 (Standard), beim ESP32-S3 wird sie 1000 Hz', () => {
    const b = [blk('L', 'PwmOut', { Pin: 11 })];
    expect(ioPins(b, MEGA2560)[0].freq).toBe(0);
    expect(ioPins(b, ESP32S3)[0].freq).toBe(PWM_HZ);
    expect(ioPins(b)[0].freq).toBe(PWM_HZ);
    expect(ioPins([blk('L', 'PwmOut', { Pin: 11, Frequenz: 25000 })], MEGA2560)[0].freq).toBe(25000);
  });

});
