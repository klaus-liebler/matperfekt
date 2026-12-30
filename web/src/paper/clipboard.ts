// Zwischenablage des LaTeX-Editors (Bearbeiten): verlustfrei innerhalb und zwischen Papern, LaTeX als Text für Quelltext,
// Overleaf und Texteditoren, Grundformatierung aus Word/Browser. docs/latex-editor.md, Abschnitt „Zwischenablage“.
//
// text/html: jeder Knoten und jede Auszeichnung als Element mit data-pp/data-ppm und allen Attributen als JSON
//   (ProseMirror ergänzt data-pm-slice mit offenen Rändern und Umgebung) – Einfügen ergibt genau das kopierte Modell.
//   Die Elemente sind zugleich lesbares HTML (Überschriften, Listen, Tabellen, fett …) für Word und Mailprogramme.
// text/plain: LaTeX-Quelltext des Ausschnitts (Serialisierer); beim Einfügen von Text, der wie LaTeX aussieht, der Parser.
import { DOMParser, DOMSerializer, Fragment, Slice, type DOMOutputSpec, type Mark, type Node as PNode, type ParseRule, type ResolvedPos } from 'prosemirror-model';
import { schema } from './schema';
import { glyphOf } from './glyphs';
import { parse, serialize, serializeInline } from './latex-io';

const N = schema.nodes, M = schema.marks;

/** Attribute ohne Standardwerte als JSON (kurz), null wenn keine */
function attrsJson(attrs: Record<string, unknown>, defaults: Record<string, { default?: unknown }>): string | null {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(attrs)) if (JSON.stringify(v) !== JSON.stringify(defaults[k]?.default)) out[k] = v;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}
const readAttrs = (el: HTMLElement) => { try { return JSON.parse(el.getAttribute('data-pp-attrs') || '{}'); } catch { return {}; } };

/** Lesbarer Text eines Inline-Atoms (für Word, Mail; beim Einfügen zählen nur die Attribute) */
function atomText(n: PNode): string {
  const a = n.attrs;
  switch (n.type.name) {
    case 'math_inline': return a.delim === '\\(' ? `\\(${a.tex}\\)` : `$${a.tex}$`;
    case 'cite': return `[${a.keys}]`;
    case 'ref': return `(${a.key})`;
    case 'footnote': return ` (Fußnote: ${a.tex})`;
    case 'url': return a.url;
    case 'raw_inline': return glyphOf(a.tex) ?? a.tex;
    case 'todo': return ` [Kommentar: ${a.text}]`;
    case 'math': return a.body;
    case 'figure': return `Abbildung ${a.file}: ${a.caption}`;
    case 'raw': case 'frontmatter': return a.text ?? a.src ?? '';
    default: return '';
  }
}

function tagOf(n: PNode): string {
  switch (n.type.name) {
    case 'paragraph': return 'p';
    case 'heading': return `h${Math.min(n.attrs.level + 1, 6)}`;
    case 'list': return n.attrs.kind === 'enumerate' ? 'ol' : 'ul';
    case 'item': return 'li';
    case 'table': return 'table';
    case 'table_row': return 'tr';
    case 'table_cell': return 'td';
    case 'math': return 'div';
    case 'figure': return 'figure';
    case 'raw': case 'frontmatter': return 'pre';
    case 'url': return 'a';
    default: return n.isInline ? 'span' : 'div';
  }
}

const MARK_TAG: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', smallcaps: 'span', code: 'code', sup: 'sup', sub: 'sub' };

/** Serialisierer für die Zwischenablage (nicht für die Anzeige: die zeigen toDOM und NodeViews) */
export const clipboardSerializer = new DOMSerializer(
  Object.fromEntries(Object.values(N).filter(t => t.name !== 'text' && t.name !== 'doc').map(t => [t.name, (n: PNode): DOMOutputSpec => {
    if (t.name === 'hard_break') return ['br', { 'data-pp': 'hard_break' }];
    const attrs: Record<string, string> = { 'data-pp': t.name };
    const json = attrsJson(n.attrs, t.spec.attrs ?? {});
    if (json) attrs['data-pp-attrs'] = json;
    if (t.name === 'url') attrs.href = n.attrs.url;
    if (n.isLeaf) return [tagOf(n), attrs, atomText(n)];
    return t.name === 'table' ? ['table', attrs, ['tbody', 0]] : [tagOf(n), attrs, 0];
  }])),
  Object.fromEntries(Object.values(M).map(t => [t.name, (m: Mark): DOMOutputSpec => {
    const attrs: Record<string, string> = { 'data-ppm': t.name };
    const json = attrsJson(m.attrs, t.spec.attrs ?? {});
    if (json) attrs['data-pp-attrs'] = json;
    return [MARK_TAG[t.name] ?? 'span', attrs, 0];
  }])),
);

