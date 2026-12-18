// Ansicht für Plot-Stile (*.mpstyle.json): Formular mit Live-Vorschau oder der JSON-Text in Monaco (mit Schema-Prüfung).
// Der Text des Dokuments ist maßgeblich; das Formular liest ihn und schreibt Änderungen als Bearbeitung zurück (Strg+Z geht).
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { loadMonaco, type Monaco } from '../editor/monaco';
import { documents, type TextDoc } from '../project/documents';
import { project } from '../project/project';
import { checkStyle, previewSeries, resolveAnnotations, resolveStyle, setPath, styleText, type PlotStyle } from '../ui/plot-style';
import { drawPlot } from '../ui/scope';
import { paintDrawings, type Drawing } from '../ui/drawings';
import { withIcon } from './ribbon-icons';

/** Vorschau der Zeichenwerkzeuge: Tangente an PT1 mit T_B zwischen 0 und 1, Senkrechte mit Schnittpunkten (wie im Export, ohne Griffe) */
const PREVIEW_DRAWINGS: Drawing[] = [
  { kind: 'tangent', series: 3, at: 0.4, from: 0.3, to: 0.5 }, { kind: 'hline', y: 0 }, { kind: 'hline', y: 1 }, { kind: 'vline', x: 4.5 },
];

type FieldKind = 'text' | 'number' | 'color' | 'bool' | 'select' | 'list' | 'colors';
interface Field { path: string; label: string; kind: FieldKind; options?: [string, string][]; min?: number; max?: number; step?: number; title?: string }
const LINES: [string, string][] = [['-', 'durchgezogen'], ['--', 'gestrichelt'], [':', 'gepunktet'], ['-.', 'Strich-Punkt'], ['none', 'keine']];

