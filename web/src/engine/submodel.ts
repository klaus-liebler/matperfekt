// Submodelle: Ein Block enthält ein eigenes Diagramm. Zum Rechnen wird alles in eine Ebene aufgelöst.
import type { BlockInstance, Diagram, Line, Model } from './model';

export const SEP = '/';
export const keyOf = (path: readonly string[], id: string) => [...path, id].join(SEP);
/** Ausgang (Outport) im obersten Modell (aufgelöst: ohne Pfad): sein Signal geht in den Workspace */
export const isOutport = (b: { id: string; type: string }) => b.type === 'SubOut' && !b.id.includes(SEP);
/** Aufgezeichnete Outports: im obersten Modell und ohne abgehende Leitung (dort zeichnet der Editor keinen Ausgang) */
export const loggedOutports = (m: Pick<Model, 'blocks' | 'lines'>) => new Set(m.blocks.filter(b => isOutport(b) && !m.lines.some(l => l.from.block === b.id)).map(b => b.id));
/** Variablenname eines Outports: der Blockname, andere Zeichen als Buchstaben und Ziffern werden zu _ */
export const outportName = (id: string) => { const n = id.replace(/[^\p{L}\p{N}_]/gu, '_'); return /^\p{N}/u.test(n) ? `_${n}` : n; };
const number = (b: BlockInstance) => { const n = Number(b.params.Nummer); return Number.isFinite(n) ? n : 0; };

/** Blöcke "Submodelleingang" und "Submodellausgang" in der Reihenfolge der Ports */
export function portsOf(sub: Diagram | undefined): { in: BlockInstance[]; out: BlockInstance[] } {
  const list = (type: string) => (sub?.blocks ?? []).filter(b => b.type === type).sort((a, b) => number(a) - number(b));
  return { in: list('SubIn'), out: list('SubOut') };
}

export interface Placed { block: BlockInstance; path: string[]; key: string }
/** Alle Blöcke, auch die in Submodellen. key ist der Name nach dem Auflösen. */
export function allBlocks(d: Diagram, path: string[] = []): Placed[] {
  return d.blocks.flatMap(b => [{ block: b, path, key: keyOf(path, b.id) }, ...(b.sub ? allBlocks(b.sub, [...path, b.id]) : [])]);
}

/** Dasselbe Modell ohne Submodelle. Innere Blöcke heißen dann "Submodell/Block". */
export function flatten(m: Model): Model {
  if (!m.blocks.some(b => b.type === 'Submodel')) return m;
  const blocks: BlockInstance[] = [], lines: Line[] = [], seen = new Set<string>();
  const add = (d: Diagram, path: string[]) => {
    const subs = new Map(d.blocks.filter(b => b.type === 'Submodel').map(b => [b.id, portsOf(b.sub)]));
    for (const b of d.blocks) {
      const id = keyOf(path, b.id);
      if (b.type === 'Submodel') { if (b.sub) add(b.sub, [...path, b.id]); continue; }
      if (seen.has(id)) throw new Error(`Den Block "${id}" gibt es doppelt. Bitte einen davon umbenennen`);
      seen.add(id);
      blocks.push({ ...b, id });
    }
    const end = (e: Line['to'], out: boolean) => {
      const ports = subs.get(e.block);
      if (!ports) return { block: keyOf(path, e.block), port: e.port };
      const port = ports[out ? 'out' : 'in'][e.port];
      return port && { block: keyOf([...path, e.block], port.id), port: 0 };
    };
    for (const l of d.lines) { const from = end(l.from, true), to = end(l.to, false); if (from && to) lines.push({ ...l, from, to }); }
  };
  add(m, []);
  return { ...m, blocks, lines };
}

/** Passt die Leitungen am Submodell an, wenn sich dessen Ports geändert haben. old: Stand von vorher */
export function reconnect(parent: Diagram, block: string, old: ReturnType<typeof portsOf>, now: ReturnType<typeof portsOf>) {
  const move = (e: Line['to'], out: boolean) => {
    if (e.block !== block) return true;
    const k = out ? 'out' : 'in', port = now[k].indexOf(old[k][e.port]);
    if (port < 0) return false;
    e.port = port;
    return true;
  };
  parent.lines = parent.lines.filter(l => { const a = move(l.from, true), b = move(l.to, false); return a && b; });
}
