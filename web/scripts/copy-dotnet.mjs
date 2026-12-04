// Kopiert die veröffentlichte .NET-WASM-Laufzeit in web/public/dotnet/_framework.
// Vorher: dotnet publish ../dotnet/MatPerfekt.Wasm -c Release -o ../dotnet/out
import { cpSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const src = resolve(import.meta.dirname, '../../dotnet/out/wwwroot/_framework');
const dst = resolve(import.meta.dirname, '../public/dotnet/_framework');
if (!existsSync(join(src, 'dotnet.js'))) {
  console.error(`dotnet.js nicht gefunden in ${src}. Zuerst "npm run build:dotnet" ausführen.`);
  process.exit(1);
}
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
const files = readdirSync(dst);
const size = (ext) => files.filter(f => ext ? f.endsWith(ext) : !/\.(br|gz)$/.test(f)).reduce((a, f) => a + statSync(join(dst, f)).size, 0);
const mb = (b) => (b / 1048576).toFixed(1) + ' MB';
console.log(`${files.length} Dateien nach ${dst} kopiert. Unkomprimiert: ${mb(size())}, Brotli: ${mb(size('.br'))}`);
