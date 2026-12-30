// Near-WYSIWYG-Ansicht des LaTeX-Editors (ProseMirror, MIT): Text, Überschriften, Listen, Formeln (KaTeX), Bilder,
// Zitate und Verweise erscheinen wie im Dokument; alles, was sich nicht darstellen lässt, steht als LaTeX-Block mit
// seinem Quelltext an seiner Stelle und lässt sich dort direkt bearbeiten (Klaus, 16.12.2026).
// Das Dokument kommt aus latex-io.ts (parse) und geht dorthin zurück (serialize); unveränderte Blöcke bleiben zeichengenau.
import { clipboardParser, clipboardSerializer, clipboardTextParser, htmlImages, sliceToLatex } from './clipboard';
import { valueDisplay } from './paper-link';
import { EditorState, NodeSelection, Plugin, Selection, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView, type NodeView } from 'prosemirror-view';
import type { Node as PNode, MarkType } from 'prosemirror-model';
import { history, undo, redo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, setBlockType, toggleMark } from 'prosemirror-commands';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { glyphOf } from './glyphs';
import { captionOf, inputsOf, onlyInputs, type InputFigure } from './input-figure';
import { groupEnd, parse, parseInline, serialize } from './latex-io';
import { newTable, specColumns, specInsert, specRemove, widthShare } from './table-io';
import { schema } from './schema';
import { CommentRail, todosOf } from './comment-rail';
import { todoInfo } from './todo';
import { parsePhoto } from './photo-marks';
import { PhotoPanel, widthShareOf } from './photo-marks-view';

const N = schema.nodes, M = schema.marks;

/** Mit \input eingebundenes Bild: Angaben aus der Datei und Vorschaubild (ohne url: keins gefunden) */
export interface InputPreview extends InputFigure { file: string; url?: string }

/** Was die Ansicht von außen braucht */
export interface EditorContext {
  /** Dokument geändert (Text danach mit text() holen) */
  changed(): void;
  /** Auswahl geändert (Ribbon: aktive Auszeichnungen) */
  selection(): void;
  /** Bild des Papers laden (Pfad relativ zum Paper-Ordner, ohne Endung möglich): Bild-URL oder undefined */
  image(file: string): Promise<string | undefined>;
  /** Mit \input{name} eingebundenes Bild; undefined: Datei fehlt oder enthält kein Bild */
  input(name: string): Promise<InputPreview | undefined>;
  /** Bilddateien (Ablegen, Einfügen aus der Zwischenablage) ins Paper übernehmen: Pfade relativ zum Paper-Ordner */
  importImages(files: File[]): Promise<string[]>;
  /** Literaturliste: Schlüssel → Kurzbeschreibung (Tooltip der Zitate) */
  bibLabel(key: string): string | undefined;
  /** Befehle der Titelei, die als Formularfelder erscheinen */
  titleCommands: string[];
  /** Wert aus werte.tex (Paper.Value): LaTeX-Text und Skript, oder undefined */
  value?(name: string): { tex: string; script?: string } | undefined;
  /** Kommentar an der Auswahl anlegen (Strg+Umschalt+X; fragt beim ersten Mal nach dem Namen) */
  comment?(): void;
  /** Stelle im PDF zeigen (Strg+Umschalt+F) */
  showInPdf?(): void;
}

// ── Formeln ───────────────────────────────────────────────────────────────────────────────────────────────
/** Werte aus werte.tex als KaTeX-Makros (\Kp in Formeln zeigt den Wert); setzt PaperEditor.setValues */
let mathMacros: Record<string, string> = {};

function renderMath(el: HTMLElement, tex: string, display: boolean, env = 'equation') {
  const body = tex.replace(/\\label\{[^}]*\}/g, '').replace(/\\(nonumber|notag)\b/g, '');
  const multi = /^(align|gather|multline|eqnarray|flalign)/.test(env);
  const src = multi ? `\\begin{${env.startsWith('gather') ? 'gathered' : 'aligned'}}${body}\\end{${env.startsWith('gather') ? 'gathered' : 'aligned'}}` : body;
  try { katex.render(src, el, { displayMode: display, throwOnError: true, strict: 'ignore', macros: { ...mathMacros } }); el.classList.remove('pp-math-error'); }
  catch (e) { el.textContent = tex || ' '; el.classList.add('pp-math-error'); el.title = (e as Error).message; }
}

/** Kurzen LaTeX-Text (Unterschrift, Legende) nur zum Lesen darstellen */
function renderTex(el: HTMLElement, tex: string) {
  const nodes = parseInline(tex);
  if (!nodes) { el.textContent = tex; return; }
  const TAG: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', code: 'code', sup: 'sup', sub: 'sub' };
  el.replaceChildren(...nodes.map(n => {
    const a = n.attrs ?? {};
    let e: Node;
    if (n.type === 'math_inline') { const s = document.createElement('span'); renderMath(s, a.tex, false); e = s; }
    else if (n.type === 'hard_break') e = document.createElement('br');
    else e = document.createTextNode(n.type === 'text' ? n.text! : n.type === 'cite' ? `[${a.keys}]` : n.type === 'ref' ? `→ ${a.key}` : n.type === 'url' ? a.url : n.type === 'raw_inline' ? glyphOf(a.tex) ?? a.tex : '');
    for (const m of [...n.marks ?? []].reverse()) {
      const w = document.createElement(TAG[m.type] ?? 'span');
      if (m.type === 'smallcaps') w.className = 'pp-sc';
      w.append(e); e = w;
    }
    return e;
  }));
}

/** Auswahl hinter/vor einen Block legen (Pfeiltasten aus einem Quelltextfeld heraus) */
function leave(view: EditorView, pos: number, size: number, dir: 1 | -1) {
  const $p = view.state.doc.resolve(dir > 0 ? pos + size : pos);
  view.dispatch(view.state.tr.setSelection(Selection.near($p, dir)).scrollIntoView());
  view.focus();
}

/** Mitwachsendes Quelltextfeld; Pfeil hoch in der ersten / runter in der letzten Zeile verlässt es */
function codeArea(value: string, onInput: (v: string) => void, out: (dir: 1 | -1) => void): HTMLTextAreaElement {
  const ta = document.createElement('textarea');
  ta.className = 'pp-code';
  ta.spellcheck = false;
  ta.value = value;
  const size = () => { ta.rows = Math.max(1, ta.value.split('\n').length); };
  size();
  ta.addEventListener('input', () => { size(); onInput(ta.value); });
  ta.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && !ta.value.slice(ta.selectionEnd).includes('\n')) { e.preventDefault(); out(1); }
    else if (e.key === 'ArrowUp' && !ta.value.slice(0, ta.selectionStart).includes('\n')) { e.preventDefault(); out(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); out(1); }
    else if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  });
  return Object.assign(ta, { resize: size });
}

