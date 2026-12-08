/// <reference types="vitest/config" />
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { staleVersionRedirect } from './scripts/versioned-dirs.mjs';

// .NET-Laufzeit liegt in public/dotnet/<Kennung>/_framework (scripts/copy-dotnet.mjs): neue Fassung, neuer Ordner
const dotnetRoot = new URL('./public/dotnet/', import.meta.url);
const dotnetId = existsSync(dotnetRoot) ? readdirSync(dotnetRoot).find(d => /^[0-9a-f]{12}$/.test(d)) : undefined;
// Firmware zum Flashen aus der App: public/firmware/<Ordner>/<Kennung>/manifest.json (scripts/copy-firmware.mjs, copy-firmware-mega.mjs,
// copy-firmware-g431.mjs; Ordner: Board.firmware in src/engine/boards.ts)
const shipped = (board: string) => {
  const root = new URL(`./public/firmware/${board}/`, import.meta.url);
  const id = existsSync(root) ? readdirSync(root).find(d => /^[0-9a-f]{8}$/.test(d)) : undefined;
  return id ? { manifest: `firmware/${board}/${id}/manifest.json`, firmware: JSON.parse(readFileSync(new URL(`${id}/manifest.json`, root), 'utf8')).firmware as string } : { manifest: '', firmware: '' };
};
const esp = shipped('esp32s3'), mega = shipped('mega2560'), g431 = shipped('stm32g431');

export default defineConfig({
  base: './',
  // Neubau der .NET-Laufzeit oder Firmware bei laufendem Entwicklungsserver: alte Kennung auf die neue umleiten
  plugins: [staleVersionRedirect(fileURLToPath(new URL('./public/', import.meta.url)))],
  define: {
    __DOTNET_DIR__: JSON.stringify(dotnetId ? `dotnet/${dotnetId}/_framework/` : 'dotnet/_framework/'),
    __FIRMWARE_MANIFEST__: JSON.stringify(esp.manifest),
    __FIRMWARE__: JSON.stringify(esp.firmware),
    __FIRMWARES__: JSON.stringify({ esp32s3: esp, mega2560: mega, stm32g431: g431 }),
  },
  // @klaus-liebler/ui-shell kommt per file:-Link aus ../../npm-packages: lit nur einmal bündeln
  resolve: { dedupe: ['lit', 'lit-html', '@lit/reactive-element'] },
  // Beispiele aus ../docs werden eingebettet (src/script/doc-examples.ts): im Entwicklungsserver lesbar machen
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../docs'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 5000 },
  // Der Skript-Worker lädt dotnet.js per dynamischem import(): nur mit ES-Modul-Workern möglich
  worker: { format: 'es' },
  // Die Tests laden die .NET-Laufzeit (test/core.ts): das dauert beim ersten Mal einige Sekunden
  test: { testTimeout: 30000 },
});
