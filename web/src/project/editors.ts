// Dokumente und Projektdateien: öffnen, speichern, schließen, umbenennen, löschen.
import { shareLink } from './share';
import { choiceDialog, confirmDialog, messageDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import { parse, serialize } from '../model-io';
import { csharp, exampleModel } from '../model-store';
import { sampleCs } from '../sample.cs';
import { sampleControl } from '../script/sample-control';
import { sampleScript } from '../script/sample-script';
import { EXAMPLE_STYLES, NEW_STYLE, styleText } from '../ui/plot-style';
import { EXAMPLE_MEASUREMENT, measurementText, NEW_MEASUREMENT } from '../can/measurement';
import { CIRCUIT_EXAMPLES, NEW_CIRCUIT } from '../circuit/samples';
import { NEW_SCHEMATIC, SCHEMATIC_EXAMPLES } from '../schematic/samples';
import { schematicText } from '../schematic/model';
import { decodeAsc, parseAsc } from '../schematic/asc';
import { DeviceDoc, ModelDoc, SchematicDoc, TextDoc, documents, type Doc, type FileDoc } from './documents';
import { EXT, fileName, kindOf, nameProblem, stem, withExt, type FileKind } from './files';
import { project } from './project';
import { dropSession } from './session';
import { loadWorkspaceFile } from '../script/workspace-dialogs';
import { PaperDoc } from '../paper/paper-doc';

export const KIND_LABEL: Record<FileKind, string> = { model: 'Modell', script: 'Skript', blocks: 'C#-Blöcke', plotstyle: 'Plot-Style', can: 'CAN-Messung', circuit: 'Schaltung', schematic: 'Schaltplan', paper: 'LaTeX' };

const modelText = (name: string, empty = false) => serialize({ name, model: { ...exampleModel(), ...(empty ? { blocks: [], lines: [] } : {}) }, csharp: '' });
const EMPTY: Record<FileKind, () => string> = {
  model: () => modelText('Neu', true),
  script: () => '',
  blocks: () => `[Block("Mein Block")]
public sealed class MeinBlock : Block
{
    [Input]  public double U;
    [Output] public double Y;

    public override void Output(double t) => Y = U;
}
`,
  plotstyle: () => styleText(NEW_STYLE),
  can: () => measurementText(NEW_MEASUREMENT),
  circuit: () => NEW_CIRCUIT,
  schematic: () => schematicText(NEW_SCHEMATIC),
  paper: () => '', // neue Paper entstehen aus der Vorlage (paper/new-paper.ts)
};
/** Beispiele: werden als neue Datei im Projekt angelegt. */
export const EXAMPLES: Record<FileKind, { name: string; text: () => string }[]> = {
  model: [{ name: 'Regelkreis', text: () => modelText('Regelkreis') }],
  script: [{ name: 'Simulation', text: () => sampleScript }, { name: 'Regelung', text: () => sampleControl }],
  blocks: [{ name: 'Beispielblöcke', text: () => sampleCs }],
  plotstyle: EXAMPLE_STYLES.map(e => ({ name: e.name, text: () => styleText(e.style) })),
  can: [{ name: 'Virtueller Prüfstand', text: () => measurementText(EXAMPLE_MEASUREMENT) }],
  circuit: CIRCUIT_EXAMPLES.map(e => ({ name: e.name, text: () => e.text })),
  schematic: SCHEMATIC_EXAMPLES.map(e => ({ name: e.name, text: () => e.text })),
  paper: [],
};

/** Zeigt Fehler als Dialog und in den Meldungen. */
export async function guarded(what: string, action: () => Promise<unknown>): Promise<void> {
  try { await action(); } catch (e) {
    log('Projekt', `${what}: ${(e as Error).message}`, 'error');
    await messageDialog({ title: what, message: (e as Error).message });
  }
}

/** Dokument aus einem Dateiinhalt. Wirft bei kaputten Dateien. */
export function docFromText(kind: FileKind, name: string, text: string, saved = true): FileDoc {
  if (kind === 'schematic') return new SchematicDoc(name, text, saved);
  if (kind === 'paper') return new PaperDoc(name, text, saved);
  if (kind !== 'model') return new TextDoc(kind, name, text, saved);
  const file = parse(text);
  // Der C#-Code im Modell bekommt erst einen Tab, wenn man ihn öffnet
  const code = !file.csharp ? undefined : documents.list.find((d): d is TextDoc => d.kind === 'blocks' && (d as TextDoc).text === file.csharp) ?? new TextDoc('blocks', `C#-Code von ${name}`, file.csharp);
  return new ModelDoc(name, file.model, code, saved);
}

/** Kopiert einen Link mit der Datei (Teilen ohne Server, project/share.ts) in die Zwischenablage. */
export async function copyShareLink(d: FileDoc): Promise<void> {
  const text = d instanceof ModelDoc ? d.fileText(d.name) : (d as TextDoc).text;
  const link = await shareLink({ kind: d.kind as FileKind, name: d.name, text });
  await navigator.clipboard.writeText(link);
  log('Projekt', `Link auf „${d.name}“ kopiert (${(link.length / 1000).toFixed(1)} KB). Wer ihn öffnet, bekommt eine Kopie; nichts geht an einen Server.`);
  await messageDialog({ title: 'Link kopiert', message: `Der Link enthält „${d.name}“ selbst (${(link.length / 1000).toFixed(1)} KB) und liegt in der Zwischenablage. Wer ihn öffnet, bekommt eine ungespeicherte Kopie. Der Inhalt steht hinter # und geht nicht an den Server.` });
}

export async function save(d: FileDoc): Promise<boolean> {
  // Beispielordner (schreibgeschützt): „Speichern unter“ in einen Arbeitsordner mit allen Beispielen
  if (project.readOnly) {
    if (!(await confirmDialog({ title: 'Beispielordner ist schreibgeschützt', confirm: 'Arbeitsordner wählen',
      message: 'Alle Beispiele werden in einen Ordner deiner Wahl kopiert, die Datei dort gespeichert und der Ordner geöffnet.' }))) return false;
    const path = d.file ?? project.folder + d.name + EXT[d.kind];
    if (!(await project.copyExamples({ path, text: d.fileText(stem(path)) }))) return false;
    await openProjectFile(path);
    log('Projekt', `„${path}“ im Arbeitsordner „${project.name}“ gespeichert`);
    return true;
  }
  let file = d.file;
  if (file) {
    const disk = (await project.exists(file)) ? await project.read(file) : undefined;
    if (disk !== undefined && disk !== d.synced && !(await confirmDialog({
      title: 'Datei überschreiben?', message: `„${file}“ wurde außerhalb von MatPerfekt geändert.`, confirm: 'Überschreiben', danger: true }))) return false;
  } else {
    const name = await promptDialog({ title: `${KIND_LABEL[d.kind]} speichern`, message: `Im Projekt „${project.name}“`, label: 'Dateiname',
      value: project.folder + d.name + EXT[d.kind], confirm: 'Speichern', validate: v => problem(v, d.kind) });
    if (!name) return false;
    file = withExt(name, d.kind);
    if (documents.list.some(o => o !== d && o.file === file)) throw new Error(`„${file}“ ist in einem anderen Tab geöffnet`);
    if ((await project.exists(file)) && !(await confirmDialog({ title: 'Datei überschreiben?', message: `„${file}“ gibt es schon.`, confirm: 'Überschreiben', danger: true }))) return false;
  }
  const text = d.fileText(stem(file));
  await project.write(file, text);
  if (d instanceof PaperDoc) await d.saveSide(); // Literatur des Papers
  d.name = stem(file);
  d.attach(file, text);
  d.mark(d.fileText(d.name) === text); // während des Schreibens weitergetippt: bleibt ungespeichert
  log('Projekt', `${file} gespeichert`);
  project.changed();
  return true;
}

/** Befehl „Neu laden“: Datei neu lesen (fragt bei ungespeicherten Änderungen) */
export async function reloadFromDisk(d: FileDoc): Promise<void> {
  if (!d.file) return;
  if (d.dirty && !(await confirmDialog({ title: 'Neu laden', message: `„${d.title}“ hat ungespeicherte Änderungen. Verwerfen und die Datei neu lesen?`, confirm: 'Neu laden', danger: true }))) return;
  const { watcher } = await import('./watch');
  await watcher.reloadNow(d);
}

/** Der C#-Code steckt in einem offenen Modell und wird mit ihm gespeichert. */
const inModel = (d: FileDoc) => !d.file && documents.list.some(m => m instanceof ModelDoc && m.code === d && m.codeText !== '');

export async function close(d: Doc): Promise<void> {
  if (!(d instanceof DeviceDoc) && d.dirty && !inModel(d)) {
    const a = await choiceDialog({ title: 'Ungespeicherte Änderungen', message: `${KIND_LABEL[d.kind]} „${d.title}“ speichern?`,
      choices: [{ id: 'drop', label: 'Verwerfen', danger: true }, { id: 'save', label: 'Speichern', primary: true }] });
    if (a !== 'drop' && !(a === 'save' && (await save(d)))) return;
  }
  documents.remove(d);
}

/** Ordner schließen; fragt bei ungespeicherten Tabs. */
export async function closeProject(): Promise<void> {
  const dirty = documents.files.filter(d => d.dirty && !inModel(d));
  if (dirty.length) {
    const a = await choiceDialog({ title: 'Ungespeicherte Änderungen', message: `Vor dem Schließen speichern? ${dirty.map(d => d.title).join(', ')}`,
      choices: [{ id: 'drop', label: 'Verwerfen', danger: true }, { id: 'save', label: 'Alle speichern', primary: true }] });
    if (!a) return;
    if (a === 'save') for (const d of dirty) if (!(await save(d))) return;
  }
  dropSession();
  documents.clear();
  csharp.reset();
  project.close();
}

/** Inhaltsart für die Vorschau im Browser; Textdateien als Text, Unbekanntes wird heruntergeladen */
const PREVIEW_TYPES: [RegExp, string][] = [
  [/\.html?$/i, 'text/html;charset=utf-8'], [/\.svg$/i, 'image/svg+xml'], [/\.png$/i, 'image/png'], [/\.jpe?g$/i, 'image/jpeg'],
  [/\.gif$/i, 'image/gif'], [/\.webp$/i, 'image/webp'], [/\.pdf$/i, 'application/pdf'],
  [/\.(csv|tsv|txt|dat|log|dbc|m|md|json|xml|ini|cfg|yaml|yml|h|c|cpp|py)$/i, 'text/plain;charset=utf-8'],
];
export const previewType = (path: string) => PREVIEW_TYPES.find(([re]) => re.test(path))?.[1];

/** Andere Dateien (Bericht aus Publish, Bilder, CSV, PDF …) in einem neuen Browser-Tab zeigen; Unbekanntes herunterladen */
export async function openOther(path: string): Promise<void> {
  const type = previewType(path);
  // Fenster sofort öffnen (noch im Doppelklick), sonst blockiert der Browser es nach dem Lesen der Datei
  const w = type ? window.open('', '_blank') : null;
  const url = URL.createObjectURL(new Blob([await project.readFile(path)], { type: type ?? 'application/octet-stream' }));
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (w) { w.location.href = url; return; }
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName(path) });
  a.click();
}

