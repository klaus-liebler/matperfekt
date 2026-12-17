// Ein Paper als Dokument (Tab): Hauptdatei paper.tex (Text wie jedes TextDoc, Monaco-Modell „latex“), dazu die Literatur
// (literatur.bib) und der Editor-Zustand aus paper.mppaper.json. Gespeichert wird alles zusammen (Strg+S).
import type { SyncTex } from './synctex';
import type { EditorState } from 'prosemirror-state';
import { monacoNow, type Monaco } from '../editor/monaco';
import { TextDoc, replaceModelText } from '../project/documents';
import { project } from '../project/project';
import { BIB_FILE, META_FILE, profileById, type PaperMeta, type Profile } from './profile';
import type { TexProblem } from './tex-log';
import { parseValues, VALUES_FILE, type PaperValue } from './paper-link';

export type PaperView = 'wysiwyg' | 'source' | 'pdf';

/** Nebendatei (literatur.bib) mit eigenem Monaco-Modell und Speicherstand */
export class SideText {
  private m?: Monaco.editor.ITextModel;
  private savedVersion = -1;
  private savedText: string;
  /** Inhalt der Datei beim letzten Lesen oder Schreiben (Änderungen von außen, project/watch.ts) */
  synced: string;
  constructor(public path: string, private initial: string, private language: string) { this.savedText = this.synced = initial; }
  get model(): Monaco.editor.ITextModel {
    if (!this.m) {
      const monaco = monacoNow();
      if (!monaco) throw new Error('Der Editor ist noch nicht geladen.');
      this.m = monaco.editor.createModel(this.initial, this.language);
      this.savedVersion = this.initial === this.savedText ? this.m.getAlternativeVersionId() : -1;
      this.m.onDidChangeContent(() => project.changed());
    }
    return this.m;
  }
  get text() { return this.m ? this.m.getValue() : this.initial; }
  set text(s: string) {
    if (this.m) this.m.pushEditOperations([], [{ range: this.m.getFullModelRange(), text: s }], () => null);
    else { this.initial = s; project.changed(); }
  }
  get dirty() { return this.m ? this.m.getAlternativeVersionId() !== this.savedVersion : this.initial !== this.savedText; }
  async save() {
    if (!this.dirty) return;
    const t = this.text;
    await project.write(this.path, t);
    this.savedText = this.synced = t;
    if (this.m) this.savedVersion = this.m.getAlternativeVersionId(); else this.initial = t;
  }
  /** Inhalt von außen übernehmen (ein Schritt zum Rückgängigmachen), gilt als gespeichert */
  reload(s: string) {
    if (this.m) {
      replaceModelText(this.m, s);
      this.savedVersion = this.m.getAlternativeVersionId();
    } else this.initial = s;
    this.savedText = this.synced = s;
    project.changed();
  }
  /** Eigene Fassung behalten: der Stand der Datei ist bekannt, Speichern überschreibt ihn */
  adopt(disk: string) { this.synced = disk; }
}

export class PaperDoc extends TextDoc {
  meta?: PaperMeta;
  bib?: SideText;
  /** Sichtbare Ansicht des Dokuments */
  mode: PaperView = 'wysiwyg';
  /** Ansichtszustand des Quelltexts von literatur.bib */
  bibView: TextDoc['view'] = null;
  /** Zustand des WYSIWYG-Editors (mit Rückgängig-Verlauf), solange der Text dazu passt */
  pm?: { state: EditorState; text: string };
  pdf?: Uint8Array;
  pdfAt?: number;
  /** Text beim letzten Übersetzen */
  compiledText = '';
  problems: TexProblem[] = [];
  pages?: number;
  /** Zuordnung Quelle ⇄ PDF des letzten guten PDF (Sprung per Doppelklick, „Im PDF zeigen“) */
  synctex?: SyncTex;
  log = '';
  /** Zeile (ab 1) je Block des WYSIWYG-Dokuments beim letzten Schreiben: Fehler → Block */
  blockLines: number[] = [];
  /** Werte aus werte.tex (Paper.Value): Marken in „Bearbeiten“ */
  values = new Map<string, PaperValue>();
  loaded?: Promise<void>;

  constructor(name: string, text: string, saved = true) { super('paper', name, text, saved); }

  /** Ordner des Papers mit „/“ am Ende ('' im Projektordner) */
  get folder() { return this.file ? this.file.slice(0, this.file.lastIndexOf('/') + 1) : ''; }
  get profile(): Profile | undefined { return profileById(this.meta?.profile); }
  get dirty() { return super.dirty || !!this.bib?.dirty; }

  /** paper.mppaper.json und die Literatur lesen (einmal nach dem Öffnen) */
  load(): Promise<void> {
    return this.loaded ??= (async () => {
      if (!this.file || !project.ready) return;
      const metaPath = this.folder + META_FILE;
      if (await project.exists(metaPath)) {
        try { this.meta = JSON.parse(await project.read(metaPath)); } catch { /* kaputt: wie ohne */ }
      }
      const name = this.meta?.bib ?? /\\bibliography\{([^}]+)\}/.exec(this.text)?.[1]?.split(',')[0]?.trim().replace(/(\.bib)?$/, '.bib') ?? BIB_FILE;
      const path = this.folder + name;
      this.bib = new SideText(path, (await project.exists(path)) ? await project.read(path) : '', 'bibtex');
      await this.readValues();
    })();
  }

  /** werte.tex (neu) lesen */
  async readValues() {
    const p = this.folder + VALUES_FILE;
    this.values = project.ready && (await project.exists(p)) ? parseValues(await project.read(p)) : new Map();
  }

  /** Holt den Stand der WYSIWYG-Ansicht in den Text (setzt die Ansicht, solange sie das Dokument zeigt) */
  flush?: () => void;
  fileText() { this.flush?.(); return this.text; }
  async saveSide() { await this.bib?.save(); }
}
