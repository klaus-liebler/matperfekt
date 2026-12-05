// Einstieg: Anwendungsfenster aus @klaus-liebler/ui-shell (Ribbon, Statusleiste) mit einer einzigen
// Oberfläche (workspaces/studio-app.ts). Welche Menüs es gibt, bestimmt die geöffnete Datei.
import '@klaus-liebler/ui-shell/ui/base.css';
import '@klaus-liebler/ui-shell/ui/components.css';
import '@klaus-liebler/ui-shell/shell/app-shell.ts';
import type { AppShell } from '@klaus-liebler/ui-shell/shell/app-shell.ts';
import './workspaces/workspaces.css';
import type { StudioApp } from './workspaces/studio-app';
import './workspaces/studio-app';
import { deviceConnection } from './workspaces/monitor-app';
import { log, logEntries } from './log';
import { deviceModel } from './engine/device-model';
import { csharp, model } from './model-store';
import { documents } from './project/documents';
import { guarded } from './project/editors';
import { loadSession, saveSession } from './project/session';
import { project } from './project/project';
import { scripts } from './script/engine';
import './script/intellisense';
import { sampleControl } from './script/sample-control';
import logoSvg from './assets/logo.svg?raw';

const shell = document.querySelector('app-shell') as AppShell;
const studio = document.createElement('studio-app') as StudioApp;
shell.RegisterApp('/', 'Simulation im Browser', 'simulator', studio, { group: 'MatPerfekt', description: 'Modelle, Skripte und C#-Blöcke' });
shell.Start({ productName: 'MatPerfekt', logoSvg, connection: deviceConnection, statusInfo: 'MatPerfekt 0.2' });
// Verbindungsanzeige in der Statusleiste: mit Gerätename, Klick verbindet oder zeigt das Gerät
deviceConnection.onChange(() => shell.style.setProperty('--device', JSON.stringify(deviceConnection.name ? `mit ${deviceConnection.name}` : '')));
shell.addEventListener('click', e => { if ((e.target as Element).closest('.shell-status .sb-ws')) studio.openDevice(); });

// Ohne offenen Ordner gibt es keine Dokumente.
void shell.updateComplete.then(async () => {
  await studio.updateComplete;
  const { model: modelApp, code: codeApp, script: scriptApp, monitor } = studio;
  await Promise.all([modelApp, codeApp, scriptApp, monitor].map(a => a.updateComplete));

  csharp.compiled = () => codeApp.compiled;
  csharp.compile = d => codeApp.compile(d);
  csharp.reset = () => codeApp.reset();
  codeApp.onCompiled = () => modelApp.linkBlocks();
  scripts.showModel = (m, update) => modelApp.replaceModel(m, update);

  documents.bind('model', d => modelApp.showDoc(d));
  documents.bind('script', d => scriptApp.showDoc(d));
  documents.bind('blocks', d => codeApp.showDoc(d));
  documents.bind('device', d => { if (!d) monitor.disconnect(); });
  modelApp.showDoc(undefined);

  let timer = 0, warned = false;
  const store = () => {
    clearTimeout(timer);
    if (!saveSession() && !warned) { warned = true; log('Projekt', 'Ungespeicherte Änderungen passen nicht in den Browser-Speicher: bitte Dateien speichern', 'warn'); }
  };
  project.subscribe(() => { clearTimeout(timer); timer = window.setTimeout(store, 500); });
  window.addEventListener('pagehide', store);
  project.onOpen = loadSession;

  // Strg+S und F5 gelten für das sichtbare Dokument, auch aus Monaco und aus Eingabefeldern heraus
  window.addEventListener('keydown', e => {
    const save = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's';
    const run = e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey && documents.front?.kind === 'script';
    if (!save && !run) return;
    e.preventDefault();
    e.stopPropagation();
    if (document.querySelector('dialog[open]')) return;
    if (save) studio.save();
    else if (e.shiftKey) scriptApp.stop();
    else void scriptApp.run();
  }, true);

  // Für automatisierte Browser-Tests (test/e2e-csharp.mjs)
  (window as any).mp = {
    model,
    get editor() { return modelApp.editor; },
    run: () => modelApp.run(),
    scope: () => modelApp.scope,
    /** Größe des Binärbilds für das Gerät oder die Fehlermeldung */
    device: () => { try { return deviceModel(model).image.length; } catch (e) { return (e as Error).message; } },
    compile: () => codeApp.compile(),
    runScript: (src?: string) => { if (src !== undefined) scriptApp.source = src; return scriptApp.run(); },
    stopScript: () => scriptApp.stop(),
    command: (s: string) => scripts.command(s),
    samples: () => ({ control: sampleControl }),
    setSource: (s: string) => (codeApp.source = s),
    editScript: (s: string) => { scriptApp.source = s; },
    source: () => scriptApp.source,
    project,
    documents,
    log: () => [...logEntries()],
    undo: () => modelApp.undo(),
    redo: () => modelApp.redo(),
    status: () => document.querySelector('.shell-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  };

  await guarded('Projekt öffnen', () => project.start());
});
