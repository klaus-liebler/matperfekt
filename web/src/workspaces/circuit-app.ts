// Ansicht für Schaltungen (SPICE-Netzlisten, *.cir) wie in LTspice: links die Netzliste, rechts die Diagramme.
// „Simulieren“ (F5) rechnet im Skript-Worker mit Spice(...) aus der Skript-API (dotnet/MatPerfekt.Compiler/Api/Circuit.cs,
// Rechenkern SpiceSharp); das Ergebnis liegt danach als Variable „schaltung“ im Workspace, zum Weiterrechnen im Command Window.
import { LitElement, html, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { loadMonaco, monacoNow, type Monaco } from '../editor/monaco';
import type { TextDoc } from '../project/documents';
import { scripts } from '../script/engine';
import { output } from './output-panel';
import { withIcon } from './ribbon-icons';
import './script-figures';
import { circuitErrors, circuitScript, type SpiceDialect } from '../circuit/script';

@customElement('circuit-app')
export class CircuitApp extends LitElement implements WorkspaceApp {
  @query('.sa-editor') private host!: HTMLElement;
  @state() private doc?: TextDoc;
  @state() private dialect: SpiceDialect = 'LTspice';
  private editor?: Monaco.editor.IStandaloneCodeEditor;
  @state() private pos = { lineNumber: 1, column: 1 };
  /** Diagramme nur, solange die Ansicht sichtbar ist: sonst zeichnet die verdeckte script-figures jedes Skriptdiagramm mit. */
  @state() private shown = false;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); scripts.subscribe(() => this.requestUpdate()); }

  private async createEditor() {
    const monaco = await loadMonaco().catch(() => undefined);
    if (!monaco || this.editor) return;
    await this.updateComplete;
    const e = this.editor = monaco.editor.create(this.host, {
      model: this.doc?.model ?? null, automaticLayout: true, minimap: { enabled: false }, fontSize: 13,
    });
    if (this.doc) e.restoreViewState(this.doc.view);
    e.addCommand(monaco.KeyCode.F5, () => void this.run());
    e.onDidChangeCursorPosition(x => { this.pos = x.position; });
  }

  onShow() { this.shown = true; if (this.editor) this.editor.layout(); else void this.createEditor(); }
  onHide() { this.shown = false; }

  showDoc(d: TextDoc | undefined) {
    if (this.doc && this.editor) this.doc.view = this.editor.saveViewState();
    this.doc = d;
    this.editor?.setModel(d?.model ?? null);
    if (d) this.editor?.restoreViewState(d.view);
  }

  /** Netzliste rechnen, Ergebnis zeichnen. Fehler der Netzliste stehen als Marker an ihrer Zeile. */
  async run(): Promise<boolean> {
    const d = this.doc;
    if (!d) return false;
    const r = await scripts.run('script', circuitScript(d.text, d.file, this.dialect));
    if (!r) return false;
    const text = d.loadedModel, monaco = monacoNow();
    if (text && monaco && !text.isDisposed())
      monaco.editor.setModelMarkers(text, 'spice', circuitErrors(r.error ?? '').filter(e => e.line > 0 && e.line <= text.getLineCount()).map(e => ({
        severity: monaco.MarkerSeverity.Error, message: e.message,
        startLineNumber: e.line, startColumn: 1, endLineNumber: e.line, endColumn: text.getLineMaxColumn(e.line),
      })));
    if (!r.success) output.show('out');
    return r.success;
  }

  protected willUpdate() {
    setAppStatus(this, { text: scripts.status.text, kind: scripts.busy ? 'busy' : scripts.status.kind,
      extra: html`<span>Zeile ${this.pos.lineNumber}, Spalte ${this.pos.column}</span><span title="Dialekt der Netzliste">${this.dialect}</span>` });
    const idle = scripts.busy || !this.doc;
    const dialect = (id: SpiceDialect, title: string) => ({ id: `spice-${id}`, label: id, icon: 'chip' as const, size: 'small' as const, active: this.dialect === id, title, run: () => { this.dialect = id; } });
    setAppRibbon(this, [
      { id: 'circuit', label: 'Schaltung', groups: [
        { label: 'Simulation', commands: [
          { id: 'spice-run', label: 'Simulieren', icon: 'run', disabled: idle, title: 'Netzliste rechnen: alle Analysen (.op, .dc, .ac, .tran, .step, .meas), Ergebnis als Diagramm und als Variable „schaltung“ im Workspace (F5)', run: () => void this.run() },
          { id: 'spice-stop', label: 'Stopp', icon: 'stop', disabled: !scripts.stoppable, title: 'Laufende Simulation abbrechen', run: () => scripts.stop() },
        ] },
        { label: 'Dialekt', commands: [
          dialect('LTspice', 'Netzliste wie LTspice (Vorgabe)'),
          dialect('PSpice', 'Netzliste wie PSpice'),
          dialect('Spice3', 'Netzliste wie Berkeley SPICE 3 / ngspice'),
        ] },
        { label: 'Ausgabe', commands: [
          { id: 'spice-vars', label: 'Command Window', icon: 'terminal', size: 'small', title: 'Command Window und Variablen zeigen: z. B. schaltung.Tran["out"] oder Plot(schaltung.Ac, "out")', run: () => output.show('out') },
          withIcon({ id: 'spice-clear', label: 'Leeren', icon: 'clear', size: 'small', title: 'Ausgabe und Diagramme leeren', run: () => { output.clear(); scripts.clearFigures(); } }),
        ] },
      ] },
    ]);
  }

  render() {
    return html`<div class="sa-editor"></div>${this.shown ? html`<script-figures class="sa-figs sa-side"></script-figures>` : nothing}`;
  }
}
