// Blöcke vergrößern, drehen und spiegeln wie in Simulink (ui/block-frame.ts): Lage und Richtung der Ports, Leitungen an
// gedrehten Ports, Speichern im Modell. Beispiel für die Hilfe (docs/benutzung.md, „Blöcke vergrößern, drehen, spiegeln“):
// ein Block mit einem Eingang und einem Ausgang, 40 × 40 groß; Strg+R dreht ihn, der Eingang kommt nach oben, der Ausgang nach unten.
import { describe, expect, it } from 'vitest';
import { clampSize, frameOf, rotated } from '../src/ui/block-frame';
import { routeAll } from '../src/ui/routing';
import { ModelFileError, parse, serialize } from '../src/model-io';
import { portY } from '../src/ui/symbols';

const gain = { w: 40, h: 40, ni: 1, no: 1 }, sum3 = { w: 30, h: 60, ni: 3, no: 1 };
const port = (g: typeof gain, p: Parameters<typeof frameOf>[1], out: boolean, i = 0) => {
  const q = frameOf(g, p).port(out, i);
  return { x: q.x, y: q.y, dir: [q.dx, q.dy] };
};

describe('Lage eines Blocks', () => {
  it('ohne Angaben: natürliche Größe, Ports links und rechts wie bisher (alte Modelle bleiben gleich)', () => {
    const f = frameOf(sum3);
    expect([f.w, f.h, f.plain]).toEqual([30, 60, true]);
    for (let i = 0; i < 3; i++) expect(port(sum3, {}, false, i)).toEqual({ x: 0, y: portY(3, i, 60), dir: [-1, 0] });
    expect(port(sum3, {}, true)).toEqual({ x: 30, y: 30, dir: [1, 0] });
  });

  it('Strg+R (90° im Uhrzeigersinn): Eingang oben, Ausgang unten; zweimal: Eingang rechts, Ausgang links', () => {
    expect(port(gain, { rot: 90 }, false)).toEqual({ x: 20, y: 0, dir: [0, -1] });
    expect(port(gain, { rot: 90 }, true)).toEqual({ x: 20, y: 40, dir: [0, 1] });
    expect(port(gain, { rot: 180 }, false)).toEqual({ x: 40, y: 20, dir: [1, 0] });
    expect(port(gain, { rot: 270 }, true)).toEqual({ x: 20, y: 0, dir: [0, -1] });
    expect([rotated(undefined, true), rotated(90, true), rotated(270, true), rotated(undefined, false)]).toEqual([90, 180, 0, 270]);
  });

  it('gedreht: Box getauscht, Ports der Summe oben von rechts nach links (wie Simulink)', () => {
    const f = frameOf(sum3, { rot: 90 });
    expect([f.w, f.h]).toEqual([60, 30]);
    const xs = [0, 1, 2].map(i => port(sum3, { rot: 90 }, false, i));
    expect(xs.map(q => q.y)).toEqual([0, 0, 0]);
    expect(xs.map(q => q.x)).toEqual([60 - portY(3, 0, 60), 60 - portY(3, 1, 60), 60 - portY(3, 2, 60)]);
  });

  it('Strg+I (spiegeln): Eingang rechts, Ausgang links, Reihenfolge von oben bleibt', () => {
    expect(port(sum3, { flip: true }, false, 0)).toEqual({ x: 30, y: portY(3, 0, 60), dir: [1, 0] });
    expect(port(sum3, { flip: true }, true)).toEqual({ x: 0, y: 30, dir: [-1, 0] });
  });

  it('vergrößert: Ports verteilen sich über die neue Höhe, auf dem 10-px-Raster; Mindestgröße', () => {
    const big = { size: [80, 120] as [number, number] };
    expect(port(sum3, big, false, 0)).toEqual({ x: 0, y: 20, dir: [-1, 0] });
    expect(port(sum3, big, false, 2)).toEqual({ x: 0, y: 100, dir: [-1, 0] });
    expect(port(sum3, big, true)).toEqual({ x: 80, y: 60, dir: [1, 0] });
    expect(clampSize(sum3, 84, 117)).toEqual([80, 120]);
    expect(clampSize(sum3, 5, 10)).toEqual([20, 60]); // nicht kleiner als 20 breit und die natürliche Höhe
    expect(clampSize(sum3, 31, 58)).toBeUndefined(); // natürliche Größe: nichts speichern
  });

  it('Leitung von einem Ausgang unten zu einem Eingang oben: verlässt und erreicht die Ports senkrecht', () => {
    const [p] = routeAll([{ net: 'a', from: [100, 100], to: [200, 200], fromDir: [0, 1], toDir: [0, -1] }], []);
    expect(p[0]).toEqual([100, 100]);
    expect(p[1][0]).toBe(100); // erstes Stück senkrecht nach unten
    expect(p[p.length - 2][0]).toBe(200); // letztes Stück senkrecht von oben
    expect(p[p.length - 1]).toEqual([200, 200]);
  });

  it('im Modell gespeichert; ungültige Angaben werden beim Laden abgewiesen', () => {
    const model = { blocks: [{ id: 'G', type: 'Gain', x: 0, y: 0, params: { K: 2 }, size: [60, 50] as [number, number], rot: 90 as const, flip: true }], lines: [], stopTime: 1, step: 0.01, solver: 'rk4' as const };
    const back = parse(serialize({ name: 'M', model, csharp: '' })).model.blocks[0];
    expect([back.size, back.rot, back.flip]).toEqual([[60, 50], 90, true]);
    const bad = (b: object) => () => parse(serialize({ name: 'M', model: { ...model, blocks: [{ ...model.blocks[0], ...b }] } as never, csharp: '' }));
    expect(bad({ rot: 45 })).toThrow(ModelFileError);
    expect(bad({ size: [10] })).toThrow(ModelFileError);
    expect(bad({ flip: 'ja' })).toThrow(ModelFileError);
  });
});
