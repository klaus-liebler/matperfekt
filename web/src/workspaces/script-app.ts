// Arbeitsbereich "Skript": C#-Skripte wie MATLAB-Skripte. Modelle bauen, simulieren, plotten.
import { LitElement, html } from 'lit';
import { customElement, query, queryAll, state } from 'lit/decorators.js';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus, type StatusKind } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { runCSharpScript } from '../csharp/dotnet';
import { createScriptHost, type Figure } from '../script/host';
import { sampleScript } from '../script/sample-script';
import { drawPlot } from '../ui/scope';
import { model } from '../model-store';
import type { Model } from '../engine/model';
import { log } from '../log';

const STORE = 'matperfekt.script';
type Line = { text: string; kind: 'out' | 'error' | 'info' };

@customElement('script-app')
export class ScriptApp extends LitElement implements WorkspaceApp {
  @state() private busy = false;
  @state() private status: { text: string; kind: StatusKind } = { text: 'F5 führt das Skript aus. Der erste Lauf lädt die .NET-Laufzeit.', kind: 'idle' };
  @state() private out: Line[] = [];
  @state() private figures: Figure[] = [];
  @query('.sa-editor') private host!: HTMLElement;
  @query('.sa-out') private outEl!: HTMLElement;
  @queryAll('.sa-fig') private figEls!: NodeListOf<HTMLElement>;
  private editor?: monaco.editor.IStandaloneCodeEditor;
  private ro?: ResizeObserver;
  /** Übergibt ein Modell an den Arbeitsbereich "Modell" (in app.ts verdrahtet). */
  showModel: (m: Model) => void = () => {};

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    this.editor = monaco.editor.create(this.host, {
      value: localStorage.getItem(STORE) ?? sampleScript,
      language: 'csharp', automaticLayout: true, minimap: { enabled: false }, fontSize: 13,
    });
    const run = () => void this.run();
    this.editor.addCommand(monaco.KeyCode.F5, run);
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, run);
    this.editor.onDidChangeModelContent(() => localStorage.setItem(STORE, this.source));
    this.ro = new ResizeObserver(() => this.drawFigures());
    this.ro.observe(this);
    this.addEventListener('keydown', e => { if (e.key === 'F5') { e.preventDefault(); run(); } });
  }

  disconnectedCallback() { super.disconnectedCallback(); this.ro?.disconnect(); }
  onShow() { this.editor?.layout(); this.drawFigures(); }
  onHide() {}

  get source() { return this.editor?.getValue() ?? ''; }
  set source(s: string) { this.editor?.setValue(s); }

  protected willUpdate() {
    setAppStatus(this, { text: this.status.text, kind: this.busy ? 'busy' : this.status.kind });
    setAppRibbon(this, [
      { id: 'script', label: 'Skript', groups: [
        { label: 'Ausführen', commands: [
          { id: 'run', label: 'Ausführen', icon: 'run', disabled: this.busy, title: 'Skript übersetzen und ausführen (F5, Strg+Enter)', run: () => void this.run() },
        ] },
        { label: 'Ausgabe', commands: [
          { id: 'clear', label: 'Leeren', icon: 'clear', title: 'Ausgabe und Diagramme leeren', run: () => { this.out = []; this.figures = []; } },
        ] },
        { label: 'Vorlage', commands: [
          { id: 'example', label: 'Beispiel', icon: 'example', title: 'Beispielskript laden (Regelkreis mit Parameterstudie, Bode-Diagramm)', run: () => this.editor?.setValue(sampleScript) },
        ] },
      ] },
    ]);
  }

  protected updated() { this.drawFigures(); if (this.outEl) this.outEl.scrollTop = this.outEl.scrollHeight; }

  private drawFigures() {
    this.figEls?.forEach((el, i) => {
      const f = this.figures[i];
      el.querySelectorAll('canvas').forEach((c, k) => {
        const a = f?.axes[k];
        if (a) drawPlot(c, a.series, { title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim });
      });
    });
  }

  async run(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    const lines: Line[] = [];
    const { host, figures } = createScriptHost({
      print: text => lines.push({ text, kind: 'out' }),
      show: m => { this.showModel(m); lines.push({ text: `Modell mit ${m.blocks.length} Blöcken im Diagramm geöffnet`, kind: 'info' }); },
      current: () => model,
    });
    const editorModel = this.editor?.getModel();
    try {
      const r = await runCSharpScript(this.source, host, m => (this.status = { text: m, kind: 'busy' }));
      if (editorModel) monaco.editor.setModelMarkers(editorModel, 'script', [
        ...r.diagnostics.map(d => ({
          severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          message: `${d.id}: ${d.message}`,
          startLineNumber: d.line + 1, startColumn: d.column + 1, endLineNumber: d.endLine + 1, endColumn: d.endColumn + 1,
        })),
        ...(r.error && r.errorLine >= 0 ? [{
          severity: monaco.MarkerSeverity.Error, message: r.error,
          startLineNumber: r.errorLine + 1, startColumn: 1, endLineNumber: r.errorLine + 1, endColumn: 1000,
        }] : []),
      ]);
      for (const d of r.diagnostics) if (d.severity === 'error') lines.push({ text: `Zeile ${d.line + 1}: ${d.message}`, kind: 'error' });
      if (r.error) lines.push({ text: (r.errorLine >= 0 ? `Zeile ${r.errorLine + 1}: ` : '') + r.error, kind: 'error' });
      const compileErrors = r.diagnostics.filter(d => d.severity === 'error').length;
      this.status = r.success
        ? { text: `Fertig: übersetzt in ${r.compileMs.toFixed(0)} ms, ausgeführt in ${r.runMs.toFixed(0)} ms`, kind: 'ok' }
        : { text: compileErrors ? `${compileErrors} Fehler beim Übersetzen` : 'Laufzeitfehler im Skript', kind: 'error' };
      log('Skript', this.status.text, r.success ? 'info' : 'error');
      if (r.detail) log('Skript', r.detail, 'error');
      return r.success;
    } catch (e) {
      lines.push({ text: (e as Error).message, kind: 'error' });
      this.status = { text: (e as Error).message, kind: 'error' };
      log('Skript', (e as Error).stack ?? (e as Error).message, 'error');
      return false;
    } finally {
      this.out = [{ text: `── Lauf ${new Date().toLocaleTimeString()} ──`, kind: 'info' }, ...lines];
      this.figures = figures;
      this.busy = false;
    }
  }

  render() {
    return html`
      <div class="sa-editor"></div>
      <div class="sa-side">
        <pre class="sa-out">${this.out.length ? this.out.map(l => html`<div class=${l.kind}>${l.text}</div>`) : html`<div class="info">Ausgaben von Print() und Console.WriteLine() erscheinen hier.</div>`}</pre>
        <div class="sa-figs">${this.figures.map(f => html`
          <div class="sa-fig" style=${`grid-template-rows: ${f.title ? 'auto ' : ''}repeat(${f.rows}, minmax(0, 1fr)); grid-template-columns: repeat(${f.cols}, minmax(0, 1fr)); height: ${(f.title ? 24 : 0) + Math.max(260, Math.min(4, f.rows) * 210)}px`}>
            ${f.title ? html`<h4 style=${`grid-column: 1 / -1`}>${f.title}</h4>` : null}
            ${f.axes.map(a => html`<canvas style=${`grid-row: ${a.row + 1 + (f.title ? 1 : 0)} / span ${a.rowSpan}; grid-column: ${a.col + 1} / span ${a.colSpan}`}></canvas>`)}
          </div>`)}</div>
      </div>`;
  }
}
