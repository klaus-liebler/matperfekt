// Ein LaTeX-Dokument des Projekts übersetzen: alle Dateien seines Ordners gehen mit (Vorlage, Bilder, Literatur).
import { parseSyncTex } from './synctex';
import { project } from '../project/project';
import type { PaperDoc } from './paper-doc';
import { compileTex, preloadTex, texStatus } from './tex-engine';
import { profileOfSource } from './profile';
import { epsToPdf } from './eps-to-pdf';
import { parseTexLog } from './tex-log';

/** Dateien, die nie mitgehen: Ergebnisse, Archive, Editor-Zustand */
const SKIP = /\.(pdf\.tmp|zip|log|aux|bbl|blg|out|synctex(\.gz)?|mppaper\.json)$/i;
/** Größte Datei, die mitgeht (Bilder); größere führen eher zu Speicherproblemen im Worker */
const MAX_FILE = 30e6;

/** Doppelte BibTeX-Schlüssel: BibTeX überspringt die Wiederholung, endet aber mit Fehlerstatus – Siglum bricht dann ganz ab
 *  („BibTeX failed: Repeated entry“, kein PDF). Darum wie BibTeX den ersten Eintrag behalten, die Wiederholung entfernen, melden. */
export function dedupeBib(text: string): { text: string; repeated: { key: string; line: number }[] } {
  const starts = [...text.matchAll(/^[ \t]*@\s*([A-Za-z]+)\s*[{(]\s*([^,\s]*)\s*,/gm)];
  const seen = new Set<string>(), repeated: { key: string; line: number }[] = [], cut: [number, number][] = [];
  starts.forEach((m, i) => {
    if (/^(string|preamble|comment)$/i.test(m[1])) return;
    const key = m[2].toLowerCase();
    if (!seen.has(key)) { seen.add(key); return; }
    repeated.push({ key: m[2], line: text.slice(0, m.index).split('\n').length });
    cut.push([m.index!, starts[i + 1]?.index ?? text.length]);
  });
  let out = text;
  for (const [a, b] of cut.reverse()) out = out.slice(0, a) + out.slice(b);
  return { text: out, repeated };
}
let bibNotes: string[] = [];

/** Inhalt des Ordners (ohne Hauptdatei; Literatur und Text aus den offenen Editoren) */
async function folderFiles(d: PaperDoc): Promise<Record<string, string | Uint8Array>> {
  const out: Record<string, string | Uint8Array> = {}, dir = d.folder;
  const own = d.file?.slice(dir.length), bib = d.bib?.path.slice(dir.length);
  for (const f of project.files) {
    if (!f.startsWith(dir)) continue;
    const rel = f.slice(dir.length);
    if (rel === own || rel === bib || SKIP.test(rel) || rel === own?.replace(/\.tex$/, '.pdf')) continue;
    const file = await project.readFile(f);
    if (file.size > MAX_FILE) continue;
    out[rel] = /\.(tex|sty|cls|bib|bst|txt|clo|def|cfg)$/i.test(rel) ? await file.text() : new Uint8Array(await file.arrayBuffer());
  }
  if (bib && d.bib) out[bib] = d.bib.text;
  bibNotes = [];
  for (const [rel, data] of Object.entries(out)) {
    if (!/\.bib$/i.test(rel) || typeof data !== 'string') continue;
    const r = dedupeBib(data);
    if (!r.repeated.length) continue;
    out[rel] = r.text;
    bibNotes.push(...r.repeated.map(x => `${rel}, Zeile ${x.line}: Eintrag „${x.key}“ doppelt; wie BibTeX gilt der erste, der zweite wird übergangen`));
  }
  // EPS ohne PDF daneben (z. B. logo.eps eines vorhandenen AALE-Papers): pdfLaTeX im Browser kann EPS nicht wandeln (kein
  // epstopdf/Ghostscript). Unser Wandler (eps-to-pdf.ts) liefert logo.pdf und logo-eps-converted-to.pdf (Name von epstopdf).
  for (const [rel, data] of Object.entries(out)) {
    const base = rel.replace(/\.eps$/i, '');
    if (base === rel || !(data instanceof Uint8Array) || `${base}.pdf` in out) continue;
    try { const pdf = epsToPdf(data).pdf; out[`${base}.pdf`] = pdf; out[`${base}-eps-converted-to.pdf`] = pdf; } catch { /* nicht wandelbar: LaTeX meldet es */ }
  }
  return out;
}

/** TeX-Live-Pakete zum Vorladen: aus dem Vorlagenprofil, sonst aus der erkannten Vorlage (profile.ts, profileOfSource) */
const texPackages = (d: PaperDoc, text: string, files: Record<string, unknown>) =>
  (d.profile ?? profileOfSource(text, Object.keys(files)))?.texPackages ?? [];

/** Beim Öffnen: TeX Live im Hintergrund laden, mit Präambel und Dateien dieses Dokuments (tex-engine.ts, preloadTex) */
export async function preloadPaper(d: PaperDoc): Promise<void> {
  if (texStatus().state !== 'idle') return;
  await d.load();
  const files = d.file ? await folderFiles(d) : {};
  await preloadTex(d.text, files, texPackages(d, d.text, files));
}

/** Übersetzt; das Ergebnis steht danach am Dokument (pdf nur bei Erfolg, das letzte gute bleibt sonst stehen). */
export async function compilePaper(d: PaperDoc, text = d.text): Promise<boolean> {
  await d.load();
  const main = d.file ? d.file.slice(d.folder.length) : 'paper.tex';
  const files = d.file ? await folderFiles(d) : {}, notes = d.file ? bibNotes : [];
  const r = await compileTex(main, text, files, texPackages(d, text, files));
  const parsed = parseTexLog(r.log);
  d.log = r.log;
  d.problems = [...parsed.problems, ...notes.map(message => ({ severity: 'warning' as const, message }))];
  if (!r.ok && !parsed.problems.some(p => p.severity === 'error'))
    d.problems.unshift({ severity: 'error', message: 'Übersetzen fehlgeschlagen (Einzelheiten im Protokoll)' });
  if (r.ok && r.pdf) { d.pdf = r.pdf; d.pdfAt = Date.now(); d.pages = parsed.pages; d.synctex = r.synctex ? parseSyncTex(r.synctex, main) : undefined; }
  return r.ok;
}
