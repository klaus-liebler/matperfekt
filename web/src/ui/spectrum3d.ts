// 3D-Spektrum als Wasserfall (three.js): rechts die Frequenz, nach hinten die Zeit, nach oben und als Farbe der Pegel.
// Neue Zeilen kommen vorn dazu. Wird erst beim Öffnen des Oszilloskops geladen (dynamischer import in osc-view.ts).
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, Line, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { colormapColor } from './plot3d';

/** Kasten: Breite (Frequenz), Höhe (Pegel), Tiefe (Zeit) */
const W = 12, H = 3.2, D = 9;
/** Farbtabelle; ganz unten abgedunkelt, damit der Boden hinter dem Signal zurücktritt */
const LUT = Array.from({ length: 256 }, (_, i) => { const [r, g, b] = colormapColor('turbo', i, -14, 255).match(/\d+/g)!.map(v => +v / 255 * (0.35 + 0.65 * Math.min(1, i / 40))); return new Color().setRGB(r, g, b, SRGBColorSpace); });
const VIEWS = { schraeg: [-7, 7.5, 12.5], vorn: [0, 1.6, 15.5], oben: [0, 20, 0.01] } as const;
export type View3D = keyof typeof VIEWS;
export interface Axes3D { span: number; bottom: number; top: number; seconds: number; label: string }

const hz = (f: number, span: number) => (span >= 1e6 ? `${+(f / 1e6).toFixed(3)}` : span >= 1e3 ? `${+(f / 1e3).toFixed(3)}` : `${f}`).replace('.', ',');
const unit = (span: number) => (span >= 1e6 ? 'MHz' : span >= 1e3 ? 'kHz' : 'Hz');

export class Spectrum3D {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(38, 1, 0.1, 100);
  private controls: OrbitControls;
  private pos: Float32Array; private col: Float32Array; private nor: Float32Array;
  private geo = new BufferGeometry();
  private front = new BufferGeometry();
  private frame = new Group();
  /** Beschriftung der Pegelachse; von oben läge sie übereinander */
  private levels: Sprite[] = [];
  /** Pegel, Zeile 0 ist die neueste */
  private db: Float32Array;
  private axes?: Axes3D;
  private pending = 0;
  private ro: ResizeObserver;

