// Tabellen aus den AALE-2027-Papern (Kopien der table-Umgebungen aus factory_in_a_box/paper_aale2027: Volltext,
// short – gleiche Tabelle wie Volltext – und vollbeitrag/AALE2027_FCU, Stand 17.12.2026) erscheinen in „Bearbeiten“ als
// echte Tabellen: \centering und \small vor \caption/\label, p- und >{\raggedright}p-Spalten, \,\%, C\#,
// \textsuperscript, ~, \cite, \emph, \- in Zellen. Rundlauf byte-genau; was LaTeX-Block bleibt, nennt den Grund.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/paper/latex-io';
import { schema } from '../src/paper/schema';
import { parseTable, tableCanonical, tableProblem } from '../src/paper/table-io';
import { cellAlignDecorations } from '../src/paper/editor-view';

const dir = new URL('./fixtures/aale-tabellen/', import.meta.url);
const tables = readdirSync(dir).filter(f => f.endsWith('.tex')).map(f => [f, readFileSync(new URL(f, dir), 'utf8').replace(/\r\n/g, '\n')] as const);
const doc = (t: string) => `\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\n\nText davor.\n\n${t}\n\nText danach.\n\n\\end{document}\n`;

describe('AALE-Tabellen', () => {
  it('alle sieben gefunden', () => expect(tables.map(([f]) => f)).toEqual(['fcu-1.tex', 'fcu-2.tex', 'fcu-3.tex', 'fcu-4.tex', 'fcu-5.tex', 'fcu-6.tex', 'volltext-1.tex']));
  for (const [f, t] of tables) {
    it(`${f}: echte Tabelle, Rundlauf byte-genau`, () => {
      const n = parseTable(t, false);
      expect(n, tableProblem()).not.toBeNull();
      expect(n!.attrs!.size).toBe('small');
      expect(n!.attrs!.centering).toBe(true);
      const pm = parse(doc(t));
      expect(pm.content!.some(x => x.type === 'table')).toBe(true);
      expect(serialize(pm).tex).toBe(doc(t));
      expect(serialize(schema.nodeFromJSON(pm).toJSON()).tex).toBe(doc(t));
      // geändert geschrieben (kanonisch) und wieder gelesen: gleicher Inhalt, \small bleibt
      const canon = tableCanonical(n!);
      expect(canon).toContain('\\small');
      expect(parseTable(canon, false)!.content).toEqual(n!.content);
    });
  }
  it('Zelleninhalte: Escapes und Befehle bleiben erhalten', () => {
    const n = parseTable(tables.find(([f]) => f === 'fcu-1.tex')![1], false)!;
    const text = JSON.stringify(n.content);
    for (const s of ['87,1', 'C#', 'Rev.\u00a03', 'CiA\u00a0310-1']) expect(text).toContain(s);
    expect(tableCanonical(n)).toContain('I\\textsuperscript{2}C');
    expect(tableCanonical(n)).toContain('C\\#-Testprogramm');
  });
  it('>{\\raggedright\\arraybackslash}p{…}: linksbündig, kein Blocksatz', () => {
    const t = tables.find(([f]) => f === 'fcu-3.tex')![1];
    const d = schema.nodeFromJSON(parse(doc(t)));
    expect(cellAlignDecorations(d).find().length).toBe(0);
    const plain = schema.nodeFromJSON(parse(doc(tables.find(([f]) => f === 'fcu-1.tex')![1])));
    expect(cellAlignDecorations(plain).find().length).toBeGreaterThan(0);
  });
  it('was LaTeX-Block bleibt, nennt den Grund (nur die Tabelle)', () => {
    const multi = '\\begin{table}[htbp]\n\\centering\n\\begin{tabular}{ll}\n\\multicolumn{2}{c}{Kopf} \\\\\na & b \\\\\n\\end{tabular}\n\\end{table}';
    const pm = parse(doc(multi));
    const raw = pm.content!.find(x => x.type === 'raw' && x.attrs!.text.includes('multicolumn'))!;
    expect(raw.attrs!.why).toBe('\\multicolumn wird nicht unterstützt');
    expect(pm.content!.filter(x => x.type === 'paragraph').length).toBe(2); // Text davor und danach bleiben Absätze
    expect(parseTable('\\begin{table}\n\\begin{tabularx}{\\linewidth}{lX}\na & b\\\\\n\\end{tabularx}\n\\end{table}', false)).toBeNull();
    expect(tableProblem()).toMatch(/tabularx wird nicht unterstützt/);
  });
});
