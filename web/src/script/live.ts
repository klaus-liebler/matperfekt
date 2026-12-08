// Live-Skripte: Skript als Dokument. Abschnitte (//%%) mit Text aus Kommentaren, Code, Ausgabe und Diagrammen.
// Reine Funktionen, damit Live-Ansicht und Publish dasselbe HTML zeigen.
import type { Figure } from './host';
import { SvgContext } from '../ui/svg-context';
import { richBox } from '../ui/mathtext';
import { sectionsOf } from './sections';

export interface LivePrint { line: number; text: string; kind: string }
export interface LiveCell {
  /** Überschrift hinter //%% (leer: erster Abschnitt ohne Überschrift) */
  heading: string;
  /** Text aus den führenden Kommentarzeilen (Markdown-Light) */
  text: string;
  code: string;
  /** Zeilen des Abschnitts, 0-basiert, einschließlich */
  from: number; to: number;
  prints: LivePrint[];
  figures: Figure[];
  error?: string;
}

/** Teilt das Skript in Abschnitte und ordnet Ausgaben, Diagramme und Fehler nach Zeile zu. */
export function liveCells(source: string, run?: { prints: LivePrint[]; figures: Figure[]; error?: string; errorLine: number }): LiveCell[] {
  const lines = source.split(/\r?\n/);
  const cells = sectionsOf(lines).map(s => {
    const from = s.start - 1, to = s.end - 1, heading = /^\s*\/\/\s?%%\s*(.*)$/.exec(lines[from])?.[1];
    let i = heading === undefined ? from : from + 1;
    const text: string[] = [];
    for (; i <= to && /^\s*(\/\/.*)?$/.test(lines[i]); i++) {
      const m = /^\s*\/\/ ?(.*)$/.exec(lines[i]);
      if (m) text.push(m[1]); else if (text.length) text.push('');
    }
    const code = lines.slice(i, to + 1).join('\n').replace(/^\s*\n|\s+$/g, '');
    return { heading: heading?.trim() ?? '', text: text.join('\n').trim(), code, from, to, prints: [] as LivePrint[], figures: [] as Figure[] } as LiveCell;
  });
  if (!run) return cells;
  // Ohne Zeile (z. B. aus einem Callback) landet etwas im letzten Abschnitt, der schon lief
  let last = cells[0];
  const at = (line: number) => (line < 0 ? last : (last = cells.find(c => line >= c.from && line <= c.to) ?? last));
  for (const p of run.prints) at(p.line).prints.push(p);
  last = cells[0];
  for (const f of run.figures) at(f.line ?? -1).figures.push(f);
  if (run.error) at(run.errorLine).error = run.error;
  return cells;
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Formel als eingebettetes SVG; display: eigene Zeile, größer */
export function formulaSvg(tex: string, display = false): string {
  const g = new SvgContext(), size = display ? 18 : 15;
  g.font = `${size}px serif`;
  // Im Browser echte Textbreiten (SvgContext schätzt nur)
  const real = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1).getContext('2d') : null;
  if (real) g.measureText = (s: string) => { real.font = g.font; return real.measureText(s); };
  const b = richBox(g, `$${tex}$`, 'latex'), pad = 2, w = Math.ceil(b.w + 2 * pad), h = Math.ceil(b.a + b.d + 2 * pad);
  b.draw(g, pad, pad + b.a);
  const svg = g.toString(w, h, '').replace('<svg ', `<svg class="mp-formula${display ? ' display' : ''}" role="img" aria-label="${esc(tex)}" ` +
    `style="vertical-align: ${(-(b.d + pad)).toFixed(1)}px" `);
  return display ? `<div class="mp-display">${svg.trim()}</div>` : svg.trim();
}

/** Inline: **fett**, *kursiv*, `Code`, $Formel$ */
function inline(s: string): string {
  const out: string[] = [];
  const re = /\$([^$]+)\$|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let pos = 0;
  for (let m; (m = re.exec(s)); pos = re.lastIndex) {
    out.push(esc(s.slice(pos, m.index)));
    out.push(m[1] !== undefined ? formulaSvg(m[1]) : m[2] !== undefined ? `<code>${esc(m[2])}</code>`
      : m[3] !== undefined ? `<strong>${inline(m[3])}</strong>` : `<em>${inline(m[4])}</em>`);
  }
  return out.join('') + esc(s.slice(pos));
}

