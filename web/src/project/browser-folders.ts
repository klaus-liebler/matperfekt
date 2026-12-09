// Arbeitsordner im Browser-Speicher (Origin Private File System), für Browser ohne Ordnerzugriff (Firefox, Safari;
// Klaus, 9.12.2026). Jeder Arbeitsordner ist ein Unterordner von „arbeitsordner“; Explorer, Speichern und alles andere
// arbeiten darauf wie auf einem echten Ordner (FileSystemDirectoryHandle). Erkannt wird am fehlenden showDirectoryPicker,
// nicht am Browsernamen. Chrome und Edge öffnen weiter echte Ordner.
import * as fs from './files';

export const BASE = 'arbeitsordner';
/** Früher gab es genau einen Ordner „projekt“ im Browser-Speicher; er wird beim ersten Start zum Arbeitsordner „Projekt“ */
const LEGACY = 'projekt', LEGACY_NAME = 'Projekt';

/** Ordnerzugriff auf dem Rechner (File System Access API)? */
export const canPickFolders = (w: object = globalThis) => 'showDirectoryPicker' in w;

export async function opfs(): Promise<FileSystemDirectoryHandle> {
  if (!navigator.storage?.getDirectory) throw new Error('Dieser Browser hat keinen Dateispeicher (nur über https:// oder localhost)');
  return navigator.storage.getDirectory();
}

/** Warum ein Name nicht als Arbeitsordner taugt; null: passt */
export function folderNameProblem(name: string, existing: string[] = []): string | null {
  const n = name.trim();
  if (!n) return 'Bitte einen Namen eingeben';
  if (/[\\/:*?"<>|]/.test(n) || n.startsWith('.')) return 'Ohne / \\ : * ? " < > | und nicht mit Punkt beginnen';
  if (n.length > 80) return 'Höchstens 80 Zeichen';
  if (existing.some(e => e.toLowerCase() === n.toLowerCase())) return `„${n}“ gibt es schon`;
  return null;
}

async function base(root: FileSystemDirectoryHandle) { return root.getDirectoryHandle(BASE, { create: true }); }

/** Namen der Arbeitsordner, sortiert */
export async function listWorkFolders(root: FileSystemDirectoryHandle): Promise<string[]> {
  const out: string[] = [];
  for await (const [name, h] of (await base(root)).entries()) if (h.kind === 'directory') out.push(name);
  return out.sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
}

export async function workFolder(root: FileSystemDirectoryHandle, name: string, create = false): Promise<FileSystemDirectoryHandle> {
  return (await base(root)).getDirectoryHandle(name.trim(), { create });
}

export async function workFolderExists(root: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try { await workFolder(root, name); return true; } catch { return false; }
}

export async function removeWorkFolder(root: FileSystemDirectoryHandle, name: string): Promise<void> {
  await (await base(root)).removeEntry(name, { recursive: true });
}

/** Alle Dateien von from nach to kopieren (als Blob: auch Bilder bleiben heil) */
export async function copyTree(from: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle): Promise<number> {
  const { files } = await fs.listFiles(from);
  for (const f of files) await fs.writeData(to, f, await fs.readFile(from, f));
  return files.length;
}

/** Alten Ordner „projekt“ einmalig in den Arbeitsordner „Projekt“ übernehmen (dann löschen) */
export async function migrateLegacy(root: FileSystemDirectoryHandle): Promise<void> {
  let old: FileSystemDirectoryHandle;
  try { old = await root.getDirectoryHandle(LEGACY); } catch { return; }
  if (!(await fs.listFiles(old)).files.length) { await root.removeEntry(LEGACY, { recursive: true }); return; }
  if (await workFolderExists(root, LEGACY_NAME)) return;   // schon übernommen, Löschen hat nicht geklappt: nichts doppelt
  await copyTree(old, await workFolder(root, LEGACY_NAME, true));
  await root.removeEntry(LEGACY, { recursive: true });
}

/** Browser bitten, den Speicher nicht von sich aus zu leeren; true: zugesagt, undefined: geht hier nicht */
export async function requestPersist(): Promise<boolean | undefined> {
  try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()); } catch { return undefined; }
}

/** Datei (Blob) mit Namen herunterladen */
export function download(data: Blob, name: string) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
