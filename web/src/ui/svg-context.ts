// Zeichenkontext, der die von drawPlotOn genutzten Befehle von CanvasRenderingContext2D als SVG-Elemente aufschreibt.
// So zeichnen Bildschirm (Canvas) und Export (SVG) mit demselben Code. Textbreiten werden geschätzt.
import type { Ctx2D } from './scope';

interface State { fillStyle: string; strokeStyle: string; lineWidth: number; font: string; textAlign: CanvasTextAlign; dash: number[]; transform: string; clip?: string }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const n = (v: number) => String(Math.round(v * 100) / 100);

export class SvgContext implements Ctx2D {
  private st: State = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px sans-serif', textAlign: 'start', dash: [], transform: '' };
  private stack: State[] = [];
  private d: string[] = [];
  private hasPoint = false;
  private out: string[] = [];
  private defs: string[] = [];
  private clips = 0;

  get fillStyle() { return this.st.fillStyle; } set fillStyle(v: string | CanvasGradient | CanvasPattern) { this.st.fillStyle = String(v); }
  get strokeStyle() { return this.st.strokeStyle; } set strokeStyle(v: string | CanvasGradient | CanvasPattern) { this.st.strokeStyle = String(v); }
  get lineWidth() { return this.st.lineWidth; } set lineWidth(v: number) { this.st.lineWidth = v; }
  get font() { return this.st.font; } set font(v: string) { this.st.font = v; }
  get textAlign() { return this.st.textAlign; } set textAlign(v: CanvasTextAlign) { this.st.textAlign = v; }

  setLineDash(segments: number[]) { this.st.dash = [...segments]; }
  save() { this.stack.push({ ...this.st, dash: [...this.st.dash] }); }
  restore() { const s = this.stack.pop(); if (s) this.st = s; }
  translate(x: number, y: number) { this.st.transform += `translate(${n(x)} ${n(y)})`; }
  rotate(a: number) { this.st.transform += `rotate(${n((a * 180) / Math.PI)})`; }

  beginPath() { this.d = []; this.hasPoint = false; }
  moveTo(x: number, y: number) { this.d.push(`M${n(x)} ${n(y)}`); this.hasPoint = true; }
  lineTo(x: number, y: number) { this.d.push(`${this.hasPoint ? 'L' : 'M'}${n(x)} ${n(y)}`); this.hasPoint = true; }
  closePath() { this.d.push('Z'); }
  rect(x: number, y: number, w: number, h: number) { this.d.push(`M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`); this.hasPoint = true; }
  arc(x: number, y: number, r: number, a0: number, a1: number) {
    const at = (a: number) => `${n(x + r * Math.cos(a))} ${n(y + r * Math.sin(a))}`;
    this.d.push(`${this.hasPoint ? 'L' : 'M'}${at(a0)}`);
    if (Math.abs(a1 - a0) >= 2 * Math.PI - 1e-9) this.d.push(`A${n(r)} ${n(r)} 0 1 1 ${at(a0 + Math.PI)}A${n(r)} ${n(r)} 0 1 1 ${at(a0)}`);
    else this.d.push(`A${n(r)} ${n(r)} 0 ${Math.abs(a1 - a0) > Math.PI ? 1 : 0} ${a1 > a0 ? 1 : 0} ${at(a1)}`);
    this.hasPoint = true;
  }

  private attrs() {
    return `${this.st.transform ? ` transform="${this.st.transform}"` : ''}${this.st.clip ? ` clip-path="url(#${this.st.clip})"` : ''}`;
  }
  fill() { if (this.d.length) this.out.push(`<path d="${this.d.join('')}" fill="${esc(this.st.fillStyle)}"${this.attrs()}/>`); }
  stroke() {
    if (!this.d.length) return;
    const dash = this.st.dash.length ? ` stroke-dasharray="${this.st.dash.join(' ')}"` : '';
    this.out.push(`<path d="${this.d.join('')}" fill="none" stroke="${esc(this.st.strokeStyle)}" stroke-width="${n(this.st.lineWidth)}"${dash}${this.attrs()}/>`);
  }
  clip() {
    const id = `clip${++this.clips}`;
    this.defs.push(`<clipPath id="${id}"><path d="${this.d.join('')}"${this.st.transform ? ` transform="${this.st.transform}"` : ''}/></clipPath>`);
    this.st.clip = id;
  }
  fillRect(x: number, y: number, w: number, h: number) {
    this.out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${esc(this.st.fillStyle)}"${this.attrs()}/>`);
  }
  private fontParts() {
    const m = /^\s*(italic\s+)?(?:(\d{3}|bold)\s+)?([\d.]+)px\s+(.+)$/.exec(this.st.font);
    return { italic: !!m?.[1], weight: m?.[2], size: m ? Number(m[3]) : 10, family: m?.[4] ?? 'sans-serif' };
  }
  fillText(text: string, x: number, y: number) {
    const f = this.fontParts(), anchor = this.st.textAlign === 'right' || this.st.textAlign === 'end' ? 'end' : this.st.textAlign === 'center' ? 'middle' : 'start';
    const family = f.family === 'system-ui' ? 'system-ui, Segoe UI, Helvetica, Arial, sans-serif' : f.family;
    this.out.push(`<text x="${n(x)}" y="${n(y)}" font-family="${esc(family)}" font-size="${f.size}"${f.weight ? ` font-weight="${f.weight}"` : ''}${f.italic ? ' font-style="italic"' : ''}` +
      `${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} fill="${esc(this.st.fillStyle)}"${this.attrs()}>${esc(text)}</text>`);
  }
  /** Geschätzte Breite (mittlere Zeichenbreite 0,55 · Schriftgröße) */
  measureText(text: string) { return { width: text.length * this.fontParts().size * 0.55 }; }

  /** Fertiges SVG-Dokument der Größe w × h mit weißem Grund */
  toString(w = 640, h = 400, background = 'white') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}${background ? `<rect width="${w}" height="${h}" fill="${background}"/>` : ''}${this.out.join('')}</svg>\n`;
  }
}
