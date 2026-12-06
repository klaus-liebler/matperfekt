// Animationsfläche: Grafikobjekte, deren Eigenschaften Zahlen oder Formeln über Signale sind (anim/expr.ts).
// Die Fläche wird als JSON gespeichert (*.mpa.json, Skripte bauen sie mit Scene() in Ui.cs) und hier auf ein Canvas
// gezeichnet. Je Bild: step(env) nimmt neue Signalwerte (Spuren wachsen), draw() zeichnet.
import { asNumber, compile, template, type Compiled, type Env, type Value } from './expr';

/** Zahl, Text oder Formel (Text, der sich als Formel übersetzen lässt; Farben stehen in Anführungszeichen oder als #rrggbb) */
export type Prop = number | string;

export interface Common {
  id?: string;
  visible?: Prop;
  opacity?: Prop;
  fill?: Prop;
  stroke?: Prop;
  lineWidth?: Prop;
  dash?: number[];
  /** Klick: Text anzeigen (Erklärung) und/oder Signale setzen */
  onClick?: { text?: string; set?: Record<string, Prop> };
  /** Hinweis beim Darüberfahren */
  title?: string;
}
export type Shape = Common & (
  | { type: 'rect'; x: Prop; y: Prop; w: Prop; h: Prop; r?: Prop }
  | { type: 'circle'; x: Prop; y: Prop; r: Prop }
  | { type: 'ellipse'; x: Prop; y: Prop; rx: Prop; ry: Prop }
  | { type: 'line'; x1: Prop; y1: Prop; x2: Prop; y2: Prop }
  | { type: 'arrow'; x1: Prop; y1: Prop; x2: Prop; y2: Prop; head?: Prop }
  | { type: 'poly'; points: [Prop, Prop][]; closed?: boolean }
  /** SVG-Pfad (fest), in lokalen Koordinaten; mit Gruppe verschieben und drehen */
  | { type: 'path'; d: string }
  /** w: Zeilen umbrechen auf diese Breite, der Block steht dann senkrecht mittig um y; middle: Grundlinie in der Mitte */
  | { type: 'text'; x: Prop; y: Prop; text: string; size?: Prop; align?: 'left' | 'center' | 'right'; bold?: boolean; italic?: boolean; middle?: boolean; w?: Prop }
  /** x, y verschieben; rotate in Grad, um (0, 0) der Gruppe; scale, sx, sy strecken */
  | { type: 'group'; x?: Prop; y?: Prop; rotate?: Prop; scale?: Prop; sx?: Prop; sy?: Prop; children: Shape[] }
  /** Spur: merkt sich die letzten max Punkte (x, y); ein Wechsel von reset löscht sie */
  | { type: 'trace'; x: Prop; y: Prop; max?: number; reset?: Prop }
  /** Kachelmuster: children in jeder Zelle (Zellursprung = 0, 0), Raster dx × dy, verschoben um ox, oy; jede zweite Zeile um stagger versetzt */
  | { type: 'tile'; dx: Prop; dy: Prop; ox?: Prop; oy?: Prop; stagger?: Prop; children: Shape[] }
  | { type: 'image'; href: string; x: Prop; y: Prop; w: Prop; h: Prop }
  /** Behälter mit Füllstand 0 bis 1 */
  | { type: 'tank'; x: Prop; y: Prop; w: Prop; h: Prop; level: Prop }
  /** Zeigerinstrument: Wert von min bis max über 240° */
  | { type: 'gauge'; x: Prop; y: Prop; r: Prop; value: Prop; min?: Prop; max?: Prop; label?: string }
  /** Balken von unten, Wert von min bis max */
  | { type: 'bar'; x: Prop; y: Prop; w: Prop; h: Prop; value: Prop; min?: Prop; max?: Prop }
);

export interface Scene {
  /** Größe in Flächen-Einheiten; eingepasst ins Canvas, Ränder zeigen mehr vom Hintergrund */
  width: number;
  height: number;
  background?: string;
  /** Anfangswerte der Signale */
  signals?: Record<string, Value>;
  objects: Shape[];
}

const SHAPE_PROPS = ['x', 'y', 'w', 'h', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'head', 'size', 'rotate', 'scale', 'sx', 'sy', 'dx', 'dy', 'ox', 'oy', 'stagger',
  'level', 'value', 'min', 'max', 'visible', 'opacity', 'fill', 'stroke', 'lineWidth', 'reset'] as const;

