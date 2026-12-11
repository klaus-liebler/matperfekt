// Anbindung an den Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation). Im Browser rechnet er in einem
// eigenen Web Worker (sim-worker.ts); im Skript-Worker und in den Tests direkt in der .NET-Laufzeit, die dort schon läuft.
// Der Kern bekommt das Modell mit ausgerechneten Parametern und gibt die Signale als einen Zahlenblock zurück.
import { resolve } from './block';
import type { Recording } from './io';
import { byType } from './library';
import { loggedOutports } from './submodel';
import { SimulationError, type SimResult } from './simulator';
import type { Model } from './model';
import type { Interop, LoadState } from '../csharp/dotnet';
import { loadingRelay } from '../ui/loading';

/** Modell, wie es der Kern liest: jeder Parameter als Zahl oder Vektor, auch die Vorgabewerte */
export function coreModel(m: Model): string {
  const outports = loggedOutports(m);
  return JSON.stringify({
    stopTime: m.stopTime, step: m.step, solver: m.solver ?? 'rk4', ...(m.solver === 'ode45' && m.relTol && { relTol: m.relTol }), ...(m.solver === 'ode45' && m.maxStep && { maxStep: m.maxStep }), ...(m.solver === 'ode45' && m.zeroCrossing === false && { zeroCrossing: false }),
    ...((m.saveFinalState || m.finalStateVar) && { saveFinalState: true }), ...(m.initialState && { initialState: m.initialState }),
    // Ausgänge im obersten Modell zeichnet der Kern wie „To Workspace“ auf (Outport-Logging)
    blocks: m.blocks.map(b => { const bt = byType.get(b.type); const r = bt ? resolve(bt, b.params, b.ports) : { p: {}, v: {} }; return { id: b.id, type: outports.has(b.id) ? 'ToWorkspace' : b.type, p: r.p, v: r.v, ...(r.ports && { ports: r.ports }), ...(r.s && { s: r.s }) }; }),
    lines: m.lines.map(l => ({ from: l.from, to: l.to })),
  }, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v)); // "Infinity" und "NaN" liest .NET als Zahl
}

/** Kopf einer Antwort des Kerns (SimPacking.Pack in C#) */
export interface Header {
  error?: string; blockId?: string | null;
  from: number; n: number; done: boolean;
  scopes: { id: string; channels: number }[];
  recorded: string[];
  probe?: { id: string; n: number }[];
  vectors?: { id: string; in: number[]; out: number[] }[];
  /** ode45: angenommene und verworfene Schritte, kleinste Schrittweite (bisher) */
  accepted?: number; rejected?: number; minStep?: number;
  /** ode45: erkannte Nulldurchgänge (Schalt-Ereignisse) */
  zeroCrossings?: number;
  /** Endzustand (SimState in C#), wenn das Modell ihn will und der Lauf zu Ende ist */
  finalState?: unknown;
}

/** Hängt die Schritte aus data an res an (oder legt res an). */
export function unpack(h: Header, data: ArrayLike<number>, res: SimResult = { t: [], scopes: new Map(), recorded: new Map() }): SimResult {
  if (h.error !== undefined) throw new SimulationError(h.error, h.blockId ?? undefined);
  let k = 0;
  // Länge vorab setzen statt push: halb so viel Zeit im Hauptthread bei langen Läufen (test/e2e-simcore.mjs, Bildpause)
  const take = (into: number[]) => { const b = into.length, n = h.n; into.length = b + n; for (let i = 0; i < n; i++) into[b + i] = data[k + i]; k += n; };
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
  if (h.accepted) res.steps = { accepted: h.accepted, rejected: h.rejected ?? 0, minStep: h.minStep ?? 0, ...(h.zeroCrossings && { zeroCrossings: h.zeroCrossings }) };
  if (h.finalState !== undefined) res.finalState = JSON.stringify(h.finalState);
  if (h.vectors) res.vectors = new Map(h.vectors.map(v => [v.id, { in: v.in, out: v.out }]));
  if (h.probe) {
    res.probe = new Map();
    for (const p of h.probe) { res.probe.set(p.id, Array.from({ length: p.n }, (_, i) => data[k + i])); k += p.n; }
  }
  return res;
}

