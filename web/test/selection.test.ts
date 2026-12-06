// Mehrfachauswahl im Blockdiagramm: Rahmen, Strg-Klick, gemeinsam verschieben, löschen, kopieren und einfügen.
import { describe, expect, it } from 'vitest';
import type { Diagram } from '../src/engine/model';
import { copySelection, deleteSelection, emptySelection, freeName, moveSelection, paste, rectOf, selectAll, selectInRect, selectionSize, snapshot, toggle } from '../src/ui/selection';

const blk = (id: string, x: number, y: number) => ({ id, type: 'Gain', x, y, params: { K: 2 } });
// Sprung → Verstärkung → Scope, die zweite Leitung von Hand verlegt; ein Rechteck als Grafik
const diagram = (): Diagram => ({
  blocks: [blk('Sprung', 0, 0), blk('Verstärkung', 100, 0), blk('Scope', 300, 0)],
  lines: [{ from: { block: 'Sprung', port: 0 }, to: { block: 'Verstärkung', port: 0 } },
    { from: { block: 'Verstärkung', port: 0 }, to: { block: 'Scope', port: 0 }, route: [200, 60, 250] }],
  shapes: [{ type: 'rect', x: 0, y: 100, w: 50, h: 30, color: '#000' }],
});
const box = (b: { x: number; y: number }) => ({ x: b.x, y: b.y, w: 40, h: 30 });
const paths = [[[40, 15], [100, 15]], [[140, 15], [200, 15], [200, 60], [250, 60], [250, 15], [300, 15]]] as [number, number][][];

describe('Mehrfachauswahl', () => {
  it('Rahmen: Blöcke ganz darin und die Leitungen zwischen ihnen; halb erfasste Blöcke nicht', () => {
    const d = diagram();
    const s = selectInRect(d, rectOf({ x: 150, y: 70 }, { x: -10, y: -10 }), box, paths, sh => sh);
    expect([...s.blocks]).toEqual(['Sprung', 'Verstärkung']);
    expect([...s.lines]).toEqual([0]);
    expect(s.shapes.size).toBe(0); // Rechteck reicht bis y = 130
    const all = selectInRect(d, { x: -10, y: -10, w: 400, h: 200 }, box, paths, sh => sh);
    expect(selectionSize(all)).toBe(6);
  });

  it('Leitung allein im Rahmen, ohne ihre Blöcke', () => {
    const s = selectInRect(diagram(), { x: 190, y: 10, w: 70, h: 60 }, box, [[], [[200, 15], [200, 60], [250, 60], [250, 15]]], sh => sh);
    expect([...s.lines]).toEqual([1]);
    expect(s.blocks.size).toBe(0);
  });

  it('Strg-Klick nimmt hinzu und wieder heraus; Strg+A markiert alles', () => {
    let s = toggle(emptySelection(), 'block', 'Sprung');
    s = toggle(s, 'line', 1);
    expect([...s.blocks, ...s.lines]).toEqual(['Sprung', 1]);
    s = toggle(s, 'block', 'Sprung');
    expect(s.blocks.size).toBe(0);
    expect(selectionSize(selectAll(diagram()))).toBe(6);
  });

  it('Verschieben: Blöcke, Grafik und der Verlauf von Leitungen zwischen verschobenen Blöcken gehen mit', () => {
    const d = diagram(), s = selectAll(d);
    const start = snapshot(d, s);
    moveSelection(d, s, 30, 10, start);
    moveSelection(d, s, 20, 40, start); // beim Ziehen rechnet jede Bewegung vom Anfang aus
    expect(d.blocks.map(b => [b.x, b.y])).toEqual([[20, 40], [120, 40], [320, 40]]);
    expect(d.shapes![0]).toMatchObject({ x: 20, y: 140 });
    expect(d.lines[1].route).toEqual([220, 100, 270]);
  });

  it('Verschieben einer Teilauswahl: Leitung zu einem nicht markierten Block behält ihren Verlauf', () => {
    const d = diagram();
    moveSelection(d, { blocks: new Set(['Verstärkung']), lines: new Set(), shapes: new Set() }, 0, 20);
    expect(d.blocks[1]).toMatchObject({ x: 100, y: 20 });
    expect(d.lines[1].route).toEqual([200, 60, 250]);
  });

  it('Löschen: Blöcke mit allen ihren Leitungen, dazu markierte Leitungen und Grafik', () => {
    const d = diagram();
    deleteSelection(d, { blocks: new Set(['Verstärkung']), lines: new Set(), shapes: new Set([0]) });
    expect(d.blocks.map(b => b.id)).toEqual(['Sprung', 'Scope']);
    expect(d.lines).toEqual([]);
    expect(d.shapes).toEqual([]);
    const e = diagram();
    deleteSelection(e, { blocks: new Set(), lines: new Set([1]), shapes: new Set() });
    expect(e.blocks.length).toBe(3);
    expect(e.lines.length).toBe(1);
  });

  it('Kopieren und Einfügen: neue Namen, nur innere Leitungen, versetzt; die Kopie ist unabhängig', () => {
    const d = diagram(), clip = copySelection(d, { blocks: new Set(['Verstärkung', 'Scope']), lines: new Set(), shapes: new Set([0]) });
    expect(clip.lines.length).toBe(1);
    const s = paste(d, clip, 20, 20);
    expect([...s.blocks]).toEqual(['Verstärkung1', 'Scope1']);
    expect(d.lines.at(-1)).toMatchObject({ from: { block: 'Verstärkung1' }, to: { block: 'Scope1' }, route: [220, 80, 270] });
    expect(d.blocks.at(-1)).toMatchObject({ x: 320, y: 20 });
    expect(d.shapes!.length).toBe(2);
    d.blocks.at(-2)!.params.K = 7;
    expect(d.blocks[1].params.K).toBe(2);
    expect([...paste(d, clip, 40, 40).blocks]).toEqual(['Verstärkung2', 'Scope2']);
  });

  it('freie Namen', () => {
    expect(freeName(new Set(['Scope', 'Scope1']), 'Scope')).toBe('Scope2');
    expect(freeName(new Set(['PID3']), 'PID3')).toBe('PID1');
    expect(freeName(new Set(), 'Neu')).toBe('Neu');
  });
});
