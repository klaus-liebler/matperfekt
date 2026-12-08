import { describe, expect, it } from 'vitest';
import type { BlockInstance, Diagram, Line, Model } from '../src/engine/model';
import { Simulator } from './core';
import { allBlocks, flatten, isOutport, maskVars, outportName, portsOf, reconnect, substitute } from '../src/engine/submodel';
import { expressionsOf, withValues, workspaceSignals } from '../src/engine/expressions';
import { syncEvaluator } from '../src/csharp/dotnet';
import { deviceModel } from '../src/engine/device-model';

const blk = (id: string, type: string, params: BlockInstance['params'] = {}, sub?: Diagram): BlockInstance => ({ id, type, x: 0, y: 0, params, ...(sub ? { sub } : {}) });
const ln = (a: string, b: string, from = 0, to = 0): Line => ({ from: { block: a, port: from }, to: { block: b, port: to } });

/** Strecke als Submodell: zwei Eingänge (Stellgröße, Störung), zwei Ausgänge (y, 2·y) */
const plant = (inner: Diagram['blocks'] = [blk('PT1', 'PT1', { K: 1, T: 0.5 })]): Diagram => ({
  blocks: [blk('u', 'SubIn', { Nummer: 1 }), blk('z', 'SubIn', { Nummer: 2 }), blk('Summe', 'Sum', { Vorzeichen2: 1 }), ...inner,
    blk('Doppelt', 'Gain', { K: 2 }), blk('y', 'SubOut', { Nummer: 1 }), blk('y2', 'SubOut', { Nummer: 2 })],
  lines: [ln('u', 'Summe'), ln('z', 'Summe', 0, 1), ln('Summe', inner[0].id), ln(inner[0].id, 'y'), ln(inner[0].id, 'Doppelt'), ln('Doppelt', 'y2')],
});