/** Formel oder Farbe? '#ff0000', 'red', 'rgb(…)' sind Farben; alles andere wird als Formel übersetzt. */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|rgba|hsl|hsla)\(.*\))$/i;
function prop(v: Prop | undefined, color: boolean): Compiled | undefined {
  if (v === undefined) return undefined;
  if (typeof v === 'string' && color && COLOR.test(v.trim()) && !/^(true|false|pi|inf)$/.test(v.trim())) {
    // Ein einfacher Name ist eine Farbe, außer es ist ein Signal: das entscheidet sich erst beim Auswerten
    const name = v.trim(), f = ((env: Env) => (v.startsWith('#') || v.includes('(') || env[name] === undefined ? name : env[name]!)) as Compiled;
    f.names = []; // Farbname, kein Signal (ein gleichnamiges Signal gewinnt trotzdem)
    return f;
  }
  return compile(v);
}

interface Node {
  s: Shape;
  p: Partial<Record<(typeof SHAPE_PROPS)[number], Compiled>>;
  pts?: [Compiled, Compiled][];
  text?: Compiled;
  path?: Path2D;
  img?: HTMLImageElement;
  children?: Node[];
  trace?: { pts: number[]; reset?: Value };
}

function build(s: Shape): Node {
  const p: Node['p'] = {};
  for (const k of SHAPE_PROPS) {
    const v = (s as unknown as Record<string, Prop | undefined>)[k];
    if (v !== undefined) {
      try { p[k] = prop(v, k === 'fill' || k === 'stroke'); }
      catch (e) { throw new Error(`${s.id ?? s.type}, ${k}: ${(e as Error).message}`); }
    }
  }
  const n: Node = { s, p };
  if (s.type === 'poly') n.pts = s.points.map(([x, y]) => [compile(x), compile(y)]);
  if (s.type === 'text') n.text = template(s.text);
  if (s.type === 'path' && typeof Path2D !== 'undefined') n.path = new Path2D(s.d);
  if (s.type === 'group' || s.type === 'tile') n.children = s.children.map(build);
  if (s.type === 'trace') n.trace = { pts: [] };
  if (s.type === 'image' && typeof Image !== 'undefined') n.img = Object.assign(new Image(), { src: s.href });
  return n;
}

/** Alle Signalnamen, die eine Fläche benutzt (für die Eingänge des Blocks und die Prüfung) */
export function sceneSignals(scene: Scene): string[] {
  const out = new Set<string>();
  const walk = (n: Node) => {
    for (const f of Object.values(n.p)) f?.names.forEach(x => out.add(x));
    n.pts?.forEach(([a, b]) => [...a.names, ...b.names].forEach(x => out.add(x)));
    n.text?.names.forEach(x => out.add(x));
    n.children?.forEach(walk);
  };
  scene.objects.map(build).forEach(walk);
  for (const k of ['left', 'right', 'top', 'bottom', 't']) out.delete(k);
  return [...out];
}

/** Prüft eine Fläche: übersetzt alle Formeln, Fehler mit Objekt und Eigenschaft */
export function checkScene(scene: Scene): string | undefined {
  try {
    if (!(scene.width > 0 && scene.height > 0)) return 'width und height müssen größer als 0 sein';
    if (!Array.isArray(scene.objects)) return 'objects fehlt';
    scene.objects.forEach(build);
    return undefined;
  } catch (e) { return (e as Error).message; }
}

export class SceneView {
  private nodes: Node[];
  private env: Record<string, Value> = {};
  /** Lage der Fläche im Canvas: Pixel je Einheit und Verschiebung */
  private m = 1;
  private ox = 0;
  private oy = 0;
  /** Klickbare Objekte des letzten Bilds: Umriss in Pixeln */
  private hits: { n: Node; path: Path2D }[] = [];
  onClick?: (action: NonNullable<Common['onClick']>, id?: string) => void;

