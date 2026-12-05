import { byType } from './library';
import type { Model } from './model';
import { feedthroughOf, inputsOf, outputsOf, resolve, statesOf, type BlockContext, type BlockType, type Resolved } from './block';

export interface Node extends Resolved {
  id: string; bt: BlockType; u: Float64Array; y: Float64Array; xOff: number; nx: number; ft: boolean;
  s: Record<string, any>;
  src: ({ node: Node; port: number } | null)[];
}

export interface SimResult {
  t: number[];
  scopes: Map<string, number[][]>;
  /** Aufgezeichnete Signale nach Blockname (To Workspace, Hardware-Ausgänge) */
  recorded: Map<string, number[]>;
  /** Ausgänge aller Blöcke im Schritt probe */
  probe?: Map<string, number[]>;
}

export class SimulationError extends Error {
  constructor(message: string, readonly blockId?: string) { super(message); }
}

/** Feste Schrittweite (RK4, Heun oder Euler) mit algebraischer Sortierung (wie Simulinks "sorted order"). */
export class Simulator {
  readonly nodes: Node[] = [];
  /** Reihenfolge der Ausführung */
  readonly order: Node[] = [];
  private nx = 0;
  private h: number;
  private withUpdate: Node[] = [];
  hardware?: BlockContext['hw'];

  constructor(private model: Model) {
    if (!(model.step > 0) || !(model.stopTime > 0)) throw new SimulationError('Stoppzeit und Schrittweite müssen größer als 0 sein');
    if (model.stopTime / model.step > 5e6) throw new SimulationError('Zu viele Schritte (über 5 Millionen): Schrittweite vergrößern');
    this.h = model.step;
    const map = new Map<string, Node>();
    for (const b of model.blocks) {
      const bt = byType.get(b.type);
      if (!bt) throw new SimulationError(`Unbekannter Blocktyp ${b.type}`, b.id);
      const r = resolve(bt, b.params);
      const ni = inputsOf(bt, r), no = outputsOf(bt, r), nx = statesOf(bt, r);
      const n: Node = { id: b.id, bt, ...r, u: new Float64Array(ni), y: new Float64Array(no), xOff: this.nx, nx, ft: feedthroughOf(bt, r),
        s: {}, src: Array(ni).fill(null) };
      this.nx += nx; map.set(b.id, n); this.nodes.push(n);
    }
    for (const l of model.lines) {
      const to = map.get(l.to.block), from = map.get(l.from.block);
      if (to && from && l.to.port < to.src.length && l.from.port < from.y.length) to.src[l.to.port] = { node: from, port: l.from.port };
    }
    this.order = this.sort();
    this.withUpdate = this.order.filter(n => n.bt.update);
  }

  private sort(): Node[] {
    const out: Node[] = [], state = new Map<Node, number>();
    const visit = (n: Node, path: Node[]) => {
      const s = state.get(n);
      if (s === 2) return;
      if (s === 1) {
        const loop = path.slice(path.indexOf(n)).map(x => x.id).join(' → ');
        throw new SimulationError(`Algebraische Schleife: ${loop} → ${n.id}. Einen Block mit Zustand (Integrator, PT1, Verzögerung …) einfügen.`, n.id);
      }
      state.set(n, 1);
      if (n.ft) for (const src of n.src) if (src) visit(src.node, [...path, n]);
      state.set(n, 2); out.push(n);
    };
    this.nodes.forEach(n => visit(n, []));
    return out;
  }

  private ctx(n: Node, t: number, x: Float64Array, dx: Float64Array, major: boolean): BlockContext {
    return { id: n.id, t, h: this.h, major, u: n.u, y: n.y, x: x.subarray(n.xOff, n.xOff + n.nx), dx: dx.subarray(n.xOff, n.xOff + n.nx),
      p: n.p, v: n.v, s: n.s, hw: this.hardware };
  }

  private call(n: Node, f: () => void) {
    try { f(); } catch (e) {
      if (e instanceof SimulationError) throw e;
      throw new SimulationError(`${n.id}: ${(e as Error).message}`, n.id);
    }
  }

