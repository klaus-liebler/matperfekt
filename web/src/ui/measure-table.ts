// Tabelle unter einem Diagramm mit Messlinien: Werte an beiden Linien, ihre Differenz und Min, Max, Mittel und
// Effektivwert nur über den Bereich zwischen den Linien. Benutzt vom Scope-Fenster und von den Skript-Diagrammen.
import { html, type TemplateResult } from 'lit';
import { ascending, rangeStats, valueAt } from './measure';

export interface MeasuredSeries { label: string; x: ArrayLike<number>; y: ArrayLike<number>; color: string }
export interface MeasureOptions {
  /** Einheit hinter den x-Werten, etwa " s" */
  unit?: string;
  /** x ist die Zeit in s: dann auch 1/Δt in Hz */
  time?: boolean;
  /** Beschriftung der x-Achse, falls es nicht die Zeit ist */
  xlabel?: string;
  /** logarithmische x-Achse: interpoliert wird über log10(x), Mittel und Effektivwert entfallen (über eine log. Achse ohne Bedeutung) */
  log?: boolean;
}

export const num = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(5)) : '–');
/**
 * Zahl in der Tabelle mit fester Stellenzahl: 5 gültige Ziffern, Nullen am Ende bleiben stehen, sehr große und sehr
 * kleine Beträge mit Exponent. So bleibt jede Spalte gleich breit, während die Messlinien wandern.
 */
export const fixed = (v: number) => {
  if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a === 0) return '0.0000';
  return a >= 1e5 || a < 1e-3 ? v.toExponential(3) : v.toPrecision(5);
};

/** Interpolation und Bereich über log10(x) bei log. Achse */
const axis = (x: ArrayLike<number>, log?: boolean) => (log ? Array.from(x, v => (v > 0 ? Math.log10(v) : NaN)) : x);

/** Inhalt der Tabelle ohne HTML (geprüft in test/measure.test.ts) */
export function measureRows(series: MeasuredSeries[], [a, b]: [number, number], o: MeasureOptions = {}) {
  const unit = o.unit ?? '', d = Math.abs(b - a), at = (v: number) => (o.log ? Math.log10(v) : v), back = (v: number) => (o.log ? 10 ** v : v);
  const stats = o.log ? ['Min', 'Max'] : ['Min', 'Max', 'Mittel', 'Effektiv'];
  const rows = series.map(s => {
    const x = axis(s.x, o.log);
    if (!ascending(x)) return { s, values: Array<number>(4 + stats.length).fill(NaN) };
    const ya = valueAt(x, s.y, at(a)), yb = valueAt(x, s.y, at(b)), st = rangeStats(x, s.y, at(a), at(b));
    return { s, st, values: [ya, yb, yb - ya, st.min, st.max, st.mean, st.rms].slice(0, 4 + stats.length) };
  });
  const st = rows.find(r => r.st)?.st;
  const range = (st ? `${num(back(st.from))} … ${num(back(st.to))}` : `${num(Math.min(a, b))} … ${num(Math.max(a, b))}`) + unit;
  const head = o.time ? `Δt = ${num(d)} s, 1/Δt = ${num(1 / d)} Hz` : o.log ? `x₂/x₁ = ${num(Math.max(a, b) / Math.min(a, b))}` : `Δx = ${num(d)}${unit}`;
  return { head, range, stats, rows, x: o.time ? 't' : 'x' };
}

export function measureTable(series: MeasuredSeries[], cursors: [number, number], o: MeasureOptions = {}): TemplateResult {
  const { head, range, stats, rows, x } = measureRows(series, cursors, o), [a, b] = cursors;
  // Spaltenbreiten fest vorgeben: bei table-layout: fixed nähme der Browser sie sonst aus der ersten Zeile (dort mit colspan)
  const n = 3 + stats.length;
  return html`<table class="sw-measure"><colgroup><col class="sw-name">${Array.from({ length: n }, () => html`<col>`)}</colgroup><thead><tr><th colspan="4">${head}</th>
      <th colspan=${stats.length} class="sw-range" title="Statistik nur zwischen den beiden Messlinien">Bereich ${range}${o.xlabel ? html` <span class="sw-xlabel">(${o.xlabel})</span>` : ''}</th></tr>
    <tr><th></th><th>${x} = ${fixed(a)}</th><th>${x} = ${fixed(b)}</th><th>Δ</th>${stats.map(h => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${rows.map(({ s, values }) => html`<tr><td style="color:${s.color}" title=${s.label}>${s.label}</td>${values.map(v => html`<td>${fixed(v)}</td>`)}</tr>`)}</tbody></table>`;
}