export async function openProjectFile(path: string): Promise<void> {
  const kind = kindOf(path);
  // Workspace-Dateien: Inhalt zeigen und in den Workspace laden (wie load in MATLAB)
  if (/\.(mpws|mat)$/i.test(path)) return loadWorkspaceFile(path);
  if (/\.asc$/i.test(path)) return importAsc(path);
  if (!kind) return openOther(path);
  let d = documents.files.find(o => o.file === path);
  if (!d) {
    const text = await project.read(path);
    d = documents.files.find(o => o.file === path); // Doppelklick: inzwischen schon geöffnet
    if (!d) { d = docFromText(kind, stem(path), text); d.attach(path, text); }
  }
  documents.activate(d);
}

/** LTspice-Schaltplan übernehmen: wird ein neuer, ungespeicherter Schaltplan (Speichern legt eine .mpsch daneben an) */
export async function importAsc(path: string): Promise<void> {
  const { schematic, warnings } = parseAsc(decodeAsc(new Uint8Array(await (await project.readFile(path)).arrayBuffer())));
  const name = fileName(path).replace(/\.asc$/i, ''), d = new SchematicDoc(name, schematicText(schematic), false);
  documents.activate(d);
  log('Projekt', `${path} aus LTspice übernommen: ${schematic.parts.length} Bauteile, ${schematic.wires.length} Leitungen. Speichern legt ${name}.mpsch an.`);
  for (const w of warnings) log('Projekt', `${path}: ${w}`, 'warn');
  if (warnings.length) await messageDialog({ title: 'LTspice-Schaltplan übernommen', message: [`${schematic.parts.length} Bauteile übernommen. Nicht übernommen:`, ...warnings] });
}