/** Sichtbare Bilder (Vorschau neu laden, wenn „Grafiken aktualisieren“ die Datei neu schreibt) */
const imageViews = new Set<{ dom: HTMLElement; reload(): void }>();

abstract class Block implements NodeView {
  dom: HTMLElement;
  constructor(protected node: PNode, protected view: EditorView, protected getPos: () => number | undefined, cls: string) {
    this.dom = document.createElement('div');
    this.dom.className = cls;
  }
  protected set(attrs: Record<string, unknown>) {
    const pos = this.getPos();
    if (pos === undefined) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...attrs }));
  }
  protected out = (dir: 1 | -1) => { const p = this.getPos(); if (p !== undefined) leave(this.view, p, this.node.nodeSize, dir); };
  stopEvent(e: Event) { return (e.target as HTMLElement).closest?.('textarea, input, select, button') != null; }
  ignoreMutation() { return true; }
  selectNode() { this.dom.classList.add('pp-selected'); }
  deselectNode() { this.dom.classList.remove('pp-selected'); }
  update(node: PNode) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.refresh();
    return true;
  }
  abstract refresh(): void;
}

/** LaTeX-Block: Quelltext an Ort und Stelle; Ziffern über einem Foto (photo-marks.ts) dazu als Bild, der Quelltext ist dann zugeklappt */
class RawView extends Block {
  private ta: HTMLTextAreaElement & { resize(): void };
  private photo?: PhotoPanel;
  /** Vorschau der mit \input eingebundenen Bilder */
  private inputs = document.createElement('div');
  private shownInputs = '';
  constructor(node: PNode, view: EditorView, getPos: () => number | undefined, private ctx: EditorContext) {
    super(node, view, getPos, 'pp-raw');
    this.dom.dataset.title = node.attrs.why ? 'LaTeX ⓘ' : 'LaTeX';
    // Warum der Block nicht als Tabelle o. Ä. erscheint (z. B. „\multicolumn wird nicht unterstützt“)
    if (node.attrs.why) this.dom.title = `Als LaTeX-Block, weil: ${node.attrs.why}`;
    this.ta = codeArea(node.attrs.text, v => this.set({ text: v }), this.out) as HTMLTextAreaElement & { resize(): void };
    this.dom.append(this.ta);
    this.showPhoto();
    if (this.photo) this.dom.classList.add('pp-code-closed');
    this.inputs.className = 'pp-inputs';
    this.showInputs();
    imageViews.add(this);
  }
  /** Bilder aus \input{…}: Vorschaubild und Unterschrift über dem Quelltext; besteht der Block nur daraus, ist er zugeklappt */
  private showInputs(force = false) {
    const text: string = this.node.attrs.text, names = this.photo ? [] : inputsOf(text), key = names.length ? text : '';
    if (key === this.shownInputs && !force) return;
    this.shownInputs = key;
    void Promise.all(names.map(n => this.ctx.input(n).catch(() => undefined))).then(found => {
      if (this.shownInputs !== key) return;
      const figs = found.filter(f => f !== undefined), own = captionOf(text);
      const had = this.dom.classList.contains('pp-has-inputs');
      this.inputs.replaceChildren(...figs.map(f => this.inputDom(own.caption ? { ...f, caption: '' } : f)));
      if (figs.length && own.caption) this.inputs.append(this.captionDom(own.caption, own.label));
      if (figs.length) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = 'LaTeX'; b.title = 'Quelltext des Blocks zeigen oder verbergen';
        b.addEventListener('click', () => { if (!this.dom.classList.toggle('pp-code-closed')) { this.ta.resize(); this.ta.focus(); } });
        this.inputs.append(b);
        if (!this.inputs.isConnected || this.inputs.parentElement !== this.dom) this.dom.prepend(this.inputs);
      } else this.inputs.remove();
      this.dom.classList.toggle('pp-has-inputs', figs.length > 0);
      // Zuklappen nur beim ersten Zeigen, nicht während jemand im Quelltext schreibt; ohne Bilder muss er erreichbar bleiben
      if (!this.photo && !figs.length) this.dom.classList.remove('pp-code-closed');
      else if (!had && figs.length === names.length && figs.every(f => f.url) && onlyInputs(text) && document.activeElement !== this.ta) this.dom.classList.add('pp-code-closed');
    });
  }
  private captionDom(caption: string, label: string) {
    const c = document.createElement('div'), t = document.createElement('span');
    c.className = 'pp-input-caption';
    renderTex(t, caption);
    c.append(t);
    if (label) c.title = `Label ${label}`;
    return c;
  }
  private inputDom(f: InputPreview) {
    const d = document.createElement('div');
    d.className = 'pp-input';
    if (f.url) {
      const img = document.createElement('img');
      img.src = f.url; img.alt = f.file; img.draggable = false;
      const share = widthShareOf(f.width);
      if (share) img.style.width = `${share * 100}%`;
      d.append(img);
    } else {
      const m = document.createElement('div');
      m.className = 'pp-input-none';
      m.textContent = `${f.file}: kein Vorschaubild. Ein PDF oder PNG gleichen Namens im Ordner des Papers erscheint hier.`;
      d.append(m);
    }
    d.title = `Eingebunden aus ${f.file}; Bild und Unterschrift stehen dort`;
    if (f.caption) d.append(this.captionDom(f.caption, f.label));
    return d;
  }
  private showPhoto() {
    if (!this.photo) {
      if (!parsePhoto(this.node.attrs.text)) return;
      this.photo = new PhotoPanel({
        text: () => this.node.attrs.text,
        change: text => { if (text !== this.node.attrs.text) this.set({ text }); },
        image: f => this.ctx.image(f),
        preamble: () => { const f = this.view.state.doc.firstChild; return f?.type === N.frontmatter ? f.attrs.src : ''; },
        toggleCode: () => { if (!this.dom.classList.toggle('pp-code-closed')) this.ta.focus(); },
      });
      this.dom.prepend(this.photo.dom);
    }
    const ok = this.photo.refresh();
    this.dom.classList.toggle('pp-has-photo', ok);
    // Nicht mehr lesbar: der Quelltext muss erreichbar bleiben
    if (!ok) this.dom.classList.remove('pp-code-closed');
  }
  refresh() {
    if (this.ta.value !== this.node.attrs.text) { this.ta.value = this.node.attrs.text; this.ta.resize(); }
    this.showPhoto();
    this.showInputs();
  }
  /** Bild neu laden (Datei geändert) */
  reload() { this.showInputs(true); if (this.dom.classList.contains('pp-has-photo')) this.photo?.reload(); }
  destroy() { imageViews.delete(this); }
  stopEvent(e: Event) {
    if (super.stopEvent(e)) return true;
    // Auf dem Foto gehören Maus und Tasten den Ziffern; Strg+Z, Strg+S … gehen an den Editor
    return (e.target as Element).closest?.('.pp-photo-svg') != null && !(e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey));
  }
  selectNode() { super.selectNode(); if (!this.dom.classList.contains('pp-code-closed')) this.ta.focus(); }
}