  constructor(readonly canvas: HTMLCanvasElement, readonly scene: Scene) {
    this.nodes = scene.objects.map(build);
    Object.assign(this.env, scene.signals ?? {});
    canvas.addEventListener('click', e => {
      const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) * (canvas.width / r.width), y = (e.clientY - r.top) * (canvas.height / r.height);
      const g = canvas.getContext('2d')!;
      // Die Umrisse stehen schon in Pixeln: ohne die Transformation des letzten Bilds prüfen
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      const hit = [...this.hits].reverse().find(h => g.isPointInPath(h.path, x, y) || g.isPointInStroke(h.path, x, y));
      g.restore();
      if (hit) this.onClick?.(hit.n.s.onClick!, hit.n.s.id);
    });
  }

  get values(): Readonly<Record<string, Value>> { return this.env; }

  /** Neue Signalwerte übernehmen; Spuren nehmen einen Punkt auf. */
  step(values: Record<string, Value>) {
    Object.assign(this.env, values);
    const walk = (ns: Node[]) => {
      for (const n of ns) {
        if (n.trace) {
          const r = n.p.reset?.(this.env);
          if (r !== n.trace.reset) { n.trace.reset = r; n.trace.pts.length = 0; }
          const x = asNumber(n.p.x!(this.env)), y = asNumber(n.p.y!(this.env));
          if (Number.isFinite(x) && Number.isFinite(y)) {
            n.trace.pts.push(x, y);
            const max = 2 * ((n.s as { max?: number }).max ?? 500);
            if (n.trace.pts.length > max) n.trace.pts.splice(0, n.trace.pts.length - max);
          }
        }
        if (n.children && n.s.type === 'group') walk(n.children);
      }
    };
    walk(this.nodes);
  }

  /** Spuren leeren, Signale auf die Anfangswerte */
  reset() {
    this.env = { ...(this.scene.signals ?? {}) };
    const walk = (ns: Node[]) => ns.forEach(n => { if (n.trace) n.trace.pts.length = 0; if (n.children) walk(n.children); });
    walk(this.nodes);
  }

  draw() {
    const c = this.canvas, dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d')!;
    const { width, height } = this.scene;
    this.m = Math.min(w / width, h / height);
    this.ox = (w - width * this.m) / 2;
    this.oy = (h - height * this.m) / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (this.scene.background) { g.fillStyle = this.scene.background; g.fillRect(0, 0, w, h); }
    g.translate(this.ox, this.oy);
    g.scale(this.m, this.m);
    // Sichtbarer Bereich in Flächen-Einheiten (größer als die Fläche, wenn das Canvas andere Proportionen hat)
    const env = { ...this.env, left: -this.ox / this.m, top: -this.oy / this.m, right: (w - this.ox) / this.m, bottom: (h - this.oy) / this.m };
    this.hits = [];
    paint(g, this.nodes, env, this.hits);
  }
}

/** Index nach einem Buchstaben: K_P, T_E, ω_D */
const INDEX = /([A-Za-zΔωφα])_([A-Za-z0-9∞%Σ]+)/g;

const n = (f: Compiled | undefined, env: Env, d = 0) => { if (!f) return d; const v = asNumber(f(env)); return Number.isFinite(v) ? v : d; };
const str = (f: Compiled | undefined, env: Env) => (f ? String(f(env)) : undefined);

