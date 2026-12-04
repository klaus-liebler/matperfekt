// Einstieg: Anwendungsfenster aus @klaus-liebler/ui-shell (Titelleiste, Arbeitsbereiche mit Ribbon, Statusleiste),
// wie bei Factory-in-a-Box und sensact. Die Reihenfolge der RegisterApp()-Aufrufe ist die im Umschalter.
import '@klaus-liebler/ui-shell/ui/base.css';
import '@klaus-liebler/ui-shell/ui/components.css';
import '@klaus-liebler/ui-shell/shell/app-shell.ts';
import type { AppShell } from '@klaus-liebler/ui-shell/shell/app-shell.ts';
import { useHashRouting } from '@klaus-liebler/ui-shell/shell/router.ts';
import './workspaces/model-app';
import './workspaces/code-app';
import './workspaces/script-app';
import './workspaces/monitor-app';
import './workspaces/log-app';
import './workspaces/workspaces.css';
import type { ModelApp } from './workspaces/model-app';
import type { CodeApp } from './workspaces/code-app';
import type { ScriptApp } from './workspaces/script-app';
import { deviceConnection } from './workspaces/monitor-app';
import { logEntries, subscribeLog } from './log';
import { csharp, model } from './model-store';
import { registerEditor, save, guarded } from './project/editors';
import type { FileKind } from './project/files';
import { project } from './project/project';
import './project/project-explorer';
import logoSvg from './assets/logo.svg?raw';

const shell = document.querySelector('app-shell') as AppShell;
const modelApp = document.createElement('model-app') as ModelApp;
const codeApp = document.createElement('code-app') as CodeApp;
const scriptApp = document.createElement('script-app') as ScriptApp;

shell.RegisterApp('/', 'Modell', 'simulator', modelApp, { group: 'Modellierung', description: 'Blockdiagramm bauen und simulieren' });
shell.RegisterApp('/csharp', 'C#-Blöcke', 'build', codeApp, { group: 'Modellierung', description: 'Eigene Blöcke in C# schreiben, im Browser kompilieren' });
shell.RegisterApp('/script', 'Skript', 'terminal', scriptApp, { group: 'Modellierung', description: 'C#-Skripte statt MATLAB: Modelle bauen, simulieren, plotten' });
shell.RegisterApp('/monitor', 'Monitor & Tune', 'device', document.createElement('monitor-app'), { group: 'Hardware', description: 'ESP32-S3 über WebUSB: Signale live, Parameter verstellen' });
shell.RegisterApp('/log', 'Meldungen', 'messages', document.createElement('log-app'), { group: 'System', description: 'Compiler, Simulation, Hardware' });

// Arbeitsbereiche im Fragment (#/script): die App liegt als statische Seite unter einem Unterpfad
// (liebler.iui.hs-osnabrueck.de/matperfekt/), dort gibt es keinen Rückfall von /matperfekt/script auf index.html.
useHashRouting();

const notable = (l: string) => l !== 'info';
shell.Start({
  productName: 'MatPerfekt',
  logoSvg,
  hostLabel: 'Simulation im Browser',
  connection: deviceConnection,
  notifications: {
    initial: () => logEntries().filter(e => notable(e.level)).length,
    subscribe: cb => void subscribeLog(added => cb(added.filter(e => notable(e.level)).length)),
    path: '/log',
    title: n => (n ? `${n} neue Warnungen/Fehler` : 'Meldungen'),
  },
  statusInfo: 'MatPerfekt 0.2',
});

// Der Modell-Arbeitsbereich speichert den C#-Code mit (Datei und Browser-Speicher)
csharp.get = () => codeApp.source;
csharp.set = s => codeApp.setFromModel(s);
csharp.saved = () => { if (!codeApp.file) codeApp.markSaved(codeApp.source); };
csharp.compile = () => codeApp.compile();
codeApp.onCompiled = () => modelApp.autosave();
scriptApp.showModel = m => modelApp.replaceModel(m);
window.addEventListener('beforeunload', () => modelApp.autosave());
void modelApp.updateComplete.then(() => codeApp.updateComplete).then(() => modelApp.restoreAutosave());

// Projekt-Explorer links neben dem aktiven Arbeitsbereich
registerEditor('model', modelApp);
registerEditor('script', scriptApp);
registerEditor('blocks', codeApp);
void shell.updateComplete.then(() => shell.querySelector('.app-shell-content')!.append(document.createElement('project-explorer')));
void guarded('Projekt öffnen', () => project.start());

// Strg+S speichert das sichtbare Dokument, auch aus Monaco und aus Eingabefeldern heraus
window.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's') return;
  e.preventDefault();
  if (document.querySelector('dialog[open]')) return;
  const kind = ([['model', modelApp], ['script', scriptApp], ['blocks', codeApp]] as [FileKind, HTMLElement][]).find(([, el]) => !el.hidden)?.[0];
  if (!kind) return;
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); // Eingabe übernehmen
  void guarded('Speichern', () => save(kind));
}, true);

// Für automatisierte Browser-Tests (test/e2e-csharp.mjs)
(window as any).mp = {
  model,
  get editor() { return modelApp.editor; },
  run: () => modelApp.run(),
  scope: () => modelApp.scope,
  compile: () => codeApp.compile(),
  runScript: (src?: string) => { if (src !== undefined) scriptApp.source = src; return scriptApp.run(); },
  stopScript: () => scriptApp.stop(),
  samples: async () => ({ control: (await import('./script/sample-control')).sampleControl }),
  setSource: (s: string) => (codeApp.source = s),
  editScript: (s: string) => { scriptApp.source = s; },
  source: () => scriptApp.source,
  project,
  log: () => [...logEntries()],
  undo: () => modelApp.undo(),
  redo: () => modelApp.redo(),
  status: () => document.querySelector('.shell-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
};