/** Ansichten, die Werte zeigen (Formeln, LaTeX im Text): neu zeichnen, wenn sich werte.tex ändert */
const valueViews = new Set<{ dom: HTMLElement; redraw(): void }>();

/** Formel: KaTeX-Satz, Klick öffnet den Quelltext darunter */
class MathView extends Block {
  private out_ = document.createElement('div');
  private edit = document.createElement('div');
  private ta: HTMLTextAreaElement & { resize(): void };
  private env = document.createElement('select');
  constructor(node: PNode, view: EditorView, getPos: () => number | undefined) {
    super(node, view, getPos, 'pp-math');
    this.out_.className = 'pp-math-out';
    this.edit.className = 'pp-math-edit';
    this.ta = codeArea(node.attrs.body, v => this.set({ body: v }), this.out) as HTMLTextAreaElement & { resize(): void };
    for (const e of ['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*'])
      this.env.append(new Option(e.endsWith('*') ? `${e} (ohne Nummer)` : e, e));
    if (![...this.env.options].some(o => o.value === node.attrs.env)) this.env.append(new Option(node.attrs.env, node.attrs.env));
    this.env.addEventListener('change', () => this.set({ env: this.env.value }));
    this.edit.append(this.env, this.ta);
    this.dom.append(this.out_, this.edit);
    this.out_.addEventListener('mousedown', e => {
      e.preventDefault();
      const p = this.getPos();
      if (p !== undefined) this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, p)));
    });
    this.refresh();
    valueViews.add(this);
  }
  redraw() { this.refresh(); }
  destroy() { valueViews.delete(this); }
  refresh() {
    renderMath(this.out_, this.node.attrs.body, true, this.node.attrs.env);
    if (this.ta.value !== this.node.attrs.body) { this.ta.value = this.node.attrs.body; this.ta.resize(); }
    this.env.value = this.node.attrs.env;
    this.dom.dataset.number = this.node.attrs.env.endsWith('*') ? '' : '(…)';
  }
  selectNode() { super.selectNode(); this.ta.focus(); }
}

/** Bild mit Unterschrift, Breite und Label */
class FigureView extends Block {
  private img = document.createElement('img');
  private fields: Record<'caption' | 'file' | 'width' | 'label', HTMLInputElement> = {} as never;
  private shown = '';
  constructor(node: PNode, view: EditorView, getPos: () => number | undefined, private ctx: EditorContext) {
    super(node, view, getPos, 'pp-figure');
    const box = document.createElement('div');
    box.className = 'pp-figure-img';
    box.append(this.img);
    const row = document.createElement('div');
    row.className = 'pp-figure-row';
    const field = (k: 'caption' | 'file' | 'width' | 'label', label: string, hint: string) => {
      const l = document.createElement('label'), s = document.createElement('span'), i = document.createElement('input');
      s.textContent = label;
      i.title = hint;
      i.spellcheck = k === 'caption';
      i.addEventListener('input', () => this.set({ [k]: i.value }));
      l.append(s, i);
      l.className = `pp-f-${k}`;
      this.fields[k] = i;
      return l;
    };
    const cap = field('caption', 'Bild …:', 'Bildunterschrift (LaTeX: $x$ für Formeln, \\cite{…} für Quellen)');
    cap.classList.add('pp-figure-caption');
    row.append(field('file', 'Datei', 'Pfad relativ zum Ordner des Dokuments, z. B. bilder/aufbau.pdf'),
      field('width', 'Breite', 'z. B. 0.8\\textwidth oder 6cm'), field('label', 'Label', 'Name für Querverweise, z. B. fig:aufbau'));
    this.dom.append(box, cap, row);
    this.refresh();
    imageViews.add(this);
  }
  destroy() { imageViews.delete(this); }
  /** Bild neu laden (Datei geändert) */
  reload() { this.shown = ''; this.refresh(); }
  refresh() {
    const a = this.node.attrs;
    for (const k of ['caption', 'file', 'width', 'label'] as const) if (this.fields[k].value !== a[k] && document.activeElement !== this.fields[k]) this.fields[k].value = a[k];
    // \input{…} (TikZ): eigene Größe statt width
    this.fields.width.parentElement!.hidden = a.input;
    this.img.style.width = a.input ? '' : `${(widthShareOf(a.width) ?? 0.6) * 100}%`;
    if (a.file !== this.shown) {
      this.shown = a.file;
      this.img.removeAttribute('src');
      this.img.alt = a.file ? `${a.file} (wird geladen …)` : 'keine Datei';
      void (a.input ? this.ctx.input(a.file).then(f => f?.url) : this.ctx.image(a.file)).then(url => {
        if (this.shown !== a.file) return;
        if (url) this.img.src = url; else this.img.alt = a.input ? `${a.file}: kein Vorschaubild (PDF oder PNG gleichen Namens)` : `${a.file} nicht gefunden`;
      });
    }
  }
}

