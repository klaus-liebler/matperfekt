// Dateien, die andere Programme ändern (Klaus, 17.12.2026: Papers gemeinsam mit Claude, das die Dateien auf der Platte
// ändert): erkennen und neu laden, für alle Dokumentarten und die Dateiliste.
//
// Erkennen: FileSystemObserver, wo der Browser ihn hat (Chrome/Edge), sonst Abfrage von Größe und Änderungszeit der offenen
// Dateien alle 2 s bei sichtbarem Tab und sofort, wenn das Fenster den Fokus zurückbekommt. Die Dateiliste wird dabei mit
// abgeglichen (neue und gelöschte Dateien, z. B. Bilder). Eigene Speichervorgänge lösen nichts aus: project meldet jedes
// Schreiben (onWrite), und ein Inhalt gleich dem zuletzt gelesenen/geschriebenen (doc.synced) gilt nicht als Änderung.
//
// Verhalten: ohne ungespeicherte Änderungen neu laden (Monaco-Texte als ein Rückgängig-Schritt mit Schreibmarke, Modelle und
// Schaltpläne als ein Schritt im Verlauf), Hinweis „Von außen geändert – neu geladen“. Läuft gerade eine Simulation, eine
// Messung oder ein Hardwarelauf mit dem Dokument (busy), erst nach dem Lauf. Mit ungespeicherten Änderungen: Konflikt, die
// Leiste (external-bar.ts) bietet Neu laden · Meine Fassung behalten · Vergleichen.
import { log } from '../log';
import { modelText, parse } from '../model-io';
import { parseSchematic, schematicText } from '../schematic/model';
import { ModelDoc, SchematicDoc, TextDoc, documents, replaceModelText, type FileDoc } from './documents';
import { fileName } from './files';
import { project } from './project';
import type { PaperDoc, SideText } from '../paper/paper-doc';

/** Dateisystem, wie der Wächter es braucht (im Test ein Speicher) */
export interface WatchIO {
  list(): Promise<string[]>;
  /** Größe und Änderungszeit; undefined: Datei fehlt */
  stat(path: string): Promise<string | undefined>;
  read(path: string): Promise<string>;
}

/** Datei von außen geändert, das Dokument hat ungespeicherte Änderungen */
export interface Conflict { doc: FileDoc; path: string; disk: string; mine: () => string; side?: SideText }

export type WatchEvent =
  | { type: 'reloaded' | 'merged'; doc: FileDoc; path: string }
  | { type: 'conflict' | 'resolved'; doc: FileDoc }
  | { type: 'deferred'; doc: FileDoc; why: string }
  | { type: 'files'; added: string[]; removed: string[] }
  | { type: 'changed'; path: string };

const isPaper = (d: FileDoc): d is PaperDoc => d.kind === 'paper';

/** Neuen Dateiinhalt ins Dokument übernehmen, ohne Verlauf und Ansicht zu verlieren */
export function applyText(d: FileDoc, text: string): void {
  if (d instanceof ModelDoc) {
    const f = parse(text);
    d.history.push(modelText(f.model));
    if (f.csharp && d.code) d.code.text = f.csharp;
  } else if (d instanceof SchematicDoc) d.history.push(schematicText(parseSchematic(text)));
  else if (d instanceof TextDoc) {
    const m = d.loadedModel;
    // ein Schritt zum Rückgängigmachen; Monaco verschiebt die Schreibmarke mit
    if (m) replaceModelText(m, text);
    else d.text = text;
    if (isPaper(d)) d.pm = undefined;
  }
  d.synced = text;
  d.mark(true);
}

export class FileWatcher {
  /** Größe:Zeit je beobachtetem Pfad */
  private stamps = new Map<string, string>();
  private files?: string[];
  readonly conflicts = new Map<string, Conflict>();
  /** wartet auf das Ende eines Laufs: Pfad → Text */
  readonly deferred = new Map<string, { doc: FileDoc; text: string }>();
  /** Läuft etwas mit dem Dokument (Simulation, Messung, Hardware)? Grund oder undefined */
  busy: (d: FileDoc) => string | undefined = () => undefined;
  private listeners = new Set<(e: WatchEvent) => void>();
  private checking?: Promise<void>;
  private again = false;
  private missing = new Set<string>();

  constructor(private io: WatchIO) {}

