// Stoppzeit inf: in der Modelldatei, im Eingabefeld, im Kern nur als Lauf ohne Ende.
import { describe, expect, it } from 'vitest';
import { trimResult, type SimResult } from '../src/engine/simulator';
import type { Model } from '../src/engine/model';
import { modelOf, modelText, parse, parseStopTime, serialize, showStopTime } from '../src/model-io';
import { simulate } from './core';

const m: Model = { stopTime: Infinity, step: 0.01, buffer: 30, blocks: [{ id: 'k', type: 'Constant', x: 0, y: 0, params: {} }], lines: [] };

describe('Stoppzeit inf', () => {
  it('Eingabe und Anzeige', () => {
    for (const s of ['inf', 'Inf', ' ∞ ', 'INF']) expect(parseStopTime(s)).toBe(Infinity);
    expect(parseStopTime('2,5')).toBe(2.5);
    expect(showStopTime(Infinity)).toBe('inf');
  });
  it('in der Datei als "inf", auch für Rückgängig', () => {
    const text = serialize({ name: 'x', model: m, csharp: '' });
    expect(text).toContain('"stopTime": "inf"');
    expect(parse(text).model).toMatchObject({ stopTime: Infinity, buffer: 30 });
    expect(modelOf(modelText(m)).stopTime).toBe(Infinity);
  });
  it('lässt sich nicht vorab ganz rechnen', () => {
    expect(() => simulate(m)).toThrow(/Stoppzeit inf geht nur in Echtzeit/);
  });
  it('Ringpuffer kürzt alle Reihen gleich', () => {
    const r: SimResult = { t: [...Array(1000).keys()], scopes: new Map([['s', [[...Array(1000).keys()]]]]), recorded: new Map([['a', [...Array(1000).keys()]]]) };
    trimResult(r, 100);
    expect(r.t).toEqual([...Array(100).keys()].map(i => i + 900));
    expect(r.scopes.get('s')![0]).toEqual(r.t);
    expect(r.recorded.get('a')).toEqual(r.t);
  });
});
