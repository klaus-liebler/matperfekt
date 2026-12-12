// Zeichnet Masken des ISOBUS Virtual Terminal (hw/diag/vt-pool.ts) auf ein Canvas und nennt die bedienbaren Flächen.
// Rahmen, Schriftbild und Zeiger gestaltet jedes Terminal selbst; hier eigene Gestaltung.
import { charsetOf, COLOURS, FONT_SIZES, formatNumber, isEnabled, isInput, NO_OBJECT, numberOf, picturePixels, resolve, softKeys, STYLE, T, valueHolder, vtText, type Pool, type VtObject } from '../hw/diag/vt-pool';

export interface VtRegion { id: number; type: number; x: number; y: number; width: number; height: number }
export interface VtDrawOptions { /** Farbtafel des Geräts */ colourMap?: Uint8Array; /** Blinkphase: false = gerade verborgen */ blink?: boolean; focus?: number; held?: ReadonlySet<number>; /** Bild aus Bildpunkten (Tests ohne Canvas) */ image?: (rgba: Uint8ClampedArray, width: number, height: number) => CanvasImageSource | undefined }
type Ctx = Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'translate' | 'scale' | 'beginPath' | 'closePath' | 'moveTo' | 'lineTo' | 'rect' | 'ellipse' | 'arc' | 'clip' | 'fill' | 'stroke' | 'fillRect' | 'strokeRect' | 'fillText' | 'measureText' | 'drawImage' | 'setLineDash' | 'createPattern' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textBaseline' | 'imageSmoothingEnabled'>;

const BORDER = 4;
function toImage(rgba: Uint8ClampedArray, width: number, height: number): CanvasImageSource | undefined {
  if (!width || !height || typeof OffscreenCanvas === 'undefined') return undefined;
  const c = new OffscreenCanvas(width, height);
  c.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return c;
}

class Painter {
  readonly regions: VtRegion[] = [];
  constructor(private c: Ctx, private pool: Pool, private o: VtDrawOptions) {}

