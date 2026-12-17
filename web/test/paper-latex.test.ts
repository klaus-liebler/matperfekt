// LaTeX-Editor: LaTeX ⇄ Dokumentmodell (src/paper/latex-io.ts). Rundlauf serialize(parse(tex)) === tex, Erkennen der Elemente
// der AALE-Vorlage, kanonische Form geänderter Blöcke, Schema-Gültigkeit (ProseMirror).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonical, escapeText, parse, parseInline, serialize, serializeInline } from '../src/paper/latex-io';
import { schema, type PmNode } from '../src/paper/schema';
import { unzip } from '../src/paper/unzip';

const types = (d: PmNode) => d.content!.map(n => n.type);
const roundtrip = (tex: string) => expect(serialize(parse(tex)).tex).toBe(tex);
const valid = (d: PmNode) => schema.nodeFromJSON(d).check();

/** Testpaper mit allen Elementen aus Abschnitt 4.2 des Konzepts (eigener Text, nicht aus der Vorlage) */
export const ALL_ELEMENTS = String.raw`\documentclass[]{article}
\usepackage{aale}
\title{Prüfstand für Regelkreise}
\author{1}{K. Muster}
\affil{1}{Hochschule, Ort}
\begin{document}
\maketitle

\abstract{Wir zeigen \emph{einen} Prüfstand mit 100\,\% Abdeckung \& mehr.}

\keywords{Regelung, Prüfstand}

\section{Einleitung}\label{sec:einl}

Ein Absatz mit \textbf{fett}, \textit{kursiv}, \underline{unterstrichen}, \texttt{code\_x}, H\textsubscript{2}O und
m\textsuperscript{2}, einer Formel $a^2+b^2=c^2$, einem Zitat~\cite{mueller2020,schmidt2019} und Verweis auf
Gleichung~\eqref{eq:1} sowie Bild~\ref{fig:a}\footnote{Eine Fußnote.} und \url{https://example.org/a_b}.\\
Neue Zeile mit \verb|x_1| und \LaTeX{} und {\small klein}.

\subsection{Listen}
\begin{itemize}
\item Erstens
  \begin{enumerate}
  \item[a)] Unterpunkt
  \end{enumerate}
\item Zweitens
\end{itemize}

\subsubsection*{Ohne Nummer}
\begin{equation}\label{eq:1}
  G(s) = \frac{K}{1 + sT}
\end{equation}

\begin{figure}[htbp]
  \centering
  \includegraphics[width=0.8\linewidth]{bilder/aufbau}
  \caption{Aufbau des Prüfstands}
  \label{fig:a}
\end{figure}

\begin{table}[h!]
  \caption{Werte}
  \begin{tabularx}{\textwidth}{|X|X|}\hline
    a & b \\\hline
  \end{tabularx}
\end{table}

% Kommentar
\newpage
Text mit % Kommentar darin
nach dem Kommentar.

\section{Literatur}
\bibliographystyle{unsrt}
\bibliography{literatur}

\end{document}
`;

describe('Rundlauf', () => {
  it('Testpaper mit allen Elementen bleibt zeichengenau', () => roundtrip(ALL_ELEMENTS));
  it('Randfälle', () => {
    for (const t of ['', 'nur Text', 'a\n\n\nb\n', '\\section{x}', '\\begin{document}\n\\end{document}', '\\begin{itemize}\n\\item a', 'x}y', '$offen',
      '\\documentclass{article}\n\\begin{document}Text\\end{document}\n% hinten\n', 'Text\n\\begin{equation}x\\end{equation}\nweiter', '\t\\textbf{a}  \n  b'])
      roundtrip(t);
  });
  it('ein Overleaf-Fragment mit eigenem Makro', () => roundtrip('\\newcommand{\\R}{\\mathbb{R}}\n\nSei $x\\in\\R$.\n\n\\begin{proof}\nKlar.\n\\end{proof}\n'));
});

