// Ablauf im Lernsystem: Kurs wählen, Lektion beginnen (Startdatei öffnen), Aufgaben prüfen, Hinweis und Lösung zeigen.
// Die Verbindung zur App (Workspace, Skript, Modell) setzt app.ts über learn.host.
import type { Model } from '../engine/model';
import { builtinCourses, projectCourses, required, type Course, type Lesson, type Solution, type Task } from './course';
import { runChecks, type CheckResult, type LearnContext } from './checks';
import { progress } from './progress';

export interface LearnHost extends LearnContext {
  ready(): boolean;
  /** Liste der Dateien unter kurse/ im Projekt (leer ohne Ordner) */
  courseFiles(): Promise<string[]>;
  read(path: string): Promise<string>;
  /** Legt die Datei an, falls es sie nicht gibt, und öffnet sie */
  openFile(path: string, kind: 'script' | 'model', content: string | object): Promise<void>;
  runCommand(text: string): Promise<void>;
  runScript(text: string): Promise<void>;
  /** Fertig, wenn das Modell gerechnet ist */
  setModel(m: Model): Promise<void>;
  /** Panel ein- oder ausblenden */
  show(open: boolean): void;
}

export interface TaskState { results?: CheckResult[]; hint?: boolean; solution?: boolean; busy?: boolean }

class Learn {
  host?: LearnHost;
  courses: Course[] = [];
  errors: string[] = [];
  course?: Course;
  lesson?: Lesson;
  state = new Map<string, TaskState>();
  open = false;
  private listeners = new Set<() => void>();

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  changed() { for (const l of this.listeners) l(); }

  /** Eingebaute Kurse und die des offenen Projekts */
  async load() {
    const own = this.host?.ready() ? await projectCourses(await this.host.courseFiles(), p => this.host!.read(p)).catch(e => ({ courses: [], errors: [(e as Error).message] })) : { courses: [], errors: [] };
    let builtin: Course[] = [];
    try { builtin = builtinCourses(); } catch (e) { own.errors.unshift((e as Error).message); }
    this.courses = [...builtin, ...own.courses];
    this.errors = own.errors;
    if (this.course) this.course = this.courses.find(c => c.id === this.course!.id && c.source === this.course!.source);
    if (this.lesson) this.lesson = this.course?.lessons.find(l => l.id === this.lesson!.id);
    this.changed();
  }

  show(open = true) { this.open = open; this.host?.show(open); this.changed(); }
  overview() { this.course = undefined; this.lesson = undefined; this.show(); }
  pick(c: Course) { this.course = c; this.lesson = undefined; this.show(); }

  /** Beginnt eine Lektion: Startdatei anlegen bzw. öffnen. Ohne Lektion: die erste offene des Kurses. */
  async begin(c: Course, l = c.lessons.find(l => !progress.lessonDone(c, l)) ?? c.lessons[0]) {
    this.course = c;
    this.lesson = l;
    this.state = new Map();
    this.show();
    await this.openStart();
  }

  /** Datei der Lektion im Projekt: Lernen/<kurs>/<lektion>.cs bzw. .mpm.json */
  startPath(c = this.course!, l = this.lesson!) { return l.start && `Lernen/${c.id}/${l.id}${l.start.kind === 'model' ? '.mpm.json' : '.cs'}`; }

  async openStart() {
    const l = this.lesson, path = this.startPath();
    if (!l?.start || !path || !this.host) return;
    if (!this.host.ready()) throw new Error('Für diese Lektion erst einen Ordner öffnen (Start → Ordner öffnen)');
    await this.host.openFile(path, l.start.kind, l.start.content ?? (l.start.kind === 'script' ? `// ${l.title}\n` : {}));
  }

  next() {
    const c = this.course, i = c && this.lesson ? c.lessons.indexOf(this.lesson) : -1;
    if (c && i >= 0 && i + 1 < c.lessons.length) return this.begin(c, c.lessons[i + 1]);
    this.lesson = undefined;
    this.changed();
  }

  task(t: Task): TaskState { let s = this.state.get(t.id); if (!s) this.state.set(t.id, s = {}); return s; }
  toggle(t: Task, what: 'hint' | 'solution') { const s = this.task(t); s[what] = !s[what]; this.changed(); }

  async check(t: Task): Promise<boolean> {
    if (!this.host || !this.course || !this.lesson) return false;
    const s = this.task(t), c = this.course, l = this.lesson;
    s.busy = true;
    this.changed();
    try {
      s.results = await runChecks(t.checks, this.host);
      const ok = s.results.every(r => r.ok);
      if (ok) progress.solve(c.id, l.id, t.id);
      return ok;
    } finally { s.busy = false; this.changed(); }
  }

  /** Trägt die Musterlösung ein und führt sie aus (Befehle, Skript, Modell). */
  async apply(t: Task) {
    const h = this.host, sol: Solution | undefined = t.solution;
    if (!h || !sol) return;
    if (this.lesson?.start && (sol.script || sol.model)) await this.openStart();
    if (sol.model) await h.setModel({ stopTime: 10, step: 0.01, ...sol.model } as Model);
    if (sol.script !== undefined) await h.runScript(sol.script);
    if (sol.command) for (const line of sol.command.split('\n').filter(s => s.trim())) await h.runCommand(line);
  }

  /** Alle Pflichtaufgaben der Lektion gelöst */
  get lessonDone() { return !!(this.course && this.lesson && progress.lessonDone(this.course, this.lesson)); }
  required = required;
}
export const learn = new Learn();
