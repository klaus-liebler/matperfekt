// Sim("modell", Parameter) und Linearize aus Skripten (ScriptApi.cs, SimRequest): Modell aus dem Projekt finden und
// die Parameter nur für diesen Lauf einsetzen. Workspace-Variablen setzt die C#-Seite selbst (Script.SimVariables);
// hier wird nur geprüft, dass das Modell sie auch benutzt.
import type { ParamValue } from '../engine/block';
import { byType } from '../engine/library';
import { SOLVERS, type Model } from '../engine/model';
import { expressionsOf } from '../engine/expressions';
import { FILE_EXT } from '../model-io';
import { allBlocks } from '../engine/submodel';

/** Was SimRequest in ScriptApi.cs schickt: entweder name (Projektdatei) oder model (im Skript gebaut) */
export interface SimQuery {
  name?: string;
  model?: unknown;
  blocks: { block: string; param: string; value: ParamValue }[];
  settings: { stopTime?: number | string; step?: number; solver?: string; relTol?: number; maxStep?: number; saveFinalState?: boolean; initialState?: string };
  vars: string[];
}

const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Modell zu einem Namen wie "pid-regelkreis", "modelle/pid-regelkreis" oder "modelle/pid-regelkreis.mpm.json". */
export function findModel(models: Record<string, Model>, name: string): Model {
  const want = name.trim().replaceAll('\\', '/').replace(/^\.?\//, '');
  const full = want.endsWith(FILE_EXT) ? want : want + FILE_EXT;
  const paths = Object.keys(models);
  const exact = paths.find(p => p === want || p === full);
  if (exact) return models[exact];
  const found = want.includes('/') ? paths.filter(p => p.endsWith('/' + full)) : paths.filter(p => base(p) === full || base(p) === want);
  if (found.length === 1) return models[found[0]];
  if (found.length > 1) throw new Error(`Modell "${name}" ist nicht eindeutig: ${found.join(', ')}. Bitte mit Ordner angeben.`);
  const known = paths.map(p => base(p).replace(FILE_EXT, '')).sort();
  throw new Error(`Modell "${name}" gibt es im Projekt nicht.${known.length ? ` Vorhanden: ${known.slice(0, 12).join(', ')}${known.length > 12 ? ' …' : ''}` : ' Im Projekt ist kein Modell.'}`);
}

/** Parameter maskierter Submodelle ("Regler.Kp", innen "Anlage/Regler.Kp") gelten vor dem Auflösen: setzt sie in eine Kopie
 *  des Modells und gibt die übrigen Einträge zurück */
export function applyMasks(m: Model, q: SimQuery): { model: Model; query: SimQuery } {
  const find = (d: Model, block: string, param: string) => allBlocks(d).find(p => p.key.toLowerCase() === block.toLowerCase() && p.block.mask?.params.some(x => x.name === param));
  if (!q.blocks.some(e => find(m, e.block, e.param))) return { model: m, query: q };
  const model = structuredClone(m);
  const rest = q.blocks.filter(e => { const p = find(model, e.block, e.param); if (p) p.block.params[e.param] = e.value; return !p; });
  return { model, query: { ...q, blocks: rest } };
}

/** Setzt Blockparameter und Einstellungen in eine Kopie des (schon flachen) Modells ein und prüft die Variablen. */
export function applyQuery(flat: Model, q: SimQuery): Model {
  const m: Model = structuredClone(flat);
  for (const { block, param, value } of q.blocks) {
    const b = m.blocks.find(x => x.id === block) ?? (m.blocks.filter(x => x.id.toLowerCase() === block.toLowerCase()).length === 1 ? m.blocks.find(x => x.id.toLowerCase() === block.toLowerCase()) : undefined);
    if (!b) throw new Error(`Block "${block}" gibt es im Modell nicht. Blöcke: ${m.blocks.map(x => x.id).join(', ')}`);
    const params = byType.get(b.type)?.params ?? [];
    const p = params.find(x => x.name === param) ?? params.find(x => x.name.toLowerCase() === param.toLowerCase());
    if (!p) throw new Error(`${b.id} (${b.type}) hat keinen Parameter "${param}". Parameter: ${params.map(x => x.name).join(', ') || 'keine'}`);
    b.params = { ...b.params, [p.name]: value };
  }
  const s = q.settings;
  if (s.stopTime !== undefined) m.stopTime = typeof s.stopTime === 'string' && /^\s*inf\s*$/i.test(s.stopTime) ? Infinity : Number(s.stopTime);
  if (s.step !== undefined) m.step = s.step;
  if (s.solver !== undefined) {
    if (!(s.solver in SOLVERS)) throw new Error(`Solver "${s.solver}" gibt es nicht: ${Object.keys(SOLVERS).join(', ')}`);
    m.solver = s.solver as Model['solver'];
  }
  if (s.relTol !== undefined) m.relTol = s.relTol;
  if (s.maxStep !== undefined) m.maxStep = s.maxStep;
  if (s.saveFinalState !== undefined) m.saveFinalState = s.saveFinalState;
  if (s.initialState !== undefined) m.initialState = s.initialState;
  if (!(m.stopTime > 0) || !(m.step > 0)) throw new Error('StopTime und Step müssen größer als 0 sein');
  const formulas = expressionsOf(m);
  for (const v of q.vars) {
    const used = new RegExp(`(^|[^\\p{L}\\p{N}_.])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'u');
    if (!formulas.some(f => used.test(f)))
      throw new Error(`Die Variable "${v}" kommt in keinem Parameter des Modells vor.${formulas.length ? ` Ausdrücke im Modell: ${formulas.slice(0, 8).join(', ')}` : ' Das Modell hat nur feste Zahlen; Blockparameter als "Block.Parameter" angeben.'}`);
  }
  return m;
}
