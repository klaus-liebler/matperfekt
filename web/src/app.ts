// Einstieg: Anwendungsfenster aus @klaus-liebler/ui-shell (Ribbon, Statusleiste) mit einer einzigen
// Oberfläche (workspaces/studio-app.ts). Welche Menüs es gibt, bestimmt die geöffnete Datei.
import { analyzer } from './logic/analyzer';
import { oscilloscope } from './osc/oscilloscope';
import type { PaperDoc } from './paper/paper-doc';
import '@klaus-liebler/ui-shell/ui/base.css';
import '@klaus-liebler/ui-shell/ui/components.css';
import '@klaus-liebler/ui-shell/shell/app-shell.ts';
import type { AppShell } from '@klaus-liebler/ui-shell/shell/app-shell.ts';
import './workspaces/workspaces.css';
import type { StudioApp } from './workspaces/studio-app';
import './workspaces/studio-app';
import { connectedDevice, deviceConnection } from './workspaces/monitor-app';
import { log, logEntries } from './log';
import { simulate } from './engine/sim-core';
import { deviceModel } from './engine/device-model';
import { csharp, model } from './model-store';
import { TextDoc, documents } from './project/documents';
import { EXAMPLES, createFile, guarded } from './project/editors';
import { KINDS } from './project/files';
import { loadSession, saveSession } from './project/session';
import { project } from './project/project';
import { scripts } from './script/engine';
import { sampleControl } from './script/sample-control';
import logoSvg from './assets/logo.svg?raw';
import { learn } from './learn/learn';
import { startWindowWanted } from './ui/start-window';
import { output } from './workspaces/output-panel';
import { autoLayout } from './script/host';
import { serialize, usesCSharp } from './model-io';
import { docFromText, openProjectFile } from './project/editors';
import { registerServiceWorker, watchStaleVersion } from './sw-client';
import { sharedFrom } from './project/share';
import { skippedText, takeHandover, type Handover } from './tutorial/handover';
import { startWatching, watcher } from './project/watch';
import './project/external-bar';
import type { ExternalBar } from './project/external-bar';

const shell = document.querySelector('app-shell') as AppShell;
const studio = document.createElement('studio-app') as StudioApp;
// Der Seitentitel ist „Arbeitsbereich – productName“. Es gibt nur einen Arbeitsbereich, daher bleibt productName leer.
shell.RegisterApp('/', 'MatPerfekt', 'simulator', studio, { group: 'MatPerfekt', description: 'Modelle, Skripte und C#-Blöcke' });
shell.Start({ productName: '', logoSvg, connection: deviceConnection, statusInfo: 'MatPerfekt 0.2' });
// Verbindungsanzeige in der Statusleiste: mit Gerätename, Klick verbindet oder zeigt das Gerät
deviceConnection.onChange(() => shell.style.setProperty('--device', JSON.stringify(deviceConnection.name ? `mit ${deviceConnection.name}` : '')));
shell.addEventListener('click', e => { if ((e.target as Element).closest('.shell-status .sb-ws')) { if (deviceConnection.name) studio.openDevice(); else studio.connectDevice(); } });

