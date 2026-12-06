// Kopiert die veröffentlichte .NET-WASM-Laufzeit nach web/public/dotnet/<Kennung>/_framework.
// Die Kennung ist ein Hash über alle Dateien: Jede neue Fassung bekommt einen neuen Ordner, deshalb darf der Browser
// alles darunter unbegrenzt behalten (Cache-Control immutable, deploy/liebler/server.sh). vite.config.ts findet den Ordner.
// Vorher: dotnet publish ../dotnet/MatPerfekt.Wasm -c Release -o ../dotnet/out
import { cpSync, existsSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const src = resolve(import.meta.dirname, '../../dotnet/out/wwwroot/_framework');
if (!existsSync(join(src, 'dotnet.js'))) {
  console.error(`dotnet.js nicht gefunden in ${src}. Zuerst "npm run build:dotnet" ausführen.`);
  process.exit(1);
}
const list = (dir, pre = '') => readdirSync(dir).flatMap(f => statSync(join(dir, f)).isDirectory() ? list(join(dir, f), pre + f + '/') : [pre + f]).sort();
const hash = createHash('sha256');
for (const f of list(src).filter(f => !/\.(br|gz)$/.test(f))) hash.update(f).update(readFileSync(join(src, f)));
const id = hash.digest('hex').slice(0, 12);
const root = resolve(import.meta.dirname, '../public/dotnet'), dst = join(root, id, '_framework');
rmSync(root, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
const files = list(dst);
const size = (ext) => files.filter(f => ext ? f.endsWith(ext) : !/\.(br|gz)$/.test(f)).reduce((a, f) => a + statSync(join(dst, f)).size, 0);
const mb = (b) => (b / 1048576).toFixed(1) + ' MB';
console.log(`${files.length} Dateien nach ${dst} kopiert. Unkomprimiert: ${mb(size())}, gzip: ${mb(size('.gz'))}, Brotli: ${mb(size('.br'))}`);
