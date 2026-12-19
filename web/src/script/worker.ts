// Web Worker für C#-Skripte: eigene .NET-Laufzeit mit Roslyn, eigener Simulator.
// Der Haupt-Thread bleibt bedienbar, und ein hängendes Skript lässt sich mit terminate() abbrechen.
// dotnet.js hält einen Worker, der schon onmessage gesetzt hat, für einen pthread-Worker der Laufzeit und
// wartet dann ewig auf deren Startnachricht. Als "Sidecar" startet es eine eigene, vollständige Laufzeit.
(globalThis as { dotnetSidecar?: boolean }).dotnetSidecar = true;

import { advanceIn, linearizeIn, simulateIn, startIn, tuneIn } from '../engine/sim-core';
import { conserveVariables, restoreVariables, stateOf, dispatchUi, loadDotnet, assistCSharp, checkCSharpScript, compileCSharp, CS_PREFIX, evaluateCSharp, runCSharpScript, setDotnetBase, setLoadReporter, storeSeries, dispatchCan, type CanResult, type LoadState, type CompileResult, syncEvaluator, type Assist, type AssistKind, type ScriptResult, type CompiledScript } from '../csharp/dotnet';
import { replaceBlocks } from '../engine/library';
import type { Values } from '../engine/expressions';
import type { Model } from '../engine/model';
import type { BlockType } from '../engine/block';
import type { CanState } from '../can/script-link';
import { createScriptHost, type Figure, type HostIO, type PaperOp, type UiUpdate, type Variable, DRAW_OPS } from './host';

/** figures: offene Diagramme, in die ein Abschnitt oder Befehl weiterzeichnet */
export type ToWorker = { type: 'check'; id: number; source: string; base: string } | Run
  /** IntelliSense */
  | { type: 'assist'; id: number; kind: AssistKind; source: string; position: number; blocks: boolean; base: string }
  /** Blockparameter berechnen */
  | { type: 'evaluate'; id: number; expressions: string[]; base: string }
  /** Signale einer Simulation als Variablen speichern */
  | { type: 'store'; t: number[]; series: Record<string, number[]>; base: string; state?: { name: string; json: string } }
  /** Anfangszustand eines Modells aus einer Variablen (SimState) */
  | { type: 'state-of'; id: number; name: string; base: string }
  /** C#-Blöcke übersetzen (Code-Editor); die Blöcke gelten danach auch für Skripte */
  | { type: 'compile'; id: number; source: string; base: string }
  /** Bedienung eines interaktiven Skripts (Ui.Dispatch): {"values": …, "press": …, "tick": dt} */
  | { type: 'dispatch'; id: number; json: string }
  /** Bündel der CAN-Messung (can/script-link.ts); ohne json: Das Skript an der Messung ist zu Ende */
  | { type: 'can'; json?: string }
  /** Workspace übergeben (Tutorial → MatPerfekt): Variablen des letzten Laufs als JSON */
  | { type: 'conserve'; id: number }
  /** Variablen einer Übergabe in den Workspace legen */
  | { type: 'restore'; id: number; json: string; base: string };
/** models: Modelle des Projekts nach Pfad, nur wenn das Skript Sim(…) oder Linearize(…) aufruft */
/** files: Textdateien des Projekts (data-files.ts), nur wenn das Skript Dateien liest; canWrite: ein Projektordner ist offen */
export type Run = { type: 'run'; mode: 'script' | 'profile' | 'section' | 'command' | 'live'; source: string; base: string; current: Model; csharp: string; figures: Figure[]; models?: Record<string, Model>;
  files?: Record<string, string>; canWrite?: boolean;
  /** Ein LaTeX-Paper ist offen: Paper.… geht (paper/paper-link.ts) */
  paper?: boolean;
  /** Befehl, der eine App startet (Ribbon „Apps“): vorher Bedienelemente und Diagramme vergessen wie bei einem Skript */
  fresh?: boolean;
  /** Zustand der offenen CAN-Messung, dann gehen Can, CanOpen, Obd, Uds, Isobus */
  can?: CanState;
  /** vorübersetzt (Tutorial-Versuch): läuft ohne Roslyn-Übersetzung, wenn die Skript-API passt */
  compiled?: CompiledScript };
