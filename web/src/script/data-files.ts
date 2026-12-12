// Dateien für Readmatrix, Readtable, Readlines und Writematrix … (Files.cs): Der Skript-Worker rechnet synchron, darum
// bekommt er beim Start die Textdateien des Projekts mit; Schreiben geht sofort zurück an den Haupt-Thread, der die Datei
// in den Projektordner schreibt, und in die mitgegebenen Dateien, damit derselbe Lauf sie wieder lesen kann.

/** Dateiendungen, die Skripte lesen können */
export const DATA_EXT = /\.(csv|txt|dat|tsv|log|asc|dbc|mpws|simstate\.json|cir|net|sp|spi|spice|lib|inc|mod)$/i;
/** .mat (MATLAB): kommt als Workspace-Datei (*.mpws-Text) übersetzt mit, workspace-file.ts */
export const MAT_EXT = /\.mat$/i;
/** Markiert eine .mat-Datei, die sich nicht übersetzen ließ; dahinter der Grund */
export const UNREADABLE = '\u0000Fehler:';
/** Höchstens so viele Zeichen insgesamt mitgeben */
export const DATA_LIMIT = 32 * 1024 * 1024;

/** Liest das Skript Dateien? */
export const readsFiles = (source: string) => /\b(Readmatrix|Readtable|Readlines|readmatrix|readtable|readlines|SimState\.Load|Dbc\.Load|CanLog\.Load|Plotstyle|Spice|Save|Load|save|load)\s*\(/.test(source)
  // Command Window: "load dryer", "save versuch u y"
  || /^\s*(save|load)\s+[\w.\/-]/im.test(source);

const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const clean = (name: string) => name.trim().replaceAll('\\', '/').replace(/^\.?\//, '');

/** Pfad zu einem Namen wie "messung.csv" oder "daten/messung.csv"; Fehlertext, wenn es ihn nicht (eindeutig) gibt */
export function findFile(files: Record<string, string>, name: string): { path: string } | { error: string } {
  const want = clean(name), paths = Object.keys(files);
  if (paths.includes(want)) return { path: want };
  const found = want.includes('/') ? paths.filter(p => p.endsWith('/' + want)) : paths.filter(p => base(p) === want);
  if (found.length === 1) return { path: found[0] };
  if (found.length > 1) return { error: `Datei "${name}" ist nicht eindeutig: ${found.join(', ')}. Bitte mit Ordner angeben.` };
  const known = paths.map(base).sort();
  return { error: `Datei "${name}" gibt es im Projekt nicht.${known.length ? ` Vorhanden: ${known.slice(0, 12).join(', ')}${known.length > 12 ? ' …' : ''}` : ' Im Projekt ist keine lesbare Datei (.csv, .txt, .dat, .tsv, .log, .asc, .mpws, .mat, .simstate.json).'}` };
}

/** Wohin eine geschriebene Datei kommt: vorhandene Datei gleichen Namens überschreiben, sonst der Pfad wie angegeben */
/** ext: erlaubte Endungen (Vorgabe DATA_EXT; Exportgraphics: .svg) */
export function targetPath(files: Record<string, string>, name: string, ext = DATA_EXT): { path: string } | { error: string } {
  const want = clean(name);
  if (!want || want.endsWith('/')) return { error: 'Dateiname fehlt' };
  if (want.split('/').some(p => p === '..')) return { error: `"${name}": ".." ist nicht erlaubt, nur Pfade im Projektordner` };
  if (!ext.test(want)) return { error: `"${name}": Endung ${ext === DATA_EXT ? '.csv, .txt, .dat, .tsv, .log, .asc, .dbc, .mpws oder .simstate.json' : ext.source.replace(/[\\$^]/g, '')} nötig` };
  const f = findFile(files, want);
  return 'path' in f ? f : { path: want };
}
