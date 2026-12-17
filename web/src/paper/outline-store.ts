// Gliederung des vorderen LaTeX-Dokuments für den Projekt-Explorer (wie „File outline“ in Overleaf, eigene Umsetzung).
// Klein und ohne Abhängigkeiten, damit der Explorer sie laden kann, ohne den LaTeX-Editor mitzuladen.
export interface OutlineEntry { level: number; title: string; label: string; star: boolean }

class OutlineStore {
  items: OutlineEntry[] = [];
  /** Index des Abschnitts an der Schreibmarke (-1: davor oder unbekannt) */
  current = -1;
  /** Dateiname des Dokuments (Überschrift der Gliederung) */
  file = '';
  private go?: (i: number) => void;
  private listeners = new Set<() => void>();
  set(file: string, items: OutlineEntry[], current: number, go: (i: number) => void) {
    const same = file === this.file && current === this.current && JSON.stringify(items) === JSON.stringify(this.items);
    this.file = file; this.items = items; this.current = current; this.go = go;
    if (!same) this.emit();
  }
  clear() { if (!this.file) return; this.file = ''; this.items = []; this.current = -1; this.go = undefined; this.emit(); }
  open(i: number) { this.go?.(i); }
  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  private emit() { for (const f of this.listeners) f(); }
}
export const paperOutline = new OutlineStore();
