// 3D-Ansicht eines Mehrkörpersystems (wie der Mechanics Explorer): Doppelklick auf den Block „Welt“ öffnet sie.
// Daten: der verborgene Scope „~mehrkoerper:ansicht:<Welt>“ (dotnet/…/Simulation/Multibody.cs), je Körper 13 Kanäle:
// Nummer des Körpers unter allen MbSolid des Modells, Ursprung xyz in der Welt, Drehmatrix zeilenweise (Spalten = Körperachsen).
// Form, Abmessungen und Farbe kommen aus den Blockparametern. Gezeichnet wird in Parallelprojektion wie plot3d (view(az, el),
// z nach oben), Flächen flach schattiert und nach der Tiefe sortiert (Maleralgorithmus); Rückseiten fallen weg.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import type { ScopeWindowState } from '../engine/model';
import type { Ctx2D } from './scope';

/** Form wie im Block „Körper“: 0 Quader [a b c], 1 Zylinder [r l] längs z, 2 Kugel [r] */
export interface MbShape { form: number; dim: number[]; color: string }
/** Körper zu einem Zeitpunkt: Form, Ursprung p und Drehmatrix R (zeilenweise, Spalten = Körperachsen in der Welt) */
export interface MbPose { shape: MbShape; p: number[]; R: number[] }
export interface MbData { t: number[]; view: number[][]; shapes: MbShape[] }
/** Blickrichtung wie MATLABs view(az, el) in Grad, zoom 1 = alles passt hinein */
export interface MbCamera { az: number; el: number; zoom: number }

export const VIEW_CHANNELS = 13;
export const DEFAULT_CAMERA: MbCamera = { az: -37.5, el: 30, zoom: 1 };

/** Lage aller Körper im Abtastschritt k */
export function posesAt(d: MbData, k: number): MbPose[] {
  const out: MbPose[] = [];
  for (let c = 0; c + VIEW_CHANNELS <= d.view.length; c += VIEW_CHANNELS) {
    const at = (i: number) => d.view[c + i]?.[k] ?? NaN, shape = d.shapes[Math.round(at(0))];
    if (!shape) continue;
    out.push({ shape, p: [at(1), at(2), at(3)], R: Array.from({ length: 9 }, (_, i) => at(4 + i)) });
  }
  return out;
}

/** Flächen einer Form im Körperrahmen (Mittelpunkt im Ursprung); jede Fläche ein Polygon */
export function meshOf(s: MbShape): number[][][] {
  const [a = 0.1, b = 0.1, c = 0.1] = s.dim;
  if (s.form === 1) {
    const r = a, h = b / 2, n = 24, ring = (z: number) => Array.from({ length: n }, (_, i) => [r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n), z]);
    const lo = ring(-h), hi = ring(h);
    return [...lo.map((_, i) => [lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]]), [...hi], [...lo].reverse()];
  }
  if (s.form === 2) {
    const r = a, nl = 10, nu = 18, p = (i: number, j: number) => {
      const th = Math.PI * i / nl, ph = 2 * Math.PI * j / nu;
      return [r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph), r * Math.cos(th)];
    };
    const f: number[][][] = [];
    for (let i = 0; i < nl; i++) for (let j = 0; j < nu; j++) f.push([p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)]);
    return f;
  }
  const x = a / 2, y = b / 2, z = c / 2, v = (i: number) => [i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z];
  return [[0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6], [0, 1, 3, 2], [4, 6, 7, 5]].map(q => q.map(v));
}

const world = (o: MbPose, v: number[]) => [0, 1, 2].map(i => o.p[i] + o.R[3 * i] * v[0] + o.R[3 * i + 1] * v[1] + o.R[3 * i + 2] * v[2]);
/** Größe einer Form (Radius der umschließenden Kugel) */
const radius = (s: MbShape) => s.form === 0 ? Math.hypot(...s.dim.slice(0, 3)) / 2 : s.form === 1 ? Math.hypot(s.dim[0], s.dim[1] / 2) : s.dim[0];

