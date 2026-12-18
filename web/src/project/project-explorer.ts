// Projekt-Explorer: Baum aller Projektdateien links neben den Dokumenten.
import { paperOutline } from '../paper/outline-store';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { icon, type IconName } from '@klaus-liebler/ui-shell/shell/icons.ts';
import { documents, type DocKind, type FileDoc } from './documents';
import { closeProject, deleteFile, guarded, newFile, openProjectFile, reloadFromDisk, renameFile } from './editors';
import { fileName, kindOf, type FileKind } from './files';
import { project } from './project';
import { folderButtons } from './start-page';
import { importMFiles, isMFile, pickAndImportM } from './m-import';
import './project-explorer.css';
import { log } from '../log';

interface Folder { folders: Map<string, Folder>; files: string[] }
export const KIND_ICON: Record<DocKind, IconName> = { model: 'simulator', script: 'terminal', blocks: 'build', device: 'device', plotstyle: 'theme', can: 'can', circuit: 'chip', schematic: 'power', paper: 'page' };
/** Symbol für Dateien, die MatPerfekt nicht selbst öffnet (Doppelklick: Vorschau im Browser-Tab) */
export function otherIcon(path: string): IconName {
  const p = path.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(p)) return 'chart';
  if (/\.(csv|tsv|dat|txt|log)$/.test(p)) return 'registers';
  if (p.endsWith('.dbc')) return 'can';
  if (p.endsWith('.m')) return 'import';
  if (p.endsWith('.asc')) return 'power'; // LTspice-Schaltplan: Doppelklick übernimmt ihn
  return 'page';
}
const COLLAPSED = 'matperfekt.explorerCollapsed';
const WIDTH = 'matperfekt.explorerWidth', DEFAULT_WIDTH = 210;
/** Dateiliste (Projekt-Explorer) ein- oder ausblenden, auch über Ribbon und Strg+B; Zustand bleibt gemerkt */
export const explorerShown = () => localStorage.getItem(COLLAPSED) !== '1';
export function toggleExplorer() {
  localStorage.setItem(COLLAPSED, explorerShown() ? '1' : '0');
  document.querySelectorAll<ProjectExplorer>('project-explorer').forEach(e => e.sync());
  dispatchEvent(new Event('explorer-toggle'));
}

export function buildTree(files: string[]): Folder {
  const root: Folder = { folders: new Map(), files: [] };
  for (const f of files) {
    let at = root;
    for (const part of f.split('/').slice(0, -1)) {
      if (!at.folders.has(part)) at.folders.set(part, { folders: new Map(), files: [] });
      at = at.folders.get(part)!;
    }
    at.files.push(f);
  }
  return root;
}

