// Vorlagenprofil (templates/*.json) und Anlegen eines Papers aus der Vorlagen-ZIP. Neue Tagungen oder Jahrgänge sind ein
// weiteres Profil; zuerst gibt es nur AALE 2027 (Klaus, 16.12.2026).
import aale2027 from './templates/aale-2027.json';
import { epsToPdf } from './eps-to-pdf';
import { unzip } from './unzip';
import type { GraphicLink } from './mp-graphics';

export type Profile = typeof aale2027;
export const PROFILES: Profile[] = [aale2027];
export const profileById = (id: string | undefined) => PROFILES.find(p => p.id === id);

/** Editor-Zustand neben paper.tex (paper.mppaper.json) */
/** graphics: verknüpfte MatPerfekt-Grafiken (paper/mp-graphics.ts) */
export interface PaperMeta { profile: string; bib: string; license: string; version: 1; graphics?: GraphicLink[] }
export const META_FILE = 'paper.mppaper.json';
export const MAIN_FILE = 'paper.tex';
export const BIB_FILE = 'literatur.bib';

export interface Template { profile: Profile; files: Map<string, Uint8Array>; templateTex: string }

/** Vorlagen-ZIP prüfen und die benötigten Dateien herausholen (Pfade ohne „Latex/“) */
export async function readTemplateZip(profile: Profile, zip: Uint8Array): Promise<Template> {
  const all = await unzip(zip), files = new Map<string, Uint8Array>();
  // Wurzel: Ordner, in dem aale.sty liegt (Latex/ oder direkt)
  const sty = all.find(f => f.path.endsWith(profile.requiredFiles[0]));
  if (!sty) throw new Error(`In der ZIP fehlt ${profile.requiredFiles[0]} – ist das ${profile.zipName}?`);
  const root = sty.path.slice(0, -profile.requiredFiles[0].length);
  for (const f of all) if (f.path.startsWith(root)) files.set(f.path.slice(root.length), f.data);
  for (const r of profile.requiredFiles) if (!files.has(r)) throw new Error(`In der ZIP fehlt ${r}`);
  return { profile, files, templateTex: new TextDecoder().decode(files.get('template.tex')) };
}

/** Präambel der Vorlage mit der Kompatibilitätskorrektur des Profils */
export function preambleOf(t: Template): string {
  const tex = t.templateTex, end = tex.indexOf('\\begin{document}');
  if (end < 0) throw new Error('template.tex hat kein \\begin{document}');
  let pre = tex.slice(0, end);
  const use = `\\usepackage{${t.profile.stylePackage}}`, at = pre.indexOf(use);
  if (at >= 0 && t.profile.compatFix) {
    const lineEnd = pre.indexOf('\n', at);
    pre = pre.slice(0, at) + t.profile.compatFix.before + '\n' + pre.slice(at, lineEnd + 1) + t.profile.compatFix.after + '\n' + pre.slice(lineEnd + 1);
  }
  return pre;
}

/** Text eines neuen Papers: Präambel der Vorlage, Gerüst mit Zusammenfassung, Stichwörtern, Einleitung und Literatur */
export function newPaperTex(t: Template, title = 'Titel'): string {
  const pre = preambleOf(t).replace(/\\title\{[^}]*\}/, () => `\\title{${title.replace(/[\\{}%&#_$^~]/g, c => '\\' + c)}}`);
  return `${pre}\\begin{document}
\\setcounter{page}{1}
\\maketitle

\\abstract{Kurzfassung des Beitrags in wenigen Sätzen.}

\\keywords{Stichwort 1, Stichwort 2}

\\section{Einleitung}

Hier beginnt der Text.

\\section{Literatur}
\\bibliographystyle{${t.profile.bibStyle}}
\\bibliography{${BIB_FILE.replace(/\.bib$/, '')}}

\\end{document}
`;
}

/** Beispielpaper der Vorlage (template.tex) mit der Kompatibilitätskorrektur */
export function examplePaperTex(t: Template): string {
  return preambleOf(t) + t.templateTex.slice(t.templateTex.indexOf('\\begin{document}'));
}

/** Alle Dateien eines neuen Papers (Pfade relativ zum Paper-Ordner); EPS-Logos zusätzlich als PDF für pdfLaTeX */
export function paperFiles(t: Template, tex: string): { files: Map<string, string | Uint8Array>; warnings: string[] } {
  const files = new Map<string, string | Uint8Array>(), warnings: string[] = [];
  for (const f of t.profile.copyFiles) {
    const data = t.files.get(f);
    if (!data) { warnings.push(`${f} fehlt in der Vorlage`); continue; }
    files.set(f, data);
    if (t.profile.epsToPdf && f.endsWith('.eps')) {
      try {
        const r = epsToPdf(data);
        files.set(f.replace(/\.eps$/, '.pdf'), r.pdf);
        warnings.push(...r.warnings.map(w => `${f}: ${w}`));
      } catch (e) { warnings.push(`${f}: ${(e as Error).message}`); }
    }
  }
  files.set(MAIN_FILE, tex);
  files.set(BIB_FILE, `% Literatur zu ${MAIN_FILE}: BibTeX-Einträge hier einfügen (z. B. aus Google Scholar, IEEE Xplore, Zotero).\n`);
  files.set(META_FILE, JSON.stringify({ profile: t.profile.id, bib: BIB_FILE, license: 'by', version: 1 } satisfies PaperMeta, null, 2) + '\n');
  return { files, warnings };
}

/** Lizenz wechseln: logo.eps/logo.pdf aus Logos_Lizenz/<id> (so beschreibt es Readme.txt) */
export function licenseFiles(files: Map<string, Uint8Array>, id: string): Map<string, Uint8Array> {
  const eps = files.get(`Logos_Lizenz/${id}.eps`), pdf = files.get(`Logos_Lizenz/${id}.pdf`);
  if (!eps || !pdf) throw new Error(`Logo ${id} fehlt im Paper-Ordner (Logos_Lizenz/${id}.eps)`);
  return new Map([['logo.eps', eps], ['logo.pdf', pdf]]);
}

// ── Vorlage im Browser behalten (Cache API; nicht „matperfekt-…“, das räumt der Service Worker bei neuen Fassungen) ──
const CACHE = 'mp-vorlagen';
const key = (p: Profile) => new URL(`vorlagen/${p.id}.zip`, location.href).href;

export async function storeTemplate(p: Profile, zip: Uint8Array): Promise<void> {
  if (typeof caches === 'undefined') return;
  await (await caches.open(CACHE)).put(key(p), new Response(zip as BlobPart));
}
export async function storedTemplate(p: Profile): Promise<Template | undefined> {
  if (typeof caches === 'undefined') return undefined;
  const r = await (await caches.open(CACHE)).match(key(p));
  return r ? readTemplateZip(p, new Uint8Array(await r.arrayBuffer())) : undefined;
}
