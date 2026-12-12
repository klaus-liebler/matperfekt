// Lädt die .NET-WebAssembly-Laufzeit mit Roslyn (dotnet/MatPerfekt.Wasm) und beschreibt kompilierte C#-Blöcke
// als BlockTypes für Diagramm und Gerätecode. Gerechnet werden sie im Simulationskern (engine/sim-core.ts).
import type { BlockType } from '../engine/block';
import { DOTNET_DIR } from '../dotnet-dir';
import type { Evaluated, Values } from '../engine/expressions';

export interface Diagnostic { severity: 'error' | 'warning'; id: string; message: string; line: number; column: number; endLine: number; endColumn: number }
export interface ParamInfo { name: string; default: number; tunable: boolean }
export interface BlockInfo { type: string; name: string; category: string; directFeedthrough: boolean; inputs: string[]; outputs: string[]; params: ParamInfo[]; states: number;
  /** Bytecode für das Gerät (Base64) oder warum der Block dort nicht läuft (dotnet/MatPerfekt.Compiler/DeviceCode.cs) */
  device?: string | null; deviceError?: string | null }
export interface CompileResult { success: boolean; diagnostics: Diagnostic[]; blocks: BlockInfo[]; milliseconds: number }

export interface Interop {
  Compile(source: string): string;
  RunScript(source: string): string;
  RunCommand(source: string): string;
  RunProfile(source: string): string;
  /** wie RunScript, meldet vor Ausgaben die Zeile über host("at") (Live-Skript) */
  RunLive(source: string): string;
  CheckScript(source: string): string;
  Assist(kind: string, source: string, position: number, blocks: boolean): string;
  Evaluate(expressions: string): string;
  SetSeries(name: string, t: number[], y: number[]): void;
  /** Endzustand einer Simulation (SimState als JSON) als Variable; GetState: {"json"} oder {"error"} */
  SetState(name: string, json: string): void;
  GetState(name: string): string;
  /** Regler, Taster, Takt eines interaktiven Skripts (Api/Ui.cs). Antwort: leer oder Fehlermeldung */
  UiDispatch(json: string): string;
  /** Skript an der CAN-Messung (Api/CanLink.cs, can/script-link.ts): Zustand der Messung, Bündel (Antwort: CanResult), Ende */
  CanStart(state: string, fresh: boolean): void;
  CanDispatch(json: string): string;
  CanEnd(): void;
  /** Kennung der Skript-API und vorübersetzte Skripte (Tutorials, scripts/tutorial.mjs) */
  ScriptApiVersion(): string;
  RunCompiled(image: string): string;
  ReportVariables(): void;
  /** Bedienelemente und Rückrufe (Interact, Live) vergessen */
  ResetUi(): void;
  /** Workspace übergeben (Tutorial → MatPerfekt): Variablen des letzten Laufs als JSON (Api/WorkspaceTransfer.cs) */
  ConserveVariables(): string;
  /** Gegenstück: Variablen in den Workspace legen; Antwort: ihre Namen als JSON */
  RestoreVariables(json: string): string;
  /** .m-Import (MImport/MTranslator.cs): MATLAB-Skript → C#; Antwort MImportResult als JSON */
  ImportM(source: string, fileName: string): string;
  // Simulationskern (dotnet/MatPerfekt.Compiler/Simulation), benutzt von engine/sim-worker.ts
  Simulate(model: string, probe: number, recording: string): string;
  SimData(): number[];
  SimStart(model: string, recording: string): string;
  /** can: empfangene CAN-Botschaften (Simulation/CanBlocks.cs, CanBus.Pack) */
  SimAdvance(steps: number, pins: number[], can: number[]): string;
  /** CAN-Botschaften, die die Blöcke seit dem letzten Aufruf gesendet haben */
  SimCanOut(): number[];
  /** Kanalnamen der CAN-Blöcke (JSON-Liste, Index = Kanalnummer im Merker von packFrames) */
  SimCanChannels(json: string): void;
  SimTune(model: string): void;
  SimStop(): void;
  /** Linearisieren (Simulation/Linearize.cs): spec und Antwort als JSON (LinSpec, LinResult oder {error}) */
  Linearize(model: string, spec: string): string;
}