@customElement('project-explorer')
export class ProjectExplorer extends LitElement {
  @state() private selected = '';
  @state() private collapsed = localStorage.getItem(COLLAPSED) === '1';
  /** Breite in Pixeln, am rechten Rand ziehbar und gemerkt */
  @state() private width = Number(localStorage.getItem(WIDTH)) || DEFAULT_WIDTH;
  private unsubscribe?: () => void;

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    const a = project.subscribe(() => this.requestUpdate()), b = paperOutline.subscribe(() => this.requestUpdate());
    this.unsubscribe = () => { a(); b(); };
    // .m-Dateien auf die Dateiliste ziehen: nach C# übersetzen
    this.addEventListener('dragover', this.onDragOver);
    this.addEventListener('dragleave', this.onDragLeave);
    this.addEventListener('drop', this.onDrop);
  }
  /** Zielordner unter dem Mauszeiger: Ordner im Baum, Ordner einer Datei, sonst der gezeigte Ordner */
  private dropTarget(e: DragEvent): { folder: string; el?: Element } {
    const t = e.target as Element | null;
    const file = t?.closest?.('[data-file]'), dir = t?.closest?.('[data-folder]');
    if (file) { const f = file.getAttribute('data-file')!; return { folder: f.slice(0, f.lastIndexOf('/') + 1), el: file.closest('[data-folder]') ?? undefined }; }
    if (dir) return { folder: dir.getAttribute('data-folder')!, el: dir };
    return { folder: project.folder };
  }
  private marked?: Element;
  private mark(el?: Element) { if (this.marked !== el) { this.marked?.classList.remove('pe-drop-here'); el?.classList.add('pe-drop-here'); this.marked = el; } }
  private onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    this.classList.add('pe-drop');
    this.mark(this.dropTarget(e).el);
  };
  private onDragLeave = (e: DragEvent) => { if (!this.contains(e.relatedTarget as Node | null)) { this.classList.remove('pe-drop'); this.mark(undefined); } };
  private onDrop = (e: DragEvent) => {
    this.classList.remove('pe-drop');
    this.mark(undefined);
    const target = this.dropTarget(e).folder;
    const all = [...e.dataTransfer?.files ?? []], m = all.filter(isMFile), other = all.filter(f => !isMFile(f));
    if (!all.length) return;
    e.preventDefault();
    // .m-Dateien nach C# übersetzen, alle anderen in den Ordner unter dem Mauszeiger kopieren (vorhandene: fragen)
    if (m.length) void guarded('.m-Import', () => importMFiles(m).then(() => {}));
    if (other.length && project.ready && !project.readOnly) void guarded('Dateien importieren', async () => {
      const n = await project.importFiles(other, target);
      if (n) log('Projekt', `${n} Datei(en) nach „${target || project.name}“ kopiert`);
    });
  };
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); }

  private toggle() { toggleExplorer(); }
  /** Zustand aus dem Speicher übernehmen (nach toggleExplorer) */
  sync() { this.collapsed = !explorerShown(); }

  private onKey(e: KeyboardEvent, f: string) {
    const act = { Enter: () => openProjectFile(f), F2: () => renameFile(f), Delete: () => deleteFile(f) }[e.key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation(); // sonst löscht Entf auch den markierten Block im Diagramm
    void guarded(f, act);
  }

  private renderFile(f: string): TemplateResult {
    const open = documents.list.find(o => o.file === f);
    const kind = kindOf(f);
    return html`<div class="pe-file ${f === this.selected ? 'sel' : ''} ${open ? 'open' : ''} ${kind ? '' : 'other'}" role="treeitem" tabindex="0"
      title=${kind ? f : `${f} – Doppelklick: in einem neuen Tab ansehen`} data-file=${f}
      @click=${() => (this.selected = f)} @dblclick=${() => void guarded(f, () => openProjectFile(f))} @keydown=${(e: KeyboardEvent) => this.onKey(e, f)}>
      ${icon(kind ? KIND_ICON[kind] : otherIcon(f), 16)}<span class="pe-name">${fileName(f)}${open?.dirty ? ' *' : ''}</span>
      <span class="pe-act">${open && open.kind !== 'device' ? html`<button class="pe-reload" title="Neu laden: Datei neu von der Platte lesen" @click=${() => void guarded(f, () => reloadFromDisk(open as FileDoc))} @dblclick=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}>⟳</button>` : nothing}<button class="pe-dl" title="Herunterladen" @click=${() => void guarded(f, () => project.downloadFile(f))} @dblclick=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}>⤓</button>
      <button title="Umbenennen (F2)" @click=${() => void guarded(f, () => renameFile(f))} @dblclick=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}>✎</button>
      <button title="Löschen (Entf)" @click=${() => void guarded(f, () => deleteFile(f))} @dblclick=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}>✕</button></span>
    </div>`;
  }

  private go(folder: string) { project.folder = folder; project.changed(); }

  /** Pfadleiste: Projektordner und Unterordner bis zum gezeigten. */
  private renderPath() {
    const parts = project.folder.split('/').filter(Boolean);
    return html`<nav class="pe-root" title="Aktueller Ordner">${parts.length ? html`<button @click=${() => this.go('')}>${project.name}</button>` : project.name}${parts.map((p, i) =>
      html`<span>›</span>${i < parts.length - 1 ? html`<button @click=${() => this.go(parts.slice(0, i + 1).join('/') + '/')}>${p}</button>` : html`<b>${p}</b>`}`)}</nav>`;
  }

  private renderFolder(d: Folder, path: string): TemplateResult {
    return html`${[...d.folders].map(([name, sub]) => html`<details open data-folder="${path}${name}/"><summary title="Doppelklick zeigt nur diesen Ordner" @dblclick=${() => this.go(`${path}${name}/`)}>${name}</summary>${this.renderFolder(sub, `${path}${name}/`)}</details>`)}
      ${d.files.map(f => this.renderFile(f))}`;
  }

  private resize(e: MouseEvent) {
    e.preventDefault();
    const x0 = e.clientX, w0 = this.width;
    const move = (m: MouseEvent) => { this.width = Math.round(Math.min(Math.max(150, w0 + m.clientX - x0), Math.min(600, innerWidth * 0.5))); };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); localStorage.setItem(WIDTH, String(this.width)); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  }

  render() {
    this.classList.toggle('collapsed', this.collapsed);
    this.style.width = this.collapsed ? '' : `${this.width}px`;
    if (this.collapsed) return html`<button class="pe-strip" title="Dateiliste einblenden (Strg+B)" @click=${() => this.toggle()}>▸ Projekt</button>`;
    const head = html`<div class="pe-head"><b>Projekt</b><button title="Dateiliste ausblenden (Strg+B)" @click=${() => this.toggle()}>◂</button></div>`;
    if (!project.ready) return html`${head}<div class="pe-none"><p class="hint">Kein Ordner geöffnet</p>${folderButtons()}</div>`;
    // Ordner umbenannt oder leer geworden: wieder alles zeigen
    if (!project.files.some(f => f.startsWith(project.folder))) project.folder = '';
    const tree = project.folder.split('/').filter(Boolean).reduce((d, p) => d.folders.get(p)!, buildTree(project.files));
    return html`${head}
      <div class="pe-split" title="Breite ziehen, Doppelklick: Standard" @mousedown=${(e: MouseEvent) => this.resize(e)}
        @dblclick=${() => { this.width = DEFAULT_WIDTH; localStorage.removeItem(WIDTH); }}></div>
      <div class="pe-tools">
        <button title="Neue Datei" @click=${() => void guarded('Datei anlegen', newFile)}>${icon('add', 18)}</button>
        <button title="Aktualisieren" @click=${() => void guarded('Aktualisieren', () => project.refresh())}>${icon('refresh', 18)}</button>
        <button class="pe-mimport" title=".m-Datei importieren: MATLAB-Skript nach C# übertragen (auch per Drag &amp; Drop auf die Liste)" @click=${() => void guarded('.m-Import', () => pickAndImportM().then(() => {}))}>${icon('import', 18)}</button>
        ${project.readOnly ? nothing : html`<button class="pe-upload" title="Dateien vom Rechner hierher kopieren (auch per Drag &amp; Drop: auf einen Ordner im Baum oder auf die Liste)" @click=${() => void guarded('Dateien importieren', () => project.pickImportFiles().then(() => {}))}>${icon('open', 18)}</button>`}
        <button class="pe-zip" title="Ganzen Ordner als ZIP herunterladen (Sicherung, Weitergabe)" @click=${() => void guarded('ZIP', () => project.downloadZip())}>${icon('download', 18)}</button>
        <button class="pe-close" @click=${() => void guarded('Ordner schließen', closeProject)}>Ordner schließen</button>
      </div>
      ${this.renderPath()}
      ${project.readOnly ? html`<p class="hint pe-note pe-readonly">Schreibgeschützt: die mitgelieferten Beispiele. Speichern kopiert alle Beispiele in einen Arbeitsordner und speichert dort.</p>` : nothing}
      ${project.kind === 'browser' ? html`<p class="hint pe-note pe-browser">Arbeitsordner „${project.workFolder}“ im Browser-Speicher: Dateien liegen nur in diesem Browser. Regelmäßig als ZIP sichern (Download-Knopf oben); mit Chrome oder Edge arbeitest du direkt in einem Ordner.</p>` : nothing}
      <div class="pe-tree" role="tree">${this.renderFolder(tree, project.folder)}
        ${project.files.length ? nothing : html`<p class="hint">Noch keine Dateien. Mit + eine anlegen.</p>`}
        ${project.truncated ? html`<p class="hint">Sehr großer Ordner: nicht alle Dateien werden angezeigt.</p>` : nothing}
      </div>${this.renderOutline()}`;
  }

  /** Gliederung des vorderen LaTeX-Dokuments unter dem Dateibaum (wie in Overleaf): Klick springt hin, aktueller Abschnitt hervorgehoben */
  private outlineOpen = localStorage.getItem('matperfekt.gliederung') !== '0';
  private renderOutline() {
    const o = paperOutline;
    if (!o.file) return nothing;
    const toggle = () => { this.outlineOpen = !this.outlineOpen; localStorage.setItem('matperfekt.gliederung', this.outlineOpen ? '1' : '0'); this.requestUpdate(); };
    return html`<div class="pe-outline">
      <button class="pe-outline-head" title="Gliederung von ${o.file} ein- oder ausklappen" @click=${toggle}>${this.outlineOpen ? '▾' : '▸'} Gliederung</button>
      ${this.outlineOpen ? html`<ul class="pe-outline-list">${o.items.length ? o.items.map((it, i) => html`<li class="pe-ol-${Math.min(4, it.level)} ${i === o.current ? 'current' : ''}"
          title=${`${it.title}${it.label ? ` (${it.label})` : ''}: Klick springt in der aktiven Ansicht hin`} @click=${() => o.open(i)}>${it.title}</li>`)
        : html`<li class="hint">Keine Abschnitte</li>`}</ul>` : nothing}
    </div>`;
  }
}