/** Formular: Gruppen wie in docs/plot-style.md */
export const STYLE_FORM: { group: string; fields: Field[] }[] = [
  { group: 'Allgemein', fields: [
    { path: 'name', label: 'Name', kind: 'text' },
    { path: 'base', label: 'Grundlage', kind: 'select', options: [['light', 'hell'], ['dark', 'dunkel']], title: 'Ohne Angabe gilt der Umschalter „Dunkel“ im Scope' },
    { path: 'description', label: 'Beschreibung', kind: 'text' },
  ] },
  { group: 'Farben', fields: [
    { path: 'colors.series', label: 'Linienfarben', kind: 'colors', title: 'Reihenfolge der Linienfarben (MATLAB ColorOrder)' },
    { path: 'colors.background', label: 'Diagrammbereich', kind: 'color' },
    { path: 'colors.plotArea', label: 'Zeichnungsfläche', kind: 'color' },
    { path: 'colors.text', label: 'Text', kind: 'color' },
    { path: 'colors.axis', label: 'Achsen, Zahlen', kind: 'color' },
    { path: 'colors.grid', label: 'Gitter', kind: 'color' },
    { path: 'colors.minorGrid', label: 'Nebengitter', kind: 'color' },
    { path: 'colors.legend', label: 'Legende', kind: 'color' },
  ] },
  { group: 'Linien', fields: [
    { path: 'lines.width', label: 'Breite', kind: 'number', min: 0.25, max: 12, step: 0.25 },
    { path: 'lines.styles', label: 'Linienarten', kind: 'list', title: 'Wechseln nach allen Farben, z. B. "-, --, :, -."' },
    { path: 'lines.markers', label: 'Marker', kind: 'list', title: 'none o x + * s d ^ v . – wechseln wie die Linienarten' },
    { path: 'lines.markerSize', label: 'Markergröße', kind: 'number', min: 1, max: 20, step: 0.5 },
  ] },
  { group: 'Achsen', fields: [
    { path: 'axes.box', label: 'Rahmen', kind: 'bool' },
    { path: 'axes.lineWidth', label: 'Achsenbreite', kind: 'number', min: 0.25, max: 6, step: 0.25 },
    { path: 'axes.tickDir', label: 'Teilstriche', kind: 'select', options: [['in', 'innen'], ['out', 'außen'], ['both', 'beidseitig'], ['none', 'keine']] },
    { path: 'axes.tickLength', label: 'Länge', kind: 'number', min: 0, max: 20, step: 1 },
    { path: 'axes.minorTicks', label: 'Hilfsstriche', kind: 'bool' },
    { path: 'axes.grid', label: 'Gitter', kind: 'bool' },
    { path: 'axes.gridStyle', label: 'Gitterlinie', kind: 'select', options: LINES },
    { path: 'axes.gridWidth', label: 'Gitterbreite', kind: 'number', min: 0.25, max: 6, step: 0.25 },
    { path: 'axes.gridAlpha', label: 'Deckkraft', kind: 'number', min: 0, max: 1, step: 0.05 },
    { path: 'axes.minorGrid', label: 'Nebengitter', kind: 'bool' },
    { path: 'axes.minorGridStyle', label: 'Nebengitterlinie', kind: 'select', options: LINES },
    { path: 'axes.padding', label: 'Luft um Daten', kind: 'number', min: 0, max: 0.5, step: 0.01, title: 'Anteil des Wertebereichs; 0 wie axis tight' },
  ] },
  { group: 'Schrift', fields: [
    { path: 'font.family', label: 'Familie', kind: 'text', title: 'CSS-Schriftfamilie, z. B. Arial, sans-serif' },
    { path: 'font.size', label: 'Zahlen', kind: 'number', min: 6, max: 40, step: 1 },
    { path: 'font.titleSize', label: 'Titel', kind: 'number', min: 6, max: 48, step: 1 },
    { path: 'font.labelSize', label: 'Beschriftung', kind: 'number', min: 6, max: 40, step: 1 },
    { path: 'font.legendSize', label: 'Legende', kind: 'number', min: 6, max: 40, step: 1 },
    { path: 'font.titleBold', label: 'Titel fett', kind: 'bool' },
    { path: 'font.interpreter', label: 'Formelsatz', kind: 'select', options: [['tex', 'TeX'], ['latex', 'LaTeX'], ['none', 'keiner']] },
  ] },
  { group: 'Legende', fields: [
    { path: 'legend.show', label: 'Anzeigen', kind: 'bool' },
    { path: 'legend.location', label: 'Ecke', kind: 'select', options: [['ne', 'rechts oben'], ['nw', 'links oben'], ['se', 'rechts unten'], ['sw', 'links unten']] },
    { path: 'legend.box', label: 'Hintergrund', kind: 'bool' },
    { path: 'legend.frame', label: 'Rahmenfarbe', kind: 'color' },
  ] },
  { group: 'Zeichenwerkzeuge', fields: [
    { path: 'annotations.color', label: 'Linien', kind: 'color', title: 'Gerade, Tangente, Waagrechte, Senkrechte und ihre Schnittpunkte mit den Kurven (Griffe bleiben farbig)' },
    { path: 'annotations.lineStyle', label: 'Linienart', kind: 'select', options: LINES, title: 'Gerade, Waagrechte, Senkrechte' },
    { path: 'annotations.tangentStyle', label: 'Tangente', kind: 'select', options: LINES },
    { path: 'annotations.lineWidth', label: 'Breite', kind: 'number', min: 0.25, max: 8, step: 0.25 },
    { path: 'annotations.marker', label: 'Schnittpunkte', kind: 'color', title: 'Schnittpunkt zweier Linien' },
    { path: 'annotations.text', label: 'Beschriftung', kind: 'color' },
    { path: 'annotations.fontSize', label: 'Schriftgröße', kind: 'number', min: 6, max: 40, step: 1 },
    { path: 'annotations.labelBackground', label: 'Kästchen', kind: 'color', title: 'Hintergrund der Beschriftungen' },
    { path: 'annotations.labelAlpha', label: 'Deckkraft', kind: 'number', min: 0, max: 1, step: 0.05, title: 'Deckkraft des Kästchens hinter den Beschriftungen' },
  ] },
  { group: 'Sichtbar', fields: [
    { path: 'show.title', label: 'Titel', kind: 'bool' },
    { path: 'show.labels', label: 'Achsenbeschriftung', kind: 'bool' },
    { path: 'show.tickLabels', label: 'Zahlen an den Achsen', kind: 'bool' },
  ] },
];