  private colour(i: number) { return COLOURS[this.o.colourMap?.[i] ?? i] ?? '#000000'; }
  private box(x: number, y: number, w: number, h: number, colour: number) { this.c.fillStyle = this.colour(colour); this.c.fillRect(x, y, w, h); }
  private clipped(x: number, y: number, w: number, h: number, f: () => void) { const c = this.c; c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); f(); c.restore(); }
  private children(o: VtObject, x: number, y: number, depth: number) { for (const k of o.children) this.draw(k.id, x + k.x, y + k.y, depth + 1); }
  private region(o: VtObject, x: number, y: number, width: number, height: number) { if (isEnabled(o)) this.regions.push({ id: o.id, type: o.type, x, y, width, height }); }

  draw(id: number, x: number, y: number, depth = 0) {
    const o = resolve(this.pool, id), c = this.c;
    if (!o || depth > 16) return;
    const f = o.f, w = f.width ?? 0, h = f.height ?? 0;
    switch (o.type) {
      case T.container: if (!f.hidden) this.clipped(x, y, w, h, () => this.children(o, x, y, depth)); return;
      case T.button: {
        const plain = !!(f.options & 32), b = plain ? 0 : BORDER, down = this.o.held?.has(o.id) || (f.options & 3) === 3;
        this.region(o, x, y, w, h);
        this.clipped(x, y, w, h, () => {
          if (!(f.options & 8)) this.box(x, y, w, h, f.bg);
          if (!plain && !(f.options & 4)) { c.strokeStyle = this.colour(f.border); c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2); c.fillStyle = down ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.45)'; c.fillRect(x + 2, y + 2, w - 4, 2); c.fillRect(x + 2, y + 2, 2, h - 4); }
          this.children(o, x + b + (down ? 1 : 0), y + b + (down ? 1 : 0), depth);
          if (f.options & 16) { c.fillStyle = 'rgba(204,204,204,.6)'; c.fillRect(x, y, w, h); }
        });
        this.focus(o, x, y, w, h);
        return;
      }
      case T.inputBoolean: {
        const on = numberOf(this.pool, o);
        this.region(o, x, y, w, w);
        this.box(x, y, w, w, f.bg);
        const ink = this.colour(this.pool.get(f.font)?.f.colour ?? 0);
        c.strokeStyle = ink; c.lineWidth = 1; c.strokeRect(x + .5, y + .5, w - 1, w - 1);
        if (on) { c.lineWidth = Math.max(2, w / 8); c.beginPath(); c.moveTo(x + w * .2, y + w * .55); c.lineTo(x + w * .42, y + w * .78); c.lineTo(x + w * .82, y + w * .25); c.stroke(); }
        this.focus(o, x, y, w, w);
        return;
      }
      case T.inputString: case T.outputString: {
        const v = valueHolder(this.pool, o);
        this.field(o, x, y, vtText(v.bytes, charsetOf(this.pool, o)));
        return;
      }
      case T.inputNumber: case T.outputNumber: this.field(o, x, y, formatNumber(o, numberOf(this.pool, o))); return;
      case T.inputList: case T.outputList: {
        if (o.type === T.inputList) this.region(o, x, y, w, h);
        this.clipped(x, y, w, h, () => this.draw(o.items[numberOf(this.pool, o)] ?? NO_OBJECT, x, y, depth + 1));
        if (o.type === T.inputList) { c.fillStyle = '#666666'; c.beginPath(); c.moveTo(x + w - 10, y + h / 2 - 3); c.lineTo(x + w - 2, y + h / 2 - 3); c.lineTo(x + w - 6, y + h / 2 + 3); c.closePath(); c.fill(); }
        this.focus(o, x, y, w, h);
        return;
      }
      case T.line: if (this.pen(f.line)) { const down = !f.direction; c.beginPath(); c.moveTo(x, down ? y : y + h); c.lineTo(x + w, down ? y + h : y); c.stroke(); c.setLineDash([]); } return;
      case T.rectangle: {
        const inset = (this.pool.get(f.line)?.f.width ?? 0) / 2, [l, t, r, b] = [x + inset, y + inset, x + w - inset, y + h - inset];
        if (this.brush(f.fill, f.line)) c.fillRect(x, y, w, h);
        if (this.pen(f.line)) {
          const sides: [number, number, number, number][] = [[l, t, r, t], [r, t, r, b], [r, b, l, b], [l, b, l, t]];
          c.beginPath();
          sides.forEach(([a, p, q, s], i) => { if (!(f.suppress & 1 << i)) { c.moveTo(a, p); c.lineTo(q, s); } });
          c.stroke(); c.setLineDash([]);
        }
        return;
      }
      case T.ellipse: {
        const rx = w / 2, ry = h / 2, inset = (this.pool.get(f.line)?.f.width ?? 0) / 2, full = f.kind === 0 || f.start === f.end;
        const path = (d: number) => {
          c.beginPath();
          // Winkel in Schritten zu 2°, ab rechts gegen den Uhrzeigersinn
          if (full) c.ellipse(x + rx, y + ry, Math.max(0, rx - d), Math.max(0, ry - d), 0, 0, 2 * Math.PI);
          else { if (f.kind === 3) c.moveTo(x + rx, y + ry); c.ellipse(x + rx, y + ry, Math.max(0, rx - d), Math.max(0, ry - d), 0, -f.start * Math.PI / 90, -f.end * Math.PI / 90, true); if (f.kind >= 2) c.closePath(); }
        };
        if (f.kind !== 1 && this.brush(f.fill, f.line)) { path(0); c.fill(); }
        if (this.pen(f.line)) { path(inset); c.stroke(); c.setLineDash([]); }
        return;
      }
      case T.polygon: {
        const path = () => { c.beginPath(); o.points.forEach(([px, py], i) => i ? c.lineTo(x + px, y + py) : c.moveTo(x + px, y + py)); if (f.kind !== 3) c.closePath(); };
        if (f.kind !== 3 && this.brush(f.fill, f.line)) { path(); c.fill('evenodd'); }
        if (this.pen(f.line)) { path(); c.stroke(); c.setLineDash([]); }
        return;
      }
      case T.meter: this.meter(o, x, y); return;
      case T.linearBar: this.bar(o, x, y); return;
      case T.archedBar: this.arch(o, x, y); return;
      case T.picture: this.picture(o, x, y); return;
      case T.graphicsContext: case T.scaledGraphic:
        // Nicht unterstützt: sichtbar als leerer Rahmen statt still zu fehlen
        c.strokeStyle = '#999999'; c.lineWidth = 1; c.setLineDash([4, 4]); c.strokeRect(x + .5, y + .5, w - 1, h - 1); c.setLineDash([]);
        return;
    }
  }

  private focus(o: VtObject, x: number, y: number, w: number, h: number) { if (this.o.focus === o.id) { this.c.strokeStyle = '#f59e0b'; this.c.lineWidth = 2; this.c.strokeRect(x + 1, y + 1, w - 2, h - 2); } }

  /** Stift nach Linienattributen; false: nichts zu zeichnen */
  private pen(id: number) {
    const a = this.pool.get(id);
    if (!a || !a.f.width || !a.f.art) return false;
    const c = this.c, art = a.f.art, w = a.f.width;
    c.strokeStyle = this.colour(a.f.colour); c.lineWidth = w;
    // Muster aus 16 Pinselpunkten, der erste steht im höchsten Bit
    const runs: number[] = [];
    if (art !== 0xffff) for (let i = 0, last = -1; i < 16; i++) { const on = art >> 15 - i & 1; if (on !== last) { if (!runs.length && !on) runs.push(0); runs.push(0); last = on; } runs[runs.length - 1] += w; }
    if (runs.length % 2) runs.push(0);
    c.setLineDash(runs);
    return true;
  }
  private brush(id: number, line: number) {
    const a = this.pool.get(id);
    if (!a || a.f.kind === 0) return false;
    const picture = a.f.kind === 3 ? this.pool.get(a.f.pattern) : undefined, img = picture?.type === T.picture ? this.imageOf(picture) : undefined;
    this.c.fillStyle = (img && this.c.createPattern(img, 'repeat')) ?? this.colour(a.f.kind === 1 ? this.pool.get(line)?.f.colour ?? 0 : a.f.colour);
    return true;
  }

  /** Text- oder Zahlenfeld mit Grund, Ausrichtung und Umbruch */
  private field(o: VtObject, x: number, y: number, text: string) {
    const { width: w, height: h, options, justify, bg } = o.f, font = this.pool.get(o.f.font), input = isInput(o);
    if (input) this.region(o, x, y, w, h);
    if (!(options & 1)) this.box(x, y, w, h, bg);
    if (font) this.clipped(x, y, w, h, () => {
      const size = FONT_SIZES[font.f.size] ?? [8, 12], style = font.f.style, proportional = !!(style & STYLE.proportional), [cw, ch] = proportional ? [0, Math.max(8, font.f.size)] : size;
      const measure = this.prepare(cw, ch, style), number = o.type === T.inputNumber || o.type === T.outputNumber;
      if (number && options & 2 && text) { const room = Math.floor(w / (cw || measure('0'))) - text.length; if (room > 0) text = text.startsWith('-') ? '-' + '0'.repeat(room) + text.slice(1) : '0'.repeat(room) + text; }
      const lines = this.wrap(text, w, !number && !!(options & 2), measure), across = justify & 3, down = justify >> 2 & 3;
      let ty = y + (down === 1 ? (h - lines.length * ch) / 2 : down === 2 ? h - lines.length * ch : 0);
      for (const line of lines) {
        const shown = across ? line.trimEnd() : line, lw = measure(shown);
        this.text(shown, x + (across === 1 ? (w - lw) / 2 : across === 2 ? w - lw : 0), ty, cw, ch, style, this.colour(font.f.colour), this.colour(bg), lw);
        ty += ch;
      }
    });
    if (input) {
      this.c.strokeStyle = '#808080'; this.c.lineWidth = 1; this.c.strokeRect(x + .5, y + .5, w - 1, h - 1);
      this.focus(o, x, y, w, h);
    }
  }
  private prepare(cw: number, ch: number, style: number) {
    const c = this.c;
    c.font = `${style & STYLE.italic ? 'italic ' : ''}${style & STYLE.bold ? 'bold ' : ''}${ch}px ${cw ? 'ui-monospace, Consolas, "DejaVu Sans Mono", monospace' : 'system-ui, "Segoe UI", sans-serif'}`;
    return (s: string) => cw ? s.length * cw : c.measureText(s).width;
  }
  private wrap(text: string, w: number, auto: boolean, measure: (s: string) => number) {
    const out: string[] = [];
    for (const para of text.split(/\r\n|\n\r|\r|\n/)) {
      if (!auto) { out.push(para); continue; }
      let line = '';
      for (const word of para.trimEnd().split(/(?<= )/)) {
        if (line && measure((line + word).trimEnd()) > w) { out.push(line); line = ''; }
        // Ein Wort, das allein zu lang ist, bricht nach Zeichen um
        for (const ch of word) { if (line && ch !== ' ' && measure(line + ch) > w) { out.push(line); line = ''; } line += ch; }
      }
      out.push(line);
    }
    return out;
  }
  private text(s: string, x: number, y: number, cw: number, ch: number, style: number, ink: string, paper: string, width: number) {
    const c = this.c, hide = this.o.blink === false;
    if (hide && style & STYLE.hiddenFlashing) return;
    if (!!(style & STYLE.inverted) !== (hide && !!(style & STYLE.flashing))) { c.fillStyle = ink; c.fillRect(x, y, width, ch); ink = paper; }
    c.fillStyle = ink; c.textBaseline = 'alphabetic';
    const base = y + ch * .79;
    if (!cw) c.fillText(s, x, base);
    else {
      // Feste Zeichenbreite: die Schrift des Rechners auf die Breite des Terminals strecken
      const k = cw / (c.measureText('0').width || cw);
      c.save(); c.translate(x, base); c.scale(k, 1); c.fillText(s, 0, 0); c.restore();
    }
    c.fillStyle = ink;
    if (style & STYLE.underlined) c.fillRect(x, y + ch - Math.max(1, ch / 16), width, Math.max(1, ch / 16));
    if (style & STYLE.crossed) c.fillRect(x, y + ch / 2, width, Math.max(1, ch / 16));
  }

  // ---- Anzeigen ----

  private share(o: VtObject, v: number) { const { min, max } = o.f; return max === min ? 0 : Math.max(0, Math.min(1, (v - min) / (max - min))); }
  private target(o: VtObject) { return this.pool.get(o.f.targetVariable)?.f.value ?? o.f.target; }
  /** Winkel (Bogenmaß, Canvas: im Uhrzeigersinn) eines Anteils; clockwise: von min nach max im Uhrzeigersinn */
  private angle(o: VtObject, t: number, clockwise: boolean) {
    const s = o.f.start * 2, e = o.f.end * 2, span = ((e - s) % 360 + 360) % 360 || 360;
    return -(clockwise ? e - span * t : s + span * t) * Math.PI / 180;
  }
  private meter(o: VtObject, x: number, y: number) {
    const c = this.c, f = o.f, r = f.width / 2, cx = x + r, cy = y + r, cw = !!(f.options & 8), at = (t: number) => this.angle(o, t, cw);
    if (f.options & 2) { c.strokeStyle = this.colour(f.border); c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, r - .5, 0, 2 * Math.PI); c.stroke(); }
    c.strokeStyle = this.colour(f.arc); c.lineWidth = 2;
    if (f.options & 1) { c.beginPath(); c.arc(cx, cy, r * .88, at(0), at(1), !cw); c.stroke(); }
    if (f.options & 4) for (let i = 0; i < f.ticks; i++) { const a = at(f.ticks > 1 ? i / (f.ticks - 1) : 0); c.beginPath(); c.moveTo(cx + Math.cos(a) * r * .78, cy + Math.sin(a) * r * .78); c.lineTo(cx + Math.cos(a) * r * .88, cy + Math.sin(a) * r * .88); c.stroke(); }
    const a = at(this.share(o, numberOf(this.pool, o)));
    c.strokeStyle = this.colour(f.needle); c.lineWidth = 3; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * r * .74, cy + Math.sin(a) * r * .74); c.stroke();
  }
  private bar(o: VtObject, x: number, y: number) {
    const c = this.c, f = o.f, w = f.width, h = f.height, across = !!(f.options & 16), up = !!(f.options & 32), length = across ? w : h;
    const pos = (t: number) => across ? x + (up ? t : 1 - t) * length : y + (up ? 1 - t : t) * length;
    const mark = (t: number, a: number, b: number) => { const p = pos(t); c.beginPath(); if (across) { c.moveTo(p, y + h * a); c.lineTo(p, y + h * b); } else { c.moveTo(x + w * a, p); c.lineTo(x + w * b, p); } c.stroke(); };
    const t = this.share(o, numberOf(this.pool, o)), zero = pos(0), p = pos(t);
    c.fillStyle = c.strokeStyle = this.colour(f.colour);
    if (f.options & 8) { c.lineWidth = 2; mark(t, 0, 1); } else if (across) c.fillRect(Math.min(zero, p), y, Math.abs(p - zero), h); else c.fillRect(x, Math.min(zero, p), w, Math.abs(p - zero));
    c.lineWidth = 1;
    if (f.options & 4) for (let i = 0; i < f.ticks; i++) mark(f.ticks > 1 ? i / (f.ticks - 1) : 0, 0, .25);
    if (f.options & 1) c.strokeRect(x + .5, y + .5, w - 1, h - 1);
    if (f.options & 2) { c.strokeStyle = this.colour(f.targetColour); c.lineWidth = 2; mark(this.share(o, this.target(o)), 0, 1); }
  }
  private arch(o: VtObject, x: number, y: number) {
    const c = this.c, f = o.f, rx = f.width / 2, ry = f.height / 2, cx = x + rx, cy = y + ry, b = Math.min(f.barWidth || Math.min(rx, ry) / 4, rx, ry), cw = !!(f.options & 16), at = (t: number) => this.angle(o, t, cw);
    const ring = (a: number, e: number) => { c.beginPath(); c.ellipse(cx, cy, rx - 1, ry - 1, 0, a, e, !cw); c.ellipse(cx, cy, Math.max(0, rx - b), Math.max(0, ry - b), 0, e, a, cw); c.closePath(); };
    const spoke = (t: number) => { const a = at(t); c.beginPath(); c.moveTo(cx + Math.cos(a) * (rx - b), cy + Math.sin(a) * (ry - b)); c.lineTo(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); c.stroke(); };
    const t = this.share(o, numberOf(this.pool, o));
    c.fillStyle = c.strokeStyle = this.colour(f.colour); c.lineWidth = 2;
    if (f.options & 8) spoke(t); else if (t > 0) { ring(at(0), at(t)); c.fill(); }
    if (f.options & 1) { c.lineWidth = 1; ring(at(0), at(1)); c.stroke(); }
    if (f.options & 2) { c.strokeStyle = this.colour(f.targetColour); c.lineWidth = 3; spoke(this.share(o, this.target(o))); }
  }

  private imageOf(o: VtObject) {
    const px = picturePixels(o), rgba = new Uint8ClampedArray(px.length * 4), clear = o.f.options & 1 ? o.f.transparent : -1;
    px.forEach((p, i) => { const c = parseInt(this.colour(p).slice(1), 16); rgba.set([c >> 16, c >> 8 & 255, c & 255, p === clear ? 0 : 255], i * 4); });
    return (this.o.image ?? toImage)(rgba, o.f.actualWidth, o.f.actualHeight);
  }
  private picture(o: VtObject, x: number, y: number) {
    const { width: w, actualWidth: aw, actualHeight: ah, options } = o.f;
    if (!aw || !ah || (options & 2 && this.o.blink === false)) return;
    const img = this.imageOf(o);
    if (img) { this.c.imageSmoothingEnabled = false; this.c.drawImage(img, x, y, w, Math.round(ah * w / aw)); }
  }

  mask(id: number, size: number) {
    const m = this.pool.get(id);
    if (!m) return;
    this.box(0, 0, size, size, m.f.bg);
    this.clipped(0, 0, size, size, () => this.children(m, 0, 0, 0));
  }
  /** Tasten rechts neben der Maske, je Spalte so viele, wie hinpassen */
  keys(mask: number, x: number, height: number, key: number) {
    const set = this.pool.get(this.pool.get(mask)?.f.softKeys ?? NO_OBJECT), perColumn = Math.floor(height / (key + GAP)), list = softKeys(this.pool, mask);
    list.forEach((k, i) => {
      const kx = x + Math.floor(i / perColumn) * (key + GAP), ky = i % perColumn * (key + GAP);
      this.box(kx, ky, key, key, k?.f.bg ?? set?.f.bg ?? 0);
      if (!k) return;
      this.region(k, kx, ky, key, key);
      this.clipped(kx, ky, key, key, () => this.children(k, kx, ky, 0));
      this.c.strokeStyle = this.o.held?.has(k.id) ? '#f59e0b' : '#808080'; this.c.lineWidth = this.o.held?.has(k.id) ? 3 : 1; this.c.strokeRect(kx + 1, ky + 1, key - 2, key - 2);
    });
  }
}

/** Abstand der Tasten voneinander und von der Maske */
export const GAP = 8;
export const keyColumns = (pool: Pool, mask: number, height: number, key: number) => Math.ceil(softKeys(pool, mask).length / Math.floor(height / (key + GAP)));

/** Maske mit Tasten zeichnen; Rückgabe: bedienbare Flächen, spätere liegen oben */
export function drawMask(c: Ctx, pool: Pool, mask: number, size: number, key: number, options: VtDrawOptions = {}): VtRegion[] {
  const p = new Painter(c, pool, options);
  p.mask(mask, size);
  p.keys(mask, size + GAP, size, key);
  return p.regions;
}
