// LaTeX im Browser: pdfLaTeX aus TeX Live 2026 als WebAssembly (Siglum, MIT, https://github.com/SiglumProject/siglum).
// Siglum rechnet in einem eigenen Web Worker; die Oberfläche bleibt bedienbar. Die Laufzeit liegt unter public/tex/<servedId>/
// (scripts/fetch-tex.mjs); preloadTex lädt sie im Hintergrund, sobald ein LaTeX-Dokument geöffnet wird (texStatus: Fortschritt).
// Siglum legt WASM, Bündel und Pakete selbst
// im Browser ab (Cache API, OPFS, IndexedDB); danach geht es ohne Netz. Pakete, die nicht im Bündel sind, fragt Siglum unter
// tex/<servedId>/api/texlive/<paket> nach: auf dem Server reicht nginx sie an den Paketproxy weiter (deploy/server/README.md).
import type { SiglumCompiler as Compiler } from '@siglum/engine';
import { extraBibStyle } from './bib-styles';
import { DownloadSum, trackedFetch, type DownloadEvent } from './tex-download';
import workerUrl from '@siglum/engine/worker?url';
import texRuntime from '../../scripts/tex-runtime.json';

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

// ── Zustand der Laufzeit (PDF-Ansicht, Statusleiste) ──
/** idle: nicht im Browser; loading: lädt (Bytes); ready: geladen (offline); error: Laden fehlgeschlagen */
export interface TexStatus { state: 'idle' | 'loading' | 'ready' | 'error'; loaded: number; total: number; error?: string }
let status: TexStatus = { state: 'idle', loaded: 0, total: 0 };
const statusListeners = new Set<(s: TexStatus) => void>();
export const texStatus = () => status;
export const onTexStatus = (f: (s: TexStatus) => void) => { statusListeners.add(f); return () => statusListeners.delete(f); };
function setStatus(s: Partial<TexStatus>) { status = { ...status, ...s }; for (const f of statusListeners) f(status); }

/** Merker: diese Fassung der Laufzeit war schon einmal vollständig geladen */
const READY_KEY = 'matperfekt.tex.ready';
const wasmUrl = () => `${texBase()}/releases/${__TEX_RELEASE__}/../../wasm/busytex.wasm`;
/** Schon im Browser? (Merker und Wasm im Cache von Siglum) → sofort „bereit“ */
export async function texCached(): Promise<boolean> {
  try {
    if (localStorage.getItem(READY_KEY) !== __TEX_RELEASE__ || typeof caches === 'undefined') return false;
    return !!(await (await caches.open('siglum-wasm-tl2026-v2')).match(wasmUrl()));
  } catch { return false; }
}
void texCached().then(c => { if (c && status.state === 'idle') setStatus({ state: 'ready' }); });

const downloads = new DownloadSum(texRuntime.skipBundles);
let lowPriority = false, statusTimer: ReturnType<typeof setTimeout> | undefined;
function downloaded(e: DownloadEvent) {
  downloads.add(e);
  if (status.state === 'ready' && !e.done) setStatus({ state: 'loading' }); // neues Paket während des Übersetzens
  if (status.state !== 'loading') return;
  statusTimer ??= setTimeout(() => { statusTimer = undefined; if (status.state === 'loading') setStatus({ loaded: downloads.loaded, total: downloads.total }); }, 100);
}
let tracking = false;
/** fetch im Hauptthread einmal umhängen (nur Adressen der Laufzeit) */
function track() {
  if (tracking) return;
  tracking = true;
  globalThis.fetch = trackedFetch(globalThis.fetch.bind(globalThis), texPrefix(), downloaded, () => lowPriority);
}
const texPrefix = () => new URL(`${texBase()}/`).href;
/** Siglum bricht ab, wenn BibTeX nicht mit 0 endet. BibTeX endet aber schon bei Warnungen (z. B. „empty year“) mit 1 und hat
 *  die .bbl geschrieben; erst 2 (Fehler) und 3 (fatal) sind Abbrüche. Darum: erst ab 2 abbrechen (FCU-Paper, 17.12.2026). */
