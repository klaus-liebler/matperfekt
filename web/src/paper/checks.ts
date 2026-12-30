// Prüfungen eines LaTeX-Dokuments vor dem Einreichen (Konzept B6) und Übernahme von Bildern (B5).
import { project } from '../project/project';
import { parseBib } from './bibtex';
import { inputPath, inputsOf } from './input-figure';
import type { PaperDoc } from './paper-doc';
import type { TexProblem } from './tex-log';
import { findTodos } from './todo';

/** Satzspiegelbreite in mm (AALE: 170 mm); für die Auflösung von Bildern */
const TEXTWIDTH_MM = 170;
/** Unter dieser Auflösung (dpi) gibt es einen Hinweis */
export const MIN_DPI = 200;

const lineAt = (s: string, i: number) => s.slice(0, i).split('\n').length;
/** Text ohne Kommentare (gleiche Länge, damit Zeilen stimmen) */
const uncomment = (s: string) => s.replace(/(^|[^\\])%[^\n]*/g, (m, a: string) => a + ' '.repeat(m.length - a.length));

/** Dateiname, der in LaTeX sicher ist: ohne Leerzeichen, Umlaute und Sonderzeichen */
export function safeName(name: string): string {
  const dot = name.lastIndexOf('.'), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const clean = base.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'bild';
  return ext ? `${clean}.${ext === 'jpeg' ? 'jpg' : ext}` : clean;
}

