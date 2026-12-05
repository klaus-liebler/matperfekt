// Messung im Scope-Fenster: Werte an den beiden Messlinien und Statistik über den Bereich dazwischen.

/** Wert zur Zeit at, linear interpoliert; außerhalb der Daten der erste bzw. letzte Wert */
export function valueAt(t: ArrayLike<number>, y: ArrayLike<number>, at: number) {
  let lo = 0, hi = t.length - 1;
  if (at <= t[0]) return y[0];
  if (at >= t[hi]) return y[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= at) lo = m; else hi = m; }
  return y[lo] + (y[hi] - y[lo]) * (at - t[lo]) / (t[hi] - t[lo]);
}

export interface RangeStats { from: number; to: number; min: number; max: number; mean: number; rms: number }

/**
 * Min, Max, Mittelwert und Effektivwert von y zwischen den Zeiten a und b (Reihenfolge egal), begrenzt auf die Daten.
 * Die Ränder zählen mit ihren interpolierten Werten. Mittel und Effektivwert sind Zeitmittel (Trapezregel),
 * damit ungleiche Schrittweiten und die angeschnittenen Randintervalle richtig gewichtet sind.
 */
export function rangeStats(t: ArrayLike<number>, y: ArrayLike<number>, a: number, b: number): RangeStats {
  const n = t.length;
  if (!n) return { from: a, to: b, min: NaN, max: NaN, mean: NaN, rms: NaN };
  const from = Math.max(t[0], Math.min(a, b, t[n - 1])), to = Math.min(t[n - 1], Math.max(a, b, t[0]));
  // Stützstellen: Rand, alle Abtastwerte echt dazwischen, Rand
  const ts = [from], ys = [valueAt(t, y, from)];
  for (let i = 0; i < n; i++) if (t[i] > from && t[i] < to) { ts.push(t[i]); ys.push(y[i]); }
  if (to > from) { ts.push(to); ys.push(valueAt(t, y, to)); }
  let min = Infinity, max = -Infinity, area = 0, square = 0;
  for (let i = 0; i < ys.length; i++) {
    const v = ys[i];
    if (v < min) min = v;
    if (v > max) max = v;
    if (i) {
      const h = ts[i] - ts[i - 1], u = ys[i - 1];
      area += h * (u + v) / 2;
      square += h * (u * u + u * v + v * v) / 3; // exakt für eine Gerade zwischen den Stützstellen
    }
  }
  const span = to - from;
  return span > 0 ? { from, to, min, max, mean: area / span, rms: Math.sqrt(square / span) }
    : { from, to, min, max, mean: ys[0], rms: Math.abs(ys[0]) };
}

/** x steigt nicht ab (sonst gibt es keinen eindeutigen Bereich, etwa bei der Ortskurve) */
export function ascending(x: ArrayLike<number>) {
  for (let i = 1; i < x.length; i++) if (!(x[i] >= x[i - 1])) return false;
  return x.length > 0;
}