/** Raum, den die Körper über die ganze Simulation einnehmen: Mittelpunkt und Radius (die Ansicht springt beim Abspielen nicht) */
export function extent(d: MbData): { c: number[]; r: number } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], n = d.t.length || 1;
  const step = Math.max(1, Math.floor(n / 200));
  for (let k = 0; k < n; k += step) for (const o of posesAt(d, k)) {
    const s = radius(o.shape);
    for (let i = 0; i < 3; i++) if (Number.isFinite(o.p[i])) { lo[i] = Math.min(lo[i], o.p[i] - s); hi[i] = Math.max(hi[i], o.p[i] + s); }
  }
  for (let i = 0; i < 3; i++) if (!(lo[i] <= hi[i])) { lo[i] = -0.5; hi[i] = 0.5; }
  // Weltursprung immer mit im Bild (Achsenkreuz)
  for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], 0); hi[i] = Math.max(hi[i], 0); }
  return { c: lo.map((l, i) => (l + hi[i]) / 2), r: Math.max(1e-3, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2) };
}

const shade = (hex: string, f: number) => `rgb(${[1, 3, 5].map(i => Math.round(Math.min(255, parseInt(hex.slice(i, i + 2), 16) * f))).join(',')})`;

/** Zeichnet die Körper; Rückgabe: Zahl der gemalten Flächen (für Tests) */
export function paintMechanics(g: Ctx2D, w: number, h: number, poses: MbPose[], cam: MbCamera, box: { c: number[]; r: number }, dark = true): number {
  const az = cam.az * Math.PI / 180, el = cam.el * Math.PI / 180, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const right = [ca, sa, 0], up = [-se * sa, se * ca, ce], eye = [ce * sa, -ce * ca, se];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const scale = cam.zoom * Math.min(w, h) / (2.1 * box.r);
  const P = (v: number[]) => { const d = [v[0] - box.c[0], v[1] - box.c[1], v[2] - box.c[2]]; return [w / 2 + scale * dot(d, right), h / 2 - scale * dot(d, up), dot(d, eye)]; };
  g.fillStyle = dark ? '#11151c' : '#ffffff'; g.fillRect(0, 0, w, h);

  // Achsenkreuz am Weltursprung (x rot, y grün, z blau)
  const L = box.r * 0.35, o = P([0, 0, 0]);
  g.lineWidth = 2;
  ([['#ef4444', [L, 0, 0], 'x'], ['#22c55e', [0, L, 0], 'y'], ['#3b82f6', [0, 0, L], 'z']] as const).forEach(([col, v, name]) => {
    const e = P(v as unknown as number[]);
    g.strokeStyle = col; g.beginPath(); g.moveTo(o[0], o[1]); g.lineTo(e[0], e[1]); g.stroke();
    g.fillStyle = col; g.font = '11px system-ui'; g.fillText(name, e[0] + 3, e[1] - 3);
  });

  // Flächen aller Körper, nach Tiefe sortiert
  const light = [eye[0] + 0.4 * up[0] - 0.3 * right[0], eye[1] + 0.4 * up[1] - 0.3 * right[1], eye[2] + 0.4 * up[2] - 0.3 * right[2]];
  const ln = Math.hypot(...light), faces: { depth: number; pts: number[][]; color: string }[] = [];
  for (const pose of poses) {
    if (!pose.p.every(Number.isFinite)) continue;
    for (const f of meshOf(pose.shape)) {
      const wv = f.map(v => world(pose, v));
      // Normale nach Newell, nach außen gerichtet (alle Formen sind konvex, Mittelpunkt im Ursprung des Körpers)
      const n = [0, 0, 0], m = [0, 0, 0];
      wv.forEach((a, i) => { const b = wv[(i + 1) % wv.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); for (let k = 0; k < 3; k++) m[k] += a[k] / wv.length; });
      const out = [m[0] - pose.p[0], m[1] - pose.p[1], m[2] - pose.p[2]], nl = Math.hypot(...n) || 1;
      if (dot(n, out) < 0) for (let k = 0; k < 3; k++) n[k] = -n[k];
      if (dot(n, eye) <= 0) continue;
      const pts = wv.map(P), lum = 0.35 + 0.65 * Math.max(0, dot(n, light) / (nl * ln));
      faces.push({ depth: pts.reduce((s, p) => s + p[2], 0) / pts.length, pts, color: shade(pose.shape.color, lum) });
    }
  }
  faces.sort((a, b) => a.depth - b.depth);
  g.lineWidth = 0.6;
  for (const f of faces) {
    g.beginPath(); f.pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
    g.fillStyle = f.color; g.fill(); g.strokeStyle = f.color; g.stroke();
  }
  return faces.length;
}

