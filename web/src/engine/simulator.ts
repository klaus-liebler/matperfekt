import { byType } from './library';
import type { Model } from './model';
import type { BlockContext, BlockType } from './block';

interface Node { id: string; bt: BlockType; p: Record<string, number>; u: Float64Array; y: Float64Array; xOff: number; nx: number;
  src: ({ node: Node; port: number } | null)[] }

export interface SimResult { t: number[]; scopes: Map<string, number[][]> }

/** Fester-Schritt-RK4 mit algebraischer Sortierung (wie Simulinks "sorted order"). */
export class Simulator {
  private nodes: Node[] = [];
  private order: Node[] = [];
  private nx = 0;
  constructor(private model: Model) {
    const map = new Map<string, Node>();
    for (const b of model.blocks) {
      const bt = byType.get(b.type);
      if (!bt) throw new Error(`Unbekannter Blocktyp ${b.type}`);
      const n: Node = { id: b.id, bt, p: b.params, u: new Float64Array(bt.inputs), y: new Float64Array(bt.outputs),
        xOff: this.nx, nx: bt.states ?? 0, src: Array(bt.inputs).fill(null) };
      this.nx += n.nx; map.set(b.id, n); this.nodes.push(n);
    }
    for (const l of model.lines) {
      const to = map.get(l.to.block), from = map.get(l.from.block);
      if (to && from) to.src[l.to.port] = { node: from, port: l.from.port };
    }
    this.order = this.sort();
  }

  private sort(): Node[] {
    const out: Node[] = [], state = new Map<Node, number>();
    const visit = (n: Node) => {
      const s = state.get(n);
      if (s === 2) return;
      if (s === 1) throw new Error(`Algebraische Schleife bei Block ${n.id}`);
      state.set(n, 1);
      if (n.bt.directFeedthrough) for (const s of n.src) if (s) visit(s.node);
      state.set(n, 2); out.push(n);
    };
    this.nodes.forEach(visit);
    return out;
  }

  private ctx(n: Node, t: number, x: Float64Array, dx: Float64Array): BlockContext {
    return { id: n.id, t, u: n.u, y: n.y, x: x.subarray(n.xOff, n.xOff + n.nx), dx: dx.subarray(n.xOff, n.xOff + n.nx), p: n.p };
  }

  private outputs(t: number, x: Float64Array, dx: Float64Array) {
    for (const n of this.order) {
      n.src.forEach((s, i) => { n.u[i] = s ? s.node.y[s.port] : 0; });
      n.bt.output(this.ctx(n, t, x, dx));
    }
  }

  private deriv(t: number, x: Float64Array): Float64Array {
    const dx = new Float64Array(this.nx);
    this.outputs(t, x, dx);
    for (const n of this.nodes) n.bt.derivative?.(this.ctx(n, t, x, dx));
    return dx;
  }

  run(): SimResult {
    const { stopTime, step: h } = this.model;
    let x = new Float64Array(this.nx);
    for (const n of this.nodes) n.bt.init?.(x.subarray(n.xOff, n.xOff + n.nx), n.p, n.id);
    const res: SimResult = { t: [], scopes: new Map() };
    const scopes = this.nodes.filter(n => n.bt.type === 'Scope');
    scopes.forEach(s => res.scopes.set(s.id, s.u.length ? Array.from(s.u, () => []) : []));
    const steps = Math.round(stopTime / h);
    for (let k = 0; k <= steps; k++) {
      const t = k * h;
      this.outputs(t, x, new Float64Array(this.nx));
      res.t.push(t);
      for (const s of scopes) s.u.forEach((v, i) => res.scopes.get(s.id)![i].push(v));
      if (k === steps) break;
      const k1 = this.deriv(t, x);
      const k2 = this.deriv(t + h / 2, x.map((v, i) => v + h / 2 * k1[i]));
      const k3 = this.deriv(t + h / 2, x.map((v, i) => v + h / 2 * k2[i]));
      const k4 = this.deriv(t + h, x.map((v, i) => v + h * k3[i]));
      x = x.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
    }
    return res;
  }
}
