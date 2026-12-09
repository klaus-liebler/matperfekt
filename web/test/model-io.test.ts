import { coreModel } from '../src/engine/sim-core';
import { describe, expect, it } from 'vitest';
import { History, ModelFileError, parse, serialize, usesCSharp } from '../src/model-io';
import { exampleModel } from '../src/model-store';
import { area, AREAS } from '../src/ui/shapes';

describe('Modelldatei', () => {
  it('Block ohne Namen (hideName): Kennung bleibt, Rundreise und Simulation wie mit Namen', () => {
    const model = exampleModel(), b = model.blocks[1];
    b.hideName = true;
    const doc = parse(serialize({ name: 'ohne Namen', model, csharp: '' }));
    expect(doc.model.blocks.find(x => x.id === b.id)!.hideName).toBe(true);
    // Für die Simulation zählt nur die Kennung: dasselbe Kernmodell wie mit Namen (gerechnet wird in e2e-model)
    expect(JSON.stringify(coreModel(doc.model))).toBe(JSON.stringify(coreModel(exampleModel())));
    expect(() => parse(serialize({ name: 'x', model: { ...model, blocks: [{ ...b, hideName: false as unknown as true }] }, csharp: '' }))).toThrow(/hideName/);
  });

  it('Rundreise: serialisieren und wieder lesen', () => {
    const model = exampleModel();
    const doc = parse(serialize({ name: 'Regelkreis', model, csharp: 'class X {}' }));
    expect(doc.name).toBe('Regelkreis');
    expect(doc.model).toEqual(model);
    expect(doc.csharp).toBe('class X {}');
    expect(usesCSharp(doc.model)).toBe(false);
  });

  it('lehnt Fremddateien und kaputte Modelle mit Meldung ab', () => {
    expect(() => parse('kein json')).toThrow(ModelFileError);
    expect(() => parse('{"format":"x"}')).toThrow(/Keine MatPerfekt-Modelldatei/);
    const m = exampleModel();
    const bad = (mut: (d: any) => void) => { const d = JSON.parse(serialize({ name: 'a', model: m, csharp: '' })); mut(d); return () => parse(JSON.stringify(d)); };
    expect(bad(d => (d.version = 99))).toThrow(/Dateiversion 99/);
    expect(bad(d => (d.model.step = 0))).toThrow(/Schrittweite/);
    expect(bad(d => d.model.blocks.push({ ...d.model.blocks[0] }))).toThrow(/doppelt/);
    expect(bad(d => (d.model.lines[0].to.block = 'Gibtsnicht'))).toThrow(/Ungültige Linie/);
    expect(bad(d => (d.model.blocks[0].params.Zeit = ''))).toThrow(/keine Zahl/);
    expect(bad(d => (d.model.blocks[0].params.Zeit = 't0 + 1'))).not.toThrow();
    expect(bad(d => (d.model.solver = 'ode99'))).toThrow(/Solver/);
    expect(bad(d => (d.model.lines[0].route = [10, 20]))).toThrow(/Ungültige Linie/);
    expect(bad(d => (d.model.blocks[0].params.Zeit = [1, 'x']))).toThrow(/Zahlenvektor/);
    expect(() => bad(d => (d.model.blocks[0].params.Zeit = [1, 2]))()).not.toThrow();;
  });

  it('Parameter als Eingang: ports wird gespeichert, alte Dateien ohne ports bleiben gültig, kaputte werden abgelehnt', () => {
    const model = exampleModel();
    model.blocks[1].ports = ['K'];
    expect(parse(serialize({ name: 'p', model, csharp: '' })).model.blocks[1].ports).toEqual(['K']);
    expect(parse(serialize({ name: 'p', model: exampleModel(), csharp: '' })).model.blocks[1].ports).toBeUndefined();
    for (const ports of ['K', [1], ['K', 'K']]) expect(() => parse(serialize({ name: 'p', model: { ...model, blocks: model.blocks.map((b, i) => (i === 1 ? { ...b, ports: ports as never } : b)) }, csharp: '' }))).toThrow(/Parameter-Eingänge/);
  });

  it('Endzeit unbestimmt: fehlt = an (alte Dateien), nur „aus“ wird gespeichert, anderes abgelehnt', () => {
    const model = exampleModel();
    expect(parse(serialize({ name: 'e', model, csharp: '' })).model.untilStop).toBeUndefined();
    expect(parse(serialize({ name: 'e', model: { ...model, untilStop: false }, csharp: '' })).model.untilStop).toBe(false);
    expect(parse(serialize({ name: 'e', model: { ...model, untilStop: true }, csharp: '' })).model.untilStop).toBeUndefined();
    expect(() => parse(serialize({ name: 'e', model: { ...model, untilStop: 'ja' as never }, csharp: '' }))).toThrow(/untilStop/);
    // Nulldurchgänge (ode45): nur „aus“ steht in der Datei, und nur dann geht es an den Kern
    expect(parse(serialize({ name: 'e', model: { ...model, zeroCrossing: false }, csharp: '' })).model.zeroCrossing).toBe(false);
    expect(parse(serialize({ name: 'e', model: { ...model, zeroCrossing: true }, csharp: '' })).model.zeroCrossing).toBeUndefined();
    expect(() => parse(serialize({ name: 'e', model: { ...model, zeroCrossing: 1 as never }, csharp: '' }))).toThrow(/zeroCrossing/);
    expect(JSON.parse(coreModel({ ...model, solver: 'ode45', zeroCrossing: false })).zeroCrossing).toBe(false);
    expect(JSON.parse(coreModel({ ...model, solver: 'rk4', zeroCrossing: false })).zeroCrossing).toBeUndefined();
    // Maske eines Submodells: bleibt erhalten, ungültige Namen und doppelte Parameter werden abgelehnt
    const sub = (mask: unknown) => ({ name: 'e', csharp: '', model: { ...model, blocks: [{ id: 'S', type: 'Submodel', x: 0, y: 0, params: { K: 2 }, mask, sub: { blocks: [], lines: [] } }], lines: [] } as never });
    expect(parse(serialize(sub({ params: [{ name: 'K', label: 'Verstärkung' }], text: 'K = {K}' }))).model.blocks[0].mask).toEqual({ params: [{ name: 'K', label: 'Verstärkung' }], text: 'K = {K}' });
    for (const bad of [{ params: [{ name: '2K' }] }, { params: [{ name: 'K' }, { name: 'K' }] }, { params: 'K' }, { params: [], text: 3 }])
      expect(() => parse(serialize(sub(bad)))).toThrow(/Ungültige Maske/);
  });

  it('speichert Grafik und lehnt kaputte ab', () => {
    const model = { ...exampleModel(), shapes: [
      { type: 'rect' as const, x: 0, y: 0, w: 100, h: 50, color: '#334455', width: 2, dash: 'dotted' as const, fill: '#ffeedd' },
      { type: 'line' as const, x: 10, y: 10, w: 40, h: -20, color: '#000000', width: 1, dash: 'solid' as const, arrow: true },
      { type: 'text' as const, x: 5, y: 5, w: 0, h: 0, text: 'Strecke\nmit PT2', size: 14, color: '#111111', bold: true, italic: true },
    ] };
    expect(parse(serialize({ name: 'g', model, csharp: '' })).model).toEqual(model);
    for (const broken of [{ ...model.shapes[0], dash: 'wellig' }, { ...model.shapes[2], size: 'groß' }, { ...model.shapes[0], fill: 'javascript:' }, { type: 'kreis', x: 0, y: 0 }])
      expect(() => parse(serialize({ name: 'g', model: { ...model, shapes: [broken as never] }, csharp: '' }))).toThrow(/Grafik/);
  });

  it('Bereiche: Rechteck mit Titel (Eingabe, Regler, Regelstrecke, Ausgabe) wird gespeichert, Titel nur bei Rechtecken', () => {
    const model = { ...exampleModel(), shapes: [area('Regler', 320, 30, 300, 170), { ...area('Eingabe', 0, 30, 300, 380), title: 'Eingabe: Bedienung' }] };
    expect(model.shapes[0]).toEqual({ type: 'rect', x: 320, y: 30, w: 300, h: 170, width: 1.5, dash: 'dashed', title: 'Regler', color: '#2563eb', fill: '#eff6ff' });
    expect(parse(serialize({ name: 'b', model, csharp: '' })).model.shapes).toEqual(model.shapes);
    for (const broken of [{ ...model.shapes[0], title: 7 }, { type: 'line', x: 0, y: 0, w: 1, h: 1, color: '#000000', width: 1, dash: 'solid', title: 'Regler' }])
      expect(() => parse(serialize({ name: 'b', model: { ...model, shapes: [broken as never] }, csharp: '' }))).toThrow(/Grafik/);
    expect(Object.keys(AREAS)).toEqual(['Eingabe', 'Regler', 'Regelstrecke', 'Ausgabe']);
  });

  it('erkennt C#-Blöcke', () => {
    const m = exampleModel();
    m.blocks.push({ id: 'Sat9', type: 'cs:Saturation', x: 0, y: 0, params: {} });
    expect(usesCSharp(m)).toBe(true);
  });
});

describe('Rückgängig/Wiederholen', () => {
  it('springt vor und zurück und verwirft Wiederholen nach neuer Änderung', () => {
    const h = new History('a');
    expect(h.canUndo).toBe(false);
    h.push('b'); h.push('c');
    h.push('c'); // keine Änderung
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeUndefined();
    expect(h.redo()).toBe('b');
    h.push('x');
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe('b');
  });

  it('begrenzt die Tiefe', () => {
    const h = new History('0', 3);
    for (let i = 1; i <= 10; i++) h.push(String(i));
    expect([h.undo(), h.undo(), h.undo(), h.undo()]).toEqual(['9', '8', '7', undefined]);
  });
});
