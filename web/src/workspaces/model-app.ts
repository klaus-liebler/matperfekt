// Arbeitsbereich "Modell": Blockdiagramm mit Bibliothek, Eigenschaften und Scope; Simulation per Ribbon.
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { library, byType, onLibraryChange } from '../engine/library';
import type { BlockInstance } from '../engine/model';
import { Simulator } from '../engine/simulator';
import { DiagramEditor } from '../ui/diagram';
import { drawScope } from '../ui/scope';
import { CS_PREFIX } from '../csharp/dotnet';
import { csharp, exampleModel, model } from '../model-store';
import { History, baseName, loadLocal, openFile, parse, saveFile, saveLocal, serialize, usesCSharp, ModelFileError, type ModelDocument } from '../model-io';
import type { Model } from '../engine/model';
import { formatVector, parseVector, type ParamDef, type ParamValue } from '../engine/block';
import { log } from '../log';
import { detach, guarded, mayReplace, save, type FileEditor } from '../project/editors';
import { project } from '../project/project';
import './model-app.css';

export interface ScopeData { t: number[]; s: number[][]; n: string[] }

@customElement('model-app')
export class ModelApp extends LitElement implements WorkspaceApp, FileEditor {
  @state() private selected: BlockInstance | null = null;
  @state() private selectedLine = false;
  @state() private result: { text: string; kind: 'ok' | 'error' | 'idle' } = { text: 'Bereit', kind: 'idle' };
  @state() private libVersion = 0;
  @state() private name = 'Unbenannt';
  @state() dirty = false;
  file?: string;
  synced?: string;
  @state() private rev = 0;
  private history = new History(this.snapshot());
  @query('#diagram') private svg!: SVGSVGElement;
  @query('#scope') private canvas!: HTMLCanvasElement;
  editor!: DiagramEditor;
  scope: ScopeData = { t: [], s: [], n: [] };
  private ro?: ResizeObserver;

  protected createRenderRoot() { return this; }

  // ---- Projektdatei (project/editors.ts)
  get suggestedName() { return this.name; }
  fileText(name: string) { return serialize({ name, model, csharp: csharp.get() }); }
  loadText(text: string, name: string) { return this.applyDocument({ ...parse(text), name }); }
  markSaved(text: string | undefined, name?: string) {
    if (name) this.name = name;
    this.dirty = text === undefined || text !== this.fileText(this.name);
    if (text !== undefined) csharp.saved();
    this.autosave();
  }

  protected firstUpdated() {
    this.editor = new DiagramEditor(this.svg, model);
    this.editor.onSelect = b => { this.selected = b; this.selectedLine = this.editor.selected?.kind === 'line'; };
    this.editor.onChange = () => this.commit();
    window.addEventListener('keydown', e => this.onKey(e));
    onLibraryChange(() => { this.libVersion++; this.editor.render(); });
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(this.canvas);
    this.run();
  }

  onShow() { this.editor?.render(); this.draw(); }

  private snapshot() { return JSON.stringify(model); }

  /** Nach jeder Änderung: Rückgängig-Stapel, automatisch im Browser speichern, neu simulieren. */
  private commit() {
    this.history.push(this.snapshot());
    this.dirty = true;
    this.rev++;
    this.autosave();
    this.run();
    project.changed();
  }

  autosave() { saveLocal({ name: this.name, model, csharp: csharp.get() }); }

  private restore(state: string) {
    const m = JSON.parse(state) as Model;
    model.blocks = m.blocks; model.lines = m.lines; model.stopTime = m.stopTime; model.step = m.step;
    this.editor.syncCounter();
    this.editor.select(null);
    this.dirty = true;
    this.rev++;
    this.autosave();
    this.run(); project.changed();
  }

  /** Modell aus einem C#-Skript übernehmen; Rückgängig bringt das vorherige zurück. */
  replaceModel(m: Model) { const s = JSON.stringify(m); this.history.push(s); this.restore(s); }

  undo() { const s = this.history.undo(); if (s !== undefined) this.restore(s); }
  redo() { const s = this.history.redo(); if (s !== undefined) this.restore(s); }

  /** Übernimmt ein geladenes Modell samt C#-Code; kompiliert, falls es C#-Blöcke nutzt. */
  async applyDocument(doc: ModelDocument, opts: { dirty?: boolean } = {}) {
    Object.assign(model, structuredClone(doc.model));
    this.name = doc.name;
    if (doc.csharp) csharp.set(doc.csharp);
    this.editor.syncCounter();
    this.editor.select(null);
    this.history.reset(this.snapshot());
    this.dirty = opts.dirty ?? false;
    this.rev++;
    if (usesCSharp(model) && !(await csharp.compile())) {
      this.result = { text: 'C#-Blöcke des Modells ließen sich nicht kompilieren (siehe Meldungen)', kind: 'error' };
      this.editor.render();
      return;
    }
    this.autosave();
    this.run();
  }

