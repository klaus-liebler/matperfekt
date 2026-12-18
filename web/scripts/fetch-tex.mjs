// LaTeX im Browser für den Paper-Editor (docs/paper-editor.md): legt die Siglum-Laufzeit (TeX Live 2026 als WebAssembly,
// https://github.com/SiglumProject/siglum, MIT) und das Paketbündel der AALE-Vorlage nach public/tex/<releaseId>/.
//
//   npm run fetch:tex             Laufzeit und Pakete holen (Prüfsummen aus scripts/tex-runtime.json)
//   npm run fetch:tex -- --pin    neue TeX-Live-Pakete laden und ihre Prüfsummen in tex-runtime.json eintragen
//
// Woher was kommt:
// - Laufzeit: Release-Archiv von Siglum (≈ 210 MB, einmal nach web/.cache/tex/), davon nur busytex.wasm/.js, xzwasm.js,
//   die Indexdateien und die Bündel für pdfLaTeX (.data.gz; die .raw-Dateien für Bereichsabrufe braucht MatPerfekt nicht,
//   es lädt Bündel ganz: enableLazyFS aus, dann geht alles offline). Bündel für XeLaTeX/LuaLaTeX/ConTeXt fehlen absichtlich.
// - Pakete, die nicht in den Bündeln stecken (Noto-Schriften, newtx, inconsolata, caption, babel-german …): TeX-Live-Archive
//   (.tar.xz) vom CTAN-Spiegel nach api/texlive/<paket>. Genau dort fragt Siglum nach (Paketproxy-Schnittstelle, docs/self-hosting.md
//   von Siglum); auf dem Server reicht ein fehlendes Paket nginx an den Paketproxy weiter (deploy/server/README.md).
//   "keep" in tex-runtime.json: nur diese Dateien (regulärer Ausdruck auf den Pfad im Archiv) behalten, z. B. bei noto (26 MB).
//   "formatOnly": nur für das Format gebraucht (unten), nicht nach api/texlive.
//   "bst": nur die BibTeX-Stile (*.bst) des Pakets, unverändert nach bst/<name>.bst. Siglum sucht Stile nur in seinen Bündeln;
//   src/paper/tex-engine.ts legt einen dieser Stile dem Übersetzen bei, wenn \bibliographystyle ihn nennt (Liste: bib-styles.ts).
// - Format: pdflatex.fmt neu gebaut mit den Trennmustern aus "format" (deutsche Silbentrennung, scripts/tex-format.mjs),
//   ersetzt das Bündel fmt-pdflatex. runtime.json bleibt die von Siglum (beschreibt deren Release).
// Kennung (servedId, Ordnername unter public/tex/): aus Release, Format-Angaben und Paket-Prüfsummen. Ändert sich das Format,
// ändert sie sich mit: der Server liefert tex/<Kennung>/ ein Jahr unveränderlich aus, und Siglum legt Bündel im Browser
// unter dieser Kennung ab (src/paper/tex-engine.ts).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseTar, writeTar } from './tar.mjs';
import { buildPdflatexFormat, bundleFile } from './tex-format.mjs';

