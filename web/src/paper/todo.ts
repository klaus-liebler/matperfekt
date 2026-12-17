// Kommentare im LaTeX-Dokument mit dem Paket todonotes (LPPL, TeX Live): \todo[Optionen]{Text} am Rand, \todo[inline]{…} im Text.
// Was MatPerfekt in die Optionen schreibt, versteht todonotes selbst; so bleiben Kommentare in Git, Overleaf und jedem
// anderen LaTeX lesbar und übersetzbar (docs/latex-editor.md, Abschnitt „Kommentare“):
//   author={Name, TT.MM.JJJJ}   Autor und (optional) Datum; todonotes setzt beides als erste Zeile in die Notiz
//   color=green!20              erledigt (diese Farbe ist dafür reserviert); ohne sie ist der Kommentar offen
//   inline                      im Text statt am Rand
// Weitere Optionen (size, noline, eigene Farben …) bleiben unverändert stehen.
import { groupEnd } from './latex-io';

/** Farbe für „erledigt“ */
export const DONE_COLOR = 'green!20';

export interface TodoInfo { author: string; date: string; done: boolean; inline: boolean }

/** Optionen an Kommas der obersten Ebene trennen */
export function splitOptions(opts: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const c of opts) {
    if (c === '{') depth++;
    else if (c === '}') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim() || out.length) out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

const keyOf = (o: string) => o.split('=')[0].trim();
const valueOf = (o: string) => { const i = o.indexOf('='); if (i < 0) return ''; const v = o.slice(i + 1).trim(); return /^\{.*\}$/.test(v) ? v.slice(1, -1) : v; };

/** Autor, Datum, erledigt, inline aus den Optionen */
export function todoInfo(opts: string | null | undefined): TodoInfo {
  const list = splitOptions(opts ?? '');
  const author = valueOf(list.find(o => keyOf(o) === 'author') ?? '');
  const m = /^(.*?),\s*(\d{1,2}\.\d{1,2}\.\d{4})$/.exec(author);
  return {
    author: m ? m[1].trim() : author,
    date: m ? m[2] : '',
    done: list.some(o => keyOf(o) === 'color' && valueOf(o).replace(/\s/g, '') === DONE_COLOR),
    inline: list.some(o => keyOf(o) === 'inline' && !/=\s*false$/.test(o)),
  };
}

/** Optionen mit geändertem Autor/Datum/Status; alles andere bleibt in seiner Reihenfolge stehen */
export function withInfo(opts: string | null | undefined, change: Partial<TodoInfo>): string | null {
  const now = todoInfo(opts), want = { ...now, ...change };
  let list = splitOptions(opts ?? '');
  if (change.author !== undefined || change.date !== undefined) {
    const v = want.author ? `author={${want.author}${want.date ? `, ${want.date}` : ''}}` : '';
    const i = list.findIndex(o => keyOf(o) === 'author');
    if (i >= 0) { if (v) list[i] = v; else list.splice(i, 1); } else if (v) list.unshift(v);
  }
  if (change.done !== undefined && want.done !== now.done) {
    if (want.done) list = [...list.filter(o => keyOf(o) !== 'color'), `color=${DONE_COLOR}`];
    else list = list.filter(o => !(keyOf(o) === 'color' && valueOf(o).replace(/\s/g, '') === DONE_COLOR));
  }
  if (change.inline !== undefined && want.inline !== now.inline) {
    list = want.inline ? ['inline', ...list] : list.filter(o => keyOf(o) !== 'inline');
  }
  return list.length ? list.join(',') : null;
}

/** \todo als LaTeX */
export const todoTex = (opts: string | null | undefined, text: string) => `\\todo${opts ? `[${opts}]` : ''}{${text}}`;

/** Heutiges Datum TT.MM.JJJJ */
export function today(d = new Date()): string {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

export interface TodoHit extends TodoInfo { from: number; to: number; opts: string | null; text: string; line: number }

/** Alle \todo im Text (nicht in Kommentarzeilen, nicht in der Präambel), mit Lage */
export function findTodos(tex: string): TodoHit[] {
  const out: TodoHit[] = [];
  const body = tex.indexOf('\\begin{document}');
  const re = /\\todo(?![a-zA-Z@])/g;
  re.lastIndex = Math.max(0, body);
  for (let m; (m = re.exec(tex));) {
    const ls = tex.lastIndexOf('\n', m.index) + 1;
    if (/(^|[^\\])%/.test(tex.slice(ls, m.index))) continue;
    let j = m.index + m[0].length, opts: string | null = null;
    while (tex[j] === ' ') j++;
    if (tex[j] === '[') { const e = groupEnd(tex, j, '[', ']'); if (e < 0) continue; opts = tex.slice(j + 1, e - 1); j = e; }
    while (tex[j] === ' ') j++;
    if (tex[j] !== '{') continue;
    const e = groupEnd(tex, j);
    if (e < 0) continue;
    out.push({ ...todoInfo(opts), from: m.index, to: e, opts, text: tex.slice(j + 1, e - 1), line: tex.slice(0, m.index).split('\n').length });
    re.lastIndex = e;
  }
  return out;
}

// ── Paket in der Präambel ──
const PKG = /\\usepackage\s*(\[([^\]]*)\])?\s*\{todonotes\}/;

