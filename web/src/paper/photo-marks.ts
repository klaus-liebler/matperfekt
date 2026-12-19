// Ziffern über einem Foto: TikZ-Abbildung aus \includegraphics in einem \node und einem scope, dessen Koordinaten relativ zum
// Bild laufen ((0,0) links unten, (1,1) rechts oben), mit Markenbefehlen \name{Ziffer}{x,y}{Zielpunkt x,y}. Hier steht nur das
// Lesen und gezielte Ändern des Texts; alles Übrige (Kommentare, Einrückung, andere Befehle) bleibt zeichengenau stehen.
// Ansicht dazu: photo-marks-view.ts.
import { groupEnd } from './latex-io';

export type Point = [number, number];
/** Bereich im Text: [Anfang, Ende) */
export type Span = [number, number];

export interface PhotoMark {
  macro: string;
  num: string; numSpan: Span;
  pos: Point; posSpan: Span;
  /** Zielpunkt des Pfeils; null: Ziffer ohne Pfeil */
  target: Point | null; targetSpan: Span;
  /** ganzer Aufruf */
  span: Span;
  /** Kommentar dahinter in derselben Zeile („% Knickarmroboter“), ohne % */
  note: string;
}
export type PhotoField = 'file' | 'width' | 'caption' | 'label';
export interface PhotoFigure {
  marks: PhotoMark[];
  /** Felder der Abbildung, soweit vorhanden */
  fields: Partial<Record<PhotoField, { value: string; span: Span }>>;
  /** Inhalt des scope */
  scope: Span;
  /** Weitere TikZ-Befehle, die die Voransicht nicht zeichnet */
  other: boolean;
}

const NUM = String.raw`\s*[-+]?(?:\d+\.?\d*|\.\d+)\s*`;
const POINT = new RegExp(`^(${NUM}),(${NUM})$`);
const point = (s: string): Point | null => { const m = POINT.exec(s); return m ? [Number(m[1]), Number(m[2])] : null; };

/** Kommentare durch Leerzeichen ersetzt (gleiche Länge, Zeilenumbrüche bleiben) */
const maskComments = (s: string) => s.replace(/\\[\s\S]|%[^\n]*/g, m => (m[0] === '%' ? ' '.repeat(m.length) : m));

/** Abbildung lesen; null, wenn der Text nicht diese Form hat */
export function parsePhoto(text: string): PhotoFigure | null {
  if (!text.includes('tikzpicture') || !text.includes('\\includegraphics')) return null;
  const s = maskComments(text);
  if (s.split('\\begin{tikzpicture}').length !== 2 || s.split('\\includegraphics').length !== 2) return null;
  const node = /\\node\s*\[([^\]]*)\]\s*\(([^()]+)\)\s*(?=\{\s*\\includegraphics)/.exec(s);
  // Nur mit der linken unteren Bildecke im Ursprung sind die Koordinaten relativ zum Bild
  if (!node || !/anchor\s*=\s*south west/.test(node[1]) || !/inner sep\s*=\s*0(pt|mm|cm)?\s*(,|$)/.test(node[1])) return null;
  const name = node[2].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sc = /\\begin\{scope\}\s*\[([^\]]*)\]/g;
  sc.lastIndex = node.index;
  const open = sc.exec(s);
  if (!open || !new RegExp(String.raw`(^|,)\s*x\s*=\s*\{\s*\(\s*${name}\.south east\s*\)\s*\}`).test(open[1])
    || !new RegExp(String.raw`(^|,)\s*y\s*=\s*\{\s*\(\s*${name}\.north west\s*\)\s*\}`).test(open[1]) || /shift|scale|rotate/.test(open[1])) return null;
  const from = open.index + open[0].length, to = s.indexOf('\\end{scope}', from);
  if (to < 0) return null;

  const fields: PhotoFigure['fields'] = {};
  const field = (k: PhotoField, a: number, b: number) => { fields[k] = { value: text.slice(a, b), span: [a, b] }; };
  const g = /\\includegraphics\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/.exec(s);
  if (!g) return null;
  const gEnd = g.index + g[0].length - 1;
  field('file', gEnd - g[2].length, gEnd);
  const w = g[1] === undefined ? null : /((?:^|,)\s*width\s*=\s*)([^,]*[^,\s])/.exec(g[1]);
  if (w) { const at = g.index + g[0].indexOf('[') + 1 + w.index + w[1].length; field('width', at, at + w[2].length); }
  const c = s.indexOf('\\caption{');
  if (c >= 0) { const e = groupEnd(s, c + 8); if (e > 0) field('caption', c + 9, e - 1); }
  const l = /\\label\{([^{}]*)\}/.exec(s);
  if (l) field('label', l.index + 7, l.index + 7 + l[1].length);

  const marks: PhotoMark[] = [];
  const call = /\\([A-Za-z@]+)\s*(?=\{)/g;
  let rest = s.slice(from, to);
  call.lastIndex = from;
  for (let m; (m = call.exec(s)) && m.index < to;) {
    const args: Span[] = [];
    let i = call.lastIndex;
    while (args.length < 3) {
      while (/\s/.test(s[i] ?? '')) i++;
      const e = groupEnd(s, i);
      if (e < 0 || e > to) break;
      args.push([i + 1, e - 1]);
      i = e;
    }
    if (args.length < 3) continue;
    const pos = point(s.slice(...args[1])), third = s.slice(...args[2]), target = point(third);
    if (!pos || (!target && third.trim())) continue;
    const note = /^[ \t]*%[ \t]*([^\n]*)/.exec(text.slice(i))?.[1].trim() ?? '';
    marks.push({ macro: m[1], num: text.slice(...args[0]), numSpan: args[0], pos, posSpan: args[1], target, targetSpan: args[2], span: [m.index, i], note });
    rest = rest.slice(0, m.index - from) + ' '.repeat(i - m.index) + rest.slice(i - from);
    call.lastIndex = i;
  }
  return { marks, fields, scope: [from, to], other: /[^\s;]/.test(rest) };
}

