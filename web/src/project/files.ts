// Projektdateien in einem Ordner. Lokaler Ordner (File System Access API) und Browser-Speicher (OPFS) haben
// dieselbe Schnittstelle FileSystemDirectoryHandle, deshalb gibt es hier nur eine Umsetzung. Pfade mit "/".
import { FILE_EXT } from '../model-io';

export type FileKind = 'model' | 'script' | 'blocks' | 'plotstyle' | 'can' | 'circuit' | 'schematic' | 'paper';
/** paper: LaTeX-Dokument (App „LaTeX“, src/paper); neue liegen mit ihrer Vorlage in einem eigenen Ordner <Name>/paper.tex */
export const EXT: Record<FileKind, string> = { model: FILE_EXT, script: '.cs', blocks: '.blocks.cs', plotstyle: '.mpstyle.json', can: '.mpcan.json', circuit: '.cir', schematic: '.mpsch', paper: '.tex' };
/** Alle Arten (Neu-Menü, Wiederherstellen der Tabs) */
export const KINDS: FileKind[] = ['model', 'script', 'blocks', 'plotstyle', 'can', 'circuit', 'schematic', 'paper'];
/** SPICE-Netzlisten (Schaltung): .cir wie LTspice, dazu .net, .sp und .spice */
export const CIRCUIT_EXT = /\.(cir|net|sp|spice)$/i;

/** Art einer Projektdatei nach ihrer Endung; undefined: gehört nicht zum Projekt. */
export function kindOf(path: string): FileKind | undefined {
  const p = path.toLowerCase();
  return p.endsWith(EXT.model) ? 'model' : p.endsWith(EXT.plotstyle) ? 'plotstyle' : p.endsWith(EXT.can) ? 'can' : p.endsWith(EXT.blocks) ? 'blocks' : p.endsWith(EXT.script) ? 'script' : p.endsWith(EXT.schematic) ? 'schematic' : CIRCUIT_EXT.test(p) ? 'circuit' : p.endsWith(EXT.paper) ? 'paper' : undefined;
}

export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const stem = (path: string) => { const k = kindOf(path), n = fileName(path); return k === 'circuit' ? n.replace(CIRCUIT_EXT, '') : k ? n.slice(0, -EXT[k].length) : n; };

/** Ergänzt die Endung, falls sie fehlt. */
export const withExt = (path: string, kind: FileKind) => (kindOf(path) === kind ? path : path + EXT[kind]);

/** Grund, warum ein Dateiname (mit Unterordnern) nicht geht, oder null. */
export function nameProblem(path: string): string | null {
  for (const part of path.split('/')) {
    if (!part.trim()) return 'Name fehlt';
    if (/[\\:*?"<>|\u0000-\u001f]/.test(part)) return 'Nicht erlaubt: \\ : * ? " < > |';
    if (part.startsWith('.') || /[. ]$/.test(part)) return 'Namen dürfen nicht mit Punkt beginnen und nicht mit Punkt oder Leerzeichen enden';
  }
  return null;
}

const SKIP = new Set(['node_modules', 'bin', 'obj']);
const MAX_ENTRIES = 5000;

/** Alle Dateien des Projekts (auch Berichte, Daten, Bilder; ohne versteckte), sortiert. Bricht bei sehr großen Ordnern ab (truncated).
 *  Was MatPerfekt öffnen kann, sagt kindOf; der Rest steht im Explorer und öffnet sich als Vorschau (openOther). */
export async function listFiles(root: FileSystemDirectoryHandle): Promise<{ files: string[]; truncated: boolean }> {
  const files: string[] = [];
  let seen = 0;
  const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, h] of dir.entries()) {
      if (++seen > MAX_ENTRIES) return;
      if (h.kind === 'file') { if (!name.startsWith('.')) files.push(prefix + name); }
      else if (!name.startsWith('.') && !SKIP.has(name)) await walk(h as FileSystemDirectoryHandle, prefix + name + '/');
    }
  };
  await walk(root, '');
  return { files: files.sort((a, b) => a.localeCompare(b, 'de', { numeric: true })), truncated: seen > MAX_ENTRIES };
}

/** Alle Dateien unter einem Unterordner, auch andere Arten (für eigene Kurse unter kurse/). Fehlt der Ordner: leer. */
export async function listFolder(root: FileSystemDirectoryHandle, folder: string): Promise<string[]> {
  const files: string[] = [];
  let dir: FileSystemDirectoryHandle;
  try { dir = await root.getDirectoryHandle(folder); } catch { return files; }
  const walk = async (d: FileSystemDirectoryHandle, prefix: string, depth: number) => {
    for await (const [name, h] of d.entries()) {
      if (files.length > 500) return;
      if (h.kind === 'file') files.push(prefix + name);
      else if (depth < 3 && !name.startsWith('.')) await walk(h as FileSystemDirectoryHandle, prefix + name + '/', depth + 1);
    }
  };
  await walk(dir, folder + '/', 0);
  return files.sort();
}

async function locate(root: FileSystemDirectoryHandle, path: string, create = false) {
  const parts = path.split('/'), name = parts.pop()!;
  let dir = root;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return { dir, name };
}

export async function readText(root: FileSystemDirectoryHandle, path: string): Promise<string> {
  const { dir, name } = await locate(root, path);
  return (await (await dir.getFileHandle(name)).getFile()).text();
}

/** Datei als Blob (Bilder, PDF, Vorschau) */
export async function readFile(root: FileSystemDirectoryHandle, path: string): Promise<File> {
  const { dir, name } = await locate(root, path);
  return (await dir.getFileHandle(name)).getFile();
}

export async function writeText(root: FileSystemDirectoryHandle, path: string, text: string): Promise<void> { await writeData(root, path, text); }

/** Text oder Blob (Bilder, PDF, importierte Dateien) schreiben; Ordner entstehen dabei */
export async function writeData(root: FileSystemDirectoryHandle, path: string, data: string | Blob): Promise<void> {
  const { dir, name } = await locate(root, path, true);
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(data);
  await w.close();
}

export async function fileExists(root: FileSystemDirectoryHandle, path: string): Promise<boolean> {
  try {
    const { dir, name } = await locate(root, path);
    await dir.getFileHandle(name);
    return true;
  } catch (e) {
    if ((e as Error).name === 'NotFoundError') return false;
    throw e;
  }
}

export async function removeFile(root: FileSystemDirectoryHandle, path: string): Promise<void> {
  const { dir, name } = await locate(root, path);
  await dir.removeEntry(name);
}

/** Umbenennen oder verschieben. Überschreibt nie: unter Windows wäre "A.cs" → "a.cs" sonst dieselbe Datei und danach weg. */
export async function renameFile(root: FileSystemDirectoryHandle, from: string, to: string): Promise<void> {
  if (from === to) return;
  if (await fileExists(root, to)) throw new Error(`„${to}“ gibt es schon`);
  // Als Blob kopieren: auch Bilder und PDF bleiben heil
  const data = await readFile(root, from), { dir, name } = await locate(root, to, true);
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(data);
  await w.close();
  await removeFile(root, from);
}