/** Markdown-Light: Absätze, Listen mit "- ", Überschriften "#", Formeln $…$ und $$…$$ (eigene Zeile) */
export function markdown(text: string): string {
  const html: string[] = [], para: string[] = [], items: string[] = [];
  const flush = () => {
    if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`);
    if (items.length) html.push(`<ul>${items.map(i => `<li>${inline(i)}</li>`).join('')}</ul>`);
    para.length = 0; items.length = 0;
  };
  for (const raw of text.split('\n')) {
    const l = raw.trim(), display = /^\$\$(.+)\$\$$/.exec(l), item = /^[-*] (.*)$/.exec(l), h = /^(#{1,3}) (.*)$/.exec(l);
    if (!l) flush();
    else if (display) { flush(); html.push(formulaSvg(display[1], true)); }
    else if (h) { flush(); html.push(`<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`); }
    else if (item) { if (para.length) flush(); items.push(item[1]); }
    else if (items.length) items[items.length - 1] += ' ' + l;
    else para.push(l);
  }
  flush();
  return html.join('\n');
}

const CHECK: Record<string, string> = { '✓': 'ok', '✗': 'fail', '☑': 'sum' };

/** HTML der Abschnitte; fig: Diagramm als SVG (in Tests austauschbar), code: Quelltext als HTML (eingefärbt: highlightCs) */
export function cellsHtml(cells: LiveCell[], fig: (f: Figure) => string, code: (src: string) => string = esc): string {
  return cells.map(c => {
    // Prüfungen (Check …, Grader.cs) als eigene Zeilen, übrige Ausgaben als Block
    const out: string[] = [], text: string[] = [];
    const flush = () => { if (text.length) out.push(`<pre class="out">${esc(text.join('\n'))}</pre>\n`); text.length = 0; };
    for (const p of c.prints.filter(p => p.kind !== 'info')) {
      const mark = CHECK[p.text[0]];
      if (mark) { flush(); out.push(`<div class="mp-check ${mark}">${esc(p.text)}</div>\n`); } else text.push(p.text);
    }
    flush();
    return `<section class="mp-cell">\n${c.heading ? `<h2>${inline(c.heading)}</h2>\n` : ''}${c.text ? markdown(c.text) + '\n' : ''}` +
      `${c.code ? `<pre class="code">${code(c.code)}</pre>\n` : ''}${out.join('')}` +
      `${c.figures.map(f => `<figure>${fig(f)}</figure>\n`).join('')}${c.error ? `<pre class="err">${esc(c.error)}</pre>\n` : ''}</section>`;
  }).join('\n');
}

/** Gemeinsame Gestaltung für Live-Ansicht und Bericht */
export const LIVE_CSS = `
.mp-cell { margin: 0 0 18px; }
.mp-cell h2 { font-size: 1.25em; margin: 18px 0 6px; border-bottom: 1px solid #e2e8f0; }
.mp-cell pre { padding: 8px 12px; overflow: auto; font: 13px/1.45 ui-monospace, Consolas, monospace; border: 1px solid #e2e8f0; border-radius: 6px; margin: 6px 0; }
.mp-cell pre.code { background: #f8fafc; }
.mp-cell pre.out { background: #fff; border-left: 3px solid #94a3b8; }
.mp-cell pre.err { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
.mp-cell figure { margin: 10px 0; } .mp-cell figure svg { max-width: 100%; height: auto; }
.mp-check { font: 13px/1.45 ui-monospace, Consolas, monospace; padding: 2px 10px; margin: 2px 0; border-radius: 4px; }
.mp-check.ok { background: #f0fdf4; color: #166534; } .mp-check.fail { background: #fef2f2; color: #b91c1c; }
.mp-check.sum { background: #eff6ff; color: #1e3a8a; font-weight: 600; }
.mp-display { text-align: center; margin: 8px 0; }
.mp-formula { display: inline-block; }
@media print { .mp-cell { break-inside: avoid-page; } .mp-cell figure { break-inside: avoid; } }
`;
