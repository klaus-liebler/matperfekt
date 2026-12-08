// Gerechnet wird im Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation, Anbindung in sim-core.ts).
// Hier stehen nur noch das Ergebnis, der Fehler und der Aufbau des Modells als Graph, den der Gerätecode braucht
// (device-model.ts): Blöcke mit Parametern, Quellen der Eingänge und die Reihenfolge der Ausführung.
import { byType } from './library';
import type { Model } from './model';
import { feedthroughOf, inputsOf, outputsOf, resolve, statesOf, type BlockType, type Resolved } from './block';

export interface Node extends Resolved {
  id: string; bt: BlockType; ni: number; no: number; nx: number; ft: boolean;
  src: ({ node: Node; port: number } | null)[];
}

export interface SimResult {
  t: number[];
  scopes: Map<string, number[][]>;
  /** Aufgezeichnete Signale nach Blockname (To Workspace, Anzeigen, Hardware-Ausgänge) */
  recorded: Map<string, number[]>;
  /** Ausgänge aller Blöcke im Schritt probe (Vektoren als ihre Elemente hintereinander) */
  probe?: Map<string, number[]>;
  /** Blöcke mit Vektorsignalen: Breite je Eingang und Ausgang. Fehlt ein Block, ist alles skalar. */
  vectors?: Map<string, Widths>;
  /** ode45: Rechenschritte zwischen den Rasterpunkten */
  steps?: { accepted: number; rejected: number; minStep: number; zeroCrossings?: number };
  /** Endzustand als JSON (SimState im Kern), wenn das Modell ihn speichern will */
  finalState?: string;
}
export interface Widths { in: number[]; out: number[] }

/** Ringpuffer für Läufe ohne Ende: behält die letzten keep Schritte. Kürzt in Stücken, damit nicht jeder Schritt alles verschiebt. */
export function trimResult(r: SimResult, keep: number) {
  const n = r.t.length;
  if (!(n > keep + Math.max(100, keep / 10))) return;
  const cut = n - keep, seen = new Set<number[]>();
  for (const y of [r.t, ...[...r.scopes.values()].flat(), ...r.recorded.values()]) if (!seen.has(y)) { seen.add(y); y.splice(0, cut); }
}

export class SimulationError extends Error {
  constructor(message: string, readonly blockId?: string) { super(message); }
}

/** Blöcke, Verbindungen und Ausführungsreihenfolge (wie Simulator.Sort in C#, gleiche Fehlermeldungen). */
export class Graph {
  readonly nodes: Node[] = [];
  readonly order: Node[];

  constructor(model: Model) {
    const map = new Map<string, Node>();
    for (const b of model.blocks) {
      const bt = byType.get(b.type);
      if (!bt) throw new SimulationError(`Unbekannter Blocktyp ${b.type}`, b.id);
      const r = resolve(bt, b.params, b.ports), ni = inputsOf(bt, r);
      const n: Node = { id: b.id, bt, ...r, ni, no: outputsOf(bt, r), nx: statesOf(bt, r), ft: feedthroughOf(bt, r), src: Array(ni).fill(null) };
      map.set(b.id, n); this.nodes.push(n);
    }
    for (const l of model.lines) {
      const to = map.get(l.to.block), from = map.get(l.from.block);
      if (to && from && l.to.port < to.src.length && l.from.port < from.no) to.src[l.to.port] = { node: from, port: l.from.port };
    }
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
    this.order = out;
  }
}
