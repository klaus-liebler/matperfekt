// .m-Import: MATLAB-Skripte nach C# übertragen (dotnet/MatPerfekt.Compiler/MImport). Aus der Dateiauswahl (Projekt-Explorer,
// App „.m-Import“) oder per Drag & Drop auf den Explorer. Je .m-Datei entsteht daneben <name>.cs im aktuellen Ordner des
// Projekts; unsichere Stellen stehen dort als #warning, nicht übersetzte als #error mit dem MATLAB-Text als Kommentar.
import { messageDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { importM, type MNote } from '../csharp/dotnet';
import { output } from '../workspaces/output-panel';
import { openProjectFile } from './editors';
import { project } from './project';

export const isMFile = (f: { name: string }) => /\.m$/i.test(f.name);

/** Freier Dateiname <stem>.cs, <stem> 2.cs … im aktuellen Ordner */
function freeName(stem: string): string {
  const taken = (p: string) => project.files.some(f => f.toLowerCase() === p.toLowerCase());
  let p = `${project.folder}${stem}.cs`;
  for (let n = 2; taken(p); n++) p = `${project.folder}${stem} ${n}.cs`;
  return p;
}

/** Bezeichner-taugliche Dateinamen bleiben, sonst wie in MATLAB üblich ersetzt */
const stemOf = (name: string) => name.replace(/\.m$/i, '').replace(/[\\/:*?"<>|]/g, '_') || 'Import';

export interface MImportSummary { file: string; warnings: number; errors: number; notes: MNote[] }

/** Übersetzt die .m-Dateien, legt die C#-Skripte an und öffnet das letzte. Antwort: je Datei Pfad und Zahl der Meldungen. */
export async function importMFiles(files: File[]): Promise<MImportSummary[]> {
  const mfiles = files.filter(isMFile);
  if (!mfiles.length) return [];
  if (!project.ready) {
    await messageDialog({ title: '.m-Import', message: 'Erst einen Projektordner öffnen: das übersetzte Skript wird dort als .cs-Datei angelegt.' });
    return [];
  }
  const done: MImportSummary[] = [];
  for (const f of mfiles) {
    const result = await importM(await f.text(), f.name);
    const file = freeName(stemOf(f.name));
    await project.write(file, result.code);
    const warnings = result.notes.filter(n => n.severity === 'warning').length, errors = result.notes.length - warnings;
    done.push({ file, warnings, errors, notes: result.notes });
    output.print(`.m-Import: ${f.name} → ${file}: ${errors ? `${errors} nicht übersetzte Stelle(n) (#error), ` : ''}${warnings} Hinweis(e) (#warning)`, errors ? 'error' : 'info');
    for (const n of result.notes) output.print(`  Zeile ${n.line}: ${n.severity === 'error' ? 'nicht übersetzt: ' : ''}${n.message}`, n.severity === 'error' ? 'error' : 'info');
  }
  await openProjectFile(done[done.length - 1].file);
  output.show('out');
  return done;
}

/** Dateiauswahl für .m-Dateien, dann importieren */
export function pickAndImportM(): Promise<MImportSummary[]> {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.m', multiple: true });
    input.addEventListener('change', () => void importMFiles([...input.files ?? []]).then(resolve, e => { void messageDialog({ title: '.m-Import', message: (e as Error).message }); resolve([]); }));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
