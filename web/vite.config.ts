/// <reference types="vitest/config" />
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { staleVersionRedirect } from './scripts/versioned-dirs.mjs';

// .NET-Laufzeit liegt in public/dotnet/<Kennung>/_framework (scripts/copy-dotnet.mjs): neue Fassung, neuer Ordner
const dotnetRoot = new URL('./public/dotnet/', import.meta.url);
const dotnetId = existsSync(dotnetRoot) ? readdirSync(dotnetRoot).find(d => /^[0-9a-f]{12}$/.test(d)) : undefined;
// ESP32-S3-Firmware zum Flashen aus der App: public/firmware/esp32s3/<Kennung>/manifest.json (scripts/copy-firmware.mjs)
const firmwareRoot = new URL('./public/firmware/esp32s3/', import.meta.url);
const firmwareId = existsSync(firmwareRoot) ? readdirSync(firmwareRoot).find(d => /^[0-9a-f]{8}$/.test(d)) : undefined;
const firmware: string = firmwareId ? JSON.parse(readFileSync(new URL(`${firmwareId}/manifest.json`, firmwareRoot), 'utf8')).firmware : '';

export default defineConfig({
  base: './',
  // Neubau der .NET-Laufzeit oder Firmware bei laufendem Entwicklungsserver: alte Kennung auf die neue umleiten
  plugins: [staleVersionRedirect(fileURLToPath(new URL('./public/', import.meta.url)))],
  define: {
    __DOTNET_DIR__: JSON.stringify(dotnetId ? `dotnet/${dotnetId}/_framework/` : 'dotnet/_framework/'),
    __FIRMWARE_MANIFEST__: JSON.stringify(firmwareId ? `firmware/esp32s3/${firmwareId}/manifest.json` : ''),
    __FIRMWARE__: JSON.stringify(firmware),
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