export type SimMessage =
  | { type: 'simulate'; model: string; probe: number; recording: string; csharp: string }
  | { type: 'start'; model: string; csharp: string; /** CAN-Kanäle (Index = Kanalnummer, 0 = erster Kanal des Hubs) */ canChannels?: string[] }
  | { type: 'advance'; steps: number; pins: number[]; /** Empfangene CAN-Botschaften: je t, Kennung, Merker (Bit 0: 29 Bit, darüber Kanalnummer), Länge, Bytes */ can?: number[] }
  | { type: 'tune'; model: string }
  | { type: 'stop' };
export type SimRequest = { id: number; base: string } & SimMessage;
export type SimReply = { id: number } & ({ type: 'result'; header: Header; data: Float64Array; ms: number; /** Gesendete CAN-Botschaften (wie can in advance) */ can?: number[] } | { type: 'failed'; message: string });
/** Vom Worker außer der Reihe: .NET wird nachgeladen (Ladeanzeige im Haupt-Thread) */
export type SimLoading = { type: 'loading'; state: LoadState };

/** Quelltext der C#-Blöcke, die in dieser Laufzeit zuletzt übersetzt wurden */
const compiled = new WeakMap<Interop, string>();

/** Bearbeitet eine Anfrage in einer geladenen .NET-Laufzeit (im Worker, im Skript-Worker oder im Test). */
export function handle(dn: Interop, m: SimRequest): SimReply {
  try {
    if ((m.type === 'simulate' || m.type === 'start') && m.csharp && m.csharp !== compiled.get(dn)) {
      const r = JSON.parse(dn.Compile(m.csharp)) as { success: boolean };
      if (!r.success) throw new Error('Die C#-Blöcke ließen sich nicht kompilieren');
      compiled.set(dn, m.csharp);
    }
    const t0 = performance.now();
    let header: string;
    switch (m.type) {
      case 'simulate': header = dn.Simulate(m.model, m.probe, m.recording); break;
      case 'start': header = dn.SimStart(m.model, ''); if (m.canChannels) dn.SimCanChannels(JSON.stringify(m.canChannels)); break;
      case 'advance': header = dn.SimAdvance(m.steps, m.pins, m.can ?? []); break;
      case 'tune': dn.SimTune(m.model); header = '{}'; break;
      case 'stop': dn.SimStop(); header = '{}'; break;
    }
    const data = m.type === 'simulate' || m.type === 'advance' ? Float64Array.from(dn.SimData()) : new Float64Array(0);
    const can = m.type === 'advance' ? Array.from(dn.SimCanOut()) : [];
    return { id: m.id, type: 'result', header: JSON.parse(header) as Header, data, ms: performance.now() - t0, ...(can.length && { can }) };
  } catch (err) {
    return { id: m.id, type: 'failed', message: (err as Error).message };
  }
}

/** C#-Blöcke werden dort übersetzt, wo der Kern rechnet: Den Quelltext also mitschicken, wenn sie das Modell braucht. */
export interface CoreOptions {
  probe?: number;
  recording?: Recording;
  /** Quelltext der C#-Blöcke, falls das Modell welche benutzt */
  csharp?: string;
}

const recordingJson = (r?: Recording) => (r ? JSON.stringify(r.toJSON()) : '');
const simulateRequest = (m: Model, o: CoreOptions, id: number): SimRequest =>
  ({ type: 'simulate', id, base: base(), model: coreModel(m), probe: o.probe ?? -1, recording: recordingJson(o.recording), csharp: o.csharp ?? '' });
