// Ansicht für Skripte: C#-Skripte wie MATLAB-Skripte. Modelle bauen, simulieren, plotten.
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import type { Diagnostic } from '../csharp/dotnet';
import { loadMonaco, monacoNow, type Monaco } from '../editor/monaco';
import { confirmDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import type { TextDoc } from '../project/documents';
import { copyShareLink, guarded } from '../project/editors';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import { isReport, report } from '../script/publish';
import { cellsHtml, liveCells, LIVE_CSS } from '../script/live';
import { figureSvg } from '../ui/figure-render';
import { highlightCs, prepareCs } from '../editor/highlight';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { sectionAt, sectionText, sectionsOf } from '../script/sections';
import { output } from './output-panel';
import { withIcon } from './ribbon-icons';
import './script-figures';

@customElement('script-app')
export class ScriptApp extends LitElement implements WorkspaceApp {
  @query('.sa-editor') private host!: HTMLElement;
  @state() private doc?: TextDoc;
  private editor?: Monaco.editor.IStandaloneCodeEditor;
  private marks?: Monaco.editor.IEditorDecorationsCollection;
  @state() private pos = { lineNumber: 1, column: 1 };
  /** Ergebnis der Code-Analyse; undefined: noch keins */
  @state() private found?: Diagnostic[];
  private timer = 0;
  /** Live-Ansicht statt der Diagrammfenster */
  @state() private liveView = false;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); scripts.subscribe(() => this.requestUpdate()); }

  /** Monaco kommt erst beim ersten Zeigen (nachgeladen, mit Ladeanzeige). */
  private async createEditor() {
    const monaco = await loadMonaco().catch(() => undefined);
    if (!monaco || this.editor) return;
    void prepareCs().then(() => this.requestUpdate(), () => {}); // Einfärbung in Live-Ansicht und Bericht
    await this.updateComplete;
    const e = this.editor = monaco.editor.create(this.host, {
      model: this.doc?.model ?? null, automaticLayout: true, minimap: { enabled: false }, fontSize: 13,
    });
    if (this.doc) e.restoreViewState(this.doc.view);
    this.marks = e.createDecorationsCollection();
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void this.runSection());
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => void this.runSection(true));
    e.onDidChangeCursorPosition(x => { this.pos = x.position; this.markSections(); });
    e.onDidChangeModelContent(() => { this.markSections(); this.analyse(); });
    e.onDidChangeModel(() => { this.pos = e.getPosition() ?? this.pos; this.markSections(); this.analyse(); });
    scripts.goto = line => { e.revealLineInCenter(line + 1); e.setPosition({ lineNumber: line + 1, column: 1 }); e.focus(); };
    this.analyse();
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

  /** Prüft das Skript kurz nach der letzten Änderung. */
  private analyse() {
    clearTimeout(this.timer);
    const text = this.editor && this.doc?.model;
    this.found = undefined;
    if (text) this.timer = window.setTimeout(() => scripts.check(text.getValue(), d => {
      if (text.isDisposed() || text !== this.doc?.model) return;
      this.found = d;
      this.mark(text, d);
    }), 500);
  }

  protected willUpdate() {
    const n = (s: string) => this.found?.filter(d => d.severity === s).length ?? 0, errors = n('error'), warnings = n('warning');
    const check = !this.found ? '' : errors ? 'error' : warnings ? 'warning' : 'ok';
    setAppStatus(this, { text: scripts.status.text, kind: scripts.busy ? 'busy' : scripts.status.kind, extra: html`<span>Zeile ${this.pos.lineNumber}, Spalte ${this.pos.column}</span>
      <span class="sb-check ${check}" title="Code-Analyse">${!this.found ? 'Code wird geprüft' : errors ? `${errors} Fehler` : warnings ? `${warnings} Warnungen` : 'Code in Ordnung'}</span>` });
    const idle = scripts.busy || !this.doc;
    setAppRibbon(this, [
      { id: 'script-editor', label: 'Editor', groups: [
        { label: 'Ausführen', commands: [
          { id: 'run', label: 'Ausführen', icon: 'run', disabled: idle, title: 'Skript übersetzen und ausführen (F5)', run: () => void this.run() },
          { id: 'stop', label: 'Stopp', icon: 'stop', disabled: !scripts.stoppable, title: scripts.busy || !scripts.ui.live ? 'Laufendes Skript abbrechen (Umschalt+F5)' : 'Laufenden Versuch (Live) anhalten (Umschalt+F5)', run: () => this.stop() },
          { id: 'time', label: 'Run and Time', icon: 'delay', size: 'small', disabled: idle, title: 'Ausführen und die Zeit je Zeile messen', run: () => void this.time() },
        ] },
        { label: 'Abschnitt', commands: [
          { id: 'section', label: 'Abschnitt ausführen', icon: 'step-over', disabled: idle, title: 'Nur den Abschnitt mit der Schreibmarke ausführen (Strg+Enter). Abschnitte beginnen mit //%%', run: () => void this.runSection() },
          { id: 'section-next', label: 'Ausführen und weiter', icon: 'step-into', size: 'small', disabled: idle, title: 'Abschnitt ausführen und zum nächsten springen (Strg+Umschalt+Enter)', run: () => void this.runSection(true) },
        ] },
        { label: 'Ausgabe', commands: [
          { id: 'vars', label: 'Command Window', icon: 'terminal', size: 'small', title: 'Command Window und Variablen zeigen', run: () => output.show('out') },
          withIcon({ id: 'clear', label: 'Leeren', icon: 'clear', size: 'small', title: 'Ausgabe und Diagramme leeren', run: () => { output.clear(); scripts.clearFigures(); } }),
          withIcon({ id: 'figs', label: 'Diagramme', icon: 'chart', size: 'small', title: 'Diagramme des Skripts zeigen', run: () => output.show('figs') }),
        ] },
      ] },
      { id: 'script-live', label: 'Live und Publizieren', groups: [
        { label: 'Live-Skript', commands: [
          { id: 'live', label: 'Live-Skript', icon: 'page', disabled: idle, title: 'Ausführen und als Dokument zeigen: Text aus Kommentaren (mit $Formeln$), Code, Ausgabe und Diagramme je Abschnitt', run: () => void this.runLive() },
        ] },
        { label: 'Teilen', commands: [
          { id: 'publish', label: 'Publish', icon: 'export', disabled: idle || !project.ready, title: 'Ausführen und als HTML-Bericht mit Code, Ausgabe und Diagrammen speichern', run: () => void guarded('Publish', () => this.publish()) },
          withIcon({ id: 'print', label: 'Drucken/PDF', icon: 'export', size: 'small', disabled: !scripts.live, title: 'Live-Skript drucken oder als PDF speichern (erst nach „Live-Skript“)', run: () => this.print() }),
          withIcon({ id: 'share', label: 'Link teilen', icon: 'network', size: 'small', disabled: !this.doc, title: 'Link mit dem Skript in die Zwischenablage kopieren (ohne Server: der Inhalt steht im Link)', run: () => void guarded('Link teilen', () => copyShareLink(this.doc!)) }),
        ] },
      ] },
    ]);
  }

  stop() { scripts.stop(); }
  async run(): Promise<boolean> { return this.execute('script', this.source); }

  async time(): Promise<boolean> {
    const ok = await this.execute('profile', this.source);
    if (scripts.profile.length) output.show('time');
    return ok;
  }

  /** Führt das Skript als Live-Skript aus und zeigt es als Dokument. */
  async runLive(): Promise<boolean> {
    const ok = await this.execute('live', this.source);
    if (scripts.live) this.liveView = true;
    return ok;
  }

  /** Bericht des letzten Live-Laufs */
  private liveReport(title: string): string {
    const l = scripts.live!;
    return report({ title, cells: liveCells(l.source, l), date: new Date().toLocaleString('de-DE'), fig: f => figureSvg(f, 640, 280), code: highlightCs });
  }

  /** Druckt den Bericht (im Druckdialog auch „Als PDF speichern“). */
  print() {
    if (!scripts.live) return;
    void prepareCs().catch(() => {}).then(() => this.printFrame());
  }

  private printFrame() {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position: fixed; width: 0; height: 0; border: 0;';
    frame.srcdoc = this.liveReport(this.doc?.name ?? 'Skript');
    frame.onload = () => { frame.contentWindow!.print(); setTimeout(() => frame.remove(), 1000); };
    document.body.append(frame);
  }

  /** Bericht nach html/<Skript>.html im Projekt, wie in MATLAB. */
  async publish(): Promise<void> {
    const d = this.doc!, file = `html/${d.name}.html`;
    if (!(await this.execute('live', d.text))) throw new Error('Das Skript läuft nicht fehlerfrei (siehe Command Window).');
    await prepareCs().catch(() => {});
    const text = this.liveReport(d.name);
    if ((await project.exists(file)) && !isReport(await project.read(file)) && !(await confirmDialog({
      title: 'Datei überschreiben?', message: `„${file}“ ist kein Bericht von MatPerfekt.`, confirm: 'Überschreiben', danger: true }))) return;
    await project.write(file, text);
    output.print(`Bericht gespeichert: ${file}`, 'info');
    log('Skript', `Bericht gespeichert: ${file}`);
  }

  /** Führt den Abschnitt mit der Schreibmarke aus. next: danach zum nächsten springen. */
  async runSection(next = false): Promise<boolean> {
    const lines = this.doc?.text.split(/\r?\n/), line = this.editor?.getPosition()?.lineNumber ?? 1;
    if (!lines || scripts.busy) return false;
    const all = sectionsOf(lines), s = sectionAt(all, line), after = all[all.indexOf(s) + 1];
    const run = this.execute('section', sectionText(lines, s));
    if (next && after) {
      this.editor!.setPosition({ lineNumber: Math.min(after.start + 1, after.end), column: 1 });
      this.editor!.revealLineInCenterIfOutsideViewport(after.start);
    }
    return run;
  }

  private async execute(mode: 'script' | 'profile' | 'section' | 'live', source: string): Promise<boolean> {
    const doc = this.doc;
    if (!doc) return false;
    const r = await scripts.run(mode, source, false, doc.file), text = doc.loadedModel;
    if (!r) return false;
    if (text && !text.isDisposed()) this.mark(text, r.diagnostics, r.error, r.errorLine);
    return r.success;
  }

  private mark(text: Monaco.editor.ITextModel, found: Diagnostic[], error?: string, errorLine = -1) {
    const monaco = monacoNow()!;
    monaco.editor.setModelMarkers(text, 'script', [
      ...found.map(d => ({
        severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: `${d.id}: ${d.message}`,
        startLineNumber: d.line + 1, startColumn: d.column + 1, endLineNumber: d.endLine + 1, endColumn: d.endColumn + 1,
      })),
      ...(error && errorLine >= 0 ? [{
        severity: monaco.MarkerSeverity.Error, message: error,
        startLineNumber: errorLine + 1, startColumn: 1, endLineNumber: errorLine + 1, endColumn: 1000,
      }] : []),
    ]);
  }

  /** Trennlinien der Abschnitte, der aktuelle ist hinterlegt. */
  private markSections() {
    if (!this.marks || !this.doc) return;
    const monaco = monacoNow()!, lines = this.doc.model.getLinesContent(), all = sectionsOf(lines);
    if (all.length < 2) return this.marks.clear();
    const now = sectionAt(all, this.editor?.getPosition()?.lineNumber ?? 1);
    const line = (from: number, to: number, className: string) => ({ range: new monaco.Range(from, 1, to, 1), options: { isWholeLine: true, className } });
    this.marks.set([...all.slice(1).map(s => line(s.start, s.start, 'sec-break')), line(now.start, now.end, 'sec-now')]);
  }

  render() {
    const l = this.liveView ? scripts.live : undefined;
    return html`<div class="sa-editor"></div>${l ? html`<div class="sa-live sa-side">
      <header><strong>Live-Skript</strong><button title="Zurück zu den Diagrammfenstern" @click=${() => { this.liveView = false; }}>×</button></header>
      <style>${LIVE_CSS}</style>
      <div class="sa-live-doc">${unsafeHTML(cellsHtml(liveCells(l.source, l), f => figureSvg(f, 560, 240), highlightCs))}</div>
    </div>` : html`<script-figures class="sa-figs sa-side"></script-figures>`}`;
  }
}