describe('Elemente erkennen', () => {
  const d = parse(ALL_ELEMENTS);
  it('Blockarten', () => {
    expect(types(d)).toEqual(['frontmatter', 'raw', 'abstract', 'keywords', 'heading', 'paragraph', 'heading', 'list', 'heading', 'math', 'figure', 'raw', 'raw', 'raw', 'heading', 'raw', 'raw']);
    expect(valid(d)).toBeUndefined();
  });
  it('Überschriften mit Ebene, Stern und Label', () => {
    const h = d.content!.filter(n => n.type === 'heading').map(n => [n.attrs!.level, n.attrs!.star, n.attrs!.label]);
    expect(h).toEqual([[1, false, 'sec:einl'], [2, false, ''], [3, true, ''], [1, false, '']]);
  });
  it('Absatz: Auszeichnungen, Formel, Zitat, Verweise, Fußnote, URL, Zeilenumbruch, LaTeX-Stücke', () => {
    const p = d.content![5].content!;
    const kinds = p.map(n => n.type === 'text' ? `text:${(n.marks ?? []).map(m => m.type).join('+')}` : n.type);
    expect(kinds).toContain('text:bold');
    expect(kinds).toContain('text:italic');
    expect(kinds).toContain('text:code');
    expect(kinds).toContain('text:sub');
    expect(p.find(n => n.type === 'cite')!.attrs!.keys).toBe('mueller2020,schmidt2019');
    expect(p.filter(n => n.type === 'ref').map(n => n.attrs!.cmd)).toEqual(['eqref', 'ref']);
    expect(p.find(n => n.type === 'url')!.attrs!.url).toBe('https://example.org/a_b');
    expect(p.find(n => n.type === 'footnote')!.attrs!.tex).toBe('Eine Fußnote.');
    expect(p.some(n => n.type === 'hard_break')).toBe(true);
    expect(p.filter(n => n.type === 'raw_inline').map(n => n.attrs!.tex)).toEqual(['\\verb|x_1|', '\\LaTeX{}', '{\\small klein}']);
    expect(p.find(n => n.type === 'text' && n.text!.includes('code_x'))).toBeTruthy();
    expect(p.find(n => n.type === 'text' && n.text!.includes('Zitat\u00a0'))).toBeTruthy();
  });
  it('Liste mit Unterliste und eigener Marke', () => {
    const l = d.content![7];
    expect(l.attrs!.kind).toBe('itemize');
    expect(l.content!.length).toBe(2);
    const sub = l.content![0].content![1];
    expect(sub.type).toBe('list');
    expect(sub.content![0].attrs!.label).toBe('a)');
  });
  it('Formel und Abbildung', () => {
    expect(d.content![9].attrs).toMatchObject({ env: 'equation', body: '\\label{eq:1}\n  G(s) = \\frac{K}{1 + sT}\n' });
    expect(d.content![10].attrs).toMatchObject({ file: 'bilder/aufbau', width: '0.8\\linewidth', caption: 'Aufbau des Prüfstands', label: 'fig:a', placement: 'htbp' });
  });
  it('Absatz mit Kommentar und Tabelle bleiben LaTeX-Block', () => {
    expect(d.content![11].attrs!.text).toMatch(/^\\begin\{table\}/);
    expect(d.content![13].attrs!.text).toMatch(/^Text mit %/);
  });
});

