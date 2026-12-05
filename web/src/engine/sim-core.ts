// Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation), gerechnet in einem eigenen Web Worker (sim-worker.ts).
// Der Haupt-Thread schickt das Modell mit ausgerechneten Parametern und bekommt die Signale als Zahlenblock zurück.
import { resolve } from './block';
import { ioPins, toOutput, type IoPin, type Recording } from './io';
import { byType } from './library';
import { structure, type Hardware, type LiveRun } from './realtime';
import { SimulationError, type SimResult } from './simulator';
import type { Model } from './model';
import type { SimRequest, SimReply } from './sim-worker';

const KEY = 'matperfekt.simcore';
/** Schalter: C#-Kern statt TypeScript-Simulator. In der Konsole: mp.simCore('cs') bzw. mp.simCore('ts') */
export const csCore = () => (globalThis.localStorage?.getItem(KEY) ?? 'ts') === 'cs';
export function setSimCore(core: 'cs' | 'ts') { localStorage.setItem(KEY, core); }

/** Modell, wie es der C#-Kern liest: jeder Parameter als Zahl oder Vektor, auch die Vorgabewerte */
export function coreModel(m: Model): string {
  return JSON.stringify({
    stopTime: m.stopTime, step: m.step, solver: m.solver ?? 'rk4',
    blocks: m.blocks.map(b => { const bt = byType.get(b.type); return { id: b.id, type: b.type, ...(bt ? resolve(bt, b.params) : { p: {}, v: {} }) }; }),
    lines: m.lines.map(l => ({ from: l.from, to: l.to })),
  }, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v)); // "Infinity" und "NaN" liest .NET als Zahl
}

export interface Header {
  error?: string; blockId?: string | null;
  from: number; n: number; done: boolean;
  scopes: { id: string; channels: number }[];
  recorded: string[];
  probe?: { id: string; n: number }[];
}

/** Hängt die Schritte aus data an res an (oder legt res an). Gegenstück: SimPacking.Pack in C#. */
export function unpack(h: Header, data: Float64Array, res: SimResult = { t: [], scopes: new Map(), recorded: new Map() }): SimResult {
  if (h.error !== undefined) throw new SimulationError(h.error, h.blockId ?? undefined);
  let k = 0;
  const take = (into: number[]) => { for (let i = 0; i < h.n; i++) into.push(data[k + i]); k += h.n; };
  take(res.t);
  for (const s of h.scopes) {
    let ch = res.scopes.get(s.id);
    if (!ch) res.scopes.set(s.id, ch = Array.from({ length: s.channels }, () => []));
    ch.forEach(take);
  }
  for (const id of h.recorded) {
    let y = res.recorded.get(id);
    if (!y) res.recorded.set(id, y = []);
    take(y);
  }
  if (h.probe) {
    res.probe = new Map();
    for (const p of h.probe) { res.probe.set(p.id, Array.from(data.subarray(k, k + p.n))); k += p.n; }
  }
  return res;
}

/** Messung vom Gerät für den Worker */
const recordingJson = (r?: Recording) => (r ? JSON.stringify(r.toJSON()) : '');

let worker: Worker | undefined;
let ids = 0;
const waiting = new Map<number, (r: SimReply) => void>();
function request(msg: SimRequest): Promise<SimReply> {
  if (!worker) {
    worker = new Worker(new URL('./sim-worker.ts', import.meta.url), { type: 'module', name: 'MatPerfekt-Simulation' });
    worker.onmessage = (e: MessageEvent<SimReply>) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); };
  }
  return new Promise(res => { waiting.set(msg.id, res); worker!.postMessage(msg); });
}
const base = () => (globalThis.document?.baseURI ?? '');

export interface CoreOptions {
  probe?: number;
  recording?: Recording;
  /** Quelltext der C#-Blöcke, falls das Modell welche benutzt */
  csharp?: string;
}

