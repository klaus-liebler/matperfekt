// LaTeX-Editor: Tabellen als echte Tabellen (src/paper/table-io.ts). Rundlauf LaTeX → Modell → LaTeX unverändert,
// Erkennen von Spalten, Linien, Abständen und Zellinhalt, geänderte Tabellen in kanonischer Form, Grenzen (multicolumn → LaTeX-Block).
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/paper/latex-io';
import { schema, type PmNode } from '../src/paper/schema';
import { parseSpec, specColumns, specInsert, specRemove, widthShare, newTable, tableCanonical } from '../src/paper/table-io';

/** Nach Klaus' Beschreibung (17.12.2026): p-Spalten in \linewidth, booktabs, \\[2pt], \textbf, \emph, \cite, ~ und Tab.~B.1 */
export const KLAUS_TABLE = String.raw`\begin{table}[htbp]
  \centering
  \caption{Vergleich der Ansätze zur heapfreien Speicherverwaltung}
  \label{tab:ansaetze}
  \begin{tabular}{p{0.21\linewidth}p{0.22\linewidth}p{0.51\linewidth}}
    \toprule
    \textbf{Ansatz} & \textbf{Norm} & \textbf{Bewertung} \\
    \midrule
    Statische Pools & IEC~61508-3 & \emph{empfohlen} für SIL~3, siehe Tab.~B.1~\cite{iec61508} \\[2pt]
    Stack-Allokation & MISRA~C:2012 & Regel~21.3 verbietet \texttt{malloc}~\cite{misra2012,autosar} \\[2pt]
    Heap mit Prüfung & ISO~26262-6 & nur mit Nachweis der Fragmentierungsfreiheit (Tab.~B.1) \\
    \bottomrule
  \end{tabular}
\end{table}`;

const doc = (body: string) => `\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\n\nText davor.\n\n${body}\n\nText danach.\n\n\\end{document}\n`;
const tableOf = (tex: string) => parse(tex).content!.find(n => n.type === 'table');
const viaPm = (tex: string) => serialize(schema.nodeFromJSON(parse(tex)).toJSON()).tex;
const cellTypes = (n: PmNode) => n.content!.map(r => r.content!.map(c => (c.content ?? []).map(x => x.type).join('+')));

describe('Tabelle aus Klaus\' Beispiel', () => {
  const tex = doc(KLAUS_TABLE);
  it('wird als Tabelle erkannt, nicht als LaTeX-Block', () => {
    const t = tableOf(tex)!;
    expect(t).toBeTruthy();
    expect(t.attrs).toMatchObject({ placement: 'htbp', centering: true, captionTop: true, label: 'tab:ansaetze', spec: 'p{0.21\\linewidth}p{0.22\\linewidth}p{0.51\\linewidth}', bottom: ['\\bottomrule'] });
    expect(t.content!.length).toBe(4);
    expect(t.content!.map(r => r.attrs!.rules)).toEqual([['\\toprule'], ['\\midrule'], [], []]);
    expect(t.content!.map(r => r.attrs!.space)).toEqual([null, '2pt', '2pt', null]);
    const cells = cellTypes(t);
    expect(cells[0]).toEqual(['text', 'text', 'text']);
    expect(cells[1][2]).toContain('cite');
    expect(cells[2][2]).toContain('cite');
    expect(JSON.stringify(t.content![1].content![2])).toContain('Tab.\u00a0B.1');
    expect(specColumns(t.attrs!.spec).map(c => widthShare(c.width))).toEqual([0.21, 0.22, 0.51]);
  });
  it('Rundlauf LaTeX → Modell → LaTeX unverändert (auch über ProseMirror)', () => {
    expect(serialize(parse(tex)).tex).toBe(tex);
    expect(viaPm(tex)).toBe(tex);
    schema.nodeFromJSON(parse(tex)).check();
  });
  it('kanonische Form ist das Beispiel selbst (Änderung an einer Zelle bleibt im Stil)', () => {
    expect(tableCanonical(tableOf(tex)!)).toBe(KLAUS_TABLE);
    const json = JSON.parse(JSON.stringify(parse(tex)));
    const t = json.content.find((n: PmNode) => n.type === 'table');
    t.content[2].content[1].content = [{ type: 'text', text: 'MISRA C:2023' }];
    const out = serialize(json).tex;
    expect(out).toBe(tex.replace('MISRA~C:2012', 'MISRA C:2023'));
  });
});

describe('Tabellen: Varianten und Grenzen', () => {
  it('l/c/r mit \\hline, Unterschrift unten, letzte Zeile ohne \\\\', () => {
    const t = String.raw`\begin{table}
\begin{tabular}{|l|c|r|}
\hline
a & $x^2$ & 3 \\ \hline
b & & 4
\end{tabular}
\caption{Unten}\label{tab:u}
\end{table}`;
    const n = tableOf(doc(t))!;
    expect(n.attrs).toMatchObject({ captionTop: false, centering: false, label: 'tab:u', bottom: [] });
    expect(n.content!.map(r => r.attrs!.br)).toEqual([true, false]);
    expect(n.content![1].attrs!.rules).toEqual(['\\hline']);
    expect(specColumns(n.attrs!.spec).map(c => c.align)).toEqual(['l', 'c', 'r']);
    expect(viaPm(doc(t))).toBe(doc(t));
    // kanonisch neu geschrieben übersetzt dasselbe
    expect(tableCanonical(n)).toBe('\\begin{table}\n  \\begin{tabular}{|l|c|r|}\n    \\hline\n    a & $x^2$ & 3 \\\\\n    \\hline\n    b &  & 4\n  \\end{tabular}\n  \\caption{Unten}\n  \\label{tab:u}\n\\end{table}');
  });
  it('multicolumn, multirow, Kommentare und weiterer Inhalt bleiben LaTeX-Block', () => {
    for (const body of [
      '\\begin{table}\\begin{tabular}{ll}\\multicolumn{2}{c}{x}\\\\ a & b\\end{tabular}\\end{table}',
      '\\begin{table}\\begin{tabular}{ll}a & b % Kommentar\n\\\\\\end{tabular}\\end{table}',
      // \small allein geht seit 17.12.2026 (AALE-Tabellen); weiterer Inhalt daneben nicht
      '\\begin{table}\\small\\vspace{2pt}\\begin{tabular}{ll}a & b\\end{tabular}\\end{table}',
      '\\begin{table}\\begin{tabular}{*{2}{c}}a & b\\end{tabular}\\end{table}',
    ]) {
      expect(tableOf(doc(body))).toBeUndefined();
      expect(serialize(parse(doc(body))).tex).toBe(doc(body));
    }
  });
  it('Spaltenformat: zerlegen, einfügen, löschen', () => {
    expect(parseSpec('@{}lp{2cm}>{\\centering}c@{}')!.filter(t => t.col).length).toBe(3);
    expect(specInsert('p{0.2\\linewidth}l', 1, 'c')).toBe('p{0.2\\linewidth}cl');
    expect(specInsert('ll', 2)).toBe('lll');
    expect(specRemove('|l|c|r|', 1)).toBe('|l||r|');
    expect(widthShare('3.4cm')).toBeCloseTo(0.2);
  });
  it('neue Tabelle ist gültig und wird wieder als Tabelle gelesen', () => {
    const n = newTable(3, 3, true);
    schema.nodeFromJSON(n).check();
    const t = tableCanonical(n);
    expect(t).toContain('\\toprule');
    expect(tableCanonical(tableOf(doc(t))!)).toBe(t);
  });
});
