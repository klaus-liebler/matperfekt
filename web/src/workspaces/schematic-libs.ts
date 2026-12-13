// Bibliotheksdateien für den Schaltplan lesen: SPICE-Dateien im Projekt und Bibliotheksordner auf dem Rechner (z. B. eine
// Sammlung von Herstellermodellen), die MatPerfekt sich merkt. Ein Modell aus einem Bibliotheksordner wird beim Benutzen
// nach „bibliotheken/“ ins Projekt kopiert und per .include eingebunden: das Projekt bleibt in sich vollständig.
import { project } from '../project/project';
import { fileName } from '../project/files';
import { includedFiles, indexLibrary, LIB_EXT, type LibEntry } from '../schematic/libfiles';
import type { LibContext } from '../schematic/netlist';
import type { Schematic } from '../schematic/model';

/** Unterordner im Projekt für übernommene Bibliotheksdateien */
export const LIB_DIR = 'bibliotheken';

/** Modell aus einer Bibliothek; folder: aus einem Bibliotheksordner (noch nicht im Projekt) */
export interface FoundModel extends LibEntry { folder?: LibFolder }

export interface LibFolder { id: string; handle: FileSystemDirectoryHandle }

const DB = 'matperfekt-bibliotheken', STORE = 'ordner', KEY = 'liste';
function idb<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode), req = op(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}

type Permission = { queryPermission(o: { mode: 'read' }): Promise<PermissionState>; requestPermission(o: { mode: 'read' }): Promise<PermissionState> };
const perm = (h: FileSystemDirectoryHandle) => h as unknown as Permission;

/** Ordner mit Bibliotheken kann man nur in Chrome/Edge merken (File System Access API) */
export const canAddFolder = () => 'showDirectoryPicker' in window;

export async function libFolders(): Promise<LibFolder[]> {
  return (await idb<LibFolder[] | undefined>('readonly', s => s.get(KEY)).catch(() => undefined)) ?? [];
}

/** Ordner wählen und merken; abgebrochen: undefined */
export async function addLibFolder(): Promise<LibFolder | undefined> {
  let handle: FileSystemDirectoryHandle;
  try { handle = await (window as any).showDirectoryPicker({ id: 'matperfekt-bibliothek', mode: 'read' }); } catch { return; }
  const list = await libFolders();
  for (const f of list) if (await (f.handle as any).isSameEntry?.(handle)) return f;
  const f = { id: `${handle.name}-${Date.now().toString(36)}`, handle };
  await idb('readwrite', s => s.put([...list, f], KEY));
  return f;
}

export async function removeLibFolder(id: string) {
  const list = (await libFolders()).filter(f => f.id !== id);
  await idb('readwrite', s => s.put(list, KEY));
}

/** Zugriff auf einen gemerkten Ordner: nach einem Neustart fragt der Browser erneut (nur nach einem Klick möglich) */
export async function folderAccess(f: LibFolder, ask: boolean): Promise<boolean> {
  const p = perm(f.handle);
  if ((await p.queryPermission({ mode: 'read' }).catch(() => 'denied')) === 'granted') return true;
  return ask && (await p.requestPermission({ mode: 'read' }).catch(() => 'denied')) === 'granted';
}

async function walk(dir: FileSystemDirectoryHandle, prefix: string, depth: number, out: [string, FileSystemFileHandle][]) {
  for await (const [name, h] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    if (out.length > 1000 || name.startsWith('.')) continue;
    if (h.kind === 'file') { if (LIB_EXT.test(name)) out.push([prefix + name, h as FileSystemFileHandle]); }
    else if (depth < 4 && name !== 'node_modules') await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`, depth + 1, out);
  }
}

/** Modelle in einem Bibliotheksordner (Pfade relativ zum Ordner) */
export async function scanFolder(f: LibFolder): Promise<FoundModel[]> {
  const files: [string, FileSystemFileHandle][] = [];
  await walk(f.handle, '', 0, files);
  const out: FoundModel[] = [];
  for (const [path, h] of files) {
    const r = indexLibrary(await (await h.getFile()).text(), path);
    if (!r.netlist) out.push(...r.entries.map(e => ({ ...e, folder: f })));
  }
  return out;
}

/** Modelle in den Bibliotheksdateien des Projekts (Netzlisten mit Analysen zählen nicht) */
export async function scanProject(): Promise<LibEntry[]> {
  if (!project.ready) return [];
  const out: LibEntry[] = [];
  for (const path of project.files.filter(p => LIB_EXT.test(p))) {
    try {
      const r = indexLibrary(await project.read(path), path);
      if (!r.netlist) out.push(...r.entries);
    } catch { /* Datei inzwischen weg */ }
  }
  return out;
}

/** Bibliotheken für die Netzliste: was der Plan einbindet und was es sonst im Projekt gibt */
export function libContext(s: Schematic, file: string, entries: LibEntry[]): LibContext {
  const directives = s.notes.filter(n => !n.comment).flatMap(n => n.text.split(/\r?\n/)).map(l => l.trim());
  const inc = new Set(includedFiles(directives, file).map(p => p.toLowerCase()));
  return { included: entries.filter(e => inc.has(e.file.toLowerCase())), available: entries.filter(e => !inc.has(e.file.toLowerCase())) };
}

/** Modell ins Projekt holen: Datei aus dem Bibliotheksordner nach bibliotheken/ kopieren (gibt es sie dort mit anderem
 *  Inhalt, bleibt die vorhandene). Liefert den Projektpfad der Datei. */
export async function adoptModel(m: FoundModel): Promise<string> {
  if (!m.folder) return m.file;
  const target = `${LIB_DIR}/${fileName(m.file)}`;
  const parts = m.file.split('/');
  let dir = m.folder.handle;
  for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
  const text = await (await (await dir.getFileHandle(parts.at(-1)!)).getFile()).text();
  if (!project.files.includes(target)) await project.write(target, text);
  return target;
}