const get = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);

@customElement('style-app')
export class StyleApp extends LitElement implements WorkspaceApp {
  @state() private mode: 'form' | 'json' = 'form';
  @state() private previewDark = false;
  @state() private version = 0;
  @query('.sy-json') private host?: HTMLElement;
  @query('.sy-preview canvas') private canvas?: HTMLCanvasElement;
  private editor?: Monaco.editor.IStandaloneCodeEditor;
  private doc?: TextDoc;
  private resize = new ResizeObserver(() => this.paint());

  connectedCallback() {
    super.connectedCallback();
    // Jede Änderung am Text (Formular, JSON, Strg+Z) zeichnet die Vorschau neu
    project.subscribe(() => { if (this.doc && this.text !== this.seen) this.version++; });
  }
  protected createRenderRoot() { return this; }
  private seen = '';
  private get text() { return this.doc?.text ?? ''; }

  /** Stil aus dem Text; error: JSON kaputt oder Angaben falsch (die Vorschau nimmt dann, was lesbar ist) */
  get parsed(): { style: PlotStyle; errors: string[] } {
    try {
      const v = JSON.parse(this.text || '{}');
      const errors = checkStyle(v);
      return { style: v && typeof v === 'object' && !Array.isArray(v) ? (v as PlotStyle) : {}, errors };
    } catch (e) { return { style: {}, errors: [`kein gültiges JSON: ${(e as Error).message}`] }; }
  }

  onShow() { this.paint(); if (this.mode === 'json') void this.createEditor(); }
  onHide() {}

  showDoc(d: TextDoc | undefined) {
    if (this.doc && this.editor) this.doc.view = this.editor.saveViewState();
    this.doc = d;
    if (this.editor) { this.editor.setModel(d?.model ?? null); if (d) this.editor.restoreViewState(d.view); }
    this.version++;
  }

  private async createEditor() {
    const monaco = await loadMonaco().catch(() => undefined);
    if (!monaco || this.editor || !this.host) return;
    this.editor = monaco.editor.create(this.host, { model: this.doc?.model ?? null, automaticLayout: true, minimap: { enabled: false }, fontSize: 13, tabSize: 2 });
    if (this.doc) this.editor.restoreViewState(this.doc.view);
  }

  setMode(mode: 'form' | 'json') {
    this.mode = mode;
    if (mode === 'json') void this.updateComplete.then(() => (this.editor ? this.editor.layout() : this.createEditor()));
  }

  /** Neuer Text aus dem Formular: als Bearbeitung im Monaco-Modell, wenn es schon da ist (Rückgängig) */
  private write(style: Record<string, unknown>) {
    const d = this.doc;
    if (!d) return;
    const text = styleText(style as PlotStyle), m = d.loadedModel;
    if (m) m.pushEditOperations([], [{ range: m.getFullModelRange(), text }], () => null);
    else d.text = text;
    this.version++;
  }
  /** Feld ändern; leer: Angabe entfernen (erbt wieder vom Standard) */
  set(path: string, value: unknown) {
    const { style, errors } = this.parsed;
    if (errors.some(e => e.startsWith('kein gültiges JSON'))) return;
    this.write(setPath(style as Record<string, unknown>, path, value === '' || value === null ? undefined : value));
  }

