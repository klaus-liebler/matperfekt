/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  // @klaus-liebler/ui-shell kommt per file:-Link aus ../../npm-packages: lit nur einmal bündeln
  resolve: { dedupe: ['lit', 'lit-html', '@lit/reactive-element'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 5000 },
  // Der Skript-Worker lädt dotnet.js per dynamischem import(): nur mit ES-Modul-Workern möglich
  worker: { format: 'es' },
  // MP_SIM_FIXTURES=<Ordner>: Läufe des TypeScript-Simulators als Referenz für den C#-Kern aufzeichnen
  test: { setupFiles: process.env.MP_SIM_FIXTURES ? ['test/sim-record.ts'] : [] },
});
