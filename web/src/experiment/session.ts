// Zustand eines Versuchsbereichs (Ui.cs ↔ Oberfläche): Bedienelemente, Messwerte, Linienschreiber, Animationsflächen,
// Show(m), Diagramme und der Takt laufender Versuche (Live). Gemeinsam für Tutorials (tutorial/experiment.ts, eigener
// Worker) und den Skript-Editor (script/engine.ts, Worker der Skripte). Die Darstellung macht area.ts.
// Anfragen an den Worker gehen über post: höchstens eine unterwegs, Werte werden zusammengefasst.
import type { Figure, UiUpdate } from '../script/host';
import type { Scene } from '../anim/scene';
import type { Model } from '../engine/model';

export type ControlState =
  | { kind: 'slider'; name: string; min: number; max: number; value: number; unit: string; digits: number; log: boolean; enabled: boolean }
  | { kind: 'choice'; name: string; options: string[]; value: string; enabled: boolean }
  | { kind: 'toggle'; name: string; value: boolean; enabled: boolean }
  | { kind: 'button'; name: string; enabled: boolean }
  | { kind: 'handle'; name: string; enabled: boolean };

export interface StripState { id: number; title: string; window: number; xlabel: string; names: string[]; colors: string[]; styles: string[]; ylim: [number | null, number | null]; t: number[]; v: number[][]; bands: { y: [number, number]; color?: string }[] }
export interface Readout { name: string; text: string; ok?: boolean }
/** Was im Versuchsbereich steht, in der Reihenfolge des Skripts */
export type Item = { kind: 'scene'; id: number; weight: number; scene: Scene } | { kind: 'strip'; id: number } | { kind: 'figures' }
  /** Show(m) im Skript: das Modell als Blockschaltbild (nur ansehen) */
  | { kind: 'model'; model: Model; version: number };

/** Schickt eine Anfrage (JSON für Ui.Dispatch) an den Worker; false: gerade nicht möglich (Lauf, kein Worker) */
export type Post = (json: string) => boolean;

export class ExperimentSession {
  controls: ControlState[] = [];
  readouts: Readout[] = [];
  strips = new Map<number, StripState>();
  items: Item[] = [];
  figures: Figure[] = [];
  /** Signale für die Flächen (Signal() im Skript); die Ansicht holt sie je Bild ab */
  signals: Record<string, number | string> = {};
  /** Scene.Reset(): Zähler je Fläche, jede Ansicht setzt ihre Fläche einmal je Erhöhung zurück */
  sceneResets = new Map<number, number>();
  /** Interact wurde aufgerufen: Änderungen rechnen neu */
  interactive = false;
  /** Live: der Takt läuft (angehalten per halt() oder nach einem Fehler) */
  live = false;
  /** Live wurde angehalten (Stopp-Taste), der Zustand bleibt sichtbar */
  halted = false;
  error?: string;
  protected inFlight = false;
  private pending: { values: Record<string, unknown>; press: string[]; clicks: string[]; tick: number } = { values: {}, press: [], clicks: [], tick: 0 };
  private shown = 0;
  private lastTick = 0;
  private listeners = new Set<() => void>();
  private frameListeners = new Set<() => void>();
  /** OpenExperiment(id) im Skript: zu einem anderen Versuch wechseln (nur Tutorials) */
  onOpen?: (id: string) => void;

  constructor(protected post: Post = () => false) {}

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  /** Änderungen, die nur das nächste Bild betreffen (Signale, Linienschreiber), ohne den Aufbau zu ändern */
  onFrame(cb: () => void) { this.frameListeners.add(cb); return () => { this.frameListeners.delete(cb); }; }
  protected changed() { for (const l of this.listeners) l(); }

  /** Neuer Lauf: alles vergessen */
  reset() {
    Object.assign(this, { controls: [], readouts: [], items: [], figures: [], signals: {}, interactive: false, live: false, halted: false, error: undefined, inFlight: false, lastTick: 0 });
    this.strips = new Map();
    this.sceneResets = new Map();
    this.pending = { values: {}, press: [], clicks: [], tick: 0 };
    this.changed();
  }

  /** Eine Anfrage ist unterwegs (ihre Antwort kann noch Meldungen bringen) */
  get waiting() { return this.inFlight; }

