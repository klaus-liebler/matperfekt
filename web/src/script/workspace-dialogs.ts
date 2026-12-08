// Workspace speichern und laden über die Oberfläche: Knöpfe über der Variablentabelle im Command Window und Doppelklick auf
// eine .mpws- oder .mat-Datei im Explorer. Beides führt am Ende Save(...) bzw. Load(...) im Command Window aus, damit
// es genauso im Verlauf steht wie getippt (Script-API: WorkspaceFile.cs). Vorher zeigt der Dialog, was in der Datei
// steht, und fragt, ob gleichnamige Variablen ersetzt werden sollen.
import { choiceDialog, confirmDialog, listDialog, messageDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { project } from '../project/project';
import { fileName, nameProblem } from '../project/files';
import { output } from '../workspaces/output-panel';
import { scripts } from './engine';
import { MAT_EXT } from './data-files';
import { WS_EXT, parseWorkspace, previewOf, sizeOf, workspaceText } from './workspace-file';

export const isWorkspaceFile = (path: string) => /\.(mpws|mat)$/i.test(path);
const call = (fn: string, args: string[]) => `${fn}(${args.map(a => JSON.stringify(a)).join(', ')});`;

/** Inhalt zeigen, bei gleichnamigen Variablen fragen, dann Load(...) ausführen */
export async function loadWorkspaceFile(path: string): Promise<void> {
  let file;
  try { file = parseWorkspace(await workspaceText(path, () => project.readFile(path)), fileName(path)); }
  catch (e) { await messageDialog({ title: 'Workspace laden', message: (e as Error).message }); return; }
  const usable = file.vars.filter(v => v.type !== 'null');
  const skipped = [...file.skipped, ...file.vars.filter(v => v.type === 'null').map(v => ({ name: v.name, type: 'null', reason: (v as { reason?: string }).reason }))];
  const have = new Set(output.vars.map(v => v.name)), clash = usable.filter(v => have.has(v.name)).map(v => v.name);
  const message = [
    `${fileName(path)}${MAT_EXT.test(path) ? ' (MATLAB)' : ''}: ${usable.length} Variable${usable.length === 1 ? '' : 'n'}`,
    ...usable.slice(0, 30).map(v => `${v.name}: ${v.type}, ${sizeOf(v)}${previewOf(v) ? ` = ${previewOf(v)}` : ''}`),
    ...(usable.length > 30 ? [`… und ${usable.length - 30} weitere`] : []),
    ...(skipped.length ? [`Nicht ladbar: ${skipped.map(s => `${s.name} (${s.reason ?? s.type})`).join('; ')}`] : []),
    ...(clash.length ? [`Schon im Workspace, wird ersetzt: ${clash.join(', ')}`] : []),
  ];
  if (!usable.length) { await messageDialog({ title: 'Workspace laden', message }); return; }
  const fresh = usable.filter(v => !have.has(v.name)).map(v => v.name);
  const choice = await choiceDialog({ title: 'Workspace laden', message, choices: clash.length
    ? [...(fresh.length ? [{ id: 'new', label: 'Nur neue laden' }] : []), { id: 'all', label: 'Alle laden und ersetzen', primary: true, danger: true }]
    : [{ id: 'all', label: 'Laden', primary: true }] });
  if (!choice) return;
  await scripts.command(call('Load', [path, ...(choice === 'new' ? fresh : [])]));
}

/** Knopf „Laden…“: eine Workspace-Datei des Projekts wählen */
export async function pickWorkspaceFile(): Promise<void> {
  const items = project.files.filter(isWorkspaceFile).map(p => ({ id: p, label: p, detail: MAT_EXT.test(p) ? 'MATLAB' : 'MatPerfekt' }));
  const path = await listDialog({ title: 'Workspace laden', items, confirm: 'Weiter', empty: 'Im Projekt gibt es keine Workspace-Datei (.mpws) und keine .mat-Datei.' });
  if (path) await loadWorkspaceFile(path);
}

/** Knopf „Speichern…“: Dateiname erfragen, dann Save(...) */
export async function saveWorkspaceFile(): Promise<void> {
  if (!project.ready) { await messageDialog({ title: 'Workspace speichern', message: 'Dafür muss ein Projektordner offen sein (Datei › Ordner öffnen).' }); return; }
  const withExt = (v: string) => v.trim().toLowerCase().endsWith(WS_EXT) ? v.trim() : v.trim() + WS_EXT;
  const name = await promptDialog({ title: 'Workspace speichern', label: 'Dateiname (Unterordner mit /)', value: project.folder + 'workspace' + WS_EXT, confirm: 'Speichern',
    validate: v => nameProblem(withExt(v)) ?? (MAT_EXT.test(v.trim()) ? '.mat schreibt MatPerfekt nicht, nur .mpws' : null) });
  if (!name) return;
  const path = withExt(name);
  if (project.files.some(f => f.toLowerCase() === path.toLowerCase())
    && !await confirmDialog({ title: 'Workspace speichern', message: `${path} gibt es schon. Ersetzen?`, confirm: 'Ersetzen', danger: true })) return;
  await scripts.command(call('Save', [path]));
}
