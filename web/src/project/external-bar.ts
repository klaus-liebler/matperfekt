// Leiste für Dateien, die andere Programme geändert haben (watch.ts): unten rechts über der Statusleiste.
// - Konflikt (Datei von außen geändert, im Tab ungespeicherte Änderungen): Neu laden · Meine Fassung behalten · Vergleichen
// - kurzer Hinweis nach automatischem Neuladen: „Von außen geändert – neu geladen“
// Vergleichen zeigt Datei (links) und eigene Fassung (rechts) im Monaco-Diff.
import { LitElement, css, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { loadMonaco } from '../editor/monaco';
import { documents } from './documents';
import { fileName } from './files';
import { watcher, type Conflict } from './watch';

const LANG: Record<string, string> = { model: 'json', schematic: 'json', plotstyle: 'json', can: 'json', script: 'csharp', blocks: 'csharp', circuit: 'spice', paper: 'latex' };

@customElement('external-bar')
export class ExternalBar extends LitElement {
  @state() private notice?: string;
  @state() private tick = 0;
  private noticeTimer?: ReturnType<typeof setTimeout>;

  static styles = css`
    :host { position: fixed; right: 16px; bottom: 36px; z-index: 50; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; font: 13px system-ui, sans-serif; }
    .bar { background: #fff8e1; border: 1px solid #e0b252; border-radius: 6px; box-shadow: 0 2px 8px rgba(0,0,0,.18); padding: 8px 10px; max-width: 560px; display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
    .bar b { font-weight: 600; }
    .note { background: #e8f4ea; border: 1px solid #8cc49a; border-radius: 6px; padding: 6px 10px; box-shadow: 0 2px 6px rgba(0,0,0,.12); }
    button { font: inherit; padding: 3px 10px; border: 1px solid #b9b9b9; border-radius: 4px; background: #fff; cursor: pointer; }
    button.primary { background: #1f6feb; border-color: #1f6feb; color: #fff; }
    button:hover { filter: brightness(.96); }
  `;

  connectedCallback() {
    super.connectedCallback();
    watcher.on(e => {
      if (e.type === 'reloaded' && e.doc === documents.front) this.show(`„${fileName(e.path)}“ von außen geändert – neu geladen`);
      if (e.type === 'deferred' && e.doc === documents.front) this.show(`„${e.doc.title}“ von außen geändert – neu laden nach Ende des Laufs (${e.why})`);
      this.tick++;
    });
  }

  private show(text: string) {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = undefined), 4000);
  }

  /** Nach Tabwechsel neu zeichnen (app.ts ruft das bei project.changed) */
  refresh() { this.tick++; }

  render() {
    void this.tick;
    const cs = [...watcher.conflicts.values()];
    // Konflikte des sichtbaren Dokuments zuerst
    cs.sort((a, b) => Number(b.doc === documents.front) - Number(a.doc === documents.front));
    return html`${cs.map(c => html`<div class="bar" role="alert" data-path=${c.path}>
        <span>Datei wurde außerhalb geändert: <b>${fileName(c.path)}</b>${c.doc === documents.front ? nothing : html` (Tab „${c.doc.title}“)`}</span>
        <button class="primary" @click=${() => this.reload(c)}>Neu laden</button>
        <button @click=${() => watcher.resolve(c.path, 'keep')}>Meine Fassung behalten</button>
        <button @click=${() => void this.compare(c)}>Vergleichen</button>
      </div>`)}
      ${this.notice ? html`<div class="note" role="status">${this.notice}</div>` : nothing}`;
  }

  private reload(c: Conflict) {
    if (c.doc !== documents.front) documents.activate(c.doc);
    watcher.resolve(c.path, 'reload');
  }

  /** Monaco-Diff: links die Datei, rechts die eigene Fassung */
  private async compare(c: Conflict) {
    const monaco = await loadMonaco();
    const dlg = document.createElement('dialog');
    dlg.className = 'mp-diff-dialog';
    dlg.style.cssText = 'width:min(1200px,92vw);height:min(800px,86vh);padding:0;border:1px solid #999;border-radius:8px;display:flex;flex-direction:column';
    dlg.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid #ddd;font:13px system-ui">
      <span><b>${fileName(c.path).replace(/[<&]/g, ch => (ch === '<' ? '&lt;' : '&amp;'))}</b>: links die Datei (von außen geändert), rechts deine ungespeicherte Fassung</span>
      <span style="display:flex;gap:6px"><button data-a="reload">Neu laden</button><button data-a="keep">Meine Fassung behalten</button><button data-a="close">Schließen</button></span></div>
      <div class="mp-diff" style="flex:1;min-height:0"></div>`;
    document.body.append(dlg);
    const lang = c.side ? 'bibtex' : LANG[c.doc.kind] ?? 'plaintext';
    const original = monaco.editor.createModel(c.disk, lang), modified = monaco.editor.createModel(c.mine(), lang);
    const diff = monaco.editor.createDiffEditor(dlg.querySelector('.mp-diff') as HTMLElement, { readOnly: true, originalEditable: false, automaticLayout: true, renderSideBySide: true, minimap: { enabled: false } });
    diff.setModel({ original, modified });
    const done = () => { diff.dispose(); original.dispose(); modified.dispose(); dlg.close(); dlg.remove(); };
    dlg.addEventListener('click', e => {
      const a = (e.target as HTMLElement).closest('button')?.dataset.a;
      if (!a) return;
      if (a === 'reload') this.reload(c);
      if (a === 'keep') watcher.resolve(c.path, 'keep');
      done();
    });
    dlg.addEventListener('cancel', done);
    dlg.showModal();
  }
}
