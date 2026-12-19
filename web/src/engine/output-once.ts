// Jeden Hardware-Ausgang gibt es nur einmal je Modell (Klaus, 18.12.2026): Zwei Blöcke an demselben Pin oder Register
// würden sich gegenseitig überschreiben. Geprüft wird bei jeder Änderung (Einfügen, Duplizieren, Parameter) und beim Öffnen,
// auch über Submodelle und Masken hinweg.
import { numericParams, type Values } from './expressions';
import { fiabRegisters } from './fiab';
import { ioPins, isIo } from './io';
import type { Model } from './model';
import { allBlocks, flatten } from './submodel';

/** Ein Block, der einen Ausgang belegt. output: der Ausgang, key: Name nach dem Auflösen, path: Submodell */
export interface OutputUse { output: string; key: string; path: string[] }

/** Alle Ausgänge des Modells. Wessen Pin noch nicht berechnet ist (Ausdruck), der fehlt. */
export function outputsOf(m: Model, values: Values = new Map()): OutputUse[] {
  let flat: Model;
  try { flat = flatten(m); } catch { return []; }   // doppelte Namen: meldet die Simulation
  const path = new Map(allBlocks(m).map(p => [p.key, p.path]));
  return flat.blocks.flatMap(b => {
    const use = (output: string): OutputUse => ({ output, key: b.id, path: path.get(b.id) ?? [] });
    if (!isIo(b.type)) return fiabRegisters(b.type).map(r => use(`FiaB-Register ${r}`));
    const params = numericParams(b, values);
    if (Object.keys(b.params).some(k => /^Pin/.test(k) && !(k in params))) return [];
    const pins = new Set(ioPins([{ ...b, params }]).filter(p => p.output).map(p => p.pin));
    return [...pins].map(pin => use(`Pin ${pin}`));
  });
}

export const twinMessage = (path: readonly string[]) => `Modell enthält bereits eine Instanz dieses Ausgangs${path.length ? ` im Submodell ${path.join('/')}` : ''}!`;

export interface Twin { existing: OutputUse; added: OutputUse; message: string }
/**
 * Ausgang, der in after öfter vorkommt als in before. Was schon vorher doppelt war (altes Modell), zählt nicht: Sonst ließe
 * sich so ein Modell nicht mehr reparieren. before leer: jeder doppelte Ausgang.
 */
export function newTwin(after: OutputUse[], before: OutputUse[] = []): Twin | undefined {
  const had = new Set(before.map(u => `${u.output}\n${u.key}`)), old = (u: OutputUse) => had.has(`${u.output}\n${u.key}`);
  const count = (list: OutputUse[], output: string) => list.filter(u => u.output === output).length;
  for (const u of after) {
    const same = after.filter(x => x.output === u.output);
    if (same.length < 2 || same.length <= count(before, u.output)) continue;
    const existing = same.find(old) ?? same[0], added = same.find(x => x !== existing && !old(x)) ?? same.find(x => x !== existing)!;
    return { existing, added, message: twinMessage(existing.path) };
  }
  return undefined;
}
