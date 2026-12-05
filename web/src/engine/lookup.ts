// Kennlinie (1-D-Lookup): Stützpunkte x/y, Interpolation und Extrapolation. Dieselben Formeln stehen in
// firmware/common/mp_model.c (Typ 30); web/test/device-model.test.ts vergleicht beide.

export const INTERPOLATION = ['Linear', 'Stufe', 'Spline'];
export const EXTRAPOLATION = ['Halten', 'Linear'];

/** Was gegen die Stützpunkte spricht, sonst undefined */
export function lookupProblem(x: number[], y: number[]): string | undefined {
  if (!x.length) return 'Die Kennlinie braucht mindestens einen Stützpunkt';
  if (x.length !== y.length) return `Verschieden viele x- und y-Werte (${x.length} und ${y.length})`;
  if (!x.concat(y).every(Number.isFinite)) return 'Stützpunkte müssen Zahlen sein';
  const i = x.findIndex((v, k) => k > 0 && !(v > x[k - 1]));
  return i > 0 ? `x muss streng steigen (Zeile ${i + 1}: ${x[i]} nach ${x[i - 1]})` : undefined;
}

/** Zweite Ableitungen des natürlichen kubischen Splines an den Stützpunkten */
export function splineM(x: number[], y: number[]): number[] {
  const n = x.length, m = new Array<number>(n).fill(0);
  if (n < 3) return m;
  const c = new Array<number>(n).fill(0), d = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i], r = 6 * ((y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0);
    const piv = 2 * (h0 + h1) - h0 * c[i - 1];
    c[i] = h1 / piv;
    d[i] = (r - h0 * d[i - 1]) / piv;
  }
  for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
  return m;
}

/** mode: 0 linear, 1 Stufe, 2 Spline; extrapolate: 0 halten, 1 linear (mit dem letzten Abschnitt) */
export function lookup(u: number, x: number[], y: number[], m: number[], mode: number, extrapolate: number): number {
  const n = x.length;
  if (n === 1) return y[0];
  const linear = (i: number) => y[i] + (y[i + 1] - y[i]) * (u - x[i]) / (x[i + 1] - x[i]);
  if (u <= x[0]) return extrapolate && mode !== 1 ? linear(0) : y[0];
  if (u >= x[n - 1]) return extrapolate && mode !== 1 ? linear(n - 2) : y[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const k = (lo + hi) >> 1; if (x[k] <= u) lo = k; else hi = k; }
  if (mode === 1) return y[lo];
  if (mode !== 2) return linear(lo);
  const h = x[hi] - x[lo], a = (x[hi] - u) / h, b = (u - x[lo]) / h;
  return a * y[lo] + b * y[hi] + ((a * a * a - a) * m[lo] + (b * b * b - b) * m[hi]) * h * h / 6;
}

/** Stützpunkte aus CSV: Trennzeichen ; Tab oder Komma, Dezimalkomma bei ; und Tab, Kopfzeilen werden übersprungen. */
export function parseCsv(text: string): { x: number[]; y: number[] } {
  const rows = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  const sep = rows.some(r => r.includes(';')) ? ';' : rows.some(r => r.includes('\t')) ? '\t' : ',';
  const num = (s: string | undefined) => { const t = (s ?? '').trim().replace(/^"(.*)"$/, '$1').replace(/\s/g, ''); return t ? Number(sep === ',' ? t : t.replace(',', '.')) : NaN; };
  const x: number[] = [], y: number[] = [];
  rows.forEach((r, i) => {
    const [a, b] = r.split(sep), p = num(a), q = num(b);
    if (Number.isFinite(p) && Number.isFinite(q)) { x.push(p); y.push(q); }
    else if (x.length || i > 2) throw new Error(`CSV-Zeile ${i + 1} enthält keine zwei Zahlen: ${r.slice(0, 40)}`);
  });
  if (!x.length) throw new Error('In der Datei stehen keine Zahlenpaare');
  return { x, y };
}

/** CSV mit Semikolon und Dezimalkomma (wie Excel mit deutscher Einstellung) */
export const toCsv = (x: number[], y: number[]) => 'x;y\n' + x.map((v, i) => `${v};${y[i]}`.replace(/\./g, ',')).join('\n') + '\n';