const problem = (v: string, kind: FileKind) => nameProblem(v) ??
  (kindOf(withExt(v, kind)) !== kind ? `Die Endung gehört zu einer anderen Dateiart (${KIND_LABEL[kind]}: ${EXT[kind]})` : null);

/** Legt eine Datei im Projekt an (fragt nach dem Namen) und öffnet sie. */
export async function createFile(kind: FileKind, text = EMPTY[kind](), suggested = 'Neu'): Promise<void> {
  if (kind === 'paper' && !text) return (await import('../paper/new-paper')).newPaper();
  const taken = (v: string) => project.files.some(f => f.toLowerCase() === withExt(v, kind).toLowerCase());
  let free = project.folder + suggested;
  for (let n = 2; taken(free); n++) free = `${project.folder}${suggested} ${n}`;
  const name = await promptDialog({ title: `Neu: ${KIND_LABEL[kind]}`, label: 'Dateiname (Unterordner mit /)', value: free + EXT[kind], confirm: 'Anlegen',
    validate: v => problem(v, kind) ?? (taken(v) ? 'Diese Datei gibt es schon' : null) });
  if (!name) return;
  const file = withExt(name, kind);
  if (await project.exists(file)) throw new Error(`„${file}“ gibt es schon`);
  await project.write(file, text);
  await openProjectFile(file);
}

