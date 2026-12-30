// Tabellen (table-Umgebung mit tabular) ⇄ Dokumentmodell: in „Bearbeiten“ eine echte, editierbare Tabelle (Klaus, 17.12.2026).
// Unterstützt: Spaltentypen l, c, r, p/m/b{Breite} (auch |, @{…}, !{…}, >{…}, <{…} bleiben im Spaltenformat erhalten),
// Linien \toprule, \midrule, \bottomrule, \hline, \cmidrule…, \addlinespace…, optionaler Abstand nach \\ ([2pt]),
// Auszeichnungen, Formeln, Zitate und ~ in den Zellen, Unterschrift und Label vor oder nach der Tabelle, \centering.
// Text unter der tabular (Legende, etwa \vspace{2pt}\raggedright\footnotesize\textsuperscript{a}…) mit den Satzbefehlen davor.
// Was darüber hinausgeht (\multicolumn, \multirow, verschachtelte Tabellen, weiterer Inhalt in der Umgebung), bleibt LaTeX-Block.
import { groupEnd, parseInline, serializeInline } from './latex-io';
import type { PmNode } from './schema';

/** ragged: >{\raggedright} vor p{…} – linksbündig statt Blocksatz (Darstellung) */
export interface Column { align: 'l' | 'c' | 'r'; width?: string; ragged?: boolean }
interface SpecToken { text: string; col?: Column }

/** Spaltenformat zerlegen; null, wenn etwas Unbekanntes darin steht (z. B. *{3}{c} oder X) */
export function parseSpec(spec: string): SpecToken[] | null {
  const out: SpecToken[] = [];
  for (let i = 0; i < spec.length;) {
    const c = spec[i];
    if (/\s/.test(c)) { out.push({ text: c }); i++; continue; }
    if (c === '|') { out.push({ text: c }); i++; continue; }
    if ('lcr'.includes(c)) { out.push({ text: c, col: { align: c as 'l' } }); i++; continue; }
    if ('pmb'.includes(c) || '@!><'.includes(c)) {
      if (spec[i + 1] !== '{') return null;
      const e = groupEnd(spec, i + 1);
      if (e < 0) return null;
      const text = spec.slice(i, e);
      if ('pmb'.includes(c)) {
        // >{\raggedright…}, >{\centering…}, >{\raggedleft…} davor: Ausrichtung der p-Spalte
        const pre = out.length && out[out.length - 1].text.startsWith('>{') ? out[out.length - 1].text : '';
        const align = /\\centering/.test(pre) ? 'c' : /\\raggedleft/.test(pre) ? 'r' : 'l';
        out.push({ text, col: { align, width: spec.slice(i + 2, e - 1), ...(/\\raggedright/.test(pre) ? { ragged: true } : {}) } });
      } else out.push({ text });
      i = e; continue;
    }
    return null;
  }
  return out;
}
export const specColumns = (spec: string) => (parseSpec(spec) ?? []).filter(t => t.col).map(t => t.col!);

/** Anteil an der Zeilenbreite für die Darstellung: 0.21\linewidth → 0.21, 3cm → 3/17 (Satzspiegel 170 mm) */
export function widthShare(w: string | undefined): number | undefined {
  if (!w) return undefined;
  const m = /^\s*([\d.]*)\s*\\(linewidth|textwidth|columnwidth|hsize)\s*$/.exec(w);
  if (m) return Number(m[1] || 1);
  const u = /^\s*([\d.]+)\s*(cm|mm|in|pt|em)\s*$/.exec(w);
  return u ? Number(u[1]) * ({ cm: 10, mm: 1, in: 25.4, pt: 0.3515, em: 3.5 } as Record<string, number>)[u[2]] / 170 : undefined;
}

const RULE = /^\\(toprule|midrule|bottomrule|hline|cline\{[^{}]*\}|cmidrule(?:\([^)]*\))?(?:\[[^\]]*\])?\{[^{}]*\}|addlinespace(?:\[[^\]]*\])?)/;