/** Präambel: Titelei als Formular, die ganze Präambel aufklappbar als Quelltext */
const TITLE_LABEL: Record<string, string> = { title: 'Titel', subtitle: 'Untertitel', runningtitle: 'Kolumnentitel', author: 'Autor', affil: 'Institution' };
interface FrontField { cmd: string; n: number; arg: number; label: string; start: number; end: number; value: string }
/** Felder der Titelei: je Vorkommen von \cmd{…}{…} das letzte Argument (author/affil: erstes Argument = Nummer) */
export function frontFields(src: string, cmds: string[]): FrontField[] {
  const out: FrontField[] = [], count: Record<string, number> = {};
  const re = new RegExp(`\\\\(${cmds.join('|')})(?![a-zA-Z])`, 'g');
  for (let m; (m = re.exec(src));) {
    const line = src.lastIndexOf('\n', m.index) + 1;
    if (src.slice(line, m.index).includes('%')) continue; // auskommentiert
    let i = m.index + m[0].length;
    const args: [number, number][] = [];
    while (/^\s*\{/.test(src.slice(i))) {
      const open = src.indexOf('{', i), e = groupEnd(src, open);
      if (e < 0) break;
      args.push([open + 1, e - 1]);
      i = e;
    }
    if (!args.length) continue;
    const n = count[m[1]] = (count[m[1]] ?? 0) + 1, [s, e] = args[args.length - 1];
    const num = args.length > 1 ? src.slice(args[0][0], args[0][1]) : '';
    const label = m[1] === 'author' ? `Autor ${n}${num ? ` (Inst. ${num})` : ''}` : `${TITLE_LABEL[m[1]] ?? m[1]}${num ? ' ' + num : ''}`;
    out.push({ cmd: m[1], n, arg: args.length - 1, label, start: s, end: e, value: src.slice(s, e) });
  }
  return out;
}

class FrontView extends Block {
  private form = document.createElement('div');
  private ta: HTMLTextAreaElement & { resize(): void };
  private details = document.createElement('details');
  constructor(node: PNode, view: EditorView, getPos: () => number | undefined, private ctx: EditorContext) {
    super(node, view, getPos, 'pp-front');
    this.form.className = 'pp-front-form';
    const sum = document.createElement('summary');
    sum.textContent = 'Präambel (LaTeX)';
    this.ta = codeArea(node.attrs.src, v => this.set({ src: v }), this.out) as HTMLTextAreaElement & { resize(): void };
    this.details.append(sum, this.ta);
    this.details.addEventListener('toggle', () => this.ta.resize());
    this.dom.append(this.form, this.details);
    this.build();
  }
  private fields() { return frontFields(this.node.attrs.src, this.ctx.titleCommands.filter(c => c in TITLE_LABEL)); }
  private build() {
    this.form.replaceChildren(...this.fields().map(f => {
      const l = document.createElement('label'), s = document.createElement('span'), i = document.createElement('input');
      s.textContent = f.label;
      i.value = f.value;
      i.dataset.key = `${f.cmd}#${f.n}`;
      i.className = `pp-front-${f.cmd}`;
      i.addEventListener('input', () => {
        const cur = this.fields().find(x => x.cmd === f.cmd && x.n === f.n);
        if (!cur) return;
        const src: string = this.node.attrs.src;
        this.set({ src: src.slice(0, cur.start) + i.value + src.slice(cur.end) });
      });
      l.append(s, i);
      return l;
    }));
  }
  refresh() {
    if (this.ta.value !== this.node.attrs.src) { this.ta.value = this.node.attrs.src; this.ta.resize(); }
    const fs = this.fields(), inputs = [...this.form.querySelectorAll('input')];
    if (fs.length !== inputs.length || fs.some((f, k) => inputs[k].dataset.key !== `${f.cmd}#${f.n}`)) { this.build(); return; }
    fs.forEach((f, k) => { if (document.activeElement !== inputs[k] && inputs[k].value !== f.value) inputs[k].value = f.value; });
  }
}

/** Zitat, Verweis, Fußnote, URL, LaTeX im Text, Formel im Text: Schaltfläche im Fließtext, Doppelklick bearbeitet */
class InlineView implements NodeView {
  dom: HTMLElement;
  constructor(private node: PNode, private view: EditorView, private getPos: () => number | undefined, private ctx: EditorContext) {
    this.dom = document.createElement('span');
    this.dom.addEventListener('dblclick', e => { e.preventDefault(); void this.edit(); });
    this.render();
    valueViews.add(this);
  }
  redraw() { this.render(); }
  destroy() { valueViews.delete(this); }
  private render() {
    const a = this.node.attrs, t = this.node.type.name, d = this.dom;
    d.className = `pp-chip pp-${t}`;
    d.title = '';
    switch (t) {
      case 'math_inline': renderMath(d, a.tex, false); d.title = `$${a.tex}$ (Doppelklick: bearbeiten)`; return;
      case 'cite': {
        const keys = String(a.keys).split(',').map(k => k.trim());
        d.textContent = `[${keys.join(', ')}${a.opt ? ', ' + a.opt : ''}]`;
        d.title = keys.map(k => `${k}: ${this.ctx.bibLabel(k) ?? 'nicht in der Literatur'}`).join('\n');
        d.classList.toggle('pp-missing', keys.some(k => !this.ctx.bibLabel(k)));
        return;
      }
      case 'ref': d.textContent = `→ ${a.key}`; d.title = `\\${a.cmd}{${a.key}}`; return;
      case 'footnote': d.textContent = '¹'; d.title = `Fußnote: ${a.tex}`; return;
      case 'url': d.textContent = a.url; d.title = '\\url'; return;
      default: {
        // Wert aus werte.tex (\Kp{} oder \Kp): Marke mit dem aktuellen Wert
        const m = /^\\([A-Za-z]+)(\{\})?$/.exec(String(a.tex).trim()), v = m && this.ctx.value?.(m[1]);
        if (v) { d.textContent = valueDisplay(v.tex); d.classList.add('pp-value'); d.title = `\\${m![1]} = ${valueDisplay(v.tex)}${v.script ? ` (aus ${v.script}; Reiter Formatierung ▸ Aktualisieren)` : ''}`; return; }
        const g = glyphOf(String(a.tex));
        if (g) { d.textContent = g; d.classList.add('pp-glyph'); d.title = `${String(a.tex).trim()} (Doppelklick: bearbeiten)`; return; }
        d.textContent = a.tex; d.title = 'LaTeX im Text (Doppelklick: bearbeiten)';
      }
    }
  }
  private async edit() {
    const a = this.node.attrs, t = this.node.type.name;
    const [key, label] = ({ math_inline: ['tex', 'Formel (LaTeX)'], cite: ['keys', 'Schlüssel (mit Komma getrennt)'], ref: ['key', 'Label'],
      footnote: ['tex', 'Text der Fußnote (LaTeX)'], url: ['url', 'Adresse'], raw_inline: ['tex', 'LaTeX'] } as Record<string, [string, string]>)[t];
    const v = await promptDialog({ title: 'Bearbeiten', label, value: a[key], confirm: 'Übernehmen' });
    const pos = this.getPos();
    if (v === null || pos === undefined) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...a, [key]: v }));
  }
  update(node: PNode) { if (node.type !== this.node.type) return false; this.node = node; this.render(); return true; }
  ignoreMutation() { return true; }
  selectNode() { this.dom.classList.add('pp-selected'); }
  deselectNode() { this.dom.classList.remove('pp-selected'); }
}

/** Kommentar (\todo): Marke im Text; Klick öffnet die Sprechblase am Rand (comment-rail.ts) */
class TodoView implements NodeView {
  dom = document.createElement('span');
  constructor(private node: PNode, private view: EditorView, private getPos: () => number | undefined, private rail: () => CommentRail | undefined) {
    this.dom.addEventListener('mousedown', e => {
      e.preventDefault();
      const p = this.getPos();
      if (p !== undefined) this.rail()?.focusAt(p);
    });
    this.render();
  }
  private render() {
    const info = todoInfo(this.node.attrs.opts), d = this.dom;
    d.className = `pp-todo${info.done ? ' pp-done' : ''}${info.inline ? ' pp-todo-inline' : ''}`;
    d.textContent = info.inline ? this.node.attrs.text || ' ' : '';
    d.title = `${info.done ? 'Erledigt – ' : ''}${info.author || 'Kommentar'}${info.date ? `, ${info.date}` : ''}: ${this.node.attrs.text}\n(Klick: Kommentar am Rand bearbeiten)`;
  }
  update(node: PNode) { if (node.type !== this.node.type) return false; this.node = node; this.render(); return true; }
  ignoreMutation() { return true; }
  stopEvent(e: Event) { return e.type === 'mousedown'; }
  selectNode() { this.dom.classList.add('pp-selected'); }
  deselectNode() { this.dom.classList.remove('pp-selected'); }
}

