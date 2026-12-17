// Skript → Paper (Konzept §10.2): Paper.Value, Paper.Table und Paper.Figure (Api/Paper.cs) schreiben in das offene Paper.
// Werte stehen als \newcommand in werte.tex (paper.tex bindet sie mit \input{werte} ein, bleibt also ohne MatPerfekt
// übersetzbar), Tabellen in tabellen/<label>.tex, Diagramme als PDF in bilder/<label>.pdf. Das Skript wird in
// paper.mppaper.json vermerkt (scripts), Diagramme zusätzlich als verknüpfte Grafik (graphics): „Aktualisieren“ im
// Reiter Formatierung lässt die Skripte noch einmal laufen.
import type { PaperOp } from '../script/host';
import type { GraphicLink } from './mp-graphics';

export const VALUES_FILE = 'werte.tex';
const HEAD = '% Werte aus MatPerfekt (Paper.Value in Skripten; Reiter Formatierung ▸ Aktualisieren schreibt die Datei neu).\n% Im Text: \\Name{} oder in Formeln \\Name. Von Hand geänderte Werte überschreibt der nächste Lauf.\n';

export interface PaperValue { tex: string; script?: string }

/** werte.tex lesen: Name → LaTeX-Text und Skript (Kommentar am Zeilenende) */
export function parseValues(text: string): Map<string, PaperValue> {
  const out = new Map<string, PaperValue>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*\\(?:re)?newcommand\{?\\([A-Za-z]+)\}?\{/.exec(line);
    if (!m) continue;
    // Argument mit geschachtelten Klammern ({,} im Dezimalkomma)
    let depth = 1, i = m[0].length;
    for (; i < line.length && depth; i++) { if (line[i] === '\\') { i++; continue; } if (line[i] === '{') depth++; else if (line[i] === '}') depth--; }
    if (depth) continue;
    const tex = line.slice(m[0].length, i - 1), rest = /^\s*%\s*(.+?)\s*$/.exec(line.slice(i));
    out.set(m[1], { tex, script: rest?.[1] });
  }
  return out;
}

/** werte.tex schreiben (Reihenfolge wie bisher, neue Werte hinten) */
export function valuesText(values: Map<string, PaperValue>): string {
  return HEAD + [...values].map(([name, v]) => `\\newcommand{\\${name}}{${v.tex}}${v.script ? ` % ${v.script}` : ''}`).join('\n') + '\n';
}

/** Lesbarer Wert für die Marke in „Bearbeiten“: 2{,}5\,\textnormal{s} → „2,5 s“ */
export function valueDisplay(tex: string): string {
  return tex.replace(/\\ensuremath/g, '').replace(/\{,\}/g, ',').replace(/\\textnormal\{([^}]*)\}/g, '$1').replace(/\\,/g, '\u202f')
    .replace(/\s*\\cdot\s*10\^\{(-?\d+)\}/g, (_, e: string) => `·10${[...e].map(c => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(c)]).join('')}`)
    .replace(/\\%/g, '%').replace(/[{}]/g, '');
}

/** paper.tex bindet werte.tex ein: \input{werte} vor \begin{document}; unverändert, wenn es schon drinsteht */
export function withValuesInput(tex: string): string {
  if (/\\input\{werte(\.tex)?\}/.test(tex)) return tex;
  const i = tex.indexOf('\\begin{document}');
  if (i < 0) return `\\input{werte}\n${tex}`;
  return `${tex.slice(0, i)}\\input{werte} % Werte aus MatPerfekt (Paper.Value)\n${tex.slice(i)}`;
}

export interface PaperChanges {
  /** neuer Inhalt von werte.tex, wenn sich Werte geändert haben */
  values?: string;
  /** weitere Dateien relativ zum Ordner des Papers */
  files: [string, string | Uint8Array][];
  graphics: GraphicLink[];
  scripts: string[];
  compile: boolean;
  /** Hinweise fürs Command Window */
  notes: string[];
}

/** Was die Aufträge eines Laufs im Paper ändern (rein, ohne Dateizugriff: test/paper-link.test.ts) */
export function planPaper(ops: PaperOp[], state: { values: Map<string, PaperValue>; graphics: GraphicLink[]; scripts: string[]; text: string }, script?: string): PaperChanges {
  const values = new Map(state.values), graphics = [...state.graphics], files: [string, string | Uint8Array][] = [], notes: string[] = [];
  let changedValues = false, compile = false;
  const used = (s: string) => state.text.includes(s);
  for (const op of ops) {
    if (op.op === 'value') {
      const old = values.get(op.name);
      if (old?.tex !== op.tex || old.script !== script) { values.set(op.name, { tex: op.tex, script }); changedValues = true; }
      if (!old && !used(`\\${op.name}`)) notes.push(`Paper: Wert \\${op.name} = ${valueDisplay(op.tex)} in werte.tex, im Text mit \\${op.name}{} einsetzen (Reiter Formatierung ▸ Wert)`);
    } else if (op.op === 'table') {
      const file = `tabellen/${op.label}.tex`;
      files.push([file, op.tex]);
      if (!used(`tabellen/${op.label}`)) notes.push(`Paper: Tabelle ${file} geschrieben, im Paper mit \\input{tabellen/${op.label}} einbinden, Verweis \\ref{tab:${op.label}}`);
    } else if (op.op === 'figure') {
      const file = `bilder/${op.label}.pdf`;
      files.push([file, op.pdf]);
      const link: GraphicLink = { file, source: { kind: 'figure', script: script ?? '', figure: op.figure, width: op.width, height: op.height } };
      const i = graphics.findIndex(g => g.file === file);
      if (script) { if (i >= 0) graphics[i] = link; else graphics.push(link); }
      if (!used(file) && !used(`bilder/${op.label}}`)) notes.push(`Paper: Bild ${file} geschrieben, einfügen mit Reiter Formatierung ▸ Bild oder \\includegraphics{${file}}, Label fig:${op.label}`);
    } else compile = true;
  }
  const scripts = script && ops.some(o => o.op !== 'compile') && !state.scripts.includes(script) ? [...state.scripts, script] : state.scripts;
  return { values: changedValues ? valuesText(values) : undefined, files, graphics, scripts, compile, notes };
}