  protected willUpdate() {
    const { errors } = this.parsed;
    setAppStatus(this, { text: !this.doc ? 'Kein Plot-Style offen' : errors.length ? `${errors.length} Fehler: ${errors[0]}` : 'Stil in Ordnung. Im Skript: Plotstyle("…"), im Plotfenster: Knopf „Stil“.', kind: errors.length ? 'error' : 'ok' });
    setAppRibbon(this, [
      { id: 'plotstyle', label: 'Plot-Style', groups: [
        { label: 'Bearbeiten als', commands: [
          { id: 'style-form', label: 'Formular', icon: 'page', active: this.mode === 'form', title: 'Alle Angaben als Formular mit Vorschau', run: () => this.setMode('form') },
          withIcon({ id: 'style-json', label: 'JSON', icon: 'log', active: this.mode === 'json', title: 'Den Text der Datei bearbeiten, mit Prüfung und Vervollständigung (Strg+Leertaste)', run: () => this.setMode('json') }),
        ] },
        { label: 'Vorschau', commands: [
          { id: 'style-dark', label: 'Dunkel', icon: 'theme', active: this.previewDark, title: 'Vorschau auf dunklem Grund, solange der Stil keine Grundlage nennt (wie der Umschalter im Scope)', run: () => (this.previewDark = !this.previewDark) },
        ] },
      ] },
    ]);
  }

  protected updated() { this.seen = this.text; this.paint(); if (this.canvas) this.resize.observe(this.canvas); }

  /** Vorschau zeichnen */
  paint() {
    const c = this.canvas;
    if (!c || !c.clientWidth) return;
    const { style } = this.parsed, theme = resolveStyle(style, this.previewDark);
    c.style.background = theme.background ?? (theme.dark ? '#11151c' : '#ffffff');
    const series = previewSeries();
    const p = drawPlot(c, series, { title: style.name || 'Sprungantworten', xlabel: 'Zeit t in s', ylabel: 'Ausgang y', xUnit: '', dark: this.previewDark, style });
    if (p) paintDrawings(c.getContext('2d')!, p, PREVIEW_DRAWINGS, series, { dark: this.previewDark, style, xUnit: ' s' });
  }