export interface ScriptResult { success: boolean; diagnostics: Diagnostic[]; error: string | null; errorLine: number; compileMs: number; runMs: number; detail?: string | null;
  /** Das Skript wartet mit await auf die CAN-Messung */
  pending?: boolean }
/** Antwort auf ein Bündel der CAN-Messung; stopped: die Messung wurde gestoppt, kein Fehler des Skripts */
export interface CanResult { error: string | null; line: number; stopped: boolean }
/** Rückrufe aus C#-Skripten: op = print, plot, figure, simulate, current, show, blocks. Antwort ist JSON. */
export type ScriptHost = (op: string, json: string) => string;
let scriptHost: ScriptHost = () => { throw new Error('Kein Skript-Host'); };

export const CS_PREFIX = 'cs:';
let runtime: Promise<Interop> | undefined;
/** Laufzeit-API von dotnet.js (für das Nachladen von Assemblies) */
interface DotnetRuntime { getConfig(): { resources?: { lazyAssembly?: { name: string }[] } }; INTERNAL: { loadLazyAssembly(name: string): Promise<boolean> } }
let api: DotnetRuntime | undefined;
let roslyn: Promise<void> | undefined;
/** Basis-URL der App; im Web Worker gibt es kein document und der Haupt-Thread reicht sie herein. */
let baseUrl: string | undefined;
export const setDotnetBase = (url: string) => { baseUrl = url; };

/** Meldet Nachladen vom Server: label beim Beginn, progress unterwegs, null am Ende (Haupt-Thread: ui/loading.ts, Worker: Nachricht an ihn) */
export type LoadState = { label: string; progress?: string } | null;
export type LoadReporter = (state: LoadState) => void;
let report: LoadReporter = () => {};
export const setLoadReporter = (r: LoadReporter) => { report = r; };

/** Das Modul gibt es auf dem Server nicht mehr: Die Seite ist älter als der letzte Neubau oder die letzte Veröffentlichung */
export const staleImport = (e: unknown) => /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(String((e as Error)?.message ?? e));
export class StaleVersionError extends Error {
  constructor() { super('MatPerfekt wurde inzwischen neu gebaut oder aktualisiert. Bitte die Seite neu laden (F5).'); this.name = 'StaleVersionError'; }
}

/** Lädt die Laufzeit beim ersten Aufruf (mehrere MB, danach aus dem Browser-Cache). */
export function loadDotnet(onProgress?: (msg: string) => void): Promise<Interop> {
  runtime ??= (async () => {
    const label = 'C#-Laufzeit wird geladen …';
    onProgress?.(label);
    report({ label });
    try {
      const url = new URL(DOTNET_DIR + 'dotnet.js', baseUrl ?? document.baseURI).href;
      const { dotnet } = await import(/* @vite-ignore */ url).catch(e => { throw staleImport(e) ? new StaleVersionError() : e; });
      const rt = await dotnet.withModuleConfig({ onDownloadResourceProgress: (loaded: number, total: number) => report({ label, progress: `${loaded} von ${total} Dateien` }) }).create();
      api = rt;
      rt.setModuleImports('matperfekt-host', { call: (op: string, json: string) => scriptHost(op, json) });
      const exports = await rt.getAssemblyExports(rt.getConfig().mainAssemblyName);
      rt.runMain().catch(() => {});
      return exports.MatPerfekt.Wasm.Interop as Interop;
    } finally { report(null); }
  })();
  runtime.catch(() => { runtime = undefined; });
  return runtime;
}

