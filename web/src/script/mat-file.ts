// .mat-Dateien lesen (MATLAB Level 5: Formate v5, v6 und v7, auch zlib-komprimiert) und in das Format der
// Workspace-Datei *.mpws übersetzen (workspace-file.ts, auf der C#-Seite WorkspaceTransfer.cs). Schreiben gibt es nicht.
// Spezifikation: „MAT-File Format“ (MathWorks, Level 5). v7.3 ist HDF5 und wird mit Meldung abgelehnt, ebenso v4.
//
// Abbildung: double, single und Ganzzahlen → Zahl (Skalar), double[] (Vektor) oder Matrix; logical → bool/bool[];
// komplex → Complex/Complex[]; char → string (eine Zeile) oder string[]; struct → Struct, Struct[]; cell → object[];
// sparse → wie dicht. MATLAB-Objekte (iddata, tf, timeseries …: MCOS), Funktionshandles und Arrays mit mehr als zwei
// Dimensionen werden übersprungen, mit Grund in skipped.
import type { WsValue, WsVar, WsFile } from './workspace-file';

const mi = { INT8: 1, UINT8: 2, INT16: 3, UINT16: 4, INT32: 5, UINT32: 6, SINGLE: 7, DOUBLE: 9, INT64: 12, UINT64: 13, MATRIX: 14, COMPRESSED: 15, UTF8: 16, UTF16: 17, UTF32: 18 } as const;
const mx = { CELL: 1, STRUCT: 2, OBJECT: 3, CHAR: 4, SPARSE: 5, DOUBLE: 6, SINGLE: 7, INT8: 8, UINT8: 9, INT16: 10, UINT16: 11, INT32: 12, UINT32: 13, INT64: 14, UINT64: 15, FUNCTION: 16, OPAQUE: 17 } as const;
const NUMERIC = new Set<number>([mx.DOUBLE, mx.SINGLE, mx.INT8, mx.UINT8, mx.INT16, mx.UINT16, mx.INT32, mx.UINT32, mx.INT64, mx.UINT64]);
const CLASS_NAME: Record<number, string> = { [mx.DOUBLE]: 'double', [mx.SINGLE]: 'single', [mx.INT8]: 'int8', [mx.UINT8]: 'uint8', [mx.INT16]: 'int16', [mx.UINT16]: 'uint16',
  [mx.INT32]: 'int32', [mx.UINT32]: 'uint32', [mx.INT64]: 'int64', [mx.UINT64]: 'uint64' };

/** Eine Variable lässt sich nicht abbilden: Grund für skipped */
class Skip extends Error {}

/** Datenelement: Typ und Inhalt */
interface Element { type: number; data: DataView; }

/** Ist das eine .mat-Datei, und welche Fassung? */
export function matVersion(bytes: Uint8Array): 'v5' | 'v7.3' | 'v4' | undefined {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 116));
  if (bytes.length >= 128 && head.startsWith('MATLAB 7.3 MAT-file')) return 'v7.3';
  if (bytes.length >= 128 && head.startsWith('MATLAB 5.0 MAT-file')) return 'v5';
  // v4 hat keinen Textkopf: erstes Wort ist der Typ (MOPT), danach Zeilen, Spalten, imagf, Namenslänge
  if (bytes.length >= 20 && !head.startsWith('MATLAB')) return 'v4';
  return undefined;
}

