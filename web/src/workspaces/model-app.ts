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
import { exampleModel, model } from '../model-store';
import { log } from '../log';
import './model-app.css';

export interface ScopeData { t: number[]; s: number[][]; n: string[] }

@customElement('model-app')
export class ModelApp extends LitElement implements WorkspaceApp {
  @state() private selected: BlockInstance | null = null;
  @state() private selectedLine = false;
  @state() private result: { text: string; kind: 'ok' | 'error' | 'idle' } = { text: 'Bereit', kind: 'idle' };
  @state() private libVersion = 0;
  @query('#diagram') private svg!: SVGSVGElement;
  @query('#scope') private canvas!: HTMLCanvasElement;
  editor!: DiagramEditor;
  scope: ScopeData = { t: [], s: [], n: [] };
  private ro?: ResizeObserver;

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    this.editor = new DiagramEditor(this.svg, model);
    this.editor.onSelect = b => { this.selected = b; this.selectedLine = this.editor.selected?.kind === 'line'; };
    onLibraryChange(() => { this.libVersion++; this.editor.render(); });
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(this.canvas);
    this.run();
  }

  onShow() { this.editor?.render(); this.draw(); }
  onHide() {}

  protected willUpdate() {
    setAppStatus(this, { text: this.result.text, kind: this.result.kind });
    const sel = this.selected || this.selectedLine;
    setAppRibbon(this, [
      { id: 'sim', label: 'Simulation', groups: [
        { label: 'Simulation', commands: [
          { id: 'run', label: 'Simulieren', icon: 'run', title: 'Modell mit festem Schritt (RK4) simulieren', run: () => this.run() },
        ] },
        { label: 'Bearbeiten', commands: [
          { id: 'delete', label: 'Löschen', icon: 'clear', disabled: !sel, title: 'Markierten Block oder markierte Linie löschen (Entf)', run: () => this.editor.deleteSelected() },
        ] },
        { label: 'Modell', commands: [
          { id: 'example', label: 'Beispiel', icon: 'example', title: 'Beispiel-Regelkreis laden (PI-Regler, PT1-Strecke)', run: () => this.loadExample() },
          { id: 'new', label: 'Leeren', icon: 'add', size: 'small', title: 'Leeres Modell', run: () => this.clear() },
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

  private loadExample() { Object.assign(model, exampleModel()); this.editor.select(null); this.run(); }
  private clear() { model.blocks = []; model.lines = []; this.editor.select(null); this.scope = { t: [], s: [], n: [] }; this.draw(); }

  private setParam(b: BlockInstance, name: string, v: number) { b.params[name] = v; this.editor.render(); this.run(); }

  private renderProps() {
    const b = this.selected;
    if (!b) return html`<p class="hint">Block anklicken. Blöcke aus der Bibliothek hineinziehen, Ausgang → Eingang ziehen zum Verbinden, Entf löscht.</p>`;
    const bt = byType.get(b.type);
    if (!bt) return html`<p><b>${b.id}</b></p><p class="hint">Blocktyp fehlt. C#-Code neu kompilieren.</p>`;
    return html`<p><b>${b.id}</b> <span class="chip">${bt.label ?? bt.type}</span></p>
      ${bt.params.length ? bt.params.map(p => html`<label>${p.name}${p.tunable ? html` <span class="chip ok" title="im Betrieb einstellbar">Tune</span>` : ''}
        <input type="number" step="any" .value=${String(b.params[p.name])} @change=${(e: Event) => this.setParam(b, p.name, +(e.target as HTMLInputElement).value)}></label>`)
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
        <label>Stoppzeit in s <input type="number" step="any" min="0" .value=${String(model.stopTime)} @change=${(e: Event) => { model.stopTime = +(e.target as HTMLInputElement).value; this.run(); }}></label>
        <label>Schrittweite in s <input type="number" step="any" min="0" .value=${String(model.step)} @change=${(e: Event) => { model.step = +(e.target as HTMLInputElement).value; this.run(); }}></label>
      </aside>`;
  }
}
