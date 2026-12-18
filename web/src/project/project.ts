// Das geöffnete Projekt ist ein lokaler Ordner (Chrome/Edge). Browser ohne File System Access API (Firefox, Safari)
// arbeiten in benannten Arbeitsordnern im Browser-Speicher (browser-folders.ts), mit Import vom Rechner und Export als ZIP.
// Benutzte Ordner stehen als Handle in IndexedDB; nach einem Neustart braucht der Zugriff meist eine neue
// Erlaubnis, und die gibt es nur nach einem Klick (recent, reopen).
import * as fs from './files';
import * as bf from './browser-folders';
import { zipStore } from './zip';

const DB = 'matperfekt', STORE = 'handles', RECENT = 'recent', CURRENT = 'matperfekt.folder';
/** Beispielordner: Kennung und Ordner im Browser-Speicher */
const EXAMPLES_ID = 'examples', EXAMPLES_DIR = 'beispiele';
/** Kennung eines Arbeitsordners im Browser-Speicher */
const OPFS = 'opfs:';
/** Arbeitsordner für „Beispiele zum Bearbeiten“ ohne Ordnerzugriff */
const EXAMPLES_WORK = 'Beispiele';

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
  /** examples: die mitgelieferten Beispiele, schreibgeschützt (Kopie im Browser-Speicher, bei jedem Öffnen frisch) */
  kind: 'browser' | 'folder' | 'examples' = 'folder';
  /** Kennung des offenen Ordners, bleibt über Sitzungen gleich. Leer: kein Projekt offen. */
  id = '';
  /** Unterordner, den der Explorer zeigt ("a/b/"); neue Dateien entstehen dort. Leer: der ganze Ordner. */
  folder = '';
  /** Zuletzt benutzte Ordner, der neueste zuerst */
  recent: RecentFolder[] = [];
  /** Ein Projekt wurde geöffnet (stellt die Tabs wieder her). */
  onOpen: () => Promise<void> = async () => {};

  get name() { return !this.root ? '' : this.kind === 'folder' ? this.root.name : this.kind === 'examples' ? 'Beispiele (schreibgeschützt)' : `${this.root.name} (Browser-Speicher)`; }
  get readOnly() { return this.kind === 'examples'; }
  get ready() { return !!this.root; }
  /** Ordner auf dem Rechner öffnen (Chrome/Edge); sonst Arbeitsordner im Browser-Speicher */
  get canOpenFolder() { return bf.canPickFolders(window); }
  /** Arbeitsordner im Browser-Speicher (nur ohne Ordnerzugriff), für Explorer und Startseite */
  workFolders: string[] = [];
  /** Name des offenen Arbeitsordners im Browser-Speicher */
  get workFolder() { return this.kind === 'browser' && this.root ? this.root.name : ''; }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  /** Ordner des offenen Projekts (Wächter für Änderungen von außen, watch.ts) */
  get rootHandle() { return this.root; }
  /** Vor (done = false) und nach jedem eigenen Schreiben (watch.ts merkt sich den Stand: kein Fehlalarm) */
  onWrite?: (paths: string[], done: boolean) => void;
  /** Dateiliste neu lesen, ohne sie zu übernehmen */
  async listNow() { return (await fs.listFiles(this.dir)).files; }
  changed() { for (const l of this.listeners) l(); }

  async start() {
    if (localStorage.getItem(CURRENT) === EXAMPLES_ID) { try { return await this.openExamples(); } catch { /* ohne Browser-Speicher */ } }
    if (!this.canOpenFolder) {
      const root = await bf.opfs();
      await bf.migrateLegacy(root).catch(() => undefined);
      this.workFolders = await bf.listWorkFolders(root);
      const cur = localStorage.getItem(CURRENT) ?? '', name = cur.startsWith(OPFS) ? cur.slice(OPFS.length) : '';
      if (name && this.workFolders.includes(name)) return this.openWorkFolder(name);
      return this.changed();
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

  /** Ordner auswählen und öffnen; ohne Ordnerzugriff: Arbeitsordner im Browser-Speicher wählen (auch neu oder importiert) */
  async openFolder(): Promise<void> {
    if (!this.canOpenFolder) return this.chooseWorkFolder();
    let h: FileSystemDirectoryHandle;
    try { h = await (window as any).showDirectoryPicker({ id: 'matperfekt', mode: 'readwrite' }); }
    catch (e) { if ((e as Error).name === 'AbortError') return; throw e; }
    await this.adopt(h);
  }

  /** Die mitgelieferten Beispiele schreibgeschützt öffnen (Startfenster) */
  async openExamples(): Promise<void> {
    const { EXAMPLE_FILES } = await import('./example-files');
    const opfs = await navigator.storage.getDirectory();
    await opfs.removeEntry(EXAMPLES_DIR, { recursive: true }).catch(() => undefined);   // immer frisch: niemand ändert die Beispiele
    const dir = await opfs.getDirectoryHandle(EXAMPLES_DIR, { create: true });
    for (const [path, text] of EXAMPLE_FILES) await fs.writeText(dir, path, text);
    await this.use(dir, 'examples', EXAMPLES_ID);
    localStorage.setItem(CURRENT, EXAMPLES_ID);
  }

  /**
   * Alle Beispiele in einen Arbeitsordner kopieren (Ordnerwahl) und ihn öffnen. Gibt es Dateien schon, wird gefragt:
   * überschreiben oder die vorhandenen behalten. extra: danach noch diese Datei schreiben (Speichern aus dem Beispielordner).
   * false: abgebrochen
   */
  async copyExamples(extra?: { path: string; text: string }): Promise<boolean> {
    let h: FileSystemDirectoryHandle;
    // ohne Ordnerzugriff: Arbeitsordner „Beispiele“ im Browser-Speicher
    if (!this.canOpenFolder) h = await bf.workFolder(await bf.opfs(), EXAMPLES_WORK, true);
    else {
      try { h = await (window as any).showDirectoryPicker({ id: 'matperfekt', mode: 'readwrite' }); }
      catch (e) { if ((e as Error).name === 'AbortError') return false; throw e; }
    }
    const { EXAMPLE_FILES } = await import('./example-files');
    const there: string[] = [];
    for (const [path] of EXAMPLE_FILES) if (await fs.fileExists(h, path)) there.push(path);
    let keep = false;
    if (there.length) {
      const { choiceDialog } = await import('@klaus-liebler/ui-shell/shell/dialogs.ts');
      const a = await choiceDialog({ title: 'Dateien gibt es schon', message: `${there.length} der ${EXAMPLE_FILES.length} Beispieldateien liegen schon im Ordner „${h.name}“ (z. B. ${there.slice(0, 3).join(', ')}).`,
        choices: [{ id: 'keep', label: 'Vorhandene behalten', primary: true }, { id: 'over', label: 'Überschreiben', danger: true }] });
      if (a !== 'keep' && a !== 'over') return false;
      keep = a === 'keep';
    }
    for (const [path, text] of EXAMPLE_FILES) if (!(keep && there.includes(path))) await fs.writeText(h, path, text);
    if (extra) await fs.writeText(h, extra.path, extra.text);
    if (this.canOpenFolder) await this.adopt(h); else await this.openWorkFolder(EXAMPLES_WORK);
    return true;
  }

  // ---- Arbeitsordner im Browser-Speicher (ohne Ordnerzugriff) ----

  /** Arbeitsordner im Browser-Speicher öffnen und den Browser bitten, ihn dauerhaft zu behalten */
  async openWorkFolder(name: string): Promise<void> {
    const root = await bf.opfs();
    await this.use(await bf.workFolder(root, name), 'browser', OPFS + name);
    localStorage.setItem(CURRENT, OPFS + name);
    this.workFolders = await bf.listWorkFolders(root);
    void bf.requestPersist();
    this.changed();
  }

  /** Auswahl: vorhandener Arbeitsordner (auch löschen), neuer oder vom Rechner importierter */
  async chooseWorkFolder(): Promise<void> {
    const root = await bf.opfs(), { listDialog } = await import('@klaus-liebler/ui-shell/shell/dialogs.ts');
    this.workFolders = await bf.listWorkFolders(root);
    const id = await listDialog({
      title: 'Arbeitsordner öffnen',
      message: 'Dieser Browser kann keine Ordner auf dem Rechner öffnen. Die Arbeitsordner liegen im Browser-Speicher; regelmäßig als ZIP sichern (Projekt-Explorer ▸ ZIP).',
      items: [{ id: '\0new', label: '＋ Neuer Arbeitsordner …', group: 'Neu' }, { id: '\0import', label: '⇪ Ordner vom Rechner importieren …', group: 'Neu' },
        ...this.workFolders.map(n => ({ id: n, label: n, group: 'Im Browser-Speicher', removable: n !== this.workFolder }))],
      confirm: 'Öffnen',
      remove: async it => { try { await bf.removeWorkFolder(root, it.id); this.workFolders = this.workFolders.filter(n => n !== it.id); return null; } catch (e) { return (e as Error).message; } },
    });
    if (id === '\0new') return this.newWorkFolder();
    if (id === '\0import') return this.pickImportFolder();
    if (id) await this.openWorkFolder(id);
  }

  async newWorkFolder(): Promise<void> {
    const root = await bf.opfs(), names = await bf.listWorkFolders(root), { promptDialog } = await import('@klaus-liebler/ui-shell/shell/dialogs.ts');
    const name = await promptDialog({ title: 'Neuer Arbeitsordner', message: 'Im Browser-Speicher', label: 'Name', validate: v => bf.folderNameProblem(v, names) });
    if (name === null) return;
    await bf.workFolder(root, name.trim(), true);
    await this.openWorkFolder(name.trim());
  }

  /** Ordner vom Rechner wählen (nur lesend, input webkitdirectory) und als Arbeitsordner übernehmen */
  async pickImportFolder(): Promise<void> {
    const files = await pickFiles(true);
    if (files.length) await this.importFolder(files);
  }

  /**
   * Dateien eines Ordners vom Rechner (webkitRelativePath „Ordner/a/b.cs“) in den gleichnamigen Arbeitsordner kopieren
   * (gibt es ihn, dorthin; vorhandene Dateien: fragen) und ihn öffnen
   */
  async importFolder(files: File[]): Promise<void> {
    const rel = (f: File) => (f.webkitRelativePath || f.name).replace(/\\/g, '/');
    const top = rel(files[0]).includes('/') ? rel(files[0]).split('/')[0] : 'Import';
    const root = await bf.opfs(), name = top.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '') || 'Import';
    const dir = await bf.workFolder(root, name, true);
    const entries = files.map(f => [rel(f).startsWith(top + '/') ? rel(f).slice(top.length + 1) : rel(f), f] as const)
      .filter(([p]) => p && !p.split('/').some(s => s.startsWith('.') || s === 'node_modules'));
    if (!(await writeAll(dir, entries, name))) return;
    await this.openWorkFolder(name);
  }

  /** Einzelne Dateien vom Rechner (Auswahl oder Drag & Drop) in den offenen Ordner (Unterordner des Explorers) kopieren */
  async importFiles(files: File[], folder = this.folder): Promise<number> {
    const dir = this.writable;
    const entries = files.map(f => [folder + f.name, f] as const);
    const n = await writeAll(dir, entries, this.root!.name);
    await this.refresh();
    return n;
  }
  async pickImportFiles(): Promise<number> {
    const files = await pickFiles(false);
    return files.length ? this.importFiles(files) : 0;
  }

  /** Eine Datei des Projekts herunterladen */
  async downloadFile(path: string) { bf.download(await this.readFile(path), fs.fileName(path)); }

  /** Den ganzen offenen Ordner als ZIP (ohne Kompression); Dateiname: Ordnername.zip */
  async zip(): Promise<{ name: string; data: Uint8Array; count: number }> {
    const root = this.dir, { files } = await fs.listFiles(root), entries = [];
    for (const path of files) { const f = await fs.readFile(root, path); entries.push({ path, data: new Uint8Array(await f.arrayBuffer()), date: new Date(f.lastModified || Date.now()) }); }
    return { name: `${root.name.replace(/[\\/:*?"<>|]/g, '_') || 'matperfekt'}.zip`, data: zipStore(entries), count: files.length };
  }
  async downloadZip() { const z = await this.zip(); bf.download(new Blob([z.data as BlobPart], { type: 'application/zip' }), z.name); }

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
  /** Für Änderungen: nicht im Beispielordner */
  private get writable() {
    if (this.readOnly) throw new Error('Der Beispielordner ist schreibgeschützt. Ansicht ▸ Startseite ▸ „Beispiele in Arbeitsordner kopieren“, dann dort ändern');
    return this.dir;
  }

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
  async write(path: string, text: string) {
    const dir = this.writable;
    this.onWrite?.([path], false);
    try { await fs.writeText(dir, path, text); } finally { this.onWrite?.([path], true); }
    await this.refresh();
  }
  /** Mehrere Dateien (Text oder Binär) auf einmal schreiben, z. B. ein neues Paper mit seiner Vorlage */
  async writeMany(files: Iterable<[string, string | Uint8Array]>) {
    const dir = this.writable;
    const all = [...files], paths = all.map(([p]) => p);
    this.onWrite?.(paths, false);
    try { for (const [path, data] of all) await fs.writeData(dir, path, typeof data === 'string' ? data : new Blob([data as BlobPart])); }
    finally { this.onWrite?.(paths, true); }
    await this.refresh();
  }
  async remove(path: string) { const dir = this.writable; this.onWrite?.([path], false); try { await fs.removeFile(dir, path); } finally { this.onWrite?.([path], true); } await this.refresh(); }
  async rename(from: string, to: string) { const dir = this.writable; this.onWrite?.([from, to], false); try { await fs.renameFile(dir, from, to); } finally { this.onWrite?.([from, to], true); } await this.refresh(); }
}

