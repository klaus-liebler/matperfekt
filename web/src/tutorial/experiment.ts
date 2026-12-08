// Ein laufender Versuch eines Tutorials: C#-Skript im eigenen Skript-Worker, Bedienelemente, Messwerte, Linienschreiber,
// Animationsflächen und Diagramme. Die Darstellung macht tutorial-app.ts; hier steht der Zustand und der Austausch
// mit dem Worker (Ui.cs ↔ script/worker.ts).
import type { Figure, UiUpdate } from '../script/host';
import type { FromWorker, ToWorker } from '../script/worker';
import type { Scene } from '../anim/scene';
import type { CompiledScript, LoadState } from '../csharp/dotnet';
import type { Model } from '../engine/model';

export type ControlState =
  | { kind: 'slider'; name: string; min: number; max: number; value: number; unit: string; digits: number; log: boolean; enabled: boolean }
  | { kind: 'choice'; name: string; options: string[]; value: string; enabled: boolean }
  | { kind: 'toggle'; name: string; value: boolean; enabled: boolean }
  | { kind: 'button'; name: string; enabled: boolean }
  | { kind: 'handle'; name: string; enabled: boolean };

export interface StripState { id: number; title: string; window: number; xlabel: string; names: string[]; colors: string[]; styles: string[]; ylim: [number | null, number | null]; t: number[]; v: number[][]; bands: { y: [number, number]; color?: string }[] }
export interface Readout { name: string; text: string; ok?: boolean }
/** Was im Experimentierbereich steht, in der Reihenfolge des Skripts */
export type Item = { kind: 'scene'; id: number; weight: number; scene: Scene } | { kind: 'strip'; id: number } | { kind: 'figures' }
  /** Show(m) im Skript: das Modell als Blockschaltbild (nur ansehen) */
  | { kind: 'model'; model: Model; version: number };

/** Schaltet zwischen Werten der Oberfläche und dem Worker: höchstens eine Anfrage unterwegs, Werte werden zusammengefasst. */
export class Experiment {
  controls: ControlState[] = [];
  readouts: Readout[] = [];
  strips = new Map<number, StripState>();
  items: Item[] = [];
  figures: Figure[] = [];
  /** Signale für die Flächen (Signal() im Skript); die Ansicht holt sie je Bild ab */
  signals: Record<string, number | string> = {};
  sceneResets = new Set<number>();
  live = false;
  interactive = false;
  error?: string;
  status = '';
  loading: LoadState = null;
  running = false;
  private worker?: Worker;
  private ids = 0;
  /** Anfrage des vorigen Versuchs, die beim Wechsel noch unterwegs war: ihre Meldungen gehören nicht zum neuen Versuch */
  private stale = 0;
  private inFlight = false;
  private pending: { values: Record<string, unknown>; press: string[]; clicks: string[]; tick: number; redraw: boolean } = { values: {}, press: [], clicks: [], tick: 0, redraw: false };
  private generation = 0;
  private shown = 0;
  private listeners = new Set<() => void>();
  /** Änderungen, die nur das nächste Bild betreffen (Signale, Linienschreiber), ohne die Seite neu aufzubauen */
  onFrame?: () => void;
  /** OpenExperiment(id) im Skript: zu einem anderen Versuch wechseln */
  onOpen?: (id: string) => void;

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private changed() { for (const l of this.listeners) l(); }

  private getWorker() {
    if (!this.worker) {
      this.worker = new Worker(new URL('../script/worker.ts', import.meta.url), { type: 'module', name: 'MatPerfekt-Tutorial' });
      this.worker.addEventListener('message', (e: MessageEvent<FromWorker>) => this.receive(e.data));
    }
    return this.worker;
  }

