// Autovervollständigung im LaTeX-Quelltext (paper/latex-complete.ts)
import { describe, expect, it } from 'vitest';
import { completeAt, type CompleteSource } from '../src/paper/latex-complete';

const src: CompleteSource = {
  labels: [{ key: 'fig:regelkreis', what: 'Bild' }, { key: 'tab:pole', what: 'Tabelle' }, { key: 'eq:pid' }],
  bib: [{ key: 'lunze2020', label: 'Lunze: Regelungstechnik 1 (2020)' }, { key: 'misra2023', label: 'MISRA C++:2023' }],
  files: ['bilder/sprung.pdf', 'bilder/foto.jpg', 'werte.tex', 'tabellen/pole.tex', 'literatur.bib'],
  values: [{ name: 'Kp', display: '1,8' }],
};
const labels = (r: ReturnType<typeof completeAt>) => r?.items.map(i => i.label);

describe('Autovervollständigung LaTeX', () => {
  it('Labels nach \\ref, gefiltert, ab der offenen Klammer', () => {
    const r = completeAt('siehe Bild~\\ref{fig', src)!;
    expect(labels(r)).toEqual(['fig:regelkreis']);
    expect(r.from).toBe('siehe Bild~\\ref{'.length);
    expect(labels(completeAt('\\eqref{', src))).toEqual(['fig:regelkreis', 'tab:pole', 'eq:pid']);
  });
  it('Literatur nach \\cite, auch nach Komma und über den Titel', () => {
    expect(labels(completeAt('\\cite{lunze2020, MIS', src))).toEqual(['misra2023']);
    expect(completeAt('\\cite{lunze2020, MIS', src)!.from).toBe('\\cite{lunze2020, '.length);
    expect(labels(completeAt('\\citep[S.~3]{regelung', src))).toEqual(['lunze2020']);
  });
  it('Bilder nach \\includegraphics, .tex nach \\input (ohne Endung)', () => {
    expect(labels(completeAt('\\includegraphics[width=\\linewidth]{bil', src))).toEqual(['bilder/sprung.pdf', 'bilder/foto.jpg']);
    expect(labels(completeAt('\\input{', src))).toEqual(['werte', 'tabellen/pole']);
  });
  it('Umgebungen und Befehle; Werte aus werte.tex zuerst', () => {
    expect(labels(completeAt('\\begin{ta', src))).toEqual(['table', 'tabular']);
    const r = completeAt('Text \\sub', src)!;
    expect(labels(r)).toEqual(['subsection', 'subsubsection']);
    expect(r.items[0].snippet).toBe(true);
    expect(completeAt('\\K', src)!.items[0]).toMatchObject({ label: 'Kp', insert: 'Kp{}', kind: 'value' });
    expect(completeAt('kein Befehl', src)).toBeUndefined();
  });
});

describe('Kommentare (todonotes)', () => {
  it('\\todo als Befehl, Optionen in \\todo[…', () => {
    expect(completeAt('\\tod', src)!.items.map(i => i.detail)).toEqual(['Kommentar am Rand (todonotes)', 'Kommentar im Text (todonotes)']);
    expect(labels(completeAt('Text\\todo[', src))).toContain('color=green!20');
    const r = completeAt('\\todo[author=X,in', src)!;
    expect(r).toMatchObject({ from: 15 });
    expect(labels(r)).toEqual(['inline']);
  });
});
