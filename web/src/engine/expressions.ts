// Blockparameter als Ausdruck mit Workspace-Variablen ("2*K"). Gespeichert wird der Text,
// der C#-Workspace berechnet ihn (dotnet/MatPerfekt.Compiler/ScriptExpressions.cs).
import { sumRoundProblem } from './sum-round';
import { byType } from './library';
import { loggedOutports, outportName } from './submodel';
import { SimulationError, type SimResult } from './simulator';
import type { BlockInstance, Model } from './model';

export interface Evaluated { value?: number[]; scalar: boolean; error?: string | null }
export type Values = Map<string, Evaluated>;

/**
 * Parameter eines Blocks, die berechnet werden müssen (Textparameter wie der Variablenname gehören nicht dazu, als Eingang
 * herausgeführte auch nicht: ihr Wert kommt vom Signal).
 */
const formulas = (b: BlockInstance) => (byType.get(b.type)?.params ?? [])
  .flatMap(d => { const v = b.params[d.name]; return typeof v === 'string' && typeof d.default !== 'string' && !b.ports?.includes(d.name) ? [{ name: d.name, text: v }] : []; });

export const expressionsOf = (m: Model) => [...new Set(m.blocks.flatMap(b => formulas(b).map(f => f.text)))];

/** Erster Fehler eines Blocks, etwa "Variable c1 ist nicht definiert". */
export function problemOf(b: BlockInstance, values: Values): string | undefined {
  for (const f of formulas(b)) { const e = values.get(f.text)?.error; if (e) return e; }
  if (b.type === 'SumRound') return sumRoundProblem(numericParams(b, values));
  return undefined;
}

/** Parameter mit Zahlen statt Ausdrücken. Was noch nicht berechnet ist, fehlt. */
export function numericParams(b: BlockInstance, values: Values): BlockInstance['params'] {
  const params = { ...b.params };
  for (const k of b.ports ?? []) if (typeof params[k] === 'string') delete params[k]; // Ausdruck am Eingang: Vorgabe gilt bis zum ersten Wert
  for (const f of formulas(b)) {
    const v = values.get(f.text);
    if (v?.value) params[f.name] = v.scalar ? v.value[0] : v.value; else delete params[f.name];
  }
  return params;
}

/** Modell zum Simulieren. Wirft, wenn ein Ausdruck keinen Wert hat. */
export function withValues(m: Model, values: Values): Model {
  return { ...m, blocks: m.blocks.map(b => {
    for (const f of formulas(b)) if (!values.get(f.text)?.value) throw new SimulationError(`${b.id}, Parameter ${f.name}: ${values.get(f.text)?.error ?? 'noch nicht berechnet'}`, b.id);
    return { ...b, params: numericParams(b, values) };
  }) };
}

/** Signale der Blöcke "To Workspace" nach Variablenname. */
export function workspaceSignals(m: Model, r: SimResult): Record<string, number[]> {
  const logged = Object.fromEntries([...loggedOutports(m)].map(id => [outportName(id), r.recorded.get(id) ?? []]));
  return { ...logged, ...Object.fromEntries(m.blocks.filter(b => b.type === 'ToWorkspace').map(b => {
    const name = String(b.params.Variable ?? 'simout');
    if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) throw new SimulationError(`${b.id}: "${name}" ist kein Variablenname`, b.id);
    return [name, r.recorded.get(b.id) ?? []];
  })) };
}

