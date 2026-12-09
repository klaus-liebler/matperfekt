// Modelldateien (.mpm.json), automatisches Speichern im Browser und Rückgängig/Wiederholen.
import { BOARDS, DEFAULT_BOARD, isBoard } from './engine/boards';
import { DASHES, SOLVERS, type Diagram, type Model, type Shape } from './engine/model';
import { allBlocks, MASK_NAME } from './engine/submodel';
import { byType } from './engine/library';
import { validDrawings } from './ui/drawings';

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
  return JSON.stringify(out, keepInf, 2);
}

/** Stoppzeit inf: In JSON gibt es kein Infinity, dort steht "inf" */
const keepInf = (k: string, v: unknown) => (k === 'stopTime' && v === Infinity ? 'inf' : k === 'initialState' || k === 'saveFinalState' ? undefined : v);
/** Modell als Text, etwa für Rückgängig, mit Stoppzeit inf */
export const modelText = (m: Model) => JSON.stringify(m, keepInf);
export const modelOf = (text: string): Model => JSON.parse(text, (k, v) => (k === 'stopTime' && v === 'inf' ? Infinity : v));
/** Eingabe der Stoppzeit: Zahl (auch mit Komma) oder inf, Inf, ∞ */
export const parseStopTime = (s: string) => (/^\s*(inf|∞)\s*$/i.test(s) ? Infinity : Number(s.replace(',', '.')));
export const showStopTime = (v: number) => (v === Infinity ? 'inf' : String(v));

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
  checkDiagram(m);
  if (m.stopTime === 'inf') m.stopTime = Infinity;
  if (!(isNum(m.stopTime) || m.stopTime === Infinity) || m.stopTime <= 0 || !isNum(m.step) || m.step <= 0) throw new ModelFileError('Stoppzeit und Schrittweite müssen positive Zahlen sein.');
  if (m.relTol !== undefined && !(isNum(m.relTol) && m.relTol > 0 && m.relTol < 1)) throw new ModelFileError('Die Toleranz (relTol) muss zwischen 0 und 1 liegen.');
  if (m.maxStep !== undefined && !(isNum(m.maxStep) && m.maxStep > 0)) throw new ModelFileError('Die größte Schrittweite (maxStep) muss größer als 0 sein.');
  if (m.zeroCrossing !== undefined && typeof m.zeroCrossing !== 'boolean') throw new ModelFileError('„zeroCrossing“ muss true oder false sein.');
  if (m.untilStop !== undefined && typeof m.untilStop !== 'boolean') throw new ModelFileError('„untilStop“ muss true oder false sein.');
  if (m.board !== undefined && !isBoard(m.board)) throw new ModelFileError(`Board ${m.board} gibt es nicht (${Object.keys(BOARDS).join(', ')}).`);
  for (const k of ['finalStateVar', 'initialStateVar'])
    if (m[k] !== undefined && !(isStr(m[k]) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(m[k]))) throw new ModelFileError(`„${k}“ muss ein Variablenname sein.`);
  if (m.solver !== undefined && !(m.solver in SOLVERS)) throw new ModelFileError(`Solver ${m.solver} gibt es nicht (${Object.keys(SOLVERS).join(', ')}).`);
  return {
    format: FORMAT, version: d.version,
    name: isStr(d.name) ? d.name : 'Modell',
    model: { stopTime: m.stopTime, step: m.step, ...(m.solver && { solver: m.solver }), ...(m.relTol !== undefined && { relTol: m.relTol }), ...(m.maxStep !== undefined && { maxStep: m.maxStep }), ...(m.zeroCrossing === false && { zeroCrossing: false }), ...(isNum(m.buffer) && m.buffer > 0 && { buffer: m.buffer }), ...(m.board && m.board !== DEFAULT_BOARD && { board: m.board }), ...(m.untilStop === false && { untilStop: false }), ...(m.finalStateVar && { finalStateVar: m.finalStateVar }), ...(m.initialStateVar && { initialStateVar: m.initialStateVar }), blocks: m.blocks, lines: m.lines, ...(m.shapes && { shapes: m.shapes }) },
    csharp: isStr(d.csharp) ? d.csharp : '',
  };
}

const COLOR = /^#[0-9a-f]{6}$/i;
function isShape(s: Shape): boolean {
  if (!s || ![s.x, s.y, s.w, s.h].every(isNum) || !COLOR.test(s.color)) return false;
  if (s.type === 'text') return isStr(s.text) && isNum(s.size);
  return (s.type === 'line' || s.type === 'rect') && isNum(s.width) && Object.hasOwn(DASHES, s.dash ?? '') && (s.fill === undefined || COLOR.test(s.fill))
    && (s.title === undefined || (s.type === 'rect' && isStr(s.title)));
}