  /** Beginnt einen Versuch: alles Bisherige vergessen, Skript übersetzen und ausführen */
  start(source: string, compiled?: CompiledScript) {
    const gen = ++this.generation;
    // Der Worker arbeitet der Reihe nach: erst die laufende Anfrage (Takt des alten Versuchs), dann der neue Lauf
    this.stale = this.inFlight ? this.ids : 0;
    Object.assign(this, { controls: [], readouts: [], items: [], figures: [], signals: {}, live: false, interactive: false, error: undefined, running: true, inFlight: false });
    this.strips = new Map();
    this.sceneResets = new Set();
    this.pending = { values: {}, press: [], clicks: [], tick: 0, redraw: false };
    this.status = 'Versuch wird vorbereitet …';
    this.changed();
    this.getWorker().postMessage({ type: 'run', mode: 'script', source, base: document.baseURI, current: { stopTime: 10, step: 0.01, blocks: [], lines: [] }, csharp: '', figures: [], compiled } satisfies ToWorker);
    return gen;
  }

  private receive(m: FromWorker) {
    if (this.stale) {
      if (m.type === 'dispatched' && m.id === this.stale) this.stale = 0;
      if (m.type === 'dispatched' || m.type === 'ui' || m.type === 'show' || m.type === 'print') return;
    }
    switch (m.type) {
      case 'loading': this.loading = m.state; this.changed(); break;
      case 'progress': this.status = m.text; this.changed(); break;
      case 'print': if (m.kind === 'error') { this.error = m.text; this.changed(); } else console.info(m.text); break;
      case 'ui': this.apply(m.updates); break;
      case 'figures': this.setFigures(m.figures); this.changed(); break;
      case 'show': {
        const i = this.items.findIndex(x => x.kind === 'model'), item: Item = { kind: 'model', model: m.model, version: ++this.shown };
        if (i >= 0) this.items[i] = item; else this.items.push(item);
        this.changed();
        break;
      }
      case 'done': {
        this.running = false;
        this.status = '';
        if (!m.result.success) {
          const d = m.result.diagnostics.find(x => x.severity === 'error');
          this.error = m.result.error ?? (d ? `Zeile ${d.line}: ${d.message}` : 'Das Skript des Versuchs ließ sich nicht ausführen');
        }
        this.setFigures(m.figures);
        this.changed();
        this.flush();
        break;
      }
      case 'failed': this.running = false; this.error = m.message; this.changed(); break;
      case 'dispatched': {
        this.inFlight = false;
        if (m.error) { this.error = m.error; this.live = false; }
        if (m.figures) this.setFigures(m.figures);
        this.changed();
        this.flush();
        break;
      }
    }
  }

  private setFigures(f: Figure[]) {
    this.figures = f;
    if (f.length && !this.items.some(i => i.kind === 'figures')) this.items.push({ kind: 'figures' });
  }

