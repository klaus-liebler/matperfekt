import { describe, expect, it } from 'vitest';
import { junctions, manualPath, moveSegment, routeAll, routeOf, type Pt, type Rect, type Wire } from '../src/ui/routing';

const wire = (net: string, from: Pt, to: Pt, route?: number[]): Wire => ({ net, from, to, route });

function check(wires: Wire[], blocks: Rect[], paths: Pt[][]) {
  paths.forEach((p, i) => {
    expect(p[0]).toEqual(wires[i].from);
    expect(p[p.length - 1]).toEqual(wires[i].to);
    for (let k = 1; k < p.length; k++) {
      const [a, b] = [p[k - 1], p[k]];
      expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
      for (const r of blocks) {
        const inside = Math.max(a[0], b[0]) > r.x && Math.min(a[0], b[0]) < r.x + r.w && Math.max(a[1], b[1]) > r.y && Math.min(a[1], b[1]) < r.y + r.h;
        expect(inside, `Leitung ${i} läuft durch einen Block`).toBe(false);
      }
    }
    expect(p[1][0]).toBeGreaterThan(p[0][0]);
    expect(p[p.length - 2][0]).toBeLessThan(p[p.length - 1][0]);
  });
}
/** Kreuzungen und Überdeckungen verschiedener Signale */
function conflicts(wires: Wire[], paths: Pt[][]) {
  let n = 0;
  const segs = paths.flatMap((p, i) => p.slice(1).map((b, k) => ({ net: wires[i].net, a: p[k], b })));
  segs.forEach((s, i) => segs.slice(i + 1).forEach(t => {
    if (s.net === t.net) return;
    const hit = (d: 0 | 1) => Math.max(Math.min(s.a[d], s.b[d]), Math.min(t.a[d], t.b[d])) <= Math.min(Math.max(s.a[d], s.b[d]), Math.max(t.a[d], t.b[d]));
    if (hit(0) && hit(1)) n++;
  }));
  return n;
}

describe('Leitungen verlegen', () => {
  it('gerade, wenn die Ports auf einer Höhe liegen', () => {
    expect(routeAll([wire('a', [100, 50], [200, 50])], [])).toEqual([[[100, 50], [200, 50]]]);
    expect(routeAll([wire('a', [100, 50], [110, 50])], [])).toEqual([[[100, 50], [110, 50]]]);
  });

  it('Regelkreis: um die Blöcke herum und kreuzungsfrei', () => {
    const blocks: Rect[] = [{ x: 0, y: 60, w: 60, h: 40 }, { x: 120, y: 60, w: 40, h: 40 }, { x: 220, y: 60, w: 60, h: 40 }, { x: 340, y: 60, w: 60, h: 40 }, { x: 480, y: 60, w: 40, h: 40 }];
    const wires = [wire('w', [60, 80], [120, 70]), wire('e', [160, 80], [220, 80]), wire('u', [280, 80], [340, 80]), wire('y', [400, 80], [480, 80]), wire('y', [400, 80], [120, 90])];
    const paths = routeAll(wires, blocks);
    check(wires, blocks, paths);
    expect(conflicts(wires, paths)).toBe(0);
    expect(junctions(wires, paths)).toHaveLength(1);
  });

  it('weicht einem Block auf dem direkten Weg aus', () => {
    const blocks: Rect[] = [{ x: 200, y: 20, w: 60, h: 60 }], wires = [wire('a', [100, 50], [400, 50])];
    const paths = routeAll(wires, blocks);
    check(wires, blocks, paths);
    expect(paths[0]).toHaveLength(6);
  });

  it('kreuzt nur, wenn es nicht anders geht', () => {
    const wires = [wire('a', [100, 50], [300, 70]), wire('b', [100, 70], [300, 50])];
    const paths = routeAll(wires, [{ x: 40, y: 40, w: 60, h: 40 }, { x: 300, y: 40, w: 60, h: 40 }]);
    expect(conflicts(wires, paths)).toBeLessThanOrEqual(1);
  });

  it('hält von Hand verlegte Leitungen ein, andere weichen aus', () => {
    const wires = [wire('a', [100, 50], [300, 90], [150]), wire('b', [100, 70], [300, 110])];
    const paths = routeAll(wires, []);
    expect(paths[0]).toEqual([[100, 50], [150, 50], [150, 90], [300, 90]]);
    check(wires, [], paths);
    expect(conflicts(wires, paths)).toBe(0);
  });

  it('ein Modell mit 60 Leitungen bleibt bedienbar schnell', () => {
    const blocks: Rect[] = [], wires: Wire[] = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      blocks.push({ x: c * 140, y: r * 100, w: 60, h: 40 });
      if (c) wires.push(wire(`${r},${c}`, [c * 140 - 80, r * 100 + 20], [c * 140, ((r * 3 + c) % 8) * 100 + 20]));
    }
    const t0 = performance.now();
    check(wires, blocks, routeAll(wires, blocks));
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('von Hand verlegen', () => {
  const w = wire('a', [100, 50], [300, 90], [200, 130, 250]);
  it('Verlauf und feste Werte sind umkehrbar', () => expect(routeOf(manualPath(w)!)).toEqual(w.route));
  it('verschiebt Stücke und rastet ein', () => {
    expect(moveSegment(manualPath(w)!, 1, 183)).toEqual([180, 130, 250]);
    expect(moveSegment(manualPath(w)!, 2, 150)).toEqual([200, 150, 250]);
  });
  it('macht aus einer geraden Leitung eine mit Knick', () => {
    const route = moveSegment([[100, 50], [300, 50]], 0, 80);
    expect(manualPath(wire('a', [100, 50], [300, 50], route))).toEqual([[100, 50], [110, 50], [110, 80], [290, 80], [290, 50], [300, 50]]);
  });
  it('knickt am ersten und letzten Stück', () => {
    const p: Pt[] = [[100, 50], [200, 50], [200, 90], [300, 90]];
    expect(moveSegment(p, 0, 20)).toEqual([110, 20, 200]);
    expect(moveSegment(p, 2, 120)).toEqual([200, 120, 290]);
  });
  it('geht zurück zur Automatik, wenn der Platz nicht reicht', () => expect(manualPath(wire('a', [100, 50], [90, 90], [95]))).toBeUndefined());
});
