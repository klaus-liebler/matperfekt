// Kommentare in „Bearbeiten“: Sprechblasen am rechten Rand neben ihrer Textstelle (wie Kommentare in Word oder Overleaf).
// Jeder Kommentar ist ein \todo-Knoten im Text (schema.ts, paper/todo.ts); die Blase zeigt Autor, Datum und Text, lässt den Text
// bearbeiten, erledigt abhaken und löschen. Alles geht als Transaktion durch ProseMirror (Strg+Z macht es rückgängig).
import type { Node as PNode } from 'prosemirror-model';
import { Selection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { schema } from './schema';
import { todoInfo, withInfo } from './todo';

export interface TodoAt { pos: number; node: PNode }

/** Alle Kommentare des Dokuments in Textreihenfolge */
export function todosOf(doc: PNode): TodoAt[] {
  const out: TodoAt[] = [];
  doc.descendants((node, pos) => { if (node.type === schema.nodes.todo) out.push({ pos, node }); return true; });
  return out;
}

interface Bubble { el: HTMLElement; who: HTMLElement; ta: HTMLTextAreaElement; done: HTMLInputElement; tag: HTMLElement }

export class CommentRail {
  readonly el = document.createElement('div');
  private bubbles: Bubble[] = [];
  private list: TodoAt[] = [];
  private frame = 0;
  private active = -1;
  private resize = new ResizeObserver(() => this.soon());

  constructor(private view: EditorView, private sheet: HTMLElement) {
    this.el.className = 'pp-rail';
    this.el.setAttribute('aria-label', 'Kommentare');
    sheet.append(this.el);
    this.resize.observe(view.dom);
  }

  /** Nach jeder Änderung: neu zeichnen, sobald das Layout steht */
  soon() { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.render()); }

  private set(i: number, attrs: Record<string, unknown>) {
    const t = todosOf(this.view.state.doc)[i];
    if (!t) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(t.pos, undefined, { ...t.node.attrs, ...attrs }));
  }

  private bubble(i: number): Bubble {
    const el = document.createElement('div'), head = document.createElement('div'), who = document.createElement('span');
    const label = document.createElement('label'), done = document.createElement('input'), del = document.createElement('button');
    const tag = document.createElement('span'), ta = document.createElement('textarea');
    el.className = 'pp-bubble';
    head.className = 'pp-bubble-head';
    who.className = 'pp-bubble-who';
    tag.className = 'pp-bubble-tag';
    done.type = 'checkbox';
    label.className = 'pp-bubble-done';
    label.title = 'Erledigt (im Quelltext color=green!20)';
    label.append(done, 'erledigt');
    del.className = 'pp-bubble-del';
    del.textContent = '✕';
    del.title = 'Kommentar löschen (Strg+Z holt ihn zurück)';
    ta.className = 'pp-bubble-text';
    ta.spellcheck = true;
    ta.placeholder = 'Kommentar …';
    ta.rows = 2;
    head.append(who, tag, label, del);
    el.append(head, ta);
    const size = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
    ta.addEventListener('input', () => { size(); this.set(i, { text: ta.value }); });
    ta.addEventListener('focus', () => this.mark(i));
    ta.addEventListener('keydown', e => {
      // Esc: zurück in den Text hinter den Kommentar
      if (e.key === 'Escape') { e.preventDefault(); this.backToText(i); }
    });
    done.addEventListener('change', () => { const t = todosOf(this.view.state.doc)[i]; if (t) this.set(i, { opts: withInfo(t.node.attrs.opts, { done: done.checked }) }); });
    del.addEventListener('click', () => {
      const t = todosOf(this.view.state.doc)[i];
      if (t) this.view.dispatch(this.view.state.tr.delete(t.pos, t.pos + t.node.nodeSize));
      this.view.focus();
    });
    el.addEventListener('mousedown', e => { if (e.target === el || e.target === head || e.target === who) { e.preventDefault(); this.showMarker(i); } });
    return { el, who, ta, done, tag };
  }

  /** Kommentar i hervorheben (Blase und Marke im Text) */
  private mark(i: number) {
    this.active = i;
    this.bubbles.forEach((b, k) => b.el.classList.toggle('pp-active', k === i));
    this.view.dom.querySelectorAll('.pp-todo.pp-active').forEach(e => e.classList.remove('pp-active'));
    const t = this.list[i];
    if (t) (this.view.nodeDOM(t.pos) as HTMLElement | null)?.classList.add('pp-active');
  }

  private backToText(i: number) {
    const t = todosOf(this.view.state.doc)[i];
    this.view.focus();
    if (!t) return;
    this.view.dispatch(this.view.state.tr.setSelection(selectionAfter(this.view, t.pos + t.node.nodeSize)));
  }

  private showMarker(i: number) {
    const t = this.list[i];
    if (!t) return;
    const dom = this.view.nodeDOM(t.pos) as HTMLElement | null;
    dom?.scrollIntoView?.({ block: 'center' });
    this.mark(i);
  }

  /** Blase zum Kommentar an pos zeigen und ihren Text bearbeiten */
  focusAt(pos: number) {
    this.render();
    const i = this.list.findIndex(t => t.pos === pos);
    const b = this.bubbles[i];
    if (!b) return;
    (this.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
    b.ta.focus();
    b.ta.setSelectionRange(b.ta.value.length, b.ta.value.length);
    this.mark(i);
  }

  render() {
    cancelAnimationFrame(this.frame);
    const list = this.list = todosOf(this.view.state.doc);
    this.sheet.classList.toggle('pp-has-rail', list.length > 0);
    while (this.bubbles.length < list.length) { const b = this.bubble(this.bubbles.length); this.bubbles.push(b); this.el.append(b.el); }
    while (this.bubbles.length > list.length) this.bubbles.pop()!.el.remove();
    // Das Blatt kann gezoomt sein (CSS zoom): Fensterkoordinaten in seine eigenen Pixel umrechnen
    const base = this.sheet.getBoundingClientRect().top, zoom = this.sheet.currentCSSZoom || 1;
    let bottom = -Infinity;
    list.forEach((t, i) => {
      const b = this.bubbles[i], a = t.node.attrs, info = todoInfo(a.opts);
      b.who.textContent = `${info.author || 'ohne Autor'}${info.date ? ` · ${info.date}` : ''}`;
      b.tag.textContent = info.inline ? 'im Text' : '';
      b.done.checked = info.done;
      b.el.classList.toggle('pp-done', info.done);
      b.el.dataset.pos = String(t.pos);
      if (document.activeElement !== b.ta && b.ta.value !== a.text) { b.ta.value = a.text; b.ta.style.height = 'auto'; b.ta.style.height = `${b.ta.scrollHeight}px`; }
      const dom = this.view.nodeDOM(t.pos) as HTMLElement | null;
      const want = dom ? (dom.getBoundingClientRect().top - base) / zoom - 6 : bottom + 8;
      const y = Math.max(want, bottom + 6);
      b.el.style.top = `${y}px`;
      bottom = y + b.el.offsetHeight;
    });
    if (this.active >= list.length) this.active = -1;
  }

  destroy() { cancelAnimationFrame(this.frame); this.resize.disconnect(); this.el.remove(); this.sheet.classList.remove('pp-has-rail'); }
}

function selectionAfter(view: EditorView, pos: number) { return Selection.near(view.state.doc.resolve(Math.min(pos, view.state.doc.content.size))); }