describe('Submodelle', () => {
  it('rechnet wie dasselbe Modell ohne Submodell', () => {
    const outer = (p: Diagram): Model => ({ stopTime: 3, step: 0.01, blocks: [blk('Soll', 'Step', { Zeit: 0.5 }), blk('Stoer', 'Constant', { Wert: 0.2 }), blk('Strecke', 'Submodel', {}, p), blk('Scope', 'Scope', { Eingaenge: 2 })],
      lines: [ln('Soll', 'Strecke'), ln('Stoer', 'Strecke', 0, 1), ln('Strecke', 'Scope'), ln('Strecke', 'Scope', 1, 1)] });
    const m = outer(plant()), f = flatten(m);
    expect(f.blocks.map(b => b.id)).toEqual(['Soll', 'Stoer', 'Strecke/u', 'Strecke/z', 'Strecke/Summe', 'Strecke/PT1', 'Strecke/Doppelt', 'Strecke/y', 'Strecke/y2', 'Scope']);
    expect(f.lines.some(l => l.from.block === 'Strecke/y2' && l.to.block === 'Scope' && l.to.port === 1)).toBe(true);
    const [y, y2] = new Simulator(f).run().scopes.get('Scope')!;
    const flat: Model = { stopTime: 3, step: 0.01, blocks: [blk('Soll', 'Step', { Zeit: 0.5 }), blk('Stoer', 'Constant', { Wert: 0.2 }), blk('S', 'Sum', { Vorzeichen2: 1 }), blk('P', 'PT1', { K: 1, T: 0.5 }), blk('G', 'Gain', { K: 2 }), blk('Scope', 'Scope', { Eingaenge: 2 })],
      lines: [ln('Soll', 'S'), ln('Stoer', 'S', 0, 1), ln('S', 'P'), ln('P', 'Scope'), ln('P', 'G'), ln('G', 'Scope', 0, 1)] };
    const [ry, ry2] = new Simulator(flat).run().scopes.get('Scope')!;
    expect(y).toEqual(ry);
    expect(y2).toEqual(ry2);
    expect(y.at(-1)).toBeCloseTo(1.2 * (1 - Math.exp(-5)), 2);
  });

  it('löst verschachtelte Submodelle auf und nummeriert Ports nach "Nummer"', () => {
    const inner: Diagram = { blocks: [blk('b', 'SubIn', { Nummer: 2 }), blk('a', 'SubIn', { Nummer: 1 }), blk('Diff', 'Sum', { Vorzeichen2: -1 }), blk('o', 'SubOut', { Nummer: 1 })],
      lines: [ln('a', 'Diff'), ln('b', 'Diff', 0, 1), ln('Diff', 'o')] };
    const middle: Diagram = { blocks: [blk('e1', 'SubIn', { Nummer: 1 }), blk('e2', 'SubIn', { Nummer: 2 }), blk('Innen', 'Submodel', {}, inner), blk('r', 'SubOut', { Nummer: 1 })],
      lines: [ln('e1', 'Innen'), ln('e2', 'Innen', 0, 1), ln('Innen', 'r')] };
    expect(portsOf(inner).in.map(b => b.id)).toEqual(['a', 'b']);
    const m: Model = { stopTime: 0.1, step: 0.1, blocks: [blk('A', 'Constant', { Wert: 5 }), blk('B', 'Constant', { Wert: 2 }), blk('Mitte', 'Submodel', {}, middle), blk('Out', 'ToWorkspace', { Variable: 'x' })],
      lines: [ln('A', 'Mitte'), ln('B', 'Mitte', 0, 1), ln('Mitte', 'Out')] };
    expect(allBlocks(m).map(p => p.key)).toContain('Mitte/Innen/Diff');
    expect(new Simulator(flatten(m)).run().recorded.get('Out')![0]).toBe(3);
  });

  it('erkennt eine algebraische Schleife durch das Submodell hindurch', () => {
    const pass: Diagram = { blocks: [blk('i', 'SubIn', { Nummer: 1 }), blk('K', 'Gain', { K: 0.5 }), blk('o', 'SubOut', { Nummer: 1 })], lines: [ln('i', 'K'), ln('K', 'o')] };
    const m: Model = { stopTime: 1, step: 0.1, blocks: [blk('U', 'Constant'), blk('S', 'Sum', { Vorzeichen2: -1 }), blk('Sub', 'Submodel', {}, pass)], lines: [ln('U', 'S'), ln('S', 'Sub'), ln('Sub', 'S', 0, 1)] };
    expect(() => new Simulator(flatten(m)).run()).toThrow(/Algebraische Schleife/);
  });

  it('nicht verbundene Ports und leere Submodelle stören nicht', () => {
    const m: Model = { stopTime: 0.2, step: 0.1, blocks: [blk('Leer', 'Submodel', {}, { blocks: [], lines: [] }), blk('Halb', 'Submodel', {}, plant()), blk('W', 'ToWorkspace')], lines: [ln('Halb', 'W', 1)] };
    expect(new Simulator(flatten(m)).run().recorded.get('W')).toEqual([0, 0, 0]);
  });

  it('passt die Leitungen außen an, wenn sich die Ports ändern', () => {
    const p = plant(), parent: Diagram = { blocks: [blk('Sub', 'Submodel', {}, p), blk('A', 'Constant'), blk('B', 'Constant'), blk('W', 'ToWorkspace'), blk('V', 'ToWorkspace')],
      lines: [ln('A', 'Sub'), ln('B', 'Sub', 0, 1), ln('Sub', 'W'), ln('Sub', 'V', 1)] };
    const old = portsOf(p);
    p.blocks = p.blocks.filter(b => b.id !== 'u');          // erster Eingang gelöscht
    p.blocks.find(b => b.id === 'y')!.params.Nummer = 3;     // Ausgänge getauscht
    reconnect(parent, 'Sub', old, portsOf(p));
    expect(parent.lines.map(l => `${l.from.block}:${l.from.port}>${l.to.block}:${l.to.port}`)).toEqual(['B:0>Sub:0', 'Sub:1>W:0', 'Sub:0>V:0']);
  });

  it('meldet doppelte Namen nach dem Auflösen', () => {
    const m: Model = { stopTime: 1, step: 0.1, blocks: [blk('Sub', 'Submodel', {}, { blocks: [blk('K', 'Gain')], lines: [] }), blk('Sub/K', 'Gain')], lines: [] };
    expect(() => flatten(m)).toThrow(/Sub\/K/);
  });
});

