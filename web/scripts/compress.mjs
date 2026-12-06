// Legt für die Vite-Dateien in dist (ohne die .NET-Laufzeit, die bringt .gz und .br schon mit) vorkomprimierte .gz und .br an,
// damit nginx sie per gzip_static/brotli_static ausliefert, ohne bei jedem Abruf neu zu packen.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

const dist = resolve(import.meta.dirname, '../dist');
const list = dir => readdirSync(dir).flatMap(f => statSync(join(dir, f)).isDirectory() ? (f === 'dotnet' ? [] : list(join(dir, f))) : [join(dir, f)]);
let raw = 0, br = 0;
for (const f of list(dist).filter(f => /\.(js|css|html|json|ttf|svg|webmanifest)$/.test(f))) {
  const data = readFileSync(f);
  if (data.length < 1024) continue;
  const b = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  writeFileSync(f + '.gz', gzipSync(data, { level: 9 }));
  writeFileSync(f + '.br', b);
  raw += data.length; br += b.length;
}
console.log(`Vorkomprimiert: ${(raw / 1048576).toFixed(1)} MB → ${(br / 1048576).toFixed(1)} MB (brotli)`);
