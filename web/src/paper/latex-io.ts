// LaTeX ⇄ Dokumentmodell des LaTeX-Editors (schema.ts). Eigener kleiner Leser für genau die Elemente der AALE-Vorlage statt
// eines allgemeinen LaTeX-Parsers: Was er nicht sicher zuordnen kann (eigene Makros, Tabellen, Umgebungen mit Optionen,
// Kommentare in Absätzen …), wird ein LaTeX-Block mit dem Originaltext.
// Verlustfrei: Jeder Block merkt sich Originaltext (src) und kanonische Form (canon); ist sein Inhalt unverändert, schreibt
// serialize() den Originaltext zurück, sonst die kanonische Form. Damit gilt serialize(parse(tex)) === tex für jede Eingabe.
import { CMD_MARK, MARK_CMD, type PmNode } from './schema';
import { GLYPHS } from './glyphs';
import { parseTable, tableCanonical, tableProblem } from './table-io';

type Marks = NonNullable<PmNode['marks']>;
const NBSP = '\u00a0', THIN = '\u202f';

// ── Hilfen zum Lesen ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Ende der Gruppe {…} ab s[i] === '{' (Index hinter '}'), -1 wenn offen */
export function groupEnd(s: string, i: number, open = '{', close = '}'): number {
  if (s[i] !== open) return -1;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '%' && open === '{') { const nl = s.indexOf('\n', j); if (nl < 0) return -1; j = nl; continue; }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return j + 1;
    else if (open === '[' && c === '{') { const e = groupEnd(s, j); if (e < 0) return -1; j = e - 1; }
  }
  return -1;
}

/** Befehlsname ab s[i] === '\\' */
const cmdAt = (s: string, i: number) => /^\\([a-zA-Z@]+\*?|.)/.exec(s.slice(i, i + 40))?.[1] ?? '';

/** Ende von \begin{env}…\end{env} (gleichnamige verschachtelt), Index hinter \end{env}; -1 wenn offen */
function envEnd(s: string, i: number, env: string): number {
  const re = new RegExp(String.raw`\\(begin|end)\{${env.replace(/\*/g, '\\*')}\}`, 'g');
  re.lastIndex = i;
  let depth = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    // auskommentierte Zeilen nicht mitzählen
    const ls = s.lastIndexOf('\n', m.index) + 1;
    if (/(^|[^\\])%/.test(s.slice(ls, m.index))) continue;
    if (m[1] === 'begin') depth++; else if (--depth === 0) return m.index + m[0].length;
  }
  return -1;
}

// ── Inline ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const SPECIAL = '%&#_${}';
const TEXT_CMD: Record<string, string> = { textbackslash: '\\', textasciicircum: '^', textasciitilde: '~', '^': '^', '~': '~' };
const REF = new Set(['ref', 'eqref', 'autoref', 'pageref', 'cref', 'Cref']);
const CITE = new Set(['cite', 'citep', 'citet', 'nocite']);