  private outputs(t: number, x: Float64Array, dx: Float64Array, major: boolean) {
    for (const n of this.order) {
      for (let i = 0; i < n.src.length; i++) { const s = n.src[i]; n.u[i] = s ? s.node.y[s.port] : 0; }
      this.call(n, () => n.bt.output(this.ctx(n, t, x, dx, major)));
    }
    // Blöcke ohne Durchgriff wurden evtl. vor ihren Quellen ausgewertet: Eingänge für
    // derivative()/update() auf den aktuellen Stand bringen.
    for (const n of this.nodes)
      for (let i = 0; i < n.src.length; i++) { const s = n.src[i]; n.u[i] = s ? s.node.y[s.port] : 0; }
  }

  private deriv(t: number, x: Float64Array): Float64Array {
    const dx = new Float64Array(this.nx);
    this.outputs(t, x, dx, false);
    for (const n of this.nodes) if (n.bt.derivative) this.call(n, () => n.bt.derivative!(this.ctx(n, t, x, dx, false)));
    return dx;
  }

  /** probe: Nummer des Schritts, dessen Signalwerte gefragt sind */
  run(probe?: number): SimResult {
    let res!: SimResult;
    for (res of this.steps(probe)) { /* bis zum Ende */ }
    return res;
  }

  /** Einstellbare Parameter eines laufenden Modells ändern. */
  tune(m: Model) {
    const nodes = new Map(this.nodes.map(n => [n.id, n]));
    for (const b of m.blocks) { const n = nodes.get(b.id); if (n) Object.assign(n.p, resolve(n.bt, b.params).p); }
  }

  /** Ein Zeitschritt je Durchlauf; das Ergebnis wächst mit. */
  *steps(probe?: number): Generator<SimResult, void> {
    const { stopTime } = this.model, h = this.h;
    let x = new Float64Array(this.nx);
    const none = new Float64Array(this.nx);
    for (const n of this.nodes) if (n.bt.init) this.call(n, () => n.bt.init!(this.ctx(n, 0, x, none, true)));
    const res: SimResult = { t: [], scopes: new Map(), recorded: new Map() };
    const scopes = this.nodes.filter(n => n.bt.type === 'Scope');
    // Nur bis zum letzten verbundenen Eingang
    scopes.forEach(s => res.scopes.set(s.id, Array.from({ length: Math.max(1, s.src.reduce((n, x, i) => (x ? i + 1 : n), 0)) }, () => [])));
    const recorders = this.nodes.filter(n => n.bt.record);
    recorders.forEach(n => res.recorded.set(n.id, []));
    const steps = Math.round(stopTime / h);
    for (let k = 0; k <= steps; k++) {
      const t = k * h;
      this.outputs(t, x, none, true);
      res.t.push(t);
      for (const s of scopes) res.scopes.get(s.id)!.forEach((y, i) => y.push(s.u[i]));
      for (const n of recorders) res.recorded.get(n.id)!.push(n.u[0]);
      if (k === probe) res.probe = new Map(this.nodes.map(n => [n.id, Array.from(n.y)]));
      yield res;
      if (k === steps) break;
      // Eingänge/Ausgänge des Hauptschritts merken: update() läuft erst nach der Integration,
      // damit die Zwischenstufen noch die alten diskreten Werte sehen (wie in Simulink).
      const held = this.withUpdate.map(n => [n.u.slice(), n.y.slice()] as const);
      if (this.nx) {
        const k1 = this.deriv(t, x);
        const at = (f: number, k: Float64Array) => x.map((v, i) => v + f * h * k[i]);
        if (this.model.solver === 'euler') x = at(1, k1);
        else if (this.model.solver === 'heun') {
          const k2 = this.deriv(t + h, at(1, k1));
          x = x.map((v, i) => v + h / 2 * (k1[i] + k2[i]));
        } else {
          const k2 = this.deriv(t + h / 2, at(0.5, k1)), k3 = this.deriv(t + h / 2, at(0.5, k2)), k4 = this.deriv(t + h, at(1, k3));
          x = x.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
        }
        for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i])) throw new SimulationError(`Zustand divergiert bei t = ${(t + h).toFixed(4)} s (Schrittweite zu groß oder instabiles System?)`);
      }
      this.withUpdate.forEach((n, i) => {
        n.u.set(held[i][0]); n.y.set(held[i][1]);
        this.call(n, () => n.bt.update!(this.ctx(n, t, x, none, true)));
      });
    }
  }
}
