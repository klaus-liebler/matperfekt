// Bilder, die das Paper mit \input{datei} einbindet (meist TikZ, mit oder ohne eigene figure-Umgebung): „Bearbeiten“ zeigt dafür
// ein Vorschaubild. TikZ zeichnet MatPerfekt nicht selbst; genommen wird das Bild, das die Datei einbindet, oder ein PDF/PNG/JPG
// gleichen Namens im Ordner des Papers (docs/latex-editor.md, „Eingebundene Bilder“).
import { groupEnd } from './latex-io';

export interface InputFigure { caption: string; label: string; /** Bild, das die Datei selbst einbindet (ohne TikZ) */ image: string; width: string; }

/** Kommentare durch Leerzeichen ersetzen (gleiche Länge) */
export const uncomment = (s: string) => s.replace(/(^|[^\\])%[^\n]*/g, (m, a: string) => a + ' '.repeat(m.length - a.length));

/** Dateien, die ein LaTeX-Block mit \input{…} einbindet (ohne auskommentierte) */
export const inputsOf = (tex: string): string[] => [...uncomment(tex).matchAll(/\\input\s*\{([^{}]+)\}/g)].map(m => m[1].trim());
/** Besteht der Block nur aus \input-Zeilen (und Kommentaren)? */
export const onlyInputs = (tex: string) => !uncomment(tex).replace(/\\input\s*\{[^{}]+\}/g, '').trim();

/** Unterschrift und Label aus einem Text mit figure-Umgebung */
export function captionOf(tex: string): { caption: string; label: string } {
  const t = uncomment(tex), m = /\\caption\s*(?:\[[^\]]*\]\s*)?\{/.exec(t);
  let caption = '';
  if (m) { const open = m.index + m[0].length - 1, e = groupEnd(tex, open); if (e > 0) caption = tex.slice(open + 1, e - 1).trim(); }
  return { caption, label: /\\label\{([^{}]*)\}/.exec(t)?.[1] ?? '' };
}

/** Inhalt einer eingebundenen .tex → Angaben zum Bild; undefined, wenn sie kein Bild enthält (Tabelle, Werte, Text) */
export function readInputFigure(tex: string): InputFigure | undefined {
  const t = uncomment(tex), tikz = /\\begin\{(tikzpicture|circuitikz|axis|pgfpicture)\}|\\tikz\b/.test(t);
  const g = /\\includegraphics\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/.exec(t);
  if (!tikz && !g && !/\\begin\{figure\*?\}/.test(t)) return undefined;
  return { ...captionOf(tex), image: !tikz && g ? g[2].trim() : '', width: !tikz && g ? /(?:^|,)\s*width\s*=\s*([^,]+)/.exec(g[1] ?? '')?.[1].trim() ?? '' : '' };
}

/** Pfad der eingebundenen Datei unter den Dateien des Papers (wie TeX: zuerst mit .tex) */
export const inputPath = (name: string, files: string[]): string | undefined => {
  const n = name.replace(/^\.\//, '');
  return [`${n}.tex`, n].find(f => files.includes(f));
};

/** Vorschaubild gleichen Namens: neben der Datei, dann in bilder/, dann irgendwo im Paper; PDF vor PNG vor JPG */
export function previewFile(texFile: string, files: string[]): string | undefined {
  const dir = texFile.slice(0, texFile.lastIndexOf('/') + 1), stem = texFile.slice(dir.length).replace(/\.tex$/, '');
  const hits = files.filter(f => /\.(pdf|png|jpe?g)$/i.test(f) && f.slice(f.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '') === stem);
  const rank = (f: string) => {
    const d = f.slice(0, f.lastIndexOf('/') + 1);
    return (d === dir ? 0 : d === `${dir}bilder/` || d === 'bilder/' ? 10 : 20) + ['pdf', 'png', 'jpg', 'jpeg'].indexOf(f.split('.').pop()!.toLowerCase());
  };
  return hits.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0];
}
