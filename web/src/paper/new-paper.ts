// Neues LaTeX-Dokument aus einer Vorlage (Vorlagenprofil, zuerst AALE 2027) und Import der Vorlagen-ZIP.
// Die ZIP liefert MatPerfekt nicht mit (Lizenz der Vorlage ungeklärt): man lädt sie einmal hoch, sie bleibt im Browser.
import { choiceDialog, messageDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { project } from '../project/project';
import { nameProblem } from '../project/files';
import { openProjectFile } from '../project/editors';
import { log } from '../log';
import { pdfFromContent } from './eps-to-pdf';
import { examplePaperTex, MAIN_FILE, newPaperTex, paperFiles, PROFILES, readTemplateZip, storedTemplate, storeTemplate, type Profile, type Template } from './profile';
import { pickLocalFiles } from './dialogs';

/** Vorlagen-ZIP wählen, prüfen und im Browser ablegen */
export async function importTemplate(p: Profile = PROFILES[0]): Promise<Template | undefined> {
  const [file] = await pickLocalFiles('.zip,application/zip');
  if (!file) return undefined;
  const zip = new Uint8Array(await file.arrayBuffer());
  const t = await readTemplateZip(p, zip);
  await storeTemplate(p, zip);
  log('LaTeX', `Vorlage ${p.title} übernommen (${file.name}, ${t.files.size} Dateien).`);
  return t;
}

/** Vorlage aus dem Browser, sonst nach der ZIP fragen */
export async function templateFor(p: Profile): Promise<Template | undefined> {
  const t = await storedTemplate(p).catch(() => undefined);
  if (t) return t;
  const go = await choiceDialog({ title: `Vorlage ${p.title}`, message: [
    `Für ein LaTeX-Dokument nach ${p.conference} braucht MatPerfekt einmal die Vorlage der Tagung (${p.zipName}).`,
    `Sie steht auf ${p.source}. MatPerfekt liefert sie nicht mit; die hochgeladene ZIP bleibt nur in diesem Browser.`],
    choices: [{ id: 'zip', label: 'ZIP wählen …', primary: true }] });
  return go ? importTemplate(p) : undefined;
}

/** Platzhalter für Bilder, die das Beispiel der Vorlage nennt, aber die ZIP nicht enthält (AALE 2027: „warn“) */
export function placeholderPdf(): Uint8Array {
  return pdfFromContent('1 0.8 0 rg 4 4 m 76 4 l 40 68 l h f\n0 g 37 24 6 30 re f 37 12 6 7 re f', 80, 72);
}

/** Fragt nach Ordner und Inhalt, legt das Dokument mit den Vorlagendateien an und öffnet es. */
export async function newPaper(p: Profile = PROFILES[0]): Promise<void> {
  if (!project.ready) throw new Error('Erst einen Ordner öffnen');
  const t = await templateFor(p);
  if (!t) return;
  const taken = (f: string) => project.files.some(x => x.toLowerCase().startsWith(f.toLowerCase() + '/'));
  let free = project.folder + 'Paper';
  for (let n = 2; taken(free); n++) free = `${project.folder}Paper ${n}`;
  const folder = await promptDialog({ title: `Neues LaTeX-Dokument (${p.title})`, label: 'Ordner für das Dokument und seine Dateien', value: free, confirm: 'Weiter',
    message: [`Das Dokument (${MAIN_FILE}), die Literatur und die Dateien der Vorlage kommen in einen eigenen Ordner.`],
    validate: v => nameProblem(v) ?? (taken(v.replace(/\/+$/, '')) ? 'Diesen Ordner gibt es schon' : null) });
  if (!folder) return;
  const what = await choiceDialog({ title: 'Inhalt', message: ['Womit beginnen?'], choices: [
    { id: 'example', label: 'Beispiel der Vorlage' },
    { id: 'empty', label: 'Gerüst (Titel, Zusammenfassung, Einleitung, Literatur)', primary: true }] });
  if (!what) return;
  const tex = what === 'example' ? examplePaperTex(t) : newPaperTex(t);
  const { files, warnings } = paperFiles(t, tex);
  // Bilder, die das Beispiel einbindet, aber die Vorlage nicht mitbringt: Platzhalter, damit es sich übersetzen lässt
  if (what === 'example') for (const m of tex.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g)) {
    const name = m[1].trim();
    if (![...files.keys()].some(f => f === name || f.replace(/\.(pdf|png|jpe?g|eps)$/i, '') === name)) {
      files.set(`${name}.pdf`, placeholderPdf());
      warnings.push(`Bild „${name}“ fehlt in der Vorlage: Platzhalter ${name}.pdf angelegt`);
    }
  }
  const base = folder.replace(/\/+$/, '') + '/';
  await project.writeMany([...files].map(([f, d]) => [base + f, d] as [string, string | Uint8Array]));
  for (const w of warnings) log('LaTeX', w, 'warn');
  await openProjectFile(base + MAIN_FILE);
  if (warnings.length) await messageDialog({ title: 'LaTeX-Dokument angelegt', message: warnings });
}
