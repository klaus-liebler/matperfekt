// Dialog „Plot-Stil wählen“ für Scope und Skript-Diagramme: alle *.mpstyle.json im Projekt (auch in Unterordnern) mit
// Suche und Vorschau. Ein Klick wirkt sofort im Plotfenster; „Abbrechen“ stellt den vorigen Stil wieder her.
import { html, nothing, render } from 'lit';
import { drawPlot } from './scope';
import { previewSeries, resolveStyle, type PlotStyle } from './plot-style';
import { loadStyle, styleFiles } from './style-store';

/** Gewählter Stil: Pfad im Projekt; null: ohne Stil (Standard) */
export type StyleChoice = { path: string; style: PlotStyle } | null;

/**
 * Öffnet den Dialog im Dokument owner (auch im abgedockten Fenster). current: bisher gewählter Pfad.
 * apply wird bei jeder Auswahl aufgerufen (wirkt sofort). Ergebnis: die Wahl, oder undefined bei „Abbrechen“.
 */
export function chooseStyle(owner: Document, current: string | undefined, apply: (c: StyleChoice) => void, dark = false): Promise<StyleChoice | undefined> {
  const files = styleFiles(), dialog = owner.createElement('dialog');
  dialog.className = 'style-dialog';
  owner.body.append(dialog);
  let query = '', picked: string | undefined = current, error = '', style: PlotStyle | undefined, choice: StyleChoice = null;
  const initial = current;
  return new Promise(resolve => {
    const close = (result: StyleChoice | undefined) => { dialog.close(); dialog.remove(); resolve(result); };
    const preview = () => {
      const c = dialog.querySelector<HTMLCanvasElement>('canvas');
      if (!c) return;
      const t = resolveStyle(style ?? null, dark);
      c.style.background = t.background ?? (t.dark ? '#11151c' : '#ffffff');
      drawPlot(c, previewSeries(), { title: style?.name ?? 'Standard', xlabel: 'Zeit t in s', ylabel: 'y', dark, style: style ?? null });
    };
    const pick = async (path: string | undefined) => {
      picked = path; error = '';
      try {
        style = path ? await loadStyle(path) : undefined;
        choice = path && style ? { path, style } : null;
        apply(choice);
      } catch (e) { error = (e as Error).message; style = undefined; }
      draw();
    };
    // Abbrechen stellt den vorigen Stil her
    const restore = async () => { try { apply(initial ? { path: initial, style: await loadStyle(initial) } : null); } catch { apply(null); } };
    const cancel = () => void restore().then(() => close(undefined));
    const shown = () => files.filter(f => !query || f.toLowerCase().includes(query.toLowerCase()));
    const draw = () => {
      const folder = (f: string) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '');
      render(html`<form method="dialog" @submit=${(e: Event) => { e.preventDefault(); close(choice); }}>
        <h3>Plot-Stil wählen</h3>
        <div class="sd-body">
          <div class="sd-list">
            <input type="search" placeholder="Suchen …" .value=${query} @input=${(e: Event) => { query = (e.target as HTMLInputElement).value; draw(); }}>
            <ul role="listbox">
              <li role="option" class=${picked ? '' : 'on'} aria-selected=${!picked} @click=${() => void pick(undefined)} @dblclick=${() => close(null)}>Standard <span class="sd-dir">(ohne Stil)</span></li>
              ${shown().map(f => html`<li role="option" data-path=${f} class=${picked === f ? 'on' : ''} aria-selected=${picked === f} title=${f}
                @click=${() => void pick(f)} @dblclick=${() => close(choice)}><span class="sd-dir">${folder(f)}</span>${f.slice(folder(f).length)}</li>`)}
            </ul>
            ${files.length ? nothing : html`<p class="hint">Im Projekt gibt es noch keinen Plot-Style (*.mpstyle.json). Anlegen mit „Neu → Plot-Style“ oder über die Beispiele im Ribbon.</p>`}
          </div>
          <div class="sd-preview"><canvas></canvas>${error ? html`<p class="sd-error">${error}</p>` : nothing}</div>
        </div>
        <footer>
          <button type="button" @click=${cancel}>Abbrechen</button>
          <button type="submit" class="primary" ?disabled=${!!error}>Übernehmen</button>
        </footer>
      </form>`, dialog);
      preview();
    };
    draw();
    dialog.addEventListener('cancel', e => { e.preventDefault(); cancel(); });
    dialog.showModal();
    void pick(current).then(() => { choice = current && style ? { path: current, style } : null; });
  });
}
