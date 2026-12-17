// Ausrichtung der Tabellenzellen in „Bearbeiten“ (paper/editor-view.ts: cellAlignDecorations): Klasse je Zelle nach
// dem Spaltenformat, ohne Grenze der Spaltenzahl (früher nth-child-Regeln bis 12 Spalten).
import { describe, expect, it } from 'vitest';
import { parse } from '../src/paper/latex-io';
import { schema } from '../src/paper/schema';
import { cellAlignDecorations } from '../src/paper/editor-view';

const table = (spec: string, cols: number) => String.raw`\begin{table}[htbp]
  \centering
  \caption{Breit}
  \label{tab:breit}
  \begin{tabular}{${spec}}
    \hline
    ${Array.from({ length: cols }, (_, k) => `K${k + 1}`).join(' & ')} \\
    ${Array.from({ length: cols }, (_, k) => String(k + 1)).join(' & ')} \\
    \hline
  \end{tabular}
\end{table}`;

const classes = (tex: string) => {
  const doc = schema.nodeFromJSON(parse(`\\documentclass{article}\n\\begin{document}\n${tex}\n\\end{document}\n`));
  const out: string[][] = [];
  const set = cellAlignDecorations(doc);
  doc.descendants((n, pos) => {
    if (n.type.name === 'table_row') {
      const row: string[] = [];
      n.forEach((cell, off) => {
        const at = pos + 1 + off;
        const d = set.find(at, at + cell.nodeSize).find(x => x.from === at && x.to === at + cell.nodeSize);
        row.push((d as unknown as { type: { attrs: { class?: string } } })?.type.attrs.class ?? '');
      });
      out.push(row);
      return false;
    }
    return true;
  });
  return out;
};

describe('Tabellen: Ausrichtung je Zelle', () => {
  it('l ohne Klasse, c und r, p{…} als Blocksatz', () => {
    const rows = classes(table('lcrp{0.3\\linewidth}', 4));
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toEqual(['', 'pp-c', 'pp-r', 'pp-p']);
  });
  it('mehr als 12 Spalten', () => {
    const spec = 'l' + 'cr'.repeat(7); // 15 Spalten
    const rows = classes(table(spec, 15));
    expect(rows[0]).toHaveLength(15);
    expect(rows[1].slice(12)).toEqual(['pp-r', 'pp-c', 'pp-r']);
    expect(rows[1][0]).toBe('');
  });
});