const BIBTEX_EXIT = ['if (bib.exit_code !== 0) {', 'if (bib.exit_code > 1) {'] as const;
export function patchSiglumWorker(code: string): string {
  if (!code.includes(BIBTEX_EXIT[0])) { console.warn('Siglum-Worker: Stelle für den BibTeX-Exitcode nicht gefunden (neue Fassung?); BibTeX-Warnungen brechen ab'); return code; }
  return code.replace(BIBTEX_EXIT[0], BIBTEX_EXIT[1]);
}
/** Worker von Siglum (klassisch): Quelltext holen, BibTeX-Exitcode korrigieren, Downloads zählen (BroadcastChannel) */
async function trackedWorker(url: string): Promise<string> {
  const source = patchSiglumWorker(await (await fetch(url)).text());
  let head = '';
  if (typeof BroadcastChannel !== 'undefined') {
    const chan = `matperfekt-tex-${Math.random().toString(36).slice(2)}`;
    new BroadcastChannel(chan).onmessage = e => downloaded(e.data as DownloadEvent);
    head = `const __b = new BroadcastChannel(${JSON.stringify(chan)});
self.fetch = (${trackedFetch.toString()})(self.fetch.bind(self), ${JSON.stringify(texPrefix())}, e => __b.postMessage(e), () => true);
`;
  }
  return URL.createObjectURL(new Blob([head, ';\n', source], { type: 'text/javascript' }));
}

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
  track();
  const c = new SiglumCompiler({
    workerUrl: await trackedWorker(workerUrl), wasmUrl: `${base}/wasm/busytex.wasm`, jsUrl: `${base}/wasm/busytex.js`, bundlesUrl: base, ctanProxyUrl: base, xzwasmUrl: `${base}/xzwasm.js`,
    // Bündel ganz laden statt Bereichsabrufe aus .raw: so liegen sie danach vollständig im Browser (offline)
    enableLazyFS: false, maxRetries: 8,
    onProgress: (s, d) => { for (const f of listeners) f(s, d); },
  });
  await c.init();
  return c;
}

/** Siglum laden (einmal); wirft, wenn die Laufzeit fehlt */
export function texCompiler(): Promise<Compiler> {
  if (!compiler && status.state !== 'ready') { downloads.clear(); setStatus({ state: 'loading', loaded: 0, total: 0, error: undefined }); }
  compiler ??= create().catch(e => {
    compiler = undefined;
    setStatus({ state: 'error', error: (e as Error).message });
    throw e;
  });
  return compiler;
}

let preloading: Promise<void> | undefined;
let lastPreload: Parameters<typeof preloadTex> | undefined;
/** Laufzeit im Hintergrund laden (niedrige Priorität): Siglum starten und eine Probeseite mit der Präambel des Dokuments übersetzen,
 *  damit auch Bündel und Pakete dieses Dokuments ankommen. Übersetzen währenddessen wartet in der Schlange und läuft danach. */
export function preloadTex(source: string, files: Record<string, string | Uint8Array>, packages: string[] = []): Promise<void> {
  lastPreload = [source, files, packages];
  if (preloading || status.state === 'ready') return preloading ?? Promise.resolve();
  const p = (async () => {
    if (await texCached()) { setStatus({ state: 'ready' }); return; }
    downloads.clear();
    setStatus({ state: 'loading', loaded: 0, total: 0, error: undefined });
    await new Promise<void>(r => (globalThis.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1)))(() => r(), { timeout: 1500 }));
    lowPriority = true;
    try {
      const pre = source.split('\\begin{document}')[0];
      const probe = /\\documentclass/.test(pre) ? `${pre}\\begin{document}\nx\n\\end{document}\n` : '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n';
      await compileTex('matperfekt-vorladen.tex', probe, files, packages);
      if (downloads.failed.length) throw new Error(`nicht geladen: ${downloads.failed.slice(0, 3).join(', ')}`);
      try { localStorage.setItem(READY_KEY, __TEX_RELEASE__); } catch { /* privat */ }
      setStatus({ state: 'ready', loaded: downloads.loaded, total: downloads.total });
    } catch (e) {
      if (status.state !== 'error') setStatus({ state: 'error', error: (e as Error).message });
    } finally { lowPriority = false; }
  })();
  preloading = p.finally(() => { preloading = undefined; });
  return preloading;
}
/** Nach einem Fehler: noch einmal laden */
export function retryTex(): Promise<void> {
  setStatus({ state: 'idle', error: undefined });
  return lastPreload ? preloadTex(...lastPreload) : texCompiler().then(() => setStatus({ state: 'ready' }), () => undefined);
}

/** Siglum lädt Pakete vorab, die es in \\usepackage/\\RequirePackage der Quellen findet. Was erst ein Paket zur Laufzeit lädt
 *  (z. B. babel-german für die Option ngerman), nennt diese zusätzliche Datei; sie wird nie eingebunden und nicht exportiert. */
