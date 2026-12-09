// Steht in der Mitte, solange kein Dokument offen ist: erst einen Ordner öffnen, dann Dateien.
import { LitElement, html } from 'lit';
import { customElement } from 'lit/decorators.js';
import { EXAMPLES, KIND_LABEL, createFile, guarded } from './editors';
import type { FileKind } from './files';
import { project } from './project';

/** Schaltflächen zum Öffnen eines Ordners, auch im Projekt-Explorer. */
export const folderButtons = () => project.canOpenFolder ? html`
  <button class="sp-main" @click=${() => void guarded('Ordner öffnen', () => project.openFolder())}>Ordner öffnen</button>
  ${project.recent.slice(0, 5).map((r, i) => html`<button class="sp-recent" @click=${() => void guarded('Ordner öffnen', () => project.reopen(r))}>${i ? '' : 'Zuletzt: '}„${r.handle.name}“ wieder öffnen</button>`)}`
  // ohne Ordnerzugriff (Firefox, Safari): Arbeitsordner im Browser-Speicher
  : html`
  <button class="sp-main sp-new-work" @click=${() => void guarded('Arbeitsordner anlegen', () => project.newWorkFolder())}>Neuer Arbeitsordner</button>
  <button class="sp-main sp-import" title="Einen Ordner vom Rechner in den Browser-Speicher kopieren (der Ordner selbst bleibt unverändert)" @click=${() => void guarded('Ordner importieren', () => project.pickImportFolder())}>Ordner vom Rechner importieren</button>
  ${project.workFolders.slice(0, 8).map(n => html`<button class="sp-recent sp-work" data-work=${n} @click=${() => void guarded('Arbeitsordner öffnen', () => project.openWorkFolder(n))}>„${n}“ öffnen</button>`)}
  <p class="hint">Dieser Browser kann keine Ordner auf dem Rechner öffnen: Die Arbeitsordner liegen im Browser-Speicher. Regelmäßig als ZIP sichern; mit Chrome oder Edge arbeitest du direkt in einem Ordner.</p>`;

@customElement('start-page')
export class StartPage extends LitElement {
  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); project.subscribe(() => this.requestUpdate()); }

  render() {
    if (!project.ready) return html`<div><h2>${project.canOpenFolder ? 'Ordner öffnen' : 'Arbeitsordner öffnen'}</h2><p>MatPerfekt speichert Modelle, Skripte und C#-Blöcke als Dateien in einem Ordner${project.canOpenFolder ? ' auf deinem Rechner' : ' (hier im Browser-Speicher)'}.</p>${folderButtons()}</div>`;
    const kinds = Object.keys(KIND_LABEL) as FileKind[];
    return html`<div><h2>Keine Datei geöffnet</h2>
      <p>Links im Projekt eine Datei doppelklicken oder eine neue anlegen.</p>
      ${kinds.map(k => html`<button class="sp-main" @click=${() => void guarded('Datei anlegen', () => createFile(k))}>Neu: ${KIND_LABEL[k]}</button>`)}
      ${kinds.flatMap(k => EXAMPLES[k].map(x => html`<button class="sp-recent" @click=${() => void guarded('Beispiel anlegen', () => createFile(k, x.text(), x.name))}>Beispiel „${x.name}“ anlegen (${KIND_LABEL[k]})</button>`))}</div>`;
  }
}