/** Spaltenformat einer HTML-Tabelle: so viele l wie Zellen in der breitesten Zeile */
function tableSpec(el: HTMLElement): string {
  let cols = 1;
  el.querySelectorAll('tr').forEach(tr => { let c = 0; tr.querySelectorAll(':scope > td, :scope > th').forEach(td => { c += Number(td.getAttribute('colspan')) || 1; }); cols = Math.max(cols, c); });
  return 'l'.repeat(cols);
}
/** <b style="font-weight:normal"> (Google Docs umschließt so den ganzen Text) und <i style="font-style:normal"> sind keine Auszeichnung */
const notNormal = (prop: 'fontWeight' | 'fontStyle', re: RegExp) => (el: string | HTMLElement) => (typeof el !== 'string' && re.test(el.style?.[prop] ?? '') ? false : null);

/** Leser für die Zwischenablage: zuerst das eigene Format (data-pp), dann Grundformatierung aus Word und Browsern */
export const clipboardParser = new DOMParser(schema, [
  ...Object.values(N).filter(t => t.name !== 'text' && t.name !== 'doc').map((t): ParseRule => ({
    tag: `[data-pp="${t.name}"]`, node: t.name, priority: 100, getAttrs: el => readAttrs(el as HTMLElement),
  })),
  ...Object.values(M).map((t): ParseRule => ({ tag: `[data-ppm="${t.name}"]`, mark: t.name, priority: 100, getAttrs: el => readAttrs(el as HTMLElement) })),
  // Word, Browser, Mail
  { tag: 'h1', node: 'heading', attrs: { level: 1 } }, { tag: 'h2', node: 'heading', attrs: { level: 1 } },
  { tag: 'h3', node: 'heading', attrs: { level: 2 } }, { tag: 'h4', node: 'heading', attrs: { level: 3 } },
  { tag: 'h5', node: 'heading', attrs: { level: 3 } }, { tag: 'h6', node: 'heading', attrs: { level: 3 } },
  { tag: 'ul', node: 'list', attrs: { kind: 'itemize' } }, { tag: 'ol', node: 'list', attrs: { kind: 'enumerate' } },
  { tag: 'li', node: 'item' },
  { tag: 'table', node: 'table', getAttrs: el => ({ spec: tableSpec(el as HTMLElement), centering: true }) },
  { tag: 'tr', node: 'table_row' },
  { tag: 'td', node: 'table_cell' }, { tag: 'th', node: 'table_cell' },
  // Absätze in Zellen (Word) und in Listenpunkten: nur der Inhalt
  { tag: 'td p, th p', skip: true, priority: 60 } as ParseRule,
  { tag: 'p', node: 'paragraph' },
  { tag: 'br', node: 'hard_break' },
  { tag: 'strong', mark: 'bold' }, { tag: 'b', mark: 'bold', getAttrs: notNormal('fontWeight', /^(normal|lighter|[1-4]00)$/) },
  { style: 'font-weight', mark: 'bold', getAttrs: v => (/^(bold|bolder|[6-9]00)$/.test(v as string) ? null : false) },
  { tag: 'em', mark: 'italic' }, { tag: 'i', mark: 'italic', getAttrs: notNormal('fontStyle', /^normal$/) },
  { style: 'font-style', mark: 'italic', getAttrs: v => ((v as string) === 'italic' ? null : false) },
  { tag: 'u', mark: 'underline' }, { style: 'text-decoration', mark: 'underline', getAttrs: v => (/underline/.test(v as string) ? null : false) },
  { tag: 'code', mark: 'code' }, { tag: 'tt', mark: 'code' }, { tag: 'kbd', mark: 'code' },
  { tag: 'sup', mark: 'sup' }, { tag: 'sub', mark: 'sub' },
  { style: 'vertical-align', mark: 'sup', getAttrs: v => ((v as string) === 'super' ? null : false) },
  { style: 'vertical-align', mark: 'sub', getAttrs: v => ((v as string) === 'sub' ? null : false) },
  // Word-Kommentare/Office-Metadaten weglassen
  { tag: 'style', ignore: true }, { tag: 'script', ignore: true }, { tag: 'meta', ignore: true }, { tag: 'title', ignore: true },
]);