/** Absatztext → Inline-Knoten; null, wenn etwas nicht sicher geht (dann wird der Absatz ein LaTeX-Block) */
export function parseInline(s: string, marks: Marks = []): PmNode[] | null {
  const out: PmNode[] = [];
  let text = '';
  const flush = () => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text += text;
    else out.push({ type: 'text', text, ...(marks.length ? { marks: [...marks] } : {}) });
    text = '';
  };
  // Inline-Atome tragen die Auszeichnungen ihrer Umgebung: \textbf{\Large X} bleibt beim Zurückschreiben eine Gruppe
  const atom = (n: PmNode) => { flush(); out.push(marks.length ? { ...n, marks: [...marks] } : n); };
  const raw = (tex: string) => atom({ type: 'raw_inline', attrs: { tex } });
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '%') return null;
    if (c === '}') return null;
    if (c === '~') { text += NBSP; i++; continue; }
    if (/\s/.test(c)) { if (!text.endsWith(' ')) text += ' '; while (i < s.length && /\s/.test(s[i])) i++; continue; }
    if (c === '$') {
      if (s[i + 1] === '$') { const e = s.indexOf('$$', i + 2); if (e < 0) return null; raw(s.slice(i, e + 2)); i = e + 2; continue; }
      let e = i + 1;
      while (e < s.length && !(s[e] === '$' && s[e - 1] !== '\\')) e++;
      if (e >= s.length) return null;
      atom({ type: 'math_inline', attrs: { tex: s.slice(i + 1, e), delim: '$' } });
      i = e + 1; continue;
    }
    if (c === '{') { const e = groupEnd(s, i); if (e < 0) return null; raw(s.slice(i, e)); i = e; continue; }
    if (c !== '\\') { text += c; i++; continue; }
    const name = cmdAt(s, i);
    if (!name) return null;
    let j = i + 1 + name.length;
    if (name === '\\') {
      if (s[j] === '[' || s[j] === '*') { const e = s[j] === '*' ? j + 1 : groupEnd(s, j, '[', ']'); if (e < 0) return null; raw(s.slice(i, e)); i = e; continue; }
      atom({ type: 'hard_break' }); i = j; continue;
    }
    if (name.length === 1 && SPECIAL.includes(name)) { text += name; i = j; continue; }
    if (name === ',') { text += THIN; i = j; continue; }
    if (name === '(') { const e = s.indexOf('\\)', j); if (e < 0) return null; atom({ type: 'math_inline', attrs: { tex: s.slice(j, e), delim: '\\(' } }); i = e + 2; continue; }
    if (name in TEXT_CMD && s.startsWith('{}', j)) { text += TEXT_CMD[name]; i = j + 2; continue; }
    if (name === 'verb' || name === 'verb*') {
      const d = s[j], e = d ? s.indexOf(d, j + 1) : -1;
      if (e < 0) return null;
      raw(s.slice(i, e + 1)); i = e + 1; continue;
    }
    const arg = () => { const e = groupEnd(s, j); return e < 0 ? null : (e - j); };
    if (name in CMD_MARK && s[j] === '{') {
      const len = arg(); if (len === null) return null;
      const [type, attrs] = CMD_MARK[name];
      if (marks.some(m => m.type === type)) { raw(s.slice(i, j + len)); i = j + len; continue; } // doppelt verschachtelt: als LaTeX
      const inner = parseInline(s.slice(j + 1, j + len - 1), [...marks, { type, ...(attrs ? { attrs } : {}) }].sort(byMark));
      if (!inner) return null;
      flush();
      for (const n of inner) {
        const last = out[out.length - 1];
        if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) last.text = (last.text ?? '') + (n.text ?? '');
        else out.push(n);
      }
      i = j + len; continue;
    }
    if (CITE.has(name)) {
      let opt: string | null = null;
      if (s[j] === '[') { const e = groupEnd(s, j, '[', ']'); if (e < 0) return null; opt = s.slice(j + 1, e - 1); j = e; }
      if (s[j] !== '{') { raw(s.slice(i, j)); i = j; continue; }
      const len = arg(); if (len === null) return null;
      atom({ type: 'cite', attrs: { keys: s.slice(j + 1, j + len - 1).split(',').map(k => k.trim()).join(','), opt, cmd: name } });
      i = j + len; continue;
    }
    if (name === 'todo') {
      // Kommentar (todonotes): \todo[Optionen]{Text}, Optionen und Text unverändert
      let opts: string | null = null, k = j;
      if (s[k] === '[') { const e = groupEnd(s, k, '[', ']'); if (e < 0) return null; opts = s.slice(k + 1, e - 1); k = e; }
      if (s[k] === '{') {
        const e = groupEnd(s, k);
        if (e < 0) return null;
        atom({ type: 'todo', attrs: { opts, text: s.slice(k + 1, e - 1) } });
        i = e; continue;
      }
    }
    if ((REF.has(name) || name === 'url' || name === 'footnote') && s[j] === '{') {
      const len = arg(); if (len === null) return null;
      const body = s.slice(j + 1, j + len - 1);
      atom(name === 'url' ? { type: 'url', attrs: { url: body } } : name === 'footnote' ? { type: 'footnote', attrs: { tex: body } } : { type: 'ref', attrs: { key: body, cmd: name } });
      i = j + len; continue;
    }
    // Unbekannter Befehl: mit seinen Argumenten als LaTeX übernehmen
    for (;;) {
      if (s[j] === '[') { const e = groupEnd(s, j, '[', ']'); if (e < 0) return null; j = e; continue; }
      if (s[j] === '{') { const e = groupEnd(s, j); if (e < 0) return null; j = e; continue; }
      break;
    }
    // \glqq o: TeX verschluckt den Leerraum hinter dem Befehl, er gehört darum zum Zeichen und nicht zum Text
    if (name in GLYPHS && s[j - 1] !== '}' && /\s/.test(s[j] ?? '')) {
      raw(s.slice(i, j) + ' ');
      while (j < s.length && /\s/.test(s[j])) j++;
      i = j; continue;
    }
    raw(s.slice(i, j)); i = j;
  }
  flush();
  // Leerraum am Anfang und Ende gehört nicht zum Absatz
  const first = out[0], last = out[out.length - 1];
  if (first?.type === 'text') first.text = first.text!.replace(/^ /, '');
  if (last?.type === 'text') last.text = last.text!.replace(/ $/, '');
  return out.filter(n => n.type !== 'text' || n.text);
}