describe('Outport-Logging', () => {
  it('Ausgänge im obersten Modell kommen unter ihrem Namen in den Workspace, innere nicht', () => {
    const m: Model = { stopTime: 1, step: 0.01, blocks: [blk('Soll', 'Step', { Zeit: 0 }), blk('Strecke', 'Submodel', {}, plant()), blk('Regelgröße', 'SubOut'), blk('2 y', 'SubOut', { Nummer: 2 })],
      lines: [ln('Soll', 'Strecke'), ln('Strecke', 'Regelgröße'), ln('Strecke', '2 y', 1)] };
    const f = flatten(m), r = new Simulator(f).run(), ws = workspaceSignals(f, r);
    expect(Object.keys(ws)).toEqual(['Regelgröße', '_2_y']);
    expect(ws.Regelgröße.at(-1)).toBeCloseTo(1 - Math.exp(-2), 3);
    expect(ws._2_y.at(-1)).toBeCloseTo(2 * ws.Regelgröße.at(-1)!, 12);
    expect([isOutport({ id: 'Strecke/y', type: 'SubOut' }), outportName('Ausgang 1'), outportName('Wert')]).toEqual([false, 'Ausgang_1', 'Wert']);
    // Auch auf dem Gerät: der Ausgang ist ein aufgezeichnetes Signal
    expect(deviceModel(f).recorders).toEqual(['Regelgröße', '2 y']);
  });
});

describe('Goto/From', () => {
  it('ersetzt Goto und From durch Leitungen, lokal je Ebene und global', () => {
    // Oben: Sprung → Goto "w" (lokal), From "w" → Gain; im Submodell ein From "g" auf ein globales Goto
    const sub: Diagram = { blocks: [blk('f', 'From', { Name: 'g' }), blk('k', 'Gain', { K: 3 }), blk('y', 'SubOut', { Nummer: 1 })], lines: [ln('f', 'k'), ln('k', 'y')] };
    const m: Model = { stopTime: 1, step: 0.1, blocks: [blk('u', 'Step', { Zeit: 0 }), blk('G', 'Goto', { Name: 'w' }), blk('F', 'From', { Name: 'w' }), blk('k', 'Gain', { K: 2 }),
      blk('G2', 'Goto', { Name: 'g', Sichtbarkeit: 1 }), blk('S', 'Submodel', {}, sub), blk('a', 'ToWorkspace', { Variable: 'a' }), blk('b', 'ToWorkspace', { Variable: 'b' })],
    lines: [ln('u', 'G'), ln('F', 'k'), ln('k', 'a'), ln('u', 'G2'), ln('S', 'b')] };
    const f = flatten(m);
    expect(f.blocks.some(b => b.type === 'Goto' || b.type === 'From')).toBe(false);
    expect(f.lines).toContainEqual(ln('u', 'k'));
    expect(f.lines).toContainEqual(ln('u', 'S/k'));
    const r = new Simulator(f).run();
    expect(r.recorded.get('a')!.at(-1)).toBe(2);
    expect(r.recorded.get('b')!.at(-1)).toBe(3);
  });

  it('meldet fehlende und doppelte Gotos; ein lokales Goto gilt nicht im Submodell', () => {
    const sub: Diagram = { blocks: [blk('f', 'From', { Name: 'w' }), blk('y', 'SubOut', { Nummer: 1 })], lines: [ln('f', 'y')] };
    const local: Model = { stopTime: 1, step: 0.1, blocks: [blk('u', 'Step'), blk('G', 'Goto', { Name: 'w' }), blk('S', 'Submodel', {}, sub)], lines: [ln('u', 'G')] };
    expect(() => flatten(local)).toThrow('From "w": kein Goto mit diesem Namen');
    const twice: Model = { stopTime: 1, step: 0.1, blocks: [blk('u', 'Step'), blk('G', 'Goto', { Name: 'w' }), blk('H', 'Goto', { Name: 'w' })], lines: [ln('u', 'G'), ln('u', 'H')] };
    expect(() => flatten(twice)).toThrow('Goto "w" gibt es zweimal');
    // Offenes Goto: der From-Ausgang bleibt ohne Quelle
    const open: Model = { stopTime: 1, step: 0.1, blocks: [blk('G', 'Goto'), blk('F', 'From'), blk('w', 'ToWorkspace')], lines: [ln('F', 'w')] };
    expect(flatten(open).lines).toEqual([]);
  });
});

