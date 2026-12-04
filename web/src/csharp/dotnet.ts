// Lädt die .NET-WebAssembly-Laufzeit mit Roslyn (dotnet/MatPerfekt.Wasm) und macht kompilierte C#-Blöcke
// als normale BlockTypes für Diagramm und Simulator verfügbar.
import type { BlockType } from '../engine/block';

export interface Diagnostic { severity: 'error' | 'warning'; id: string; message: string; line: number; column: number; endLine: number; endColumn: number }
export interface ParamInfo { name: string; default: number; tunable: boolean }
export interface BlockInfo { type: string; name: string; category: string; directFeedthrough: boolean; inputs: string[]; outputs: string[]; params: ParamInfo[]; states: number }
export interface CompileResult { success: boolean; diagnostics: Diagnostic[]; blocks: BlockInfo[]; milliseconds: number }

interface Interop {
  Compile(source: string): string;
  Instantiate(blockId: string, type: string): number;
  SetParam(handle: number, name: string, value: number): void;
  Init(handle: number): number[];
  Output(handle: number, t: number, u: number[], x: number[]): number[];
  Derivative(handle: number, t: number, u: number[], x: number[]): number[];
  RunScript(source: string): string;
}

export interface ScriptResult { success: boolean; diagnostics: Diagnostic[]; error: string | null; errorLine: number; compileMs: number; runMs: number; detail?: string | null }
/** Rückrufe aus C#-Skripten: op = print, plot, figure, simulate, current, show, blocks. Antwort ist JSON. */
export type ScriptHost = (op: string, json: string) => string;
let scriptHost: ScriptHost = () => { throw new Error('Kein Skript-Host'); };

export const CS_PREFIX = 'cs:';
let runtime: Promise<Interop> | undefined;
/** Basis-URL der App; im Web Worker gibt es kein document und der Haupt-Thread reicht sie herein. */
let baseUrl: string | undefined;
export const setDotnetBase = (url: string) => { baseUrl = url; };

/** Lädt die Laufzeit beim ersten Aufruf (mehrere MB, danach aus dem Browser-Cache). */
export function loadDotnet(onProgress?: (msg: string) => void): Promise<Interop> {
  runtime ??= (async () => {
    onProgress?.('.NET-Laufzeit wird geladen …');
    const url = new URL('dotnet/_framework/dotnet.js', baseUrl ?? document.baseURI).href;
    const { dotnet } = await import(/* @vite-ignore */ url);
    const rt = await dotnet.create();
    rt.setModuleImports('matperfekt-host', { call: (op: string, json: string) => scriptHost(op, json) });
    const exports = await rt.getAssemblyExports(rt.getConfig().mainAssemblyName);
    rt.runMain().catch(() => {});
    return exports.MatPerfekt.Wasm.Interop as Interop;
  })();
  runtime.catch(() => { runtime = undefined; });
  return runtime;
}

export async function compileCSharp(source: string, onProgress?: (msg: string) => void): Promise<{ result: CompileResult; types: BlockType[] }> {
  const dn = await loadDotnet(onProgress);
  onProgress?.('Kompiliere …');
  await new Promise(r => setTimeout(r, 0)); // Statuszeile zeichnen lassen, Roslyn blockiert kurz den Haupt-Thread
  const result = JSON.parse(dn.Compile(source)) as CompileResult;
  return { result, types: result.success ? result.blocks.map(b => adapter(dn, b)) : [] };
}

function adapter(dn: Interop, info: BlockInfo): BlockType {
  const handles = new Map<string, number>();
  const h = (id: string) => {
    const v = handles.get(id);
    if (v === undefined) throw new Error(`C#-Block ${id} ist nicht initialisiert`);
    return v;
  };
  return {
    type: CS_PREFIX + info.type,
    label: info.name,
    category: info.category,
    inputs: info.inputs.length,
    outputs: info.outputs.length,
    states: info.states,
    directFeedthrough: info.directFeedthrough,
    params: info.params.map(p => ({ name: p.name, default: p.default, tunable: p.tunable })),
    init(c) {
      const handle = dn.Instantiate(c.id, info.type);
      handles.set(c.id, handle);
      for (const q of info.params) dn.SetParam(handle, q.name, c.p[q.name] ?? q.default);
      dn.Init(handle).forEach((v, i) => (c.x[i] = v));
    },
    output(c) {
      const y = dn.Output(h(c.id), c.t, Array.from(c.u), Array.from(c.x));
      for (let i = 0; i < c.y.length; i++) c.y[i] = y[i];
    },
    derivative: info.states ? c => {
      const dx = dn.Derivative(h(c.id), c.t, Array.from(c.u), Array.from(c.x));
      for (let i = 0; i < c.dx.length; i++) c.dx[i] = dx[i];
    } : undefined,
  };
}

/** Übersetzt ein C#-Skript und führt es aus; host bedient die Aufrufe des Skripts in die Web-App. */
export async function runCSharpScript(source: string, host: ScriptHost, onProgress?: (msg: string) => void): Promise<ScriptResult> {
  const dn = await loadDotnet(onProgress);
  onProgress?.('Skript läuft …');
  await new Promise(r => setTimeout(r, 0));
  scriptHost = host;
  try { return JSON.parse(dn.RunScript(source)) as ScriptResult; }
  finally { scriptHost = () => { throw new Error('Kein Skript aktiv'); }; }
}
