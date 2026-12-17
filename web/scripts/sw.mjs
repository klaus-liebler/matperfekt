// Erzeugt dist/sw.js: Service Worker mit der Liste aller Dateien dieser Fassung (App, Monaco, .NET-Versionsordner).
// Die Version ist ein Hash über Dateinamen und index.html; ändert sich etwas, installiert der Browser den neuen
// Worker im Hintergrund, und die App bietet „Neue Version verfügbar – neu laden“ an (src/sw-client.ts).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const dist = resolve(import.meta.dirname, '../dist');
const list = dir => readdirSync(dir).flatMap(f => statSync(join(dir, f)).isDirectory() ? list(join(dir, f)) : [join(dir, f)]);
const files = list(dist).map(f => relative(dist, f).replaceAll('\\', '/'))
  // Übersetzte Compiler-Meldungen nur auf Deutsch (die anderen Sprachen lädt die App nie)
  // TeX-Laufzeit (tex/, ≈ 90 MB) nicht vorab: sie lädt erst der LaTeX-Editor, und Siglum legt sie selbst im Browser ab
  .filter(f => !f.startsWith('tex/'))
  .filter(f => !/\.(gz|br|map)$/.test(f) && f !== 'sw.js' && f !== 'index.html' && !/\/_framework\/(?!de\/)[a-z]{2}(-[A-Za-z]+)?\//.test(f)).sort();
const hash = createHash('sha256').update(files.join('\n')).update(readFileSync(join(dist, 'index.html'))).digest('hex').slice(0, 12);
const bytes = files.reduce((n, f) => n + statSync(join(dist, f)).size, 0);

const sw = `// Erzeugt von scripts/sw.mjs – nicht von Hand ändern.
const VERSION = ${JSON.stringify(hash)};
const CACHE = 'matperfekt-' + VERSION;
// Relativ zum Ort von sw.js, damit es auch unter /matperfekt/ geht
const FILES = ${JSON.stringify(['./', ...files])};
const urls = new Set(FILES.map(f => new URL(f, self.location).href));

self.addEventListener('install', e => {
  // Alles dieser Fassung vorab laden; kommt eine Datei nicht, bleibt die alte Fassung aktiv
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('matperfekt-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Die App bittet darum, nachdem der Nutzer „Neu laden“ gewählt hat
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  // Seitenaufruf: index.html dieser Fassung (offline wie online); neue Fassungen kommen über den neuen Worker
  const key = r.mode === 'navigate' ? new URL('./', self.location).href : r.url.split('#')[0].split('?')[0];
  if (!urls.has(key)) return; // alles andere (z. B. Entwicklungsdateien) geht unverändert ans Netz
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(key)) ?? fetch(r)));
});
`;
writeFileSync(join(dist, 'sw.js'), sw);
console.log(`Service Worker ${hash}: ${files.length + 1} Dateien, ${(bytes / 1048576).toFixed(1)} MB (ungepackt)`);