describe('geänderte Blöcke', () => {
  it('Absatz wird kanonisch geschrieben, die anderen bleiben', () => {
    const d = parse(ALL_ELEMENTS), p = d.content![5];
    p.content = [{ type: 'text', text: 'Neu: 50 % & mehr_' }, { type: 'text', text: 'fett', marks: [{ type: 'bold' }] }];
    const t = serialize(d).tex;
    expect(t).toContain('\n\nNeu: 50 \\% \\& mehr\\_\\textbf{fett}\n\n\\subsection{Listen}');
    expect(t.replace('Neu: 50 \\% \\& mehr\\_\\textbf{fett}', '')).toBe(ALL_ELEMENTS.replace(/Ein Absatz mit[\s\S]*?und \{\\small klein\}\./, ''));
  });
  it('Auszeichnungen schachteln richtig', () => {
    const t = serializeInline([
      { type: 'text', text: 'a', marks: [{ type: 'bold' }] },
      { type: 'text', text: 'b', marks: [{ type: 'bold' }, { type: 'italic', attrs: { cmd: 'emph' } }] },
      { type: 'text', text: 'c', marks: [{ type: 'italic', attrs: { cmd: 'emph' } }] },
    ]);
    expect(t).toBe('\\textbf{a\\emph{b}}\\emph{c}');
    expect(serializeInline(parseInline(t)!)).toBe(t);
  });
  it('Befehle und Formeln in einer Auszeichnung bleiben darin (\\Large wirkt nur in der Gruppe)', () => {
    for (const t of ['\\textbf{\\Large Bitte lesen.}', '\\emph{siehe $x^2$ und \\cite{a}}'])
      expect(serializeInline(parseInline(t)!)).toBe(t);
  });
  it('Sonderzeichen', () => {
    expect(escapeText('\\ { } % & # _ $ ^ ~ \u00a0 \u202f')).toBe('\\textbackslash{} \\{ \\} \\% \\& \\# \\_ \\$ \\^{} \\~{} ~ \\,');
    expect(serializeInline(parseInline(escapeText('a\\b{c}^~'))!)).toBe(escapeText('a\\b{c}^~'));
  });
  it('neue Liste, Formel, Abbildung, Überschrift', () => {
    expect(canonical({ type: 'list', attrs: { kind: 'enumerate' }, content: [{ type: 'item', attrs: { label: null }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] }))
      .toBe('\\begin{enumerate}\n\\item x\n\\end{enumerate}');
    expect(canonical({ type: 'heading', attrs: { level: 2, star: false, label: 'sec:a' }, content: [{ type: 'text', text: 'A' }] })).toBe('\\subsection{A}\\label{sec:a}');
    expect(canonical({ type: 'figure', attrs: { file: 'bilder/x.pdf', width: '0.5\\linewidth', caption: 'X', label: 'fig:x', placement: 'htbp', star: false } }))
      .toBe('\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.5\\linewidth]{bilder/x.pdf}\n  \\caption{X}\n  \\label{fig:x}\n\\end{figure}');
    // geänderte Liste: kanonisch und wieder einlesbar
    const again = parse(canonical(parse(ALL_ELEMENTS).content![7]));
    expect(again.content![0].type).toBe('list');
  });
  it('Zeilennummern der Blöcke', () => {
    const { tex, lines } = serialize(parse(ALL_ELEMENTS));
    const d = parse(ALL_ELEMENTS), k = d.content!.findIndex(n => n.type === 'figure');
    expect(tex.split('\n')[lines[k] - 1]).toBe('\\begin{figure}[htbp]');
  });
});

const zip = join(import.meta.dirname, '../../Latex_Template_2027.zip');
describe.runIf(existsSync(zip))('Beispielpaper der AALE-Vorlage (lokal)', () => {
  it('Rundlauf und Elemente', async () => {
    const t = new TextDecoder().decode((await unzip(new Uint8Array(readFileSync(zip)))).find(f => f.path.endsWith('template.tex'))!.data);
    roundtrip(t);
    const d = parse(t);
    expect(valid(d)).toBeUndefined();
    const ty = types(d);
    for (const x of ['frontmatter', 'abstract', 'keywords', 'heading', 'list', 'math', 'figure', 'paragraph']) expect(ty, x).toContain(x);
    // die vier Listen der Vorlage werden erkannt (Fortsetzung mit \item[], eigene Zählung a))
    expect(d.content!.filter(n => n.type === 'list').length).toBe(4);
    expect(d.content!.filter(n => n.type === 'math').map(n => n.attrs!.env)).toEqual(['equation*', 'equation']);
  });
});