/** Lädt die Präambel todonotes? disabled: mit Option disable (Kommentare nicht im PDF) */
export function todoPackage(preamble: string): { loaded: boolean; disabled: boolean } {
  const m = uncommented(preamble).match(PKG);
  return { loaded: !!m, disabled: !!m && splitOptions(m[2] ?? '').includes('disable') };
}

/** Zeilen, die MatPerfekt beim ersten Kommentar vor \begin{document} setzt. marginWidth: Breite der Randnotizen
 *  (AALE: 20 mm Rand, Vorgabe von article 65 pt ragt über das Blatt hinaus; Profil todoMargin) */
export function todoPreamble(marginWidth?: string): string {
  return `\\usepackage[textsize=tiny]{todonotes}% Kommentare (MatPerfekt); [disable,textsize=tiny]: nicht im PDF\n`
    + (marginWidth ? `\\setlength{\\marginparwidth}{${marginWidth}}\\setlength{\\marginparsep}{2mm}% Randnotizen im schmalen Rand der Vorlage\n` : '');
}

/** todonotes in der Präambel ergänzen (vor \begin{document} oder ans Ende), falls es fehlt */
export function ensureTodoPackage(preamble: string, marginWidth?: string): string {
  if (todoPackage(preamble).loaded) return preamble;
  const at = preamble.indexOf('\\begin{document}');
  const add = todoPreamble(marginWidth);
  if (at < 0) return preamble + (preamble.endsWith('\n') || !preamble ? '' : '\n') + add;
  const ls = preamble.lastIndexOf('\n', at - 1) + 1; // Zeilenanfang vor \begin{document}
  return preamble.slice(0, ls) + add + preamble.slice(ls);
}

/** Option disable setzen oder entfernen (Kommentare im PDF zeigen/verbergen); undefined, wenn todonotes nicht geladen ist */
export function setTodoDisabled(preamble: string, disabled: boolean): string | undefined {
  const clean = uncommented(preamble), m = PKG.exec(clean);
  if (!m) return undefined;
  let list = splitOptions(m[2] ?? '').filter(o => o !== 'disable');
  if (disabled) list = ['disable', ...list];
  const rep = `\\usepackage${list.length ? `[${list.join(',')}]` : ''}{todonotes}`;
  return preamble.slice(0, m.index) + rep + preamble.slice(m.index! + m[0].length);
}

/** Endfassung: alle \todo, \listoftodos und \missingfigure-freie todonotes-Zeilen entfernen.
 *  Ein \todo allein in seiner Zeile nimmt die Zeile mit; danach ist todonotes überflüssig und fliegt samt Randeinstellung raus. */
export function stripTodos(tex: string): string {
  let out = tex;
  for (const t of findTodos(tex).reverse()) {
    const ls = out.lastIndexOf('\n', t.from - 1) + 1, le = out.indexOf('\n', t.to);
    const alone = !out.slice(ls, t.from).trim() && !out.slice(t.to, le < 0 ? undefined : le).trim();
    if (alone) out = out.slice(0, ls) + out.slice(le < 0 ? out.length : le + 1);
    else {
      // Leerzeichen davor mitnehmen, wenn danach eines oder ein Satzzeichen folgt
      let from = t.from;
      if (/[ \t]$/.test(out.slice(0, from)) && /^([ \t]|[.,;:!?)]|$)/.test(out.slice(t.to))) from--;
      out = out.slice(0, from) + out.slice(t.to);
    }
  }
  out = out.replace(/^[ \t]*\\listoftodos(\[[^\]]*\])?[ \t]*\n/gm, '');
  if (!/\\missingfigure\b/.test(out)) {
    out = out.replace(/^[ \t]*\\usepackage\s*(\[[^\]]*\])?\s*\{todonotes\}[^\n]*\n/m, '')
      .replace(/^[ \t]*\\setlength\{\\marginparwidth\}[^\n]*Randnotizen im schmalen Rand der Vorlage\n/m, '');
  }
  return out;
}

/** Text ohne Kommentare (gleiche Länge) */
function uncommented(s: string): string {
  return s.replace(/(^|[^\\])%[^\n]*/g, (m, a: string) => a + ' '.repeat(m.length - a.length));
}