  /** Beim Start: das zuletzt bearbeitete Modell aus dem Browser-Speicher. */
  async restoreAutosave() {
    const doc = loadLocal();
    if (doc) { await this.applyDocument(doc, { dirty: true }); log('Modell', `„${doc.name}“ aus dem Browser-Speicher wiederhergestellt`); }
  }

  async open() {
    const f = await openFile();
    if (!f || !(await this.mayReplaceAll())) return;
    try {
      const doc = parse(f.text);
      if (!doc.name || doc.name === 'Modell') doc.name = baseName(f.name);
      await this.applyDocument(doc, { dirty: true });
      detach(this, false);
      log('Modell', `${f.name} geöffnet`);
    } catch (e) {
      const msg = e instanceof ModelFileError ? e.message : `Datei nicht lesbar: ${(e as Error).message}`;
      this.result = { text: msg, kind: 'error' };
      log('Modell', `${f.name}: ${msg}`, 'error');
    }
  }

  private async mayReplaceAll() { return (await mayReplace('model')) && (await mayReplace('blocks')); }

  /** Kopie außerhalb des Projekts speichern. */
  async exportFile() {
    try {
      const saved = await saveFile(this.name, serialize({ name: this.name, model, csharp: csharp.get() }));
      if (!saved) return;
      log('Modell', `Kopie gespeichert als ${saved}`);
    } catch (e) {
      log('Modell', `Speichern fehlgeschlagen: ${(e as Error).message}`, 'error');
    }
  }