  constructor(private host: HTMLElement, private cols: number, private rows: number) {
    this.renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setClearColor(0x0b1220);
    host.append(this.renderer.domElement);
    this.db = new Float32Array(cols * rows).fill(-Infinity);
    this.pos = new Float32Array(cols * rows * 3); this.col = new Float32Array(cols * rows * 3); this.nor = new Float32Array(cols * rows * 3);
    const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
    for (let r = 0, q = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      this.pos[3 * i] = (c / (cols - 1) - 0.5) * W; this.pos[3 * i + 2] = (0.5 - r / (rows - 1)) * D;
      if (r + 1 < rows && c + 1 < cols) { index.set([i, i + 1, i + cols, i + 1, i + cols + 1, i + cols], q); q += 6; }
    }
    const attr = (a: Float32Array) => new BufferAttribute(a, 3).setUsage(DynamicDrawUsage);
    this.geo.setIndex(new BufferAttribute(index, 1));
    this.geo.setAttribute('position', attr(this.pos)); this.geo.setAttribute('color', attr(this.col)); this.geo.setAttribute('normal', attr(this.nor));
    const surface = new Mesh(this.geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: 2 }));
    surface.frustumCulled = false;
    this.front.setAttribute('position', attr(new Float32Array(cols * 3)));
    const line = new Line(this.front, new LineBasicMaterial({ color: 0xffffff }));
    line.frustumCulled = false;
    const sun = new DirectionalLight(0xffffff, 2.2); sun.position.set(-6, 10, 5);
    this.scene.add(surface, line, this.frame, sun, new HemisphereLight(0xffffff, 0x64748b, 1.7));
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI / 2; this.controls.minDistance = 4; this.controls.maxDistance = 40;
    this.controls.addEventListener('change', () => this.request());
    this.view('schraeg');
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  dispose() {
    this.ro.disconnect(); cancelAnimationFrame(this.pending); this.controls.dispose();
    this.clearFrame(); this.geo.dispose(); this.front.dispose();
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
  view(v: View3D) { this.camera.position.fromArray(VIEWS[v]); this.fit = v; this.resize(); }
  private fit: View3D = 'schraeg';

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // schmale Fläche: weiter öffnen, damit die ganze Breite ins Bild passt
    this.camera.fov = Math.min(75, 2 * Math.atan(Math.tan(19 * Math.PI / 180) * Math.max(1, 1.75 / this.camera.aspect)) * 180 / Math.PI);
    this.controls.target.set(0, this.fit === 'vorn' ? 1.3 : 0.2, 0);
    this.camera.updateProjectionMatrix(); this.controls.update();
    this.request();
  }
  private request() { if (!this.pending) this.pending = requestAnimationFrame(() => { this.pending = 0; for (const s of this.levels) s.visible = this.controls.getPolarAngle() > 0.35; this.renderer.render(this.scene, this.camera); }); }

  clear() { this.db.fill(-Infinity); this.build(); }
  push(row: Float32Array) { this.db.copyWithin(this.cols, 0, this.cols * (this.rows - 1)); this.db.set(row, 0); this.build(); }

  setAxes(a: Axes3D) {
    if (this.axes && (Object.keys(a) as (keyof Axes3D)[]).every(k => a[k] === this.axes![k])) return;
    // andere Frequenz- oder Zeitachse: alte Zeilen passen nicht mehr
    const stale = !this.axes || a.span !== this.axes.span || a.seconds !== this.axes.seconds || a.label !== this.axes.label;
    this.axes = a;
    this.box();
    if (stale) this.clear(); else this.build();
  }

  /** Höhen, Farben und Normalen aus den Pegeln */
  private build() {
    if (!this.axes) return;
    const { cols, rows, pos, col, nor, db } = this, { bottom, top } = this.axes, f = 1 / (top - bottom), dx = W / (cols - 1), dz = D / (rows - 1);
    for (let i = 0; i < db.length; i++) {
      const v = Math.max(0, Math.min(1, (db[i] - bottom) * f)), c = LUT[Math.round(v * 255)];
      pos[3 * i + 1] = v * H; col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, y = (j: number) => pos[3 * j + 1];
      const nx = (y(c ? i - 1 : i) - y(c + 1 < cols ? i + 1 : i)) / (2 * dx), nz = (y(r + 1 < rows ? i + cols : i) - y(r ? i - cols : i)) / (2 * dz), l = Math.hypot(nx, 1, nz);
      nor[3 * i] = nx / l; nor[3 * i + 1] = 1 / l; nor[3 * i + 2] = nz / l;
    }
    const edge = this.front.getAttribute('position') as BufferAttribute;
    (edge.array as Float32Array).set(pos.subarray(0, cols * 3));
    for (let c = 0; c < cols; c++) (edge.array as Float32Array)[3 * c + 1] += 0.015;
    edge.needsUpdate = true;
    for (const n of ['position', 'color', 'normal']) this.geo.getAttribute(n).needsUpdate = true;
    this.request();
  }

  private clearFrame() {
    for (const o of [...this.frame.children]) {
      this.frame.remove(o);
      if (o instanceof Sprite) { o.material.map?.dispose(); o.material.dispose(); } else if (o instanceof LineSegments) { o.geometry.dispose(); (o.material as LineBasicMaterial).dispose(); }
    }
  }
  /** Gitter auf Boden, Rückwand und linker Wand, Beschriftung */
  private box() {
    this.clearFrame(); this.levels = [];
    const a = this.axes!, p: number[] = [], x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
    const seg = (...v: number[]) => { p.push(...v); };
    for (let k = 0; k <= 5; k++) {
      const x = x0 + W * k / 5;
      seg(x, 0, z0, x, 0, z1 + 0.25, x, 0, z0, x, H, z0);
      this.label(hz(a.span * k / 5, a.span), x, -0.1, z1 + 0.75);
    }
    this.label(`Frequenz in ${unit(a.span)}`, 0, -0.3, z1 + 1.9);
    for (let k = 0; k <= 5; k++) {
      const z = z1 - D * k / 5;
      seg(x0, 0, z, x1 + 0.25, 0, z, x0, 0, z, x0, H, z);
      this.label(k ? `−${String(+(a.seconds * k / 5).toFixed(1)).replace('.', ',')} s` : 'jetzt', x1 + 0.85, 0, z);
    }
    const step = a.top - a.bottom > 60 ? 20 : 10;
    for (let v = a.bottom; v <= a.top; v += step) {
      const y = (v - a.bottom) / (a.top - a.bottom) * H;
      seg(x0, y, z0, x1, y, z0, x0, y, z0, x0, y, z1);
      if (v > a.bottom) this.levels.push(this.label(String(v).replace('-', '−'), x0 - 0.45, y, z1));
    }
    this.levels.push(this.label('dBV', x0 - 0.45, H + 0.5, z1));
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    this.frame.add(new LineSegments(g, new LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 })));
    this.request();
  }
  private label(text: string, x: number, y: number, z: number): Sprite {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, font = '600 44px system-ui, sans-serif';
    g.font = font;
    c.width = Math.ceil(g.measureText(text).width) + 12; c.height = 60;
    g.font = font; g.fillStyle = '#dbe4f0'; g.textBaseline = 'middle'; g.fillText(text, 6, 31);
    const map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace;
    const s = new Sprite(new SpriteMaterial({ map, transparent: true, depthTest: false }));
    s.position.copy(new Vector3(x, y, z)); s.scale.set(c.width / 60 * 0.42, 0.42, 1);
    this.frame.add(s);
    return s;
  }
}
