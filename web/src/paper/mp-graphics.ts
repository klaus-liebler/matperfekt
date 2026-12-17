// MatPerfekt-Grafiken im Paper (LaTeX-Editor, Stufe E1): Diagramme aus Skripten (Figure), Blockschaltbilder (.mpm.json)
// und Schaltpläne (.mpsch) als PDF-Vektorgrafik in bilder/, verknüpft in paper.mppaper.json („graphics“). „Aktualisieren“
// erzeugt jede verknüpfte Grafik neu aus ihrer Quelle (Skript läuft noch einmal, Modell und Schaltplan werden neu
// gezeichnet). Schrift: Helvetica (PDF-Standardschrift, Maße wie Arial im Browser), nichts eingebettet.
import { DiagramEditor } from '../ui/diagram';
import { svgToPdf } from '../ui/svg-to-pdf';
import { figurePdf } from '../ui/figure-render';
import { SchematicEditor } from '../schematic/editor';
import { parseSchematic } from '../schematic/model';
import { parse as parseModel } from '../model-io';
import { project } from '../project/project';
import { scripts } from '../script/engine';
import type { Figure } from '../script/host';
import '../experiment/experiment.css';
import '../workspaces/schematic-app.css';

/** Woher eine Grafik kommt; Pfade relativ zum Projektordner */
export type GraphicSource =
  | { kind: 'figure'; script: string; figure: number; width: number; height: number }
  | { kind: 'model'; file: string }
  | { kind: 'schematic'; file: string };
/** file: Pfad der PDF-Datei relativ zum Ordner des Papers (wie in \includegraphics) */
export interface GraphicLink { file: string; source: GraphicSource }

/** Breite einer Figure für das Paper: bei \includegraphics[width=0.8\textwidth] etwa in Originalgröße (Schrift ≈ 8 pt) */
export const FIGURE_SIZE = { width: 560, height: 300 };

/** Unsichtbarer Platz im Dokument (Stile aus CSS brauchen ein eingehängtes Element; display: none ginge nicht) */
function offscreen<T>(cls: string, w: number, h: number, fn: (svg: SVGSVGElement, host: HTMLDivElement) => T): T {
  const host = document.createElement('div');
  host.className = cls;
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, { position: 'fixed', left: '-100000px', top: '0', width: `${w}px`, height: `${h}px`, opacity: '0', pointerEvents: 'none' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', width: `${w}px`, height: `${h}px` });
  host.append(svg);
  document.body.append(host);
  try { return fn(svg, host); } finally { host.remove(); }
}

/** Blockschaltbild als PDF (Darstellung wie im Versuchsfenster: ohne Griffe, Werte und Markierung) */
export function modelPdf(text: string): Uint8Array {
  const { model } = parseModel(text);
  return offscreen('exp-model', 6000, 4000, svg => {
    const ed = new DiagramEditor(svg, structuredClone(model)), b = ed.extentBox;
    if (!b) throw new Error('Das Modell ist leer');
    const pad = 12, g = svg.querySelector(':scope > g');
    g?.setAttribute('transform', `translate(${pad - b.x0},${pad - b.y0})`);
    return svgToPdf(svg, { x: 0, y: 0, w: Math.ceil(b.x1 - b.x0 + 2 * pad), h: Math.ceil(b.y1 - b.y0 + 2 * pad) });
  });
}

/** Schaltplan als PDF (ganzes Blatt wie beim SVG-Export) */
export function schematicPdf(text: string): Uint8Array {
  const s = parseSchematic(text);
  const markup = offscreen('sch-export', 4000, 3000, svg => {
    const noop = () => {};
    const ed = new SchematicEditor(svg, s, { onChange: noop, onSelect: noop, onEdit: noop, onProbe: noop, onHover: noop, onMode: noop });
    return ed.svgText();
  });
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(markup), w = Number(vb?.[1] ?? 400), h = Number(vb?.[2] ?? 300);
  return offscreen('sch-export', w, h, (svg, host) => {
    host.innerHTML = markup;
    const out = host.querySelector('svg') as SVGSVGElement;
    Object.assign(out.style, { position: 'absolute', left: '0', top: '0', width: `${w}px`, height: `${h}px` });
    svg.remove();
    return svgToPdf(out, { x: 0, y: 0, w, h });
  });
}

/** Skript ausführen und seine Figures liefern (wie „Ausführen“; Ausgabe im Befehlsfenster) */
export async function runForFigures(script: string): Promise<Figure[]> {
  const source = await project.read(script);
  const r = await scripts.run('script', source, true, script);
  if (!r) throw new Error('Es läuft schon ein Skript. Bitte warten oder abbrechen.');
  if (!r.success) throw new Error(`${script}: ${r.error ?? 'Fehler beim Übersetzen oder Ausführen'}${r.errorLine >= 0 ? ` (Zeile ${r.errorLine + 1})` : ''}`);
  return scripts.figures;
}

/** PDF einer Figure aus einem Skriptlauf */
export function figureToPdf(figures: Figure[], src: Extract<GraphicSource, { kind: 'figure' }>): Uint8Array {
  const f = figures[src.figure];
  if (!f || !f.axes.length) throw new Error(`${src.script}: Figure ${src.figure + 1} gibt es nach dem Lauf nicht (${figures.length} Figures)`);
  return figurePdf(f, src.width, src.height);
}

/** Grafik neu erzeugen; figures: schon gelaufene Skripte (ein Lauf je Skript, auch bei mehreren Figures) */
export async function renderGraphic(src: GraphicSource, runs = new Map<string, Figure[]>()): Promise<Uint8Array> {
  if (src.kind === 'model') return modelPdf(await project.read(src.file));
  if (src.kind === 'schematic') return schematicPdf(await project.read(src.file));
  let figures = runs.get(src.script);
  if (!figures) { figures = await runForFigures(src.script); runs.set(src.script, figures); }
  return figureToPdf(figures, src);
}

/** Kurzer Name für die Datei in bilder/ */
export const graphicName = (src: GraphicSource) => {
  const stem = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.(mpm\.json|mpsch|cs)$/i, '');
  const base = src.kind === 'figure' ? `${stem(src.script)}-fig${src.figure + 1}` : stem(src.file);
  return base.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'grafik';
};

/** Beschreibung für Listen und Hinweise */
export const graphicLabel = (src: GraphicSource) =>
  src.kind === 'figure' ? `Figure ${src.figure + 1} aus ${src.script}` : src.kind === 'model' ? `Blockschaltbild ${src.file}` : `Schaltplan ${src.file}`;
