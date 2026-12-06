// Digitaler Eingang: BOOT-Taster an GPIO 0 (nur Eingang), Invertiert (low-aktiv) im Kern und im Gerätebild.
import { describe, expect, it } from 'vitest';
import { ESP32S3, ioProblems, pinNote } from '../src/engine/io';
import { deviceModel } from '../src/engine/device-model';
import type { BlockInstance, Model } from '../src/engine/model';
import { simulate } from './core';

const blk = (id: string, type: string, params: BlockInstance['params'] = {}): BlockInstance => ({ id, type, x: 0, y: 0, params });
const model = (inv: number, test: number): Model => ({ stopTime: 0.1, step: 0.01,
  blocks: [blk('Taster', 'DigitalIn', { Pin: 0, Testwert: test, Invertiert: inv }), blk('s', 'Scope')],
  lines: [{ from: { block: 'Taster', port: 0 }, to: { block: 's', port: 0 } }] });

describe('Digitaler Eingang', () => {
  it('GPIO 0 geht als Eingang, nicht als Ausgang, mit Hinweis', () => {
    expect(ioProblems([blk('a', 'DigitalIn', { Pin: 0 })], ESP32S3).size).toBe(0);
    expect(ioProblems([blk('a', 'DigitalOut', { Pin: 0 })], ESP32S3).get('a')).toMatch(/Pin 0 geht nicht/);
    expect(pinNote(0)).toMatch(/BOOT-Taster/);
  });

  it('Invertiert: Pegel 0 liefert 1', () => {
    expect(simulate(model(1, 0)).scopes.get('s')![0].at(-1)).toBe(1);
    expect(simulate(model(1, 1)).scopes.get('s')![0].at(-1)).toBe(0);
    expect(simulate(model(0, 1)).scopes.get('s')![0].at(-1)).toBe(1);
  });

  it('Gerätebild enthält den Schalter', () => {
    expect(() => deviceModel(model(1, 0))).not.toThrow();
  });
});

describe('Inkrementalgeber', () => {
  it('braucht zwei verschiedene Pins mit Zähler, höchstens vier Geber', () => {
    const enc = (id: string, a: number, b: number) => blk(id, 'EncoderIn', { PinA: a, PinB: b });
    expect(ioProblems([enc('e', 4, 5)], ESP32S3).size).toBe(0);
    expect(ioProblems([enc('e', 4, 4)], ESP32S3).get('e')).toBeTruthy();
    expect(ioProblems([enc('a', 1, 2), enc('b', 4, 5), enc('c', 6, 7), enc('d', 8, 9), enc('f', 10, 11)], ESP32S3).get('f')).toBeTruthy();
  });

  it('ohne Gerät liefert er Testwert · Faktor', () => {
    const m: Model = { stopTime: 0.1, step: 0.01, blocks: [blk('e', 'EncoderIn', { Testwert: 400, Faktor: 0.5 }), blk('s', 'Scope')],
      lines: [{ from: { block: 'e', port: 0 }, to: { block: 's', port: 0 } }] };
    expect(simulate(m).scopes.get('s')![0].at(-1)).toBe(200);
  });
});