/** Liest alle Variablen einer .mat-Datei. Wirft bei v7.3, v4 oder kaputten Dateien eine verständliche Meldung. */
export async function readMat(bytes: Uint8Array, file = 'Datei'): Promise<WsFile> {
  const version = matVersion(bytes);
  if (version === 'v7.3') throw new Error(`${file}: MAT-Datei v7.3 (HDF5) kann MatPerfekt nicht lesen. In MATLAB mit save(…, '-v7') speichern`);
  if (version !== 'v5') throw new Error(`${file}: keine MAT-Datei der Fassung 5 bis 7 (v4 oder anderes Format). In MATLAB mit save(…, '-v7') speichern`);
  const endian = String.fromCharCode(bytes[126], bytes[127]);
  if (endian !== 'IM' && endian !== 'MI') throw new Error(`${file}: Byte-Reihenfolge unbekannt (${endian})`);
  const little = endian === 'IM';
  const vars: WsVar[] = [], skipped: { name: string; type: string; reason: string }[] = [];
  let pos = 128;
  while (pos + 8 <= bytes.length) {
    const { element, next } = readElement(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), pos, little);
    pos = next;
    let el = element;
    if (el.type === mi.COMPRESSED) {
      const raw = await inflate(new Uint8Array(el.data.buffer, el.data.byteOffset, el.data.byteLength));
      el = readElement(new DataView(raw.buffer, raw.byteOffset, raw.byteLength), 0, little).element;
    }
    if (el.type !== mi.MATRIX) continue;
    const head = arrayHead(el.data, little);
    if (!head.name) continue; // versteckter Teil der Objekte (Subsystem)
    try { vars.push({ name: head.name, ...value(el.data, little, head) }); }
    catch (e) {
      if (!(e instanceof Skip)) throw new Error(`${file}, Variable ${head.name}: ${(e as Error).message}`);
      skipped.push({ name: head.name, type: typeName(head), reason: e.message });
    }
  }
  return { vars, skipped };
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function readElement(v: DataView, pos: number, little: boolean): { element: Element; next: number } {
  const first = v.getUint32(pos, little);
  if (first >>> 16) { // kleines Element: Typ und Länge in 4 Bytes, Daten in den nächsten 4
    const type = first & 0xffff, size = first >>> 16;
    return { element: { type, data: new DataView(v.buffer, v.byteOffset + pos + 4, size) }, next: pos + 8 };
  }
  const size = v.getUint32(pos + 4, little);
  if (pos + 8 + size > v.byteLength) throw new Error('Datei ist unvollständig');
  const element = { type: first, data: new DataView(v.buffer, v.byteOffset + pos + 8, size) };
  // komprimierte Elemente sind nicht aufgefüllt, alle anderen auf 8 Bytes
  return { element, next: pos + 8 + (first === mi.COMPRESSED ? size : Math.ceil(size / 8) * 8) };
}

/** Unterelemente eines miMATRIX nacheinander */
function* subElements(v: DataView, little: boolean, from = 0): Generator<Element> {
  let pos = from;
  while (pos + 8 <= v.byteLength) {
    const { element, next } = readElement(v, pos, little);
    yield element;
    pos = next;
  }
}

interface Head { cls: number; complex: boolean; logical: boolean; dims: number[]; name: string; rest: Element[] }

function arrayHead(v: DataView, little: boolean): Head {
  if (v.byteLength === 0) return { cls: mx.DOUBLE, complex: false, logical: false, dims: [0, 0], name: '', rest: [] }; // leeres Element ([] in Zellen)
  const els = [...subElements(v, little)];
  const flags = els[0].data.getUint32(0, little), cls = flags & 0xff;
  // Objekt (MCOS: iddata, tf …, Funktionshandles): Flags, Name, Typsystem, Klasse, Daten; keine Dimensionen
  if (cls === mx.OPAQUE) return { cls, complex: false, logical: false, dims: [1, 1], name: new TextDecoder('latin1').decode(bytesOf(els[1])), rest: els.slice(2) };
  const dims = [...numbers(els[1], little)];
  const name = new TextDecoder('latin1').decode(bytesOf(els[2]));
  return { cls, complex: !!(flags & 0x800), logical: !!(flags & 0x200), dims, name, rest: els.slice(3) };
}

const bytesOf = (e: Element) => new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);

/** Zahlen eines Datenelements, gleich welchen Speichertyps */
function numbers(e: Element, little: boolean): Float64Array {
  const v = e.data, size: Record<number, number> = { [mi.UTF16]: 2, [mi.UTF32]: 4, [mi.INT8]: 1, [mi.UINT8]: 1, [mi.INT16]: 2, [mi.UINT16]: 2, [mi.INT32]: 4, [mi.UINT32]: 4, [mi.SINGLE]: 4, [mi.DOUBLE]: 8, [mi.INT64]: 8, [mi.UINT64]: 8 };
  const k = size[e.type];
  if (!k) throw new Error(`Datentyp ${e.type} unbekannt`);
  const n = Math.floor(v.byteLength / k), out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * k;
    switch (e.type) {
      case mi.INT8: out[i] = v.getInt8(o); break;
      case mi.UINT8: out[i] = v.getUint8(o); break;
      case mi.INT16: out[i] = v.getInt16(o, little); break;
      case mi.UINT16: case mi.UTF16: out[i] = v.getUint16(o, little); break;
      case mi.UTF32: out[i] = v.getUint32(o, little); break;
      case mi.INT32: out[i] = v.getInt32(o, little); break;
      case mi.UINT32: out[i] = v.getUint32(o, little); break;
      case mi.SINGLE: out[i] = v.getFloat32(o, little); break;
      case mi.DOUBLE: out[i] = v.getFloat64(o, little); break;
      case mi.INT64: out[i] = Number(v.getBigInt64(o, little)); break;
      case mi.UINT64: out[i] = Number(v.getBigUint64(o, little)); break;
    }
  }
  return out;
}