// Ohne offenen Ordner gibt es keine Dokumente.
void shell.updateComplete.then(async () => {
  await studio.updateComplete;
  const { model: modelApp, code: codeApp, script: scriptApp, monitor, styleView, canView, circuitView, schematicView } = studio;
  await Promise.all([modelApp, codeApp, scriptApp, monitor, styleView, canView, circuitView, schematicView].map(a => a.updateComplete));

  csharp.compiled = () => codeApp.compiled;
  csharp.compile = d => codeApp.compile(d);
  csharp.reset = () => codeApp.reset();
  codeApp.onCompiled = () => modelApp.linkBlocks();
  scripts.showModel = (m, update) => modelApp.replaceModel(m, update);

  documents.bind('model', d => modelApp.showDoc(d));
  documents.bind('script', d => scriptApp.showDoc(d));
  documents.bind('blocks', d => codeApp.showDoc(d));
  documents.bind('plotstyle', d => styleView.showDoc(d));
  documents.bind('can', d => void canView.showDoc(d));
  documents.bind('circuit', d => circuitView.showDoc(d));
  documents.bind('schematic', d => schematicView.showDoc(d));
  documents.bind('paper', d => { if (d || customElements.get('latex-app')) void studio.latexReady().then(v => v.showDoc(d as PaperDoc | undefined)); });
  documents.bind('device', d => { if (!d) monitor.disconnect(); });
  modelApp.showDoc(undefined);

  // Dateien, die andere Programme ändern: erkennen und neu laden (project/watch.ts, Leiste project/external-bar.ts)
  const bar = document.createElement('external-bar') as ExternalBar;
  bar.compareView = studio.compareView;
  document.body.append(bar);
  project.subscribe(() => bar.refresh());
  watcher.busy = d => modelApp.busyWith(d) ?? canView.busyWith(d);
  watcher.on(e => {
    if (e.type === 'files') void project.refresh();
    if (e.type === 'reloaded' || e.type === 'merged') {
      modelApp.reloaded(e.doc); schematicView.reloaded(e.doc); void canView.reloaded(e.doc);
      if (e.doc.kind === 'paper') void studio.latexReady().then(v => v.reloaded(e.doc as PaperDoc, e.path));
      project.changed();
    }
    if (e.type === 'changed' && customElements.get('latex-app')) void studio.latexReady().then(v => v.fileChanged(e.path));
    if (e.type === 'conflict' || e.type === 'resolved') project.changed();
  });
  startWatching();

  // Lernsystem: sieht Workspace, Command Window, Diagramme und das Modell im Editor
  const panel = document.querySelector('learn-panel') as HTMLElement;
  learn.host = {
    evaluate: e => new Promise(resolve => scripts.evaluate(e, resolve)),
    vars: () => output.vars,
    output: () => output.lines.map(l => l.text),
    figures: () => scripts.figures,
    source: () => (documents.front?.kind === 'script' ? scriptApp.source : undefined),
    model: () => model,
    runnable: () => modelApp.runnable(),
    csharp: () => (usesCSharp(model) ? csharp.compiled()?.text : undefined),
    board: () => deviceConnection.name,
    ready: () => project.ready,
    courseFiles: () => project.listFolder('kurse'),
    read: p => project.read(p),
    async openFile(path, kind, content) {
      if (!(await project.exists(path)))
        await project.write(path, kind === 'model'
          // Blöcke ohne Lage ordnet autoLayout an, wie bei Modellen aus Skripten
          ? serialize({ name: path, model: autoLayout({ stopTime: 10, step: 0.01, blocks: [], lines: [], ...structuredClone(content as object) }), csharp: '' })
          : String(content));
      await openProjectFile(path);
    },
    runCommand: text => scripts.command(text),
    async runScript(text) {
      if (documents.front?.kind !== 'script') throw new Error('Für die Lösung muss ein Skript offen sein');
      scriptApp.source = text;
      await scriptApp.run();
    },
    setModel(m) {
      if (documents.front?.kind !== 'model') throw new Error('Für die Lösung muss ein Modell offen sein');
      const copy = structuredClone(m);
      for (const b of copy.blocks) b.params ??= {};
      modelApp.replaceModel(autoLayout(copy), true);
      return modelApp.lastRun; // mit dem C#-Kern rechnet der Worker noch
    },
    show: open => { panel.hidden = !open; },
  };
  let loadedFor = '-';
  project.subscribe(() => { if (project.id !== loadedFor) { loadedFor = project.id; void learn.load(); } });
  void learn.load();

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
    /** Wächter für Änderungen von außen (test/e2e-reload.mjs) */
    watcher,
    get editor() { return modelApp.editor; },
    run: () => { modelApp.run(); return modelApp.lastRun; },
    /** Offenes Modell rechnen: Ergebnis und Rechenzeit (Zeitmessung in test/e2e-simcore.mjs) */
    simulate: async (probe?: number) => {
      const m = modelApp.runnable(), t0 = performance.now();
      const r = await simulate(m, { probe, csharp: usesCSharp(m) ? csharp.compiled()?.text : undefined });
      return { ms: performance.now() - t0, coreMs: r.ms, t: r.t, scopes: Object.fromEntries(r.scopes), recorded: Object.fromEntries(r.recorded), probe: r.probe && Object.fromEntries(r.probe) };
    },
    scope: () => modelApp.scope,
    /** Größe des Binärbilds für das Gerät oder die Fehlermeldung */
    device: () => { try { return deviceModel(model).image.length; } catch (e) { return (e as Error).message; } },
    /** Logikanalysator (test/e2e-logic.mjs) */
    logic: analyzer,
    /** Oszilloskop (test/e2e-osc.mjs) */
    osc: oscilloscope,
    /** Verbundenes Gerät (Tests: Pins einrichten, Firmware-Prüfung) */
    hw: () => connectedDevice(),
    /** Eingebautes Beispiel als neue Datei anlegen (fragt den Namen; früher Ribbon „Beispiele“, jetzt Startseite ohne Datei) */
    example: (name: string) => {
      const k = KINDS.find(k => EXAMPLES[k].some(x => x.name === name));
      if (!k) throw new Error(`Kein Beispiel „${name}“`);
      return guarded('Beispiel anlegen', () => createFile(k, EXAMPLES[k].find(x => x.name === name)!.text(), name));
    },
    compile: () => codeApp.compile(),
    runScript: (src?: string) => { if (src !== undefined) scriptApp.source = src; return scriptApp.run(); },
    stopScript: () => scriptApp.stop(),
    command: (s: string) => scripts.command(s),
    /** Läuft ein Skript (auch „Simulieren“ einer Schaltung)? */
    busy: () => scripts.busy,
    /** Diagramme der Skripte (Blickrichtung von 3D-Bildern in test/e2e-drawings.mjs) */
    figures: () => scripts.figures,
    samples: () => ({ control: sampleControl }),
    setSource: (s: string) => (codeApp.source = s),
    editScript: (s: string) => { scriptApp.source = s; },
    source: () => scriptApp.source,
    project,
    documents,
    log: () => [...logEntries()],
    /** Ausgabezeilen und Variablen des Workspace (Command Window) */
    output: () => ({ lines: output.lines.map(l => l.text), vars: output.vars.map(v => v.name) }),
    undo: () => modelApp.undo(),
    redo: () => modelApp.redo(),
    learn,
    status: () => document.querySelector('.shell-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  };

  await guarded('Projekt öffnen', () => project.start());
  // Aus einem Tutorial zurück (Knopf „Workspace konservieren …“): dessen Skript und Variablen übernehmen
  const handover = takeHandover();
  if (handover) await guarded('Workspace übernehmen', () => adoptHandover(handover));
  const shared = location.hash.startsWith('#/teilen');
  await guarded('Geteilten Link öffnen', () => openShared());
  // Startfenster (ui/start-window.ts), nicht bei Deep-Links: Rücksprung aus einem Tutorial, geteilter Link
  if (!handover && !shared && startWindowWanted()) studio.startWindow();
});

/**
 * Übergabe aus einem Tutorial (tutorial/handover.ts): das Skript des Versuchs als neue Datei <id>.cs öffnen (ohne offenen
 * Ordner als ungespeicherten Tab), seine Variablen in den Workspace legen, nicht übertragbare nennen.
 */
async function adoptHandover(h: Handover) {
  const text = h.script;
  if (project.ready) {
    const taken = (f: string) => project.files.some(x => x.toLowerCase() === f.toLowerCase());
    let file = `${project.folder}${h.id}.cs`;
    for (let n = 2; taken(file); n++) file = `${project.folder}${h.id} ${n}.cs`;
    await project.write(file, text);
    await openProjectFile(file);
  } else documents.activate(new TextDoc('script', h.id, text, false));
  output.start(`── Workspace aus „${h.title}“ ──`);
  if (h.workspace.vars.length) {
    const names = await scripts.restore(JSON.stringify(h.workspace));
    output.print(`Übernommen: ${names.join(', ')}`, 'info');
  } else output.print('Der Versuch hatte keine übertragbaren Variablen.', 'info');
  if (h.workspace.skipped.length) output.print(`Nicht übertragbar (bitte neu erzeugen, z. B. mit dem Skript): ${skippedText(h.workspace)}`, 'info');
}

/** Link aus „Link teilen“ (project/share.ts): Datei als ungespeicherte Kopie öffnen, Fragment aus der Adresse nehmen. */
async function openShared() {
  const hash = location.hash;
  if (!hash.startsWith('#/teilen')) return;
  history.replaceState(null, '', location.pathname + location.search);
  const f = await sharedFrom(hash);
  if (!f) return;
  documents.activate(docFromText(f.kind, f.name, f.text, false));
  log('Projekt', `Geteilte Datei „${f.name}“ als Kopie geöffnet. Speichern legt sie im Projektordner ab.`);
}

registerServiceWorker();
watchStaleVersion();
