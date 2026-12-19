// Filter für die Anzeige laufender Messwerte (Leistungsmesser, docs/alientek-c2.md): Rauschen weg, Sprünge sofort.
// Alle arbeiten Wert für Wert ohne Blick in die Zukunft. Rohwerte, Energie und Ladung bleiben davon unberührt.

export type FilterKind = 'none' | 'step' | 'adaptive' | 'median' | 'envelope';
/** tau: Glättungszeit in s; k: ab dem Wievielfachen des Rauschens eine Änderung als Sprung gilt (step, adaptive) */
export interface FilterSettings { kind: FilterKind; tau: number; k: number }
export const FILTERS: { kind: FilterKind; label: string; title: string; sensitive?: boolean }[] = [
  { kind: 'none', label: 'Rohwerte', title: 'Jeder Messwert, wie er ankommt' },
  { kind: 'step', label: 'Sprungfilter', sensitive: true, title: 'Mittelt, solange sich die Werte nur im Rauschen bewegen. Ein Wert deutlich außerhalb setzt das Mittel sofort neu: Sprünge bleiben senkrecht und kommen ohne Verzögerung. Für Lastwechsel und Zustände.' },
  { kind: 'adaptive', label: 'Adaptiver Tiefpass', sensitive: true, title: 'Tiefpass, der umso schneller folgt, je größer die Abweichung ist: ruhig im Rauschen, große Änderungen fast sofort, dazwischen weiche Übergänge. Für allmähliche Verläufe.' },
  { kind: 'median', label: 'Median', title: 'Mittlerer Wert der sortierten letzten Werte: entfernt einzelne Ausreißer ganz und lässt Flanken steil, aber um die halbe Glättungszeit verspätet. Kurze Spitzen verschwinden!' },
  { kind: 'envelope', label: 'Mittel mit Min/Max-Band', title: 'Gleitendes Mittel, dahinter das Band zwischen kleinstem und größtem Rohwert der Glättungszeit: Das Mittel folgt langsam, das Band zeigt jede Spitze sofort.' },
];
export const TAUS = [0.1, 0.2, 0.5, 1, 2];
export const SENSITIVITIES: [number, string][] = [[2.5, 'fein'], [4, 'mittel'], [7, 'grob']];

export interface SignalFilter {
  push(t: number, v: number): number;
  /** Band um den letzten Wert (nur envelope) */
  lo?: number; hi?: number;
}

/** Die Werte der letzten span Sekunden, sortiert */
class SortedWindow {
  private t: number[] = []; private v: number[] = []; private head = 0;
  readonly sorted: number[] = [];
  sum = 0;
  constructor(private span: number) {}
  push(t: number, v: number) {
    while (this.head < this.t.length && this.t[this.head] <= t - this.span + 1e-9) { const old = this.v[this.head++]; this.sorted.splice(this.find(old), 1); this.sum -= old; }
    if (this.head > 1000) { this.t.splice(0, this.head); this.v.splice(0, this.head); this.head = 0; }
    if (!this.sorted.length) this.sum = 0; // Rundungsreste
    this.t.push(t); this.v.push(v); this.sum += v;
    this.sorted.splice(this.find(v), 0, v);
  }
  private find(v: number) { let a = 0, b = this.sorted.length; while (a < b) { const m = a + b >> 1; if (this.sorted[m] < v) a = m + 1; else b = m; } return a; }
  /** q zwischen 0 und 1 */
  quantile(q: number) { return this.sorted[Math.min(this.sorted.length - 1, Math.floor(q * this.sorted.length))]; }
}

/** Streuung aus den Abweichungen der letzten 2 s. Das obere Viertel zählt nicht: Einzelne Sprünge machen die Schwelle nicht größer. */
class Noise {
  private w = new SortedWindow(2);
  push(t: number, d: number) { this.w.push(t, Math.abs(d)); }
  get sigma() { return this.w.sorted.length ? this.w.quantile(0.75) / 1.15 : 0; }
}

/** So viele Werte in Folge auf derselben Seite, im Mittel über der halben Schwelle: auch das ist ein Sprung, nur ein kleinerer */
const RUN = 5;

class StepFilter implements SignalFilter {
  private noise = new Noise(); private y = NaN; private n = 0; private last = 0; private run: number[] = [];
  constructor(private tau: number, private k: number, private floor: number) {}
  push(t: number, v: number) {
    if (Number.isNaN(this.y)) { this.y = v; this.n = 1; this.last = t; return v; }
    const d = v - this.y, limit = Math.max(this.floor, this.k * this.noise.sigma);
    this.noise.push(t, d);
    this.run = this.run.length && Math.sign(this.run[0] - this.y) === Math.sign(d) ? [...this.run.slice(1 - RUN), v] : [v];
    const mean = this.run.reduce((a, b) => a + b, 0) / this.run.length;
    if (Math.abs(d) > limit) { this.y = v; this.n = 1; this.run = []; }
    else if (this.run.length === RUN && Math.abs(mean - this.y) > limit / 2) { this.y = mean; this.n = RUN; this.run = []; }
    else this.y += d * Math.max(1 / ++this.n, Math.min(1, (t - this.last) / this.tau));
    this.last = t;
    return this.y;
  }
}

class AdaptiveFilter implements SignalFilter {
  private noise = new Noise(); private y = NaN; private last = 0;
  constructor(private tau: number, private k: number, private floor: number) {}
  push(t: number, v: number) {
    if (Number.isNaN(this.y)) { this.y = v; this.last = t; return v; }
    const d = v - this.y, x = (d / Math.max(this.floor, this.k * this.noise.sigma)) ** 4, a = Math.min(1, (t - this.last) / this.tau);
    this.noise.push(t, d);
    // x = 1 (Abweichung an der Schwelle): halber Weg; weit darüber: ganz
    this.y += d * (a + (1 - a) * (x / (1 + x)));
    this.last = t;
    return this.y;
  }
}

class MedianFilter implements SignalFilter {
  private w: SortedWindow;
  constructor(tau: number) { this.w = new SortedWindow(tau); }
  push(t: number, v: number) { this.w.push(t, v); return this.w.quantile(0.5); }
}

class EnvelopeFilter implements SignalFilter {
  private w: SortedWindow; lo = NaN; hi = NaN;
  constructor(tau: number) { this.w = new SortedWindow(tau); }
  push(t: number, v: number) { this.w.push(t, v); const s = this.w.sorted; this.lo = s[0]; this.hi = s[s.length - 1]; return this.w.sum / s.length; }
}

/** floor: kleinste Änderung, die als Sprung gelten darf (sonst spränge ein rauschfreies Signal bei jeder letzten Stelle) */
export function createFilter(s: FilterSettings, floor: number): SignalFilter | undefined {
  switch (s.kind) {
    case 'step': return new StepFilter(s.tau, s.k, floor);
    case 'adaptive': return new AdaptiveFilter(s.tau, s.k, floor);
    case 'median': return new MedianFilter(s.tau);
    case 'envelope': return new EnvelopeFilter(s.tau);
    default: return undefined;
  }
}