/** SVG als PNG (2400 px breit); Vektor-PDF aus SVG folgt mit E1 */
async function svgToPng(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = 2400, h = Math.round(w * (img.naturalHeight || 1) / (img.naturalWidth || 1));
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('PNG ließ sich nicht erzeugen'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

/** Bilder nach bilder/ im Ordner des Dokuments schreiben; Rückgabe: Pfade relativ zum Dokument */
export async function importImages(d: PaperDoc, files: File[]): Promise<{ paths: string[]; warnings: string[] }> {
  const paths: string[] = [], warnings: string[] = [], out: [string, Uint8Array][] = [];
  for (const f of files) {
    let name = safeName(f.name), data: Blob = f;
    if (!/\.(png|jpg|pdf|svg)$/.test(name)) { warnings.push(`${f.name}: nur PNG, JPG, PDF und SVG`); continue; }
    if (name.endsWith('.svg')) {
      try { data = await svgToPng(f); name = name.replace(/\.svg$/, '.png'); warnings.push(`${f.name}: als PNG übernommen (2400 px); für Vektorgrafik besser als PDF speichern`); }
      catch (e) { warnings.push(`${f.name}: ${(e as Error).message}`); continue; }
    }
    let rel = `bilder/${name}`;
    for (let n = 2; project.files.includes(d.folder + rel) || out.some(([p]) => p === d.folder + rel); n++) rel = `bilder/${name.replace(/(\.[^.]+)$/, `-${n}$1`)}`;
    out.push([d.folder + rel, new Uint8Array(await data.arrayBuffer())]);
    paths.push(rel);
  }
  if (out.length) await project.writeMany(out);
  return { paths, warnings };
}

/** Breite in Anteilen der Textbreite (0.8\textwidth → 0.8, 6cm → 6/17) */
export function widthFraction(w: string): number {
  const m = /^\s*([\d.]*)\s*\\(textwidth|linewidth|columnwidth)/.exec(w);
  if (m) return Number(m[1] || 1);
  const u = /^\s*([\d.]+)\s*(cm|mm|in|pt)/.exec(w);
  if (u) return Number(u[1]) * { cm: 10, mm: 1, in: 25.4, pt: 0.3515 }[u[2] as 'cm']! / TEXTWIDTH_MM;
  return 1;
}

async function pixelWidth(blob: Blob): Promise<number | undefined> {
  try { const b = await createImageBitmap(blob); const w = b.width; b.close(); return w; } catch { return undefined; }
}

/** Prüft den Text des Dokuments (nach dem letzten Übersetzen: auch die Seitenzahl) */
export async function checkPaper(d: PaperDoc): Promise<TexProblem[]> {
  const out: TexProblem[] = [], text = uncomment(d.text), file = d.file?.slice(d.folder.length), p = d.profile;
  const warn = (message: string, i?: number) => out.push({ severity: 'warning', message, file, line: i === undefined ? undefined : lineAt(text, i) });
  if (p && d.pages && d.pages > p.pageLimit) warn(`${d.pages} Seiten: erlaubt sind ${p.pageLimit} (${p.title})`);
  // Korrigierte Stildatei der Vorlage (Profil styFix): sichtbar halten, bis die Tagung sie behebt
  const sty = p?.styFix && d.folder + p.styFix.file;
  if (sty && project.files.includes(sty)) {
    const s = await project.read(sty);
    if (s.includes('MatPerfekt-Korrektur')) out.push({ severity: 'warning', message: `Hinweis: ${p!.styFix!.note}`, file: p!.styFix!.file });
    else if (s.replace(/\r\n/g, '\n').includes(p!.styFix!.find)) out.push({ severity: 'warning', message: `${p!.styFix!.file} ist unkorrigiert: Tabellen brechen mit „Extra }, or forgotten $“ ab. Vorlage neu laden (Reiter Dokument ▸ Vorlage laden) oder die Stelle wie in docs/latex-editor.md ändern.`, file: p!.styFix!.file });
  }
  const body = text.indexOf('\\begin{document}');
  if (p && body >= 0) {
    if (!/\\abstract\{\s*\S/.test(text)) warn('Zusammenfassung fehlt (\\abstract{…})');
    if (!/\\keywords\{\s*\S/.test(text)) warn('Stichwörter fehlen (\\keywords{…})');
  }
  // Kommentare (todonotes): offene vor dem Einreichen klären; die Einreichungs-ZIP lässt alle weg
  const todos = findTodos(d.text), open = todos.filter(t => !t.done);
  if (open.length) out.push({ severity: 'warning', message: `${open.length === 1 ? '1 offener Kommentar' : `${open.length} offene Kommentare`} (\\todo) – vor dem Einreichen erledigen; die Einreichung (ZIP) enthält keine Kommentare`, file, line: open[0].line });
  // Zitate gegen die Literatur
  const bib = d.bib ? parseBib(d.bib.text) : [], keys = new Set(bib.map(e => e.key)), cited = new Set<string>();
  const usesBib = /\\bibliography\{/.test(text);
  // Literatur von Hand (thebibliography, wie im Beispiel der AALE-Vorlage): Schlüssel aus \bibitem
  const items = new Set([...text.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g)].map(m => m[1]));
  for (const m of text.matchAll(/\\(?:no)?cite[a-zA-Z]*\*?(?:\[[^\]]*\]){0,2}\{([^}]*)\}/g)) {
    for (const k of m[1].split(',').map(x => x.trim()).filter(Boolean)) {
      cited.add(k);
      if (usesBib && k !== '*' && !keys.has(k)) warn(`Zitat „${k}“ steht nicht in der Literatur`, m.index);
      else if (!usesBib && k !== '*' && !items.has(k)) warn(items.size ? `Zitat „${k}“: kein \\bibitem dazu (das Dokument führt die Literatur von Hand)` : `Zitat „${k}“: das Dokument hat kein Literaturverzeichnis (\\bibliography{…})`, m.index);
    }
  }
  if (usesBib && !cited.has('*')) for (const e of bib) if (!cited.has(e.key)) warn(`Literatur „${e.key}“ wird nirgends zitiert (erscheint nicht im Verzeichnis)`);
  // Querverweise
  const labels = new Set([...text.matchAll(/\\label\{([^}]+)\}/g)].map(m => m[1]));
  // Labels in eingebundenen Dateien (\input{fig_…} mit eigener figure-Umgebung)
  const own = project.files.filter(f => f.startsWith(d.folder)).map(f => f.slice(d.folder.length));
  for (const f of new Set(inputsOf(text).map(n => inputPath(n, own)).filter(x => x !== undefined)))
    for (const m of uncomment(await project.read(d.folder + f)).matchAll(/\\label\{([^}]+)\}/g)) labels.add(m[1]);
  for (const m of text.matchAll(/\\(?:ref|eqref|autoref|pageref|cref|Cref)\{([^}]+)\}/g)) if (!labels.has(m[1])) warn(`Verweis auf „${m[1]}“: dieses Label gibt es nicht`, m.index);
  // Abbildungen
  for (const m of text.matchAll(/\\begin\{figure\*?\}([\s\S]*?)\\end\{figure\*?\}/g)) {
    if (!/\\caption(\[[^\]]*\])?\{\s*[^\s}]/.test(m[1])) warn('Bild ohne Unterschrift (\\caption)', m.index);
    if (!/\\label\{/.test(m[1])) warn('Bild ohne Label (kein Querverweis möglich)', m.index);
  }
  for (const m of text.matchAll(/\\includegraphics(?:\[([^\]]*)\])?\{([^}]+)\}/g)) {
    const name = m[2].trim(), cands = /\.[a-z]{3,4}$/i.test(name) ? [name] : ['.pdf', '.png', '.jpg', '.jpeg', '.eps'].map(x => name + x);
    const hit = cands.map(c => d.folder + c).find(c => project.files.includes(c));
    if (!hit) { out.push({ severity: 'error', message: `Bild „${name}“ fehlt im Ordner des Dokuments`, file, line: lineAt(text, m.index!) }); continue; }
    if (/\.(png|jpe?g)$/i.test(hit)) {
      const px = await pixelWidth(await project.readFile(hit));
      const w = /width\s*=\s*([^,\]]+)/.exec(m[1] ?? '')?.[1] ?? '\\textwidth', mm = widthFraction(w) * TEXTWIDTH_MM;
      const dpi = px ? Math.round(px / (mm / 25.4)) : undefined;
      if (dpi && dpi < MIN_DPI) warn(`Bild „${name}“: nur ${dpi} dpi bei ${Math.round(mm)} mm Breite (empfohlen ≥ 300)`, m.index);
    }
  }
  return out;
}