export type FromWorker =
  | { type: 'progress'; text: string }
  /** .NET/Roslyn wird nachgeladen (Ladeanzeige im Haupt-Thread) */
  | { type: 'loading'; state: LoadState }
  | { type: 'compiled'; id: number; result: CompileResult; types: BlockType[] }
  | { type: 'print'; text: string; kind?: 'info' | 'error'; line?: number }
  /** Writematrix … : Datei in den Projektordner schreiben */
  | { type: 'write'; path: string; text: string | Uint8Array }
  /** Paper.Value/Table/Figure/Compile: sammelt der Haupt-Thread bis zum Ende des Laufs */
  | { type: 'paper'; op: PaperOp }
  /** update: das Skript hat mit CurrentModel() das offene Modell gelesen und gibt es geändert zurück */
  | { type: 'show'; model: Model; update: boolean }
  | { type: 'vars'; vars: Variable[] }
  | { type: 'profile'; lines: [number, number, number][] }
  | { type: 'checked'; id: number; result: ScriptResult }
  | { type: 'assisted'; id: number; result: Assist | null }
  | { type: 'evaluated'; id: number; values: Values }
  | { type: 'done'; result: ScriptResult; figures: Figure[] }
  /** Drawnow mitten im Lauf: Zwischenstand der Diagramme */
  | { type: 'figures'; figures: Figure[] }
  /** Bedienelemente, Messwerte, Linienschreiber, Flächen eines interaktiven Skripts */
  | { type: 'ui'; updates: UiUpdate[] }
  /** Antwort auf dispatch; figures nur, wenn neu gezeichnet wurde */
  | { type: 'dispatched'; id: number; error?: string; figures?: Figure[] }
  /** Aufträge an die CAN-Messung; can-answered: das letzte Bündel ist verarbeitet */
  | { type: 'can'; ops: string }
  | { type: 'can-answered'; result: CanResult; figures?: Figure[] }
  | { type: 'failed'; message: string; stack?: string }
  /** Antwort auf conserve: JSON (Api/WorkspaceTransfer.cs) oder Fehlermeldung */
  | { type: 'conserved'; id: number; json?: string; error?: string }
  /** Antwort auf restore: Namen der übernommenen Variablen */
  | { type: 'restored'; id: number; names: string[]; error?: string }
  /** Antwort auf state-of: JSON des Zustands oder Fehlermeldung */
  | { type: 'state'; id: number; json?: string; error?: string };

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
setLoadReporter(state => post({ type: 'loading', state }));
let compiledBlocks: string | undefined;
/** Verbindung des letzten Laufs: Rückrufe aus Interact/Live brauchen dieselbe (Simulieren, Ausgabe …) */
let lastIo: HostIO | undefined;
/** Diagramme des letzten Laufs: Takte (Live) ändern Gruppen und wachsende Linien darin */
let lastFigures: Figure[] = [];
/** Ops, die Diagramme ändern (dann gehen sie mit der Antwort auf dispatch zurück) */
const DRAWS = DRAW_OPS;

/** Pause(s) im Lauf: warten, ohne den Worker freizugeben (das Skript läuft synchron) */
function busyWait(seconds: number) {
  const end = performance.now() + Math.min(10, Math.max(0, seconds)) * 1000;
  while (performance.now() < end) { /* warten */ }
}

/** Drawnow: höchstens etwa 30 Zwischenstände je Sekunde */
function throttled(send: (f: Figure[]) => void) {
  let last = -Infinity;
  return (f: Figure[]) => { const now = performance.now(); if (now - last >= 33) { last = now; send(f); } };
}

