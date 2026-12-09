// Wertebereiche der Hardware-Blöcke im Eigenschaftenfenster: jeder Block hat einen, und die Zahlen stimmen mit der
// Firmware überein (mt_io_max in firmware/common/mt_protocol.h: Digitalausgang 1, RGB 255, Servo 180 Grad, sonst 12 Bit).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { library, byType } from '../src/engine/library';
import { rangeOf } from '../src/engine/block';

const header = readFileSync(resolve(__dirname, '../../firmware/common/mt_protocol.h'), 'utf8');

describe('Wertebereiche der Hardware-Blöcke', () => {
  it('jeder Hardware-Block nennt seinen Wertebereich', () => {
    const hw = library.filter(b => b.category === 'Hardware');
    expect(hw.length).toBeGreaterThan(5);
    for (const b of hw) expect(rangeOf(b, {}), b.type).toMatch(/\S/);
  });

  it('die Zahlen sind die der Firmware', () => {
    expect(header).toMatch(/mode == MT_IO_DO \? 1 : mt_io_rgb\(mode\) \? 255 : mode == MT_IO_SERVO \? 180 : 4095/);
    expect(byType.get('PwmOut')!.range).toContain('0 … 4095');
    expect(byType.get('AnalogIn')!.range).toContain('0 … 4095');
    expect(byType.get('RgbLed')!.range).toContain('0 … 255');
    expect(byType.get('DigitalOut')!.range).toContain('0,5');
    // Servo: der Text folgt den eingestellten Pulsbreiten
    const servo = byType.get('Servo')!;
    expect(rangeOf(servo, {})).toContain('0 … 180° → 0,544 … 2,4 ms');   // wie die Arduino-Servo-Bibliothek
    expect(rangeOf(servo, { MinPuls: 500, MaxPuls: 2500 })).toContain('0,5 … 2,5 ms');
    expect(rangeOf(servo, { MinPuls: 2000, MaxPuls: 1250 })).toContain('2,0 … 1,25 ms');
    // Analoger Eingang: Max steht standardmäßig auf dem größten Messwert
    expect(byType.get('AnalogIn')!.params.find(p => p.name === 'Max')!.default).toBe(4095);
  });
});
