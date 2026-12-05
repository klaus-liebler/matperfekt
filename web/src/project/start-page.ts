// Steht in der Mitte, solange kein Dokument offen ist: erst einen Ordner öffnen, dann Dateien.
import { LitElement, html } from 'lit';
import { customElement } from 'lit/decorators.js';
import { EXAMPLES, KIND_LABEL, createFile, guarded } from './editors';
import type { FileKind } from './files';
import { project } from './project';

/** Schaltflächen zum Öffnen eines Ordners, auch im Projekt-Explorer. */
export const folderButtons = () => html`
  <button class="sp-main" @click=${() => void guarded('Ordner öffnen', () => project.openFolder())}>Ordner öffnen</button>
  ${project.recent.slice(0, 5).map((r, i) => html`<button class="sp-recent" @click=${() => void guarded('Ordner öffnen', () => project.reopen(r))}>${i ? '' : 'Zuletzt: '}„${r.handle.name}“ wieder öffnen</button>`)}`;

@customElement('start-page')
export class StartPage extends LitElement {
  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); project.subscribe(() => this.requestUpdate()); }

  render() {
    if (!project.ready) return html`<div><h2>Ordner öffnen</h2><p>MatPerfekt speichert Modelle, Skripte und C#-Blöcke als Dateien in einem Ordner auf deinem Rechner.</p>${folderButtons()}</div>`;
    const kinds = Object.keys(KIND_LABEL) as FileKind[];
    return html`<div><h2>Keine Datei geöffnet</h2>
      <p>Links im Projekt eine Datei doppelklicken oder eine neue anlegen.</p>
      ${kinds.map(k => html`<button class="sp-main" @click=${() => void guarded('Datei anlegen', () => createFile(k))}>Neu: ${KIND_LABEL[k]}</button>`)}
      ${kinds.flatMap(k => EXAMPLES[k].map(x => html`<button class="sp-recent" @click=${() => void guarded('Beispiel anlegen', () => createFile(k, x.text(), x.name))}>Beispiel „${x.name}“ anlegen (${KIND_LABEL[k]})</button>`))}</div>`;
  }
}
