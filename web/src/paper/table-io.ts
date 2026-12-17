// Tabellen (table-Umgebung mit tabular) ⇄ Dokumentmodell: in „Bearbeiten“ eine echte, editierbare Tabelle (Klaus, 17.12.2026).
// Unterstützt: Spaltentypen l, c, r, p/m/b{Breite} (auch |, @{…}, !{…}, >{…}, <{…} bleiben im Spaltenformat erhalten),
// Linien \toprule, \midrule, \bottomrule, \hline, \cmidrule…, \addlinespace…, optionaler Abstand nach \\ ([2pt]),
// Auszeichnungen, Formeln, Zitate und ~ in den Zellen, Unterschrift und Label vor oder nach der Tabelle, \centering.
// Was darüber hinausgeht (\multicolumn, \multirow, verschachtelte Tabellen, weiterer Inhalt in der Umgebung), bleibt LaTeX-Block.
import { groupEnd, parseInline, serializeInline } from './latex-io';
import type { PmNode } from './schema';

export interface Column { align: 'l' | 'c' | 'r'; width?: string }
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
      out.push('pmb'.includes(c) ? { text, col: { align: 'l', width: spec.slice(i + 2, e - 1) } } : { text });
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

/** Inhalt von tabular → Zeilen; null, wenn etwas nicht passt */
function parseRows(body: string, ncols: number): { rows: PmNode[]; bottom: string[] } | null {
  const split = splitTop(body, '\\\\');
  if (!split) return null;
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
    if (/\\(multicolumn|multirow|begin\{tabular)/.test(t)) return null;
    const cells = splitTop(t.trimEnd(), '&');
    if (!cells || cells.parts.length > ncols) return null;
    const content: PmNode[] = [];
    for (const c of cells.parts) {
      const inl = parseInline(c.trim());
      if (!inl) return null;
      content.push({ type: 'table_cell', content: inl });
    }
    while (content.length < ncols) content.push({ type: 'table_cell', content: [] });
    rows.push({ type: 'table_row', attrs: { rules: carry, space: null, br: !last }, content });
    carry = [];
  }
  if (!rows.length) return null;
  return { rows, bottom: carry };
}

/** \begin{table}…\end{table} → Knoten „table“ oder null (dann LaTeX-Block) */
export function parseTable(src: string, star: boolean): PmNode | null {
  const env = star ? 'table*' : 'table';
  let body = src.slice(`\\begin{${env}}`.length, src.length - `\\end{${env}}`.length), placement = '';
  const opt = /^\[([^\]]*)\]/.exec(body);
  if (opt) { placement = opt[1]; body = body.slice(opt[0].length); }
  const tb = body.indexOf('\\begin{tabular}'), te = body.lastIndexOf('\\end{tabular}');
  if (tb < 0 || te < tb || body.indexOf('\\begin{tabular}', tb + 1) >= 0) return null;
  const specOpen = tb + '\\begin{tabular}'.length;
  if (body[specOpen] !== '{') return null;
  const specEnd = groupEnd(body, specOpen);
  if (specEnd < 0) return null;
  const spec = body.slice(specOpen + 1, specEnd - 1), tokens = parseSpec(spec);
  if (!tokens) return null;
  const ncols = tokens.filter(t => t.col).length;
  const parsed = parseRows(body.slice(specEnd, te), ncols);
  if (!parsed) return null;
  // Rest um die tabular: \centering, \caption{…}, \label{…}; sonst nichts
  let before = body.slice(0, tb), after = body.slice(te + '\\end{tabular}'.length);
  const attrs: Record<string, any> = { placement, star, spec, caption: null, label: '', captionTop: true, centering: false, bottom: parsed.bottom };
  const take = (part: 'before' | 'after') => {
    let s = part === 'before' ? before : after;
    for (;;) {
      s = s.trimStart();
      if (s.startsWith('\\centering')) { attrs.centering = true; s = s.slice(10); continue; }
      if (s.startsWith('\\caption{')) {
        const e = groupEnd(s, 8);
        if (e < 0 || attrs.caption !== null) return false;
        attrs.caption = s.slice(9, e - 1); attrs.captionTop = part === 'before'; s = s.slice(e); continue;
      }
      const l = /^\\label\{([^{}]*)\}/.exec(s);
      if (l) { attrs.label = l[1]; s = s.slice(l[0].length); continue; }
      break;
    }
    if (part === 'before') before = s; else after = s;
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
  const out = a.captionTop ? [...head, ...cap, ...label, ...lines] : [...head, ...lines, ...cap, ...label];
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
