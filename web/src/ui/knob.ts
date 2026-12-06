// Slider und Eingabefeld im Block "Variable Value".
import { limit, position, valueAt, type Knob } from '../engine/knob';

/** set(v, done): done = Maustaste losgelassen oder Eingabe fertig */
export function knobWidget(g: Element, k: Knob, value: number, set: (v: number, done: boolean) => void) {
  const f = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  for (const [a, v] of Object.entries({ x: 6, y: 6, width: 148, height: 48 })) f.setAttribute(a, String(v));
  const range = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.001', value: String(position(k, value)) });
  const num = Object.assign(document.createElement('input'), { type: 'text', value: String(value), spellcheck: false });
  range.setAttribute('aria-label', 'Wert einstellen');
  num.setAttribute('aria-label', 'Wert');
  const slide = (done: boolean) => { const v = valueAt(k, +range.value); num.value = String(v); set(v, done); };
  range.addEventListener('input', () => slide(false));
  range.addEventListener('change', () => slide(true));
  num.addEventListener('change', () => {
    const v = Number(num.value.trim().replace(',', '.'));
    if (num.value.trim() && Number.isFinite(v)) set(limit(k, v), true); else num.value = String(value);
  });
  num.addEventListener('keydown', e => { if (e.key === 'Enter') num.blur(); });
  const box = document.createElement('div');
  box.className = 'knob';
  box.append(range, num);
  // Ziehen am Slider verschiebt nicht den Block
  for (const el of [range, num]) el.addEventListener('mousedown', e => e.stopPropagation());
  f.append(box);
  g.append(f);
}

/** Schalter im Block „Schalter (Toggle)“: ein Klick wechselt zwischen Aus und Ein */
export function toggleWidget(g: Element, on: boolean, flip: () => void) {
  const f = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  for (const [a, v] of Object.entries({ x: 6, y: 6, width: 68, height: 28 })) f.setAttribute(a, String(v));
  const b = Object.assign(document.createElement('button'), { type: 'button', className: `toggle${on ? ' on' : ''}`, textContent: on ? 'Ein' : 'Aus' });
  b.setAttribute('aria-pressed', String(on));
  b.title = 'Umschalten';
  b.addEventListener('mousedown', e => e.stopPropagation());
  b.addEventListener('click', e => { e.stopPropagation(); flip(); });
  f.append(b);
  g.append(f);
}