/** Tabelle: Zeilen und Zellen bearbeitet ProseMirror (contentDOM), Unterschrift, Label und Spaltenformat sind Felder */
class TableView implements NodeView {
  dom = document.createElement('div');
  contentDOM: HTMLElement;
  private table = document.createElement('table');
  private cols = document.createElement('colgroup');
  private cap = document.createElement('div');
  private capInput = document.createElement('input');
  private foot = document.createElement('div');
  /** Legende unter der tabular: gesetzt; Klick zeigt ihren LaTeX-Text */
  private note = document.createElement('div');
  private noteOut = document.createElement('div');
  private noteIn: HTMLTextAreaElement & { resize(): void };
  private fields: Record<'label' | 'spec', HTMLInputElement> = { label: document.createElement('input'), spec: document.createElement('input') };
  constructor(private node: PNode, private view: EditorView, private getPos: () => number | undefined) {
    this.dom.className = 'pp-table';
    this.cap.className = 'pp-table-caption';
    const name = document.createElement('span');
    name.className = 'pp-table-name';
    this.capInput.title = 'Tabellenunterschrift (LaTeX)';
    this.capInput.addEventListener('input', () => this.set({ caption: this.capInput.value }));
    this.cap.append(name, this.capInput);
    this.note.className = 'pp-table-note';
    this.noteOut.title = 'Legende unter der Tabelle (Klick: bearbeiten)';
    this.noteIn = codeArea(node.attrs.note ?? '', v => this.set({ note: v }), dir => { const p = this.getPos(); if (p !== undefined) leave(this.view, p, this.node.nodeSize, dir); }) as HTMLTextAreaElement & { resize(): void };
    this.noteIn.title = 'Legende (LaTeX)';
    this.noteOut.addEventListener('mousedown', e => { e.preventDefault(); this.note.classList.add('pp-editing'); this.noteIn.resize(); this.noteIn.focus(); });
    this.noteIn.addEventListener('blur', () => this.note.classList.remove('pp-editing'));
    this.note.append(this.noteOut, this.noteIn);
    this.contentDOM = document.createElement('tbody');
    this.table.append(this.cols, this.contentDOM);
    this.foot.className = 'pp-figure-row';
    for (const [k, label, hint] of [['spec', 'Spalten', 'Spaltenformat von tabular, z. B. lcr oder p{0.3\\linewidth}l'], ['label', 'Label', 'Name für Querverweise, z. B. tab:vergleich']] as const) {
      const l = document.createElement('label'), s = document.createElement('span'), i = this.fields[k];
      s.textContent = label; i.title = hint; i.spellcheck = false;
      i.addEventListener('input', () => this.set({ [k]: i.value }));
      l.append(s, i);
      this.foot.append(l);
    }
    this.refresh();
  }
  private set(attrs: Record<string, unknown>) {
    const pos = this.getPos();
    if (pos !== undefined) this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...attrs }));
  }
  private refresh() {
    const a = this.node.attrs, cols = specColumns(a.spec);
    if (document.activeElement !== this.capInput) this.capInput.value = a.caption ?? '';
    for (const k of ['label', 'spec'] as const) if (document.activeElement !== this.fields[k]) this.fields[k].value = a[k];
    const note = a.note != null ? [this.note] : [];
    if (a.note != null) {
      renderTex(this.noteOut, a.note.trim() || '(Legende leer)');
      if (this.noteIn.value !== a.note) { this.noteIn.value = a.note; this.noteIn.resize(); }
    }
    // Reihenfolge nur bei Bedarf neu: jedes Umhängen der Tabelle würde ProseMirrors Zellen kurz aus dem Dokument nehmen
    const order = [...(a.caption != null && a.captionTop ? [this.cap] : []), this.table, ...(a.noteFirst ? note : []), ...(a.caption != null && !a.captionTop ? [this.cap] : []), ...(a.noteFirst ? [] : note), this.foot];
    if (order.length !== this.dom.children.length || order.some((e, k) => this.dom.children[k] !== e)) this.dom.replaceChildren(...order);
    this.table.className = [...(a.bottom as string[]).map(r => 'pp-b-' + r.replace(/^\\/, '').replace(/[^a-z].*$/, '')), ...(a.size ? [`pp-size-${a.size}`] : [])].join(' ');
    // Spaltenbreiten nach p{x\linewidth}, Ausrichtung nach l/c/r
    const shares = cols.map(c => widthShare(c.width)), fixed = shares.every(x => x !== undefined) && shares.length > 0;
    this.table.style.width = fixed ? `${Math.min(100, shares.reduce((s, x) => s + x!, 0) * 100)}%` : '';
    this.table.style.tableLayout = fixed ? 'fixed' : '';
    const widths = cols.map((_, k) => (shares[k] ? `${shares[k]! * 100}%` : ''));
    if (widths.join() !== [...this.cols.children].map(c => (c as HTMLElement).style.width).join() || widths.length !== this.cols.children.length)
      this.cols.replaceChildren(...widths.map(w => { const e = document.createElement('col'); e.style.width = w; return e; }));
    // Ausrichtung je Zelle: Dekorationen (alignCells), nicht hier – geänderte Zellattribute läse ProseMirror als Eingabe
  }
  update(node: PNode) { if (node.type !== this.node.type) return false; this.node = node; this.refresh(); return true; }
  stopEvent(e: Event) { return (e.target as HTMLElement).closest?.('input, .pp-table-note') != null; }
  ignoreMutation(m: MutationRecord | { type: 'selection'; target: Node }) { return m.type === 'attributes' || !this.contentDOM.contains(m.target); }
}

/** Ausrichtung der Tabellenzellen nach dem Spaltenformat: Klasse pp-c/pp-r/pp-p an jeder Zelle (latex-app.css; l ohne
 *  Klasse). text-align auf <col> wirkt in CSS nicht, darum an der Zelle; als Dekoration, damit ProseMirror die Klasse
 *  selbst setzt und beim Einfügen/Löschen von Spalten oder Ändern des Formats nachführt. Keine Grenze der Spaltenzahl. */
export function cellAlignDecorations(doc: PNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type !== N.table) return !node.isTextblock;
    const cols = specColumns(node.attrs.spec);
    node.forEach((row, rowOff) => {
      let p = pos + 1 + rowOff + 1;
      row.forEach((cell, _o, k) => {
        const c = cols[k], cls = !c ? '' : c.align === 'c' ? 'pp-c' : c.align === 'r' ? 'pp-r' : c.width && !c.ragged ? 'pp-p' : '';
        if (cls) decos.push(Decoration.node(p, p + cell.nodeSize, { class: cls }));
        p += cell.nodeSize;
      });
    });
    return false;
  });
  return DecorationSet.create(doc, decos);
}
const alignCells = new Plugin<DecorationSet>({
  state: { init: (_, s) => cellAlignDecorations(s.doc), apply: (tr, old) => (tr.docChanged ? cellAlignDecorations(tr.doc) : old) },
  props: { decorations(state) { return this.getState(state); } },
});