  /** Gibt es etwas zu zeigen (außer Diagrammen, die der Skript-Editor selbst zeichnet)? */
  get visible() { return this.controls.some(c => c.kind !== 'handle') || this.readouts.length > 0 || this.items.some(i => i.kind !== 'figures'); }

  /** Diagramme eines Laufs oder einer Antwort */
  setFigures(f: Figure[]) {
    this.figures = f;
    if (f.length && !this.items.some(i => i.kind === 'figures')) this.items.push({ kind: 'figures' });
  }

  /** Show(m) im Skript (Tutorial): Modell als Blockschaltbild zeigen */
  showModel(model: Model) {
    const i = this.items.findIndex(x => x.kind === 'model'), item: Item = { kind: 'model', model, version: ++this.shown };
    if (i >= 0) this.items[i] = item; else this.items.push(item);
    this.changed();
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
        case 'interact': this.interactive = true; structural = true; break;
        case 'live': this.live = true; this.halted = false; structural = true; break;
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
        case 'scene-reset': this.sceneResets.set(u.id as number, (this.sceneResets.get(u.id as number) ?? 0) + 1); break;
        case 'open': this.onOpen?.(u.id as string); break;
        case 'signal': this.signals[name] = (u.value as number | string | null) ?? NaN; break;
      }
    }
    if (structural) this.changed();
    for (const l of this.frameListeners) l();
  }

  /** Wert eines Bedienelements aus der Oberfläche (Griffe: [x, y]) */
  set(name: string, value: unknown) {
    const c = this.controls.find(x => x.name === name);
    if (c && 'value' in c) (c as { value: unknown }).value = value;
    this.pending.values[name] = value;
    this.flush();
  }

  press(name: string) { this.pending.press.push(name); this.flush(); }

  /** Klick auf ein Objekt einer Fläche (OnClick im Skript) */
  click(id: string) { this.pending.clicks.push(id); this.flush(); }

  /**
   * Takt eines laufenden Versuchs zur Zeit now (ms, requestAnimationFrame): Mehrere Ansichten derselben Sitzung dürfen
   * takten, die Zeit zählt nur einmal. dt sammelt sich, solange eine Anfrage unterwegs ist (höchstens 0,1 s je Schritt).
   */
  tick(now: number) {
    const dt = this.lastTick ? Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000)) : 0;
    this.lastTick = now;
    if (!this.live || this.error) return;
    this.pending.tick = Math.min(0.1, this.pending.tick + dt);
    this.flush();
  }

  /** Live anhalten (Stopp-Taste im Skript-Editor, Workspace übergeben): keine Takte mehr, alles bleibt sichtbar */
  halt() {
    if (!this.live) return;
    this.live = false;
    this.halted = true;
    this.pending.tick = 0;
    this.changed();
  }

  /** Antwort des Workers auf eine Anfrage */
  answered(error?: string, figures?: Figure[]) {
    this.inFlight = false;
    if (error) { this.error = error; this.live = false; }
    if (figures) this.setFigures(figures);
    this.changed();
    this.flush();
  }

  /** Gesammelte Werte, Taster, Klicks und Takte schicken (nach einem Lauf auch, was währenddessen kam) */
  flush() {
    if (this.inFlight) return;
    const p = this.pending, hasValues = Object.keys(p.values).length > 0;
    let msg: Record<string, unknown> | undefined, clear = () => { p.values = {}; };
    if (p.press.length) { msg = { values: p.values, press: p.press[0] }; clear = () => { p.values = {}; p.press.shift(); }; }
    else if (p.clicks.length) { msg = { values: p.values, click: p.clicks[0] }; clear = () => { p.values = {}; p.clicks.shift(); }; }
    else if (hasValues && !this.live) msg = { values: p.values };
    else if (this.live && (p.tick > 0 || hasValues)) {
      // Im laufenden Versuch kommen Werte mit dem nächsten Takt; ohne Takt (pausiert) einzeln
      msg = p.tick > 0 ? { values: p.values, tick: p.tick } : { values: p.values };
      clear = () => { p.values = {}; p.tick = 0; };
    }
    if (!msg || !this.post(JSON.stringify(msg))) return;
    clear();
    this.inFlight = true;
  }
}
