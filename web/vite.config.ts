/// <reference types="vitest/config" />
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import { existsSync, readdirSync } from 'node:fs';

// .NET-Laufzeit liegt in public/dotnet/<Kennung>/_framework (scripts/copy-dotnet.mjs): neue Fassung, neuer Ordner
const dotnetRoot = new URL('./public/dotnet/', import.meta.url);
const dotnetId = existsSync(dotnetRoot) ? readdirSync(dotnetRoot).find(d => /^[0-9a-f]{12}$/.test(d)) : undefined;

export default defineConfig({
  base: './',
  define: { __DOTNET_DIR__: JSON.stringify(dotnetId ? `dotnet/${dotnetId}/_framework/` : 'dotnet/_framework/') },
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
