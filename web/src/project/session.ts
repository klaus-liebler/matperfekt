// Offene Tabs je Projektordner: sie sind nach dem Neuladen wieder da, sobald der Ordner wieder offen ist.
// Gespeicherte Dokumente kommen aus ihrer Datei, nur ungespeicherte Inhalte stehen im Browser.
import type { Model } from '../engine/model';
import { log } from '../log';
import { DeviceDoc, ModelDoc, SchematicDoc, TextDoc, documents, type FileDoc } from './documents';
import { docFromText } from './editors';
import { KINDS, type FileKind } from './files';
import { PaperDoc } from '../paper/paper-doc';
import { project } from './project';

interface Saved {
  kind: FileKind; name: string; file?: string; clean: boolean; active: boolean;
  synced?: string; text?: string; model?: Model; code?: number;
}
/** open: so viele docs haben einen Tab; front: der sichtbare */
interface Session { open: number; front?: number; docs: Saved[] }
const key = (id: string) => `matperfekt.tabs.${id}`;
let loading = false;

export function saveSession(): boolean {
  if (!project.ready || loading) return true;
  const inFile = (d: FileDoc) => !d.dirty && !!d.file;
  // C#-Code eines ungespeicherten Modells, der keinen eigenen Tab hat
  const open = documents.files, hidden = open.flatMap(d => (d instanceof ModelDoc && !inFile(d) && d.code && !open.includes(d.code) ? [d.code] : []));
  const all: FileDoc[] = [...open, ...new Set(hidden)];
  const docs = all.map((d): Saved => ({
    kind: d.kind, name: d.name, file: d.file, clean: !d.dirty, active: documents.active(d.kind) === d,
    ...(inFile(d) ? {} : d instanceof ModelDoc
      ? { synced: d.synced, model: d.model, code: d.code ? all.indexOf(d.code) : undefined }
      : { synced: d.synced, text: d.text }),
  }));
  try { localStorage.setItem(key(project.id), JSON.stringify({ open: open.length, front: all.indexOf(documents.front as FileDoc), docs } satisfies Session)); return true; } catch { return false; }
}

export const dropSession = () => localStorage.removeItem(key(project.id));

export async function loadSession(): Promise<void> {
  const id = project.id, stored = localStorage.getItem(key(id));
  if (!stored) return;
  loading = true;
  try {
    const s = JSON.parse(stored) as Session;
    const docs: (FileDoc | undefined)[] = s.docs.map(() => undefined);
    const tabs = () => [...documents.list.filter(d => d instanceof DeviceDoc), ...docs.slice(0, s.open).filter(d => d !== undefined)];
    const restore = async (d: Saved, i: number) => {
      try {
        if (d.clean && d.file) {
          const text = await project.read(d.file);
          (docs[i] = docFromText(d.kind, d.name, text)).attach(d.file, text);
        } else {
          const doc = d.kind === 'model' ? new ModelDoc(d.name, d.model!, docs[d.code ?? -1] as TextDoc | undefined, d.clean) : d.kind === 'schematic' ? new SchematicDoc(d.name, d.text!, d.clean) : d.kind === 'paper' ? new PaperDoc(d.name, d.text!, d.clean) : new TextDoc(d.kind, d.name, d.text!, d.clean);
          docs[i] = Object.assign(doc, { file: d.file, synced: d.synced });
        }
      } catch (e) { log('Projekt', `${d.file ?? d.name} ließ sich nicht wieder öffnen: ${(e as Error).message}`, 'warn'); }
    };
    // Erst die Texte: Modelle finden darin ihren C#-Code wieder
    for (const [i, d] of s.docs.entries()) if (d.kind !== 'model') await restore(d, i);
    if (project.id !== id) return;
    documents.list = tabs();
    for (const [i, d] of s.docs.entries()) if (d.kind === 'model') await restore(d, i);
    if (project.id !== id) return;
    documents.list = tabs();
    for (const kind of KINDS) {
      const d = docs.find((x, i) => i < s.open && x?.kind === kind && s.docs[i].active) ?? documents.list.find(x => x.kind === kind);
      if (d) documents.select(d);
    }
    const front = docs[s.front ?? -1] ?? documents.files[0];
    if (front) documents.activate(front);
  } catch (e) {
    log('Projekt', `Tabs der letzten Sitzung nicht lesbar: ${(e as Error).message}`, 'warn');
  } finally {
    loading = false;
    project.changed();
  }
}
