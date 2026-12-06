// Einstellbare Parameter als Eingang: herausführen (mit Konstante davor), zurücknehmen (Wert der Konstante wird der
// Parameter), Eingänge zählen und zeichnen, ans Rechnen weitergeben. Rechnen selbst: ParamPortTests.cs und device-model.test.ts.
import { describe, expect, it } from 'vitest';
import { byType } from '../src/engine/library';
import { inputsOf, ownInputsOf, portable, resolve } from '../src/engine/block';
import type { BlockInstance, Diagram } from '../src/engine/model';
import { exposeParam, portOf, shiftPorts, unexposeParam } from '../src/engine/param-ports';
import { openInputs } from '../src/engine/checks';
import { look } from '../src/ui/symbols';
import { structure } from '../src/engine/realtime';
import { expressionsOf, numericParams, problemOf } from '../src/engine/expressions';

const sum = byType.get('Sum')!, gain = byType.get('Gain')!, sat = byType.get('Saturation')!;
// Sprung → Verstärkung → Scope
const diagram = (): Diagram => ({
  blocks: [{ id: 'Sprung', type: 'Step', x: 0, y: 0, params: {} }, { id: 'V', type: 'Gain', x: 100, y: 0, params: { K: 4 } }, { id: 'Scope', type: 'Scope', x: 200, y: 0, params: {} }],
  lines: [{ from: { block: 'Sprung', port: 0 }, to: { block: 'V', port: 0 } }, { from: { block: 'V', port: 0 }, to: { block: 'Scope', port: 0 } }],
});

describe('Parameter als Eingang', () => {
  it('nur einstellbare Zahlen lassen sich herausführen, feste Parameter und Auswahlen nicht', () => {
    expect(portable(gain, 'K')).toBe(true);
    expect(portable(sat, 'Max')).toBe(true);
    expect(portable(sum, 'Vorzeichen2')).toBe(false); // Text, ändert die Zahl der Eingänge
    expect(portable(byType.get('TransportDelay')!, 'Totzeit')).toBe(false); // fest
  });

  it('herausführen: Eingang hinter den eigenen, Konstante mit dem alten Wert davor; das Modell bleibt vollständig verbunden', () => {
    const d = diagram(), v = d.blocks[1];
    const id = exposeParam(d, gain, v, 'K', { x: 10, y: 50 });
    expect(id).toBe('V K');
    expect(v.ports).toEqual(['K']);
    expect(d.blocks.at(-1)).toMatchObject({ id: 'V K', type: 'Constant', params: { Wert: 4 } });
    expect(d.lines.at(-1)).toEqual({ from: { block: 'V K', port: 0 }, to: { block: 'V', port: 1 } });
    expect(inputsOf(gain, resolve(gain, v.params, v.ports))).toBe(2);
    expect(ownInputsOf(gain, resolve(gain, v.params, v.ports))).toBe(1);
    expect(portOf(gain, v, 'K')).toBe(1);
    expect(openInputs(d)).toEqual([]);
    expect(() => exposeParam(d, gain, v, 'K', { x: 0, y: 0 })).toThrow('schon');
  });

  it('zurücknehmen: der Wert der Konstante wird der Parameter, die Konstante geht', () => {
    const d = diagram(), v = d.blocks[1];
    exposeParam(d, gain, v, 'K', { x: 10, y: 50 });
    d.blocks.find(b => b.id === 'V K')!.params.Wert = 7;
    unexposeParam(d, gain, v, 'K');
    expect(v.ports).toBeUndefined();
    expect(v.params.K).toBe(7);
    expect(d.blocks.map(b => b.id)).toEqual(['Sprung', 'V', 'Scope']);
    expect(d.lines.length).toBe(2);
  });

  it('zurücknehmen mit einer anderen Quelle: sie bleibt, nur die Leitung geht; die Eingänge dahinter rücken auf', () => {
    const d = diagram(), s: BlockInstance = { id: 'S', type: 'Saturation', x: 100, y: 100, params: { Min: -1, Max: 1 } };
    d.blocks.push(s);
    exposeParam(d, sat, s, 'Min', { x: 0, y: 0 });
    exposeParam(d, sat, s, 'Max', { x: 0, y: 0 });
    d.lines = d.lines.filter(l => l.to.block !== 'S' || l.to.port !== 1);
    d.lines.push({ from: { block: 'Sprung', port: 0 }, to: { block: 'S', port: 1 } }); // Min vom Sprung
    unexposeParam(d, sat, s, 'Min');
    expect(s.ports).toEqual(['Max']);
    expect(s.params.Min).toBe(-1);
    expect(d.blocks.some(b => b.id === 'Sprung')).toBe(true);
    expect(d.lines.find(l => l.from.block === 'S Max')!.to.port).toBe(1);
  });

  it('ändert sich die Zahl der eigenen Eingänge, behalten die herausgeführten Parameter ihre Quelle', () => {
    const d: Diagram = { blocks: [{ id: 'P', type: 'Product', x: 0, y: 0, params: {} }], lines: [0, 1, 2].map(port => ({ from: { block: 'Q' + port, port: 0 }, to: { block: 'P', port } })) };
    d.blocks[0].ports = ['X'];
    shiftPorts(d, d.blocks[0], 2, 3); // zwei eigene Eingänge → drei: der Parameter rückt von 2 auf 3
    expect(d.lines.map(l => l.to.port)).toEqual([0, 1, 3]);
    shiftPorts(d, d.blocks[0], 3, 1); // drei → einer: Leitungen an 1 und 2 gehen, der Parameter rückt auf 1
    expect(d.lines.map(l => [l.from.block, l.to.port])).toEqual([['Q0', 0], ['Q2', 1]]);
  });

  it('Symbol: zusätzlicher Eingang mit dem Namen des Parameters', () => {
    const plain = look(gain, { K: 4 }), ported = look(gain, { K: 4 }, { K: 4 }, undefined, ['K']);
    expect([plain.ni, ported.ni]).toEqual([1, 2]);
    expect(ported.svg).toContain('class="small port-param"');
    expect(ported.svg).toContain('>K</text>');
    expect(look(gain, { K: 4 }, { K: 4 }, undefined, ['Unbekannt']).ni).toBe(1); // nur Parameter, die es gibt
  });

  it('Ausdruck im herausgeführten Parameter: wird nicht berechnet, kein Fehler, weil der Wert vom Signal kommt', () => {
    const b = { id: 'V', type: 'Gain', x: 0, y: 0, params: { K: '2*c1' }, ports: ['K'] };
    const none = new Map();
    expect(problemOf(b, none)).toBeUndefined();
    expect(numericParams(b, none)).toEqual({});
    expect(expressionsOf({ stopTime: 1, step: 0.1, blocks: [b], lines: [] })).toEqual([]);
    expect(problemOf({ ...b, ports: undefined }, new Map([['2*c1', { scalar: true, error: 'Variable c1 ist nicht definiert' }]]))).toContain('c1');
  });

  it('Echtzeit: Herausführen ändert den Aufbau (Neustart), ein Wert nicht', () => {
    const m = { stopTime: 1, step: 0.01, ...diagram() };
    const a = structure(m);
    m.blocks[1].params.K = 5;
    expect(structure(m)).toBe(a);
    m.blocks[1].ports = ['K'];
    expect(structure(m)).not.toBe(a);
  });
});