/** Dateien vom Rechner wählen (directory: einen ganzen Ordner, nur lesend); abgebrochen: leer */
function pickFiles(directory: boolean): Promise<File[]> {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    if (directory) input.webkitdirectory = true;
    input.className = 'mp-file-pick';
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve([...input.files ?? []]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

/** Dateien schreiben; gibt es welche schon, fragen: vorhandene behalten oder überschreiben. Abgebrochen: 0 */
async function writeAll(dir: FileSystemDirectoryHandle, entries: (readonly [string, Blob])[], where: string): Promise<number> {
  const there: string[] = [];
  for (const [p] of entries) if (await fs.fileExists(dir, p)) there.push(p);
  let keep = false;
  if (there.length) {
    const { choiceDialog } = await import('@klaus-liebler/ui-shell/shell/dialogs.ts');
    const a = await choiceDialog({ title: 'Dateien gibt es schon', message: `${there.length} von ${entries.length} Dateien liegen schon in „${where}“ (z. B. ${there.slice(0, 3).join(', ')}).`,
      choices: [{ id: 'keep', label: 'Vorhandene behalten', primary: true }, { id: 'over', label: 'Überschreiben', danger: true }] });
    if (a !== 'keep' && a !== 'over') return 0;
    keep = a === 'keep';
  }
  let n = 0;
  for (const [p, data] of entries) if (!(keep && there.includes(p))) { await fs.writeData(dir, p, data); n++; }
  return n;
}

export const project = new Project();