/** Rechnet ein Modell (ohne Submodelle, Parameter ausgerechnet) im C#-Kern. ms: Rechenzeit im Worker */
export async function simulateCs(m: Model, o: CoreOptions = {}): Promise<SimResult & { ms: number }> {
  const r = await request({ type: 'simulate', id: ++ids, base: base(), model: coreModel(m), probe: o.probe ?? -1, recording: recordingJson(o.recording), csharp: o.csharp ?? '' });
  if (r.type === 'failed') throw new SimulationError(r.message);
  return Object.assign(unpack(r.header, r.data), { ms: r.ms });
}

/** Lauf in Echtzeit mit dem C#-Kern: rechnet im Takt der Uhr, holt dazu die Schritte stückweise aus dem Worker. */
export class CsRealtime implements LiveRun {
  result: SimResult = { t: [0], scopes: new Map(), recorded: new Map() };
  done = false;
  lost = 0;
  private key: string;
  private start: number;
  private next = 0;
  private pending = false;
  private error?: Error;
  private outputs: IoPin[];
  private inputs: number[];
  private started: Promise<void>;

  constructor(private model: Model, private hw: Hardware | undefined, private now: () => number, private where = '', csharp = '') {
    const pins = ioPins(model.blocks);
    this.outputs = pins.filter(p => p.output);
    this.inputs = pins.filter(p => !p.output).map(p => p.pin);
    this.key = structure(model);
    this.start = now();
    this.result = { t: [], scopes: new Map(), recorded: new Map() };
    this.started = request({ type: 'start', id: ++ids, base: base(), model: coreModel(model), csharp }).then(r => {
      if (r.type === 'failed') this.error = new SimulationError(r.message);
      else if (r.header.error !== undefined) this.error = new SimulationError(r.header.error, r.header.blockId ?? undefined);
    });
  }

  tune(m: Model) {
    if (structure(m) !== this.key) return false;
    void request({ type: 'tune', id: ++ids, base: base(), model: coreModel(m) });
    return true;
  }

  /** Rechnet bis zur aktuellen Zeit. Regelmäßig aufrufen; die Antwort des Workers kommt beim nächsten Mal zum Zug. */
  tick() {
    if (this.error) throw this.error;
    if (this.hw && !this.hw.connected) throw new SimulationError('Verbindung zum Gerät verloren');
    if (this.pending || this.done) return;
    const h = this.model.step, late = (this.now() - this.start) / 1000 - this.next * h;
    if (late > 0.25 + h) { this.lost += late - h; this.start += (late - h) * 1000; }
    const until = (this.now() - this.start) / 1000 + 1e-9;
    let steps = 0;
    while (this.next + steps <= Math.round(this.model.stopTime / h) && (this.next + steps) * h <= until) steps++;
    if (!steps) return;
    const pins = this.hw ? this.inputs.flatMap(p => { const v = this.hw!.read(p); return v === undefined ? [] : [p, v]; }) : [];
    this.pending = true;
    void this.started.then(() => this.error ? undefined : request({ type: 'advance', id: ++ids, base: base(), steps, pins })).then(r => {
      this.pending = false;
      if (!r) return;
      try {
        if (r.type === 'failed') throw new SimulationError(r.message);
        unpack(r.header, r.data, this.result);
        this.next += r.header.n;
        if (r.header.n < steps || this.next > Math.round(this.model.stopTime / h)) this.done = true;
        this.write();
      } catch (e) { this.error = e as Error; }
    });
  }

  private write() {
    if (!this.hw || !this.outputs.length) return;
    this.hw.write(this.outputs.map(o => {
      const y = this.result.recorded.get(o.block)!, v = y[y.length - 1];
      if (!Number.isFinite(v)) throw new SimulationError(`${o.block}: ${v} lässt sich nicht ausgeben`, o.block);
      return toOutput(o.mode, v);
    }));
  }

  get status() {
    const t = this.result.t.at(-1) ?? 0;
    return `Echtzeit: t = ${t.toFixed(1)} s${this.where}${this.lost > 0.05 ? `, ${this.lost.toFixed(1)} s ausgesetzt` : ''}`;
  }

  stop() {
    this.done = true;
    this.hw?.release();
    void request({ type: 'stop', id: ++ids, base: base() });
  }
}
