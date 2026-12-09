// Beispiel aus dem Praktikum (examples/schwebekörper/praktikum-dfrs-strecke.mpm.json, Nachbau von DFRS_Strecke_21b_red.slx):
// Verdichter-Strecke am Arduino Mega, alles auf einer Ebene. Ohne Gerät rechnet das Modell mit den Testwerten der
// Eingänge: Damit prüft der Test die Signalanpassung (A0 → y in cm, A1/A2 → p in Pa, A3 → m1 über die HFM5-Kennlinie,
// Klappe in den drei Stellungen 0°, 30°, 60°) und dass alle Pins am Mega gehen. Den Tacho wertet das Praktikum nicht aus. HW-Test am Aufbau ausstehend.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateIn } from '../src/engine/sim-core';
import { ioProblems } from '../src/engine/io';
import { MEGA2560 } from '../src/engine/boards';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const model = parse(readFileSync(resolve(import.meta.dirname, '../../examples/schwebekörper/praktikum-dfrs-strecke.mpm.json'), 'utf8')).model;
/** Testwert eines Eingangs setzen: Analogeingang als Spannung in V (Messwert 0…4095 ↔ 0…5 V); Klappenstellung 1, 2, 3 */
const withInputs = (inputs: Record<string, number>): Model => ({ ...model, stopTime: 2, blocks: model.blocks.map(b => (b.id in inputs
  ? { ...b, params: { ...b.params, ...(b.type === 'AnalogIn' ? { Testwert: inputs[b.id] / 5 * 4095 } : { Startwert: inputs[b.id] }) } } : b)) });
const last = (r: { recorded: Map<string, number[]> }, id: string) => r.recorded.get(id)!.at(-1)!;

describe('Praktikum: DFRS-Strecke am Arduino Mega', () => {
  it('eine Ebene, Board Mega, Schrittweite 0,1 s, alle Pins am Mega erlaubt', () => {
    expect(model.blocks.some(b => b.type === 'Submodel')).toBe(false);
    expect([model.board, model.step, model.untilStop]).toEqual(['mega2560', 0.1, undefined]);
    expect(ioProblems(model.blocks, MEGA2560)).toEqual(new Map());
    const pins = Object.fromEntries(model.blocks.filter(b => 'Pin' in b.params).map(b => [b.id, b.params.Pin]));
    expect(model.blocks.some(b => b.type === 'PulseIn')).toBe(false); // Tacho bewusst nicht ausgewertet
    expect(pins).toMatchObject({ A0: 54, A1: 55, A2: 56, A3: 57,'Relais_Motor D4': 4, 'PWM Lüfter D5': 5, 'Servo Klappe D9': 9 });
  });

  it('Signalanpassung mit Testwerten: y, p2, p1, m1 wie im Simulink-Modell', async () => {
    const r = simulateIn(dn, withInputs({ A0: 2.5, A1: 1, A2: 1, A3: 2.2739 }));
    const volt = (v: number) => v;   // Testwert → 0…1023 (Arduino) → · 5/1023: wieder die Spannung
    expect(last(r, 'y in cm')).toBeCloseTo(volt(2.5) * 13.8, 6);
    expect(last(r, 'p2 in Pa')).toBeCloseTo(volt(1) * 132.63 - 30.5, 6);
    expect(last(r, 'p1 in Pa')).toBeCloseTo(-(volt(1) * 132.63 - 30.5), 6);
    expect(last(r, 'm1 in kg/h')).toBeCloseTo(30, 1);              // Stützstelle 2,2739 V → 30 kg/h
    // Stellgröße: Sprung 50 → 25 % bei 10 s, hier noch 50 %; floor für To Workspace
    expect(last(r, 'u')).toBe(50);
    expect(last(r, 'To Workspace y')).toBe(Math.floor(volt(2.5) * 13.8));
  });

  it('Klappe: Stellung 1, 2, 3 (Bild auf/ab) gibt 0°, 30°, 60° plus Kalibrierung 90° an den Servo, Start 0°', () => {
    expect([1, 2, 3].map(k => last(simulateIn(dn, withInputs({ Klappenstellung: k })), 'Klappe in °'))).toEqual([90, 120, 150]);
    expect(model.blocks.find(b => b.id === 'Klappenstellung')!.params.Startwert).toBe(1);
  });

  it('Kalibrierung Klappe (0…180°, Start 90° wie DFRS_Strecke_26a) gleicht die Nullstellung aus; Bereiche Eingabe, Regelstrecke, Ausgabe', () => {
    const cal = model.blocks.find(b => b.id === 'Kalibrierung Klappe')!;
    expect([cal.type, cal.params.Startwert, cal.params.Min, cal.params.Max]).toEqual(['VariableValue', 90, 0, 180]);
    expect(last(simulateIn(dn, withInputs({ Klappenstellung: 2, 'Kalibrierung Klappe': 85 })), 'Klappe in °')).toBe(115);
    expect(model.blocks.find(b => b.id === 'Servo Klappe D9')!.params).toMatchObject({ MinPuls: 544, MaxPuls: 2400 });
    expect(model.shapes!.filter(s => s.title).map(s => s.title!.split(':')[0])).toEqual(['Eingabe', 'Regelstrecke', 'Regelstrecke', 'Ausgabe']);
  });

  it('Relais Motor D4 startet eingeschaltet wie in DFRS_Strecke_26a (Handschalter auf der Konstanten 1); Doppelklick schaltet aus', () => {
    expect(simulateIn(dn, withInputs({})).recorded.get('Relais_Motor D4')!.every(v => v === 1)).toBe(true);
    const off = { ...model, blocks: model.blocks.map(b => b.id === 'Switch Ein/Aus' ? { ...b, params: { ...b.params, Stellung: 0 } } : b) };
    expect(simulateIn(dn, off).recorded.get('Relais_Motor D4')!.every(v => v === 0)).toBe(true);
  });

  it('Kennlinie HFM5 hält die Ränder (Clip wie im Original)', async () => {
    expect(last(simulateIn(dn, withInputs({ A3: 0.5 })), 'm1 in kg/h')).toBeGreaterThan(0);
    expect(last(simulateIn(dn, withInputs({ A3: 5 })), 'm1 in kg/h')).toBe(370);
  });
});
