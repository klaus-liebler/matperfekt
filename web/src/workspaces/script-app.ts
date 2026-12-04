// Arbeitsbereich "Skript": C#-Skripte wie MATLAB-Skripte. Modelle bauen, simulieren, plotten.
// Skripte laufen in einem Web Worker mit eigener .NET-Laufzeit: die Seite bleibt bedienbar, Stopp bricht ab.
import { LitElement, html } from 'lit';
import { customElement, query, queryAll, state } from 'lit/decorators.js';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus, type StatusKind } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import type { Figure } from '../script/host';
import type { FromWorker, ToWorker } from '../script/worker';
import { sampleScript } from '../script/sample-script';
import { sampleControl } from '../script/sample-control';
import { drawPlot } from '../ui/scope';
import { model, csharp } from '../model-store';
import type { Model } from '../engine/model';
import { log } from '../log';
import { detach, guarded, mayReplace, save, type FileEditor } from '../project/editors';
import { project } from '../project/project';

const STORE = 'matperfekt.script';
type Line = { text: string; kind: 'out' | 'error' | 'info' };

@customElement('script-app')
export class ScriptApp extends LitElement implements WorkspaceApp, FileEditor {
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

  // ---- Projektdatei (project/editors.ts)
  file?: string;
  synced?: string;
  private saved: string | undefined = sampleScript;
  get dirty() { return this.source !== this.saved; }
  get suggestedName() { return 'Skript'; }
  fileText() { return this.source; }
  loadText(text: string) { this.source = text; }
  markSaved(text: string | undefined) { this.saved = text; this.requestUpdate(); }

  private async loadExample(text: string) {
    if (!(await mayReplace('script'))) return;
    this.source = text;
    detach(this, false);
    this.markSaved(this.source);
  }

  protected firstUpdated() {
    this.editor = monaco.editor.create(this.host, {
      value: localStorage.getItem(STORE) ?? sampleScript,
      language: 'csharp', automaticLayout: true, minimap: { enabled: false }, fontSize: 13,
    });
    const run = () => void this.run();
    this.editor.addCommand(monaco.KeyCode.F5, run);
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, run);
    this.editor.onDidChangeModelContent(() => { localStorage.setItem(STORE, this.source); this.requestUpdate(); project.changed(); });
    this.ro = new ResizeObserver(() => this.drawFigures());
    this.ro.observe(this);
    this.editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F5, () => this.stop());
    this.addEventListener('keydown', e => { if (e.key === 'F5') { e.preventDefault(); if (e.shiftKey) this.stop(); else run(); } });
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
          { id: 'stop', label: 'Stopp', icon: 'stop', disabled: !this.busy, title: 'Laufendes Skript abbrechen (Umschalt+F5)', run: () => this.stop() },
        ] },
        { label: 'Datei', commands: [
          { id: 'save', label: 'Speichern', icon: 'save', title: 'Im Projekt speichern (Strg+S)', run: () => void guarded('Speichern', () => save('script')) },
        ] },
        { label: 'Ausgabe', commands: [
          { id: 'clear', label: 'Leeren', icon: 'clear', title: 'Ausgabe und Diagramme leeren', run: () => { this.out = []; this.figures = []; } },
        ] },
        { label: 'Beispiele', commands: [
          { id: 'example', label: 'Simulation', icon: 'example', title: 'Beispiel: Modelle per Skript bauen und simulieren (Parameterstudie, Bode-Diagramm)', run: () => void guarded('Beispiel', () => this.loadExample(sampleScript)) },
          { id: 'example-control', label: 'Regelung', icon: 'example', title: 'Beispiel: Regelungstechnik wie mit der Control System Toolbox (Margin, Step, Rlocus, C2d, Acker)', run: () => void guarded('Beispiel', () => this.loadExample(sampleControl)) },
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
        if (a) drawPlot(c, a.series, { title: a.title, xlabel: a.xlabel, ylabel: a.ylabel, xlim: a.xlim, ylim: a.ylim, xscale: a.xscale });
      });
    });
  }

  private worker?: Worker;
  private stopRun?: () => void;

  /** Bricht ein laufendes Skript ab. Die Laufzeit im Worker wird verworfen, der nächste Lauf lädt sie neu. */
  stop() {
    if (!this.busy || !this.stopRun) return;
    this.worker?.terminate();
    this.worker = undefined;
    this.stopRun();
  }

  private getWorker() {
    return (this.worker ??= new Worker(new URL('../script/worker.ts', import.meta.url), { type: 'module', name: 'MatPerfekt-Skript' }));
  }

  async run(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.out = [{ text: `── Lauf ${new Date().toLocaleTimeString()} ──`, kind: 'info' }];
    const say = (text: string, kind: Line['kind']) => { this.out.push({ text, kind }); this.requestUpdate(); };
    const editorModel = this.editor?.getModel();
    const t0 = performance.now();
    const worker = this.getWorker();
    try {
      const outcome = await new Promise<FromWorker | { type: 'stopped' }>(resolve => {
        this.stopRun = () => resolve({ type: 'stopped' });
        worker.onerror = e => resolve({ type: 'failed', message: e.message || 'Skript-Worker ließ sich nicht starten' });
        worker.onmessage = (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          switch (m.type) {
            case 'progress': this.status = { text: m.text, kind: 'busy' }; break;
            case 'print': say(m.text, m.kind ?? 'out'); break;
            case 'show': this.showModel(m.model); say(`Modell mit ${m.model.blocks.length} Blöcken im Diagramm geöffnet`, 'info'); break;
            default: resolve(m);
          }
        };
        const msg: ToWorker = { type: 'run', source: this.source, base: document.baseURI, current: JSON.parse(JSON.stringify(model)), csharp: csharp.get() };
        worker.postMessage(msg);
      });

      if (outcome.type === 'stopped') {
        say(`Abgebrochen nach ${((performance.now() - t0) / 1000).toFixed(1)} s`, 'error');
        this.status = { text: 'Skript abgebrochen', kind: 'error' };
        log('Skript', 'Skript abgebrochen', 'warn');
        return false;
      }
      if (outcome.type === 'failed') throw Object.assign(new Error(outcome.message), { stack: outcome.stack ?? outcome.message });
      if (outcome.type !== 'done') return false;
      const r = outcome.result;
      this.figures = outcome.figures;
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
      for (const d of r.diagnostics) if (d.severity === 'error') say(`Zeile ${d.line + 1}: ${d.message}`, 'error');
      if (r.error) say((r.errorLine >= 0 ? `Zeile ${r.errorLine + 1}: ` : '') + r.error, 'error');
      const compileErrors = r.diagnostics.filter(d => d.severity === 'error').length;
      this.status = r.success
        ? { text: `Fertig: übersetzt in ${r.compileMs.toFixed(0)} ms, ausgeführt in ${r.runMs.toFixed(0)} ms`, kind: 'ok' }
        : { text: compileErrors ? `${compileErrors} Fehler beim Übersetzen` : 'Laufzeitfehler im Skript', kind: 'error' };
      log('Skript', this.status.text, r.success ? 'info' : 'error');
      if (r.detail) log('Skript', r.detail, 'error');
      return r.success;
    } catch (e) {
      say((e as Error).message, 'error');
      this.status = { text: (e as Error).message, kind: 'error' };
      log('Skript', (e as Error).stack ?? (e as Error).message, 'error');
      return false;
    } finally {
      this.stopRun = undefined;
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
