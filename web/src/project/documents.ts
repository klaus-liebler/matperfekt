// Geöffnete Dokumente (Tabs). Jedes hat seinen eigenen Inhalt, Rückgängig-Verlauf und seine Datei;
// vorn ist immer höchstens eines (front), jede Ansicht merkt sich das zuletzt gezeigte ihrer Art.
import { monacoNow, type Monaco } from '../editor/monaco';
import type { Model } from '../engine/model';
import { History, modelOf, modelText, serialize, usesCSharp } from '../model-io';
import { fileName, KINDS, type FileKind } from './files';
import { parseSchematic, schematicText, type Schematic } from '../schematic/model';
import { project } from './project';

export type DocKind = FileKind | 'device';

/**
 * Text eines Monaco-Modells ersetzen, als ein Schritt zum Rückgängigmachen. Ersetzt nur den Teil zwischen gleichem Anfang
 * und gleichem Ende: Schreibmarke und Bildlage in unveränderten Teilen bleiben (Neuladen nach Änderung von außen).
 */
export function replaceModelText(m: Monaco.editor.ITextModel, text: string): void {
  const old = m.getValue();
  if (old === text) return;
  let a = 0;
  const n = Math.min(old.length, text.length);
  while (a < n && old.charCodeAt(a) === text.charCodeAt(a)) a++;
  let b = 0;
  while (b < n - a && old.charCodeAt(old.length - 1 - b) === text.charCodeAt(text.length - 1 - b)) b++;
  const from = m.getPositionAt(a), to = m.getPositionAt(old.length - b);
  m.pushStackElement();
  m.pushEditOperations([], [{ range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column }, text: text.slice(a, text.length - b) }], () => null);
  m.pushStackElement();
}

abstract class BaseDoc {
  /** Pfad im Projekt; ohne Datei sind nur Modelle aus Skripten und der C#-Code in Modelldateien. */
  file?: string;
  /** Dateiinhalt beim letzten Lesen oder Schreiben: erkennt Änderungen durch andere Programme */
  synced?: string;
  constructor(public name: string) {}
  get title() { return this.file ? fileName(this.file) : this.name; }
  attach(file: string, synced: string) { this.file = file; this.synced = synced; }
  abstract readonly kind: DocKind;
  abstract readonly dirty: boolean;
  /** Inhalt für die Datei; name ist der Dateiname ohne Endung. */
  abstract fileText(name: string): string;
  /** saved = false: der Inhalt gilt als ungespeichert. */
  abstract mark(saved: boolean): void;
}

/** C#-Skript, C#-Blöcke, Plot-Stil oder CAN-Messung (beide JSON), Schaltung (SPICE-Netzliste), Paper (LaTeX, Unterklasse PaperDoc). */
export class TextDoc extends BaseDoc {
  view: Monaco.editor.ICodeEditorViewState | null = null;
  /** Monaco-Modell, erst angelegt, wenn ein Editor es braucht; bis dahin gilt text/saved. */
  private m?: Monaco.editor.ITextModel;
  private savedVersion = -1;
  constructor(readonly kind: 'script' | 'blocks' | 'plotstyle' | 'can' | 'circuit' | 'paper', name: string, private initial: string, private saved = true) {
    super(name);
  }
  /** Nur nach loadMonaco() (editor/monaco.ts) */
  get model(): Monaco.editor.ITextModel {
    if (!this.m) {
      const monaco = monacoNow();
      if (!monaco) throw new Error('Der Editor ist noch nicht geladen.');
      this.m = monaco.editor.createModel(this.initial, this.kind === 'plotstyle' || this.kind === 'can' ? 'json' : this.kind === 'circuit' ? 'spice' : this.kind === 'paper' ? 'latex' : 'csharp');
      this.savedVersion = this.saved ? this.m.getAlternativeVersionId() : -1;
      this.m.onDidChangeContent(() => project.changed());
    }
    return this.m;
  }
  /** Das Modell, falls schon angelegt */
  get loadedModel() { return this.m; }
  get text() { return this.m ? this.m.getValue() : this.initial; }
  set text(s: string) {
    if (this.m) this.m.setValue(s);
    else { this.initial = s; this.saved = false; project.changed(); }
  }
  get dirty() { return this.m ? this.m.getAlternativeVersionId() !== this.savedVersion : !this.saved; }
  fileText() { return this.text; }
  mark(saved: boolean) { if (this.m) this.savedVersion = saved ? this.m.getAlternativeVersionId() : -1; else this.saved = saved; }
}

