// Grafik im Diagramm: Text, Linie und Rechteck. Ohne Einfluss auf die Simulation.
import { html, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { DASHES, type Shape, type ShapeType } from '../engine/model';

export const SHAPES: Record<ShapeType, { label: string; icon: string; make(): Omit<Shape, 'x' | 'y'> }> = {
  text: { label: 'Text', icon: '<path d="M14 9H46M30 9V32"/>', make: () => ({ type: 'text', w: 0, h: 0, text: 'Text', size: 16, color: '#111827' }) },
  line: { label: 'Linie', icon: '<path d="M10 32L50 8"/>', make: () => ({ type: 'line', w: 120, h: 0, color: '#111827', width: 2, dash: 'solid' }) },
  rect: { label: 'Rechteck', icon: '<rect x="10" y="8" width="40" height="24"/>', make: () => ({ type: 'rect', w: 200, h: 120, color: '#64748b', width: 1, dash: 'dashed', fill: '#f1f5f9' }) },
};
const LAYER: ShapeType[] = ['rect', 'line', 'text'];

/** Farbige Bereiche, die einen Regelkreis gliedern (Rechteck mit Titel, hinter den Blöcken): Kontur, Füllung */
export const AREAS = {
  Eingabe: { color: '#16a34a', fill: '#f0fdf4' },
  Regler: { color: '#2563eb', fill: '#eff6ff' },
  Regelstrecke: { color: '#d97706', fill: '#fffbeb' },
  Ausgabe: { color: '#9333ea', fill: '#faf5ff' },
} as const;
export type AreaName = keyof typeof AREAS;
/** Bereich als Rechteck: Titel, Farben, gestrichelte Kontur */
export const area = (name: AreaName, x: number, y: number, w: number, h: number): Shape =>
  ({ type: 'rect', x, y, w, h, width: 1.5, dash: 'dashed', title: name, ...AREAS[name] });
/** Reihenfolge beim Zeichnen: Rechtecke unten, Texte oben, sonst wie im Modell */
export const drawOrder = (shapes: Shape[]) => shapes.map((_, i) => i).sort((a, b) => LAYER.indexOf(shapes[a].type) - LAYER.indexOf(shapes[b].type) || a - b);

const lines = (s: Shape) => (s.text || ' ').split('\n');
export function bounds(s: Shape): { x: number; y: number; w: number; h: number } {
  if (s.type !== 'text') return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) };
  return { x: s.x, y: s.y, w: Math.max(...lines(s).map(l => l.length)) * s.size! * 0.6, h: lines(s).length * s.size! * 1.3 };
}

/** Zeichnet in g. el legt ein SVG-Element an. */
export function drawShape(s: Shape, g: Element, el: (tag: 'text' | 'tspan' | 'path' | 'rect', attrs: Record<string, string | number>, parent: Element) => Element) {
  if (s.type === 'text') {
    const size = s.size!, t = el('text', { fill: s.color, 'font-size': size, 'font-weight': s.bold ? 700 : 400, 'font-style': s.italic ? 'italic' : 'normal' }, g);
    lines(s).forEach((l, i) => (el('tspan', { x: s.x, y: s.y + size * (1 + 1.3 * i) }, t).textContent = l || ' '));
    const b = bounds(s);
    el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, class: 'grab' }, g);
    return;
  }
  const w = s.width!, pen = { stroke: w > 0 ? s.color : 'none', 'stroke-width': w, 'stroke-linecap': s.dash === 'dotted' ? 'round' : 'butt',
    'stroke-dasharray': s.dash === 'dashed' ? `${4 + 2 * w} ${3 + w}` : s.dash === 'dotted' ? `0 ${2 * w + 2}` : 'none' };
  if (s.type === 'rect') {
    const b = bounds(s), box = { x: b.x, y: b.y, width: b.w, height: b.h };
    el('rect', { ...box, fill: s.fill ?? 'none', ...pen, rx: s.title ? 6 : 0 }, g);
    el('rect', { ...box, class: 'grab' }, g);
    if (s.title) el('text', { x: b.x + 8, y: b.y + 17, fill: s.color, 'font-size': 13, 'font-weight': 700, class: 'area-title' }, g).textContent = s.title;
    return;
  }
  const d = `M${s.x} ${s.y}l${s.w} ${s.h}`, len = Math.hypot(s.w, s.h) || 1, [ux, uy] = [s.w / len, s.h / len], a = 6 + 2 * w, [ex, ey] = [s.x + s.w, s.y + s.h];
  el('path', { d: s.arrow ? `M${s.x} ${s.y}L${ex - ux * a * 0.8} ${ey - uy * a * 0.8}` : d, fill: 'none', ...pen }, g);
  if (s.arrow) el('path', { d: `M${ex} ${ey}L${ex - ux * a - uy * a / 2} ${ey - uy * a + ux * a / 2}L${ex - ux * a + uy * a / 2} ${ey - uy * a - ux * a / 2}z`, fill: s.color }, g);
  el('path', { d, class: 'grab' }, g);
}

