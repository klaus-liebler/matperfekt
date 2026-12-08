// Das geöffnete Projekt ist ein lokaler Ordner (Chrome/Edge). Nur Browser ohne File System Access API
// (Firefox, Safari) arbeiten stattdessen im Browser-Speicher.
// Benutzte Ordner stehen als Handle in IndexedDB; nach einem Neustart braucht der Zugriff meist eine neue
// Erlaubnis, und die gibt es nur nach einem Klick (recent, reopen).
import * as fs from './files';

const DB = 'matperfekt', STORE = 'handles', RECENT = 'recent', CURRENT = 'matperfekt.folder';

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

type Permission = { queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>; requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState> };
const perm = (h: FileSystemDirectoryHandle) => h as unknown as Permission;
export interface RecentFolder { id: string; handle: FileSystemDirectoryHandle }

class Project {
  private root?: FileSystemDirectoryHandle;
  private listeners = new Set<() => void>();
  files: string[] = [];
  truncated = false;
  kind: 'browser' | 'folder' = 'folder';
  /** Kennung des offenen Ordners, bleibt über Sitzungen gleich. Leer: kein Projekt offen. */
  id = '';
  /** Unterordner, den der Explorer zeigt ("a/b/"); neue Dateien entstehen dort. Leer: der ganze Ordner. */
  folder = '';
  /** Zuletzt benutzte Ordner, der neueste zuerst */
  recent: RecentFolder[] = [];
  /** Ein Projekt wurde geöffnet (stellt die Tabs wieder her). */
  onOpen: () => Promise<void> = async () => {};

  get name() { return !this.root ? '' : this.kind === 'folder' ? this.root.name : 'Browser-Speicher'; }
  get ready() { return !!this.root; }
  get canOpenFolder() { return 'showDirectoryPicker' in window; }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  changed() { for (const l of this.listeners) l(); }

  async start() {
    if (!this.canOpenFolder) {
      if (!navigator.storage?.getDirectory) throw new Error('Dieser Browser hat keinen Dateispeicher (nur über https:// oder localhost)');
      return this.use(await (await navigator.storage.getDirectory()).getDirectoryHandle('projekt', { create: true }), 'browser', 'browser');
    }
    this.recent = (await idb<RecentFolder[] | undefined>('readonly', s => s.get(RECENT)).catch(() => undefined)) ?? [];
    const last = this.recent.find(r => r.id === localStorage.getItem(CURRENT));
    if (last && (await perm(last.handle).queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted') {
      try { return await this.use(last.handle, 'folder', last.id); } catch { /* Ordner verschoben oder gelöscht */ }
    }
    this.changed();
  }

  private async use(root: FileSystemDirectoryHandle, kind: Project['kind'], id: string) {
    const list = await fs.listFiles(root); // erst lesen: schlägt es fehl, öffnet sich nichts
    this.root = root; this.kind = kind; this.id = id; this.folder = ''; this.files = list.files; this.truncated = list.truncated;
    this.changed();
    await this.onOpen();
  }

  /** Ordner auswählen und öffnen. */
  async openFolder(): Promise<void> {
    let h: FileSystemDirectoryHandle;
    try { h = await (window as any).showDirectoryPicker({ id: 'matperfekt', mode: 'readwrite' }); }
    catch (e) { if ((e as Error).name === 'AbortError') return; throw e; }
    await this.adopt(h);
  }

  /** Einen früher benutzten Ordner wieder öffnen (nur aus einem Klick heraus). */
  async reopen(r: RecentFolder): Promise<void> {
    if ((await perm(r.handle).requestPermission({ mode: 'readwrite' })) === 'granted') await this.adopt(r.handle);
  }

  private async adopt(handle: FileSystemDirectoryHandle) {
    let id = '';
    for (const r of this.recent) if (await r.handle.isSameEntry(handle)) id = r.id;
    id ||= crypto.randomUUID();
    await this.use(handle, 'folder', id);
    this.recent = [{ id, handle }, ...this.recent.filter(r => r.id !== id)];
    localStorage.setItem(CURRENT, id);
    await idb('readwrite', s => s.put(this.recent, RECENT)).catch(() => undefined); // sonst nur für diese Sitzung
  }

  close() {
    this.root = undefined; this.id = ''; this.folder = ''; this.files = []; this.truncated = false;
    localStorage.removeItem(CURRENT);
    this.changed();
  }

  private get dir() { if (!this.root) throw new Error('Kein Ordner geöffnet'); return this.root; }

  async refresh() {
    const root = this.dir, list = await fs.listFiles(root);
    if (root !== this.root) return; // inzwischen anderes Projekt
    this.files = list.files; this.truncated = list.truncated;
    this.changed();
  }
  read(path: string) { return fs.readText(this.dir, path); }
  /** Datei als Blob (Vorschau von Bildern, PDF, Berichten) */
  readFile(path: string) { return fs.readFile(this.dir, path); }
  exists(path: string) { return fs.fileExists(this.dir, path); }
  /** Alle Dateien unter einem Unterordner, auch Markdown und JSON */
  listFolder(folder: string) { return fs.listFolder(this.dir, folder); }
  async write(path: string, text: string) { await fs.writeText(this.dir, path, text); await this.refresh(); }
  async remove(path: string) { await fs.removeFile(this.dir, path); await this.refresh(); }
  async rename(from: string, to: string) { await fs.renameFile(this.dir, from, to); await this.refresh(); }
}

export const project = new Project();
