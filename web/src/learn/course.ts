// Kurse des Lernsystems: kurs.json mit Lektionen, Texte als Markdown daneben (Format: docs/lernsystem.md).
// Eingebaute Kurse liegen in learn/courses/, eigene im geöffneten Projektordner unter kurse/<name>/kurs.json.
import type { Diagram, Model } from '../engine/model';
import type { Check } from './checks';

/** Musterlösung: wird mit "Lösung übernehmen" eingetragen und ausgeführt */
export interface Solution {
  /** Befehl(e) im Command Window, je Zeile einer */
  command?: string;
  /** Skript: ersetzt den Text des offenen Skripts und führt es aus */
  script?: string;
  /** Modell: ersetzt den Inhalt des offenen Modells (Blöcke ohne x/y werden angeordnet) */
  model?: Diagram & Partial<Pick<Model, 'stopTime' | 'step' | 'solver'>>;
}
export interface Task {
  id: string;
  /** Aufgabe (Markdown, kurz) */
  text: string;
  hint?: string;
  solution?: Solution;
  checks: Check[];
  /** Zählt nicht für den Abschluss (z. B. Schritte am echten Board) */
  optional?: boolean;
}
/** Datei, die beim Beginn der Lektion im Projekt angelegt und geöffnet wird */
export interface Start { kind: 'script' | 'model'; /** Text der Datei bzw. Modell als JSON-Objekt */ content?: string | object; /** oder aus dieser Datei des Kurses */ from?: string }
export interface Lesson { id: string; title: string; /** Markdown-Datei des Kurses oder Text */ text: string; start?: Start; tasks: Task[] }
export interface Course { id: string; title: string; description: string; order?: number; lessons: Lesson[]; /** Herkunft: eingebaut oder Ordner im Projekt */ source: 'app' | string }

/** Liest kurs.json und löst Dateiverweise auf. Meldet Fehler mit Ort, damit Lehrende ihre Kurse reparieren können. */
export function parseCourse(json: string, file: (name: string) => string | undefined, source: Course['source']): Course {
  let raw: any;
  try { raw = JSON.parse(json); } catch (e) { throw new Error(`kurs.json ist kein gültiges JSON: ${(e as Error).message}`); }
  const need = (o: any, key: string, where: string) => { if (typeof o?.[key] !== 'string' || !o[key]) throw new Error(`${where}: "${key}" fehlt`); return o[key] as string; };
  const id = need(raw, 'id', 'kurs.json');
  if (!Array.isArray(raw.lessons) || !raw.lessons.length) throw new Error(`${id}: "lessons" fehlt oder ist leer`);
  const ids = new Set<string>();
  const lessons = raw.lessons.map((l: any, i: number): Lesson => {
    const where = `${id}, Lektion ${i + 1}`;
    const lid = need(l, 'id', where);
    if (ids.has(lid)) throw new Error(`${where}: id "${lid}" doppelt`);
    ids.add(lid);
    const text = need(l, 'text', where);
    const md = /\.md$/i.test(text) ? file(text) : text;
    if (md === undefined) throw new Error(`${where}: Datei ${text} fehlt`);
    if (!Array.isArray(l.tasks)) throw new Error(`${where}: "tasks" fehlt`);
    const taskIds = new Set<string>();
    const tasks = l.tasks.map((t: any, j: number): Task => {
      const tw = `${where}, Aufgabe ${j + 1}`, tid = need(t, 'id', tw);
      if (taskIds.has(tid)) throw new Error(`${tw}: id "${tid}" doppelt`);
      taskIds.add(tid);
      need(t, 'text', tw);
      if (!Array.isArray(t.checks) || !t.checks.length) throw new Error(`${tw}: "checks" fehlt`);
      return t as Task;
    });
    let start: Start | undefined = l.start;
    if (start?.from) {
      const content = file(start.from);
      if (content === undefined) throw new Error(`${where}: Datei ${start.from} fehlt`);
      start = { kind: start.kind, content: start.kind === 'model' ? JSON.parse(content) : content };
    }
    return { id: lid, title: need(l, 'title', where), text: md, start, tasks };
  });
  return { id, title: need(raw, 'title', id), description: raw.description ?? '', order: raw.order, lessons, source };
}

/** Eingebaute Kurse, beim Bauen mit eingepackt */
const files = import.meta.glob('./courses/**/*.{json,md,cs}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function builtinCourses(): Course[] {
  return Object.keys(files).filter(p => p.endsWith('/kurs.json')).map(p => {
    const dir = p.slice(0, -'kurs.json'.length);
    return parseCourse(files[p], name => files[dir + name], 'app');
  }).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.title.localeCompare(b.title));
}

/** Eigene Kurse im Projekt: kurse/<name>/kurs.json. Fehlerhafte Kurse kommen als Meldung zurück. */
export async function projectCourses(list: string[], read: (path: string) => Promise<string>): Promise<{ courses: Course[]; errors: string[] }> {
  const courses: Course[] = [], errors: string[] = [];
  for (const p of list.filter(p => /(^|\/)kurse\/[^/]+\/kurs\.json$/i.test(p))) {
    const dir = p.slice(0, -'kurs.json'.length), texts = new Map<string, string>();
    for (const f of list.filter(f => f.startsWith(dir) && /\.(md|cs|json)$/i.test(f))) texts.set(f.slice(dir.length), await read(f));
    try { courses.push(parseCourse(texts.get('kurs.json')!, name => texts.get(name), dir.slice(0, -1))); }
    catch (e) { errors.push(`${p}: ${(e as Error).message}`); }
  }
  return { courses, errors };
}

/** Aufgaben, die für den Abschluss zählen */
export const required = (l: Lesson) => l.tasks.filter(t => !t.optional);
