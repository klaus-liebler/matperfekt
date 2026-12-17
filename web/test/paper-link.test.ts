// Skript → Paper (src/paper/paper-link.ts): werte.tex lesen und schreiben, Anzeige der Werte, \input{werte},
// Aufträge eines Laufs (Paper.Value/Table/Figure/Compile) und ein echter Skriptlauf mit dem Host.
import { describe, expect, it } from 'vitest';
import { parseValues, planPaper, valueDisplay, valuesText, withValuesInput } from '../src/paper/paper-link';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO, type PaperOp } from '../src/script/host';
import { simulateIn } from '../src/engine/sim-core';
import { dn } from './core';

describe('werte.tex', () => {
  it('lesen und schreiben (Klammern im Wert, Skript als Kommentar)', () => {
    const v = new Map([['Kp', { tex: '2{,}5', script: 'regler.cs' }], ['Tn', { tex: '\\ensuremath{-1{,}5 \\cdot 10^{-3}}\\,\\textnormal{s}' }]]);
    const text = valuesText(v);
    expect(text).toContain('\\newcommand{\\Kp}{2{,}5} % regler.cs\n');
    expect(parseValues(text)).toEqual(v);
    expect(parseValues('% nichts\n\\newcommand\\Ki{3}\n\\renewcommand{\\Kd}{0{,}1}  %  a.cs  ')).toEqual(new Map([['Ki', { tex: '3', script: undefined }], ['Kd', { tex: '0{,}1', script: 'a.cs' }]]));
  });
  it('Anzeige in „Bearbeiten“', () => {
    expect(valueDisplay('2{,}5')).toBe('2,5');
    expect(valueDisplay('0{,}0\\,\\textnormal{ms}')).toBe('0,0\u202fms');
    expect(valueDisplay('\\ensuremath{-1{,}5 \\cdot 10^{-5}}\\,\\textnormal{s}')).toBe('-1,5·10⁻⁵\u202fs');
  });
  it('\\input{werte} vor \\begin{document}, einmal', () => {
    const t = withValuesInput('\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n');
    expect(t).toBe('\\documentclass{article}\n\\input{werte} % Werte aus MatPerfekt (Paper.Value)\n\\begin{document}\nx\n\\end{document}\n');
    expect(withValuesInput(t)).toBe(t);
  });
});

describe('Aufträge eines Laufs', () => {
  const empty = { values: new Map(), graphics: [], scripts: [], text: '\\begin{document}\nK = \\Kp{}\n\\end{document}' };
  it('Werte, Tabelle, Bild, Übersetzen', () => {
    const pdf = new Uint8Array([37, 80, 68, 70]);
    const ops: PaperOp[] = [{ op: 'value', name: 'Kp', tex: '2{,}5', value: 2.5 }, { op: 'value', name: 'Tn', tex: '3' }, { op: 'table', label: 'messung', tex: '\\begin{table}…' },
      { op: 'figure', label: 'sprung', figure: 0, width: 560, height: 300, pdf }, { op: 'compile' }];
    const p = planPaper(ops, empty, 'auswertung.cs');
    expect(parseValues(p.values!)).toEqual(new Map([['Kp', { tex: '2{,}5', script: 'auswertung.cs' }], ['Tn', { tex: '3', script: 'auswertung.cs' }]]));
    expect(p.files.map(f => f[0])).toEqual(['tabellen/messung.tex', 'bilder/sprung.pdf']);
    expect(p.graphics).toEqual([{ file: 'bilder/sprung.pdf', source: { kind: 'figure', script: 'auswertung.cs', figure: 0, width: 560, height: 300 } }]);
    expect(p.scripts).toEqual(['auswertung.cs']);
    expect(p.compile).toBe(true);
    // \Kp steht schon im Text, \Tn noch nicht: Hinweis nur für Tn, Tabelle und Bild
    expect(p.notes.map(n => n.split(' ').slice(0, 3).join(' '))).toEqual(['Paper: Wert \\Tn', 'Paper: Tabelle tabellen/messung.tex', 'Paper: Bild bilder/sprung.pdf']);
  });
  it('gleicher Wert: werte.tex bleibt, Skript nur einmal', () => {
    const state = { ...empty, values: new Map([['Kp', { tex: '2{,}5', script: 'a.cs' }]]), scripts: ['a.cs'] };
    const p = planPaper([{ op: 'value', name: 'Kp', tex: '2{,}5' }], state, 'a.cs');
    expect(p.values).toBeUndefined();
    expect(p.scripts).toEqual(['a.cs']);
    expect(planPaper([{ op: 'value', name: 'Kp', tex: '3' }], state, 'a.cs').values).toContain('{\\Kp}{3}');
  });
});

describe('Skript mit Paper.… im Host', () => {
  it('Value, Table, Figure, Compile kommen als Aufträge an; ohne Paper eine klare Meldung', async () => {
    const ops: PaperOp[] = [];
    const io: HostIO = { simulate: m => simulateIn(dn, m), print: () => {}, show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, paper: op => ops.push(op) };
    const source = `
      var G = Tf(new[] { 2.0 }, new[] { 1, 0.8, 1 });
      Paper.Value("Kp", 2.5, null, "V/m");
      Paper.Value("Gs", Latex(G));
      Paper.Table("pole", Matrix.Column(1.5, -2), new[] { "p" }, "Pole");
      Step(G); Title("Sprung");
      Paper.Figure("sprung");
      Paper.Compile();`;
    const r = await runCSharpScript(source, createScriptHost(io).host);
    expect(r.success, r.error ?? '').toBe(true);
    expect(ops.map(o => o.op)).toEqual(['value', 'value', 'table', 'figure', 'compile']);
    expect(ops[0]).toEqual({ op: 'value', name: 'Kp', tex: '2{,}5\\,\\textnormal{V/m}', value: 2.5 });
    expect(ops[1]).toMatchObject({ tex: '\\frac{2}{s^{2}+0{,}8\\,s+1}' });
    const fig = ops[3] as Extract<PaperOp, { op: 'figure' }>;
    expect(fig.label).toBe('sprung');
    expect(new TextDecoder('latin1').decode(fig.pdf.slice(0, 8))).toBe('%PDF-1.4');
    const none: HostIO = { ...io, paper: undefined };
    const r2 = await runCSharpScript('Paper.Value("Kp", 1);', createScriptHost(none).host);
    expect(r2.success).toBe(false);
    expect(r2.error).toContain('Kein Paper offen');
  }, 60_000);
});