/** LaTeX-Quelltext eines Ausschnitts: ein Stück aus einem Absatz als Inline-LaTeX, sonst die Blöcke */
export function sliceToLatex(slice: Slice): string {
  let c = slice.content, { openStart, openEnd } = slice;
  // Ausschnitt tief in einer Liste oder Tabelle (nur ein Absatz darin): den Absatz nehmen
  while (c.childCount === 1 && openStart > 0 && openEnd > 0 && !c.firstChild!.isTextblock && !c.firstChild!.isLeaf) { c = c.firstChild!.content; openStart--; openEnd--; }
  slice = new Slice(c, openStart, openEnd);
  if (c.childCount === 1 && c.firstChild!.isTextblock && (slice.openStart > 0 || slice.openEnd > 0)) return serializeInline(c.firstChild!.content.toJSON() ?? []);
  if (c.childCount && c.firstChild!.isInline) return serializeInline(c.toJSON() ?? []);
  // Ausschnitt in einer Tabelle (Zellen, Zeilen) oder Liste: als Ganzes schreiben
  let blocks: PNode[] = [];
  c.forEach(n => {
    if (n.isBlock && N.doc.contentMatch.matchType(n.type) || n.type === N.frontmatter) blocks.push(n);
    else if (n.type === N.item) blocks.push(N.list.create(null, n));
    else if (n.type === N.table_row) blocks.push(N.table.create({ spec: 'l'.repeat(Math.max(1, n.childCount)) }, n));
    else if (n.type === N.table_cell) blocks.push(N.paragraph.create(null, n.content));
  });
  blocks = blocks.map((b, i) => (i === 0 && b.attrs.pre !== undefined && b.type !== N.frontmatter ? b.type.create({ ...b.attrs, pre: '' }, b.content, b.marks) : b));
  return serialize({ type: 'doc', content: blocks.map(b => b.toJSON()) }).tex.replace(/^\s+/, '');
}

/** Sieht ein Text wie LaTeX aus? (Befehle, Umgebungen, Formeln mit $…$, Zeilenumbruch \\) */
export function looksLikeLatex(text: string): boolean {
  return /\\[A-Za-z@]+\*?\s*[[{]|\\(begin|end|section|subsection|item|label|ref|cite|textbf|emph|todo)\b|\\\\|(^|[^\\$])\$(?=\S)[^$\n]*?[^\s\\]\$|(^|[^\\$])\$[^\s$]\$/.test(text);
}

/** Text aus der Zwischenablage: LaTeX durch den Parser (Unbekanntes als LaTeX-Block), sonst Absätze. plain: Strg+Umschalt+V */
export function latexToSlice(text: string, plain = false): Slice | null {
  if (plain || !looksLikeLatex(text)) return null;
  const json = parse(text.replace(/\r\n?/g, '\n').trim());
  const blocks = (json.content ?? []).filter(b => !(b.type === 'raw' && !b.attrs?.text));
  if (!blocks.length) return null;
  const nodes = blocks.map(b => schema.nodeFromJSON({ ...b, attrs: { ...b.attrs, pre: b === blocks[0] ? '\n\n' : b.attrs?.pre } }));
  // Ein Stück Fließtext: Leerzeichen am Rand gehören dazu (der Parser schneidet sie ab)
  if (nodes.length === 1 && nodes[0].type === N.paragraph) {
    const lead = /^[ \t]/.test(text) ? ' ' : '', trail = /[ \t]$/.test(text) ? ' ' : '';
    const p = nodes[0], parts: PNode[] = [];
    if (lead) parts.push(schema.text(' '));
    p.content.forEach(n => parts.push(n));
    if (trail) parts.push(schema.text(' '));
    nodes[0] = p.type.create(p.attrs, Fragment.fromArray(parts).size ? Fragment.fromArray(parts) : null);
  }
  const first = nodes[0], last = nodes[nodes.length - 1];
  return new Slice(Fragment.fromArray(nodes), first.isTextblock ? 1 : 0, last.isTextblock ? 1 : 0);
}

/** clipboardTextParser für ProseMirror; null → ProseMirrors Standard (Absätze) */
export function clipboardTextParser(text: string, $context: ResolvedPos, plain: boolean): Slice {
  const s = latexToSlice(text, plain);
  if (s) return s;
  // Standard: Zeilen als Absätze, in einer Zelle als Text mit Leerzeichen
  const inline = !$context.parent.type.contentMatch.matchType(N.paragraph) && $context.parent.inlineContent;
  if (inline) return new Slice(Fragment.from(schema.text(text.replace(/\s*\n\s*/g, ' '))), 0, 0);
  const paras = text.replace(/\r\n?/g, '\n').split(/\n/).map(l => N.paragraph.create(null, l ? schema.text(l) : null));
  return new Slice(Fragment.fromArray(paras), 1, 1);
}

/** Bilder im eingefügten HTML (data:-Adressen, z. B. aus Word oder dem Browser) als Dateien */
export function htmlImages(html: string): File[] {
  const out: File[] = [];
  for (const m of html.matchAll(/<img[^>]+src="data:(image\/(png|jpe?g|gif|svg\+xml|webp));base64,([^"]+)"/gi)) {
    try {
      const bin = atob(m[3]), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ext = m[2].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      if (ext === 'png' || ext === 'jpg' || ext === 'svg') out.push(new File([bytes], `eingefuegt-${out.length + 1}.${ext}`, { type: m[1] }));
    } catch { /* kaputtes data:-Bild: weglassen */ }
  }
  return out;
}
