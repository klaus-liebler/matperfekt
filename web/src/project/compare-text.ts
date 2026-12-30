// Unterschiede zwischen zwei Fassungen übernehmen, zeilenweise (Vergleichsansicht, compare-view.ts).

/** Ein Unterschied wie ILineChange von Monaco: Ende 0 heißt „auf dieser Seite keine Zeilen, Lücke nach Zeile start“ */
export interface LineChange { originalStartLineNumber: number; originalEndLineNumber: number; modifiedStartLineNumber: number; modifiedEndLineNumber: number }

/** left: Zeilen von links nach rechts, right: von rechts nach links, both: auf beiden Seiten erst links, dann rechts */
export type Take = 'left' | 'right' | 'both';

const span = (start: number, end: number) => (end === 0 ? { at: start, n: 0 } : { at: start - 1, n: end - start + 1 });
const splice = (lines: string[], s: { at: number; n: number }, put: string[]) => [...lines.slice(0, s.at), ...put, ...lines.slice(s.at + s.n)];

/** Neue Zeilen beider Seiten; at und n: wo rechts das Übernommene steht (at ab 0) */
export function takeChange(left: string[], right: string[], c: LineChange, take: Take): { left: string[]; right: string[]; at: number; n: number } {
  const l = span(c.originalStartLineNumber, c.originalEndLineNumber), r = span(c.modifiedStartLineNumber, c.modifiedEndLineNumber);
  const fromLeft = left.slice(l.at, l.at + l.n), fromRight = right.slice(r.at, r.at + r.n);
  const put = take === 'left' ? fromLeft : take === 'right' ? fromRight : [...fromLeft, ...fromRight];
  return { left: take === 'left' ? left : splice(left, l, put), right: take === 'right' ? right : splice(right, r, put), at: r.at, n: put.length };
}