  private field(f: Field, style: PlotStyle): TemplateResult {
    const v = get(style, f.path), id = `sy-${f.path}`, set = (x: unknown) => this.set(f.path, x);
    const inherit = (shown: string) => html`<span class="sy-inherit" title="nicht gesetzt: kommt vom Standard">${shown}</span>`;
    const theme = resolveStyle(style, this.previewDark) as unknown as Record<string, unknown>;
    let input: TemplateResult;
    switch (f.kind) {
      case 'bool': input = html`<select id=${id} @change=${(e: Event) => { const s = (e.target as HTMLSelectElement).value; set(s === '' ? undefined : s === 'true'); }}>
        <option value="" ?selected=${v === undefined}>Standard</option><option value="true" ?selected=${v === true}>an</option><option value="false" ?selected=${v === false}>aus</option></select>`; break;
      case 'select': input = html`<select id=${id} @change=${(e: Event) => set((e.target as HTMLSelectElement).value || undefined)}>
        <option value="" ?selected=${v === undefined}>Standard</option>${f.options!.map(([o, l]) => html`<option value=${o} ?selected=${v === o}>${l}</option>`)}</select>`; break;
      case 'number': input = html`<input id=${id} type="number" min=${f.min ?? ''} max=${f.max ?? ''} step=${f.step ?? 'any'} .value=${v === undefined ? '' : String(v)} placeholder="Standard"
        @change=${(e: Event) => { const s = (e.target as HTMLInputElement).value; set(s === '' ? undefined : Number(s)); }}>`; break;
      case 'list': input = html`<input id=${id} type="text" .value=${Array.isArray(v) ? v.join(', ') : ''} placeholder="Standard"
        @change=${(e: Event) => { const s = (e.target as HTMLInputElement).value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean); set(s.length ? s : undefined); }}>`; break;
      case 'color': {
        const key = { 'colors.background': 'background', 'colors.plotArea': 'plotArea', 'colors.text': 'text', 'colors.axis': 'label', 'colors.grid': 'grid', 'colors.minorGrid': 'fine', 'colors.legend': 'legend' }[f.path];
        const ann = resolveAnnotations(style, this.previewDark) as unknown as Record<string, unknown>;
        const annKey = { 'annotations.color': 'ink', 'annotations.marker': 'marker', 'annotations.text': 'text' }[f.path];
        const shown = typeof v === 'string' ? v : String((key && theme[key]) ?? (annKey && ann[annKey]) ?? '');
        input = html`<span class="sy-color"><input type="color" .value=${/^#[0-9a-f]{6}$/i.test(shown) ? shown : '#000000'} @input=${(e: Event) => set((e.target as HTMLInputElement).value)} title="Farbe wählen">
          <input id=${id} type="text" .value=${typeof v === 'string' ? v : ''} placeholder=${shown || 'Standard'} @change=${(e: Event) => set((e.target as HTMLInputElement).value.trim() || undefined)}>
          ${v !== undefined ? html`<button class="sy-x" title="Angabe entfernen (Standard)" @click=${() => set(undefined)}>✕</button>` : inherit('Standard')}</span>`;
        break;
      }
      case 'colors': {
        const list = Array.isArray(v) ? (v as string[]) : [...(theme.series as string[])];
        const put = (l: string[] | undefined) => set(l);
        input = html`<span class="sy-colors">${list.map((c, i) => html`<span class="sy-swatch"><input type="color" .value=${/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'} title=${c}
            @input=${(e: Event) => { const l = [...list]; l[i] = (e.target as HTMLInputElement).value; put(l); }}>${list.length > 1 ? html`<button class="sy-x" title="Farbe entfernen" @click=${() => put(list.filter((_, j) => j !== i))}>✕</button>` : nothing}</span>`)}
          <button class="sy-add" title="Farbe anhängen" @click=${() => put([...list, '#808080'])}>+</button>
          ${Array.isArray(v) ? html`<button class="sy-x" title="Standardfarben" @click=${() => put(undefined)}>Standard</button>` : inherit('Standard')}</span>`;
        break;
      }
      default: input = html`<input id=${id} type="text" .value=${typeof v === 'string' ? v : ''} placeholder="Standard" @change=${(e: Event) => set((e.target as HTMLInputElement).value.trim() || undefined)}>`;
    }
    return html`<label for=${id} title=${f.title ?? ''}>${f.label}</label>${input}`;
  }

  render() {
    void this.version;
    if (!this.doc) return html`<p class="hint">Kein Plot-Style offen.</p>`;
    const { style, errors } = this.parsed, broken = errors.some(e => e.startsWith('kein gültiges JSON'));
    return html`<div class="sy-main">
      <div class="sy-left">
        ${this.mode === 'form' ? html`<div class="sy-form" ?inert=${broken}>
          ${broken ? html`<p class="sy-error">Der Text ist kein gültiges JSON. Bitte in der Ansicht „JSON“ beheben.</p>` : nothing}
          ${STYLE_FORM.map(g => html`<fieldset><legend>${g.group}</legend><div class="sy-grid">${g.fields.map(f => this.field(f, style))}</div></fieldset>`)}
        </div>` : nothing}
        <div class="sy-json" ?hidden=${this.mode !== 'json'}></div>
      </div>
      <div class="sy-preview"><canvas></canvas>
        ${errors.length ? html`<ul class="sy-errors">${errors.slice(0, 8).map(e => html`<li>${e}</li>`)}</ul>` : html`<p class="hint">Vorschau: fünf Linien zeigen Farb- und Linienreihenfolge. Nicht gesetzte Angaben kommen vom Standard.</p>`}
      </div>
    </div>`;
  }
}