/** Oberste Ebene eines Textes an einem Trenner teilen (nicht in {…} und nicht als \& bzw. in $…$) */
function splitTop(s: string, sep: '&' | '\\\\'): { parts: string[]; ends: number[] } | null {
  const parts: string[] = [], ends: number[] = [];
  let depth = 0, start = 0, math = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      if (sep === '\\\\' && s[i + 1] === '\\' && depth === 0 && !math) { parts.push(s.slice(start, i)); ends.push(i); i++; start = i + 1; continue; }
      i++; continue;
    }
    if (c === '%') return null;
    if (c === '$') math = !math;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '&' && sep === '&' && depth === 0 && !math) { parts.push(s.slice(start, i)); ends.push(i); start = i + 1; }
  }
  parts.push(s.slice(start));
  return depth === 0 && !math ? { parts, ends } : null;
}

/** Grund, warum die letzte Tabelle LaTeX-Block blieb (parseTable gab null); für den Tooltip in „Bearbeiten“ */
let problem = '';
export const tableProblem = () => problem;
const fail = (why: string): null => { problem = why; return null; };

/** Inhalt von tabular → Zeilen; null, wenn etwas nicht passt */
function parseRows(body: string, ncols: number): { rows: PmNode[]; bottom: string[] } | null {
  const split = splitTop(body, '\\\\');
  if (!split) return fail(/(^|[^\\])%/.test(body) ? 'Kommentar (%) in der Tabelle' : 'Klammern oder $…$ in der Tabelle nicht geschlossen');
  const rows: PmNode[] = [];
  let carry: string[] = [];
  for (let k = 0; k < split.parts.length; k++) {
    let part = split.parts[k];
    let space: string | null = null;
    // [Abstand] gehört zum \\ davor: steht am Anfang dieses Teils
    if (k > 0) {
      const m = /^\[([^\]]*)\]/.exec(part);
      if (m) { space = m[1]; part = part.slice(m[0].length); rows[rows.length - 1].attrs!.space = space; }
    }
    // Linien vor der Zeile
    let t = part.trimStart();
    for (let m; (m = RULE.exec(t));) { carry.push('\\' + m[1]); t = t.slice(m[0].length).trimStart(); }
    const last = k === split.parts.length - 1;
    if (last && !t.trim()) break; // nach dem letzten \\ nur noch Linien
    const unsupported = /\\(multicolumn|multirow)|\\begin\{tabular/.exec(t);
    if (unsupported) return fail(unsupported[1] ? `\\${unsupported[1]} wird nicht unterstützt` : 'verschachtelte tabular');
    const cells = splitTop(t.trimEnd(), '&');
    if (!cells) return fail(`Zeile ${rows.length + 1}: Klammern nicht geschlossen`);
    if (cells.parts.length > ncols) return fail(`Zeile ${rows.length + 1} hat ${cells.parts.length} Zellen, das Spaltenformat ${ncols}`);
    const content: PmNode[] = [];
    for (const c of cells.parts) {
      const inl = parseInline(c.trim());
      if (!inl) return fail(`Zeile ${rows.length + 1}: Zelle „${c.trim().slice(0, 30)}“ lässt sich nicht lesen`);
      content.push({ type: 'table_cell', content: inl });
    }
    while (content.length < ncols) content.push({ type: 'table_cell', content: [] });
    rows.push({ type: 'table_row', attrs: { rules: carry, space: null, br: !last }, content });
    carry = [];
  }
  if (!rows.length) return fail('Tabelle ohne Zeilen');
  return { rows, bottom: carry };
}

/** Schriftgröße in der Umgebung (vor der tabular), etwa \small */
const SIZE = /^\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z])/;
export const TABLE_SIZES = ['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge'];

/** Satzbefehle vor der Legende: Abstand, Ausrichtung, Schriftgröße, Absatz */
const NOTE_PRE = /^(?:\s+|\\(?:par|smallskip|medskip|bigskip|noindent|raggedright|raggedleft|centering|justifying|tiny|scriptsize|footnotesize|small|normalsize|itshape|strut)(?![A-Za-z])|\\vspace\*?\{[^{}]*\}|\\\\(?:\[[^\]]*\])?)*/;

