// LaTeX im Browser: pdfLaTeX aus TeX Live 2026 als WebAssembly (Siglum, MIT, https://github.com/SiglumProject/siglum).
// Siglum rechnet in einem eigenen Web Worker; die Oberfläche bleibt bedienbar. Die Laufzeit liegt unter public/tex/<servedId>/
// (scripts/fetch-tex.mjs) und wird erst geladen, wenn das erste Paper übersetzt wird. Siglum legt WASM, Bündel und Pakete selbst
// im Browser ab (Cache API, OPFS, IndexedDB); danach geht es ohne Netz. Pakete, die nicht im Bündel sind, fragt Siglum unter
// tex/<servedId>/api/texlive/<paket> nach: auf dem Server reicht nginx sie an den Paketproxy weiter (deploy/server/README.md).
import type { SiglumCompiler as Compiler } from '@siglum/engine';
import { extraBibStyle } from './bib-styles';
import workerUrl from '@siglum/engine/worker?url';

declare const __TEX_RELEASE__: string;

export interface TexResult {
  ok: boolean;
  pdf?: Uint8Array;
  log: string;
  /** Laufzeit in ms */
  ms: number;
  /** SyncTeX der Hauptdatei (unkomprimiert, paper/synctex.ts) */
  synctex?: string;
}

/** Ort der Laufzeit (relativ zur App, auch unter /matperfekt/) */
export const texBase = () => new URL(`tex/${__TEX_RELEASE__}`, document.baseURI).href;

let compiler: Promise<Compiler> | undefined;
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<(stage: string, detail: string) => void>();
/** Fortschritt beim ersten Laden (Statuszeile) */
export const onTexProgress = (f: (stage: string, detail: string) => void) => { listeners.add(f); return () => listeners.delete(f); };

async function create(): Promise<Compiler> {
  const { SiglumCompiler } = await import('@siglum/engine');
  // Siglum legt Bündel und Zwischenstände im Browser unter einer Kennung ab, die es nur aus „…/releases/<Kennung>/“ in der
  // Adresse liest (sonst immer „tl2026-r1“: ein neues Format, z. B. mit deutscher Silbentrennung, käme nie an). Darum diese
  // Form; beim Abruf fällt „releases/<Kennung>/../..“ weg (Punktsegmente), es bleibt tex/<Kennung>/.
  const base = `${texBase()}/releases/${__TEX_RELEASE__}/../..`;
  const c = new SiglumCompiler({
    workerUrl, wasmUrl: `${base}/wasm/busytex.wasm`, jsUrl: `${base}/wasm/busytex.js`, bundlesUrl: base, ctanProxyUrl: base, xzwasmUrl: `${base}/xzwasm.js`,
    // Bündel ganz laden statt Bereichsabrufe aus .raw: so liegen sie danach vollständig im Browser (offline)
    enableLazyFS: false, maxRetries: 8,
    onProgress: (s, d) => { for (const f of listeners) f(s, d); },
  });
  await c.init();
  return c;
}

/** Siglum laden (einmal); wirft, wenn die Laufzeit fehlt */
export function texCompiler(): Promise<Compiler> {
  compiler ??= create().catch(e => { compiler = undefined; throw e; });
  return compiler;
}

/** Siglum lädt Pakete vorab, die es in \\usepackage/\\RequirePackage der Quellen findet. Was erst ein Paket zur Laufzeit lädt
 *  (z. B. babel-german für die Option ngerman), nennt diese zusätzliche Datei; sie wird nie eingebunden und nicht exportiert. */
export const PRELOAD_FILE = 'matperfekt-pakete.sty';
const preload = (packages: string[]) => `% Von MatPerfekt erzeugt: nur damit Siglum diese TeX-Live-Pakete vorab lädt\n${packages.map(p => `\\RequirePackage{${p}}`).join('\n')}\n`;

/** Übersetzt ein Projekt: Hauptdatei und alle weiteren Dateien (Pfade relativ zum Ordner der Hauptdatei). Läufe nacheinander.
 *  packages: TeX-Live-Pakete, die vorab geladen werden sollen (Vorlagenprofil). */
export function compileTex(main: string, source: string, files: Record<string, string | Uint8Array>, packages: string[] = []): Promise<TexResult> {
  if (packages.length) files = { ...files, [PRELOAD_FILE]: preload(packages) };
  const run = queue.then(async () => {
    const c = await texCompiler(), t0 = performance.now();
    // BibTeX-Stil außerhalb der Bündel (bib-styles.ts): liegt unverändert unter tex/<Kennung>/bst/, geht als Projektdatei mit
    const bst = extraBibStyle(source);
    if (bst && !(`${bst}.bst` in files)) {
      const r = await fetch(`${texBase()}/bst/${bst}.bst`);
      if (r.ok) files = { ...files, [`${bst}.bst`]: await r.text() };
    }
    const r = await c.compile(source, { engine: 'pdflatex', mainFile: main, additionalFiles: files });
    const ms = performance.now() - t0;
    return r.success ? { ok: true, pdf: new Uint8Array(r.pdf), log: r.log ?? '', ms, synctex: r.syncTexData ?? undefined } : { ok: false, log: r.log || r.error || 'Fehler ohne Protokoll', ms, pdf: undefined };
  });
  queue = run.catch(() => undefined);
  return run;
}
