/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  // @klaus-liebler/ui-shell kommt per file:-Link aus ../../npm-packages: lit nur einmal bündeln
  resolve: { dedupe: ['lit', 'lit-html', '@lit/reactive-element'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 5000 },
  // Der Skript-Worker lädt dotnet.js per dynamischem import(): nur mit ES-Modul-Workern möglich
  worker: { format: 'es' },
  // Die Tests laden die .NET-Laufzeit (test/core.ts): das dauert beim ersten Mal einige Sekunden
  test: { testTimeout: 30000 },
});
