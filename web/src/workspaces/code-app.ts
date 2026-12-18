// Ansicht für C#-Blöcke: Monaco-Editor, Kompilieren mit Roslyn im Browser (.NET WebAssembly).
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus, type StatusKind } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { CS_PREFIX } from '../csharp/dotnet';
import { loadMonaco, monacoNow, type Monaco } from '../editor/monaco';
import { scripts } from '../script/engine';
import { replaceBlocks } from '../engine/library';
import { log } from '../log';
import { documents, type TextDoc } from '../project/documents';
import { project } from '../project/project';

@customElement('code-app')
export class CodeApp extends LitElement implements WorkspaceApp {
  @state() private busy = false;
  @state() private status: { text: string; kind: StatusKind } = { text: 'Nicht kompiliert. Der erste Lauf lädt die .NET-Laufzeit.', kind: 'idle' };
  @state() private blocks: string[] = [];
  @query('.ca-editor') private host!: HTMLElement;
  private editor?: Monaco.editor.IStandaloneCodeEditor;
  private doc?: TextDoc;
  /** Dokument, aus dem die C#-Blöcke der Bibliothek stammen */
  compiled?: TextDoc;
  private running: Promise<unknown> = Promise.resolve();
  /** Nach erfolgreichem Kompilieren (z. B. automatisch speichern). */
  onCompiled: () => void = () => {};

  /** Projekt und Dokument vorhanden? Nur ein Wechsel zeichnet neu, nicht jeder Tastendruck. */
  @state() private available = '';
  connectedCallback() { super.connectedCallback(); project.subscribe(() => (this.available = `${project.ready} ${documents.active('blocks')?.title}`)); }
  protected createRenderRoot() { return this; }

  /** Monaco kommt erst beim ersten Zeigen (nachgeladen, mit Ladeanzeige). */
  private async createEditor() {
    const monaco = await loadMonaco().catch(() => undefined);
    if (!monaco || this.editor) return;
    await this.updateComplete;
    this.editor = monaco.editor.create(this.host, { model: this.doc?.model ?? null, automaticLayout: true, minimap: { enabled: false }, fontSize: 13 });
    if (this.doc) this.editor.restoreViewState(this.doc.view);
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyB, () => void this.compile());
  }

  onShow() { if (this.editor) this.editor.layout(); else void this.createEditor(); }
  onHide() {}

  get source() { return this.doc?.text ?? ''; }
  set source(s: string) { if (this.doc) this.doc.text = s; }

  showDoc(d: TextDoc | undefined) {
    if (this.doc && this.editor) this.doc.view = this.editor.saveViewState();
    this.doc = d;
    this.editor?.setModel(d?.model ?? null);
    if (d) this.editor?.restoreViewState(d.view);
  }

  protected willUpdate() {
    setAppStatus(this, {
      text: this.status.text, kind: this.busy ? 'busy' : this.status.kind,
      extra: this.blocks.length ? html`${this.blocks.map(b => html`<span class="sb-chip">${b}</span>`)}` : null,
    });
    setAppRibbon(this, [
      { id: 'blocks', label: 'C#', groups: [
        { label: 'Übersetzen', commands: [
          { id: 'compile', label: 'Kompilieren', icon: 'build', disabled: this.busy || !this.doc, title: 'Mit Roslyn im Browser übersetzen (Strg+B im Editor). Blöcke erscheinen in der Bibliothek des Modells.', run: () => void this.compile() },
        ] },
      ] },
    ]);
  }

  /** Übersetzt ein Dokument (Standard: das angezeigte); mehrere Aufrufe laufen nacheinander. */
  compile(doc = this.doc): Promise<boolean> {
    if (!doc) return Promise.resolve(false);
    const next = this.running.then(() => this.compileNow(doc));
    this.running = next;
    return next;
  }

  reset() { this.compiled = undefined; this.blocks = []; replaceBlocks(CS_PREFIX, []); }

  private async compileNow(doc: TextDoc): Promise<boolean> {
    this.busy = true;
    try {
      const { result, types } = await scripts.compile(doc.text, m => (this.status = { text: m, kind: 'busy' }));
      const monaco = monacoNow(); // ohne Editor gehen die Meldungen nur ins Protokoll
      if (monaco) monaco.editor.setModelMarkers(doc.model, 'csharp', result.diagnostics.map(d => ({
        severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: `${d.id}: ${d.message}`,
        startLineNumber: d.line + 1, startColumn: d.column + 1, endLineNumber: d.endLine + 1, endColumn: d.endColumn + 1,
      })));
      for (const d of result.diagnostics) log('C#', `${d.id} (Zeile ${d.line + 1}): ${d.message}`, d.severity === 'error' ? 'error' : 'warn');
      if (!result.success) {
        const n = result.diagnostics.filter(d => d.severity === 'error').length;
        this.status = { text: `${n} Fehler beim Kompilieren`, kind: 'error' };
        return false;
      }
      this.compiled = doc; // vor replaceBlocks: das meldet die neue Bibliothek sofort weiter
      replaceBlocks(CS_PREFIX, types);
      this.blocks = types.map(t => t.label ?? t.type);
      this.status = { text: `${types.length} Block/Blöcke in ${result.milliseconds.toFixed(0)} ms kompiliert`, kind: 'ok' };
      log('C#', `${this.status.text}: ${this.blocks.join(', ')}`);
      this.onCompiled();
      return true;
    } catch (e) {
      this.status = { text: (e as Error).message, kind: 'error' };
      log('C#', (e as Error).message, 'error');
      return false;
    } finally {
      this.busy = false;
    }
  }

  render() { return html`<div class="ca-editor"></div>`; }
}
