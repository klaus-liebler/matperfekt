// Kurze LaTeX-Texte im LaTeX-Editor (Unterschriften, Legende, Titelei): gesetzt anzeigen (\, als schmales Leerzeichen, Formeln mit
// KaTeX), beim Klick als LaTeX-Text bearbeiten. Der Quelltext bleibt, wie er ist (Klaus, 30.12.2026).
import katex from 'katex';
import { glyphOf } from './glyphs';
import { parseInline } from './latex-io';

/** Werte aus werte.tex als KaTeX-Makros (\Kp in Formeln zeigt den Wert); setzt PaperEditor.setValues */
let mathMacros: Record<string, string> = {};
export function setMathMacros(m: Record<string, string>) { mathMacros = m; }

export function renderMath(el: HTMLElement, tex: string, display: boolean, env = 'equation') {
  const body = tex.replace(/\\label\{[^}]*\}/g, '').replace(/\\(nonumber|notag)\b/g, '');
  const multi = /^(align|gather|multline|eqnarray|flalign)/.test(env);
  const src = multi ? `\\begin{${env.startsWith('gather') ? 'gathered' : 'aligned'}}${body}\\end{${env.startsWith('gather') ? 'gathered' : 'aligned'}}` : body;
  try { katex.render(src, el, { displayMode: display, throwOnError: true, strict: 'ignore', macros: { ...mathMacros } }); el.classList.remove('pp-math-error'); }
  catch (e) { el.textContent = tex || ' '; el.classList.add('pp-math-error'); el.title = (e as Error).message; }
}

/** Kurzen LaTeX-Text (Unterschrift, Legende) nur zum Lesen darstellen */
export function renderTex(el: HTMLElement, tex: string) {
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

const fields = new WeakMap<Element, TexField>();
/** Gesetzte Texte unter root neu zeichnen (Werte aus werte.tex geändert) */
export function redrawTexFields(root: ParentNode) { for (const e of root.querySelectorAll('.pp-tex')) fields.get(e)?.redraw(); }

/** Feld für einen kurzen LaTeX-Text: zeigt ihn gesetzt und mit Umbruch, Klick oder Tab öffnet den LaTeX-Text; Eingabe, Esc oder Verlassen schließt */
export class TexField {
  readonly dom = document.createElement('div');
  readonly area = document.createElement('textarea');
  private out = document.createElement('div');
  constructor(title: string, private empty: string, onInput: (v: string) => void) {
    this.dom.className = 'pp-tex';
    this.out.className = 'pp-tex-out';
    this.out.tabIndex = 0;
    this.out.title = `${title} – Klick: bearbeiten`;
    this.area.title = title;
    this.area.rows = 1;
    this.out.addEventListener('mousedown', e => { e.preventDefault(); this.edit(); });
    this.out.addEventListener('focus', () => this.edit());
    this.area.addEventListener('input', () => {
      // Leerzeile (Einfügen aus der Zwischenablage) wäre ein Absatz, den \caption und \title nicht vertragen
      if (/\n[ \t]*\n/.test(this.area.value)) this.area.value = this.area.value.replace(/\n\s*\n/g, '\n');
      this.size();
      onInput(this.area.value);
    });
    this.area.addEventListener('keydown', e => { if ((e.key === 'Enter' && !e.isComposing) || e.key === 'Escape') { e.preventDefault(); this.area.blur(); } });
    this.area.addEventListener('blur', () => { this.dom.classList.remove('pp-editing'); this.redraw(); });
    this.dom.append(this.out, this.area);
    fields.set(this.dom, this);
    this.redraw();
  }
  get value() { return this.area.value; }
  /** Neuer Text aus dem Dokument; nicht, während jemand darin schreibt */
  set value(v: string) {
    if (document.activeElement === this.area || this.area.value === v) return;
    this.area.value = v;
    this.redraw();
  }
  set disabled(d: boolean) { this.area.disabled = d; this.out.tabIndex = d ? -1 : 0; }
  redraw() {
    const v = this.area.value.trim();
    this.out.classList.toggle('pp-tex-empty', !v);
    if (v) renderTex(this.out, v); else this.out.textContent = this.empty;
  }
  private edit() {
    if (this.area.disabled) return;
    this.dom.classList.add('pp-editing');
    this.size();
    this.area.focus();
  }
  private size() { this.area.style.height = 'auto'; this.area.style.height = `${this.area.scrollHeight}px`; }
}
