// LaTeX-Editor: Textstatistik und Gliederung (src/paper/stats.ts)
import { describe, expect, it } from 'vitest';
import { countPlain, outline, plainOfTex, sectionAt, textStats } from '../src/paper/stats';
import { KLAUS_TABLE } from './paper-table.test';

const TEX = String.raw`\documentclass{article}
\usepackage{aale}
\title{Heapfreie Regelung}
\begin{document}
\maketitle
\abstract{Wir zeigen, wie es geht.}
\keywords{Echtzeit, Speicher}

\section{Einleitung}\label{sec:einl}
Das ist der \textbf{erste} Absatz mit $x^2$ und einem Zitat~\cite{a,b}. % Kommentar zählt nicht
Er geht weiter\footnote{Eine Fußnote mit vier Wörtern.}.

\subsection{Ziel}
Zweiter Absatz, siehe Abschnitt~\ref{sec:einl}.

\begin{equation}
  y = K u
\end{equation}

\begin{figure}[htbp]
  \centering
  \includegraphics[width=0.5\linewidth]{bilder/a.png}
  \caption{Aufbau der Strecke}
  \label{fig:a}
\end{figure}

${KLAUS_TABLE}

\section*{Danksagung}
Danke.

\end{document}
`;

describe('Textstatistik', () => {
  it('zählt Wörter ohne Befehle, Formeln, Zitate und Kommentare, getrennt nach Teilen', () => {
    const s = textStats(TEX);
    // Haupttext: Zusammenfassung (5) + Stichwörter (2) + Absatz 1 (9 + 3) + Absatz 2 (4) + Danke (1) + Tabelle (3 + 11 + 8 + 12; „Tab. B.1“ = 2 Wörter)
    expect(s.headings.words).toBe(2 + 1 + 1 + 1); // Titel, Einleitung, Ziel, Danksagung
    expect(s.captions.words).toBe(3 + 6);         // Bild, Tabelle
    expect(s.footnotes.words).toBe(5);
    expect([s.paragraphs, s.sections, s.figures, s.tables, s.mathInline, s.mathDisplay, s.cites]).toEqual([5, 3, 1, 1, 1, 1, 5]);
    expect(s.main.words).toBe(5 + 2 + 12 + 4 + 1 + 34);
    expect(s.pagesExact).toBe(false);
    expect(s.pages).toBeGreaterThan(0.5);
    expect(textStats(TEX, 3)).toMatchObject({ pages: 3, pagesExact: true });
  });
  it('Fußnoten mit optionalem Argument oder Leerzeichen im Quelltext-Absatz (endet sicher)', () => {
    const s = textStats('\\begin{document}\n\nText % k\nmehr\\footnote [2]{zwei Wörter} und\\footnote{drei kleine Wörter}.\n\n\\end{document}\n');
    expect([s.footnotes.words, s.main.words]).toEqual([5, 3]);
  });
  it('Unterschrift mit tief verschachtelten Klammern in einem LaTeX-Block: schnell (früher exponentielle Regex)', () => {
    const cap = Array.from({ length: 30 }, (_, k) => `{\\em {Teil ${k}}}`).join(' ');
    const t0 = Date.now();
    const s = textStats(`\\begin{document}\n\n\\begin{figure}\\small\n\\includegraphics{a}\\caption{Bild ${cap}}\n\\end{figure}\n\n\\end{document}\n`);
    expect(Date.now() - t0).toBeLessThan(200);
    expect([s.figures, s.captions.words]).toEqual([1, 61]);
  });
  it('Hilfsfunktionen', () => {
    expect(countPlain('Tab. B.1, SIL 3 und Fragmentierungs-freiheit')).toEqual({ words: 6, letters: 33 });
    expect(plainOfTex('\\emph{empfohlen} für SIL~3, siehe Tab.~B.1~\\cite{x} $a$ % weg').replace(/\s+/g, ' ').trim()).toBe('empfohlen für SIL 3, siehe Tab. B.1');
  });
});

describe('Gliederung', () => {
  it('Abschnitte mit Ebene, Titel, Label und Zeile', () => {
    const o = outline(TEX);
    expect(o.map(x => [x.level, x.title, x.label, x.star])).toEqual([[1, 'Einleitung', 'sec:einl', false], [2, 'Ziel', '', false], [1, 'Danksagung', '', true]]);
    const lines = TEX.split('\n');
    expect(o.map(x => lines[x.line - 1])).toEqual(['\\section{Einleitung}\\label{sec:einl}', '\\subsection{Ziel}', '\\section*{Danksagung}']);
    expect(sectionAt(o, o[1].block + 1)).toBe(1);
    expect(sectionAt(o, 0)).toBe(-1);
  });
});
