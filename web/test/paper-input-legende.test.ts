// LaTeX-Editor: \input-Bilder, Legende unter der tabular, \glqq/\grqq als Zeichen (Klaus, 30.12.2026). Der Quelltext bleibt.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { glyphOf } from '../src/paper/glyphs';
import { inputPath, inputsOf, onlyInputs, previewFile, readInputFigure } from '../src/paper/input-figure';
import { canonical, parse, parseInline, serialize, serializeInline } from '../src/paper/latex-io';
import { schema } from '../src/paper/schema';
import { outline, textStats } from '../src/paper/stats';
import { parseTable, tableCanonical, tableProblem } from '../src/paper/table-io';

const body = (n: string) => `\\begin{table}\n  \\centering\n  \\begin{tabular}{ll}\n    a & b \\\\\n  \\end{tabular}${n}\n\\end{table}`;

describe('Legende unter der Tabelle', () => {
  it('Kennzahlentabelle des FCU-Papers: Legende getrennt von den Satzbefehlen', () => {
    const n = parseTable(readFileSync(new URL('./fixtures/aale-tabellen/fcu-6.tex', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trim(), false)!;
    expect(n, tableProblem()).not.toBeNull();
    expect(n.attrs!.note).toBe('\\textsuperscript{a}\\,$\\downarrow$: kleiner ist besser; $\\uparrow$: größer ist besser.');
    expect(n.attrs!.notePre).toBe('\n\\vspace{2pt}\\raggedright\\footnotesize');
    expect(tableCanonical(n)).toContain('\\end{tabular}\n\n  \\vspace{2pt}\\raggedright\\footnotesize\\textsuperscript{a}\\,');
  });
  for (const [what, t] of Object.entries({
    'in Klammern': '\n\n  {\\footnotesize Quelle: eigene Messung.}', 'mit Zeilenumbruch': '\\\\[2pt]\n  \\footnotesize Text',
    'vor der Unterschrift': '\n\n  \\footnotesize Text\n\n  \\caption{C}\n  \\label{tab:x}', 'nach der Unterschrift': '\n  \\caption{C}\n  \\label{tab:x}\n\n  \\par\\smallskip Text',
  })) it(`${what}: kanonische Form liest sich gleich und ist stabil`, () => {
    const n = parseTable(body(t), false)!;
    expect(n, tableProblem()).not.toBeNull();
    const c = tableCanonical(n);
    expect(parseTable(c, false)).toEqual(n);
    expect(tableCanonical(parseTable(c, false)!)).toBe(c);
  });
  it('Anderes hinter der tabular bleibt LaTeX-Block', () => {
    for (const t of ['\n\\vspace{-3mm}', '\n\\begin{minipage}{5cm}x\\end{minipage}', '\nText % Kommentar', '\n\\includegraphics{x}']) expect(parseTable(body(t), false), t).toBeNull();
  });
});

describe('Anführungszeichen', () => {
  const src = 'Die \\glqq o\\grqq{} und \\textbf{\\glqq{}x\\grqq}';
  it('Zeichen, Quelltext bleibt auch nach Änderungen', () => {
    const n = parseInline(src)!;
    expect(n.map(x => (x.type === 'raw_inline' ? glyphOf(x.attrs!.tex) : x.text)).join('')).toBe('Die „o“ und „x“');
    expect(serializeInline(n)).toBe(src);
    expect(glyphOf('\\Kp{}')).toBeUndefined();
    expect(glyphOf('\\constructor')).toBeUndefined();
  });
  it('Gliederung zeigt die Zeichen', () => expect(outline('\\section{Das \\glqq o\\grqq{} in rto5s}\n')[0].title).toBe('Das „o“ in rto5s'));
  it('Statistik zählt \\glqq nicht als Trenner', () => expect(textStats('Ein \\glqq Wort\\grqq{} mehr.').main.words).toBe(3));
});

describe('\\input-Bilder', () => {
  const TIKZ = '% \\caption{alt}\n\\begin{figure}[htbp]\n\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}\n\\caption{Signalfluss der \\emph{FCU}.}\\label{fig:fcu_signal}\n\\end{figure}\n';
  it('erkennt die eingebundenen Dateien', () => {
    expect(inputsOf('\\input{fig_a}\n% \\input{alt}\n\\input{b/fig_c.tex}')).toEqual(['fig_a', 'b/fig_c.tex']);
    expect(onlyInputs('\\input{fig_a}\n% x\n\\input{b}')).toBe(true);
    expect(onlyInputs('\\newpage\n\\input{fig_a}')).toBe(false);
  });
  it('liest Unterschrift, Label und Bild; Tabellen und Werte sind kein Bild', () => {
    expect(readInputFigure(TIKZ)).toEqual({ caption: 'Signalfluss der \\emph{FCU}.', label: 'fig:fcu_signal', image: '', width: '' });
    expect(readInputFigure('\\begin{figure}\\includegraphics[width=6cm]{bilder/x}\\end{figure}')).toMatchObject({ image: 'bilder/x', width: '6cm' });
    expect(readInputFigure('\\newcommand{\\Kp}{2}')).toBeUndefined();
    expect(readInputFigure('\\begin{table}\\begin{tabular}{l}a\\end{tabular}\\end{table}')).toBeUndefined();
  });
  it('findet Datei und Vorschaubild gleichen Namens', () => {
    const files = ['fig_a.tex', 'bilder/fig_a.png', 'bilder/fig_a.pdf', 'alt/fig_a.pdf', 'bilder/fig_ab.pdf', 'sub/b.tex', 'sub/b.jpg'];
    expect(inputPath('fig_a', files)).toBe('fig_a.tex');
    expect(inputPath('./sub/b.tex', files)).toBe('sub/b.tex');
    expect(previewFile('fig_a.tex', files)).toBe('bilder/fig_a.pdf');
    expect(previewFile('sub/b.tex', files)).toBe('sub/b.jpg');
    expect(previewFile('fig_c.tex', files)).toBeUndefined();
  });
  it('figure mit \\input ist eine Abbildung mit Unterschrift, \\input für sich bleibt Block', () => {
    const t = '\\begin{figure}[htbp]\n  \\centering\n  \\input{fig_a}\n  \\caption{C}\n  \\label{fig:a}\n\\end{figure}';
    const n = parse(t).content![0];
    expect(n).toMatchObject({ type: 'figure', attrs: { file: 'fig_a', input: true, caption: 'C' } });
    expect(canonical(n)).toBe(t);
    const two = 'Text.\n\n\\input{fig_a}\n\\input{fig_b}\n\nText.\n';
    expect(serialize(schema.nodeFromJSON(parse(two)).toJSON()).tex).toBe(two);
  });
});