export class ModelDoc extends BaseDoc {
  readonly kind = 'model';
  readonly history: History;
  private saved?: string;
  private savedCode = '';
  /** code: Dokument mit den C#-Blöcken, die das Modell benutzt. Die Modelldatei enthält dessen Text. */
  constructor(name: string, model: Model, public code?: TextDoc, saved = true) {
    super(name);
    this.history = new History(modelText(model));
    this.mark(saved);
  }
  get model(): Model { return modelOf(this.history.state); }
  get codeText() { return this.code && usesCSharp(this.model) ? this.code.text : ''; }
  get dirty() { return this.history.state !== this.saved || this.codeText !== this.savedCode; }
  fileText(name: string) { return serialize({ name, model: this.model, csharp: this.codeText }); }
  mark(saved: boolean) {
    this.saved = saved ? this.history.state : undefined;
    this.savedCode = this.codeText;
    if (saved && this.codeText && !this.code!.file) this.code!.mark(true); // steckt in der Modelldatei
  }
}

/** Schaltplan (*.mpsch): Inhalt als JSON-Text mit eigenem Rückgängig-Verlauf wie ein Modell */
export class SchematicDoc extends BaseDoc {
  readonly kind = 'schematic';
  readonly history: History;
  private saved?: string;
  /** Ansicht (Verschiebung, Zoom), solange der Tab offen ist */
  view?: { x: number; y: number; k: number };
  constructor(name: string, text: string, saved = true) {
    super(name);
    this.history = new History(schematicText(parseSchematic(text)));
    this.mark(saved);
  }
  get schematic(): Schematic { return parseSchematic(this.history.state); }
  get text() { return this.history.state; }
  set text(s: string) { this.history.push(schematicText(parseSchematic(s))); project.changed(); }
  /** Änderung als Schritt zum Rückgängigmachen eintragen */
  update(s: Schematic) { this.history.push(schematicText(s)); project.changed(); }
  get dirty() { return this.history.state !== this.saved; }
  fileText() { return this.history.state; }
  mark(saved: boolean) { this.saved = saved ? this.history.state : undefined; }
}

/** Monitor & Tune als Tab: hat keine Datei und gehört zu keinem Ordner. */
export class DeviceDoc extends BaseDoc {
  readonly kind = 'device';
  readonly dirty = false;
  constructor() { super('Gerät'); }
  fileText() { return ''; }
  mark() {}
}

/** Dokumente, die in Dateien stehen. */
export type FileDoc = TextDoc | ModelDoc | SchematicDoc;
export type Doc = FileDoc | DeviceDoc;
type DocOf<K extends DocKind> = K extends 'model' ? ModelDoc : K extends 'device' ? DeviceDoc : K extends 'schematic' ? SchematicDoc : TextDoc;

class Documents {
  list: Doc[] = [];
  /** Das sichtbare Dokument; nach ihm richten sich Ansicht und Menüs. */
  front?: Doc;
  private current = new Map<DocKind, Doc>();
  private views = new Map<DocKind, (d: any) => void>();

  get files() { return this.list.filter((d): d is FileDoc => !(d instanceof DeviceDoc)); }
  /** show zeigt das jeweils aktive Dokument dieser Art an; undefined: keines offen. */
  bind<K extends DocKind>(kind: K, show: (d: DocOf<K> | undefined) => void) { this.views.set(kind, show); }
  /** Das zuletzt gezeigte Dokument dieser Art. */
  active<K extends DocKind>(kind: K) { return this.current.get(kind) as DocOf<K> | undefined; }
  private setCurrent(kind: DocKind, d: Doc | undefined) {
    if (this.current.get(kind) === d) return;
    if (d) this.current.set(kind, d); else this.current.delete(kind);
    this.views.get(kind)?.(d);
  }
  /** Öffnet ein Dokument in seiner Ansicht, ohne es nach vorn zu holen. */
  select(d: Doc) {
    if (!this.list.includes(d)) this.list.push(d);
    this.setCurrent(d.kind, d);
    this.front ??= d;
    project.changed();
  }
  /** Holt ein Dokument nach vorn. */
  activate(d: Doc) { this.front = d; this.select(d); }
  remove(d: Doc) {
    const near = (l: Doc[]) => l[l.indexOf(d) + 1] ?? l[l.indexOf(d) - 1];
    const next = near(this.list), same = near(this.list.filter(x => x.kind === d.kind));
    this.list = this.list.filter(x => x !== d);
    if (this.front === d) {
      this.front = next;
      if (next) this.setCurrent(next.kind, next);
    }
    if (this.current.get(d.kind) === d) this.setCurrent(d.kind, same);
    project.changed();
  }
  /** Schließt alle Dateien; das Gerät bleibt. */
  clear() {
    this.list = this.list.filter(d => d instanceof DeviceDoc);
    this.front = this.list[0];
    for (const kind of KINDS) this.setCurrent(kind, undefined);
    project.changed();
  }
}
export const documents = new Documents();

