// Start der App „LaTeX“ aus dem Reiter Apps. Klein und ohne Editor: der LaTeX-Editor (ProseMirror, KaTeX, pdf.js)
// lädt erst, wenn ein LaTeX-Dokument vorn ist (workspaces/studio-app.ts).
import { listDialog, messageDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { documents } from '../project/documents';
import { guarded, openProjectFile } from '../project/editors';
import { project } from '../project/project';

/** App „LaTeX“ (Reiter Apps): offenes oder vorhandenes Dokument zeigen, sonst ein neues anlegen */
export async function latexApp(): Promise<void> {
  if (!project.ready) {
    await messageDialog({ title: 'LaTeX', message: ['Erst einen Ordner öffnen (Start ▸ Ordner öffnen): das Dokument, seine Bilder und die Literatur liegen im Projekt.'] });
    return;
  }
  const NEW = '\u0000neu', open = documents.list.filter(d => d.kind === 'paper');
  const files = project.files.filter(f => /\.tex$/i.test(f));
  const pick = await listDialog({ title: 'LaTeX', message: 'Welches Dokument?', confirm: 'Öffnen', items: [
    ...files.map(f => ({ id: f, label: f, detail: open.some(d => d.file === f) ? 'offen' : '', group: 'Im Projekt' })),
    { id: NEW, label: 'Neues Dokument aus Vorlage …', detail: 'AALE 2027', group: 'Neu' }] });
  if (!pick) return;
  if (pick === NEW) await guarded('Neues LaTeX-Dokument', async () => (await import('./new-paper')).newPaper());
  else await guarded('Öffnen', () => openProjectFile(pick));
}