/** Lädt Roslyn und die Referenz-Assemblies nach (im .csproj als BlazorWebAssemblyLazyLoad markiert). Vor jedem Übersetzen nötig. */
export function loadRoslyn(onProgress?: (msg: string) => void): Promise<void> {
  roslyn ??= (async () => {
    await loadDotnet(onProgress);
    const label = 'C#-Compiler wird geladen …', list = api!.getConfig().resources?.lazyAssembly ?? [];
    onProgress?.(label);
    report({ label });
    try {
      for (const [i, a] of list.entries()) { report({ label, progress: `${i + 1} von ${list.length} Dateien` }); await api!.INTERNAL.loadLazyAssembly(a.name); }
    } finally { report(null); }
  })();
  roslyn.catch(() => { roslyn = undefined; });
  return roslyn;
}

/** Laufzeit mit Roslyn (Skripte, Ausdrücke, C#-Blöcke) */
export const withRoslyn = async (onProgress?: (msg: string) => void) => { await loadRoslyn(onProgress); return loadDotnet(); };

export async function compileCSharp(source: string, onProgress?: (msg: string) => void): Promise<{ result: CompileResult; types: BlockType[] }> {
  const dn = await withRoslyn(onProgress);
  onProgress?.('Kompiliere …');
  await new Promise(r => setTimeout(r, 0)); // Statuszeile zeichnen lassen, Roslyn blockiert kurz den Haupt-Thread
  const result = JSON.parse(dn.Compile(source)) as CompileResult;
  return { result, types: result.success ? result.blocks.map(adapter) : [] };
}

function adapter(info: BlockInfo): BlockType {
  return {
    type: CS_PREFIX + info.type,
    label: info.name,
    category: info.category,
    inputs: info.inputs.length,
    outputs: info.outputs.length,
    states: info.states,
    directFeedthrough: info.directFeedthrough,
    params: info.params.map(p => ({ name: p.name, default: p.default, tunable: p.tunable })),
    device: info.device ? { program: [...atob(info.device)].map(c => c.charCodeAt(0)) } : { error: info.deviceError ?? undefined } };
}

/** Vorübersetztes Skript: Assembly (Base64) und die Kennung der Skript-API, gegen die es übersetzt wurde */
export interface CompiledScript { api: string; image: string }

/**
 * Übersetzt ein C#-Skript (oder einen Befehl) und führt es aus; host bedient die Aufrufe des Skripts in die Web-App.
 * compiled: vorübersetzt (Tutorials); passt es zur geladenen Skript-API, läuft es ohne Übersetzung.
 */
export async function runCSharpScript(source: string, host: ScriptHost, onProgress?: (msg: string) => void, run: 'RunScript' | 'RunCommand' | 'RunProfile' | 'RunLive' = 'RunScript', compiled?: CompiledScript): Promise<ScriptResult> {
  // Vorübersetzt: nur die Laufzeit, Roslyn (mehrere MB) wird nicht geladen
  const ready = compiled && run === 'RunScript' && (await loadDotnet(onProgress)).ScriptApiVersion() === compiled.api;
  const dn = ready ? await loadDotnet() : await withRoslyn(onProgress);
  onProgress?.('Skript läuft …');
  await new Promise(r => setTimeout(r, 0));
  scriptHost = host;
  try {
    if (ready) return JSON.parse(dn.RunCompiled(compiled.image)) as ScriptResult;
    return JSON.parse(dn[run](source)) as ScriptResult;
  }
  finally { scriptHost = () => { throw new Error('Kein Skript aktiv'); }; }
}

/** Bedienung eines interaktiven Skripts (Interact, Live, Button): läuft im Workspace des letzten Skripts. Antwort: Fehlermeldung oder leer. */
export async function dispatchUi(json: string, host: ScriptHost): Promise<string> {
  const dn = await loadDotnet();
  scriptHost = host;
  try { return dn.UiDispatch(json); }
  finally { scriptHost = () => { throw new Error('Kein Skript aktiv'); }; }
}

