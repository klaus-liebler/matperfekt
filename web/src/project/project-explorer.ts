// Projekt-Explorer: Baum aller Projektdateien links neben den Arbeitsbereichen.
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { icon, type IconName } from '@klaus-liebler/ui-shell/shell/icons.ts';
import { choiceDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { exampleModel } from '../model-store';
import { serialize } from '../model-io';
import { sampleCs } from '../sample.cs';
import { KIND_LABEL, createFile, deleteFile, guarded, openFiles, openProjectFile, renameFile } from './editors';
import { fileName, kindOf, type FileKind } from './files';
import { project } from './project';
import './project-explorer.css';

interface Folder { folders: Map<string, Folder>; files: string[] }
const ICON: Record<FileKind, IconName> = { model: 'simulator', script: 'terminal', blocks: 'build' };
const COLLAPSED = 'matperfekt.explorerCollapsed';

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
  private unsubscribe?: () => void;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.unsubscribe = project.subscribe(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); }

  private toggle() {
    this.collapsed = !this.collapsed;
    localStorage.setItem(COLLAPSED, this.collapsed ? '1' : '0');
  }

  private async add() {
    const kind = await choiceDialog({ title: 'Neue Datei', choices: (Object.keys(KIND_LABEL) as FileKind[]).map(k => ({ id: k, label: KIND_LABEL[k] })) }) as FileKind | null;
    if (!kind) return;
    const text = { model: serialize({ name: 'Neu', model: { ...exampleModel(), blocks: [], lines: [] }, csharp: '' }), script: '', blocks: sampleCs }[kind];
    await guarded('Datei anlegen', () => createFile(kind, text));
  }

  private onKey(e: KeyboardEvent, f: string) {
    const act = { Enter: () => openProjectFile(f), F2: () => renameFile(f), Delete: () => deleteFile(f) }[e.key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation(); // sonst löscht Entf auch den markierten Block im Diagramm
    void guarded(f, act);
  }

  private renderFile(f: string): TemplateResult {
    const open = openFiles().find(o => o.file === f);
    return html`<div class="pe-file ${f === this.selected ? 'sel' : ''} ${open ? 'open' : ''}" role="treeitem" tabindex="0" title=${f} data-file=${f}
      @click=${() => (this.selected = f)} @dblclick=${() => void guarded(f, () => openProjectFile(f))} @keydown=${(e: KeyboardEvent) => this.onKey(e, f)}>
      ${icon(ICON[kindOf(f)!], 16)}<span class="pe-name">${fileName(f)}${open?.dirty ? ' *' : ''}</span>
      <button title="Umbenennen (F2)" @click=${() => void guarded(f, () => renameFile(f))} @dblclick=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}>✎</button>
      <button title="Löschen (Entf)" @click=${() => void guarded(f, () => deleteFile(f))} @dblclick=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}>✕</button>
    </div>`;
  }

  private renderFolder(d: Folder): TemplateResult {
    return html`${[...d.folders].map(([name, sub]) => html`<details open><summary>${name}</summary>${this.renderFolder(sub)}</details>`)}
      ${d.files.map(f => this.renderFile(f))}`;
  }

  render() {
    this.classList.toggle('collapsed', this.collapsed);
    if (this.collapsed) return html`<button class="pe-strip" title="Projekt-Explorer einblenden" @click=${() => this.toggle()}>▸ Projekt</button>`;
    const pending = project.pendingFolder;
    return html`
      <div class="pe-head"><b>Projekt</b><button title="Projekt-Explorer ausblenden" @click=${() => this.toggle()}>◂</button></div>
      <div class="pe-tools">
        <button title="Neue Datei" ?disabled=${!project.ready} @click=${() => void this.add()}>${icon('add', 18)}</button>
        <button title=${project.canOpenFolder ? 'Lokalen Ordner öffnen' : 'Lokale Ordner gehen nur in Chrome und Edge'} ?disabled=${!project.canOpenFolder}
          @click=${() => void guarded('Ordner öffnen', () => project.openFolder())}>${icon('open', 18)}</button>
        <button title="Browser-Speicher benutzen" ?disabled=${project.kind === 'browser' && !pending} @click=${() => void guarded('Browser-Speicher', () => project.useBrowser())}>${icon('memory', 18)}</button>
        <button title="Aktualisieren" ?disabled=${!project.ready} @click=${() => void guarded('Aktualisieren', () => project.refresh())}>${icon('refresh', 18)}</button>
      </div>
      <div class="pe-root" title=${project.kind === 'folder' ? 'Lokaler Ordner' : 'Dateien liegen in diesem Browser'}>${project.name}</div>
      ${pending ? html`<button class="pe-pending" @click=${() => void guarded('Ordner öffnen', () => project.reopenFolder())}>Ordner „${pending.name}“ wieder öffnen</button>` : nothing}
      <div class="pe-tree" role="tree">${this.renderFolder(buildTree(project.files))}
        ${project.files.length ? nothing : html`<p class="hint">Noch keine Dateien. Strg+S speichert das offene Dokument hierher.</p>`}
        ${project.truncated ? html`<p class="hint">Sehr großer Ordner: nicht alle Dateien werden angezeigt.</p>` : nothing}
      </div>`;
  }
}