function checkDiagram(m: Diagram, depth = 0) {
  if (!m || !Array.isArray(m.blocks) || !Array.isArray(m.lines)) throw new ModelFileError('Modell ohne Blöcke oder Linien.');
  if (depth > 50) throw new ModelFileError('Submodelle sind zu tief verschachtelt.');
  if (m.shapes !== undefined && !(Array.isArray(m.shapes) && m.shapes.every(isShape))) throw new ModelFileError('Ungültige Grafik im Modell.');
  const ids = new Set<string>();
  for (const b of m.blocks) {
    if (!isStr(b?.id) || !isStr(b.type) || !isNum(b.x) || !isNum(b.y) || typeof b.params !== 'object' || b.params === null)
      throw new ModelFileError(`Ungültiger Block: ${JSON.stringify(b)}`);
    if (b.window !== undefined && !(['x', 'y', 'w', 'h'] as const).every(k => isNum(b.window?.[k]))) throw new ModelFileError(`Ungültiges Scope-Fenster: ${b.id}`);
    if (b.mask !== undefined && !(b.type === 'Submodel' && Array.isArray(b.mask?.params) && (b.mask.text === undefined || isStr(b.mask.text))
      && b.mask.params.every(p => isStr(p?.name) && MASK_NAME.test(p.name) && (p.label === undefined || isStr(p.label)))
      && new Set(b.mask.params.map(p => p.name)).size === b.mask.params.length)) throw new ModelFileError(`Ungültige Maske: ${b.id}`);
    if (b.window?.drawings !== undefined && !validDrawings(b.window.drawings)) throw new ModelFileError(`Ungültige Zeichnung im Scope-Fenster: ${b.id}`);
    if (b.window?.style !== undefined && typeof b.window.style !== 'string') throw new ModelFileError(`Ungültiger Plot-Stil im Scope-Fenster: ${b.id}`);
    if (b.ports !== undefined && !(Array.isArray(b.ports) && b.ports.every(isStr) && new Set(b.ports).size === b.ports.length)) throw new ModelFileError(`Ungültige Parameter-Eingänge: ${b.id}`);
    if (b.size !== undefined && !(Array.isArray(b.size) && b.size.length === 2 && b.size.every(v => isNum(v) && v > 0 && v <= 2000))) throw new ModelFileError(`Ungültige Blockgröße: ${b.id}`);
    if (b.rot !== undefined && ![0, 90, 180, 270].includes(b.rot)) throw new ModelFileError(`Ungültige Drehung (0, 90, 180 oder 270): ${b.id}`);
    if (b.flip !== undefined && typeof b.flip !== 'boolean') throw new ModelFileError(`Ungültiges Spiegeln: ${b.id}`);
    if (b.hideName !== undefined && b.hideName !== true) throw new ModelFileError(`Ungültiges hideName: ${b.id}`);
    if (ids.has(b.id)) throw new ModelFileError(`Block-ID ${b.id} kommt doppelt vor.`);
    for (const [k, v] of Object.entries(b.params))
      // Textparameter dürfen leer sein (Einheit der Anzeige, Grenzen der Kennlinie), Ausdrücke nicht
      if (!isNum(v) && !(isStr(v) && (v.trim() || typeof byType.get(b.type)?.params.find(p => p.name === k)?.default === 'string')) && !(Array.isArray(v) && v.length > 0 && v.every(isNum))) throw new ModelFileError(`Parameter ${b.id}.${k} ist keine Zahl, kein Zahlenvektor und kein Ausdruck.`);
    if (b.sub !== undefined) checkDiagram(b.sub, depth + 1);
    ids.add(b.id);
  }
  for (const l of m.lines) {
    const ok = l && ids.has(l.from?.block) && ids.has(l.to?.block) && Number.isInteger(l.from.port) && Number.isInteger(l.to.port);
    if (!ok || (l.name !== undefined && !isStr(l.name)) || (l.route !== undefined && !(Array.isArray(l.route) && l.route.length % 2 && l.route.every(isNum)))
      || (l.halt !== undefined && !(['>', '≥', '<', '≤'].includes(l.halt?.op) && isNum(l.halt.value))))
      throw new ModelFileError(`Ungültige Linie: ${JSON.stringify(l)}`);
  }
}

export const usesCSharp = (m: Model) => allBlocks(m).some(b => b.block.type.startsWith('cs:'));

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
  /** Den Zustand ändern, ohne dass daraus ein Schritt zum Rückgängigmachen wird. */
  amend(state: string) { this.current = state; }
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
  get state() { return this.current; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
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

export function openFile(accept = `${FILE_EXT},.json,application/json`): Promise<{ name: string; text: string } | undefined> {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = async () => {
      const f = inp.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : undefined);
    };
    inp.addEventListener('cancel', () => resolve(undefined));
    inp.click();
  });
}

export const baseName = (file: string) => file.replace(/\.mpm\.json$|\.json$/i, '');
