// Beispiel aus dem Praktikum (examples/modelle/praktikum-dfrs-strecke.mpm.json, Nachbau von DFRS_Strecke_21b_red.slx):
// Verdichter-Strecke am Arduino Mega, alles auf einer Ebene. Ohne Gerät rechnet das Modell mit den Testwerten der
// Eingänge: Damit prüft der Test die Signalanpassung (A0 → y in cm, A1/A2 → p in Pa, A3 → m1 über die HFM5-Kennlinie,
// Tacho → n mit der Mittelung wie im Original) und dass alle Pins am Mega gehen. HW-Test am Aufbau ausstehend.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateIn } from '../src/engine/sim-core';
import { ioProblems } from '../src/engine/io';
import { MEGA2560 } from '../src/engine/boards';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const model = parse(readFileSync(resolve(import.meta.dirname, '../../examples/modelle/praktikum-dfrs-strecke.mpm.json'), 'utf8')).model;
/** Testwert eines Eingangs setzen: Analogeingang als Spannung in V (Messwert 0…4095 ↔ 0…5 V), Tacho in 1/min */
const withInputs = (inputs: Record<string, number>): Model => ({ ...model, stopTime: 2, blocks: model.blocks.map(b => (b.id in inputs
  ? { ...b, params: { ...b.params, Testwert: b.type === 'AnalogIn' ? inputs[b.id] / 5 * 4095 : inputs[b.id] } } : b)) });
const last = (r: { recorded: Map<string, number[]> }, id: string) => r.recorded.get(id)!.at(-1)!;

describe('Praktikum: DFRS-Strecke am Arduino Mega', () => {
  it('eine Ebene, Board Mega, Schrittweite 0,1 s, alle Pins am Mega erlaubt', () => {
    expect(model.blocks.some(b => b.type === 'Submodel')).toBe(false);
    expect([model.board, model.step, model.untilStop]).toEqual(['mega2560', 0.1, undefined]);
    expect(ioProblems(model.blocks, MEGA2560)).toEqual(new Map());
    const pins = Object.fromEntries(model.blocks.filter(b => 'Pin' in b.params).map(b => [b.id, b.params.Pin]));
    expect(pins).toMatchObject({ A0: 54, A1: 55, A2: 56, A3: 57, 'Tachometer D2': 2, 'Relais_Motor D4': 4, 'PWM Lüfter D5': 5, 'Servo Klappe D9': 9 });
  });

  it('Signalanpassung mit Testwerten: y, p2, p1, m1 und n wie im Simulink-Modell', async () => {
    const r = simulateIn(dn, withInputs({ A0: 2.5, A1: 1, A2: 1, A3: 2.2739, 'Tachometer D2': 3000 }));
    const volt = (v: number) => v;   // Testwert → 0…1023 (Arduino) → · 5/1023: wieder die Spannung
    expect(last(r, 'y in cm')).toBeCloseTo(volt(2.5) * 13.8, 6);
    expect(last(r, 'p2 in Pa')).toBeCloseTo(volt(1) * 132.63 - 30.5, 6);
    expect(last(r, 'p1 in Pa')).toBeCloseTo(-(volt(1) * 132.63 - 30.5), 6);
    expect(last(r, 'm1 in kg/h')).toBeCloseTo(30, 1);              // Stützstelle 2,2739 V → 30 kg/h
    expect(last(r, 'n in rpm')).toBeCloseTo(3 * 3000 * 0.25 * 0.5, 6); // drei Werte addiert, · 0,25 · 0,5 (wie Original)
    // Stellgröße: Sprung 50 → 25 % bei 10 s, hier noch 50 %; floor für To Workspace
    expect(last(r, 'u')).toBe(50);
    expect(last(r, 'To Workspace y')).toBe(Math.floor(volt(2.5) * 13.8));
  });

  it('Kennlinie HFM5 hält die Ränder (Clip wie im Original)', async () => {
    expect(last(simulateIn(dn, withInputs({ A3: 0.5 })), 'm1 in kg/h')).toBeGreaterThan(0);
    expect(last(simulateIn(dn, withInputs({ A3: 5 })), 'm1 in kg/h')).toBe(370);
  });
});
