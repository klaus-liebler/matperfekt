// Leiste für Dateien, die andere Programme geändert haben (watch.ts): unten rechts über der Statusleiste.
// - Konflikt (Datei von außen geändert, im Tab ungespeicherte Änderungen): Neu laden · Meine Fassung behalten · Vergleichen
// - kurzer Hinweis nach automatischem Neuladen: „Von außen geändert – neu geladen“
// Vergleichen öffnet den Vergleich im Arbeitsbereich (compare-view.ts); so lange fehlt dessen Konflikt in der Leiste.
import { LitElement, css, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { documents } from './documents';
import type { CompareView } from './compare-view';
import { fileName } from './files';
import { watcher, type Conflict } from './watch';

@customElement('external-bar')
export class ExternalBar extends LitElement {
  /** Vergleichsansicht im Arbeitsbereich (app.ts) */
  compareView?: CompareView;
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
    const cs = [...watcher.conflicts.values()].filter(c => !this.compareView?.comparing(c.path));
    // Konflikte des sichtbaren Dokuments zuerst
    cs.sort((a, b) => Number(b.doc === documents.front) - Number(a.doc === documents.front));
    return html`${cs.map(c => html`<div class="bar" role="alert" data-path=${c.path}>
        <span>Datei wurde außerhalb geändert: <b>${fileName(c.path)}</b>${c.doc === documents.front ? nothing : html` (Tab „${c.doc.title}“)`}</span>
        <button class="primary" @click=${() => this.reload(c)}>Neu laden</button>
        <button @click=${() => watcher.resolve(c.path, 'keep')}>Meine Fassung behalten</button>
        <button @click=${() => void this.compareView?.open(c)}>Vergleichen</button>
      </div>`)}
      ${this.notice ? html`<div class="note" role="status">${this.notice}</div>` : nothing}`;
  }

  private reload(c: Conflict) {
    if (c.doc !== documents.front) documents.activate(c.doc);
    watcher.resolve(c.path, 'reload');
  }
}