function typeName(h: Head): string {
  if (h.cls === mx.OPAQUE || h.cls === mx.OBJECT) return 'Objekt';
  if (h.cls === mx.FUNCTION) return 'function_handle';
  const base = h.cls === mx.CHAR ? 'char' : h.cls === mx.CELL ? 'cell' : h.cls === mx.STRUCT ? 'struct' : h.cls === mx.SPARSE ? 'sparse' : h.logical ? 'logical' : CLASS_NAME[h.cls] ?? `Klasse ${h.cls}`;
  return `${h.dims.join('×')} ${h.complex ? 'complex ' : ''}${base}`;
}

/** Spaltenweise (MATLAB) → Wert im Workspace-Format */
function value(v: DataView, little: boolean, h = arrayHead(v, little)): WsValue {
  const { cls, dims } = h;
  if (cls === mx.OPAQUE || cls === mx.OBJECT) throw new Skip('MATLAB-Objekt (z. B. iddata, tf, timeseries): nicht übertragbar. In MATLAB die Zahlen als eigene Variablen speichern');
  if (cls === mx.FUNCTION) throw new Skip('Funktionshandle: nicht übertragbar');
  if (dims.length > 2) throw new Skip(`Array mit ${dims.length} Dimensionen (${dims.join('×')}): nur Skalare, Vektoren und Matrizen`);
  const [rows, cols] = dims, count = rows * cols;
  if (cls === mx.CHAR) {
    const e = h.rest[0];
    const codes = !e ? [] : e.type === mi.UTF8 ? [...new TextDecoder().decode(bytesOf(e))].map(c => c.codePointAt(0)!) : [...numbers(e, little)];
    const line = (r: number) => String.fromCodePoint(...Array.from({ length: cols }, (_, c) => codes[r + c * rows]));
    if (rows <= 1) return { type: 'string', value: rows === 0 ? '' : line(0) };
    return { type: 'string[]', value: Array.from({ length: rows }, (_, r) => line(r)) };
  }
  if (cls === mx.CELL) return { type: 'object[]', items: h.rest.slice(0, count).map(e => item(e, little)) };
  if (cls === mx.STRUCT) {
    const len = numbers(h.rest[0], little)[0], raw = bytesOf(h.rest[1]);
    const names = Array.from({ length: Math.floor(raw.length / len) }, (_, i) => new TextDecoder('latin1').decode(raw.subarray(i * len, (i + 1) * len)).replace(/\0+$/, ''));
    const fieldsOf = (k: number) => names.map((name, j) => ({ name, ...item(h.rest[2 + k * names.length + j], little) }));
    if (count === 1) return { type: 'Struct', fields: fieldsOf(0) };
    return { type: 'Struct[]', items: Array.from({ length: count }, (_, k) => ({ fields: fieldsOf(k) })) };
  }
  if (cls === mx.SPARSE) {
    if (h.complex) throw new Skip('komplexe sparse-Matrix: nicht übertragbar');
    const [ir, jc, pr] = [numbers(h.rest[0], little), numbers(h.rest[1], little), h.rest[2] ? numbers(h.rest[2], little) : new Float64Array()];
    const full = new Float64Array(count);
    for (let c = 0; c < cols; c++) for (let k = jc[c]; k < jc[c + 1]; k++) full[ir[k] + c * rows] = h.logical ? 1 : pr[k];
    return real(full, rows, cols, false);
  }
  if (!NUMERIC.has(cls)) throw new Skip(`Klasse ${cls} unbekannt`);
  const re = h.rest[0] ? numbers(h.rest[0], little) : new Float64Array();
  if (!h.complex) return real(re, rows, cols, h.logical);
  const im = numbers(h.rest[1], little);
  if (count === 1) return { type: 'Complex', re: re[0], im: im[0] };
  if (rows === 1 || cols === 1) return { type: 'Complex[]', re: [...re], im: [...im] };
  throw new Skip(`komplexe Matrix ${rows}×${cols}: nur komplexe Skalare und Vektoren`);
}

/** Element einer Zelle oder eines Struct-Felds; nicht Abbildbares wird null mit Grund */
function item(e: Element | undefined, little: boolean): WsValue {
  if (!e) return { type: 'null' };
  try { return value(e.data, little); }
  catch (err) { if (err instanceof Skip) return { type: 'null', reason: err.message }; throw err; }
}

function real(a: Float64Array, rows: number, cols: number, logical: boolean): WsValue {
  if (logical) {
    if (rows * cols === 1) return { type: 'bool', value: a[0] !== 0 };
    if (rows === 1 || cols === 1) return { type: 'bool[]', value: [...a].map(x => x !== 0) };
  }
  if (rows * cols === 1) return { type: 'double', value: a[0] };
  if (rows === 1 || cols === 1 || rows * cols === 0) return { type: 'double[]', value: a };
  const v = new Float64Array(rows * cols); // zeilenweise wie Matrix in C#
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) v[r * cols + c] = a[r + c * rows];
  return { type: 'Matrix', value: { rows, cols, v } };
}
