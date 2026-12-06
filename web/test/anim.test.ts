import { describe, expect, it } from 'vitest';
import { compile, template, ExprError } from '../src/anim/expr';
import { checkScene, sceneSignals, type Scene } from '../src/anim/scene';

describe('Formeln der Animationsfläche', () => {
  it('rechnet mit Vorrang, Potenz und Klammern', () => {
    expect(compile('1 + 2 * 3')({})).toBe(7);
    expect(compile('-2^2')({})).toBe(-4);
    expect(compile('(1 + 2) * 3')({})).toBe(9);
    expect(compile('2^3^2')({})).toBe(512);
    expect(compile('7 % 4')({})).toBe(3);
  });
  it('liest Signale und merkt sich ihre Namen', () => {
    const f = compile('200 - 4*h + e');
    expect(f.names.sort()).toEqual(['e', 'h']);
    expect(f({ h: 10, e: 1 })).toBe(161);
    expect(f({})).toBeNaN();
  });
  it('kennt Funktionen, Vergleiche und Bedingungen', () => {
    expect(compile('clamp(x, -1, 1)')({ x: 5 })).toBe(1);
    expect(compile('sind(30)')({})).toBeCloseTo(0.5);
    expect(compile('mod(-1, 90)')({})).toBe(89);
    expect(compile('abs(w) > 0.05 && v <= 2 ? 1 : 0')({ w: -0.1, v: 2 })).toBe(1);
    expect(compile("T > 39 ? 'red' : 'blue'")({ T: 40 })).toBe('red');
    expect(compile('!a || b')({ a: 1, b: 0 })).toBe(0);
    expect(compile('max(1, 5, 3) + min(2, -1)')({})).toBe(4);
    expect(compile('pi')({})).toBeCloseTo(Math.PI);
    expect(compile('1.5e3 + .5')({})).toBe(1500.5);
  });
  it('feste Formeln sind schon ausgerechnet', () => {
    expect(compile('2*3').constant).toBe(6);
    expect(compile(4).constant).toBe(4);
    expect(compile('x').constant).toBeUndefined();
  });
  it('meldet Fehler mit Stelle', () => {
    expect(() => compile('1 +')).toThrow(ExprError);
    expect(() => compile('foo(1)')).toThrow(/Unbekannte Funktion foo/);
    expect(() => compile('(1')).toThrow(/„\)“ erwartet/);
    expect(() => compile('1 2')).toThrow(/Unerwartet/);
    expect(() => compile('a $ b')).toThrow(/Zeichen 3/);
  });
  it('setzt Werte in Texte ein', () => {
    const t = template('Kurs {psi:0} °, Wind {w:1} m/s');
    expect(t({ psi: -12.4, w: 3 })).toBe('Kurs −12 °, Wind 3.0 m/s');
    expect(t.names.sort()).toEqual(['psi', 'w']);
    expect(template('fest')({})).toBe('fest');
    expect(template('{x}')({})).toBe('—');
  });
});

const boat: Scene = {
  width: 800, height: 400, background: '#d7ebf5',
  objects: [
    { type: 'tile', dx: 90, dy: 60, ox: 'mod(-x, 90)', stagger: 45, children: [{ type: 'line', x1: 0, y1: 25, x2: 16, y2: 25, stroke: '#b3d5e6' }] },
    { type: 'trace', x: 'x', y: 'y', max: 300 },
    { type: 'group', x: 'x', y: 'y', rotate: 'psi', children: [
      { type: 'line', x1: -30, y1: 0, x2: '-30 - 18*cosd(ruder)', y2: '18*sind(ruder)', stroke: '#d97706' },
      { type: 'path', d: 'M40 0 Q10 -18 -30 -13 L-30 13 Q10 18 40 0', fill: 'white' },
    ] },
    { type: 'text', x: 10, y: 20, text: 'Kurs {psi:0} °', visible: 'abs(wind) > 0.05' },
  ],
};

describe('Animationsfläche', () => {
  it('findet die benutzten Signale', () => {
    expect(sceneSignals(boat).sort()).toEqual(['psi', 'ruder', 'wind', 'x', 'y']);
  });
  it('prüft Formeln und nennt das Objekt', () => {
    expect(checkScene(boat)).toBeUndefined();
    expect(checkScene({ width: 10, height: 10, objects: [{ type: 'circle', id: 'Ball', x: '1 +', y: 0, r: 1 }] })).toMatch(/^Ball, x:/);
    expect(checkScene({ width: 0, height: 10, objects: [] })).toMatch(/width/);
  });
});