/** Die C#-Blöcke des Projekts auch hier übersetzen, damit Skripte sie nutzen können. */
async function ensureBlocks(source: string) {
  if (!source.trim() || source === compiledBlocks) return;
  compiledBlocks = source;
  const { result, types } = await compileCSharp(source, text => post({ type: 'progress', text }));
  if (result.success) replaceBlocks(CS_PREFIX, types);
  else post({ type: 'print', kind: 'info', text: 'Hinweis: Die C#-Blöcke ließen sich nicht übersetzen und stehen im Skript nicht zur Verfügung.' });
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type === 'check') {
    setDotnetBase(msg.base);
    const result = await checkCSharpScript(msg.source).catch(() => undefined);
    if (result) post({ type: 'checked', id: msg.id, result });
    return;
  }
  if (msg.type === 'assist') {
    setDotnetBase(msg.base);
    post({ type: 'assisted', id: msg.id, result: await assistCSharp(msg.kind, msg.source, msg.position, msg.blocks).catch(() => null) });
    return;
  }
  if (msg.type === 'evaluate') {
    setDotnetBase(msg.base);
    const values = await evaluateCSharp(msg.expressions).catch(err => new Map(msg.expressions.map(x => [x, { scalar: false, error: (err as Error).message }])));
    post({ type: 'evaluated', id: msg.id, values });
    return;
  }
  if (msg.type === 'compile') {
    setDotnetBase(msg.base);
    try {
      const { result, types } = await compileCSharp(msg.source, text => post({ type: 'progress', text }));
      if (result.success) { compiledBlocks = msg.source; replaceBlocks(CS_PREFIX, types); }
      post({ type: 'compiled', id: msg.id, result, types });
    } catch (err) { post({ type: 'failed', message: (err as Error).message }); }
    return;
  }
  if (msg.type === 'store') {
    setDotnetBase(msg.base);
    await storeSeries(msg.t, msg.series, (op, json) => { if (op === 'vars') post({ type: 'vars', vars: JSON.parse(json).vars }); return 'null'; }, msg.state)
      .catch(err => post({ type: 'print', kind: 'error', text: `To Workspace: ${(err as Error).message}` }));
    return;
  }
  if (msg.type === 'state-of') {
    setDotnetBase(msg.base);
    try { post({ type: 'state', id: msg.id, json: await stateOf(msg.name) }); }
    catch (err) { post({ type: 'state', id: msg.id, error: (err as Error).message }); }
    return;
  }
  if (msg.type === 'conserve') {
    try { post({ type: 'conserved', id: msg.id, json: await conserveVariables() }); }
    catch (err) { post({ type: 'conserved', id: msg.id, error: (err as Error).message }); }
    return;
  }
  if (msg.type === 'restore') {
    setDotnetBase(msg.base);
    try { post({ type: 'restored', id: msg.id, names: await restoreVariables(msg.json, (op, json) => { if (op === 'vars') post({ type: 'vars', vars: JSON.parse(json).vars }); return 'null'; }) }); }
    catch (err) { post({ type: 'restored', id: msg.id, names: [], error: (err as Error).message }); }
    return;
  }
  if (msg.type === 'dispatch') {
    if (!lastIo) { post({ type: 'dispatched', id: msg.id, error: 'Es ist noch kein Skript gelaufen' }); return; }
    // Weiter in den Diagrammen des Laufs (Hgtransform, Animatedline); der erste Plot ersetzt sie wie bisher
    let drew = false;
    const io: HostIO = { ...lastIo, ui: updates => post({ type: 'ui', updates }), drawnow: undefined, pause: undefined };
    const { host, figures } = createScriptHost(io, lastFigures);
    const error = await dispatchUi(msg.json, (op, json) => { if (DRAWS.has(op)) drew = true; return host(op, json); }).catch(e => (e as Error).message);
    lastIo.session = io.session;   // Start(modell) in Live, Interact oder einem Knopf gilt auch für die nächsten Takte
    lastFigures = figures;
    post({ type: 'dispatched', id: msg.id, error: error || undefined, figures: drew ? figures : undefined });
    return;
  }
  if (msg.type === 'can') {
    if (!lastIo) return;
    let drew = false;
    const io: HostIO = { ...lastIo, drawnow: undefined, pause: undefined };
    const { host, figures } = createScriptHost(io, lastFigures);
    const result = await dispatchCan(msg.json, (op, json) => { if (DRAWS.has(op)) drew = true; return host(op, json); }).catch(e => ({ error: (e as Error).message, line: -1, stopped: false }));
    lastIo.session = io.session;
    lastFigures = figures;
    if (msg.json !== undefined) post({ type: 'can-answered', result, figures: drew ? figures : undefined });
    return;
  }
  if (msg.type !== 'run') return;
  try {
    setDotnetBase(msg.base);
    await ensureBlocks(msg.csharp);
    // Vorübersetzte Skripte (Tutorials) laufen ohne Roslyn; Ausdrücke in Blockparametern gibt es dort nicht
    const evaluate = msg.compiled ? undefined : await syncEvaluator(), dn = await loadDotnet();
    let update = false;
    const io: HostIO = {
      evaluate,
      simulate: m => simulateIn(dn, m),
      start: m => startIn(dn, m),
      advance: steps => advanceIn(dn, steps),
      tune: m => tuneIn(dn, m),
      linearize: (m, spec) => linearizeIn(dn, m, spec),
      print: (text, line) => post({ type: 'print', text, line }),
      show: model => post({ type: 'show', model, update }),
      current: () => { update = true; return msg.current; },
      vars: vars => post({ type: 'vars', vars }),
      profile: lines => post({ type: 'profile', lines }),
      ui: updates => post({ type: 'ui', updates }),
      can: msg.can && (ops => post({ type: 'can', ops })),
      drawnow: throttled(figures => post({ type: 'figures', figures })),
      pause: busyWait,
      models: msg.models,
      files: msg.files ?? {},
      writeFile: msg.canWrite ? (path, text) => post({ type: 'write', path, text }) : undefined,
      paper: msg.paper ? op => post({ type: 'paper', op }) : undefined,
    };
    lastIo = io;
    if (msg.fresh) dn.ResetUi();
    if (msg.can) dn.CanStart(JSON.stringify(msg.can), msg.mode !== 'command' || !!msg.fresh);
    const { host, figures } = createScriptHost(io, msg.figures);
    const result = await runCSharpScript(msg.source, host, text => post({ type: 'progress', text }), msg.mode === 'command' ? 'RunCommand' : msg.mode === 'profile' ? 'RunProfile' : msg.mode === 'live' ? 'RunLive' : 'RunScript', msg.compiled);
    lastFigures = figures;
    post({ type: 'done', result, figures });
  } catch (err) {
    post({ type: 'failed', message: (err as Error).message, stack: (err as Error).stack });
  }
};
