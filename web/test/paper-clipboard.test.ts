// @vitest-environment jsdom
// LaTeX-Editor, Zwischenablage (src/paper/clipboard.ts): Kopieren → Einfügen ergibt für jeden Knoten- und Auszeichnungstyp
// dasselbe Modell und dasselbe LaTeX, auch zwischen zwei Papern; text/plain ist LaTeX; LaTeX-Text und Word-HTML einfügen.
import { describe, expect, it, beforeAll } from 'vitest';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Node as PNode } from 'prosemirror-model';
import { PaperEditor, type EditorContext } from '../src/paper/editor-view';
import { looksLikeLatex } from '../src/paper/clipboard';
import { readFileSync } from 'node:fs';

// Testpaper aus paper-latex.test.ts (Import würde dessen Tests hier unter jsdom noch einmal ausführen)
const ALL_ELEMENTS = /export const ALL_ELEMENTS = String\.raw`([\s\S]*?)`;/.exec(readFileSync('test/paper-latex.test.ts', 'utf8'))![1];

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.ClipboardEvent ??= class extends Event { clipboardData = null; };
  g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  g.requestAnimationFrame ??= (f: () => void) => setTimeout(f, 0);
  g.cancelAnimationFrame ??= (h: number) => clearTimeout(h);
  // jsdom: ProseMirror misst beim Einfügen/Scrollen
  (Element.prototype as unknown as Record<string, unknown>).getClientRects ??= () => [];
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} }) as DOMRect;
});

const ctx: EditorContext = {
  changed() {}, selection() {}, image: async () => undefined, input: async () => undefined, importImages: async () => [], bibLabel: () => undefined, titleCommands: ['title', 'author', 'affil'],
};
function editor(tex: string): PaperEditor {
  const sheet = document.createElement('div'), host = document.createElement('div');
  sheet.appendChild(host); document.body.appendChild(sheet);
  const ed = new PaperEditor(host, ctx);
  ed.load(tex);
  return ed;
}

/** Alles, was der Editor kennt: Testpaper plus Kommentare, Werte-Makro, Inline-LaTeX, Fußnote mit Auszeichnung, \small-Tabelle */
const PAPER = ALL_ELEMENTS.replace('\\section{Literatur}', String.raw`Absatz mit Kommentar\todo[author={Klaus, 17.12.2026},color=green!20]{Bitte prüfen} und
Inline-Kommentar\todo[inline,author={A}]{kurz}, Wert \Kp{} und \textsc{Kapitälchen} sowie $\frac{1}{2}$ und \(x\).

\begin{table}[htbp]
  \centering
  \small
  \caption{Klein}
  \label{tab:k}
  \begin{tabular}{l|r}
    \toprule
    \textbf{A} & $b$ \\
    \midrule
    1 & 2 \\
    \bottomrule
  \end{tabular}
\end{table}

\section{Literatur}`);

/** Kopieren (serializeForClipboard wie beim Strg+C) */
function copy(ed: PaperEditor, from: number, to: number, node = false) {
  const v = ed.view;
  v.dispatch(v.state.tr.setSelection(node ? NodeSelection.create(v.state.doc, from) : TextSelection.create(v.state.doc, from, to)));
  const { dom, text } = v.serializeForClipboard(v.state.selection.content());
  return { html: dom.innerHTML, text };
}
/** Einfügen wie mit Strg+V: paste-Ereignis mit Zwischenablage (pasteText von ProseMirror gälte als Strg+Umschalt+V) */
function paste(ed: PaperEditor, data: Record<string, string>) {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: (k: string) => data[k] ?? '', files: [], types: Object.keys(data), items: [] } });
  ed.view.dom.dispatchEvent(e);
}
/** Am Dokumentende in einen neuen leeren Absatz einfügen */
function pasteAtEnd(ed: PaperEditor, html: string, text = '') {
  const v = ed.view, end = v.state.doc.content.size;
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, end - 1)));
  if (html) v.pasteHTML(html); else paste(ed, { 'text/plain': text });
}
const strip = (j: unknown) => JSON.parse(JSON.stringify(j));

