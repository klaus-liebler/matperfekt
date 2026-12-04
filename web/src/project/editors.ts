// Verbindet Projektdateien mit den Arbeitsbereichen: öffnen, speichern, umbenennen, löschen.
import { choiceDialog, confirmDialog, messageDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { openWorkspace } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { log } from '../log';
import { EXT, kindOf, nameProblem, stem, withExt, type FileKind } from './files';
import { project } from './project';

/** Ein Arbeitsbereich, der eine Projektdatei bearbeitet. */
export interface FileEditor {
  /** Pfad der geöffneten Datei im Projekt */
  file?: string;
  /** Dateiinhalt beim letzten Lesen oder Schreiben: erkennt Änderungen durch andere Programme */
  synced?: string;
  readonly dirty: boolean;
  readonly suggestedName: string;
  /** Inhalt für die Datei; name ist der Dateiname ohne Endung. */
  fileText(name: string): string;
  /** Zeigt den Dateiinhalt an. Wirft, wenn er nicht lesbar ist, und lässt den bisherigen dann stehen. */
  loadText(text: string, name: string): void | Promise<void>;
  /** Der Inhalt text ist jetzt gespeichert; undefined: er gehört zu keiner Datei mehr. */
  markSaved(text: string | undefined, name?: string): void;
}

export const KIND_LABEL: Record<FileKind, string> = { model: 'Modell', script: 'Skript', blocks: 'C#-Blöcke' };
const WORKSPACE: Record<FileKind, string> = { model: '/', script: '/script', blocks: '/csharp' };
const editors = new Map<FileKind, FileEditor>();

export const registerEditor = (kind: FileKind, e: FileEditor) => void editors.set(kind, e);
export const openFiles = () => [...editors.values()].flatMap(e => (e.file ? [{ file: e.file, dirty: e.dirty }] : []));

/** Zeigt Fehler als Dialog und in den Meldungen. */
export async function guarded(what: string, action: () => Promise<unknown>): Promise<void> {
  try { await action(); } catch (e) {
    log('Projekt', `${what}: ${(e as Error).message}`, 'error');
    await messageDialog({ title: what, message: (e as Error).message });
  }
}

/** Löst den Inhalt von seiner Datei (neues Dokument, anderes Projekt). */
export function detach(e: FileEditor, dirty: boolean) {
  e.file = e.synced = undefined;
  if (dirty) e.markSaved(undefined);
  project.changed();
}

export async function save(kind: FileKind): Promise<boolean> {
  const e = editors.get(kind)!;
  let file = e.file;
  if (file) {
    const disk = (await project.exists(file)) ? await project.read(file) : undefined;
    if (disk !== undefined && disk !== e.synced && !(await confirmDialog({
      title: 'Datei überschreiben?', message: `„${file}“ wurde außerhalb von MatPerfekt geändert.`, confirm: 'Überschreiben', danger: true }))) return false;
  } else {
    const name = await promptDialog({ title: `${KIND_LABEL[kind]} speichern`, message: `Im Projekt „${project.name}“`, label: 'Dateiname',
      value: e.suggestedName + EXT[kind], confirm: 'Speichern', validate: v => problem(v, kind) });
    if (!name) return false;
    file = withExt(name, kind);
    if ((await project.exists(file)) && !(await confirmDialog({ title: 'Datei überschreiben?', message: `„${file}“ gibt es schon.`, confirm: 'Überschreiben', danger: true }))) return false;
  }
  const text = e.fileText(stem(file));
  await project.write(file, text);
  e.file = file; e.synced = text;
  e.markSaved(text, stem(file));
  log('Projekt', `${file} gespeichert`);
  project.changed();
  return true;
}

/** Vor dem Ersetzen des Inhalts: ungespeicherte Änderungen sichern? false: abbrechen. */
export async function mayReplace(kind: FileKind): Promise<boolean> {
  const e = editors.get(kind)!;
  if (!e.dirty) return true;
  const a = await choiceDialog({ title: 'Ungespeicherte Änderungen', message: `${KIND_LABEL[kind]} „${e.file ?? e.suggestedName}“ speichern?`,
    choices: [{ id: 'drop', label: 'Verwerfen', danger: true }, { id: 'save', label: 'Speichern', primary: true }] });
  return a === 'drop' || (a === 'save' && (await save(kind)));
}

export async function openProjectFile(path: string): Promise<void> {
  const kind = kindOf(path);
  if (!kind) return;
  const e = editors.get(kind)!;
  if (e.file !== path) {
    const text = await project.read(path);
    // Ein Modell bringt seinen C#-Code mit und ersetzt den im Arbeitsbereich "C#-Blöcke"
    if (!(await mayReplace(kind)) || (kind === 'model' && !(await mayReplace('blocks')))) return;
    await e.loadText(text, stem(path));
    e.file = path; e.synced = text;
    e.markSaved(e.fileText(stem(path)), stem(path));
    project.changed();
  }
  openWorkspace(WORKSPACE[kind]);
}

const problem = (v: string, kind: FileKind) => nameProblem(v) ??
  (kindOf(withExt(v, kind)) !== kind ? `Die Endung gehört zu einer anderen Dateiart (${KIND_LABEL[kind]}: ${EXT[kind]})` : null);

export async function createFile(kind: FileKind, text: string): Promise<void> {
  const name = await promptDialog({ title: `Neu: ${KIND_LABEL[kind]}`, label: 'Dateiname (Unterordner mit /)', value: `Neu${EXT[kind]}`, confirm: 'Anlegen', validate: v => problem(v, kind) });
  if (!name) return;
  const file = withExt(name, kind);
  if (await project.exists(file)) throw new Error(`„${file}“ gibt es schon`);
  await project.write(file, text);
  await openProjectFile(file);
}

export async function renameFile(path: string): Promise<void> {
  const kind = kindOf(path)!;
  const name = await promptDialog({ title: 'Umbenennen', label: 'Dateiname (Unterordner mit /)', value: path, confirm: 'Umbenennen', validate: v => problem(v, kind) });
  if (!name || withExt(name, kind) === path) return;
  await project.rename(path, withExt(name, kind));
  for (const e of editors.values()) if (e.file === path) e.file = withExt(name, kind);
  project.changed();
}

export async function deleteFile(path: string): Promise<void> {
  if (!(await confirmDialog({ title: 'Datei löschen?', message: `„${path}“ wird endgültig gelöscht (${project.name}).`, confirm: 'Löschen', danger: true }))) return;
  await project.remove(path);
  for (const e of editors.values()) if (e.file === path) detach(e, true);
}

/** Anderes Projekt: die Inhalte bleiben offen, gehören aber zu keiner Datei mehr. */
project.onSwitch = () => { for (const e of editors.values()) if (e.file) detach(e, true); };