/** Fenster der 3D-Ansicht: frei verschiebbar wie ein Scope, Ziehen dreht, Mausrad zoomt, Abspielen in Echtzeit */
@customElement('mechanics-window')
export class MechanicsWindow extends LitElement {
  @property({ attribute: false }) data: MbData = { t: [], view: [], shapes: [] };
  @property() name = '';
  @property() status = '';
  @property({ attribute: false }) pos: ScopeWindowState = { x: 40, y: 40, w: 520, h: 420 };
  /** Schrittweise oder in Echtzeit: immer den neuesten Stand zeigen */
  @property({ type: Boolean }) stepping = false;
  onCommand: (c: 'run' | 'forward' | 'back' | 'stop') => void = () => {};
  onClose: () => void = () => {};
  onState: (s: ScopeWindowState) => void = () => {};
  /** Gezeigter Abtastschritt; undefined: der letzte */
  @state() at?: number;
  @state() private playing = false;
  @state() private size: 'normal' | 'max' = 'normal';
  @query('canvas') private canvas?: HTMLCanvasElement;
  /** Zahl der zuletzt gemalten Flächen (für Tests) */
  faces = 0;
  private box?: { c: number[]; r: number };
  private boxOf?: MbData;
  private ro = new ResizeObserver(() => this.draw());
  private raf = 0;

  get camera(): MbCamera { const v = this.pos.view3d; return v ? { az: v[0], el: v[1], zoom: v[2] } : DEFAULT_CAMERA; }
  private set camera(c: MbCamera) { this.pos = { ...this.pos, view3d: [c.az, c.el, c.zoom] }; }

  protected createRenderRoot() { return this; }
  protected firstUpdated() { this.ro.observe(this); this.addEventListener('mousedown', () => this.front()); }
  protected updated() { this.draw(); }
  front() { this.style.zIndex = String(1 + Math.max(0, ...[...this.ownerDocument.querySelectorAll<HTMLElement>('scope-window, mechanics-window')].filter(w => w !== this).map(w => +w.style.zIndex))); }
  close() { this.ro.disconnect(); cancelAnimationFrame(this.raf); this.remove(); }

  /** Abtastschritt, der gerade zu sehen ist */
  get index() { const n = this.data.t.length; return this.at === undefined || this.stepping ? n - 1 : Math.min(this.at, n - 1); }

  private draw() {
    const c = this.canvas;
    if (!c?.clientWidth) return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d')!; g.scale(dpr, dpr);
    if (this.boxOf !== this.data || !this.box) { this.box = extent(this.data); this.boxOf = this.data; }
    const k = this.index;
    this.faces = k >= 0 ? paintMechanics(g, w, h, posesAt(this.data, k), this.camera, this.box) : 0;
  }

