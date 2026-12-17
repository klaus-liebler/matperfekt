// Zeichenkontext, der die Befehle von Ctx2D (und ein paar mehr für SVG) direkt als PDF-Vektorgrafik aufschreibt
// (LaTeX-Editor, Stufe E1: Diagramme, Scope, Modell und Schaltplan als PDF für \includegraphics). Eigene, kleine Umsetzung
// ohne Bibliothek: eine Seite in Bildgröße, Linien und Flächen als Pfade, Text in den Standardschriften von PDF
// (Helvetica, Times, Courier, Symbol für griechische Buchstaben; keine eingebetteten Schriften, Klaus: „Browser-Schrift“).
// 1 CSS-Pixel = 0,75 pt, also 640 px = 169 mm; \includegraphics skaliert ohnehin auf die gewünschte Breite.
import type { Ctx2D } from './scope';

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const ID: M = [1, 0, 0, 1, 0, 0];
const num = (v: number) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };

interface State { fill: string; stroke: string; lineWidth: number; font: string; align: CanvasTextAlign; baseline: CanvasTextBaseline; dash: number[]; m: M; alpha: number }

/** CSS-Farbe → [r, g, b, a] (0…1); null für „none“/„transparent“ */
export function parseColor(c: string): [number, number, number, number] | null {
  c = c.trim().toLowerCase();
  if (!c || c === 'none' || c === 'transparent') return null;
  const named: Record<string, string> = { black: '#000', white: '#fff', red: '#f00', green: '#008000', blue: '#00f', gray: '#808080', grey: '#808080', orange: '#ffa500', yellow: '#ff0' };
  if (named[c]) c = named[c];
  let m = /^#([0-9a-f]{3,8})$/.exec(c);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map(x => x + x).join('');
    const v = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return [v(0), v(2), v(4), h.length === 8 ? v(6) : 1];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(c);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255, a];
  }
  return [0, 0, 0, 1];
}

// Unicode → WinAnsiEncoding (Bereich 0x80–0x9F), sonst Latin-1 direkt; griechische Buchstaben über die Schrift Symbol
const WIN: Record<string, number> = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const SUBST: Record<string, string> = { '−': '-', '∙': '·', '⋅': '·', ' ': ' ', ' ': ' ', ' ': ' ', '′': "'", '″': '"', '≈': '~' };
const GREEK = 'αβγδεζηθικλμνξοπρστυφχψωΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ', SYMBOL = 'abgdezhqiklmnxoprstufcywABGDEZHQIKLMNXOPRSTUFCYW';
const SYMBOL_MORE: Record<string, number> = { '∞': 0xa5, '≤': 0xa3, '≥': 0xb3, '≠': 0xb9, '∂': 0xb6, '∑': 0xe5, '√': 0xd6, '∫': 0xf2, '→': 0xae, '←': 0xac, '∠': 0xd0, '≈': 0xbb, 'φ': 0x66 };

/** Text in Läufe zerlegen: Standardschrift (WinAnsi) oder Symbol; Zeichen ohne Gegenstück werden „?“ */
export function encodeRuns(text: string): { symbol: boolean; bytes: number[]; text: string }[] {
  const runs: { symbol: boolean; bytes: number[]; text: string }[] = [];
  for (let ch of text) {
    ch = SUBST[ch] ?? ch;
    let symbol = false, b: number;
    const g = GREEK.indexOf(ch);
    if (g >= 0) { symbol = true; b = SYMBOL.charCodeAt(g); }
    else if (SYMBOL_MORE[ch] !== undefined) { symbol = true; b = SYMBOL_MORE[ch]; }
    else { const c = ch.codePointAt(0)!; b = WIN[ch] ?? (c >= 32 && c <= 255 && !(c >= 0x7f && c < 0xa0) ? c : 63); }
    const last = runs[runs.length - 1];
    if (last && last.symbol === symbol) { last.bytes.push(b); last.text += ch; } else runs.push({ symbol, bytes: [b], text: ch });
  }
  return runs;
}

const FONTS = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Symbol'];

