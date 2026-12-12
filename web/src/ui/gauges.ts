// Anzeigen für einen Messwert als SVG: Balken, Lampe, Rundinstrument (Modus „Signale“, docs/can-signale.md).
// Farben der Lampe und Füllung des Balkens wie bei den Anzeigeblöcken (ui/displays.ts).
import { nothing, svg } from 'lit';
import { barFill, LAMP_COLORS } from './displays';
import { ticks } from './scope';

export type GaugeKind = 'balken' | 'lampe' | 'rund';
export const GAUGE_LABEL: Record<GaugeKind, string> = { balken: 'Balken', lampe: 'Lampe', rund: 'Rundinstrument' };
export interface GaugeOptions { min: number; max: number; schwelle: number; farbe: number }

const num = (v: number) => (+v.toPrecision(5)).toLocaleString('de-DE', { maximumFractionDigits: 5 });
/** Skala: 240 Grad, links unten beginnend; Winkel in Bogenmaß für den Anteil 0 … 1 */
const angle = (f: number) => (150 + 240 * f) * Math.PI / 180;
const at = (f: number, r: number): [number, number] => [80 + r * Math.cos(angle(f)), 72 + r * Math.sin(angle(f))];
const arc = (a: number, b: number, r: number) => { const p = at(a, r), q = at(b, r); return `M${p[0].toFixed(1)} ${p[1].toFixed(1)}A${r} ${r} 0 ${(b - a) * 240 > 180 ? 1 : 0} 1 ${q[0].toFixed(1)} ${q[1].toFixed(1)}`; };

/** Anzeige mit 160 × 130 Einheiten; ohne Wert (undefined) leer mit Strich */
export function gauge(kind: GaugeKind, v: number | undefined, unit: string, o: GaugeOptions) {
  const known = v !== undefined && Number.isFinite(v), f = barFill(v, o.min, o.max), out = known && kind !== 'lampe' && (v < o.min || v > o.max);
  const marks = o.max > o.min ? ticks(o.min, o.max, 5).filter(t => t >= o.min && t <= o.max) : [], frac = (t: number) => (t - o.min) / (o.max - o.min);
  const body = kind === 'rund' ? svg`<path class="gg-track" d=${arc(0, 1, 52)}/>
      ${f > 0 ? svg`<path class="gg-fill" d=${arc(0, f, 52)}/>` : nothing}
      ${marks.map(t => { const [x1, y1] = at(frac(t), 46), [x2, y2] = at(frac(t), 58), [x, y] = at(frac(t), 34); return svg`<path class="gg-mark" d=${`M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`}/><text class="gg-scale" x=${x.toFixed(1)} y=${(y + 3).toFixed(1)} text-anchor="middle">${num(t)}</text>`; })}
      ${known ? svg`<path class="gg-needle" d=${`M80 72L${at(f, 50).map(c => c.toFixed(1)).join(' ')}`}/>` : nothing}<circle class="gg-hub" cx="80" cy="72" r="4"/>`
    : kind === 'balken' ? svg`<rect class="gg-track-box" x="56" y="10" width="26" height="90"/><rect class="gg-fill-box" x="56" y=${(10 + 90 * (1 - f)).toFixed(1)} width="26" height=${(90 * f).toFixed(1)}/>
      ${marks.map(t => { const y = 10 + 90 * (1 - frac(t)); return svg`<path class="gg-mark" d=${`M82 ${y.toFixed(1)}h6`}/><text class="gg-scale" x="92" y=${(y + 3).toFixed(1)}>${num(t)}</text>`; })}`
    : svg`<circle class="gg-lamp" cx="80" cy="54" r="30" style=${known && v >= o.schwelle ? `fill:${LAMP_COLORS[o.farbe] ?? LAMP_COLORS[0]}` : ''}/>`;
  return svg`<svg viewBox="0 0 160 130" class=${`gauge gg-${kind}${kind === 'lampe' && known && v >= o.schwelle ? ' on' : ''}`} role="img">${body}
    <text class=${out ? 'gg-value gg-out' : 'gg-value'} x="80" y="122" text-anchor="middle">${known ? `${num(v)} ${unit}`.trim() : '–'}</text></svg>`;
}
