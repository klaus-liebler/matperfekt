// Inhalt der Anzeigeblöcke (engine/displays.ts): Zahl, Balken, Lampe. Wird bei jedem Neuzeichnen des Blocks
// und während eines Laufs regelmäßig mit dem aktuellen Wert neu gesetzt.
const NS = 'http://www.w3.org/2000/svg';
export const LAMP_COLORS = ['#16a34a', '#dc2626', '#eab308', '#2563eb'];

function el(name: string, attrs: Record<string, string | number>, parent: Element) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
}

/** Text der Anzeige: Zahl mit Stellen und Einheit, ohne Wert ein Strich */
export function displayText(v: number | undefined, digits: number, unit: string): string {
  if (v === undefined || Number.isNaN(v)) return '—';
  const d = Math.max(0, Math.min(10, Math.round(digits || 0)));
  const s = Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 10 ** -d) ? v.toExponential(Math.min(d, 3)) : v.toFixed(d);
  return (unit ? `${s} ${unit}` : s).replace('-', '−');
}

/** Füllung des Balkens zwischen 0 und 1 */
export const barFill = (v: number | undefined, min: number, max: number) =>
  v === undefined || !(max > min) || Number.isNaN(v) ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min)));

export function displayWidget(g: Element, type: string, p: Record<string, unknown>, v: number | undefined) {
  g.querySelector(':scope > .disp')?.remove();
  const d = el('g', { class: 'disp' }, g);
  if (type === 'Display') {
    el('text', { x: 82, y: 25, 'text-anchor': 'end', class: 'disp-text' }, d).textContent = displayText(v, Number(p.Stellen), String(p.Einheit ?? ''));
  } else if (type === 'Bargraph') {
    const f = barFill(v, Number(p.Min), Number(p.Max));
    el('rect', { x: 13, y: 6 + 28 * (1 - f), width: 14, height: 28 * f, class: 'disp-bar' }, d);
    el('title', {}, d).textContent = displayText(v, 3, '');
  } else if (type === 'RgbLed') {
    // Farbe wie auf der Platine, aber ohne Helligkeitsgrenze: Sonst wäre sie im Editor kaum zu sehen
    const on = v !== undefined && Number.isFinite(v) && v > 0, rgb = [0, 1, 2].map(k => Math.floor(on ? v / 256 ** (2 - k) : 0) % 256);
    el('circle', { cx: 38, cy: 30, r: 9, class: on ? 'disp-lamp on' : 'disp-lamp', style: on ? `fill:rgb(${rgb.join(',')})` : '' }, d);
    el('title', {}, d).textContent = on || v === 0 ? `R ${rgb[0]}, G ${rgb[1]}, B ${rgb[2]}` : '—';
  } else if (type === 'Lamp') {
    const on = v !== undefined && v >= Number(p.Schwelle);
    el('circle', { cx: 20, cy: 20, r: 8, class: on ? 'disp-lamp on' : 'disp-lamp', style: on ? `fill:${LAMP_COLORS[Number(p.Farbe)] ?? LAMP_COLORS[0]}` : '' }, d);
    el('title', {}, d).textContent = displayText(v, 3, '');
  }
}
