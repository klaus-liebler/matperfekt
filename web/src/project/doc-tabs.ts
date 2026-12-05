// Tab-Leiste: alle geöffneten Modelle, Skripte und C#-Blöcke, dazu das Gerät.
import { LitElement, html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { icon } from '@klaus-liebler/ui-shell/shell/icons.ts';
import { documents, type Doc } from './documents';
import { KIND_LABEL, close, guarded, newFile } from './editors';
import { KIND_ICON } from './project-explorer';
import { project } from './project';

@customElement('doc-tabs')
export class DocTabs extends LitElement {
  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); project.subscribe(() => this.requestUpdate()); }
  private close(d: Doc) { void guarded('Schließen', () => close(d)); }

  render() {
    return html`${documents.list.map(d => {
      const active = documents.front === d, show = () => documents.activate(d);
      return html`<div class="dt ${active ? 'active' : ''}" role="tab" tabindex="0" aria-selected=${active} title=${d.kind === 'device' ? 'Monitor & Tune' : `${KIND_LABEL[d.kind]}: ${d.file ? `${project.name}/${d.file}` : `${d.name} (noch nicht gespeichert)`}`}
        @click=${show} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) show(); }}
        @auxclick=${(e: MouseEvent) => { if (e.button === 1) this.close(d); }} @mousedown=${(e: MouseEvent) => { if (e.button === 1) e.preventDefault(); }}>
        ${icon(KIND_ICON[d.kind], 16)}<span>${d.title}${d.dirty ? ' *' : ''}</span>
        <button title="Schließen" @click=${(e: Event) => { e.stopPropagation(); this.close(d); }}>✕</button></div>`;
    })}${project.ready ? html`<button class="dt-new" title="Neue Datei" @click=${() => void guarded('Datei anlegen', newFile)}>+</button>` : nothing}`;
  }
}