/** Bündel der CAN-Messung an das Skript (can/script-link.ts); ohne json: Das Skript ist zu Ende, letzte Werte melden */
export async function dispatchCan(json: string | undefined, host: ScriptHost): Promise<CanResult> {
  const dn = await loadDotnet();
  scriptHost = host;
  try {
    if (json !== undefined) return JSON.parse(dn.CanDispatch(json)) as CanResult;
    dn.CanEnd();
    return { error: null, line: -1, stopped: false };
  } finally { scriptHost = () => { throw new Error('Kein Skript aktiv'); }; }
}

/** Berechnet Blockparameter mit den Variablen des Workspace. Geht auch, während ein Skript auf simulate wartet. */
function evaluate(dn: Interop, expressions: string[]): Values {
  const list = expressions.length ? JSON.parse(dn.Evaluate(JSON.stringify(expressions))) as (Evaluated & { value: (number | string)[] | null })[] : [];
  // "Infinity" kommt als Text
  return new Map(list.map((v, i) => [expressions[i], { ...v, value: v.value?.map(Number) }]));
}
export const evaluateCSharp = async (expressions: string[]) => evaluate(await withRoslyn(), expressions);
/** Für simulate aus einem Skript heraus: die Laufzeit ist dann schon geladen. */
export const syncEvaluator = async () => { const dn = await withRoslyn(); return (e: string[]) => evaluate(dn, e); };

/** Signale aus der Simulation als Variablen speichern; host bekommt danach die Liste der Variablen. */
export async function storeSeries(t: number[], series: Record<string, number[]>, host: ScriptHost, state?: { name: string; json: string }) {
  const dn = await withRoslyn();
  for (const [name, y] of Object.entries(series)) dn.SetSeries(name, t, y);
  if (state) dn.SetState(state.name, state.json);
  scriptHost = host;
  try { dn.ReportVariables(); } finally { scriptHost = () => { throw new Error('Kein Skript aktiv'); }; }
}

/** Anfangszustand eines Modells: JSON des SimState in der Variablen name */
export async function stateOf(name: string): Promise<string> {
  const r = JSON.parse((await withRoslyn()).GetState(name)) as { json?: string; error?: string };
  if (r.error !== undefined) throw new Error(r.error);
  return r.json!;
}

/** Variablen des letzten Laufs für die Übergabe an MatPerfekt (ohne Roslyn, auch für vorübersetzte Skripte). */
export const conserveVariables = async () => (await loadDotnet()).ConserveVariables();
export interface MNote { line: number; severity: 'warning' | 'error'; message: string }
export interface MImportResult { code: string; notes: MNote[] }
/** MATLAB-Skript nach C# übersetzen; braucht nur die .NET-Laufzeit, nicht Roslyn */
export const importM = async (source: string, fileName: string) => JSON.parse((await loadDotnet()).ImportM(source, fileName)) as MImportResult;

/** Variablen aus einer Übergabe in den Workspace legen und die Workspace-Anzeige melden. Antwort: ihre Namen. */
export async function restoreVariables(json: string, host: ScriptHost): Promise<string[]> {
  const dn = await withRoslyn();
  const names = JSON.parse(dn.RestoreVariables(json)) as string[];
  scriptHost = host;
  try { dn.ReportVariables(); } finally { scriptHost = () => { throw new Error('Kein Skript aktiv'); }; }
  return names;
}

/** Antwort der Codehilfe (ScriptAssist.cs); je nach Art sind andere Felder gefüllt. */
export interface Assist {
  items: { label: string; kind: string; order: number; insert: string | null }[] | null;
  signatures: { label: string; doc: string | null; parameters: [number, number][]; parameterDocs: (string | null)[] }[] | null;
  active: number; parameter: number; text: string | null; doc: string | null; start: number; length: number;
}
export type AssistKind = 'complete' | 'signature' | 'hover' | 'describe';
export const assistCSharp = async (kind: AssistKind, source: string, position: number, blocks: boolean) => JSON.parse((await withRoslyn()).Assist(kind, source, position, blocks)) as Assist | null;

/** Code-Analyse: prüft ein Skript, ohne es auszuführen. */
export const checkCSharpScript = async (source: string) => JSON.parse((await withRoslyn()).CheckScript(source)) as ScriptResult;
