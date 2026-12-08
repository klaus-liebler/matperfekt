// Formelsatz in Diagrammbeschriftungen (ui/mathtext.ts): Breiten und Grundlinien auf dem SVG-Kontext (dessen
// Textbreite ist fest 0,55 · Schriftgröße je Zeichen), Ränder in drawPlotOn und SVG-Export einer Figure.
import { describe, expect, it } from 'vitest';
import { SvgContext } from '../src/ui/svg-context';
import { isPlain, richBox, fillRich } from '../src/ui/mathtext';
import { drawPlotOn } from '../src/ui/scope';
import { figureSvg } from '../src/ui/figure-render';
import type { Figure } from '../src/script/host';

const ctx = (font = '11px system-ui') => { const g = new SvgContext(); g.font = font; return g; };
const cw = (n: number, size: number) => n * size * 0.55;
/** <text>-Elemente des SVG: Inhalt, y, Schriftgröße, kursiv */
const texts = (svg: string) => [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g)]
  .map(m => ({ x: Number(m[1]), y: Number(m[2]), size: Number(m[3]), italic: m[4].includes('italic'), s: m[5] }));

describe('Formelsatz', () => {
  it('erkennt einfachen Text (gleiche Bilder wie vorher)', () => {
    expect(isPlain('t in s')).toBe(true);
    expect(isPlain('\\omega_0')).toBe(false);
    expect(isPlain('x^2')).toBe(false);
    expect(isPlain('h_ist', 'none')).toBe(true);
    expect(isPlain('a_b', 'latex')).toBe(true);        // ohne $ kein Formelsatz
    const g = ctx(), b = richBox(g, 'Sprungantwort');
    expect(b.w).toBeCloseTo(cw(13, 11), 9);
  });

  it('TeX: griechische Buchstaben und Index', () => {
    const g = ctx(), b = richBox(g, '\\omega_0');
    // ω (11 px) + Abstand 0,05 · 11 + 0 (7,7 px)
    expect(b.w).toBeCloseTo(cw(1, 11) + 0.55 + cw(1, 7.7), 9);
    expect(b.d).toBeGreaterThan(11 * 0.22);              // Index reicht unter die Grundlinie
    b.draw(g, 0, 20);
    const t = texts(g.toString());
    expect(t.map(x => x.s)).toEqual(['ω', '0']);
    expect(t[1].size).toBeCloseTo(7.7, 5);
    expect(t[1].y).toBeGreaterThan(20);
  });

  it('TeX: ^ ohne Klammern gilt für ein Zeichen, Gruppen für alles', () => {
    const g = ctx();
    fillRich(g, 'x^10', 0, 20);
    fillRich(g, 'x^{10}', 0, 40);
    const t = texts(g.toString());
    expect(t.map(x => x.s)).toEqual(['x', '1', '0', 'x', '10']);
    expect(t[1].y).toBeLessThan(20);   // 1 hochgestellt
    expect(t[2].y).toBe(20);           // 0 auf der Grundlinie
    expect(t[4].y).toBeLessThan(40);
  });

  it('TeX: Zeichen, \\bf und unbekannte Befehle', () => {
    const g = ctx();
    fillRich(g, 'a \\leq b \\cdot \\infty, \\foo {\\bf fett}', 0, 20);
    const svg = g.toString(), t = texts(svg);
    expect(t.map(x => x.s).join('')).toBe('a ≤ b · ∞, \\foo fett');
    expect(svg).toMatch(/font-weight="600"[^>]*>fett</);
  });

  it('LaTeX: Bruch ist höher und tiefer als eine Zeile, Buchstaben kursiv, Bruchstrich als Linie', () => {
    const g = ctx(), line = richBox(g, 'y'), b = richBox(g, '$\\frac{y}{K}$', 'latex');
    expect(b.a).toBeGreaterThan(line.a * 1.4);
    expect(b.d).toBeGreaterThan(line.d * 1.4);
    // Breite: breiterer Teil (9,35 px Schrift) plus Rand 2 · 0,12 · 11 und Kursivzuschlag
    expect(b.w).toBeCloseTo(cw(1, 9.35) + 9.35 * 0.04 + 2 * 0.12 * 11, 9);
    b.draw(g, 0, 30);
    const svg = g.toString(), t = texts(svg);
    expect(t.map(x => x.s)).toEqual(['y', 'K']);
    expect(t.every(x => x.italic)).toBe(true);
    expect(t[0].y).toBeLessThan(30 - 11 * 0.3);          // Zähler über dem Strich
    expect(t[1].y).toBeGreaterThan(30 - 11 * 0.3);       // Nenner darunter
    expect(svg).toMatch(/<path d="M[\d.]+ 26.7L/);         // Strich auf der Mathe-Achse (30 − 0,3 · 11)
  });

  it('LaTeX: Text und Formel gemischt, \\sqrt, \\dot, verschachtelte Indizes, Funktionsnamen aufrecht', () => {
    const g = ctx();
    fillRich(g, 'Ausgang $\\dot{x}_{1,k_0} = \\sqrt{2}\\,\\sin\\omega t$', 0, 30, 'latex');
    const svg = g.toString(), t = texts(svg);
    expect(t[0]).toMatchObject({ s: 'Ausgang ', italic: false });
    const x = t.find(e => e.s === 'x')!;
    expect(x.italic).toBe(true);
    const k = t.find(e => e.s === 'k')!, zero = t.find(e => e.s === '0')!;
    expect(zero.size).toBeLessThan(k.size);              // Index am Index kleiner
    expect(zero.y).toBeGreaterThan(k.y);
    expect(t.find(e => e.s === 'sin')!.italic).toBe(false);
    expect(t.some(e => e.s === '=')).toBe(true);
    expect((svg.match(/<path/g) ?? []).length).toBeGreaterThanOrEqual(2);   // Wurzelzeichen und Punkt
  });

  it('Signalnamen: Index über das ganze Wort, Skripte wie MATLAB nur ein Zeichen', () => {
    const g = ctx();
    fillRich(g, 'q_zu', 0, 20, 'name');
    fillRich(g, 'q_zu', 0, 40, 'tex');
    expect(texts(g.toString()).map(x => x.s)).toEqual(['q', 'zu', 'q', 'z', 'u']);
    // Scope (ohne Angabe) und Skript-Figure (axesOptions setzt "tex")
    const scope = new SvgContext();
    drawPlotOn(scope, 300, 200, [{ x: [0, 1], y: [0, 1], label: 'h_Küpfmüller' }]);
    expect(texts(scope.toString()).some(x => x.s === 'Küpfmüller')).toBe(true);
    const fig = figureSvg({ title: '', rows: 1, cols: 1, axes: [{ row: 0, col: 0, rowSpan: 1, colSpan: 1, title: '', xlabel: '', ylabel: '',
      xlim: [null, null], ylim: [null, null], xscale: 'linear', series: [{ x: [0, 1], y: [0, 1], label: 'h_Küpfmüller' }] }] });
    expect(texts(fig).some(x => x.s === 'K')).toBe(true);
  });

  it('none zeigt den Text unverändert', () => {
    const g = ctx();
    fillRich(g, 'h_ist^2 \\alpha', 0, 20, 'none');
    expect(texts(g.toString()).map(x => x.s)).toEqual(['h_ist^2 \\alpha']);
  });
});

describe('Ränder im Diagramm', () => {
  const series = [{ x: [0, 1, 2], y: [0, 1, 0.5], label: 'y' }];
  it('hohe Beschriftungen vergrößern die Ränder, einfache lassen sie wie vorher', () => {
    const plain = drawPlotOn(ctx(), 400, 300, series, { title: 'Titel', xlabel: 't in s', ylabel: 'y' })!;
    expect(plain.area).toEqual({ x: 68, y: 26, w: 400 - 68 - 10, h: 300 - 26 - 38 });
    const frac = drawPlotOn(ctx(), 400, 300, series, {
      title: '$\\frac{1}{1 + s T}$', xlabel: '$\\frac{t}{T}$', ylabel: '$\\frac{y}{K}$',
      interpreters: { title: 'latex', xlabel: 'latex', ylabel: 'latex' },
    })!;
    expect(frac.area.x).toBeGreaterThan(plain.area.x);
    expect(frac.area.y).toBeGreaterThan(plain.area.y);
    expect(300 - frac.area.y - frac.area.h).toBeGreaterThan(38);
  });

  it('Legende mit Formeln: Zeilen wachsen mit', () => {
    const g = ctx();
    drawPlotOn(g, 400, 300, [{ x: [0, 1], y: [0, 1], label: '$\\frac{a}{b}$' }, { x: [0, 1], y: [1, 0], label: '\\omega_0' }],
      { interpreters: { legend: 'latex' } });
    const t = texts(g.toString());
    // mit legend: "latex" gilt \omega nur in $…$, sonst bleibt der Befehl sichtbar stehen
    expect(t.some(x => x.s === '\\omega_0')).toBe(true);
    const a = t.find(x => x.s === 'a')!, b = t.find(x => x.s === 'b')!;
    expect(b.y).toBeGreaterThan(a.y);
  });
});

describe('SVG-Export einer Figure', () => {
  it('Überschrift (Sgtitle) und Achsen mit LaTeX', () => {
    const f: Figure = {
      title: 'Regelkreis mit $\\omega_0 = 2$', interpreter: 'latex', rows: 1, cols: 1,
      axes: [{
        row: 0, col: 0, rowSpan: 1, colSpan: 1, title: 'Sprungantwort, \\omega_0 = 2', xlabel: 't in s', ylabel: '$\\frac{y}{K}$',
        xlim: [null, null], ylim: [null, null], xscale: 'linear', series: [{ x: [0, 1, 2], y: [0, 0.8, 1], label: 'y' }],
        interpreters: { ylabel: 'latex' },
      }],
    };
    const svg = figureSvg(f, 500, 300), t = texts(svg);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(t.map(x => x.s).join('')).toContain('Sprungantwort, ω');
    expect(t.some(x => x.s === 'K' && x.italic)).toBe(true);
    expect(t.map(x => x.s).join('')).toContain('Regelkreis mit ω');
    // ylabel gedreht: Bruchstrich und Texte tragen die Drehung
    expect(svg).toMatch(/rotate\(-90\)/);
  });
});