const web = resolve(import.meta.dirname, '..');
const cfgPath = join(import.meta.dirname, 'tex-runtime.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const pin = process.argv.includes('--pin');
const cache = join(web, '.cache/tex');
mkdirSync(cache, { recursive: true });

const sha = b => createHash('sha256').update(b).digest('hex');
const servedId = () => `tl2026-${sha(JSON.stringify([cfg.releaseId, cfg.format, cfg.format.packages.map(p => cfg.packages[p]?.sha256)])).slice(0, 16)}`;
if (!pin && cfg.servedId !== servedId()) throw new Error(`servedId in tex-runtime.json passt nicht zu Release/Format (${servedId()}; npm run fetch:tex -- --pin)`);
const out = () => join(web, 'public/tex', cfg.servedId);
async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
// xz aus dem PATH; unter Windows sonst das von Git for Windows (steht in PowerShell nicht im PATH, nur in Git Bash)
function findXz() {
  const works = exe => { try { execFileSync(exe, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } };
  const candidates = ['xz'];
  if (process.platform === 'win32') {
    try { candidates.push(resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../bin/xz.exe')); } catch { /* git nicht im PATH */ }
    for (const dir of [process.env.ProgramFiles, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')])
      if (dir) candidates.push(join(dir, 'Git/mingw64/bin/xz.exe'));
  }
  const exe = candidates.find(works);
  if (!exe) throw new Error('xz fehlt: Git for Windows (bringt xz mit) bzw. das Paket xz-utils installieren');
  return exe;
}
const xzExe = findXz();
const xz = (data, args) => execFileSync(xzExe, args, { input: data, maxBuffer: 1 << 30 });

// 1. Laufzeit
const archivePath = join(cache, `siglum-runtime-${cfg.release}.tar.gz`);
if (!existsSync(archivePath)) {
  console.log(`Lade ${cfg.archive} …`);
  writeFileSync(archivePath, await download(cfg.archive));
}
const archive = readFileSync(archivePath);
if (sha(archive) !== cfg.sha256) throw new Error(`Prüfsumme von ${archivePath} falsch (Datei löschen und neu laden)`);
const files = parseTar(gunzipSync(archive));
const runtime = JSON.parse(files.get('runtime.json').toString('utf8'));
if (runtime.releaseId !== cfg.releaseId) throw new Error(`runtime.json: releaseId ${runtime.releaseId} statt ${cfg.releaseId}`);
const expected = new Map(Object.entries(runtime.files).map(([p, f]) => [p, f.sha256 ?? f.hash]));

// Alte Fassungen entfernen, neue anlegen
const texRoot = join(web, 'public/tex');
const outDir = join(texRoot, '.neu');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 'wasm'), { recursive: true });
mkdirSync(join(outDir, 'api/texlive'), { recursive: true });

const bundle = p => p.match(/^([^/]+)\.(data\.gz|meta\.json)$/)?.[1];
let bytes = 0, count = 0;
for (const [path, data] of files) {
  if (path.split('/').some(n => n.startsWith('._'))) continue; // macOS-Begleitdateien im Archiv; "._." kann Windows PowerShell nicht kopieren (deploy.ps1)
  if (path.endsWith('.raw') || path.startsWith('normalized/') || path === 'worker.js') continue; // worker.js kommt aus dem npm-Paket
  const b = bundle(path);
  if (b && cfg.skipBundles.includes(b)) continue;
  const want = expected.get(path);
  if (want && want.length === 64 && sha(data) !== want) throw new Error(`${path}: Prüfsumme weicht von runtime.json ab`);
  mkdirSync(join(outDir, path, '..'), { recursive: true });
  writeFileSync(join(outDir, path), data);
  bytes += data.length; count++;
}
console.log(`Siglum ${cfg.release}: ${count} Dateien, ${(bytes / 1048576).toFixed(1)} MB`);

// 2. TeX-Live-Pakete für die AALE-Vorlage
let changed = false, pkgBytes = 0;
for (const [name, p] of Object.entries(cfg.packages)) {
  const file = join(cache, `${name}.tar.xz`);
  if (!existsSync(file) || (pin && !p.sha256)) writeFileSync(file, await download(cfg.mirror + name + '.tar.xz'));
  let data = readFileSync(file);
  if (p.sha256 && sha(data) !== p.sha256) {
    if (!pin) throw new Error(`${name}.tar.xz: Prüfsumme falsch (TeX Live hat das Paket erneuert? npm run fetch:tex -- --pin)`);
    data = await download(cfg.mirror + name + '.tar.xz');
    writeFileSync(file, data);
  }
  if (!p.sha256 || sha(data) !== p.sha256) {
    if (!pin) throw new Error(`${name}: keine Prüfsumme in tex-runtime.json (npm run fetch:tex -- --pin)`);
    p.sha256 = sha(data); changed = true;
  }
  if (p.keep) {
    const re = new RegExp(p.keep), all = parseTar(xz(data, ['-dc']));
    const kept = new Map([...all].filter(([path]) => re.test(path)));
    data = xz(writeTar(kept), ['-zc', '-6']);
    console.log(`  ${name}: ${kept.size} von ${all.size} Dateien behalten`);
  }
  if (p.formatOnly) continue;
  if (p.bst) {
    mkdirSync(join(outDir, 'bst'), { recursive: true });
    for (const [path, b] of parseTar(xz(data, ['-dc']))) if (path.endsWith('.bst')) { writeFileSync(join(outDir, 'bst', path.split('/').pop()), b); pkgBytes += b.length; }
    continue;
  }
  writeFileSync(join(outDir, 'api/texlive', name), data);
  pkgBytes += data.length;
}
console.log(`TeX-Live-Pakete: ${Object.values(cfg.packages).filter(p => !p.formatOnly && !p.bst).length}, BibTeX-Stile aus ${Object.values(cfg.packages).filter(p => p.bst).length}, ${(pkgBytes / 1048576).toFixed(1)} MB`);

// 3. Format mit deutscher Silbentrennung (scripts/tex-format.mjs)
if (cfg.servedId !== servedId()) { cfg.servedId = servedId(); changed = true; }
if (changed) writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
const fmtCache = join(cache, `pdflatex-${cfg.servedId}.fmt`);
if (!existsSync(fmtCache)) {
  const extra = new Map();
  for (const name of cfg.format.packages)
    for (const [path, data] of parseTar(xz(readFileSync(join(cache, `${name}.tar.xz`)), ['-dc'])))
      if (/^tex\//.test(path)) extra.set(`/texlive/texmf-dist/${path}`, data);
  const stockDat = bundleFile(outDir, 'extra', '/texlive/texmf-dist/texmf-var/tex/generic/config/language.dat').toString('utf8');
  const t0 = Date.now(), { fmt, log } = await buildPdflatexFormat(outDir, extra, `${stockDat}${cfg.format.languageDat.join('\n')}\n`);
  for (const l of cfg.format.languageDat.filter(l => !l.startsWith('%')).map(l => l.split(' ')[0]))
    if (!new RegExp(`\\\\l@${l}=`).test(log)) throw new Error(`Format: Sprache ${l} fehlt im Protokoll`);
  writeFileSync(fmtCache, fmt);
  console.log(`Format pdflatex.fmt mit ${cfg.format.languageDat.filter(l => !l.startsWith('%')).length} weiteren Sprachen gebaut (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
const fmt = readFileSync(fmtCache), fmtDir = '/texlive/texmf-dist/texmf-var/web2c/pdftex';
writeFileSync(join(outDir, 'fmt-pdflatex.data.gz'), gzipSync(fmt, { level: 9 }));
writeFileSync(join(outDir, 'fmt-pdflatex.meta.json'), JSON.stringify({ name: 'fmt-pdflatex', files: [{ path: fmtDir, name: 'pdflatex.fmt', start: 0, end: fmt.length }], totalSize: fmt.length }, null, 2));
const bundlesJson = JSON.parse(readFileSync(join(outDir, 'bundles.json'), 'utf8'));
bundlesJson.bundles['fmt-pdflatex'].size = fmt.length;
writeFileSync(join(outDir, 'bundles.json'), JSON.stringify(bundlesJson, null, 2));
const manifest = JSON.parse(readFileSync(join(outDir, 'file-manifest.json'), 'utf8'));
manifest[`${fmtDir}/pdflatex.fmt`].end = fmt.length;
writeFileSync(join(outDir, 'file-manifest.json'), JSON.stringify(manifest, null, 2));
// Siglums CTAN-Teil (ctan.js) sucht seine Indizes unter <ctanProxyUrl>/bundles/; ctanProxyUrl ist bei uns tex/<Kennung> (tex-engine.ts).
// Ohne diese Kopien 404 → Vorladen meldet „nicht geladen: bundles/file-to-package.json“ (liebler, 18.12.2026).
mkdirSync(join(outDir, 'bundles'), { recursive: true });
for (const f of ['file-to-package.json', 'font-name-to-package.json']) if (existsSync(join(outDir, f))) copyFileSync(join(outDir, f), join(outDir, 'bundles', f));

// Fertig: alte Fassungen weg, neue an ihren Platz
for (const d of readdirSync(texRoot)) if (d !== '.neu') rmSync(join(texRoot, d), { recursive: true, force: true });
renameSync(outDir, out());
console.log(`→ public/tex/${cfg.servedId}/`);
