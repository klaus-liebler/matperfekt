// Haltepunkte an Signalen (wie Simulinks bedingte Haltepunkte, aus BORIS: Einzelschritt und Haltepunkte):
// „Bis Haltepunkt“ rechnet weiter, bis eine Bedingung an einem Signal wahr wird (vorher falsch, jetzt wahr), und
// zeigt diesen Schritt mit den Werten aller Blöcke. Gemessen wird mit unsichtbaren „To Workspace“-Blöcken.
import type { Model } from './model';

export const HALT_OPS = ['>', '≥', '<', '≤'] as const;
export type HaltOp = typeof HALT_OPS[number];
export interface Halt { op: HaltOp; value: number }

export const haltText = (h: Halt) => `${h.op} ${String(h.value).replace('.', ',')}`;

/** "> 0,5", ">=2", "<-1": Bedingung; leer: kein Haltepunkt; undefined: nicht verstanden */
export function parseHalt(text: string): Halt | null | undefined {
  const s = text.trim().replace('>=', '≥').replace('<=', '≤');
  if (!s) return null;
  const m = /^([><≥≤])\s*([-+]?(?:\d+[.,]?\d*|[.,]\d+)(?:e[-+]?\d+)?)$/i.exec(s);
  if (!m) return undefined;
  const value = Number(m[2].replace(',', '.'));
  return Number.isFinite(value) ? { op: m[1] as HaltOp, value } : undefined;
}

const holds = (h: Halt, v: number) => (h.op === '>' ? v > h.value : h.op === '≥' ? v >= h.value : h.op === '<' ? v < h.value : v <= h.value);

export interface Probe { key: string; halt: Halt; label: string }
const PREFIX = '__halt';

/** Modell mit einem Messblock je Signal, das einen Haltepunkt hat */
export function withHaltProbes(m: Model): { model: Model; probes: Probe[] } {
  const seen = new Set<string>(), probes: Probe[] = [], blocks = [...m.blocks], lines = [...m.lines];
  for (const l of m.lines) {
    const net = `${l.from.block}:${l.from.port}`;
    if (!l.halt || seen.has(net)) continue;
    seen.add(net);
    const key = `${PREFIX}${probes.length}`;
    probes.push({ key, halt: l.halt, label: l.name ?? `${l.from.block}${l.from.port ? ` (Ausgang ${l.from.port + 1})` : ''}` });
    blocks.push({ id: key, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: key } });
    lines.push({ from: l.from, to: { block: key, port: 0 } });
  }
  return { model: { ...m, blocks, lines }, probes };
}

/** Erster Schritt nach after, in dem eine Bedingung wahr wird; series[i] gehört zu probes[i] */
export function firstHit(series: number[][], probes: Pick<Probe, 'halt'>[], after: number): { step: number; probe: number } | undefined {
  const n = Math.max(0, ...series.map(s => s.length));
  for (let k = Math.max(1, after + 1); k < n; k++)
    for (let i = 0; i < probes.length; i++) {
      const s = series[i];
      if (holds(probes[i].halt, s[k]) && !holds(probes[i].halt, s[k - 1])) return { step: k, probe: i };
    }
  return undefined;
}