export const PRELOAD_FILE = 'matperfekt-pakete.sty';
const preload = (packages: string[]) => `% Von MatPerfekt erzeugt: nur damit Siglum diese TeX-Live-Pakete vorab lädt\n${packages.map(p => `\\RequirePackage{${p}}`).join('\n')}\n`;

/** babel-Sprachen → TeX-Live-Paket mit der .ldf. babel lädt sie erst zur Laufzeit (aus den Optionen von babel oder der Klasse);
 *  fehlt die Datei, meldet babel „Unknown option 'ngerman'“ statt „Datei nicht gefunden“, und Siglum lädt nichts nach.
 *  aale.sty setzt ngerman so in die Klassenoptionen (\@classoptionslist) – ohne Vorlagenprofil fehlte babel-german (17.12.2026). */
const BABEL_LANGS: [RegExp, string][] = [
  [/(?<![A-Za-z@])(n?german|n?austrian|n?swissgerman|ngermanb|germanb)(?![A-Za-z])/, 'babel-german'],
  [/(?<![A-Za-z@])(english|british|american|USenglish|UKenglish|canadian|australian|newzealand)(?![A-Za-z])/, 'babel-english'],
  [/(?<![A-Za-z@])(french|francais|acadian)(?![A-Za-z])/, 'babel-french'],
  [/(?<![A-Za-z@])(spanish)(?![A-Za-z])/, 'babel-spanish'],
  [/(?<![A-Za-z@])(italian)(?![A-Za-z])/, 'babel-italian'],
  [/(?<![A-Za-z@])(dutch)(?![A-Za-z])/, 'babel-dutch'],
];
/** Sprachpakete für babel aus Hauptdatei und .sty/.cls des Projekts (nur Dateien, die babel laden oder Klassenoptionen setzen) */
export function babelPackages(source: string, files: Record<string, string | Uint8Array>): string[] {
  const texts = [source, ...Object.entries(files).filter(([n, v]) => typeof v === 'string' && /\.(sty|cls|tex)$/i.test(n)).map(([, v]) => v as string)]
    .filter(t => /\{babel\}|\\(usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*\bbabel\b|@classoptionslist|\\documentclass\[/.test(t));
  // Optionen in eckigen Klammern und die Klassenoptionen, die eine .sty selbst setzt
  const opts = texts.flatMap(t => [...t.matchAll(/\\(?:documentclass|usepackage|RequirePackage|PassOptionsToPackage)\s*\[([^\]]*)\]|@classoptionslist\{([^}]*)\}|\{([^{}]*)\}\{babel\}/g)].map(m => m[1] ?? m[2] ?? m[3] ?? ''));
  return BABEL_LANGS.filter(([re]) => opts.some(o => re.test(o))).map(([, p]) => p);
}

/** Kommentare (todonotes, paper/todo.ts): todonotes lädt TikZ (Paket pgf) und xcolor erst zur Laufzeit; nicht im Bündel,
 *  darum vorab nennen, sobald die Hauptdatei todonotes lädt – auch ohne Vorlagenprofil */
export function todoPackages(source: string): string[] {
  return /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\btodonotes\b/.test(source) ? ['todonotes', 'pgf', 'xcolor'] : [];
}

/** Übersetzt ein Projekt: Hauptdatei und alle weiteren Dateien (Pfade relativ zum Ordner der Hauptdatei). Läufe nacheinander.
 *  packages: TeX-Live-Pakete, die vorab geladen werden sollen (Vorlagenprofil). */
export function compileTex(main: string, source: string, files: Record<string, string | Uint8Array>, packages: string[] = []): Promise<TexResult> {
  packages = [...new Set([...packages, ...babelPackages(source, files), ...todoPackages(source)])];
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
    // Ein Lauf ohne Vorladen (z. B. nach einem Fehler) hat die Laufzeit jetzt auch
    if (status.state === 'loading' && !preloading && !downloads.running && !downloads.failed.length) { try { localStorage.setItem(READY_KEY, __TEX_RELEASE__); } catch { /* privat */ } setStatus({ state: 'ready' }); }
    return r.success ? { ok: true, pdf: new Uint8Array(r.pdf), log: r.log ?? '', ms, synctex: r.syncTexData ?? undefined } : { ok: false, log: r.log || r.error || 'Fehler ohne Protokoll', ms, pdf: undefined };
  });
  queue = run.catch(() => undefined);
  return run;
}
