// App „Lernen“ (Reiter Apps, Gruppe Lernen): alle Lerninhalte an einer Stelle – Kursübersicht, Kurse mit Fortschritt,
// die Labore (Regelungstechnik, Automatisierungstechnik), Lernpanel, eigene Kurse neu laden, Fortschritt exportieren/importieren.
// Ersetzt den früheren eigenen Reiter „Lernen“ (Klaus, 17.12.2026: Reiter nur noch nach Dokumenttyp, Lernen als App).
import { listDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { guarded } from '../project/editors';
import { learn } from './learn';
import { progress } from './progress';

const pct = (x: number) => `${Math.round(100 * x)} %`;

/** Startet die App; labor öffnet das Labor mit dieser App-Kennung (apps.ts, damit es keinen Importkreis gibt) */
export async function learnApp(labor: (id: 'rt-labor' | 'at-labor') => void): Promise<void> {
  const pick = await listDialog({ title: 'Lernen', message: 'Kurse, Tutorials und Fortschritt', confirm: 'Öffnen', items: [
    { id: 'overview', label: 'Kursübersicht', detail: 'alle Kurse im Lernpanel', group: 'Kurse' },
    ...learn.courses.map(c => ({ id: `course:${c.id}`, label: c.title, detail: pct(progress.share(c)), group: 'Kurse' })),
    { id: 'rt-labor', label: 'Regelungstechnik-Labor', detail: '35 Versuche, neuer Tab', group: 'Tutorials' },
    { id: 'at-labor', label: 'Automatisierungstechnik-Labor', detail: '47 Versuche, neuer Tab', group: 'Tutorials' },
    { id: 'panel', label: learn.open ? 'Lernpanel ausblenden' : 'Lernpanel einblenden', group: 'Weiteres' },
    { id: 'reload', label: 'Kurse neu laden', detail: 'eigene Kurse aus kurse/ im Projekt', group: 'Weiteres' },
    { id: 'export', label: 'Fortschritt exportieren', detail: 'lernfortschritt.json', group: 'Weiteres' },
    { id: 'import', label: 'Fortschritt importieren', group: 'Weiteres' },
  ] });
  if (!pick) return;
  if (pick === 'overview') learn.overview();
  else if (pick.startsWith('course:')) { const c = learn.courses.find(x => `course:${x.id}` === pick); if (c) learn.pick(c); }
  else if (pick === 'rt-labor' || pick === 'at-labor') labor(pick);
  else if (pick === 'panel') learn.show(!learn.open);
  else if (pick === 'reload') await guarded('Kurse laden', () => learn.load());
  else if (pick === 'export') exportProgress();
  else if (pick === 'import') importProgress();
}

function exportProgress() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([progress.export(learn.courses)], { type: 'application/json' }));
  a.download = 'lernfortschritt.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importProgress() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = () => { const f = input.files?.[0]; if (f) void guarded('Lernfortschritt importieren', async () => progress.import(await f.text())); };
  input.click();
}
