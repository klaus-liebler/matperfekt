// Blöcke Trigger Start und Trigger Stop. Der Kern (und das Gerät) zeichnet für jeden 0 auf, bis die Flanke kommt, dann 1
// (Trigger Stop erst nach dem Nachlauf). Trigger Stop beendet den Lauf selbst; hier wird für Trigger Start zugeschnitten.
import type { Model } from './model';
import type { SimResult } from './simulator';

export const TRIGGERS = new Set(['TriggerStart', 'TriggerStop', 'StopSimulation']);
/** Blöcke, die den Lauf beenden */
export const STOPPERS = new Set(['TriggerStop', 'StopSimulation']);

/** Entfernt alle Schritte vor t0 aus allen Reihen */
function cropBefore(r: SimResult, t0: number) {
  const k = r.t.findIndex(t => t >= t0 - 1e-9);
  if (k <= 0) return;
  const seen = new Set<number[]>();
  for (const y of [r.t, ...[...r.scopes.values()].flat(), ...r.recorded.values()]) if (!seen.has(y)) { seen.add(y); y.splice(0, k); }
}

/** Zeit, zu der ein Trigger ausgelöst hat (die erste 1), sonst undefined */
export function firedAt(r: SimResult, id: string): number | undefined {
  const y = r.recorded.get(id), k = y ? y.indexOf(1) : -1;
  return k < 0 ? undefined : r.t[k];
}

export interface TriggerState {
  /** Es gibt einen Trigger Start, der noch nicht ausgelöst hat: Es bleibt nur der Vorlauf */
  armed: boolean;
  /** Zeit der Flanke von Trigger Start */
  started?: number;
  /** Trigger Stop hat ausgelöst (nach dem Nachlauf) */
  stopped?: number;
}

/** Schneidet das Ergebnis auf den Vorlauf vor der Flanke von Trigger Start zu. Mehrfach aufrufbar, auch während des Laufs. */
export function applyTriggers(m: Model, r: SimResult): TriggerState {
  const starts = m.blocks.filter(b => b.type === 'TriggerStart'), stops = m.blocks.filter(b => STOPPERS.has(b.type));
  const pre = (id: string) => Math.max(0, Number(m.blocks.find(b => b.id === id)?.params.Vorlauf ?? 0) || 0);
  const stopped = Math.min(...stops.map(b => firedAt(r, b.id) ?? Infinity));
  const state: TriggerState = { armed: false, ...(stopped < Infinity && { stopped }) };
  if (!starts.length || !r.t.length) return state;
  const fired = starts.map(b => ({ id: b.id, at: firedAt(r, b.id) })).filter(f => f.at !== undefined).sort((a, b) => a.at! - b.at!)[0];
  if (fired) { cropBefore(r, fired.at! - pre(fired.id)); return { ...state, started: fired.at }; }
  // Noch scharf: nur den längsten Vorlauf behalten
  cropBefore(r, r.t.at(-1)! - Math.max(...starts.map(b => pre(b.id))));
  return { ...state, armed: true };
}
