import { describe, expect, it } from 'vitest';
import { autoLayout, createScriptHost, modelFromScript } from '../src/script/host';
import type { Model } from '../src/engine/model';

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
    const { host } = createScriptHost({ print: () => {}, show: () => {}, current: () => fromCs as unknown as Model });
    const r = JSON.parse(host('simulate', JSON.stringify(fromCs)));
    expect(r.t.length).toBe(201);
    // y' = 1 − y  →  y(2) = 1 − e^−2
    expect(r.scopes.Scope4[0].at(-1)).toBeCloseTo(1 - Math.exp(-2), 6);
  });

  it('sammelt Ausgaben, Figuren und Plots', () => {
    const printed: string[] = [];
    const { host, figures } = createScriptHost({ print: s => printed.push(s), show: () => {}, current: () => fromCs as unknown as Model });
    host('print', JSON.stringify('Hallo'));
    host('plot', JSON.stringify({ x: [0, 1], y: [1, null], label: '' }));
    host('figure', JSON.stringify({ title: 'Zwei' }));
    host('plot', JSON.stringify({ x: [0, 1], y: [2, 3], label: 'b' }));
    expect(printed).toEqual(['Hallo']);
    expect(figures.map(f => [f.title, f.series.map(s => s.label)])).toEqual([['', ['y1']], ['Zwei', ['b']]]);
    expect(figures[0].series[0].y[1]).toBeNaN();
  });

  it('meldet unbekannte Blocktypen und Linien verständlich', () => {
    expect(() => modelFromScript(JSON.stringify({ ...fromCs, blocks: [{ id: 'X', type: 'Gibtsnicht', params: {} }], lines: [] }))).toThrow(/Unbekannter Blocktyp "Gibtsnicht"/);
    expect(() => modelFromScript(JSON.stringify({ ...fromCs, lines: [{ from: { block: 'Nix', port: 0 }, to: { block: 'Sum2', port: 0 } }] }))).toThrow(/Ungültige Linie/);
  });

  it('listet Blocktypen', () => {
    const { host } = createScriptHost({ print: () => {}, show: () => {}, current: () => fromCs as unknown as Model });
    expect(JSON.parse(host('blocks', '{}'))).toMatch(/TransferFcn\s+.*Zaehler=\[1\]/);
  });
});