describe('Kopieren → Einfügen, ganze Blöcke', () => {
  const blocks = () => { const ed = editor(PAPER), out: { pos: number; node: PNode }[] = []; ed.view.state.doc.forEach((n, pos) => out.push({ pos, node: n })); return { ed, out }; };
  it('jeder Block-Typ landet unverändert im anderen Paper (Modell und LaTeX)', () => {
    const { ed, out } = blocks();
    const types = new Set<string>();
    for (const { pos, node } of out) {
      if (node.type.name === 'frontmatter' || (node.type.name === 'raw' && !node.attrs.text.trim())) continue;
      types.add(node.type.name);
      const { html, text } = copy(ed, pos, pos + node.nodeSize, node.isAtom);
      const target = editor('Erster Absatz.\n\nZiel\n');
      const before = target.view.state.doc.childCount;
      // ganzen Block als Block einfügen: vor dem letzten Absatz
      const v = target.view, lastPos = v.state.doc.content.size - v.state.doc.lastChild!.nodeSize;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, lastPos + 1)));
      v.pasteHTML(html);
      const doc = v.state.doc;
      let found: PNode | undefined;
      doc.forEach(n => { if (!found && JSON.stringify(n.toJSON()) === JSON.stringify(node.toJSON())) found = n; });
      expect(found, `${node.type.name}: ${html.slice(0, 200)}`).toBeTruthy();
      expect(strip(found!.attrs), node.type.name).toEqual(strip(node.attrs));
      expect(doc.childCount).toBeGreaterThan(before - 1);
      // text/plain ist der LaTeX-Quelltext des Blocks
      if (node.attrs.src != null) expect(text.trim()).toBe(String(node.attrs.src).trim());
      // und das eingefügte LaTeX steht im Text des Ziels genau so
      expect(target.serialize().tex).toContain(text.trim());
    }
    for (const t of ['paragraph', 'heading', 'abstract', 'keywords', 'list', 'math', 'figure', 'table', 'raw']) expect(types, t).toContain(t);
  });
});

describe('Kopieren → Einfügen im Absatz (Inline)', () => {
  it('alle Auszeichnungen und Inline-Elemente bleiben erhalten', () => {
    const src = editor(PAPER), doc = src.view.state.doc;
    const inlineTypes = new Set<string>(), markTypes = new Set<string>();
    doc.descendants((n, pos) => {
      if (!n.isTextblock || n.type.name === 'table_cell' || !n.childCount) return true;
      const { html, text } = copy(src, pos + 1, pos + n.nodeSize - 1);
      const target = editor('Vorher Nachher.\n');
      const v = target.view;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 8)));
      v.pasteHTML(html);
      const para = v.state.doc.firstChild!;
      // Inhalt steht zwischen „Vorher “ und „Nachher.“, unverändert
      const inner = para.content.cut(7, 7 + n.content.size);
      expect(strip(inner.toJSON()), html.slice(0, 300)).toEqual(strip(n.content.toJSON()));
      n.descendants(c => { inlineTypes.add(c.type.name); c.marks.forEach(m => markTypes.add(m.type.name)); });
      // text/plain: LaTeX des Inhalts, und so steht er im Ziel
      expect(target.serialize().tex).toContain(text);
      return false;
    });
    for (const t of ['math_inline', 'cite', 'ref', 'footnote', 'url', 'raw_inline', 'todo', 'hard_break']) expect(inlineTypes, t).toContain(t);
    for (const m of ['bold', 'italic', 'underline', 'smallcaps', 'code', 'sup', 'sub']) expect(markTypes, m).toContain(m);
  });

  it('Kommentar mit allen Optionen und Formel einzeln', () => {
    const src = editor(PAPER);
    let todo = -1, math = -1;
    src.view.state.doc.descendants((n, p) => { if (n.type.name === 'todo' && n.attrs.opts?.includes('green') && todo < 0) todo = p; if (n.type.name === 'math_inline' && math < 0) math = p; });
    for (const at of [todo, math]) {
      const node = src.view.state.doc.nodeAt(at)!;
      const { html, text } = copy(src, at, at + 1, true);
      const target = editor('A B.\n');
      target.view.dispatch(target.view.state.tr.setSelection(TextSelection.create(target.view.state.doc, 2)));
      target.view.pasteHTML(html);
      const got = target.view.state.doc.firstChild!.child(1);
      expect(strip(got.toJSON())).toEqual(strip(node.toJSON()));
      expect(target.serialize().tex).toBe(`A${text} B.\n`);
    }
  });
});

