// Dokumentmodell des LaTeX-Editors (ProseMirror, MIT): genau die Elemente, die die AALE-Vorlage vorsieht
// (docs/latex-editor-konzept.md, Abschnitt 4.2). Alles andere ist ein LaTeX-Block (raw/raw_inline) mit seinem Quelltext.
// Blöcke merken sich ihren Originaltext (src), den Leerraum davor (pre) und ihre kanonische Form beim Einlesen (canon):
// Unveränderte Blöcke schreibt der Serialisierer zeichengenau zurück (latex-io.ts).
import { Schema, type NodeSpec, type MarkSpec } from 'prosemirror-model';

const keep = { pre: { default: '\n\n' }, src: { default: null }, canon: { default: null } };

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },
  /** Präambel bis einschließlich \begin{document}: Titelei als Formular, Rest als Quelltext */
  frontmatter: { group: 'block', atom: true, selectable: true, attrs: { src: { default: '' }, pre: { default: '' } } },
  paragraph: { group: 'block', content: 'inline*', attrs: { ...keep }, parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
  heading: { group: 'block', content: 'inline*', defining: true, attrs: { level: { default: 1 }, star: { default: false }, label: { default: '' }, ...keep },
    toDOM: n => [`h${Math.min(n.attrs.level + 1, 6)}`, { class: `pp-h pp-h${n.attrs.level}`, 'data-label': n.attrs.label || null }, 0] },
  abstract: { group: 'block', content: 'inline*', attrs: { ...keep }, toDOM: () => ['div', { class: 'pp-abstract', 'data-title': 'Zusammenfassung' }, 0] },
  keywords: { group: 'block', content: 'inline*', attrs: { ...keep }, toDOM: () => ['div', { class: 'pp-keywords', 'data-title': 'Stichwörter' }, 0] },
  list: { group: 'block', content: 'item+', attrs: { kind: { default: 'itemize' }, ...keep },
    toDOM: n => [n.attrs.kind === 'enumerate' ? 'ol' : 'ul', { class: `pp-list pp-${n.attrs.kind}` }, 0] },
  item: { content: '(paragraph | list)+', defining: true, attrs: { label: { default: null } },
    toDOM: n => ['li', { 'data-label': n.attrs.label, class: n.attrs.label != null ? 'pp-labeled' : null }, 0] },
  /** Abgesetzte Formel: Umgebung und Inhalt als LaTeX */
  math: { group: 'block', atom: true, attrs: { env: { default: 'equation' }, body: { default: '' }, ...keep } },
  figure: { group: 'block', atom: true, attrs: { file: { default: '' }, width: { default: '' }, caption: { default: '' }, label: { default: '' }, placement: { default: 'htbp' }, star: { default: false },
    /** \input{file} (TikZ-Datei) statt \includegraphics */ input: { default: false }, ...keep } },
  /** Tabelle (table mit tabular, table-io.ts): Zeilen und Zellen editierbar, Spaltenformat, Linien und Unterschrift als Attribute */
  table: { group: 'block', content: 'table_row+', isolating: true,
    attrs: { spec: { default: 'l' }, caption: { default: null }, label: { default: '' }, captionTop: { default: true }, centering: { default: true },
      placement: { default: 'htbp' }, star: { default: false }, bottom: { default: [] }, size: { default: null },
      /** Legende unter der tabular: Text, Satzbefehle davor/danach, steht vor der Unterschrift */
      note: { default: null }, notePre: { default: '' }, notePost: { default: '' }, noteFirst: { default: false }, ...keep } },
  /** rules: Linien vor der Zeile (\toprule, \midrule, \hline …); space: Abstand nach \\ ([2pt]); br: Zeile endet mit \\ */
  table_row: { content: 'table_cell+', attrs: { rules: { default: [] }, space: { default: null }, br: { default: true } },
    toDOM: n => ['tr', { class: (n.attrs.rules as string[]).map(r => 'pp-r-' + r.replace(/^\\/, '').replace(/[^a-z].*$/, '')).join(' ') || null }, 0] },
  table_cell: { content: 'inline*', isolating: true, toDOM: () => ['td', 0] },
  /** LaTeX-Block: wird unverändert geschrieben und im Editor als Quelltext bearbeitet */
  /** why: Grund, warum der Block LaTeX blieb (z. B. Tabelle mit \multicolumn), für den Tooltip */
  raw: { group: 'block', atom: true, attrs: { text: { default: '' }, pre: { default: '\n\n' }, why: { default: '' } } },
  text: { group: 'inline' },
  math_inline: { group: 'inline', inline: true, atom: true, attrs: { tex: { default: '' }, delim: { default: '$' } } },
  cite: { group: 'inline', inline: true, atom: true, attrs: { keys: { default: '' }, opt: { default: null }, cmd: { default: 'cite' } } },
  ref: { group: 'inline', inline: true, atom: true, attrs: { key: { default: '' }, cmd: { default: 'ref' } } },
  footnote: { group: 'inline', inline: true, atom: true, attrs: { tex: { default: '' } } },
  url: { group: 'inline', inline: true, atom: true, attrs: { url: { default: '' } } },
  raw_inline: { group: 'inline', inline: true, atom: true, attrs: { tex: { default: '' } } },
  /** Kommentar (todonotes, paper/todo.ts): \todo[opts]{text}; opts unverändert als Text (Autor, Datum, erledigt, inline) */
  todo: { group: 'inline', inline: true, atom: true, attrs: { opts: { default: null }, text: { default: '' } } },
  hard_break: { group: 'inline', inline: true, selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
};

// Reihenfolge = Schachtelung beim Schreiben (äußere zuerst)
const marks: Record<string, MarkSpec> = {
  bold: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
  italic: { attrs: { cmd: { default: 'emph' } }, parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
  underline: { parseDOM: [{ tag: 'u' }], toDOM: () => ['u', 0] },
  smallcaps: { toDOM: () => ['span', { class: 'pp-sc' }, 0] },
  code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  sup: { excludes: 'sub', parseDOM: [{ tag: 'sup' }], toDOM: () => ['sup', 0] },
  sub: { excludes: 'sup', parseDOM: [{ tag: 'sub' }], toDOM: () => ['sub', 0] },
};

export const schema = new Schema({ nodes, marks });

/** Befehl je Auszeichnung */
export const MARK_CMD: Record<string, string> = { bold: 'textbf', underline: 'underline', smallcaps: 'textsc', code: 'texttt', sup: 'textsuperscript', sub: 'textsubscript' };
export const CMD_MARK: Record<string, [string, Record<string, string>?]> = {
  textbf: ['bold'], emph: ['italic', { cmd: 'emph' }], textit: ['italic', { cmd: 'textit' }], underline: ['underline'],
  textsc: ['smallcaps'], texttt: ['code'], textsuperscript: ['sup'], textsubscript: ['sub'],
};

/** JSON eines ProseMirror-Knotens (node.toJSON()) */
export interface PmNode {
  type: string;
  attrs?: Record<string, any>;
  content?: PmNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, any> }[];
}