/** Legende am Anfang von s (Text hinter der tabular bis \caption, \label oder zum Ende) → Text, Satzbefehle davor und danach, Rest */
export function takeNote(s: string): { note: string; pre: string; post: string; rest: string } | null {
  let end = s.length;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { if (/^\\(caption|label)\s*[[{]/.test(s.slice(i, i + 12))) { end = i; break; } i++; continue; }
    if (s[i] === '{') { const e = groupEnd(s, i); if (e < 0) return null; i = e - 1; }
  }
  const part = s.slice(0, end), text = part.trimEnd();
  let pre = NOTE_PRE.exec(text)![0], note = text.slice(pre.length), post = /\n\s*\n/.test(part.slice(text.length)) && end < s.length ? '\n' : '';
  // {\footnotesize …}: die Klammern gehören zum Satz
  if (note[0] === '{' && groupEnd(note, 0) === note.length) {
    const inner = NOTE_PRE.exec(note.slice(1))![0];
    pre += '{' + inner; note = note.slice(1 + inner.length, -1); post = '}' + post;
  }
  if (!note.trim() || /\\(begin|end|input|includegraphics|item)\b/.test(note) || !parseInline(note)) return null;
  // Leerraum davor: nur ob dort ein Absatz endet
  const ws = /^\s*/.exec(pre)![0];
  return { note, pre: (/\n\s*\n/.test(ws) ? '\n' : '') + pre.slice(ws.length), post, rest: s.slice(end) };
}

/** \begin{table}…\end{table} → Knoten „table“ oder null (dann LaTeX-Block) */
export function parseTable(src: string, star: boolean): PmNode | null {
  problem = '';
  const env = star ? 'table*' : 'table';
  let body = src.slice(`\\begin{${env}}`.length, src.length - `\\end{${env}}`.length), placement = '';
  const opt = /^\[([^\]]*)\]/.exec(body);
  if (opt) { placement = opt[1]; body = body.slice(opt[0].length); }
  const tb = body.indexOf('\\begin{tabular}'), te = body.lastIndexOf('\\end{tabular}');
  if (tb < 0) return fail(/\\begin\{(tabularx|longtable|tabulary|tblr)\}/.exec(body) ? `Umgebung ${/\\begin\{(\w+)\}/.exec(body.slice(body.search(/\\begin\{(tabularx|longtable|tabulary|tblr)\}/)))![1]} wird nicht unterstützt (nur tabular)` : 'keine tabular in der Tabelle');
  if (te < tb || body.indexOf('\\begin{tabular}', tb + 1) >= 0) return fail('mehrere oder verschachtelte tabular');
  const specOpen = tb + '\\begin{tabular}'.length;
  if (body[specOpen] !== '{') return fail('tabular ohne Spaltenformat (oder mit Breitenangabe)');
  const specEnd = groupEnd(body, specOpen);
  if (specEnd < 0) return fail('Spaltenformat nicht geschlossen');
  const spec = body.slice(specOpen + 1, specEnd - 1), tokens = parseSpec(spec);
  if (!tokens) return fail(`Spaltenformat {${spec}} wird nicht unterstützt (z. B. *{…}{…} oder X)`);
  const ncols = tokens.filter(t => t.col).length;
  const parsed = parseRows(body.slice(specEnd, te), ncols);
  if (!parsed) return null;
  // Rest um die tabular: \centering, Schriftgröße, \caption{…}, \label{…}; sonst nichts
  let before = body.slice(0, tb), after = body.slice(te + '\\end{tabular}'.length);
  const attrs: Record<string, any> = { placement, star, spec, caption: null, label: '', captionTop: true, centering: false, bottom: parsed.bottom, note: null, notePre: '', notePost: '', noteFirst: false };
  const take = (part: 'before' | 'after') => {
    let s = part === 'before' ? before : after;
    for (;;) {
      const lead = s;
      s = s.trimStart();
      if (s.startsWith('\\centering')) { attrs.centering = true; s = s.slice(10); continue; }
      const size = SIZE.exec(s);
      if (size && part === 'before' && !attrs.size) { attrs.size = size[1]; s = s.slice(size[0].length); continue; }
      if (s.startsWith('\\caption{')) {
        const e = groupEnd(s, 8);
        if (e < 0 || attrs.caption !== null) { problem = 'mehrere Unterschriften'; return false; }
        attrs.caption = s.slice(9, e - 1); attrs.captionTop = part === 'before'; s = s.slice(e); continue;
      }
      const l = /^\\label\{([^{}]*)\}/.exec(s);
      if (l) { attrs.label = l[1]; s = s.slice(l[0].length); continue; }
      const n = part === 'after' && s && attrs.note === null ? takeNote(lead) : null;
      if (n) { Object.assign(attrs, { note: n.note, notePre: n.pre, notePost: n.post, noteFirst: attrs.caption === null && !attrs.label }); s = n.rest; continue; }
      break;
    }
    if (part === 'before') before = s; else after = s;
    if (s.trim()) problem ||= `weiterer Inhalt ${part === 'before' ? 'vor' : 'nach'} der tabular: „${s.trim().slice(0, 30)}“`;
    return !s.trim();
  };
  if (!take('before') || !take('after')) return null;
  return { type: 'table', attrs, content: parsed.rows };
}