const ORDER = ['bold', 'italic', 'underline', 'smallcaps', 'code', 'sup', 'sub'];
function byMark(a: { type: string }, b: { type: string }) { return ORDER.indexOf(a.type) - ORDER.indexOf(b.type); }

/** Text für LaTeX schützen */
export function escapeText(t: string): string {
  return t.replace(/[\\{}%&#_$^~\u00a0\u202f]/g, c => (c === '\\' ? '\\textbackslash{}' : c === '^' ? '\\^{}' : c === '~' ? '\\~{}' : c === NBSP ? '~' : c === THIN ? '\\,' : '\\' + c));
}

const markOpen = (m: { type: string; attrs?: Record<string, any> }) => `\\${m.type === 'italic' ? (m.attrs?.cmd ?? 'emph') : MARK_CMD[m.type]}{`;
const sameMark = (a: { type: string; attrs?: Record<string, any> }, b: { type: string; attrs?: Record<string, any> }) => a.type === b.type && (a.attrs?.cmd ?? null) === (b.attrs?.cmd ?? null);

/** Inline-Knoten → LaTeX */
export function serializeInline(nodes: PmNode[] = []): string {
  let out = '';
  const open: Marks = [];
  const lastIsWord = () => /\\[a-zA-Z@]+$/.test(out);
  for (const n of nodes) {
    const want = (n.marks ?? []).slice().sort(byMark);
    // gemeinsame Anfangsfolge bleibt offen, der Rest wird geschlossen
    let keep = 0;
    while (keep < open.length && keep < want.length && sameMark(open[keep], want[keep])) keep++;
    while (open.length > keep) { open.pop(); out += '}'; }
    for (const m of want.slice(keep)) { out += markOpen(m); open.push(m); }
    let piece: string;
    switch (n.type) {
      case 'text': piece = escapeText(n.text ?? ''); break;
      case 'math_inline': piece = n.attrs!.delim === '\\(' ? `\\(${n.attrs!.tex}\\)` : `$${n.attrs!.tex}$`; break;
      case 'cite': piece = `\\${n.attrs!.cmd ?? 'cite'}${n.attrs!.opt != null ? `[${n.attrs!.opt}]` : ''}{${n.attrs!.keys}}`; break;
      case 'ref': piece = `\\${n.attrs!.cmd ?? 'ref'}{${n.attrs!.key}}`; break;
      case 'footnote': piece = `\\footnote{${n.attrs!.tex}}`; break;
      case 'url': piece = `\\url{${n.attrs!.url}}`; break;
      case 'raw_inline': piece = n.attrs!.tex; break;
      case 'todo': piece = `\\todo${n.attrs!.opts != null ? `[${n.attrs!.opts}]` : ''}{${n.attrs!.text}}`; break;
      case 'hard_break': piece = '\\\\'; break;
      default: piece = '';
    }
    if (lastIsWord() && /^[a-zA-Z]/.test(piece)) out += '{}';
    out += piece;
  }
  while (open.pop()) out += '}';
  return out;
}

// ── Blöcke ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const SECTIONS: Record<string, number> = { section: 1, subsection: 2, subsubsection: 3 };
const MATH_ENVS = new Set(['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*']);
/** Befehle, die im Fließtext stehen (eine Zeile, die damit anfängt, ist Text) */
const INLINE_CMDS = new Set([...Object.keys(CMD_MARK), ...CITE, ...REF, 'url', 'footnote', 'verb', 'LaTeX', 'TeX', 'href', 'todo', 'textbackslash', 'mbox', 'enquote', ...Object.keys(GLYPHS), 'dots', 'ldots', 'S', 'ss', 'textcopyright']);
const LINE_ONLY = /^\\([a-zA-Z@]+\*?)((\s*(\[[^\]\n]*\]|\{[^{}\n]*(\{[^{}\n]*\}[^{}\n]*)*\}))*)\s*(%.*)?$/;

/** Zeile ist ein Befehl für sich (\medskip, \newpage, \setcounter{…}{…}, \maketitle …) oder ein Kommentar */
function commandLine(line: string): boolean {
  const t = line.trim();
  if (t.startsWith('%')) return true;
  const m = LINE_ONLY.exec(t);
  return !!m && !INLINE_CMDS.has(m[1]) && !(m[1].replace('*', '') in SECTIONS) && m[1] !== 'begin' && m[1] !== 'end' && m[1] !== 'abstract' && m[1] !== 'keywords' && m[1] !== 'item';
}

/** Beginnt hier ein eigener Block (Absatz endet davor)? */
function blockStart(s: string, i: number): boolean {
  const lineEnd = s.indexOf('\n', i), line = s.slice(i, lineEnd < 0 ? undefined : lineEnd);
  return /^\s*\\(begin\{|end\{document\}|(sub){0,2}section\*?\{|abstract\{|keywords\{|item\b)/.test(line) || commandLine(line);
}

const P = (content: PmNode[], extra: Record<string, any> = {}): PmNode => ({ type: 'paragraph', attrs: extra, content });
const raw = (text: string, pre: string, why = ''): PmNode => ({ type: 'raw', attrs: { text, pre, ...(why ? { why } : {}) } });

/** Eintrag einer Liste: Absätze und verschachtelte Listen; null, wenn etwas anderes darin steht */
function itemContent(s: string): PmNode[] | null {
  const out: PmNode[] = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    const env = /^\\begin\{(itemize|enumerate)\}/.exec(s.slice(i));
    if (env) {
      const e = envEnd(s, i, env[1]);
      if (e < 0) return null;
      const l = parseList(s.slice(i, e), env[1]);
      if (!l) return null;
      out.push(l); i = e; continue;
    }
    // Absatz bis Leerzeile oder Unterliste
    let j = i;
    for (;;) {
      const nl = s.indexOf('\n', j);
      if (nl < 0) { j = s.length; break; }
      const next = s.slice(nl + 1);
      if (/^\s*\n/.test(next) || /^\s*\\begin\{(itemize|enumerate)\}/.test(next)) { j = nl; break; }
      j = nl + 1;
    }
    const text = s.slice(i, j);
    if (/^\s*\\(begin|end)\{/m.test(text) || text.split('\n').some(commandLine)) return null;
    const inl = parseInline(text);
    if (!inl) return null;
    out.push(P(inl));
    i = j;
  }
  return out.length ? out : [P([])];
}

/** \begin{itemize|enumerate} … \end{…} → Liste; null bei Optionen oder Unbekanntem */
function parseList(src: string, kind: string): PmNode | null {
  const head = `\\begin{${kind}}`, tail = `\\end{${kind}}`;
  const body = src.slice(head.length, src.length - tail.length);
  if (/^\s*\[/.test(body)) return null;
  // \item der obersten Ebene finden
  const starts: number[] = [];
  const re = /\\item\b|\\begin\{(itemize|enumerate)\}|\\verb\*?(.)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m[2]) { const e = body.indexOf(m[2], re.lastIndex); if (e < 0) return null; re.lastIndex = e + 1; continue; } // \verb|\item| ist Text
    if (m[1]) { const e = envEnd(body, m.index, m[1]); if (e < 0) return null; re.lastIndex = e; continue; }
    starts.push(m.index);
  }
  if (!starts.length || body.slice(0, starts[0]).trim()) return null;
  const items: PmNode[] = [];
  for (const [k, st] of starts.entries()) {
    let j = st + 5, label: string | null = null;
    if (body[j] === '[') { const e = groupEnd(body, j, '[', ']'); if (e < 0) return null; label = body.slice(j + 1, e - 1); j = e; }
    const content = itemContent(body.slice(j, starts[k + 1] ?? body.length));
    if (!content) return null;
    items.push({ type: 'item', attrs: { label }, content });
  }
  return { type: 'list', attrs: { kind }, content: items };
}

/** figure-Umgebung mit \centering, \includegraphics oder \input (TikZ-Datei), \caption, \label; sonst null */
function parseFigure(src: string, star: boolean): PmNode | null {
  const env = star ? 'figure*' : 'figure';
  let body = src.slice(`\\begin{${env}}`.length, src.length - `\\end{${env}}`.length), placement = '';
  const opt = /^\[([^\]]*)\]/.exec(body);
  if (opt) { placement = opt[1]; body = body.slice(opt[0].length); }
  const attrs: Record<string, any> = { placement, star, file: '', width: '', caption: '', label: '', input: false };
  let rest = body;
  const take = (re: RegExp) => { const m = re.exec(rest); if (m) rest = rest.replace(m[0], ''); return m; };
  take(/\\centering\b/);
  const g = take(/\\includegraphics(?:\[([^\]]*)\])?\{([^{}]*)\}/);
  const inp = g ? null : take(/\\input\{([^{}]*)\}/);
  if (!g && !inp) return null;
  attrs.file = g ? g[2] : inp![1];
  attrs.input = !!inp;
  if (g?.[1]) { const w = /^width=(.+)$/.exec(g[1].trim()); if (!w) return null; attrs.width = w[1]; }
  const ci = rest.indexOf('\\caption{');
  if (ci >= 0) { const e = groupEnd(rest, ci + 8); if (e < 0) return null; attrs.caption = rest.slice(ci + 9, e - 1); rest = rest.slice(0, ci) + rest.slice(e); }
  const l = take(/\\label\{([^{}]*)\}/);
  if (l) attrs.label = l[1];
  if (rest.trim()) return null;
  return { type: 'figure', attrs };
}

/** Kanonische Form eines Blocks (ohne Leerraum davor) */
export function canonical(n: PmNode, depth = 0): string {
  const a = n.attrs ?? {};
  const ind = '  '.repeat(depth);
  switch (n.type) {
    case 'paragraph': return serializeInline(n.content);
    case 'heading': {
      const cmd = ['section', 'subsection', 'subsubsection'][Math.min(3, Math.max(1, a.level)) - 1];
      return `\\${cmd}${a.star ? '*' : ''}{${serializeInline(n.content)}}${a.label ? `\\label{${a.label}}` : ''}`;
    }
    case 'abstract': return `\\abstract{${serializeInline(n.content)}}`;
    case 'keywords': return `\\keywords{${serializeInline(n.content)}}`;
    case 'list': {
      const lines = [`${ind}\\begin{${a.kind}}`];
      for (const it of n.content ?? []) {
        const lab = it.attrs?.label != null ? `[${it.attrs.label}]` : '';
        const parts = (it.content ?? []).map((c, k) => c.type === 'list' ? canonical(c, depth + 1) : (k === 0 ? '' : `${ind}  `) + serializeInline(c.content));
        // erster Absatz direkt hinter \item, weitere Absätze mit Leerzeile, Unterlisten in eigener Zeile
        let text = `${ind}\\item${lab}`;
        parts.forEach((p, k) => {
          const c = it.content![k];
          if (k === 0 && c.type === 'paragraph') text += (p && !lab ? ' ' : lab && p ? ' ' : '') + p;
          else text += (c.type === 'list' ? '\n' : '\n\n') + p;
        });
        lines.push(text);
      }
      lines.push(`${ind}\\end{${a.kind}}`);
      return lines.join('\n');
    }
    case 'math': return `\\begin{${a.env}}${a.body}\\end{${a.env}}`;
    case 'figure': {
      const env = a.star ? 'figure*' : 'figure';
      return [`\\begin{${env}}${a.placement ? `[${a.placement}]` : ''}`, '  \\centering', a.input ? `  \\input{${a.file}}` : `  \\includegraphics${a.width ? `[width=${a.width}]` : ''}{${a.file}}`,
        ...(a.caption ? [`  \\caption{${a.caption}}`] : []), ...(a.label ? [`  \\label{${a.label}}`] : []), `\\end{${env}}`].join('\n');
    }
    case 'table': return tableCanonical(n);
    case 'raw': return a.text;
    case 'frontmatter': return a.src;
    default: return '';
  }
}

/** Gibt einem Block Originaltext und kanonische Form mit */
function kept(n: PmNode, src: string, pre: string): PmNode {
  n.attrs = { ...(n.attrs ?? {}), pre, src, canon: canonical(n) };
  return n;
}

/** Text zwischen \begin{document} und \end{document} (oder ein ganzes Fragment) → Blöcke */
function parseBlocks(s: string): PmNode[] {
  const out: PmNode[] = [];
  let i = 0;
  const rawLines: { start: number; pre: string } = { start: -1, pre: '' };
  const endRaw = (to: number) => {
    if (rawLines.start < 0) return;
    out.push(raw(s.slice(rawLines.start, to).replace(/\s+$/, ''), rawLines.pre));
    // Leerraum hinter dem Block gehört dem nächsten
    i = rawLines.start + s.slice(rawLines.start, to).replace(/\s+$/, '').length;
    rawLines.start = -1;
  };
  while (i < s.length) {
    const ws = /^\s*/.exec(s.slice(i))![0];
    if (i + ws.length >= s.length) break;
    const pre = ws, at = i + ws.length;
    const rest = s.slice(at);
    const lineEnd = s.indexOf('\n', at), line = s.slice(at, lineEnd < 0 ? undefined : lineEnd);
    // Befehlszeilen und Kommentare: zusammenhängende Zeilen werden ein LaTeX-Block
    if (commandLine(line)) {
      if (rawLines.start < 0 || /\n\s*\n/.test(pre)) { endRaw(i); rawLines.start = at; rawLines.pre = pre; }
      i = lineEnd < 0 ? s.length : lineEnd;
      continue;
    }
    endRaw(i);
    if (i !== at - ws.length) continue; // endRaw hat i versetzt: Leerraum neu lesen
    let m: RegExpExecArray | null;
    if ((m = /^\\begin\{([^}]+)\}/.exec(rest))) {
      const env = m[1], e = envEnd(s, at, env);
      if (e < 0) { out.push(raw(s.slice(at), pre)); break; }
      const src = s.slice(at, e);
      let node: PmNode | null = null;
      if (env === 'itemize' || env === 'enumerate') node = parseList(src, env);
      else if (MATH_ENVS.has(env)) node = { type: 'math', attrs: { env, body: src.slice(m[0].length, src.length - `\\end{${env}}`.length) } };
      else if (env === 'figure' || env === 'figure*') node = parseFigure(src, env === 'figure*');
      else if (env === 'table' || env === 'table*') node = parseTable(src, env === 'table*');
      out.push(node ? kept(node, src, pre) : raw(src, pre, env === 'table' || env === 'table*' ? tableProblem() : ''));
      i = e; continue;
    }
    if ((m = /^\\((sub){0,2}section)(\*?)\{/.exec(rest))) {
      const open = at + m[0].length - 1, e = groupEnd(s, open);
      const inl = e < 0 ? null : parseInline(s.slice(open + 1, e - 1));
      if (!inl) { const le = s.indexOf('\n', at); out.push(raw(s.slice(at, le < 0 ? undefined : le), pre)); i = le < 0 ? s.length : le; continue; }
      let end = e, label = '';
      const lm = /^[ \t]*\n?[ \t]*\\label\{([^{}]*)\}/.exec(s.slice(e));
      if (lm) { label = lm[1]; end = e + lm[0].length; }
      out.push(kept({ type: 'heading', attrs: { level: SECTIONS[m[1]], star: !!m[3], label }, content: inl }, s.slice(at, end), pre));
      i = end; continue;
    }
    if ((m = /^\\(abstract|keywords)\{/.exec(rest))) {
      const open = at + m[0].length - 1, e = groupEnd(s, open), inl = e < 0 ? null : parseInline(s.slice(open + 1, e - 1));
      if (inl) { out.push(kept({ type: m[1], content: inl }, s.slice(at, e), pre)); i = e; continue; }
    }
    // Absatz: bis zur Leerzeile oder zum nächsten Block
    let j = at;
    for (;;) {
      const nl = s.indexOf('\n', j);
      if (nl < 0) { j = s.length; break; }
      if (/^[ \t]*(\n|$)/.test(s.slice(nl + 1)) || blockStart(s, nl + 1)) { j = nl; break; }
      j = nl + 1;
    }
    if (j === at) j = lineEnd < 0 ? s.length : lineEnd; // z. B. ungültiges \abstract{
    const src = s.slice(at, j), inl = parseInline(src);
    out.push(inl ? kept(P(inl), src, pre) : raw(src, pre));
    i = j;
  }
  endRaw(s.length);
  return out;
}

/** LaTeX-Quelltext → Dokument (JSON für schema.ts) */
export function parse(tex: string): PmNode {
  const content: PmNode[] = [];
  const begin = /\\begin\{document\}[^\n]*/.exec(tex);
  let body = tex, tailStart = tex.length;
  if (begin) {
    content.push({ type: 'frontmatter', attrs: { src: tex.slice(0, begin.index + begin[0].length), pre: '' } });
    body = tex.slice(begin.index + begin[0].length);
    const end = body.lastIndexOf('\\end{document}');
    tailStart = end >= 0 ? end : body.length;
  }
  const blocks = parseBlocks(body.slice(0, tailStart));
  content.push(...blocks);
  if (begin) {
    const tail = body.slice(tailStart), before = body.slice(0, tailStart), ws = /\s*$/.exec(before)![0];
    // Leerraum vor \end{document}, der nicht schon zu einem Block gehört
    const used = blocks.length ? ws : before;
    if (tail || used) content.push({ type: 'raw', attrs: { text: tail, pre: used, end: true } });
  } else if (/\s+$/.test(tex) && content.length) content.push({ type: 'raw', attrs: { text: '', pre: /\s+$/.exec(tex)![0] } });
  if (!content.length) content.push(P([], { pre: '' }));
  return { type: 'doc', content };
}

export interface Serialized { tex: string; /** Zeile (ab 1), in der Block k beginnt */ lines: number[] }

/** Dokument → LaTeX; unveränderte Blöcke zeichengenau wie eingelesen */
export function serialize(doc: PmNode): Serialized {
  let tex = '';
  const lines: number[] = [];
  let prev: PmNode | undefined;
  for (const n of doc.content ?? []) {
    const a = n.attrs ?? {}, canon = canonical(n);
    const same = a.src != null && a.canon === canon;
    let pre: string = a.pre ?? '\n\n';
    if (!same && n.type === 'paragraph' && prev?.type === 'paragraph' && !/\n\s*\n/.test(pre)) pre = '\n\n';
    if (!same && !/\n/.test(pre) && prev && n.type !== 'raw') pre = '\n\n';
    tex += pre;
    lines.push(tex.split('\n').length);
    tex += same ? a.src : canon;
    prev = n;
  }
  return { tex, lines };
}
