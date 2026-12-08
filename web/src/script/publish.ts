// "Publish": Bericht als eigenständige HTML-Datei, gebaut wie das Live-Skript (Text, Code, Ausgabe, Diagramme je Abschnitt).
import type { Figure } from './host';
import { cellsHtml, LIVE_CSS, type LiveCell } from './live';

const GENERATOR = '<meta name="generator" content="MatPerfekt">';
export const isReport = (html: string) => html.includes(GENERATOR);
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** fig: Diagramm als SVG (figureSvg); die Datei braucht nichts von außen und lässt sich als PDF drucken */
export function report(r: { title: string; cells: LiveCell[]; date: string; fig: (f: Figure) => string; code?: (src: string) => string }): string {
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8">${GENERATOR}<title>${esc(r.title)}</title>
<style>
body { font: 15px/1.5 system-ui, sans-serif; max-width: 900px; margin: 32px auto; padding: 0 16px; color: #1e293b; }
footer { color: #64748b; font-size: 12px; }${LIVE_CSS}</style></head><body>
<h1>${esc(r.title)}</h1>
${cellsHtml(r.cells, r.fig, r.code)}
<footer>Erstellt mit MatPerfekt, ${esc(r.date)}</footer>
</body></html>
`;
}