/** Fragt nach der Dateiart und legt eine Datei an. */
export async function newFile(): Promise<void> {
  const kind = await choiceDialog({ title: 'Neue Datei', choices: (Object.keys(KIND_LABEL) as FileKind[]).map(k => ({ id: k, label: KIND_LABEL[k] })) }) as FileKind | null;
  if (kind) await createFile(kind);
}

export async function renameFile(path: string): Promise<void> {
  const kind = kindOf(path);
  const name = await promptDialog({ title: 'Umbenennen', label: 'Dateiname (Unterordner mit /)', value: path, confirm: 'Umbenennen', validate: v => (kind ? problem(v, kind) : nameProblem(v)) });
  const to = name && kind ? withExt(name, kind) : name;
  if (!to || to === path) return;
  const open = documents.list.filter(d => d.file === path);
  await project.rename(path, to);
  for (const d of open) { d.file = to; d.name = stem(to); }
  project.changed();
}

export async function deleteFile(path: string): Promise<void> {
  if (!(await confirmDialog({ title: 'Datei löschen?', message: `„${path}“ wird endgültig gelöscht (${project.name}).`, confirm: 'Löschen', danger: true }))) return;
  const open = documents.list.filter(d => d.file === path);
  await project.remove(path);
  for (const d of open) {
    if (!d.dirty) documents.remove(d);
    else d.file = d.synced = undefined; // ungespeicherte Änderungen bleiben im Tab
  }
  project.changed();
}