/** Eigenschaften. done = false: noch beim Auswählen der Farbe oder beim Tippen */
export function shapeProps(s: Shape, changed: (done: boolean) => void): TemplateResult {
  const set = (patch: Partial<Shape>, done = true) => { Object.assign(s, patch); changed(done); };
  const color = (label: string, key: 'color' | 'fill') => html`<label class="ma-row"><span class="ma-key">${label}</span><input type="color" .value=${live(s[key] ?? '#ffffff')}
    @input=${(e: Event) => set({ [key]: (e.target as HTMLInputElement).value }, false)} @change=${() => changed(true)}></label>`;
  const number = (label: string, key: 'size' | 'width', min: number) => html`<label class="ma-row"><span class="ma-key">${label}</span><input type="number" min=${min} max="200" step="any" .value=${live(String(s[key]))}
    @change=${(e: Event) => { const v = Number((e.target as HTMLInputElement).value); set({ [key]: Number.isFinite(v) ? Math.min(200, Math.max(min, v)) : min }); }}></label>`;
  const check = (label: string, on: boolean, f: (on: boolean) => Partial<Shape>) => html`<label class="ma-row"><span class="ma-key">${label}</span><input type="checkbox" class="ma-check" .checked=${live(on)} @change=${(e: Event) => set(f((e.target as HTMLInputElement).checked))}></label>`;
  const dash = (label: string) => html`<label class="ma-row"><span class="ma-key">${label}</span><select .value=${live(s.dash!)} @change=${(e: Event) => set({ dash: (e.target as HTMLSelectElement).value as Shape['dash'] })}>
    ${Object.entries(DASHES).map(([k, v]) => html`<option value=${k} ?selected=${k === s.dash}>${v}</option>`)}</select></label>`;
  if (s.type === 'text') return html`<label class="ma-row"><span class="ma-key">Text</span><textarea rows="4" class="ma-text" .value=${live(s.text!)} @input=${(e: Event) => set({ text: (e.target as HTMLTextAreaElement).value }, false)} @change=${() => changed(true)}></textarea></label>
    ${number('Schriftgröße', 'size', 4)}${check('Fett', !!s.bold, bold => ({ bold }))}${check('Kursiv', !!s.italic, italic => ({ italic }))}${color('Farbe', 'color')}`;
  if (s.type === 'line') return html`${color('Farbe', 'color')}${number('Dicke', 'width', 0.5)}${dash('Strichart')}${check('Pfeil', !!s.arrow, arrow => ({ arrow }))}`;
  const preset = (n: AreaName) => html`<button class="ui-btn ma-area" style="border-color:${AREAS[n].color};color:${AREAS[n].color};background:${AREAS[n].fill}"
    title="Bereich „${n}“: Titel und Farben" @click=${() => set({ title: n, ...AREAS[n], dash: 'dashed', width: Math.max(1.5, s.width ?? 0) })}>${n}</button>`;
  return html`<label class="ma-row"><span class="ma-key">Titel</span><input type="text" .value=${live(s.title ?? '')} placeholder="ohne"
      @change=${(e: Event) => { const t = (e.target as HTMLInputElement).value.trim(); set({ title: t || undefined }); }}></label>
    <div class="ma-row ma-areas"><span class="ma-key">Bereich</span>${(Object.keys(AREAS) as AreaName[]).map(preset)}</div>
    ${color('Konturfarbe', 'color')}${number('Konturdicke', 'width', 0)}${dash('Konturstrichart')}
    ${check('Gefüllt', !!s.fill, on => ({ fill: on ? '#f1f5f9' : undefined }))}${s.fill ? color('Füllfarbe', 'fill') : ''}`;
}