  /** Meldungen aus Ui.cs übernehmen */
  apply(updates: UiUpdate[]) {
    let structural = false;
    for (const u of updates) {
      const name = u.name as string;
      switch (u.op) {
        case 'control': {
          const { op: _, ...rest } = u;
          const c = { ...rest, enabled: true } as unknown as ControlState;
          const i = this.controls.findIndex(x => x.name === name);
          if (i >= 0) this.controls[i] = c; else this.controls.push(c);
          structural = true;
          break;
        }
        case 'value': { const c = this.controls.find(x => x.name === name); if (c && 'value' in c) (c as { value: unknown }).value = u.value; structural = true; break; }
        case 'enable': { const c = this.controls.find(x => x.name === name); if (c) c.enabled = !!u.on; structural = true; break; }
        case 'interact': this.interactive = true; break;
        case 'live': this.live = true; structural = true; break;
        case 'redraw': this.readouts = []; structural = true; break;
        case 'readout': {
          const r = { name, text: u.text as string, ok: u.ok as boolean | undefined }, i = this.readouts.findIndex(x => x.name === name);
          if (i >= 0) this.readouts[i] = r; else this.readouts.push(r);
          structural = true;
          break;
        }
        case 'strip': {
          const id = u.id as number;
          this.strips.set(id, { id, title: u.title as string, window: u.window as number, xlabel: u.xlabel as string, names: u.names as string[], colors: u.colors as string[], styles: (u.styles as string[] | undefined) ?? [],
            ylim: u.ylim as [number | null, number | null], t: [], v: (u.names as string[]).map(() => []), bands: [] });
          if (!this.items.some(i => i.kind === 'strip' && i.id === id)) this.items.push({ kind: 'strip', id });
          structural = true;
          break;
        }
        case 'strip-add': {
          const s = this.strips.get(u.id as number);
          if (!s) break;
          const t = u.t as number;
          s.t.push(t);
          (u.v as (number | null)[]).forEach((v, k) => s.v[k]?.push(v ?? NaN));
          // Etwas mehr als das Fenster behalten, damit der linke Rand nicht springt
          let cut = 0;
          while (cut < s.t.length && s.t[cut] < t - s.window * 1.05) cut++;
          if (cut > 0) { s.t.splice(0, cut); s.v.forEach(v => v.splice(0, cut)); }
          break;
        }
        case 'strip-clear': { const s = this.strips.get(u.id as number); if (s) { s.t = []; s.v = s.v.map(() => []); } break; }
        case 'strip-band': { const s = this.strips.get(u.id as number); s?.bands.push({ y: [u.y0 as number, u.y1 as number], color: u.color as string | undefined }); break; }
        case 'scene': {
          const id = u.id as number, i = this.items.findIndex(x => x.kind === 'scene' && x.id === id), item: Item = { kind: 'scene', id, weight: u.weight as number, scene: u.scene as Scene };
          if (i >= 0) this.items[i] = item; else this.items.push(item);
          structural = true;
          break;
        }
        case 'scene-reset': this.sceneResets.add(u.id as number); break;
        case 'open': this.onOpen?.(u.id as string); break;
        case 'signal': this.signals[name] = (u.value as number | string | null) ?? NaN; break;
      }
    }
    if (structural) this.changed();
    this.onFrame?.();
  }

  /** Wert eines Bedienelements aus der Oberfläche */
  set(name: string, value: unknown) {
    const c = this.controls.find(x => x.name === name);
    if (c && 'value' in c) (c as { value: unknown }).value = value;
    this.pending.values[name] = value;
    this.flush();
  }

  press(name: string) { this.pending.press.push(name); this.flush(); }

  /** Klick auf ein Objekt einer Fläche (OnClick im Skript) */
  click(id: string) { this.pending.clicks.push(id); this.flush(); }

  /** Takt eines laufenden Versuchs; dt sammelt sich, solange eine Anfrage unterwegs ist (höchstens 0,1 s je Schritt) */
  tick(dt: number) {
    if (!this.live || this.running || this.error) return;
    this.pending.tick = Math.min(0.1, this.pending.tick + dt);
    this.flush();
  }

  private flush() {
    if (this.inFlight || this.running || !this.worker) return;
    const p = this.pending, hasValues = Object.keys(p.values).length > 0;
    let msg: Record<string, unknown> | undefined;
    if (p.press.length) { msg = { values: p.values, press: p.press.shift() }; p.values = {}; }
    else if (p.clicks.length) { msg = { values: p.values, click: p.clicks.shift() }; p.values = {}; }
    else if (hasValues && !this.live) { msg = { values: p.values }; p.values = {}; }
    else if (this.live && (p.tick > 0 || hasValues)) {
      // Im laufenden Versuch kommen Werte mit dem nächsten Takt; ohne Takt (pausiert) einzeln
      msg = p.tick > 0 ? { values: p.values, tick: p.tick } : { values: p.values };
      p.values = {};
      p.tick = 0;
    }
    if (!msg) return;
    this.inFlight = true;
    this.worker.postMessage({ type: 'dispatch', id: ++this.ids, json: JSON.stringify(msg) } satisfies ToWorker);
  }

  /** Bricht alles ab (Worker beenden), z. B. bei einem hängenden Skript */
  terminate() { this.worker?.terminate(); this.worker = undefined; this.running = false; this.inFlight = false; this.stale = 0; }
}