  private onKey(e: KeyboardEvent) {
    if (this.hidden || !(e.ctrlKey || e.metaKey)) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement || t.closest?.('.monaco-editor')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); this.redo(); }
    else if (k === 'o') { e.preventDefault(); void this.open(); }
  }
  onHide() {}

  protected willUpdate() {
    setAppStatus(this, { text: this.result.text, kind: this.result.kind,
      extra: html`<span class="sb-chip" title="Modellname${this.dirty ? ', ungespeicherte Änderungen (im Browser gesichert)' : ''}">${this.name}${this.dirty ? ' *' : ''}</span>` });
    const sel = this.selected || this.selectedLine;
    setAppRibbon(this, [
      { id: 'sim', label: 'Start', groups: [
        { label: 'Datei', commands: [
          { id: 'new', label: 'Neu', icon: 'add', title: 'Leeres Modell', run: () => void guarded('Neues Modell', () => this.newModel()) },
          { id: 'open', label: 'Öffnen', icon: 'open', title: `Modelldatei von außerhalb des Projekts öffnen (Strg+O)`, run: () => void this.open() },
          { id: 'save', label: 'Speichern', icon: 'save', title: 'Im Projekt speichern, mit C#-Code (Strg+S)', run: () => void guarded('Speichern', () => save('model')) },
          { id: 'export', label: 'Exportieren', icon: 'export', title: 'Kopie als Datei außerhalb des Projekts speichern', run: () => void this.exportFile() },
        ] },
        { label: 'Simulation', commands: [
          { id: 'run', label: 'Simulieren', icon: 'run', title: 'Modell mit festem Schritt (RK4) simulieren', run: () => this.run() },
        ] },
        { label: 'Bearbeiten', commands: [
          { id: 'undo', label: 'Rückgängig', icon: 'left', size: 'small', disabled: !this.history.canUndo, title: 'Rückgängig (Strg+Z)', run: () => this.undo() },
          { id: 'redo', label: 'Wiederholen', icon: 'right', size: 'small', disabled: !this.history.canRedo, title: 'Wiederholen (Strg+Y)', run: () => this.redo() },
          { id: 'delete', label: 'Löschen', icon: 'clear', disabled: !sel, title: 'Markierten Block oder markierte Linie löschen (Entf)', run: () => this.editor.deleteSelected() },
        ] },
        { label: 'Modell', commands: [
          { id: 'example', label: 'Beispiel', icon: 'example', title: 'Beispiel-Regelkreis laden (PI-Regler, PT1-Strecke)', run: () => void guarded('Beispiel', () => this.loadExample()) },
        ] },
      ] },
    ]);
  }

  run() {
    try {
      const t0 = performance.now();
      const res = new Simulator(model).run();
      const ms = (performance.now() - t0).toFixed(1);
      const [id, series] = [...res.scopes.entries()][0] ?? [];
      const names = id ? model.lines.filter(l => l.to.block === id).sort((a, b) => a.to.port - b.to.port).map(l => l.from.block) : [];
      this.scope = { t: res.t, s: series ?? [], n: names };
      this.result = { text: `${res.t.length} Schritte in ${ms} ms`, kind: 'ok' };
      this.draw();
    } catch (e) {
      this.result = { text: (e as Error).message, kind: 'error' };
      log('Simulation', (e as Error).message, 'error');
    }
  }

  private draw() { if (this.canvas) drawScope(this.canvas, this.scope.t, this.scope.s, this.scope.n); }

  private async loadExample() {
    if (!(await this.mayReplaceAll())) return;
    await this.applyDocument({ format: 'matperfekt-model', version: 1, name: 'Regelkreis', model: exampleModel(), csharp: '' });
    detach(this, false);
  }
  private async newModel() {
    if (!(await this.mayReplaceAll())) return;
    await this.applyDocument({ format: 'matperfekt-model', version: 1, name: 'Unbenannt', model: { ...exampleModel(), blocks: [], lines: [] }, csharp: '' });
    detach(this, false);
    this.scope = { t: [], s: [], n: [] }; this.draw();
  }

  private setParam(b: BlockInstance, name: string, v: ParamValue) { b.params[name] = v; this.editor.render(); this.commit(); }

  private paramInput(b: BlockInstance, d: ParamDef) {
    const cur = b.params[d.name] ?? d.default;
    if (Array.isArray(d.default)) {
      return html`<input type="text" .value=${formatVector(Array.isArray(cur) ? cur : [cur])} title=${d.help ?? 'Zahlen mit Leerzeichen getrennt'}
        @change=${(e: Event) => {
          const inp = e.target as HTMLInputElement, v = parseVector(inp.value);
          if (v) { inp.classList.remove('bad'); this.setParam(b, d.name, v); } else inp.classList.add('bad');
        }}>`;
    }
    return html`<input type="number" step="any" .value=${String(cur)} title=${d.help ?? ''}
      @change=${(e: Event) => { const v = +(e.target as HTMLInputElement).value; if (Number.isFinite(v)) this.setParam(b, d.name, v); }}>`;
  }

  private renderProps() {
    const b = this.selected;
    if (!b) return html`<p class="hint">Block anklicken. Blöcke aus der Bibliothek hineinziehen, Ausgang → Eingang ziehen zum Verbinden, Entf löscht.</p>`;
    const bt = byType.get(b.type);
    if (!bt) return html`<p><b>${b.id}</b></p><p class="hint">Blocktyp fehlt. C#-Code neu kompilieren.</p>`;
    return html`<p><b>${b.id}</b> <span class="chip">${bt.label ?? bt.type}</span></p>
      ${bt.params.length ? bt.params.map(p => html`<label>${p.name}${p.tunable ? html` <span class="chip ok" title="im Betrieb einstellbar">Tune</span>` : ''}
        ${this.paramInput(b, p)}${p.help ? html`<small class="hint">${p.help}</small>` : ''}</label>`)
        : html`<p class="hint">Keine Parameter</p>`}`;
  }

  render() {
    void this.libVersion;
    const cats = [...new Set(library.map(b => b.category))];
    return html`
      <aside class="ma-palette">
        ${cats.map(c => html`<h4>${c}</h4>${library.filter(b => b.category === c).map(b => html`
          <div class="ma-item ${b.type.startsWith(CS_PREFIX) ? 'cs' : ''}" draggable="true" data-type=${b.type}
            title=${b.type.startsWith(CS_PREFIX) ? 'C#-Block' : ''}
            @dragstart=${(e: DragEvent) => e.dataTransfer!.setData('text/plain', b.type)}>${b.label ?? b.type}</div>`)}`)}
      </aside>
      <section class="ma-center">
        <svg id="diagram"></svg>
        <div class="ma-scope"><canvas id="scope"></canvas></div>
      </section>
      <aside class="ma-props">
        <h3>Eigenschaften</h3>
        ${this.renderProps()}
        <h3>Simulation</h3>
        <label>Stoppzeit in s <input type="number" step="any" min="0" .value=${String(model.stopTime)} @change=${(e: Event) => { model.stopTime = +(e.target as HTMLInputElement).value; this.commit(); }}></label>
        <label>Schrittweite in s <input type="number" step="any" min="0" .value=${String(model.step)} @change=${(e: Event) => { model.step = +(e.target as HTMLInputElement).value; this.commit(); }}></label>
      </aside>`;
  }
}
