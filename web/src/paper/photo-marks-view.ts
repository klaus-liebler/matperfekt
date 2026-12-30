// Grafischer Editor für Ziffern über einem Foto (photo-marks.ts): Foto mit Ziffern und Pfeilen wie im PDF, Ziffer und Pfeilspitze
// mit der Maus oder den Pfeiltasten versetzen. Jede Änderung ist ein neuer Text des LaTeX-Blocks (ein Rückgängig-Schritt je Zug).
import { addMark, coords, markMacro, movePart, parsePhoto, removeMark, setField, setNote, setNumber, type PhotoField, type PhotoFigure, type Point } from './photo-marks';
import { TexField } from './tex-field';

/** Textbreite in mm (aale.sty): bestimmt nur, wie groß Ziffern und Pfeile in der Voransicht gegen das Foto sind */
const TEXT_WIDTH = 170;
const MM: Record<string, number> = { cm: 10, mm: 1, pt: 0.3515, in: 25.4 };
/** Anteil der Textbreite aus der Breitenangabe (0.8\textwidth, 12cm …); undefined: unbekannt */
export function widthShareOf(width: string): number | undefined {
  const rel = /^(\d*\.?\d*)\\(textwidth|linewidth|columnwidth)$/.exec(width.trim());
  if (rel) return Math.min(1, rel[1] ? Number(rel[1]) : 1) || undefined;
  const abs = /^(\d*\.?\d+)\s*(cm|mm|pt|in)$/.exec(width.trim());
  return abs ? Math.min(1, Number(abs[1]) * MM[abs[2]] / TEXT_WIDTH) || undefined : undefined;
}

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, ...children: (Node | string)[]) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...children);
  return e;
}
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export interface PhotoHost {
  text(): string;
  change(text: string): void;
  image(file: string): Promise<string | undefined>;
  preamble(): string;
  /** Quelltext des Blocks auf- und zuklappen */
  toggleCode(): void;
}

export class PhotoPanel {
  readonly dom = document.createElement('div');
  private stage = document.createElement('div');
  private img = document.createElement('img');
  private svg = svgEl('svg', { class: 'pp-photo-svg', tabindex: 0, role: 'application', 'aria-label': 'Ziffern über dem Foto' });
  private bar = document.createElement('div');
  private num = document.createElement('input');
  private note = document.createElement('input');
  private where = document.createElement('span');
  private info = document.createElement('div');
  private buttons: Record<'add' | 'arrow' | 'remove' | 'code', HTMLButtonElement>;
  private fields = {} as Record<PhotoField, HTMLInputElement | TexField>;
  private fig: PhotoFigure | null = null;
  private shown: string | undefined;
  private selected = -1;
  private part: 'pos' | 'target' = 'pos';
  private drag: { id: number; dx: number; dy: number; at: Point; moved: boolean } | null = null;

  constructor(private host: PhotoHost) {
    this.dom.className = 'pp-photo';
    this.stage.className = 'pp-photo-stage';
    this.img.draggable = false;
    this.img.addEventListener('load', () => this.draw());
    this.stage.append(this.img, this.svg);
    this.svg.addEventListener('pointerdown', e => this.down(e));
    this.svg.addEventListener('pointermove', e => this.move(e));
    this.svg.addEventListener('pointerup', e => this.up(e));
    this.svg.addEventListener('pointercancel', () => { this.drag = null; this.draw(); });
    this.svg.addEventListener('keydown', e => this.key(e));

    const button = (label: string, title: string, run: () => void) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.title = title;
      b.addEventListener('click', run);
      return b;
    };
    this.buttons = {
      add: button('+ Ziffer', 'Neue Ziffer mit Pfeil in der Bildmitte', () => this.add()),
      arrow: button('Pfeil', 'Pfeil der gewählten Ziffer ein- oder ausschalten', () => this.toggleArrow()),
      remove: button('Löschen', 'Gewählte Ziffer löschen (Entf)', () => this.remove()),
      code: button('LaTeX', 'Quelltext der Abbildung zeigen oder verbergen', () => this.host.toggleCode()),
    };
    this.num.className = 'pp-photo-num';
    this.num.title = 'Ziffer';
    this.num.addEventListener('input', () => this.host.change(setNumber(this.host.text(), this.selected, this.num.value)));
    this.note.className = 'pp-photo-note';
    this.note.title = 'Beschreibung (steht als Kommentar im Quelltext, nicht im PDF)';
    this.note.placeholder = 'Beschreibung';
    this.note.addEventListener('input', () => this.host.change(setNote(this.host.text(), this.selected, this.note.value)));
    this.where.className = 'pp-photo-where';
    this.info.className = 'pp-photo-info';
    this.bar.className = 'pp-photo-bar';
    this.bar.append(this.buttons.add, this.num, this.note, this.buttons.arrow, this.buttons.remove, this.where, this.buttons.code);

