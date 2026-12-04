import { describe, expect, it } from 'vitest';
import { History, ModelFileError, parse, serialize, usesCSharp } from '../src/model-io';
import { exampleModel } from '../src/model-store';

describe('Modelldatei', () => {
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
    expect(bad(d => (d.model.blocks[0].params.Zeit = 'eins'))).toThrow(/keine Zahl/)
    expect(bad(d => (d.model.blocks[0].params.Zeit = [1, 'x']))).toThrow(/Zahlenvektor/);
    expect(() => bad(d => (d.model.blocks[0].params.Zeit = [1, 2]))()).not.toThrow();;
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
