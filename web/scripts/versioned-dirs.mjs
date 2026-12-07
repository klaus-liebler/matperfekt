// Versionierte Ordner unter public/ (dotnet/<12 hex>, firmware/esp32s3/<8 hex>, firmware/mega2560/<8 hex>): Jeder Neubau legt einen neuen Ordner an und
// löscht den alten. Der Entwicklungsserver kennt die Kennung aber nur vom Start (define in vite.config.ts). Damit eine offene
// Seite nach `npm run build:dotnet` oder `copy:firmware` weiterläuft, leitet er Anfragen an eine alte Kennung auf die aktuelle um.
import { existsSync, readdirSync } from 'node:fs';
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
