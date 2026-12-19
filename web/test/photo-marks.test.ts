// Ziffern über einem Foto (src/paper/photo-marks.ts): Abbildung lesen, Koordinaten und Marken gezielt ändern, Rest zeichengenau.
import { describe, expect, it } from 'vitest';
import { addMark, coords, markMacro, movePart, parsePhoto, removeMark, setField, setNote, setNumber } from '../src/paper/photo-marks';
import { parse, serialize } from '../src/paper/latex-io';

const FIG = String.raw`\begin{figure}[htbp]
  \centering
  % Ziffern über dem Foto: \marke{Nr.}{Ziffer x,y}{Zielpunkt x,y}
  % Zielpunkt leer lassen ({}) = Ziffer ohne Pfeil.
  \begin{tikzpicture}
    \node[anchor=south west, inner sep=0] (foto) {\includegraphics[width=0.8\textwidth]{bilder/anlage.jpg}};
    \begin{scope}[x={(foto.south east)}, y={(foto.north west)}]
      \marke{1}{0.35,0.68}{0.44,0.55}  % Roboter
      \marke{2}{0.29,0.60}{0.235,0.57} % Hubachse
      \marke{10}{0.5, .25}{}
    \end{scope}
  \end{tikzpicture}
  \caption{Anlage mit 100\,\% Ausbau.}
  \label{fig:anlage}
\end{figure}`;
const line = (t: string, n: number) => t.split('\n')[n - 1];

describe('Lesen', () => {
  it('Marken, Beschreibungen und Felder; Kommentare zählen nicht', () => {
    const f = parsePhoto(FIG)!;
    expect(f.marks.map(m => [m.macro, m.num, m.pos, m.target, m.note])).toEqual([
      ['marke', '1', [0.35, 0.68], [0.44, 0.55], 'Roboter'], ['marke', '2', [0.29, 0.6], [0.235, 0.57], 'Hubachse'], ['marke', '10', [0.5, 0.25], null, '']]);
    expect(Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, v.value])))
      .toEqual({ file: 'bilder/anlage.jpg', width: '0.8\\textwidth', caption: 'Anlage mit 100\\,\\% Ausbau.', label: 'fig:anlage' });
    expect(f.other).toBe(false);
  });
  it('weitere TikZ-Befehle werden gemeldet, nicht verschluckt', () => {
    const t = FIG.replace('      \\marke{10}', '      \\draw (0,0) -- (1,1);\n      \\marke{10}');
    expect(parsePhoto(t)!.other).toBe(true);
    expect(parsePhoto(t)!.marks.length).toBe(3);
  });
  it('andere Abbildungen bleiben LaTeX-Block', () => {
    for (const t of ['', '\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}', FIG.replace('x={(foto.south east)}, ', ''), FIG.replace('anchor=south west, ', ''),
      FIG.replace('(foto.north west)', '(bild.north west)'), FIG.replace('\\end{scope}', '')]) expect(parsePhoto(t)).toBeNull();
  });
  it('Markenbefehl aus der Präambel', () => {
    const p = String.raw`% \newcommand{\alt}[3]{\node at (#2) {#1};}
\newcommand{\drei}[3]{#1#2#3}
\newcommand{\marke}[3]{%
  \draw (#2) -- (#3);
  \node[circle, minimum size=4.2mm] at (#2) {#1};}`;
    expect(markMacro(p)).toEqual({ name: 'marke', size: 4.2 });
    expect(markMacro('\\usepackage{tikz}')).toBeNull();
  });
});

describe('Ändern', () => {
  it('Koordinaten: drei Stellen, mindestens zwei', () => expect(coords([0.35, 0.23456])).toBe('0.35,0.235'));
  it('Ziffer und Ziel versetzen: nur diese Zeile, Kommentar in seiner Spalte', () => {
    const t = movePart(FIG, 0, 'pos', [0.4, 0.7]);
    expect(line(t, 8)).toBe('      \\marke{1}{0.40,0.70}{0.44,0.55}  % Roboter');
    const u = movePart(FIG, 0, 'target', [0.4567, 0.5]);
    expect(line(u, 8)).toBe('      \\marke{1}{0.35,0.68}{0.457,0.50} % Roboter');
    expect(u.split('\n').filter((l, k) => l !== FIG.split('\n')[k]).length).toBe(1);
  });
  it('Pfeil aus und wieder an', () => {
    const t = movePart(FIG, 1, 'target', null);
    expect(parsePhoto(t)!.marks[1]).toMatchObject({ target: null, note: 'Hubachse' });
    expect(movePart(t, 1, 'target', [0.235, 0.57])).toBe(FIG);
  });
  it('Ziffer und Beschreibung', () => {
    expect(line(setNumber(FIG, 0, '7'), 8)).toBe('      \\marke{7}{0.35,0.68}{0.44,0.55}  % Roboter');
    expect(setNumber(FIG, 0, '7}')).toBe(FIG);
    expect(line(setNote(FIG, 0, 'Arm'), 8)).toBe('      \\marke{1}{0.35,0.68}{0.44,0.55}  % Arm');
    expect(line(setNote(FIG, 2, 'neu'), 10)).toBe('      \\marke{10}{0.5, .25}{} % neu');
    expect(line(setNote(FIG, 0, ''), 8)).toBe('      \\marke{1}{0.35,0.68}{0.44,0.55}');
  });
  it('hinzufügen und löschen', () => {
    const r = addMark(FIG, undefined, [0.5, 0.5], [0.58, 0.42])!;
    expect(r.index).toBe(3);
    expect(line(r.text, 11)).toBe('      \\marke{11}{0.50,0.50}{0.58,0.42}');
    expect(removeMark(r.text, 3)).toBe(FIG);
    const none = removeMark(removeMark(removeMark(FIG, 0), 0), 0);
    expect(parsePhoto(none)!.marks).toEqual([]);
    expect(addMark(none, undefined, [0.5, 0.5], null)).toBeNull();
    expect(line(addMark(none, 'marke', [0.5, 0.5], null)!.text, 8)).toBe('      \\marke{1}{0.50,0.50}{}');
  });
  it('alles in einer Zeile', () => {
    const t = FIG.replace(/\n\s*\\marke\{1\}[\s\S]*?\\end\{scope\}/, '\\marke{1}{0.1,0.2}{}\\end{scope}');
    expect(parsePhoto(addMark(t, undefined, [0.5, 0.5], null)!.text)!.marks.length).toBe(2);
    expect(setNote(t, 0, 'x')).toBe(t);
    expect(parsePhoto(removeMark(t, 0))!.marks).toEqual([]);
  });
  it('Felder', () => {
    expect(setField(FIG, 'width', '12cm')).toBe(FIG.replace('0.8\\textwidth', '12cm'));
    expect(setField(FIG, 'caption', 'Neu')).toContain('\\caption{Neu}');
  });
  it('im Dokument: bleibt LaTeX-Block, Rundlauf zeichengenau', () => {
    const tex = `\\begin{document}\nText\n\n${FIG}\n\nText\n\\end{document}\n`, d = parse(tex);
    expect(d.content!.filter(n => n.type === 'raw' && parsePhoto(n.attrs!.text)).length).toBe(1);
    expect(serialize(d).tex).toBe(tex);
  });
});
