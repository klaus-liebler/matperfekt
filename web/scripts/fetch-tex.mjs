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
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseTar, writeTar } from './tar.mjs';

const web = resolve(import.meta.dirname, '..');
const cfgPath = join(import.meta.dirname, 'tex-runtime.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const pin = process.argv.includes('--pin');
const cache = join(web, '.cache/tex');
const out = join(web, 'public/tex', cfg.releaseId);
mkdirSync(cache, { recursive: true });

const sha = b => createHash('sha256').update(b).digest('hex');
async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
const xz = (data, args) => execFileSync('xz', args, { input: data, maxBuffer: 1 << 30 });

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
if (existsSync(texRoot)) for (const d of readdirSync(texRoot)) if (d !== cfg.releaseId) rmSync(join(texRoot, d), { recursive: true, force: true });
mkdirSync(join(out, 'wasm'), { recursive: true });
mkdirSync(join(out, 'api/texlive'), { recursive: true });

const bundle = p => p.match(/^([^/]+)\.(data\.gz|meta\.json)$/)?.[1];
let bytes = 0, count = 0;
for (const [path, data] of files) {
  if (path.endsWith('.raw') || path.startsWith('normalized/') || path === 'worker.js') continue; // worker.js kommt aus dem npm-Paket
  const b = bundle(path);
  if (b && cfg.skipBundles.includes(b)) continue;
  const want = expected.get(path);
  if (want && want.length === 64 && sha(data) !== want) throw new Error(`${path}: Prüfsumme weicht von runtime.json ab`);
  mkdirSync(join(out, path, '..'), { recursive: true });
  writeFileSync(join(out, path), data);
  bytes += data.length; count++;
}
console.log(`Siglum ${cfg.release}: ${count} Dateien, ${(bytes / 1048576).toFixed(1)} MB → public/tex/${cfg.releaseId}/`);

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
  writeFileSync(join(out, 'api/texlive', name), data);
  pkgBytes += data.length;
}
if (changed) writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
console.log(`TeX-Live-Pakete: ${Object.keys(cfg.packages).length}, ${(pkgBytes / 1048576).toFixed(1)} MB`);