describe('Text aus Quelltext, Overleaf, Texteditor', () => {
  it('erkennt LaTeX', () => {
    expect(looksLikeLatex('Ein \\textbf{fetter} Satz')).toBe(true);
    expect(looksLikeLatex('Formel $a+b$ im Text')).toBe(true);
    expect(looksLikeLatex('\\section{X}')).toBe(true);
    expect(looksLikeLatex('Kostet 5 $ oder 6 $')).toBe(false);
    expect(looksLikeLatex('Nur Text, C:\\Pfad')).toBe(false);
  });
  it('LaTeX-Text wird durch den Parser eingefügt (inline und Blöcke)', () => {
    const t = editor('Vorher Nachher.\n');
    t.view.dispatch(t.view.state.tr.setSelection(TextSelection.create(t.view.state.doc, 8)));
    paste(t, { 'text/plain': 'ein \\textbf{fettes} Wort mit $x^2$~\\cite{a} ' });
    expect(t.serialize().tex).toBe('Vorher ein \\textbf{fettes} Wort mit $x^2$~\\cite{a} Nachher.\n');
    const b = editor('Erster.\n');
    pasteAtEnd(b, '', '\\section{Neu}\\label{sec:n}\n\nText \\emph{hier}.\n\n\\begin{itemize}\n\\item Eins\n\\end{itemize}\n\n\\unbekannt{x}');
    const tex = b.serialize().tex;
    expect(tex).toContain('\\section{Neu}\\label{sec:n}');
    expect(tex).toContain('\\emph{hier}');
    expect(tex).toContain('\\item Eins');
    expect(tex).toContain('\\unbekannt{x}');
    expect(b.view.state.doc.toJSON().content.map((n: { type: string }) => n.type)).toContain('heading');
  });
  it('reiner Text bleibt Text (Sonderzeichen werden beim Schreiben maskiert)', () => {
    const t = editor('A\n');
    pasteAtEnd(t, '', '50 % & mehr_x');
    expect(t.serialize().tex).toContain('50 \\% \\& mehr\\_x');
  });
});

describe('HTML aus Word und Browser', () => {
  it('Grundformatierung: fett, kursiv, Überschrift, Liste, Tabelle', () => {
    const t = editor('Start.\n');
    pasteAtEnd(t, `<h1>Titel</h1><p>Ein <b>fettes</b> und <i>schräges</i> <span style="font-weight:700">Wort</span>, <u>u</u> H<sub>2</sub>O.</p>
      <ul><li>Eins</li><li>Zwei</li></ul><ol><li><p>Drei</p></li></ol>
      <table><tr><th>a</th><th>b</th></tr><tr><td><p>1</p></td><td>2</td></tr></table>
      <b style="font-weight:normal" id="docs-internal-guid"><span>Google</span></b><style>p{}</style>`);
    const tex = t.serialize().tex;
    expect(tex).toContain('\\section{Titel}');
    expect(tex).toContain('Ein \\textbf{fettes} und \\emph{schräges} \\textbf{Wort}, \\underline{u} H\\textsubscript{2}O.');
    expect(tex).toMatch(/\\begin\{itemize\}\s*\\item Eins\s*\\item Zwei\s*\\end\{itemize\}/);
    expect(tex).toMatch(/\\begin\{enumerate\}\s*\\item Drei/);
    expect(tex).toMatch(/\\begin\{tabular\}\{ll\}[\s\S]*a & b \\\\[\s\S]*1 & 2 \\\\/);
    expect(tex).toContain('Google');
    expect(tex).not.toContain('\\textbf{Google}');
    expect(tex).not.toContain('p{}');
  });
});

describe('Ausschneiden', () => {
  it('ist ein Rückgängig-Schritt und löscht keine Bilder', async () => {
    const { undo } = await import('prosemirror-history');
    const ed = editor(PAPER), v = ed.view;
    let fig = -1;
    v.state.doc.forEach((n, p) => { if (n.type.name === 'figure') fig = p; });
    const before = ed.serialize().tex;
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, fig)));
    const cut = new Event('cut', { bubbles: true, cancelable: true }) as ClipboardEvent;
    const data = new Map<string, string>();
    Object.defineProperty(cut, 'clipboardData', { value: { setData: (k: string, s: string) => data.set(k, s), getData: (k: string) => data.get(k) ?? '', clearData: () => data.clear(), types: [] } });
    v.dom.dispatchEvent(cut);
    expect(ed.serialize().tex).not.toContain('bilder/aufbau');
    expect(data.get('text/plain')).toContain('\\includegraphics[width=0.8\\linewidth]{bilder/aufbau}');
    undo(v.state, v.dispatch);
    expect(ed.serialize().tex).toBe(before);
  });
});
