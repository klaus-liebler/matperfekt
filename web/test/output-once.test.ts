import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newTwin, outputsOf, twinMessage } from '../src/engine/output-once';
import { parse } from '../src/model-io';
import type { BlockInstance, Model } from '../src/engine/model';

const B = (id: string, type: string, params: BlockInstance['params'] = {}, more: Partial<BlockInstance> = {}): BlockInstance => ({ id, type, x: 0, y: 0, params, ...more });
const M = (...blocks: BlockInstance[]): Model => ({ stopTime: 1, step: 0.1, blocks, lines: [] });
const twin = (after: Model, before?: Model) => newTwin(outputsOf(after), before && outputsOf(before));
const sub = (id: string, ...blocks: BlockInstance[]) => B(id, 'Submodel', {}, { sub: { blocks, lines: [] } });
const TOP = 'Modell enthält bereits eine Instanz dieses Ausgangs!';

describe('Hardware-Ausgang nur einmal je Modell', () => {
  it('Einfügen: zweiter Block am selben Pin, auch anderer Art und mit Standardpin', () => {
    const before = M(B('A', 'DigitalOut', { Pin: 4 }));
    expect(twin(M(...before.blocks, B('B', 'DigitalOut', { Pin: 4 })), before)?.message).toBe(TOP);
    expect(twin(M(...before.blocks, B('B', 'PwmOut', { Pin: 4 })), before)).toMatchObject({ existing: { key: 'A' }, added: { key: 'B' } });
    expect(twin(M(B('A', 'DigitalOut'), B('B', 'PwmOut')))?.message).toBe(TOP);
    expect(twin(M(B('A', 'Servo', { Pin: 48 }), B('B', 'RgbLed')))?.added.output).toBe('Pin 48');
  });
  it('erlaubt: andere Pins, eine RGB-LED (drei Kanäle), Eingänge', () => {
    expect(twin(M(B('A', 'DigitalOut', { Pin: 4 }), B('B', 'DigitalOut', { Pin: 5 }), B('L', 'RgbLed')))).toBeUndefined();
    expect(twin(M(B('A', 'DigitalIn', { Pin: 4 }), B('B', 'DigitalIn', { Pin: 4 })))).toBeUndefined();
  });
  it('nennt das Submodell mit Pfad, wenn die vorhandene Instanz darin steckt', () => {
    const before = M(sub('Antrieb', B('M', 'PwmOut', { Pin: 4 })));
    expect(twin(M(...before.blocks, B('B', 'DigitalOut', { Pin: 4 })), before)?.message).toBe('Modell enthält bereits eine Instanz dieses Ausgangs im Submodell Antrieb!');
    const deep = M(sub('Anlage', sub('Antrieb', B('M', 'PwmOut', { Pin: 4 }))));
    expect(twin(M(B('B', 'DigitalOut', { Pin: 4 }), ...deep.blocks), deep)?.message).toBe(twinMessage(['Anlage', 'Antrieb']));
    // die vorhandene Instanz liegt oben, die neue im Submodell
    const top = M(B('A', 'DigitalOut', { Pin: 4 }), sub('S'));
    expect(twin(M(top.blocks[0], sub('S', B('B', 'DigitalOut', { Pin: 4 }))), top)?.message).toBe(TOP);
  });
  it('Submodell mit Ausgang verdoppeln', () => {
    const before = M(sub('Antrieb', B('M', 'PwmOut', { Pin: 4 }))), copy = { ...structuredClone(before.blocks[0]), id: 'Antrieb1' };
    expect(twin(M(...before.blocks, copy), before)).toMatchObject({ added: { key: 'Antrieb1/M' }, message: twinMessage(['Antrieb']) });
  });
  it('Parameter: Pin auf einen belegten ändern; Maske setzt den Pin', () => {
    const before = M(B('A', 'DigitalOut', { Pin: 4 }), B('B', 'DigitalOut', { Pin: 5 }));
    expect(twin(M(B('A', 'DigitalOut', { Pin: 5 }), before.blocks[1]), before)).toMatchObject({ existing: { key: 'B' }, added: { key: 'A' } });
    const values = new Map([['(5)', { value: [5], scalar: true }], ['p', { value: [5], scalar: true }], ['5', { value: [5], scalar: true }]]);
    const masked = (p: number) => M(B('A', 'DigitalOut', { Pin: 5 }), { ...sub('S', B('B', 'DigitalOut', { Pin: 'p' })), mask: { params: [{ name: 'p' }], text: '' }, params: { p } } as BlockInstance);
    expect(newTwin(outputsOf(masked(5), values))?.added.key).toBe('S/B');
    expect(newTwin(outputsOf(masked(6), values))).toBeUndefined();   // noch nicht berechnet: kein Standardpin annehmen
  });
  it('ein schon doppeltes Modell bleibt bearbeitbar, ein dritter Block geht nicht', () => {
    const bad = M(B('A', 'DigitalOut', { Pin: 4 }), B('B', 'DigitalOut', { Pin: 4 }));
    expect(twin(bad)?.message).toBe(TOP);
    expect(twin(M(...bad.blocks, B('G', 'Gain')), bad)).toBeUndefined();
    expect(twin(M(...bad.blocks, B('C', 'DigitalOut', { Pin: 4 })), bad)).toBeDefined();
  });
  it('die mitgelieferten Beispiele haben keinen doppelten Ausgang', () => {
    const dir = '../examples', files = readdirSync(dir, { recursive: true }).map(String).filter(f => f.endsWith('.mpm.json'));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect([f, newTwin(outputsOf(parse(readFileSync(`${dir}/${f}`, 'utf8')).model))]).toEqual([f, undefined]);
  });
});