/** Zelle, Zeile und Tabelle um die Auswahl (Tiefen im Dokument) */
function cellAt(state: EditorState) {
  const $f = state.selection.$from;
  for (let d = $f.depth; d > 1; d--) if ($f.node(d).type === N.table_cell) return { $f, cell: d, row: d - 1, table: d - 2, col: $f.index(d - 1), rowIndex: $f.index(d - 2) };
  return undefined;
}
/** Zur nächsten (dir 1) oder vorigen Zelle */
const moveCell = (dir: 1 | -1): Command => (state, dispatch) => {
  const c = cellAt(state);
  if (!c) return false;
  const table = c.$f.node(c.table), start = c.$f.start(c.table), cells: number[] = [];
  table.forEach((row, off) => row.forEach((_, coff) => cells.push(start + off + 1 + coff + 1)));
  const here = cells.findIndex(p => p === c.$f.start(c.cell));
  const next = cells[here + dir];
  if (next === undefined) return false;
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, next + state.doc.resolve(next).parent.content.size)).scrollIntoView());
  return true;
};
const inCell: Command = state => !!cellAt(state);

// ── Editor ───────────────────────────────────────────────────────────────────────────────────────────────
const insertBreak: Command = (state, dispatch) => { dispatch?.(state.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView()); return true; };

export class PaperEditor {
  readonly view: EditorView;
  /** Sprechblasen der Kommentare am Rand des Blatts (Elternelement von host) */
  private rail?: CommentRail;
  constructor(host: HTMLElement, private ctx: EditorContext) {
    this.view = new EditorView(host, {
      state: this.create(''),
      nodeViews: {
        raw: (n, v, g) => new RawView(n, v, g, ctx),
        math: (n, v, g) => new MathView(n, v, g),
        figure: (n, v, g) => new FigureView(n, v, g, ctx),
        frontmatter: (n, v, g) => new FrontView(n, v, g, ctx),
        table: (n, v, g) => new TableView(n, v, g),
        todo: (n, v, g) => new TodoView(n, v, g, () => this.rail),
        ...Object.fromEntries(['math_inline', 'cite', 'ref', 'footnote', 'url', 'raw_inline'].map(t => [t, (n: PNode, v: EditorView, g: () => number | undefined) => new InlineView(n, v, g, ctx)])),
      },
      dispatchTransaction: (tr: Transaction) => {
        this.view.updateState(this.view.state.apply(tr));
        if (tr.docChanged) { ctx.changed(); this.rail?.soon(); }
        ctx.selection();
      },
      handleDOMEvents: {
        drop: (view, e) => this.dropFiles(view, e.dataTransfer?.files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos, e),
        paste: (view, e) => this.dropFiles(view, e.clipboardData?.files, undefined, e) || this.pastedImages(e),
      },
      // Zwischenablage (clipboard.ts): eigenes HTML verlustfrei, LaTeX als Text, Word/Browser mit Grundformatierung
      clipboardSerializer, clipboardParser, clipboardTextSerializer: slice => sliceToLatex(slice),
      clipboardTextParser: (text, $context, plain) => clipboardTextParser(text, $context, plain),
      attributes: { class: 'pp-doc', spellcheck: 'true', lang: 'de' },
    });
    if (host.parentElement) this.rail = new CommentRail(this.view, host.parentElement);
  }

  private create(text: string): EditorState {
    return EditorState.create({
      doc: schema.nodeFromJSON(parse(text)),
      plugins: [
        history(),
        alignCells,
        keymap({
          'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo,
          'Mod-b': toggleMark(M.bold), 'Mod-i': toggleMark(M.italic), 'Mod-u': toggleMark(M.underline),
          // In Tabellenzellen: Tab/Umschalt+Tab wechseln die Zelle, Enter und Umschalt+Enter tun nichts (\\ trennt Zeilen)
          'Enter': (s, d) => inCell(s) || splitListItem(N.item)(s, d), 'Tab': (s, d) => (inCell(s) ? moveCell(1)(s, d) || true : sinkListItem(N.item)(s, d)),
          'Shift-Tab': (s, d) => (inCell(s) ? moveCell(-1)(s, d) || true : liftListItem(N.item)(s, d)),
          'Shift-Enter': (s, d) => inCell(s) || insertBreak(s, d),
          // Kommentar anlegen. Nie Strg+Alt+Zeichen: unter Windows ist das AltGr (AltGr+M = µ), test/shortcuts.test.ts
          'Mod-Shift-x': () => { this.ctx.comment?.(); return true; },
          // Im PDF zeigen (Strg+Umschalt+F, wie im Quelltext)
          'Mod-Shift-f': () => { this.ctx.showInPdf?.(); return true; },
          'Mod-0': setBlockType(N.paragraph), 'Mod-1': setBlockType(N.heading, { level: 1 }), 'Mod-2': setBlockType(N.heading, { level: 2 }), 'Mod-3': setBlockType(N.heading, { level: 3 }),
        }),
        keymap(baseKeymap),
      ],
    });
  }

  private dropFiles(view: EditorView, files: FileList | undefined, pos: number | undefined, e: Event): boolean {
    const images = [...files ?? []].filter(f => /^image\/|application\/pdf/.test(f.type) || /\.(pdf|png|jpe?g|svg)$/i.test(f.name));
    if (!images.length) return false;
    e.preventDefault();
    void this.ctx.importImages(images).then(paths => {
      if (pos !== undefined) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
      for (const p of paths) this.insertFigure(p);
    });
    return true;
  }

  /** Bilder als data:-Adressen im eingefügten HTML (Word, Browser): Text fügt ProseMirror ein, die Bilder kommen nach bilder/ */
  private pastedImages(e: ClipboardEvent): boolean {
    const images = htmlImages(e.clipboardData?.getData('text/html') ?? '');
    if (images.length) setTimeout(() => void this.ctx.importImages(images).then(paths => { for (const p of paths) this.insertFigure(p); }));
    return false;
  }

  /** Text laden (neuer Zustand, ohne Rückgängig-Verlauf) */
  load(text: string) { this.view.updateState(this.create(text)); this.rail?.soon(); }
  /** Gemerkten Zustand wieder zeigen (mit Verlauf) */
  restore(state: EditorState) { this.view.updateState(state); this.rail?.soon(); }
  get state() { return this.view.state; }
  /** LaTeX-Text und Zeilen der Blöcke */
  serialize() { return serialize(this.view.state.doc.toJSON()); }