  private play() {
    if (this.playing) { this.playing = false; cancelAnimationFrame(this.raf); return; }
    const t = this.data.t;
    if (t.length < 2) return;
    let k = this.at === undefined || this.at >= t.length - 1 ? 0 : this.at;
    const t0 = t[k], start = performance.now();
    this.playing = true;
    const tick = () => {
      const now = t0 + (performance.now() - start) / 1000;
      while (k < t.length - 1 && t[k + 1] <= now) k++;
      this.at = k;
      if (k >= t.length - 1) { this.playing = false; this.at = undefined; return; }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private drag(e: MouseEvent, move: (dx: number, dy: number) => void, done = () => {}) {
    e.preventDefault();
    const w = this.ownerDocument.defaultView!, m = (ev: MouseEvent) => move(ev.clientX - e.clientX, ev.clientY - e.clientY);
    const up = () => { w.removeEventListener('mousemove', m); w.removeEventListener('mouseup', up); done(); };
    w.addEventListener('mousemove', m); w.addEventListener('mouseup', up);
  }
  private moveWindow(e: MouseEvent, resize: boolean) {
    if (e.button || this.size === 'max' || (e.target as Element).closest('button')) return;
    const p = this.pos, box = this.parentElement!;
    this.drag(e, (dx, dy) => {
      this.pos = resize ? { ...p, w: Math.max(320, p.w + dx), h: Math.max(240, p.h + dy) }
        : { ...p, x: Math.max(0, Math.min(box.clientWidth - 80, p.x + dx)), y: Math.max(0, Math.min(box.clientHeight - 30, p.y + dy)) };
    }, () => { if (this.pos !== p) this.onState(this.pos); });
  }
  private rotate(e: MouseEvent) {
    if (e.button) return;
    const c = this.camera;
    this.drag(e, (dx, dy) => (this.camera = { ...c, az: ((c.az - dx * 0.5 + 540) % 360) - 180, el: Math.max(-90, Math.min(90, c.el + dy * 0.5)) }), () => this.onState(this.pos));
  }
  private wheel(e: WheelEvent) {
    e.preventDefault();
    const c = this.camera;
    this.camera = { ...c, zoom: Math.max(0.1, Math.min(20, c.zoom * Math.exp(-e.deltaY / 500))) };
    this.onState(this.pos);
  }
  private look(az: number, el: number) { this.camera = { az, el, zoom: 1 }; this.onState(this.pos); }

  render() {
    const { x, y, w, h } = this.pos, full = this.size === 'max', n = this.data.t.length, k = this.index;
    Object.assign(this.style, full ? { left: '0', top: '0', width: '100%', height: '100%' } : { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const b = (label: string, title: string, run: () => void, on = false, disabled = false) =>
      html`<button class=${on ? 'on' : ''} title=${title} aria-label=${title} ?disabled=${disabled} @click=${run}>${label}</button>`;
    return html`
      <header @mousedown=${(e: MouseEvent) => this.moveWindow(e, false)} @dblclick=${() => (this.size = full ? 'normal' : 'max')}>
        <b>${this.name}</b>
        ${b('□', 'Maximieren', () => (this.size = full ? 'normal' : 'max'))}
        ${b('×', 'Schließen', () => this.onClose())}</header>
      <nav>
        ${b('▶', 'Simulieren', () => this.onCommand('run'))}
        ${b(this.playing ? 'Pause' : 'Abspielen', this.playing ? 'Anhalten' : 'Abspielen in Echtzeit', () => this.play(), this.playing, n < 2 || this.stepping)}
        <input type="range" class="mw-time" min="0" max=${Math.max(0, n - 1)} .value=${String(Math.max(0, k))} ?disabled=${this.stepping || n < 2}
          title="Zeitpunkt" @input=${(e: Event) => { this.playing = false; cancelAnimationFrame(this.raf); const v = +(e.target as HTMLInputElement).value; this.at = v >= n - 1 ? undefined : v; }}>
        <span class="mw-t">${n ? `t = ${this.data.t[k].toFixed(3)} s` : ''}</span>
        <i></i>
        ${b('Iso', 'Schräg von vorn oben', () => this.look(-37.5, 30))}
        ${b('Vorn', 'Blick längs +y (x nach rechts, z nach oben)', () => this.look(0, 0))}
        ${b('Seite', 'Blick längs −x (y nach rechts, z nach oben)', () => this.look(90, 0))}
        ${b('Oben', 'Blick von oben (x nach rechts, y nach oben)', () => this.look(0, 90))}
      </nav>
      <div class="sw-plot"><canvas title="Ziehen dreht, Mausrad zoomt" @mousedown=${(e: MouseEvent) => this.rotate(e)} @wheel=${(e: WheelEvent) => this.wheel(e)}></canvas></div>
      <footer>${this.status}</footer>
      ${full ? nothing : html`<span class="sw-grip" @mousedown=${(e: MouseEvent) => this.moveWindow(e, true)}></span>`}`;
  }
}