function result(r: SimReply): SimResult & { ms: number } {
  if (r.type === 'failed') throw new SimulationError(r.message);
  return Object.assign(unpack(r.header, r.data), { ms: r.ms });
}

/** Rechnet sofort in einer schon geladenen Laufzeit (Skript-Worker, Tests). */
export const simulateIn = (dn: Interop, m: Model, o: CoreOptions = {}) => result(handle(dn, simulateRequest(m, o, 0)));

/** Schrittweise in einer schon geladenen Laufzeit (SimRun in Skripten): beginnen, weiterrechnen, Parameter ändern */
function checked(r: SimReply) {
  if (r.type === 'failed') throw new SimulationError(r.message);
  if (r.header.error !== undefined) throw new SimulationError(r.header.error, r.header.blockId ?? undefined);
}
export const startIn = (dn: Interop, m: Model, o: CoreOptions = {}) => checked(handle(dn, { type: 'start', id: 0, base: base(), model: coreModel(m), csharp: o.csharp ?? '' }));
export const advanceIn = (dn: Interop, steps: number) => result(handle(dn, { type: 'advance', id: 0, base: base(), steps, pins: [] }));
export const tuneIn = (dn: Interop, m: Model) => checked(handle(dn, { type: 'tune', id: 0, base: base(), model: coreModel(m) }));

/** Was Linearize im Kern bekommt (LinSpec in Simulation/Linearize.cs): Signale als Block und Ausgang */
export interface LinSpec {
  inputs: { block: string; port: number; open: boolean }[]; outputs: { block: string; port: number }[]; t: number;
  /** Arbeitspunkt aus Findop (OpPoint in Simulation/Findop.cs) statt des Zustands zur Zeit t */
  op?: unknown;
  /** Statt zu linearisieren einen Arbeitspunkt suchen (TrimSpec); die Antwort ist dann ein TrimResult */
  trim?: unknown;
}
/** Linearisiert sofort in einer schon geladenen Laufzeit (Skript-Worker, Tests). Antwort: LinResult als JSON */
export function linearizeIn(dn: Interop, m: Model, spec: LinSpec): string {
  const reply = dn.Linearize(coreModel(m), JSON.stringify(spec));
  const e = (JSON.parse(reply) as { error?: string; blockId?: string | null }).error;
  if (e !== undefined) throw new SimulationError(e);
  return reply;
}

// ---- Wohin die Anfragen gehen: Worker (Standard) oder direkt ----
let ids = 0;
const base = () => (globalThis.document?.baseURI ?? '');
let worker: Worker | undefined;
const waiting = new Map<number, (r: SimReply) => void>();
let backend = (msg: SimRequest): Promise<SimReply> => {
  if (!worker) {
    worker = new Worker(new URL('./sim-worker.ts', import.meta.url), { type: 'module', name: 'MatPerfekt-Simulation' });
    const relay = loadingRelay();
    worker.onmessage = (e: MessageEvent<SimReply | SimLoading>) => {
      if (e.data.type === 'loading') return relay(e.data.state);
      waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id);
    };
  }
  return new Promise(res => { waiting.set(msg.id, res); worker!.postMessage(msg); });
};
/** Ohne Worker in dieser Laufzeit rechnen (Tests in Node) */
export function useDirectCore(dn: Interop) { backend = async msg => handle(dn, msg); }

export const request = (msg: SimMessage) => backend({ ...msg, id: ++ids, base: base() });

/** Rechnet ein Modell (ohne Submodelle, Parameter ausgerechnet). ms: Rechenzeit im Kern */
export async function simulate(m: Model, o: CoreOptions = {}): Promise<SimResult & { ms: number }> {
  return result(await backend(simulateRequest(m, o, ++ids)));
}

/** Prüft die Parameter aller Blöcke (Init im Kern), ohne das ganze Modell zu rechnen. Wirft wie simulate(). */
export async function validate(m: Model, o: CoreOptions = {}) { await simulate({ ...m, stopTime: m.step }, o); }
