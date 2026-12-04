// Das geöffnete Projekt: ein lokaler Ordner (Chrome/Edge) oder der Browser-Speicher.
// Der zuletzt benutzte Ordner steht als Handle in IndexedDB; nach einem Neustart braucht der Zugriff meist
// eine neue Erlaubnis, und die gibt es nur nach einem Klick (pendingFolder).
import * as fs from './files';

const DB = 'matperfekt', STORE = 'handles', KEY = 'folder';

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

class Project {
  private root?: FileSystemDirectoryHandle;
  private listeners = new Set<() => void>();
  files: string[] = [];
  truncated = false;
  kind: 'browser' | 'folder' = 'browser';
  /** Ordner der letzten Sitzung, der erst nach einem Klick wieder geöffnet werden darf. */
  pendingFolder?: FileSystemDirectoryHandle;
  /** Der Projektordner wechselt: geöffnete Dateien gehören nicht mehr zum Projekt. */
  onSwitch: () => void = () => {};

  get name() { return this.kind === 'folder' ? this.root!.name : 'Browser-Speicher'; }
  get ready() { return !!this.root; }
  get canOpenFolder() { return 'showDirectoryPicker' in window; }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  changed() { for (const l of this.listeners) l(); }

  async start() {
    const saved = await idb<FileSystemDirectoryHandle | undefined>('readonly', s => s.get(KEY)).catch(() => undefined);
    if (saved && (await perm(saved).queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted') {
      try { return await this.use(saved, 'folder'); } catch { /* Ordner verschoben oder gelöscht */ }
    }
    this.pendingFolder = saved;
    await this.use(await this.browserRoot(), 'browser');
  }

  private async browserRoot() {
    if (!navigator.storage?.getDirectory) throw new Error('Dieser Browser hat keinen Dateispeicher (nur über https:// oder localhost)');
    return (await navigator.storage.getDirectory()).getDirectoryHandle('projekt', { create: true });
  }

  private async use(root: FileSystemDirectoryHandle, kind: Project['kind']) {
    const list = await fs.listFiles(root); // erst lesen: schlägt es fehl, bleibt das bisherige Projekt offen
    const switched = this.ready;
    this.root = root; this.kind = kind; this.files = list.files; this.truncated = list.truncated;
    if (switched) this.onSwitch();
    this.changed();
  }

  /** Ordner auswählen. false: abgebrochen. */
  async openFolder(): Promise<boolean> {
    let h: FileSystemDirectoryHandle;
    try { h = await (window as any).showDirectoryPicker({ id: 'matperfekt', mode: 'readwrite' }); }
    catch (e) { if ((e as Error).name === 'AbortError') return false; throw e; }
    await this.adopt(h);
    return true;
  }

  /** Ordner der letzten Sitzung wieder öffnen (nur aus einem Klick heraus). */
  async reopenFolder(): Promise<boolean> {
    const h = this.pendingFolder;
    if (!h || (await perm(h).requestPermission({ mode: 'readwrite' })) !== 'granted') return false;
    await this.adopt(h);
    return true;
  }

  private async adopt(h: FileSystemDirectoryHandle) {
    await this.use(h, 'folder');
    this.pendingFolder = undefined;
    await idb('readwrite', s => s.put(h, KEY)).catch(() => undefined); // sonst nur für diese Sitzung
    this.changed();
  }

  async useBrowser() {
    await this.use(await this.browserRoot(), 'browser');
    this.pendingFolder = undefined;
    await idb('readwrite', s => s.delete(KEY)).catch(() => undefined);
    this.changed();
  }

  private get dir() { if (!this.root) throw new Error('Kein Projekt geöffnet'); return this.root; }

  async refresh() {
    const root = this.dir, list = await fs.listFiles(root);
    if (root !== this.root) return; // inzwischen anderes Projekt
    this.files = list.files; this.truncated = list.truncated;
    this.changed();
  }
  read(path: string) { return fs.readText(this.dir, path); }
  exists(path: string) { return fs.fileExists(this.dir, path); }
  async write(path: string, text: string) { await fs.writeText(this.dir, path, text); await this.refresh(); }
  async remove(path: string) { await fs.removeFile(this.dir, path); await this.refresh(); }
  async rename(from: string, to: string) { await fs.renameFile(this.dir, from, to); await this.refresh(); }
}

export const project = new Project();
