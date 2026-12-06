// Submodelle: Ein Block enthält ein eigenes Diagramm. Zum Rechnen wird alles in eine Ebene aufgelöst.
import type { BlockInstance, Diagram, Line, Model } from './model';
import { SimulationError } from './simulator';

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
  if (!m.blocks.some(b => b.type === 'Submodel' || b.type === 'Goto' || b.type === 'From')) return m;
  const blocks: BlockInstance[] = [], lines: Line[] = [], seen = new Set<string>(), level = new Map<string, string>();
  const add = (d: Diagram, path: string[]) => {
    for (const b of d.blocks) level.set(keyOf(path, b.id), path.join('/'));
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
  return gotos({ ...m, blocks, lines }, level);
}

/** Goto/From: Leitungen vom From kommen direkt aus der Quelle am Goto; beide Blöcke fallen weg.
 * Lokal gilt ein Goto nur auf seiner Ebene (Submodell), global im ganzen Modell. */
function gotos(m: Model, level: Map<string, string>): Model {
  const gs = m.blocks.filter(b => b.type === 'Goto'), fs = m.blocks.filter(b => b.type === 'From');
  if (!gs.length && !fs.length) return m;
  const name = (b: BlockInstance) => String(b.params.Name ?? 'A'), global = (b: BlockInstance) => Number(b.params.Sichtbarkeit ?? 0) === 1;
  const tags = new Map<string, BlockInstance>();
  for (const g of gs) {
    const k = global(g) ? `*|${name(g)}` : `${level.get(g.id) ?? ''}|${name(g)}`;
    if (tags.has(k)) throw new SimulationError(`Goto "${name(g)}" gibt es zweimal (${tags.get(k)!.id} und ${g.id})`, g.id);
    tags.set(k, g);
  }
  const source = new Map<string, Line['from'] | undefined>();
  for (const f of fs) {
    const g = tags.get(`${level.get(f.id) ?? ''}|${name(f)}`) ?? tags.get(`*|${name(f)}`);
    if (!g) throw new SimulationError(`From "${name(f)}": kein Goto mit diesem Namen auf dieser Ebene (oder global)`, f.id);
    source.set(f.id, m.lines.find(l => l.to.block === g.id)?.from);
  }
  const gone = new Set([...gs, ...fs].map(b => b.id));
  const lines = m.lines.flatMap(l => {
    if (l.to.block && gone.has(l.to.block)) return [];
    if (!source.has(l.from.block)) return [l];
    const from = source.get(l.from.block);
    return from ? [{ ...l, from }] : []; // offenes Goto: der Eingang bleibt offen
  });
  return { ...m, blocks: m.blocks.filter(b => !gone.has(b.id)), lines };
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