function paint(g: CanvasRenderingContext2D, nodes: Node[], env: Env & { left: number; right: number; top: number; bottom: number }, hits: { n: Node; path: Path2D }[]) {
  for (const node of nodes) {
    const { s, p } = node;
    if (p.visible && !asNumber(p.visible(env))) continue;
    g.save();
    if (p.opacity) g.globalAlpha *= Math.min(1, Math.max(0, n(p.opacity, env, 1)));
    const fill = str(p.fill, env), stroke = str(p.stroke, env);
    g.lineWidth = n(p.lineWidth, env, 1.5);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (s.dash) g.setLineDash(s.dash);
    const finish = (path: Path2D, defFill?: string, defStroke?: string) => {
      const f = fill ?? defFill, k = stroke ?? defStroke;
      if (f && f !== 'none') { g.fillStyle = f; g.fill(path); }
      if (k && k !== 'none') { g.strokeStyle = k; g.stroke(path); }
      if (s.onClick) {
        // Umriss in Pixeln merken (für den Klick)
        const t = g.getTransform(), hp = new Path2D();
        hp.addPath(path, t);
        hits.push({ n: node, path: hp });
      }
    };
    const P = new Path2D();
    switch (s.type) {
      case 'rect': { const r = n(p.r, env); if (r > 0 && P.roundRect) P.roundRect(n(p.x, env), n(p.y, env), n(p.w, env), n(p.h, env), r); else P.rect(n(p.x, env), n(p.y, env), n(p.w, env), n(p.h, env)); finish(P, '#dcebf4', '#334'); break; }
      case 'circle': P.arc(n(p.x, env), n(p.y, env), Math.max(0, n(p.r, env)), 0, 2 * Math.PI); finish(P, undefined, '#334'); break;
      case 'ellipse': P.ellipse(n(p.x, env), n(p.y, env), Math.max(0, n(p.rx, env)), Math.max(0, n(p.ry, env)), 0, 0, 2 * Math.PI); finish(P, undefined, '#334'); break;
      case 'line': P.moveTo(n(p.x1, env), n(p.y1, env)); P.lineTo(n(p.x2, env), n(p.y2, env)); finish(P, undefined, '#334'); break;
      case 'arrow': {
        const [x1, y1, x2, y2] = [n(p.x1, env), n(p.y1, env), n(p.x2, env), n(p.y2, env)], head = n(p.head, env, 10), a = Math.atan2(y2 - y1, x2 - x1);
        if (x1 === x2 && y1 === y2) break;
        P.moveTo(x1, y1); P.lineTo(x2 - 0.6 * head * Math.cos(a), y2 - 0.6 * head * Math.sin(a));
        g.strokeStyle = stroke ?? '#334'; g.stroke(P);
        const H = new Path2D();
        H.moveTo(x2, y2);
        for (const q of [-1, 1]) H.lineTo(x2 - head * Math.cos(a) + q * 0.45 * head * Math.sin(a), y2 - head * Math.sin(a) - q * 0.45 * head * Math.cos(a));
        H.closePath();
        g.fillStyle = stroke ?? '#334'; g.fill(H);
        break;
      }
      case 'poly': {
        node.pts!.forEach(([x, y], i) => (i ? P.lineTo(n(x, env), n(y, env)) : P.moveTo(n(x, env), n(y, env))));
        if (s.closed) P.closePath();
        finish(P, undefined, '#334');
        break;
      }
      case 'path': if (node.path) finish(node.path, undefined, '#334'); break;
      case 'text': {
        const size = n(p.size, env, 14), font = (k: number) => `${s.italic ? 'italic ' : ''}${s.bold ? '600 ' : ''}${size * k}px system-ui, sans-serif`;
        g.fillStyle = fill ?? '#334';
        g.textAlign = 'left';
        g.textBaseline = s.middle || n(p.w, env) > 0 ? 'middle' : 'alphabetic';
        // K_P: Index tiefgestellt (wie in den Texten des Tutorials)
        const pieces = (t: string) => t.replace(INDEX, '$1\u0001$2\u0002').split(/(\u0001[^\u0002]*\u0002)/).filter(Boolean)
          .map(q => (q.startsWith('\u0001') ? { t: q.slice(1, -1), sub: true } : { t: q, sub: false }));
        const measure = (t: string) => pieces(t).reduce((sum, q) => { g.font = font(q.sub ? 0.75 : 1); return sum + g.measureText(q.t).width; }, 0);
        const line = (t: string, x: number, y: number) => {
          const wd = measure(t);
          x -= s.align === 'center' ? wd / 2 : s.align === 'right' ? wd : 0;
          for (const q of pieces(t)) { g.font = font(q.sub ? 0.75 : 1); g.fillText(q.t, x, y + (q.sub ? size * 0.25 : 0)); x += g.measureText(q.t).width; }
        };
        const text = String(node.text!(env)), x = n(p.x, env), y = n(p.y, env), w = n(p.w, env);
        if (!(w > 0)) { line(text, x, y); break; }
        const lines: string[] = [];
        for (const word of text.split(/\s+/).filter(Boolean)) {
          const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
          if (lines.length && measure(joined) <= w) lines[lines.length - 1] = joined;
          else lines.push(word);
        }
        lines.forEach((l, i) => line(l, x, y + (i - (lines.length - 1) / 2) * size * 1.25));
        break;
      }
      case 'group': {
        g.translate(n(p.x, env), n(p.y, env));
        if (p.rotate) g.rotate((n(p.rotate, env) * Math.PI) / 180);
        const k = n(p.scale, env, 1);
        g.scale(k * n(p.sx, env, 1), k * n(p.sy, env, 1));
        paint(g, node.children!, env, hits);
        break;
      }
      case 'trace': {
        const pts = node.trace!.pts;
        for (let i = 0; i < pts.length; i += 2) (i ? P.lineTo(pts[i], pts[i + 1]) : P.moveTo(pts[i], pts[i + 1]));
        g.strokeStyle = stroke ?? 'white'; g.stroke(P);
        break;
      }
      case 'tile': {
        const dx = n(p.dx, env), dy = n(p.dy, env), ox = n(p.ox, env), oy = n(p.oy, env), st = n(p.stagger, env);
        if (!(dx > 0 && dy > 0)) break;
        // Zellen, die den sichtbaren Bereich überdecken (der Ursprung der Zeichenfläche liegt bei 0, 0)
        const inv = g.getTransform().inverse();
        const corners = [[0, 0], [g.canvas.width, 0], [0, g.canvas.height], [g.canvas.width, g.canvas.height]].map(([x, y]) => inv.transformPoint({ x, y }));
        const x0 = Math.min(...corners.map(q => q.x)), x1 = Math.max(...corners.map(q => q.x)), y0 = Math.min(...corners.map(q => q.y)), y1 = Math.max(...corners.map(q => q.y));
        let cells = 0;
        for (let j = Math.floor((y0 - oy) / dy) - 1; j * dy + oy <= y1 + dy && cells < 4000; j++)
          for (let i = Math.floor((x0 - ox) / dx) - 2; i * dx + ox <= x1 + dx && cells < 4000; i++, cells++) {
            g.save();
            g.translate(i * dx + ox + (Math.abs(j) % 2) * st, j * dy + oy);
            paint(g, node.children!, env, hits);
            g.restore();
          }
        break;
      }
      case 'image': if (node.img?.complete) g.drawImage(node.img, n(p.x, env), n(p.y, env), n(p.w, env), n(p.h, env)); break;
      case 'tank': {
        const [x, y, w, h] = [n(p.x, env), n(p.y, env), n(p.w, env), n(p.h, env)], lv = Math.min(1, Math.max(0, n(p.level, env)));
        g.fillStyle = fill ?? '#4f9fd8';
        g.fillRect(x, y + h * (1 - lv), w, h * lv);
        g.strokeStyle = stroke ?? '#334'; g.lineWidth = n(p.lineWidth, env, 3);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + h); g.lineTo(x + w, y + h); g.lineTo(x + w, y); g.stroke();
        break;
      }
      case 'bar': {
        const [x, y, w, h] = [n(p.x, env), n(p.y, env), n(p.w, env), n(p.h, env)], lo = n(p.min, env, 0), hi = n(p.max, env, 1);
        const f = Math.min(1, Math.max(0, (n(p.value, env) - lo) / (hi - lo || 1)));
        g.fillStyle = '#eef1f5'; g.fillRect(x, y, w, h);
        g.fillStyle = fill ?? '#2563eb'; g.fillRect(x, y + h * (1 - f), w, h * f);
        g.strokeStyle = stroke ?? '#334'; g.strokeRect(x, y, w, h);
        break;
      }
      case 'gauge': {
        const [x, y, r] = [n(p.x, env), n(p.y, env), n(p.r, env)], lo = n(p.min, env, 0), hi = n(p.max, env, 1), v = n(p.value, env);
        const a0 = (150 * Math.PI) / 180, span = (240 * Math.PI) / 180, f = Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)));
        g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fillStyle = fill ?? 'white'; g.fill(); g.strokeStyle = stroke ?? '#334'; g.stroke();
        g.lineWidth = Math.max(1, r / 25);
        for (let k = 0; k <= 10; k++) {
          const a = a0 + (span * k) / 10;
          g.beginPath(); g.moveTo(x + r * 0.82 * Math.cos(a), y + r * 0.82 * Math.sin(a)); g.lineTo(x + r * 0.95 * Math.cos(a), y + r * 0.95 * Math.sin(a)); g.stroke();
        }
        const a = a0 + span * f;
        g.strokeStyle = '#dc2626'; g.lineWidth = Math.max(1.5, r / 15);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + r * 0.8 * Math.cos(a), y + r * 0.8 * Math.sin(a)); g.stroke();
        g.fillStyle = '#334'; g.textAlign = 'center'; g.font = `${Math.max(9, r / 4)}px system-ui, sans-serif`;
        g.fillText(`${+v.toPrecision(3)}`.replace('-', '−'), x, y + r * 0.55);
        if (s.label) g.fillText(s.label, x, y + r + Math.max(9, r / 4) + 4);
        break;
      }
    }
    g.restore();
  }
}
