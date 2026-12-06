// Einstellbare Parameter als Eingang herausführen und wieder zurücknehmen (Eigenschaftenfenster, Schalter „als Eingang“).
// Drei Arten von Werten an einem Block: Eingänge (Signale), einstellbare Parameter (im Betrieb änderbar, auf Wunsch als
// Eingang) und feste Parameter. Ein herausgeführter Parameter wird ein zusätzlicher Eingang hinter den eigenen, in der
// Reihenfolge von b.ports. Sein Wert in params bleibt die Vorgabe; beim Herausführen hängt eine Konstante mit diesem Wert davor.
import { inputsOf, ownInputsOf, portable, resolve, type BlockType, type ParamValue } from './block';
import type { BlockInstance, Diagram } from './model';

const free = (d: Diagram, id: string) => {
  const taken = new Set(d.blocks.map(b => b.id));
  if (!taken.has(id)) return id;
  for (let n = 1; ; n++) if (!taken.has(id + n)) return id + n;
};

/** Eingang, an dem der herausgeführte Parameter name hängt, oder -1 */
export function portOf(bt: BlockType, b: BlockInstance, name: string, numeric: Record<string, ParamValue> = b.params): number {
  const j = b.ports?.indexOf(name) ?? -1;
  return j < 0 ? -1 : ownInputsOf(bt, resolve(bt, numeric)) + j;
}

/**
 * Führt den Parameter als Eingang heraus und hängt eine Konstante mit seinem bisherigen Wert davor (x, y: Lage der Konstante).
 * Liefert den Namen der Konstante.
 */
export function exposeParam(d: Diagram, bt: BlockType, b: BlockInstance, name: string, at: { x: number; y: number }, numeric: Record<string, ParamValue> = b.params): string {
  if (!portable(bt, name)) throw new Error(`${name} lässt sich nicht als Eingang herausführen: nur einstellbare Zahlen`);
  if (b.ports?.includes(name)) throw new Error(`${name} ist schon ein Eingang`);
  b.ports = [...(b.ports ?? []), name];
  const value = b.params[name] ?? bt.params.find(p => p.name === name)!.default;
  const id = free(d, `${b.id} ${name}`);
  d.blocks.push({ id, type: 'Constant', x: at.x, y: at.y, params: { Wert: value } });
  d.lines.push({ from: { block: id, port: 0 }, to: { block: b.id, port: inputsOf(bt, resolve(bt, numeric, b.ports)) - 1 } });
  return id;
}

/**
 * Nimmt den Parameter als Eingang zurück. Hängt allein eine Konstante daran, wird ihr Wert (Zahl oder Ausdruck) der Parameterwert und die
 * Konstante verschwindet; jede andere Quelle bleibt stehen, nur die Leitung geht. Die Eingänge dahinter rücken auf.
 */
export function unexposeParam(d: Diagram, bt: BlockType, b: BlockInstance, name: string, numeric: Record<string, ParamValue> = b.params) {
  const port = portOf(bt, b, name, numeric);
  if (port < 0) return;
  const line = d.lines.find(l => l.to.block === b.id && l.to.port === port);
  const src = line && d.blocks.find(x => x.id === line.from.block);
  const alone = src?.type === 'Constant' && d.lines.filter(l => l.from.block === src.id).length === 1 && src.params.Wert !== undefined && !Array.isArray(src.params.Wert);
  if (alone) { b.params[name] = src.params.Wert; d.blocks = d.blocks.filter(x => x !== src); }
  d.lines = d.lines.filter(l => l !== line);
  for (const l of d.lines) if (l.to.block === b.id && l.to.port > port) l.to.port--;
  b.ports = b.ports!.filter(n => n !== name);
  if (!b.ports.length) delete b.ports;
}

/**
 * Ändert sich die Zahl der eigenen Eingänge (z. B. Vorzeichen der Summe), rücken die Leitungen an den herausgeführten
 * Parametern mit, damit jeder Parameter seine Quelle behält. Leitungen an eigenen Eingängen, die es nicht mehr gibt, gehen.
 */
export function shiftPorts(d: Diagram, b: BlockInstance, before: number, after: number) {
  if (before === after || !b.ports?.length) return;
  d.lines = d.lines.filter(l => !(l.to.block === b.id && l.to.port >= after && l.to.port < before));
  for (const l of d.lines) if (l.to.block === b.id && l.to.port >= before) l.to.port += after - before;
}