  on(f: (e: WatchEvent) => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private emit(e: WatchEvent) { for (const f of this.listeners) f(e); }

  /** Pfade, die MatPerfekt gerade selbst schreibt: so lange nicht prüfen */
  private own = new Map<string, number>();
  /** Eigenes Schreiben (project.onWrite): vorher sperren, danach den neuen Stand merken – kein Fehlalarm */
  async wrote(paths: Iterable<string>, done = true) {
    for (const p of paths) {
      if (!done) { this.own.set(p, (this.own.get(p) ?? 0) + 1); continue; }
      const s = await this.io.stat(p);
      if (s) this.stamps.set(p, s); else this.stamps.delete(p);
      const n = (this.own.get(p) ?? 1) - 1;
      if (n > 0) this.own.set(p, n); else this.own.delete(p);
    }
  }
  /** Neues Projekt: alles vergessen */
  reset() { this.own.clear(); this.stamps.clear(); this.files = undefined; this.conflicts.clear(); this.deferred.clear(); this.missing.clear(); }

  /** Einmal prüfen (läuft schon eine Prüfung, folgt eine weitere danach) */
  check(): Promise<void> {
    if (this.checking) { this.again = true; return this.checking; }
    this.checking = (async () => {
      try { do { this.again = false; await this.scan(); } while (this.again); }
      finally { this.checking = undefined; }
    })();
    return this.checking;
  }

  /** Die beobachteten Pfade: offene Dateien, bei Papers auch Literatur und alles im Ordner (Bilder, werte.tex) */
  private watched(files: string[]): Map<string, { doc: FileDoc; side?: SideText }> {
    const out = new Map<string, { doc: FileDoc; side?: SideText }>();
    for (const d of documents.files) {
      if (!d.file) continue;
      if (isPaper(d)) {
        for (const f of files) if (f.startsWith(d.folder) && !/\.(pdf\.tmp|aux|log|bbl|blg|out|synctex(\.gz)?)$/i.test(f) && !out.has(f)) out.set(f, { doc: d });
        if (d.bib) out.set(d.bib.path, { doc: d, side: d.bib });
      }
      out.set(d.file, { doc: d });
    }
    return out;
  }

  private async scan() {
    const list = await this.io.list();
    if (this.files) {
      const before = new Set(this.files), now = new Set(list);
      const added = list.filter(f => !before.has(f)), removed = this.files.filter(f => !now.has(f));
      if (added.length || removed.length) this.emit({ type: 'files', added, removed });
    }
    this.files = list;
    for (const [path, w] of this.watched(list)) {
      if (this.own.has(path)) continue;
      const stamp = await this.io.stat(path);
      if (this.own.has(path)) continue;
      if (!stamp) { this.gone(path, w.doc); continue; }
      this.missing.delete(path);
      const old = this.stamps.get(path);
      this.stamps.set(path, stamp);
      if (old === stamp) continue;
      if (w.side) await this.sideChanged(path, w.doc, w.side, old === undefined);
      else if (w.doc.file === path) await this.docChanged(w.doc, path);
      else if (old !== undefined) this.emit({ type: 'changed', path });
    }
    // Aufgeschobenes nach dem Lauf
    for (const [path, x] of this.deferred) {
      if (this.busy(x.doc)) continue;
      this.deferred.delete(path);
      if (x.doc.dirty) this.conflict({ doc: x.doc, path, disk: x.text, mine: () => x.doc.fileText(x.doc.name) });
      else this.reload(x.doc, path, x.text);
    }
  }

  private gone(path: string, d: FileDoc) {
    if (this.missing.has(path) || !this.stamps.has(path)) return;
    this.missing.add(path);
    this.stamps.delete(path);
    if (d.file === path) log('Projekt', `„${path}“ wurde außerhalb gelöscht. Der Tab bleibt offen; Speichern legt die Datei neu an.`, 'warn');
  }

  private async docChanged(d: FileDoc, path: string) {
    const text = await this.io.read(path);
    if (text === d.synced) return; // eigenes Speichern oder nur berührt
    if (d.dirty) return this.conflict({ doc: d, path, disk: text, mine: () => d.fileText(d.name) });
    const why = this.busy(d);
    if (why) {
      if (!this.deferred.has(path)) log('Projekt', `„${fileName(path)}“ wurde außerhalb geändert – neu laden nach Ende des Laufs (${why}).`, 'warn');
      this.deferred.set(path, { doc: d, text });
      this.emit({ type: 'deferred', doc: d, why });
      return;
    }
    this.reload(d, path, text);
  }

  private async sideChanged(path: string, d: FileDoc, side: SideText, first: boolean) {
    const text = await this.io.read(path);
    if (text === side.synced) return;
    if (first && !side.dirty && side.text === text) return;
    if (side.dirty) return this.conflict({ doc: d, path, disk: text, mine: () => side.text, side });
    side.reload(text);
    log('Projekt', `„${path}“ von außen geändert – neu geladen.`);
    this.emit({ type: 'reloaded', doc: d, path });
  }

  private conflict(c: Conflict) {
    const had = this.conflicts.get(c.path);
    this.conflicts.set(c.path, c);
    if (had?.disk === c.disk) return;
    log('Projekt', `„${c.path}“ wurde außerhalb geändert; im Tab gibt es ungespeicherte Änderungen.`, 'warn');
    this.emit({ type: 'conflict', doc: c.doc });
  }

  private reload(d: FileDoc, path: string, text: string) {
    try { applyText(d, text); } catch (e) {
      log('Projekt', `„${path}“ wurde außerhalb geändert, lässt sich aber nicht lesen: ${(e as Error).message}`, 'error');
      return;
    }
    log('Projekt', `„${path}“ von außen geändert – neu geladen.`);
    this.emit({ type: 'reloaded', doc: d, path });
  }

  /** Konflikt lösen: Datei übernehmen (reload) oder eigene Fassung behalten (gilt dann als Stand der Datei, Speichern überschreibt) */
  resolve(path: string, how: 'reload' | 'keep') {
    const c = this.conflicts.get(path);
    if (!c) return;
    this.conflicts.delete(path);
    if (how === 'reload') {
      if (c.side) { c.side.reload(c.disk); this.emit({ type: 'reloaded', doc: c.doc, path }); }
      else this.reload(c.doc, path, c.disk);
    } else if (c.side) c.side.adopt(c.disk);
    else c.doc.synced = c.disk;
    this.emit({ type: 'resolved', doc: c.doc });
  }

  /** Konflikt lösen mit einem zusammengeführten Text (compare-view.ts): ein Schritt im Verlauf, bleibt ungespeichert, solange er nicht dem der Datei gleicht. Wirft bei unlesbarem Text, dann ändert sich nichts. */
  merge(path: string, text: string) {
    const c = this.conflicts.get(path);
    if (!c) return;
    if (c.side) {
      if (text === c.disk) c.side.reload(text);
      else { c.side.text = text; c.side.adopt(c.disk); }
    } else {
      applyText(c.doc, text);
      c.doc.synced = c.disk;
      if (text !== c.disk) c.doc.mark(false);
    }
    this.conflicts.delete(path);
    log('Projekt', `„${path}“: Ergebnis des Vergleichs übernommen${text === c.disk ? '' : ', noch nicht gespeichert'}.`);
    this.emit({ type: 'merged', doc: c.doc, path });
    this.emit({ type: 'resolved', doc: c.doc });
  }

  /** Befehl „Neu laden“: Datei neu lesen, auch ohne Änderung; ungespeicherte Änderungen gehen verloren (vorher fragen) */
  async reloadNow(d: FileDoc) {
    if (!d.file) throw new Error('Das Dokument hat noch keine Datei.');
    const text = await this.io.read(d.file);
    this.conflicts.delete(d.file);
    this.deferred.delete(d.file);
    if (isPaper(d) && d.bib && this.files?.includes(d.bib.path)) d.bib.reload(await this.io.read(d.bib.path));
    this.reload(d, d.file, text);
    const s = await this.io.stat(d.file);
    if (s) this.stamps.set(d.file, s);
  }

  /** Konflikt des Dokuments (Datei oder Literatur) */
  conflictOf(d: FileDoc): Conflict | undefined { for (const c of this.conflicts.values()) if (c.doc === d) return c; }
}

/** Datei im Projekt: Größe und Änderungszeit als Kennzeichen */
const projectIO: WatchIO = {
  list: async () => (project.ready ? project.listNow() : []),
  stat: async path => {
    try { const f = await project.readFile(path); return `${f.size}:${f.lastModified}`; } catch { return undefined; }
  },
  read: path => project.read(path),
};

export const watcher = new FileWatcher(projectIO);

// ── Auslöser: Beobachter des Dateisystems, Abfrage bei sichtbarem Tab, Fokus ──
interface FsObserver { observe(h: FileSystemHandle, o?: { recursive?: boolean }): Promise<void>; disconnect(): void }
declare const FileSystemObserver: { new (cb: (records: unknown[]) => void): FsObserver } | undefined;

let timer: ReturnType<typeof setInterval> | undefined, observer: FsObserver | undefined, observed: FileSystemDirectoryHandle | undefined;
const POLL = 2000, POLL_OBSERVED = 10_000;

function tick() {
  if (!project.ready || document.visibilityState !== 'visible') return;
  void watcher.check().catch(e => log('Projekt', `Dateien prüfen: ${(e as Error).message}`, 'warn'));
}

/** Wächter starten (einmal, app.ts); folgt dem jeweils offenen Projektordner */
export function startWatching() {
  let soon: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(soon); soon = setTimeout(tick, 150); };
  const follow = async () => {
    const root = project.rootHandle;
    if (root === observed) return;
    observer?.disconnect(); observer = undefined; observed = root;
    watcher.reset();
    clearInterval(timer);
    if (!root) return;
    if (typeof FileSystemObserver !== 'undefined') {
      try { const o = new FileSystemObserver(later); await o.observe(root, { recursive: true }); observer = o; } catch { observer = undefined; }
    }
    timer = setInterval(tick, observer ? POLL_OBSERVED : POLL);
    void watcher.check();
  };
  project.subscribe(() => void follow());
  project.onWrite = (paths, done) => void watcher.wrote(paths, done);
  window.addEventListener('focus', tick);
  document.addEventListener('visibilitychange', tick);
  void follow();
}