// Masken (wie der Mask Editor in Simulink): Parameter am Submodell-Block, innen als Variable benutzt
const evaluate = await syncEvaluator();
const run = (m: Model) => { const f = flatten(m); return new Simulator(withValues(f, evaluate(expressionsOf(f)))).run(); };
/** Verstärker mit Maske: Parameter K, innen Gain mit dem Ausdruck gain */
const amp = (gain: string, params: BlockInstance['params']): BlockInstance => ({ ...blk('Amp', 'Submodel', params, {
  blocks: [blk('i', 'SubIn', { Nummer: 1 }), blk('G', 'Gain', { K: gain }), blk('o', 'SubOut', { Nummer: 1 })], lines: [ln('i', 'G'), ln('G', 'o')] }), mask: { params: [{ name: 'K', label: 'Verstärkung' }], text: 'K' } });

describe('Masken', () => {
  it('setzt die Maskenparameter in die Ausdrücke innen ein', () => {
    expect(substitute('2*K + Kp - Sqrt(K) + a.K', new Map([['K', '(3+1)'], ['Sqrt', 'x']]))).toBe('2*(3+1) + Kp - Sqrt((3+1)) + a.K');
    expect([...maskVars({ params: [{ name: 'K' }, { name: 'v' }, { name: 'n' }, { name: 'fehlt' }] }, { K: 'Kp/2', v: [1, 2], n: -1 })]).toEqual([['K', '(Kp/2)'], ['v', '([1 2])'], ['n', '(-1)'], ['fehlt', '0']]);
    const m: Model = { stopTime: 0.1, step: 0.1, blocks: [blk('U', 'Constant', { Wert: 1 }), amp('2*K', { K: '1.5+1' }), blk('W', 'ToWorkspace')], lines: [ln('U', 'Amp'), ln('Amp', 'W')] };
    expect(flatten(m).blocks.find(b => b.id === 'Amp/G')!.params.K).toBe('2*(1.5+1)');
    expect(run(m).recorded.get('W')![0]).toBe(5);
  });

  it('jede Instanz hat ihre eigenen Werte; innere Masken sehen die äußeren', () => {
    const a = { ...amp('K', { K: 2 }), id: 'A' }, b = { ...amp('K', { K: 7 }), id: 'B' };
    // Außen: Maske mit K = 3; innen ein maskierter Verstärker mit K = K + 1 und dem Ausdruck 2*K → 2·(3 + 1) = 8
    const outer: BlockInstance = { ...blk('Aussen', 'Submodel', { K: 3 }, { blocks: [blk('i', 'SubIn', { Nummer: 1 }), amp('2*K', { K: 'K+1' }), blk('o', 'SubOut', { Nummer: 1 })],
      lines: [ln('i', 'Amp'), ln('Amp', 'o')] }), mask: { params: [{ name: 'K' }] } };
    const m: Model = { stopTime: 0.1, step: 0.1, blocks: [blk('U', 'Constant', { Wert: 1 }), a, b, outer, blk('WA', 'ToWorkspace'), blk('WB', 'ToWorkspace'), blk('WC', 'ToWorkspace')],
      lines: [ln('U', 'A'), ln('U', 'B'), ln('U', 'Aussen'), ln('A', 'WA'), ln('B', 'WB'), ln('Aussen', 'WC')] };
    const r = run(m);
    expect([r.recorded.get('WA')![0], r.recorded.get('WB')![0], r.recorded.get('WC')![0]]).toEqual([2, 7, 8]);
    expect(flatten(m).blocks.find(b => b.id === 'Aussen/Amp/G')!.params.K).toBe('2*(3+1)');
  });
});