/** Kanonische Form einer Tabelle */
export function tableCanonical(n: PmNode): string {
  const a = n.attrs ?? {}, env = a.star ? 'table*' : 'table';
  const head = [`\\begin{${env}}${a.placement ? `[${a.placement}]` : ''}`];
  if (a.centering) head.push('  \\centering');
  if (a.size) head.push(`  \\${a.size}`);
  const cap = a.caption != null ? [`  \\caption{${a.caption}}`] : [];
  const label = a.label ? [`  \\label{${a.label}}`] : [];
  const lines = [`  \\begin{tabular}{${a.spec}}`];
  for (const r of n.content ?? []) {
    for (const rule of r.attrs?.rules ?? []) lines.push(`    ${rule}`);
    const cells = (r.content ?? []).map(c => serializeInline(c.content));
    lines.push(`    ${cells.join(' & ')}${r.attrs?.br === false ? '' : ` \\\\${r.attrs?.space ? `[${r.attrs.space}]` : ''}`}`);
  }
  for (const rule of a.bottom ?? []) lines.push(`    ${rule}`);
  lines.push('  \\end{tabular}');
  // Leerzeile davor (Absatzende) steht als \n am Anfang von notePre
  const pre: string = a.notePre ?? '', note = a.note?.trim() ? [`${pre.startsWith('\n') ? '\n' : ''}  ${pre.replace(/^\n/, '')}${a.note}${a.notePost ?? ''}`] : [];
  const out = a.captionTop ? [...head, ...cap, ...label, ...lines, ...note] : a.noteFirst ? [...head, ...lines, ...note, ...cap, ...label] : [...head, ...lines, ...cap, ...label, ...note];
  return [...out, `\\end{${env}}`].join('\n');
}

/** Neue Tabelle: n Spalten, m Zeilen (die erste als Kopf), Linien mit booktabs, wenn die Präambel es lädt */
export function newTable(cols: number, rows: number, booktabs: boolean): PmNode {
  const [top, mid, bot] = booktabs ? ['\\toprule', '\\midrule', '\\bottomrule'] : ['\\hline', '\\hline', '\\hline'];
  const row = (k: number): PmNode => ({ type: 'table_row', attrs: { rules: k === 0 ? [top] : k === 1 ? [mid] : [], space: null, br: true },
    content: Array.from({ length: cols }, (_, c) => ({ type: 'table_cell', content: k === 0 ? [{ type: 'text', text: `Spalte ${c + 1}`, marks: [{ type: 'bold' }] }] : [] })) });
  return { type: 'table', attrs: { placement: 'htbp', star: false, spec: 'l'.repeat(cols), caption: 'Beschriftung', label: 'tab:neu', captionTop: true, centering: true, bottom: [bot] },
    content: Array.from({ length: rows }, (_, k) => row(k)) };
}

/** Spaltenformat nach Einfügen (at: Index der neuen Spalte) oder Löschen einer Spalte */
export function specInsert(spec: string, at: number, col = 'l'): string {
  const t = parseSpec(spec);
  if (!t) return spec + col;
  let k = 0, out = '';
  for (const x of t) { if (x.col && k++ === at) out += col; out += x.text; }
  return k <= at ? out + col : out;
}
export function specRemove(spec: string, at: number): string {
  const t = parseSpec(spec);
  if (!t) return spec;
  let k = 0;
  return t.filter(x => !(x.col && k++ === at)).map(x => x.text).join('');
}