    const row = document.createElement('div');
    row.className = 'pp-figure-row';
    const field = (k: Exclude<PhotoField, 'caption'>, label: string, hint: string) => {
      const l = document.createElement('label'), s = document.createElement('span'), i = document.createElement('input');
      s.textContent = label; i.title = hint; i.spellcheck = false;
      i.addEventListener('input', () => this.host.change(setField(this.host.text(), k, i.value)));
      l.className = `pp-f-${k}`;
      l.append(s, i);
      this.fields[k] = i;
      return l;
    };
    const cap = document.createElement('div'), capField = new TexField('Bildunterschrift (LaTeX: $x$ für Formeln, \\cite{…} für Quellen)', '(ohne Unterschrift)',
      v => this.host.change(setField(this.host.text(), 'caption', v)));
    this.fields.caption = capField;
    cap.className = 'pp-figure-caption';
    cap.append(document.createElement('span'), capField.dom);
    row.append(field('file', 'Datei', 'Pfad relativ zum Ordner des Dokuments'), field('width', 'Breite', 'z. B. 0.8\\textwidth oder 6cm'), field('label', 'Label', 'Name für Querverweise'));
    this.dom.append(this.stage, this.bar, this.info, cap, row);
  }

  /** Text neu lesen; false, wenn er keine solche Abbildung (mehr) ist */
  refresh(): boolean {
    this.fig = parsePhoto(this.host.text());
    if (!this.fig) { this.drag = null; return false; }
    if (this.selected >= this.fig.marks.length) this.selected = -1;
    for (const [k, i] of Object.entries(this.fields) as [PhotoField, HTMLInputElement | TexField][]) {
      const f = this.fig.fields[k];
      i.disabled = !f;
      if (document.activeElement !== i) i.value = f?.value ?? '';
    }
    this.stage.style.width = `${this.share() * 100}%`;
    const file = this.fig.fields.file!.value;
    if (file !== this.shown) {
      this.shown = file;
      this.img.removeAttribute('src');
      this.img.alt = file ? `${file} (wird geladen …)` : 'keine Datei';
      void this.host.image(file).then(url => {
        if (this.shown !== file) return;
        if (url) this.img.src = url; else this.img.alt = `${file} nicht gefunden`;
      });
    }
    this.draw();
    return true;
  }
  /** Bild neu laden (Datei geändert) */
  reload() { this.shown = undefined; this.refresh(); }

  private share() { return widthShareOf(this.fig?.fields.width?.value ?? '') ?? 0.6; }
  /** Lage von Marke k, beim Ziehen die vorläufige */
  private at(k: number): { pos: Point; target: Point | null } {
    const m = this.fig!.marks[k], d = this.drag?.moved && k === this.selected ? this.drag.at : null;
    return { pos: d && this.part === 'pos' ? d : m.pos, target: d && this.part === 'target' ? d : m.target };
  }

  private draw() {
    if (!this.fig) return;
    // Zeichenfläche in mm auf dem Papier: Ziffern und Pfeile haben damit dieselbe Größe gegen das Foto wie im PDF
    const macro = markMacro(this.host.preamble()), ready = this.img.naturalWidth > 0, r = (macro?.size ?? 3.6) / 2;
    const w = this.share() * TEXT_WIDTH, h = ready ? w * this.img.naturalHeight / this.img.naturalWidth : w;
    this.svg.style.display = ready ? '' : 'none';
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const xy = (p: Point): Point => [p[0] * w, (1 - p[1]) * h];
    const lines: Node[] = [], heads: Node[] = [], discs: Node[] = [];
    this.fig.marks.forEach((m, k) => {
      const a = this.at(k), [x, y] = xy(a.pos), on = k === this.selected ? ' pp-on' : '';
      const title = () => svgEl('title', {}, `${m.num}${m.note ? ` ${m.note}` : ''}`);
      if (a.target) {
        const [tx, ty] = xy(a.target), len = Math.hypot(tx - x, ty - y) || 1, ux = (tx - x) / len, uy = (ty - y) / len;
        // Linie und Spitze: weiß hinterlegt, darauf schwarz (l Länge, b halbe Breite der Spitze in mm)
        const arrow = (cls: string, l: number, b: number) => {
          const bx = tx - ux * l, by = ty - uy * l;
          return [svgEl('line', { class: cls, x1: x, y1: y, x2: bx, y2: by }),
            svgEl('polygon', { class: cls, points: `${tx},${ty} ${bx - uy * b},${by + ux * b} ${bx + uy * b},${by - ux * b}` })];
        };
        lines.push(...arrow('pp-arrow-back', 1.6, 0.6), ...arrow('pp-arrow', 1.3, 0.45));
        heads.push(svgEl('circle', { class: `pp-target${this.part === 'target' ? on : ''}`, cx: tx, cy: ty, r: 2, 'data-k': k, 'data-part': 'target' }, title()));
      }
      discs.push(svgEl('g', { class: `pp-mark${this.part === 'pos' ? on : ''}`, 'data-k': k, 'data-part': 'pos' }, title(),
        svgEl('circle', { class: 'pp-hit', cx: x, cy: y, r: Math.max(r, 2.6) }), svgEl('circle', { class: 'pp-disc', cx: x, cy: y, r }),
        svgEl('text', { x, y, 'font-size': r * 1.35 }, m.num)));
    });
    this.svg.replaceChildren(...lines, ...discs, ...heads);

    const m = this.fig.marks[this.selected];
    for (const e of [this.num, this.note, this.buttons.arrow, this.buttons.remove]) e.disabled = !m;
    if (document.activeElement !== this.num) this.num.value = m?.num ?? '';
    if (document.activeElement !== this.note) this.note.value = m?.note ?? '';
    this.buttons.arrow.setAttribute('aria-pressed', String(!!m?.target));
    this.buttons.add.disabled = !ready || !(this.fig.marks.length || macro);
    if (m) { const a = this.at(this.selected); this.where.textContent = `Ziffer ${coords(a.pos)}${a.target ? ` · Ziel ${coords(a.target)}` : ''}`; }
    else this.where.textContent = 'Ziffer oder Pfeilspitze ziehen';
    this.info.textContent = this.fig.other ? 'Weitere TikZ-Befehle dieser Abbildung zeigt erst das PDF.' : '';
  }

  private select(k: number, part: 'pos' | 'target') {
    // Offene Eingabe gehört zur bisherigen Ziffer
    if (document.activeElement === this.num || document.activeElement === this.note) (document.activeElement as HTMLElement).blur();
    this.selected = k; this.part = part;
  }
  private toImage(e: PointerEvent): Point {
    const b = this.svg.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height];
  }
  private down(e: PointerEvent) {
    if (e.button !== 0 || !this.fig) return;
    const hit = (e.target as Element).closest<SVGElement>('[data-k]');
    e.preventDefault();
    this.select(hit ? Number(hit.dataset.k) : -1, hit?.dataset.part === 'target' ? 'target' : 'pos');
    this.svg.focus({ preventScroll: true });
    if (hit) {
      const m = this.fig.marks[this.selected], p = this.part === 'target' ? m.target! : m.pos, c = this.toImage(e);
      this.drag = { id: e.pointerId, dx: p[0] - c[0], dy: p[1] - c[1], at: p, moved: false };
      this.svg.setPointerCapture(e.pointerId);
    }
    this.draw();
  }
  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const c = this.toImage(e), at: Point = [clamp(c[0] + d.dx), clamp(c[1] + d.dy)], b = this.svg.getBoundingClientRect();
    // Ein Klick mit kleinem Wackler ist kein Zug
    if (!d.moved && Math.hypot((at[0] - d.at[0]) * b.width, (at[1] - d.at[1]) * b.height) < 3) return;
    d.at = at; d.moved = true;
    this.draw();
  }
  private up(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (d.moved) this.host.change(movePart(this.host.text(), this.selected, this.part, d.at));
    this.draw();
  }
  private key(e: KeyboardEvent) {
    const m = this.fig?.marks[this.selected];
    if (!m || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? 0.02 : 0.002;
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, Point>)[e.key];
    if (dir) {
      e.preventDefault();
      const p = this.part === 'target' && m.target ? m.target : m.pos;
      this.host.change(movePart(this.host.text(), this.selected, this.part, [clamp(p[0] + dir[0] * step), clamp(p[1] + dir[1] * step)]));
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(); }
    else if (e.key === 'Escape') { e.preventDefault(); this.select(-1, 'pos'); this.draw(); }
  }
  private add() {
    const r = addMark(this.host.text(), markMacro(this.host.preamble())?.name, [0.5, 0.5], [0.58, 0.42]);
    if (!r) return;
    this.select(r.index, 'pos');
    this.host.change(r.text);
    this.note.focus();
  }
  private remove() {
    const k = this.selected;
    this.select(-1, 'pos');
    this.host.change(removeMark(this.host.text(), k));
    this.svg.focus({ preventScroll: true });
  }
  private toggleArrow() {
    const m = this.fig?.marks[this.selected];
    if (!m) return;
    this.part = 'pos';
    const off = (v: number, d: number) => (v + d > 1 || v + d < 0 ? v - d : v + d);
    this.host.change(movePart(this.host.text(), this.selected, 'target', m.target ? null : [off(m.pos[0], 0.08), off(m.pos[1], -0.08)]));
  }
}
