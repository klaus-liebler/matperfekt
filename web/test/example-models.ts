// Alle Beispielmodelle aus examples/ (modelle/, schwebekörper/ …, ohne html/): Pfad im Beispielordner → Modell
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from '../src/model-io';
import type { Model } from '../src/engine/model';

export const EXAMPLES_DIR = resolve(import.meta.dirname, '../../examples');
/** Pfade der Modelle relativ zu examples/, z. B. „modelle/tank.mpm.json“, „schwebekörper/handbetrieb.mpm.json“ */
export const exampleModelFiles = (): string[] => readdirSync(EXAMPLES_DIR, { recursive: true }).map(f => String(f).replaceAll('\\', '/'))
  .filter(f => f.endsWith('.mpm.json') && !f.startsWith('html/')).sort();
export const exampleModels = (): Record<string, Model> =>
  Object.fromEntries(exampleModelFiles().map(f => [f, parse(readFileSync(resolve(EXAMPLES_DIR, f), 'utf8')).model]));