  // ── Befehle (Reiter „Formatierung“) ──
  /** Erst fokussieren: sonst setzt der Fokuswechsel die Auswahl neu und vergisst gemerkte Auszeichnungen (Fett vor dem Tippen) */
  run(cmd: Command) { this.view.focus(); cmd(this.view.state, this.view.dispatch); }
  can(cmd: Command) { return cmd(this.view.state); }
  markActive(name: keyof typeof M | string): boolean {
    const t: MarkType = M[name], { from, $from, to, empty } = this.view.state.selection;
    return empty ? !!t.isInSet(this.view.state.storedMarks ?? $from.marks()) : this.view.state.doc.rangeHasMark(from, to, t);
  }
  /** Art des Blocks an der Auswahl: paragraph, heading:2, … */
  blockKind(): string {
    const p = this.view.state.selection.$from.parent;
    return p.type === N.heading ? `heading:${p.attrs.level}` : p.type.name;
  }
  inList(kind?: string): boolean {
    const $f = this.view.state.selection.$from;
    for (let d = $f.depth; d > 0; d--) if ($f.node(d).type === N.list) return !kind || $f.node(d).attrs.kind === kind;
    return false;
  }
  toggleMark(name: string) { this.run(toggleMark(M[name])); }
  setBlock(type: 'paragraph' | 'heading', level = 1) { this.run(type === 'heading' ? setBlockType(N.heading, { level }) : setBlockType(N.paragraph)); }
  /** Liste umschalten: in einer Liste derselben Art heraus, sonst hinein */
  toggleList(kind: 'itemize' | 'enumerate') {
    if (this.inList(kind)) { this.run(liftListItem(N.item)); return; }
    if (this.inList()) {
      const $f = this.view.state.selection.$from;
      for (let d = $f.depth; d > 0; d--) if ($f.node(d).type === N.list) { this.run((s, dispatch) => { dispatch?.(s.tr.setNodeMarkup($f.before(d), undefined, { ...$f.node(d).attrs, kind, src: null })); return true; }); return; }
    }
    this.run(wrapInList(N.list, { kind }));
  }
  indent() { this.run(sinkListItem(N.item)); }
  outdent() { this.run(liftListItem(N.item)); }
  canIndent() { return this.can(sinkListItem(N.item)); }
  canOutdent() { return this.can(liftListItem(N.item)); }

  private insert(node: PNode, select = true) {
    this.run((s, dispatch) => {
      const tr = s.tr.replaceSelectionWith(node);
      if (select && !node.isInline) {
        // den neuen Block auswählen: sein Quelltextfeld bekommt den Fokus
        const pos = tr.mapping.map(s.selection.from, -1);
        const at = tr.doc.resolve(Math.min(pos, tr.doc.content.size));
        const after = at.nodeAfter === node || at.nodeAfter?.type === node.type ? at.pos : at.pos - (at.nodeBefore?.nodeSize ?? 0);
        try { tr.setSelection(NodeSelection.create(tr.doc, after)); } catch { /* bleibt */ }
      }
      dispatch?.(tr.scrollIntoView());
      return true;
    });
  }
  insertMath(env = 'equation') { this.insert(N.math.create({ env, body: '' })); }
  insertRaw(text: string) { this.insert(N.raw.create({ text })); }
  insertFigure(file: string, width = '0.8\\textwidth') {
    const label = 'fig:' + file.replace(/^.*\//, '').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9-]+/g, '-').toLowerCase();
    this.insert(N.figure.create({ file, width, caption: '', label, placement: 'htbp' }));
  }
  /** Inline-Knoten an der Schreibmarke; ein Zitat direkt davor bekommt den Schlüssel dazu */
  insertCite(key: string) {
    const { $from, empty } = this.view.state.selection, before = $from.nodeBefore;
    if (empty && before?.type === N.cite) {
      const keys = String(before.attrs.keys).split(',').map(k => k.trim());
      if (!keys.includes(key)) this.run((s, d) => { d?.(s.tr.setNodeMarkup($from.pos - before.nodeSize, undefined, { ...before.attrs, keys: [...keys, key].join(',') })); return true; });
      return;
    }
    this.insert(N.cite.create({ keys: key }), false);
  }
  insertInline(type: 'ref' | 'footnote' | 'url' | 'math_inline' | 'raw_inline', attrs: Record<string, string>) { this.insert(N[type].create(attrs), false); }
  hardBreak() { if (!inCell(this.view.state)) this.run(insertBreak); }

  // ── Tabellen ──
  inTable() { return !!cellAt(this.view.state); }
  insertTable(cols = 3, rows = 3) {
    const front = this.view.state.doc.firstChild;
    const booktabs = front?.type === N.frontmatter && /\\usepackage(\[[^\]]*\])?\{[^}]*\bbooktabs\b/.test(front.attrs.src);
    this.insert(schema.nodeFromJSON(newTable(cols, rows, booktabs)), false);
  }
  /** Tabelle neu aufbauen: f bekommt die Zeilen als Listen von Zellen und liefert neue Zeilen und Attribute */
  private rebuild(f: (rows: { row: PNode; cells: PNode[] }[], c: NonNullable<ReturnType<typeof cellAt>>, attrs: Record<string, any>) => { rows: { row: PNode; cells: PNode[] }[]; attrs?: Record<string, any>; at?: [number, number] } | null) {
    this.run((s, dispatch) => {
      const c = cellAt(s);
      if (!c) return false;
      const table = c.$f.node(c.table), pos = c.$f.before(c.table), rows: { row: PNode; cells: PNode[] }[] = [];
      table.forEach(row => { const cells: PNode[] = []; row.forEach(x => cells.push(x)); rows.push({ row, cells }); });
      const r = f(rows, c, { ...table.attrs });
      if (!r || !r.rows.length) return false;
      const node = N.table.create(r.attrs ?? table.attrs, r.rows.map(x => x.row.type.create(x.row.attrs, x.cells)));
      const tr = s.tr.replaceWith(pos, pos + table.nodeSize, node);
      // Schreibmarke in die Zielzelle (Zeile, Spalte), sonst in die bisherige, soweit noch vorhanden
      const [ri, ci] = r.at ?? [Math.min(c.rowIndex, r.rows.length - 1), Math.min(c.col, r.rows[0].cells.length - 1)];
      let p = pos + 1;
      for (let k = 0; k < ri; k++) p += node.child(k).nodeSize;
      p += 1;
      for (let k = 0; k < ci; k++) p += node.child(ri).child(k).nodeSize;
      p += 1;
      tr.setSelection(TextSelection.create(tr.doc, p + node.child(ri).child(ci).content.size));
      dispatch?.(tr.scrollIntoView());
      return true;
    });
  }
  addRow() {
    this.rebuild((rows, c) => {
      const cur = rows[c.rowIndex].row, last = cur.attrs.br === false;
      const fresh = { row: N.table_row.create({ rules: [], space: cur.attrs.space, br: !last }), cells: rows[c.rowIndex].cells.map(() => N.table_cell.create()) };
      if (last) rows[c.rowIndex] = { ...rows[c.rowIndex], row: cur.type.create({ ...cur.attrs, br: true }) };
      rows.splice(c.rowIndex + 1, 0, fresh);
      return { rows, at: [c.rowIndex + 1, 0] };
    });
  }
  deleteRow() {
    this.rebuild((rows, c) => {
      if (rows.length < 2) return null;
      const [gone] = rows.splice(c.rowIndex, 1), next = rows[c.rowIndex];
      // Linien über der gelöschten Zeile gehen auf die nächste über (z. B. \midrule unter dem Kopf)
      if (next && gone.row.attrs.rules.length) next.row = next.row.type.create({ ...next.row.attrs, rules: [...gone.row.attrs.rules, ...next.row.attrs.rules] });
      if (!next && gone.row.attrs.br === false) { const p = rows[rows.length - 1]; p.row = p.row.type.create({ ...p.row.attrs, br: false }); }
      return { rows };
    });
  }
  addColumn() {
    this.rebuild((rows, c, attrs) => {
      for (const r of rows) r.cells.splice(c.col + 1, 0, N.table_cell.create());
      return { rows, attrs: { ...attrs, spec: specInsert(attrs.spec, c.col + 1) }, at: [c.rowIndex, c.col + 1] };
    });
  }
  deleteColumn() {
    this.rebuild((rows, c, attrs) => {
      if (rows[0].cells.length < 2) return null;
      for (const r of rows) r.cells.splice(c.col, 1);
      return { rows, attrs: { ...attrs, spec: specRemove(attrs.spec, c.col) } };
    });
  }
  deleteTable() {
    this.run((s, dispatch) => {
      const c = cellAt(s);
      if (!c) return false;
      const pos = c.$f.before(c.table);
      dispatch?.(s.tr.delete(pos, pos + c.$f.node(c.table).nodeSize).scrollIntoView());
      return true;
    });
  }

