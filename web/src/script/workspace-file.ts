// Workspace-Datei *.mpws: JSON mit allen übertragbaren Variablen (Format wie WorkspaceTransfer.cs auf der C#-Seite, das
// auch „Workspace konservieren“ im Tutorial benutzt). Lange Zahlenreihen stehen als Base64 (Float64, little endian) in
// {"f64": "…"}, kurze als JSON-Zahlen; NaN und ±Inf als Text. Hier: Typen, Schreiben (für den .mat-Import),
// Vorschau (Name, Typ, Größe) für den Dialog beim Laden.
import { readMat } from './mat-file';

export type Nums = number[] | Float64Array;
/** Wert einer Variablen; zusammengesetzte Typen enthalten wieder Werte */
export type WsValue =
  | { type: 'double'; value: number } | { type: 'int'; value: number } | { type: 'bool'; value: boolean } | { type: 'string'; value: string }
  | { type: 'double[]'; value: Nums } | { type: 'bool[]'; value: boolean[] } | { type: 'string[]'; value: string[] } | { type: 'int[]'; value: Nums }
  | { type: 'Matrix'; value: { rows: number; cols: number; v: Nums } }
  | { type: 'Complex'; re: number; im: number } | { type: 'Complex[]'; re: Nums; im: Nums }
  | { type: 'Struct'; fields: WsVar[] } | { type: 'Struct[]'; items: { fields: WsVar[] }[] } | { type: 'object[]'; items: WsValue[] }
  | { type: 'null'; reason?: string }
  // aus MatPerfekt selbst (C#): Tf, Ss, TimeSeries, SimResult, SimState … mit eigenen Feldern
  | { type: string; [key: string]: unknown };
export type WsVar = { name: string } & WsValue;
export interface WsFile { vars: WsVar[]; skipped: { name: string; type: string; reason?: string }[] }

export const WS_EXT = '.mpws';
export const FORMAT = 'MatPerfekt-Workspace';
/** Ab so vielen Zahlen Base64 statt JSON-Zahlen */
const B64_FROM = 16;

/** Float64-Zahlen als Base64 (little endian) */
export function f64(a: Nums): string {
  const d = new Float64Array(a), bytes = new Uint8Array(d.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromF64(b64: string): Float64Array {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Float64Array(bytes.buffer);
}

const num = (x: number) => Number.isFinite(x) ? x : String(x);
/** Zahlenreihe für JSON */
const nums = (a: Nums) => a.length >= B64_FROM ? { f64: f64(a) } : Array.from(a, num);

/** Wert für JSON.stringify: Zahlenreihen kurz als Zahlen, lang als Base64 */
function encode(v: WsValue): unknown {
  switch (v.type) {
    case 'double': case 'int': return { ...v, value: num(v.value as number) };
    case 'double[]': case 'int[]': return { ...v, value: nums(v.value as Nums) };
    case 'Matrix': { const m = v.value as { rows: number; cols: number; v: Nums }; return { ...v, value: { ...m, v: nums(m.v) } }; }
    case 'Complex': return { ...v, re: num(v.re as number), im: num(v.im as number) };
    case 'Complex[]': return { ...v, re: nums(v.re as Nums), im: nums(v.im as Nums) };
    case 'Struct': return { ...v, fields: (v.fields as WsVar[]).map(f => encode(f)) };
    case 'Struct[]': return { ...v, items: (v.items as { fields: WsVar[] }[]).map(s => ({ fields: s.fields.map(f => encode(f)) })) };
    case 'object[]': return { ...v, items: (v.items as WsValue[]).map(encode) };
    default: return v;
  }
}

/** Text einer Workspace-Datei */
export function writeWorkspace(f: WsFile): string {
  return JSON.stringify({ format: FORMAT, version: 1, vars: f.vars.map(encode), skipped: f.skipped }, null, 1);
}

/** Inhalt einer .mpws-Datei (Text) */
export function parseWorkspace(text: string, file = 'Datei'): WsFile {
  let j: { format?: string; vars?: WsVar[]; skipped?: WsFile['skipped'] };
  try { j = JSON.parse(text); } catch (e) { throw new Error(`${file}: keine Workspace-Datei (${(e as Error).message})`); }
  if (!j || !Array.isArray(j.vars)) throw new Error(`${file}: keine Workspace-Datei (Liste "vars" fehlt)`);
  return { vars: j.vars, skipped: j.skipped ?? [] };
}

/** Workspace-Datei oder .mat: als .mpws-Text (so bekommt sie auch der Skript-Worker, Load in C#) */
export async function workspaceText(path: string, read: () => Promise<Blob>): Promise<string> {
  const blob = await read();
  if (/\.mat$/i.test(path)) return writeWorkspace(await readMat(new Uint8Array(await blob.arrayBuffer()), path));
  return blob.text();
}

/** Größe wie im Workspace-Explorer */
export function sizeOf(v: WsValue): string {
  const len = (a: unknown) => (a && typeof a === 'object' && 'f64' in a) ? Math.round(atob((a as { f64: string }).f64).length / 8) : (a as unknown[]).length;
  switch (v.type) {
    case 'double[]': case 'int[]': case 'bool[]': case 'string[]': return `1×${len(v.value)}`;
    case 'Complex[]': return `1×${len(v.re)}`;
    case 'Matrix': { const m = v.value as { rows: number; cols: number }; return `${m.rows}×${m.cols}`; }
    case 'string': return `1×${(v.value as string).length}`;
    case 'Struct': { const n = (v.fields as unknown[]).length; return `${n} Feld${n === 1 ? '' : 'er'}`; }
    case 'Struct[]': case 'object[]': return `1×${(v.items as unknown[]).length}`;
    case 'TimeSeries': return `${len(v.t)} Werte`;
    default: return '1';
  }
}

/** Kurzer Wert für die Vorschau */
export function previewOf(v: WsValue): string {
  const show = (x: unknown) => typeof x === 'number' ? String(+x.toPrecision(6)) : String(x);
  const list = (a: unknown) => { const arr = (a && typeof a === 'object' && 'f64' in a) ? fromF64((a as { f64: string }).f64) : a as ArrayLike<unknown>;
    const head = Array.from({ length: Math.min(arr.length, 6) }, (_, i) => show(arr[i])); return `[${head.join(' ')}${arr.length > 6 ? ' …' : ''}]`; };
  switch (v.type) {
    case 'double': case 'int': case 'bool': return show(v.value);
    case 'string': return `"${String(v.value).slice(0, 40)}"`;
    case 'double[]': case 'int[]': case 'bool[]': return list(v.value);
    case 'string[]': return (v.value as string[]).slice(0, 3).map(s => `"${s}"`).join(', ') + ((v.value as string[]).length > 3 ? ' …' : '');
    case 'Complex': return `${show(v.re)} ${(v.im as number) < 0 ? '−' : '+'} ${show(Math.abs(v.im as number))}i`;
    case 'Struct': return (v.fields as WsVar[]).map(f => f.name).join(', ');
    case 'Matrix': {
      // kleine Matrizen mit Werten, Zeilen mit ;
      const m = v.value as { rows: number; cols: number; v: unknown }, a = (m.v && typeof m.v === 'object' && 'f64' in m.v) ? fromF64((m.v as { f64: string }).f64) : m.v as number[];
      if (m.rows * m.cols > 12) return `${m.rows}×${m.cols}`;
      return `[${Array.from({ length: m.rows }, (_, r) => Array.from({ length: m.cols }, (_, c) => show(a[r * m.cols + c])).join(' ')).join('; ')}]`;
    }
    default: return '';
  }
}
