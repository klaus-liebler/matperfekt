// pdfLaTeX-Format mit zusätzlichen Trennmustern bauen (für scripts/fetch-tex.mjs).
//
// Trennmuster lassen sich nur beim Bauen des Formats laden (initex), nicht im Dokument: Das mitgelieferte Format von
// Siglum kennt nur Englisch („No hyphenation patterns were preloaded for the language 'German'“). Darum baut MatPerfekt
// das Format neu – mit derselben busytex.wasm wie im Browser (sonst passt das Format nicht zum Programm), hier in Node,
// aus den Bündeln der Laufzeit plus den Dateien der TeX-Live-Pakete (z. B. hyphen-german). Aufruf wie fmtutil in TeX Live:
//   pdflatex -ini -etex -jobname=pdflatex pdflatex.ini
// language.dat: die der Laufzeit (texmf-var, mit der Siglum sein Format gebaut hat) plus die Zeilen für die neuen Sprachen.
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, posix } from 'node:path';
import { gunzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);

/** Umgebung wie im Worker von Siglum (configureTexEnvironment), soweit pdfLaTeX beim Formatbau sie braucht */
const ENV = {
  TEXMFCNF: '/texlive/texmf-dist/web2c', TEXMFROOT: '/texlive', TEXMFDIST: '/texlive/texmf-dist', TEXMFVAR: '/texlive/texmf-dist/texmf-var',
  TEXMFSYSVAR: '/texlive/texmf-dist/texmf-var', TEXMFSYSCONFIG: '/texlive/texmf-dist', TEXMFLOCAL: '/texlive/texmf-dist',
  TEXMFHOME: '/texlive/texmf-dist', TEXMFCONFIG: '/texlive/texmf-dist', TEXMFAUXTREES: '', TEXMF: '/texlive/texmf-dist', TEXMFDOTDIR: '.',
  TEXINPUTS: '.:/texlive/texmf-dist/tex/latex//:/texlive/texmf-dist/tex/generic//:/texlive/texmf-dist/tex//:',
  TFMFONTS: '.:/texlive/texmf-dist/fonts/tfm//', SOURCE_DATE_EPOCH: '1577836800',
};

/** Inhalt einer Datei aus einem Bündel der Laufzeit */
export function bundleFile(runtime, bundle, path) {
  const meta = JSON.parse(readFileSync(join(runtime, `${bundle}.meta.json`), 'utf8'));
  const f = meta.files.find(f => `${f.path}/${f.name}` === path);
  if (!f) throw new Error(`${path} fehlt im Bündel ${bundle}`);
  return gunzipSync(readFileSync(join(runtime, `${bundle}.data.gz`))).subarray(f.start, f.end);
}

/**
 * Baut pdflatex.fmt. runtime: Ordner der Laufzeit (public/tex/<Kennung>), extra: Pfad im TeX-Baum → Inhalt
 * (z. B. /texlive/texmf-dist/tex/generic/hyph-utf8/loadhyph/loadhyph-de-1996.tex), languageDat: vollständige language.dat.
 * Ergebnis: Format und Protokoll; wirft mit dem Ende des Protokolls, wenn pdfLaTeX scheitert.
 */
export async function buildPdflatexFormat(runtime, extra, languageDat) {
  const jsPath = join(runtime, 'wasm/busytex.js');
  // busytex.js ist ein Emscripten-Skript (UMD); im ESM-Paket hier ohne require() laden
  const busytex = new Function('require', '__filename', '__dirname', `${readFileSync(jsPath, 'utf8')}\nreturn busytex;`)(require, jsPath, join(runtime, 'wasm'));
  const out = [];
  const M = await busytex({
    thisProgram: '/bin/busytex', noInitialRun: true, noExitRuntime: true,
    wasmBinary: readFileSync(join(runtime, 'wasm/busytex.wasm')),
    print: t => out.push(t), printErr: t => out.push(t),
    preRun: [m => Object.assign(m.ENV, ENV)],
  });
  const FS = M.FS;
  const mkdirs = p => { let c = ''; for (const s of p.split('/').filter(Boolean)) { c += '/' + s; try { FS.mkdir(c); } catch { /* schon da */ } } };
  const bundles = JSON.parse(readFileSync(join(runtime, 'bundles.json'), 'utf8')).bundles;
  for (const b of Object.keys(bundles)) {
    if (b.startsWith('fmt-') || !existsSync(join(runtime, `${b}.meta.json`))) continue;
    const meta = JSON.parse(readFileSync(join(runtime, `${b}.meta.json`), 'utf8'));
    const data = gunzipSync(readFileSync(join(runtime, `${b}.data.gz`)));
    for (const f of meta.files) { mkdirs(f.path); FS.writeFile(`${f.path}/${f.name}`, data.subarray(f.start, f.end)); }
  }
  for (const [p, d] of extra) { mkdirs(posix.dirname(p)); FS.writeFile(p, d); }
  mkdirs('/bin'); FS.writeFile('/bin/busytex', '');
  mkdirs('/work'); FS.chdir('/work');
  M.thisProgram = '/bin/pdflatex'; // wie Siglum (setPrefix): busytex wählt das Programm nach argv[0]
  FS.writeFile('/work/language.dat', languageDat); // „.“ steht in TEXINPUTS vorn: diese gilt
  const code = M.callMain(['pdflatex', '-ini', '-etex', '-jobname=pdflatex', '-interaction=nonstopmode', 'pdflatex.ini']);
  M._flush_streams?.();
  let log = '';
  try { log = new TextDecoder().decode(FS.readFile('/work/pdflatex.log')); } catch { /* kein Protokoll */ }
  if (code !== 0) throw new Error(`Format bauen gescheitert (Code ${code}):\n${(log || out.join('\n')).split('\n').slice(-25).join('\n')}`);
  return { fmt: Buffer.from(FS.readFile('/work/pdflatex.fmt')), log };
}