/** Markenbefehl aus der Präambel (drei Argumente, setzt einen \node): für „+ Ziffer“, wenn noch keine da ist; size in mm */
export function markMacro(preamble: string): { name: string; size: number } | null {
  const s = maskComments(preamble);
  for (const m of s.matchAll(/\\(?:re)?newcommand\*?\s*\{?\\([A-Za-z@]+)\}?\s*\[3\]\s*(?=\{)/g)) {
    const at = m.index + m[0].length, e = groupEnd(s, at), body = e < 0 ? '' : s.slice(at, e);
    if (!/\\node\b/.test(body) || !/\(#2\)/.test(body)) continue;
    return { name: m[1], size: Number(/minimum size\s*=\s*([\d.]+)\s*mm/.exec(body)?.[1] ?? 3.6) };
  }
  return null;
}

/** Koordinate: drei Nachkommastellen, mindestens zwei (0.35, 0.235) */
export const coord = (v: number) => (Math.round(v * 1000) / 1000 + 0).toFixed(3).replace(/0$/, '');
export const coords = (p: Point) => `${coord(p[0])},${coord(p[1])}`;

/** Bereich einer Marke ersetzen; ein Kommentar dahinter bleibt, soweit möglich, in seiner Spalte */
function splice(text: string, m: PhotoMark, span: Span, value: string): string {
  const grown = value.length - (span[1] - span[0]);
  const tail = text.slice(m.span[1]), gap = /^( +)(?=%)/.exec(tail)?.[1].length;
  const after = gap === undefined ? tail : ' '.repeat(Math.max(1, gap - grown)) + tail.slice(gap);
  return text.slice(0, span[0]) + value + text.slice(span[1], m.span[1]) + after;
}

const mark = (text: string, k: number) => parsePhoto(text)?.marks[k];

/** Ziffer oder Pfeilziel von Marke k versetzen (target null: ohne Pfeil) */
export function movePart(text: string, k: number, part: 'pos' | 'target', to: Point | null): string {
  const m = mark(text, k);
  if (!m || (!to && part === 'pos')) return text;
  return splice(text, m, part === 'pos' ? m.posSpan : m.targetSpan, to ? coords(to) : '');
}
export function setNumber(text: string, k: number, num: string): string {
  const m = mark(text, k);
  // Klammern oder % würden den Aufruf zerlegen
  return m && !/[{}%\\\n]/.test(num) ? splice(text, m, m.numSpan, num) : text;
}
/** Beschreibung = Kommentar hinter dem Aufruf */
export function setNote(text: string, k: number, note: string): string {
  const m = mark(text, k);
  if (!m) return text;
  const old = /^([ \t]*)(%[^\n]*)?/.exec(text.slice(m.span[1]))!, clean = note.replace(/\s+/g, ' ').trimStart();
  // Steht hinter dem Aufruf noch etwas in der Zeile, würde ein Kommentar es verschlucken
  if (old[2] === undefined && !/^(\r?\n|$)/.test(text.slice(m.span[1] + old[0].length))) return text;
  return text.slice(0, m.span[1]) + (clean ? `${(old[2] && old[1]) || ' '}% ${clean}` : '') + text.slice(m.span[1] + old[0].length);
}
/** Marke entfernen, mit ihrer Zeile, wenn sonst nichts darin steht */
export function removeMark(text: string, k: number): string {
  const m = mark(text, k);
  if (!m) return text;
  const start = text.lastIndexOf('\n', m.span[0]) + 1, nl = text.indexOf('\n', m.span[1]), end = nl < 0 ? text.length : nl + 1;
  const alone = !text.slice(start, m.span[0]).trim() && /^\s*(%.*)?\s*$/.test(text.slice(m.span[1], end));
  return alone ? text.slice(0, start) + text.slice(end) : text.slice(0, m.span[0]) + text.slice(m.span[1]);
}
/** Neue Marke hinter der letzten; Ziffer = höchste + 1. null, wenn kein Markenbefehl bekannt ist */
export function addMark(text: string, macro: string | undefined, pos: Point, target: Point | null): { text: string; index: number } | null {
  const f = parsePhoto(text), last = f?.marks[f.marks.length - 1], name = last?.macro ?? macro;
  if (!f || !name) return null;
  const num = Math.max(0, ...f.marks.map(m => parseInt(m.num, 10) || 0)) + 1;
  const call = `\\${name}{${num}}{${coords(pos)}}{${target ? coords(target) : ''}}`;
  const at = last ? last.span[1] : f.scope[0], nl = text.indexOf('\n', at);
  // Einrückung wie die letzte Marke, sonst eine Stufe unter \begin{scope}
  const indent = /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', (last ? last.span[0] : f.scope[0]) - 1) + 1))![0] + (last ? '' : '  ');
  // Hinter die Zeile (mit ihrem Kommentar); steht \end{scope} in derselben Zeile, direkt hinter den Aufruf
  const out = nl < 0 || nl >= f.scope[1]
    ? `${text.slice(0, at)}\n${indent}${call}\n${text.slice(at)}`
    : `${text.slice(0, nl)}\n${indent}${call}${text.slice(nl)}`;
  return { text: out, index: f.marks.length };
}
/** Feld der Abbildung (Unterschrift, Datei, Breite, Label) ändern */
export function setField(text: string, k: PhotoField, value: string): string {
  const f = parsePhoto(text)?.fields[k];
  return f ? text.slice(0, f.span[0]) + value + text.slice(f.span[1]) : text;
}
