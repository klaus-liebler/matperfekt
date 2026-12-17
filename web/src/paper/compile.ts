// Ein LaTeX-Dokument des Projekts übersetzen: alle Dateien seines Ordners gehen mit (Vorlage, Bilder, Literatur).
import { parseSyncTex } from './synctex';
import { project } from '../project/project';
import type { PaperDoc } from './paper-doc';
import { compileTex, preloadTex, texStatus } from './tex-engine';
import { parseTexLog } from './tex-log';

/** Dateien, die nie mitgehen: Ergebnisse, Archive, Editor-Zustand */
const SKIP = /\.(pdf\.tmp|zip|log|aux|bbl|blg|out|synctex(\.gz)?|mppaper\.json)$/i;
/** Größte Datei, die mitgeht (Bilder); größere führen eher zu Speicherproblemen im Worker */
const MAX_FILE = 30e6;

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
  return out;
}

/** Beim Öffnen: TeX Live im Hintergrund laden, mit Präambel und Dateien dieses Dokuments (tex-engine.ts, preloadTex) */
export async function preloadPaper(d: PaperDoc): Promise<void> {
  if (texStatus().state !== 'idle') return;
  await d.load();
  await preloadTex(d.text, d.file ? await folderFiles(d) : {}, d.profile?.texPackages ?? []);
}

/** Übersetzt; das Ergebnis steht danach am Dokument (pdf nur bei Erfolg, das letzte gute bleibt sonst stehen). */
export async function compilePaper(d: PaperDoc, text = d.text): Promise<boolean> {
  await d.load();
  const main = d.file ? d.file.slice(d.folder.length) : 'paper.tex';
  const r = await compileTex(main, text, d.file ? await folderFiles(d) : {}, d.profile?.texPackages ?? []);
  const parsed = parseTexLog(r.log);
  d.log = r.log;
  d.problems = parsed.problems;
  if (!r.ok && !parsed.problems.some(p => p.severity === 'error'))
    d.problems.unshift({ severity: 'error', message: 'Übersetzen fehlgeschlagen (Einzelheiten im Protokoll)' });
  if (r.ok && r.pdf) { d.pdf = r.pdf; d.pdfAt = Date.now(); d.pages = parsed.pages; d.synctex = r.synctex ? parseSyncTex(r.synctex, main) : undefined; }
  return r.ok;
}
