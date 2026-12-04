// Modelldateien (.mpm.json), automatisches Speichern im Browser und Rückgängig/Wiederholen.
import type { Model } from './engine/model';

export const FORMAT = 'matperfekt-model';
export const FORMAT_VERSION = 1;
export const FILE_EXT = '.mpm.json';

/** Eine Modelldatei: das Diagramm und der C#-Code seiner Benutzerblöcke, damit sie eigenständig ist. */
export interface ModelDocument {
  format: typeof FORMAT;
  version: number;
  name: string;
  model: Model;
  csharp: string;
}

export function serialize(doc: Omit<ModelDocument, 'format' | 'version'>): string {
  const out: ModelDocument = { format: FORMAT, version: FORMAT_VERSION, ...doc };
  return JSON.stringify(out, null, 2);
}

export class ModelFileError extends Error {}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Liest und prüft eine Modelldatei. Wirft ModelFileError mit einer verständlichen Meldung. */
export function parse(text: string): ModelDocument {
  let d: any;
  try { d = JSON.parse(text); } catch (e) { throw new ModelFileError(`Keine gültige JSON-Datei: ${(e as Error).message}`); }
  if (d?.format !== FORMAT) throw new ModelFileError('Keine MatPerfekt-Modelldatei (Feld "format" fehlt oder ist falsch).');
  if (!isNum(d.version) || d.version > FORMAT_VERSION) throw new ModelFileError(`Dateiversion ${d.version} wird nicht unterstützt (bis ${FORMAT_VERSION}).`);
  const m = d.model;
  if (!m || !Array.isArray(m.blocks) || !Array.isArray(m.lines)) throw new ModelFileError('Modell ohne Blöcke oder Linien.');
  if (!isNum(m.stopTime) || m.stopTime <= 0 || !isNum(m.step) || m.step <= 0) throw new ModelFileError('Stoppzeit und Schrittweite müssen positive Zahlen sein.');
  const ids = new Set<string>();
  for (const b of m.blocks) {
    if (!isStr(b?.id) || !isStr(b.type) || !isNum(b.x) || !isNum(b.y) || typeof b.params !== 'object' || b.params === null)
      throw new ModelFileError(`Ungültiger Block: ${JSON.stringify(b)}`);
    if (ids.has(b.id)) throw new ModelFileError(`Block-ID ${b.id} kommt doppelt vor.`);
    for (const [k, v] of Object.entries(b.params))
      if (!isNum(v) && !(Array.isArray(v) && v.length > 0 && v.every(isNum))) throw new ModelFileError(`Parameter ${b.id}.${k} ist keine Zahl und kein Zahlenvektor.`);
    ids.add(b.id);
  }
  for (const l of m.lines) {
    const ok = l && ids.has(l.from?.block) && ids.has(l.to?.block) && Number.isInteger(l.from.port) && Number.isInteger(l.to.port);
    if (!ok) throw new ModelFileError(`Ungültige Linie: ${JSON.stringify(l)}`);
  }
  return {
    format: FORMAT, version: d.version,
    name: isStr(d.name) ? d.name : 'Modell',
    model: { stopTime: m.stopTime, step: m.step, blocks: m.blocks, lines: m.lines },
    csharp: isStr(d.csharp) ? d.csharp : '',
  };
}

export const usesCSharp = (m: Model) => m.blocks.some(b => b.type.startsWith('cs:'));

/** Rückgängig/Wiederholen über Schnappschüsse (Modelle sind klein, JSON ist einfach und robust). */
export class History {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  constructor(private current: string, private limit = 200) {}

  /** Nach einer Änderung den neuen Zustand eintragen. */
  push(state: string) {
    if (state === this.current) return;
    this.undoStack.push(this.current);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.current = state;
    this.redoStack = [];
  }
  undo(): string | undefined {
    const s = this.undoStack.pop();
    if (s === undefined) return;
    this.redoStack.push(this.current);
    return (this.current = s);
  }
  redo(): string | undefined {
    const s = this.redoStack.pop();
    if (s === undefined) return;
    this.undoStack.push(this.current);
    return (this.current = s);
  }
  reset(state: string) { this.current = state; this.undoStack = []; this.redoStack = []; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}

// ---- Browser-Speicher -----------------------------------------------------------------------------
const KEY = 'matperfekt.autosave';

export function saveLocal(doc: Omit<ModelDocument, 'format' | 'version'>) {
  try { localStorage.setItem(KEY, serialize(doc)); } catch { /* privat/voll: ohne automatisches Speichern weiter */ }
}

export function loadLocal(): ModelDocument | undefined {
  try {
    const t = localStorage.getItem(KEY);
    return t ? parse(t) : undefined;
  } catch { return undefined; }
}

// ---- Dateien ----------------------------------------------------------------------------------------
/** Speichert per Dateidialog (File System Access API, Chrome/Edge) oder als Download. */
export async function saveFile(name: string, text: string): Promise<string | undefined> {
  const w = window as any;
  if (w.showSaveFilePicker) {
    try {
      const h = await w.showSaveFilePicker({ suggestedName: name + FILE_EXT, types: [{ description: 'MatPerfekt-Modell', accept: { 'application/json': [FILE_EXT, '.json'] } }] });
      const f = await h.createWritable();
      await f.write(text);
      await f.close();
      return h.name as string;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return undefined;
      throw e;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name + FILE_EXT;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return a.download;
}

export function openFile(): Promise<{ name: string; text: string } | undefined> {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = `${FILE_EXT},.json,application/json`;
    inp.onchange = async () => {
      const f = inp.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : undefined);
    };
    inp.addEventListener('cancel', () => resolve(undefined));
    inp.click();
  });
}

export const baseName = (file: string) => file.replace(/\.mpm\.json$|\.json$/i, '');
