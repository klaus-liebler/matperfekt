// "Publish": Bericht als eigenständige HTML-Datei mit Skript, Ausgabe und Diagrammen.
import { sectionsOf } from './sections';

const GENERATOR = '<meta name="generator" content="MatPerfekt">';
export const isReport = (html: string) => html.includes(GENERATOR);
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** figures: fertiges HTML je Diagrammfenster */
export function report(r: { title: string; source: string; output: string; figures: string[]; date: string }): string {
  const lines = r.source.split(/\r?\n/);
  const code = sectionsOf(lines).map(s => {
    const heading = /^\s*\/\/\s?%%\s*(.*)$/.exec(lines[s.start - 1])?.[1];
    const body = lines.slice(heading === undefined ? s.start - 1 : s.start, s.end).join('\n').trim();
    return `${heading ? `<h2>${esc(heading)}</h2>\n` : ''}${body ? `<pre class="code">${esc(body)}</pre>\n` : ''}`;
  }).join('');
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8">${GENERATOR}<title>${esc(r.title)}</title>
<style>
body { font: 15px/1.5 system-ui, sans-serif; max-width: 900px; margin: 32px auto; padding: 0 16px; color: #1e293b; }
pre { padding: 10px 14px; overflow: auto; font: 13px/1.5 ui-monospace, Consolas, monospace; border: 1px solid #e2e8f0; border-radius: 6px; }
.code { background: #f8fafc; }
figure { margin: 20px 0; } figcaption { font-weight: 600; } figure > div { display: grid; gap: 4px; justify-content: start; } img { max-width: 100%; height: auto; }
footer { color: #64748b; font-size: 12px; }
</style></head><body>
<h1>${esc(r.title)}</h1>
${code}${r.output ? `<h2>Ausgabe</h2>\n<pre>${esc(r.output)}</pre>\n` : ''}${r.figures.length ? `<h2>Diagramme</h2>\n${r.figures.join('\n')}\n` : ''}<footer>Erstellt mit MatPerfekt, ${esc(r.date)}</footer>
</body></html>
`;
}

/** Wandelt die gezeichneten Diagramme in Bilder um. */
export function figuresAsHtml(root: Element): string[] {
  return [...root.querySelectorAll<HTMLElement>('.sa-fig')].map(f => {
    const title = f.querySelector('h4')?.textContent ?? '', shift = title ? 1 : 0; // die Überschrift belegt die erste Rasterzeile
    const cells = [...f.querySelectorAll('canvas')].map(c => {
      const row = parseInt(c.style.gridRowStart) - shift;
      return `<img alt="" width="${c.clientWidth}" style="grid-row: ${row} / ${c.style.gridRowEnd}; grid-column: ${c.style.gridColumnStart} / ${c.style.gridColumnEnd}" src="${c.toDataURL('image/png')}">`;
    });
    return `<figure>${title ? `<figcaption>${esc(title)}</figcaption>` : ''}<div>${cells.join('')}</div></figure>`;
  });
}
