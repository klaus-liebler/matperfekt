// Versionierte Ordner unter public/ (dotnet/<12 hex>, firmware/esp32s3/<8 hex>, firmware/mega2560/<8 hex>): Jeder Neubau legt einen neuen Ordner an und
// löscht den alten. Der Entwicklungsserver kennt die Kennung aber nur vom Start (define in vite.config.ts). Damit eine offene
// Seite nach `npm run build:dotnet` oder `copy:firmware` weiterläuft, leitet er Anfragen an eine alte Kennung auf die aktuelle um.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const VERSIONED = [{ dir: 'dotnet', id: /^[0-9a-f]{12}$/ }, { dir: 'firmware/esp32s3', id: /^[0-9a-f]{8}$/ }, { dir: 'firmware/mega2560', id: /^[0-9a-f]{8}$/ }];

/** Aktuelle Kennung im Ordner public/<dir>, sonst undefined */
export function currentId(publicDir, dir, id) {
  const root = join(publicDir, dir);
  return existsSync(root) ? readdirSync(root).find(d => id.test(d)) : undefined;
}

/** Pfad mit der aktuellen Kennung, wenn url auf eine andere (alte) zeigt; sonst undefined */
export function redirectStale(url, publicDir) {
  for (const { dir, id } of VERSIONED) {
    const m = url.match(new RegExp(`^(.*/${dir}/)([0-9a-f]+)(/.*)$`));
    if (!m || !id.test(m[2])) continue;
    const now = currentId(publicDir, dir, id);
    if (now && now !== m[2]) return m[1] + now + m[3];
  }
  return undefined;
}

/** Vite-Plugin, nur im Entwicklungsserver */
export function staleVersionRedirect(publicDir) {
  return {
    name: 'matperfekt-stale-versions',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => { const to = req.url && redirectStale(req.url, publicDir); if (to) req.url = to; next(); });
    },
  };
}

/** Vite-Plugin für die LaTeX-Laufzeit unter tex/<Kennung>/: fehlende Pakete unter api/ mit 404 beantworten (sonst liefert der
 *  Entwicklungsserver index.html, und Siglum hielte die Seite für ein Paketarchiv; auf dem Server fragt nginx stattdessen den
 *  Paketproxy). Bündel *.data.gz als Bytes ausliefern: der Entwicklungsserver setzte sonst Content-Encoding: gzip, der Browser
 *  entpackte, und Siglum entpackte ein zweites Mal. nginx liefert .gz-Dateien ohnehin unverändert. */
export function texMissing404() {
  // Gleiches Verhalten für den Entwicklungsserver (public/) und die Vorschau des Builds (dist/)
  const handler = root => (req, res, next) => {
    const url = req.url?.split('?')[0] ?? '';
    const path = () => join(root, decodeURIComponent(url.replace(/^.*?\/tex\//, 'tex/')));
    if (/\/tex\/[^/]+\/.*\.data\.gz$/.test(url)) {
      if (!existsSync(path())) return next();
      res.setHeader('Content-Type', 'application/gzip');
      return res.end(readFileSync(path()));
    }
    if (!/\/tex\/[^/]+\/api\//.test(url)) return next();
    if (existsSync(path())) { req.url = url; return next(); }
    res.statusCode = 404; res.end('nicht im Bündel');
  };
  return {
    name: 'matperfekt-tex-404',
    configureServer(server) { server.middlewares.use(handler(server.config.publicDir)); },
    configurePreviewServer(server) { server.middlewares.use(handler(join(server.config.root, server.config.build.outDir))); },
  };
}
