import { describe, expect, it } from 'vitest';
import { autoLayout, createScriptHost, modelFromScript } from '../src/script/host';
import type { Model } from '../src/engine/model';
import { simulate } from './core';

// So kommt ein Modell aus der C#-Skript-API (ScriptApi.cs, Model.ToJson): ohne Positionen.
const fromCs = {
  stopTime: 2, step: 0.01,
  blocks: [
    { id: 'Step1', type: 'Step', params: { Zeit: 0, Endwert: 1 } },
    { id: 'Sum2', type: 'Sum', params: { Vorzeichen2: -1 } },
    { id: 'Int3', type: 'Integrator', params: {} },
    { id: 'Scope4', type: 'Scope', params: { Eingaenge: 1 } },
  ],
  lines: [
    { from: { block: 'Step1', port: 0 }, to: { block: 'Sum2', port: 0 } },
    { from: { block: 'Sum2', port: 0 }, to: { block: 'Int3', port: 0 } },
    { from: { block: 'Int3', port: 0 }, to: { block: 'Sum2', port: 1 } },
    { from: { block: 'Int3', port: 0 }, to: { block: 'Scope4', port: 0 } },
  ],
};

describe('Skript-Host', () => {
  it('ordnet Blöcke nach Signalfluss an, Rückführungen zählen nicht', () => {
    const m = autoLayout(structuredClone(fromCs) as unknown as Model);
    expect(m.blocks.map(b => b.x)).toEqual([30, 200, 370, 540]);
    expect(new Set(m.blocks.map(b => b.y))).toEqual(new Set([40]));
  });

  it('simuliert für das Skript', () => {
    const { host } = createScriptHost({ print: () => {}, show: () => {}, current: () => fromCs as unknown as Model, simulate });
    const r = JSON.parse(host('simulate', JSON.stringify(fromCs)));
    expect(r.t.length).toBe(201);
    // y' = 1 − y  →  y(2) = 1 − e^−2
    expect(r.scopes.Scope4[0].at(-1)).toBeCloseTo(1 - Math.exp(-2), 6);
  });

  it('sammelt Ausgaben, Figuren und Plots', () => {
    const printed: string[] = [];
    const { host, figures } = createScriptHost({ print: s => printed.push(s), show: () => {}, current: () => fromCs as unknown as Model, simulate });
    host('print', JSON.stringify('Hallo'));
    host('plot', JSON.stringify({ x: [0, 1], y: [1, null], label: '' }));
    host('figure', JSON.stringify({ title: 'Zwei' }));
    host('plot', JSON.stringify({ x: [0, 1], y: [2, 3], label: 'b' }));
    expect(printed).toEqual(['Hallo']);
    expect(figures.map(f => [f.title, f.axes[0].series.map(s => s.label)])).toEqual([['', ['y1']], ['Zwei', ['b']]]);
    expect(figures[0].axes[0].series[0].y[1]).toBeNaN();
  });

  const fig = () => {
    const { host, figures } = createScriptHost({ print: () => {}, show: () => {}, current: () => fromCs as unknown as Model, simulate });
    const call = (op: string, v: object) => host(op, JSON.stringify(v));
    const plot = (label: string) => call('plot', { x: [0, 1], y: [0, 1], label });
    return { call, plot, figures };
  };
  const layout = (f: { axes: { row: number; col: number; rowSpan: number; colSpan: number; series: { label: string }[] }[] }) =>
    f.axes.map(a => `${a.row},${a.col} ${a.rowSpan}x${a.colSpan}: ${a.series.map(s => s.label).join('+')}`);

  it('Subplots wie in MATLAB: Raster, Auswahl, Spannen', () => {
    const { call, plot, figures } = fig();
    call('figure', { title: 'F' });
    call('subplot', { rows: 2, cols: 2, span: [1], title: 'oben links' }); plot('a');
    call('subplot', { rows: 2, cols: 2, span: [2] }); plot('b');
    call('subplot', { rows: 2, cols: 2, span: [3, 4] }); plot('c');
    call('labels', { xlabel: 't in s', ylabel: 'y' });
    call('subplot', { rows: 2, cols: 2, span: [1] }); plot('a2'); // bestehendes Feld wieder auswählen
    const f = figures[0];
    expect([f.rows, f.cols]).toEqual([2, 2]);
    expect(layout(f)).toEqual(['0,0 1x1: a+a2', '0,1 1x1: b', '1,0 1x2: c']);
    expect(f.axes[0].title).toBe('oben links');
    expect([f.axes[2].xlabel, f.axes[2].ylabel]).toEqual(['t in s', 'y']);
  });

  it('Subplot ersetzt überdeckte Diagramme, Plot ohne Subplot nutzt das ganze Fenster', () => {
    const { call, plot, figures } = fig();
    plot('ganz');
    call('subplot', { rows: 2, cols: 1, span: [2] }); plot('unten');
    expect(layout(figures[0])).toEqual(['1,0 1x1: unten']);
    call('subplot', { rows: 2, cols: 1, span: [1] }); plot('oben');
    call('labels', { xlim: [0, 5], ylim: [null, null] });
    expect(layout(figures[0])).toEqual(['1,0 1x1: unten', '0,0 1x1: oben']);
    expect(figures[0].axes[1].xlim).toEqual([0, 5]);
  });

  it('meldet unbekannte Blocktypen und Linien verständlich', () => {
    expect(() => modelFromScript(JSON.stringify({ ...fromCs, blocks: [{ id: 'X', type: 'Gibtsnicht', params: {} }], lines: [] }))).toThrow(/Unbekannter Blocktyp "Gibtsnicht"/);
    expect(() => modelFromScript(JSON.stringify({ ...fromCs, lines: [{ from: { block: 'Nix', port: 0 }, to: { block: 'Sum2', port: 0 } }] }))).toThrow(/Ungültige Linie/);
  });

  it('listet Blocktypen', () => {
    const { host } = createScriptHost({ print: () => {}, show: () => {}, current: () => fromCs as unknown as Model, simulate });
    expect(JSON.parse(host('blocks', '{}'))).toMatch(/TransferFcn\s+.*Zaehler=\[1\]/);
  });
});

import { ticks } from '../src/ui/scope';
describe('Achsteilung', () => {
  it('liefert runde Werte', () => {
    expect(ticks(0, 15)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    expect(ticks(0, 15, 3)).toEqual([0, 5, 10, 15]);
    expect(ticks(-0.13, 1.73)).toEqual([0, 0.5, 1, 1.5]);
    expect(ticks(-2, 2, 4)).toEqual([-2, -1, 0, 1, 2]);
  });
});

describe('Plot-Stile', () => {
  it('übernimmt Linienstil und logarithmische Achse', () => {
    const { host, figures } = createScriptHost({ print: () => {}, show: () => {}, current: () => fromCs as unknown as Model, simulate });
    host('plot', JSON.stringify({ x: [1, 10], y: [0, -20], label: 'G', style: 'stairs' }));
    host('labels', JSON.stringify({ xscale: 'log', ylabel: 'dB' }));
    const a = figures[0].axes[0];
    expect([a.series[0].style, a.xscale, a.ylabel]).toEqual(['stairs', 'log', 'dB']);
  });
});