  // ── Kommentare (todonotes, paper/todo.ts) ──
  /** Alle Kommentare mit Lage, Optionen und Text */
  todos() { return todosOf(this.view.state.doc).map(t => ({ pos: t.pos, opts: t.node.attrs.opts as string | null, text: t.node.attrs.text as string, ...todoInfo(t.node.attrs.opts) })); }
  /** Präambel (Quelltext bis \begin{document}), '' ohne */
  get preamble(): string { const f = this.view.state.doc.firstChild; return f?.type === N.frontmatter ? f.attrs.src : ''; }
  /** Präambel ändern (ein Schritt, rückgängig zu machen) */
  editPreamble(f: (src: string) => string) {
    const front = this.view.state.doc.firstChild;
    if (front?.type !== N.frontmatter) return false;
    const src = f(front.attrs.src);
    if (src !== front.attrs.src) this.view.dispatch(this.view.state.tr.setNodeMarkup(0, undefined, { ...front.attrs, src }));
    return true;
  }
  /** Kommentar hinter der Auswahl anlegen (ein Schritt mit der Präambel); öffnet seine Sprechblase. false: hier geht keiner */
  addTodo(opts: string | null, preamble?: (src: string) => string): boolean {
    const s = this.view.state, $to = s.selection.$to;
    if (!$to.parent.inlineContent) return false;
    const tr = s.tr.insert($to.pos, N.todo.create({ opts, text: '' }));
    const front = tr.doc.firstChild;
    if (preamble && front?.type === N.frontmatter) { const src = preamble(front.attrs.src); if (src !== front.attrs.src) tr.setNodeMarkup(0, undefined, { ...front.attrs, src }); }
    const pos = tr.mapping.map($to.pos, -1);
    this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
    this.rail?.focusAt(pos);
    return true;
  }
  /** Zum Kommentar an pos springen und ihn bearbeiten */
  showTodo(pos: number) { this.rail?.focusAt(pos); }

  /** Alle Labels des Dokuments (Querverweise) mit Art */
  labels(): { key: string; what: string }[] {
    const out: { key: string; what: string }[] = [];
    const scan = (s: string, what: string) => { for (const m of s.matchAll(/\\label\{([^}]+)\}/g)) out.push({ key: m[1], what }); };
    this.view.state.doc.descendants(n => {
      if (n.type === N.heading && n.attrs.label) out.push({ key: n.attrs.label, what: `Abschnitt „${n.textContent}“` });
      else if (n.type === N.figure && n.attrs.label) out.push({ key: n.attrs.label, what: `Bild ${n.attrs.file}` });
      else if (n.type === N.table && n.attrs.label) out.push({ key: n.attrs.label, what: 'Tabelle' });
      else if (n.type === N.math) scan(n.attrs.body, 'Formel');
      else if (n.type === N.raw) scan(n.attrs.text, 'LaTeX-Block');
      return n.type !== N.raw;
    });
    return out;
  }

  /** Index des obersten Blocks an der Schreibmarke */
  currentBlock() { return this.view.state.selection.$from.index(0); }

  /** Block k (Reihenfolge wie serialize().lines) auswählen und hinscrollen */
  showBlock(k: number) {
    const doc = this.view.state.doc;
    if (k < 0 || k >= doc.childCount) return;
    let pos = 0;
    for (let i = 0; i < k; i++) pos += doc.child(i).nodeSize;
    const n = doc.child(k);
    const sel = n.isAtom ? NodeSelection.create(doc, pos) : TextSelection.near(doc.resolve(pos + 1));
    this.view.dispatch(this.view.state.tr.setSelection(sel).scrollIntoView());
    const dom = this.view.nodeDOM(pos) as HTMLElement | null;
    dom?.scrollIntoView?.({ block: 'center' });
    dom?.classList?.add('pp-flash');
    setTimeout(() => dom?.classList?.remove('pp-flash'), 1600);
    this.view.focus();
  }

  /** Inhalt ohne Präambel und Schluss leer? (für die Prüfung) */
  get isEmpty() { return this.view.state.doc.textContent.trim() === ''; }
  /** Werte aus werte.tex geändert: Marken und Formeln neu zeichnen */
  setValues(values: Map<string, { tex: string }>) {
    mathMacros = { '\\ensuremath': '#1', ...Object.fromEntries([...values].map(([k, v]) => [`\\${k}`, v.tex])) };
    for (const v of valueViews) if (this.view.dom.contains(v.dom)) v.redraw();
  }
  /** Vorschaubilder neu laden (geänderte Dateien) */
  refreshImages() { for (const f of imageViews) if (this.view.dom.contains(f.dom)) f.reload(); }
  destroy() { this.rail?.destroy(); this.view.destroy(); }
}

