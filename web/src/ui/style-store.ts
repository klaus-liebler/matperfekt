// Plot-Stile aus dem Projekt für Plotfenster (Scope, Skript-Diagramme): Liste aller *.mpstyle.json (auch in Unterordnern),
// Lesen mit Zwischenspeicher. Ist die Datei im Editor offen, gilt ihr aktueller Text: Änderungen im Formular sieht man
// sofort in jedem Plotfenster, das den Stil benutzt.
import { documents, TextDoc } from '../project/documents';
import { kindOf } from '../project/files';
import { project } from '../project/project';
import { parseStyle, type PlotStyle } from './plot-style';

interface Entry { style?: PlotStyle; error?: string; json?: string; stale: boolean; loading?: boolean }
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

/** Alle Stil-Dateien im geöffneten Projekt, relative Pfade, sortiert */
export const styleFiles = () => (project.ready ? project.files.filter(f => kindOf(f) === 'plotstyle') : []);

/** Benachrichtigt, wenn sich ein benutzter Stil geändert hat (Datei gespeichert, Text im Editor geändert) */
export function subscribeStyles(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }

const openDoc = (path: string) => documents.list.find((d): d is TextDoc => d instanceof TextDoc && d.kind === 'plotstyle' && d.file === path);

/** Neuen Stand eintragen; meldet nur echte Änderungen */
function put(path: string, e: Entry, next: { style?: PlotStyle; error?: string }) {
  const json = JSON.stringify(next);
  e.stale = false; e.loading = false;
  if (json === e.json) return;
  e.json = json; e.style = next.style; e.error = next.error;
  notify();
}

function refresh(path: string, e: Entry) {
  const d = openDoc(path);
  if (d) {
    try { put(path, e, { style: parseStyle(d.text, path) }); } catch (err) { put(path, e, { style: e.style, error: (err as Error).message }); }
    return;
  }
  if (e.loading || !project.ready) return;
  e.loading = true;
  project.read(path).then(text => put(path, e, { style: parseStyle(text, path) }), err => put(path, e, { error: (err as Error).message }));
}

/** Stil zu einem Pfad, sofort aus dem Zwischenspeicher; beim ersten Mal wird gelesen und danach benachrichtigt */
export function styleFor(path: string | undefined): PlotStyle | undefined {
  if (!path) return undefined;
  let e = cache.get(path);
  if (!e) { e = { stale: true }; cache.set(path, e); }
  if (e.stale || openDoc(path)) refresh(path, e);
  return e.style;
}

/** Fehler beim Lesen des Stils (Datei fehlt, JSON kaputt) */
export const styleError = (path: string | undefined) => (path ? cache.get(path)?.error : undefined);

/** Stil sicher lesen (Dialog): wirft bei Fehlern */
export async function loadStyle(path: string): Promise<PlotStyle> {
  const d = openDoc(path);
  return parseStyle(d ? d.text : await project.read(path), path);
}

// Jede Änderung im Projekt (Speichern, Tippen im Editor, anderer Ordner): benutzte Stile neu prüfen
project.subscribe(() => {
  for (const [path, e] of cache) { e.stale = true; refresh(path, e); }
});