/** CSS-Schrift → Größe in px, PDF-Schrift (Index in FONTS) und Schrift zum Messen im Browser */
export function fontOf(font: string): { size: number; index: number; css: string } {
  const m = /^\s*((?:(?:italic|oblique|normal|bold|bolder|lighter|\d{3}|small-caps)\s+)*)([\d.]+)px(?:\/[\d.]+\S*)?\s+(.+)$/.exec(font);
  const pre = m?.[1] ?? '', size = m ? Number(m[2]) : 10, family = (m?.[3] ?? 'sans-serif').toLowerCase();
  const bold = /bold|[6-9]00/.test(pre) ? 1 : 0, italic = /italic|oblique/.test(pre) ? 2 : 0;
  const base = /mono|courier|consolas|inconsolata/.test(family) ? 8 : /(^|[\s,'"])serif|times|georgia|cambria/.test(family) && !/sans/.test(family) ? 4 : 0;
  const cssFamily = base === 8 ? 'Courier New, monospace' : base === 4 ? 'Times New Roman, serif' : 'Arial, Helvetica, sans-serif';
  return { size, index: base + bold + italic, css: `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${cssFamily}` };
}

let measurer: CanvasRenderingContext2D | null | undefined;
/** Breite in px: im Browser mit Arial/Times/Courier gemessen (Arial hat die Maße von Helvetica), sonst geschätzt */
export function textWidth(text: string, font: string): number {
  const f = fontOf(font);
  if (measurer === undefined) {
    // im Worker der Skripte (Exportgraphics) gibt es kein document, aber OffscreenCanvas
    try { measurer = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1).getContext('2d') as unknown as CanvasRenderingContext2D : null; } catch { measurer = null; }
  }
  if (measurer) { measurer.font = f.css; return measurer.measureText(text).width; }
  return text.length * f.size * (f.index >= 8 && f.index < 12 ? 0.6 : 0.55);
}

export class PdfContext implements Ctx2D {
  private st: State = { fill: '#000', stroke: '#000', lineWidth: 1, font: '10px sans-serif', align: 'start', baseline: 'alphabetic', dash: [], m: ID, alpha: 1 };
  private stack: State[] = [];
  private path: string[] = [];
  private cur: [number, number] | null = null;
  private start: [number, number] | null = null;
  private ops: string[] = [];
  private used = new Set<number>();
  private alphas = new Map<string, string>();
  private readonly base: M;
  /** w, h: Bildgröße in CSS-Pixeln */
  constructor(readonly w: number, readonly h: number, readonly unit = 0.75) { this.base = [unit, 0, 0, -unit, 0, h * unit]; }

  get fillStyle() { return this.st.fill; } set fillStyle(v: string | CanvasGradient | CanvasPattern) { this.st.fill = String(v); }
  get strokeStyle() { return this.st.stroke; } set strokeStyle(v: string | CanvasGradient | CanvasPattern) { this.st.stroke = String(v); }
  get lineWidth() { return this.st.lineWidth; } set lineWidth(v: number) { this.st.lineWidth = v; }
  get font() { return this.st.font; } set font(v: string) { this.st.font = v; }
  get textAlign() { return this.st.align; } set textAlign(v: CanvasTextAlign) { this.st.align = v; }
  get textBaseline() { return this.st.baseline; } set textBaseline(v: CanvasTextBaseline) { this.st.baseline = v; }
  get globalAlpha() { return this.st.alpha; } set globalAlpha(v: number) { this.st.alpha = v; }

  setLineDash(segments: number[]) { this.st.dash = [...segments]; }
  save() { this.stack.push({ ...this.st, dash: [...this.st.dash] }); this.ops.push('q'); }
  restore() { const s = this.stack.pop(); if (!s) return; this.st = s; this.ops.push('Q'); }
  translate(x: number, y: number) { this.st.m = mul(this.st.m, [1, 0, 0, 1, x, y]); }
  rotate(a: number) { const c = Math.cos(a), s = Math.sin(a); this.st.m = mul(this.st.m, [c, s, -s, c, 0, 0]); }
  scale(x: number, y: number) { this.st.m = mul(this.st.m, [x, 0, 0, y, 0, 0]); }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) { this.st.m = mul(this.st.m, [a, b, c, d, e, f]); }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { this.st.m = [a, b, c, d, e, f]; }

  /** Punkt in PDF-Koordinaten */
  private pt(x: number, y: number): string {
    const m = mul(this.base, this.st.m);
    return `${num(m[0] * x + m[2] * y + m[4])} ${num(m[1] * x + m[3] * y + m[5])}`;
  }
  /** Längenmaßstab der aktuellen Abbildung (für Linienbreite und Strichmuster) */
  private get k() { const m = mul(this.base, this.st.m); return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); }

  beginPath() { this.path = []; this.cur = null; this.start = null; }
  moveTo(x: number, y: number) { this.path.push(`${this.pt(x, y)} m`); this.cur = [x, y]; this.start = [x, y]; }
  lineTo(x: number, y: number) { if (!this.cur) { this.moveTo(x, y); return; } this.path.push(`${this.pt(x, y)} l`); this.cur = [x, y]; }
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number) {
    if (!this.cur) this.moveTo(x1, y1);
    this.path.push(`${this.pt(x1, y1)} ${this.pt(x2, y2)} ${this.pt(x, y)} c`); this.cur = [x, y];
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    const [x0, y0] = this.cur ?? [cx, cy];
    this.bezierCurveTo(x0 + (2 / 3) * (cx - x0), y0 + (2 / 3) * (cy - y0), x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), x, y);
  }
  closePath() { if (this.cur) { this.path.push('h'); this.cur = this.start; } }
  rect(x: number, y: number, w: number, h: number) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  /** Kreisbogen um (x, y) wie Canvas (Winkel im Bogenmaß, im Uhrzeigersinn bei y nach unten), mit Bézierkurven ≤ 90° */
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false) { this.ellipse(x, y, r, r, 0, a0, a1, ccw); }
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw = false) {
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = sweep <= -2 * Math.PI ? 2 * Math.PI : sweep + 2 * Math.PI * Math.ceil(-sweep / (2 * Math.PI));
    if (ccw && sweep > 0) sweep = sweep >= 2 * Math.PI ? -2 * Math.PI : sweep - 2 * Math.PI * Math.ceil(sweep / (2 * Math.PI));
    if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const at = (a: number): [number, number] => { const px = rx * Math.cos(a), py = ry * Math.sin(a); return [x + px * cr - py * sr, y + px * sr + py * cr]; };
    const d = (a: number): [number, number] => { const px = -rx * Math.sin(a), py = ry * Math.cos(a); return [px * cr - py * sr, px * sr + py * cr]; };
    const p0 = at(a0);
    if (this.cur) this.lineTo(p0[0], p0[1]); else this.moveTo(p0[0], p0[1]);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), step = sweep / n, t = (4 / 3) * Math.tan(step / 4);
    for (let i = 0; i < n; i++) {
      const s = a0 + i * step, e = s + step, ps = at(s), pe = at(e), ds = d(s), de = d(e);
      this.bezierCurveTo(ps[0] + t * ds[0], ps[1] + t * ds[1], pe[0] - t * de[0], pe[1] - t * de[1], pe[0], pe[1]);
    }
  }

  private gs(alpha: number): string {
    if (alpha >= 1) return '';
    const key = num(alpha);
    if (!this.alphas.has(key)) this.alphas.set(key, `GS${this.alphas.size}`);
    return `/${this.alphas.get(key)} gs `;
  }
  private color(c: string, op: 'rg' | 'RG'): { cmd: string; alpha: number } | null {
    const v = parseColor(c);
    if (!v || v[3] <= 0) return null;
    return { cmd: `${num(v[0])} ${num(v[1])} ${num(v[2])} ${op}`, alpha: v[3] * this.st.alpha };
  }
  fill(rule?: CanvasFillRule | Path2D) {
    const c = this.color(this.st.fill, 'rg');
    if (!c || !this.path.length) return;
    this.ops.push(`q ${this.gs(c.alpha)}${c.cmd} ${this.path.join(' ')} ${rule === 'evenodd' ? 'f*' : 'f'} Q`);
  }
  stroke() {
    const c = this.color(this.st.stroke, 'RG');
    if (!c || !this.path.length || this.st.lineWidth <= 0) return;
    const k = this.k, dash = this.st.dash.length ? `[${this.st.dash.map(x => num(x * k)).join(' ')}] 0 d ` : '';
    this.ops.push(`q ${this.gs(c.alpha)}${c.cmd} ${num(this.st.lineWidth * k)} w 1 J 1 j ${dash}${this.path.join(' ')} S Q`);
  }
  /** Füllen und Umranden in einem (für SVG-Formen) */
  fillAndStroke(fill: boolean, stroke: boolean, evenOdd = false) { if (fill) this.fill(evenOdd ? 'evenodd' : 'nonzero'); if (stroke) this.stroke(); }
  clip() { if (this.path.length) this.ops.push(`${this.path.join(' ')} W n`); }
  fillRect(x: number, y: number, w: number, h: number) {
    const saved = [this.path, this.cur, this.start] as const;
    this.beginPath(); this.rect(x, y, w, h); this.fill();
    [this.path, this.cur, this.start] = [saved[0], saved[1], saved[2]];
  }
  strokeRect(x: number, y: number, w: number, h: number) { this.beginPath(); this.rect(x, y, w, h); this.stroke(); }

  measureText(text: string) { return { width: textWidth(text, this.st.font) }; }

  fillText(text: string, x: number, y: number) {
    const c = this.color(this.st.fill, 'rg');
    if (!c || !text) return;
    const f = fontOf(this.st.font), w = textWidth(text, this.st.font), al = this.st.align, bl = this.st.baseline;
    let dx = al === 'right' || al === 'end' ? -w : al === 'center' ? -w / 2 : 0;
    const dy = bl === 'middle' ? f.size * 0.35 : bl === 'top' || bl === 'hanging' ? f.size * 0.8 : bl === 'bottom' || bl === 'ideographic' ? -f.size * 0.2 : 0;
    const parts: string[] = [];
    for (const run of encodeRuns(text)) {
      const idx = run.symbol ? 12 : f.index;
      this.used.add(idx);
      const hex = run.bytes.map(b => b.toString(16).padStart(2, '0')).join('');
      parts.push(`/F${idx} ${num(f.size)} Tf 1 0 0 1 ${num(dx)} 0 Tm <${hex}> Tj`);
      dx += textWidth(run.text, this.st.font);
    }
    // Koordinaten: aktuelle Abbildung ab (x, y), y wieder nach oben (PDF-Text stünde sonst kopf); jeder Lauf mit eigener
    // Textmatrix, versetzt um die Breite der Läufe davor
    const mm = mul(mul(this.base, this.st.m), [1, 0, 0, -1, x, y + dy]);
    const tm = `${num(mm[0])} ${num(mm[1])} ${num(mm[2])} ${num(mm[3])} ${num(mm[4])} ${num(mm[5])} cm`;
    this.ops.push(`q ${this.gs(c.alpha)}${c.cmd} ${tm} BT ${parts.join(' ')} ET Q`);
  }
  strokeText() { /* nicht gebraucht */ }

  /** Fertiges PDF (eine Seite in Bildgröße), optional mit weißem Grund */
  toBytes(background: string | null = 'white'): Uint8Array {
    const W = num(this.w * this.unit), H = num(this.h * this.unit);
    const bg = background && parseColor(background) ? (() => { const v = parseColor(background)!; return `q ${num(v[0])} ${num(v[1])} ${num(v[2])} rg 0 0 ${W} ${H} re f Q\n`; })() : '';
    const content = bg + this.ops.join('\n');
    const objs: string[] = [];
    const add = (s: string) => { objs.push(s); return objs.length; };
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    const fontRefs: string[] = [];
    const page = objs.length; objs.push(''); // Platz für die Seite (Objekt 3)
    const contentObj = add(`<< /Length ${utf8Len(content)} >>\nstream\n${content}\nendstream`);
    for (const i of [...this.used].sort((a, b) => a - b))
      fontRefs.push(`/F${i} ${add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS[i]}${i === 12 ? '' : ' /Encoding /WinAnsiEncoding'} >>`)} 0 R`);
    const gs = [...this.alphas].map(([a, name]) => `/${name} << /Type /ExtGState /ca ${a} /CA ${a} >>`).join(' ');
    objs[page] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${contentObj} 0 R /Resources << /Font << ${fontRefs.join(' ')} >>${gs ? ` /ExtGState << ${gs} >>` : ''} >> >>`;
    let out = '%PDF-1.4\n%âãÏÓ\n';
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(latin1Len(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = latin1Len(out);
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info << /Producer (MatPerfekt) >> >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}
// Inhalt ist reines ASCII (Text als Hex), die Längen in Bytes sind die in Zeichen
const latin1Len = (s: string) => s.length;
const utf8Len = (s: string) => s.length;
