// Geöffnete Dokumente (Tabs). Jedes hat seinen eigenen Inhalt, Rückgängig-Verlauf und seine Datei;
// vorn ist immer höchstens eines (front), jede Ansicht merkt sich das zuletzt gezeigte ihrer Art.
import * as monaco from 'monaco-editor/editor/editor.api';
import type { Model } from '../engine/model';
import { History, modelOf, modelText, serialize, usesCSharp } from '../model-io';
import { fileName, type FileKind } from './files';
import { project } from './project';

export type DocKind = FileKind | 'device';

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

/** C#-Skript oder C#-Blöcke. */
export class TextDoc extends BaseDoc {
  readonly model: monaco.editor.ITextModel;
  view: monaco.editor.ICodeEditorViewState | null = null;
  private savedVersion = -1;
  constructor(readonly kind: 'script' | 'blocks', name: string, text: string, saved = true) {
    super(name);
    this.model = monaco.editor.createModel(text, 'csharp');
    this.mark(saved);
    this.model.onDidChangeContent(() => project.changed());
  }
  get text() { return this.model.getValue(); }
  get dirty() { return this.model.getAlternativeVersionId() !== this.savedVersion; }
  fileText() { return this.text; }
  mark(saved: boolean) { this.savedVersion = saved ? this.model.getAlternativeVersionId() : -1; }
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

/** Monitor & Tune als Tab: hat keine Datei und gehört zu keinem Ordner. */
export class DeviceDoc extends BaseDoc {
  readonly kind = 'device';
  readonly dirty = false;
  constructor() { super('Gerät'); }
  fileText() { return ''; }
  mark() {}
}

/** Dokumente, die in Dateien stehen. */
export type FileDoc = TextDoc | ModelDoc;
export type Doc = FileDoc | DeviceDoc;
type DocOf<K extends DocKind> = K extends 'model' ? ModelDoc : K extends 'device' ? DeviceDoc : TextDoc;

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
    for (const kind of ['model', 'script', 'blocks'] as const) this.setCurrent(kind, undefined);
    project.changed();
  }
}
export const documents = new Documents();

