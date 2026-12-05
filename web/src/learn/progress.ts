// Lernfortschritt im Browser (localStorage): gelöste Aufgaben je Kurs und Lektion. Export als JSON-Datei.
import { required, type Course, type Lesson } from './course';

const KEY = 'matperfekt.lernen';
type Store = Record<string, Record<string, string[]>>;

class Progress {
  private data: Store = this.load();
  private listeners = new Set<() => void>();

  private load(): Store { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } }
  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private save() { localStorage.setItem(KEY, JSON.stringify(this.data)); for (const l of this.listeners) l(); }

  solved(course: string, lesson: string, task: string) { return this.data[course]?.[lesson]?.includes(task) ?? false; }
  solve(course: string, lesson: string, task: string) {
    if (this.solved(course, lesson, task)) return;
    ((this.data[course] ??= {})[lesson] ??= []).push(task);
    this.save();
  }
  lessonDone(c: Course, l: Lesson) { return required(l).every(t => this.solved(c.id, l.id, t.id)); }
  /** Anteil gelöster Pflichtaufgaben 0…1 */
  share(c: Course) {
    const all = c.lessons.flatMap(l => required(l).map(t => this.solved(c.id, l.id, t.id)));
    return all.length ? all.filter(Boolean).length / all.length : 0;
  }
  reset(course?: string) { if (course) delete this.data[course]; else this.data = {}; this.save(); }
  /** Für die Abgabe oder den Rechnerwechsel */
  export(courses: Course[]): string {
    return JSON.stringify({ exportiert: new Date().toISOString(), kurse: courses.map(c => ({
      id: c.id, titel: c.title, anteil: Math.round(100 * this.share(c)),
      lektionen: c.lessons.map(l => ({ id: l.id, titel: l.title, fertig: this.lessonDone(c, l), geloest: this.data[c.id]?.[l.id] ?? [] })),
    })) }, null, 2);
  }
  /** Übernimmt eine exportierte Datei (gelöste Aufgaben kommen dazu, nichts geht verloren) */
  import(json: string) {
    const d = JSON.parse(json) as { kurse?: { id: string; lektionen?: { id: string; geloest?: string[] }[] }[] };
    if (!Array.isArray(d.kurse)) throw new Error('Keine Datei mit Lernfortschritt');
    for (const k of d.kurse) for (const l of k.lektionen ?? []) for (const t of l.geloest ?? []) {
      const list = ((this.data[k.id] ??= {})[l.id] ??= []);
      if (!list.includes(t)) list.push(t);
    }
    this.save();
  }
}
export const progress = new Progress();
