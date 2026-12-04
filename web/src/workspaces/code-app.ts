// Arbeitsbereich "C#-Blöcke": Monaco-Editor, Kompilieren mit Roslyn im Browser (.NET WebAssembly).
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
import EditorWorker from 'monaco-editor/editor/editor.worker.start?worker';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus, type StatusKind } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { compileCSharp, CS_PREFIX } from '../csharp/dotnet';
import { replaceBlocks } from '../engine/library';
import { sampleCs } from '../sample.cs';
import { log } from '../log';

(self as any).MonacoEnvironment = { getWorker: () => new EditorWorker() };

@customElement('code-app')
export class CodeApp extends LitElement implements WorkspaceApp {
  @state() private busy = false;
  @state() private status: { text: string; kind: StatusKind } = { text: 'Nicht kompiliert. Der erste Lauf lädt die .NET-Laufzeit.', kind: 'idle' };
  @state() private blocks: string[] = [];
  @query('.ca-editor') private host!: HTMLElement;
  private editor?: monaco.editor.IStandaloneCodeEditor;
  private pending = sampleCs;
  /** Nach erfolgreichem Kompilieren (z. B. automatisch speichern). */
  onCompiled: () => void = () => {};

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    this.editor = monaco.editor.create(this.host, { value: this.pending, language: 'csharp', automaticLayout: true, minimap: { enabled: false }, fontSize: 13 });
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyB, () => void this.compile());
  }

  onShow() { this.editor?.layout(); }
  onHide() {}

  get source() { return this.editor?.getValue() ?? this.pending; }
  set source(s: string) { this.pending = s; this.editor?.setValue(s); }

  protected willUpdate() {
    setAppStatus(this, {
      text: this.status.text, kind: this.busy ? 'busy' : this.status.kind,
      extra: this.blocks.length ? html`${this.blocks.map(b => html`<span class="sb-chip">${b}</span>`)}` : null,
    });
    setAppRibbon(this, [
      { id: 'cs', label: 'C#', groups: [
        { label: 'Übersetzen', commands: [
          { id: 'compile', label: 'Kompilieren', icon: 'build', disabled: this.busy, title: 'Mit Roslyn im Browser übersetzen (Strg+B). Blöcke erscheinen in der Bibliothek des Modells.', run: () => void this.compile() },
        ] },
        { label: 'Vorlage', commands: [
          { id: 'example', label: 'Beispiel', icon: 'example', title: 'Beispielblöcke (Sättigung, PT2) laden', run: () => this.editor?.setValue(sampleCs) },
        ] },
      ] },
    ]);
  }

  async compile(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      const { result, types } = await compileCSharp(this.source, m => (this.status = { text: m, kind: 'busy' }));
      const model = this.editor?.getModel();
      if (model) monaco.editor.setModelMarkers(model, 'csharp', result.diagnostics.map(d => ({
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
