// Die eine Oberfläche: Projekt-Explorer, Tabs, sichtbares Dokument, Ausgabe.
// Das Ribbon hat immer "Start"; dazu kommt der Reiter der Ansicht, die das sichtbare Dokument zeigt.
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@rto5s/ui-shell/shell/workspace-app.ts';
import { appStatusOf, onAppStatusChange, setAppStatus, type AppStatus } from '@rto5s/ui-shell/shell/status-bar.ts';
import { appRibbonOf, onAppRibbonChange, setAppRibbon, type RibbonCommand, type RibbonGroup, type RibbonTab } from '@rto5s/ui-shell/shell/ribbon.ts';
import { DeviceDoc, documents, type Doc, type DocKind } from '../project/documents';
import { EXAMPLES, KIND_LABEL, closeProject, createFile, guarded, save } from '../project/editors';
import type { FileKind } from '../project/files';
import { project } from '../project/project';
import { favorites } from '../script/favorites';
import { KIND_ICON, explorerShown, toggleExplorer } from '../project/project-explorer';
import '../project/doc-tabs';
import '../project/start-page';
import './output-panel';
import type { ModelApp } from './model-app';
import './model-app';
import type { CodeApp } from './code-app';
import './code-app';
import type { ScriptApp } from './script-app';
import './script-app';
import { connectedDevice, deviceConnection, type MonitorApp } from './monitor-app';
import './monitor-app';
import { learn } from '../learn/learn';
import { progress } from '../learn/progress';
import '../learn/learn-panel';
import type { Transport } from '../hw/link';
import { APPS, appCommand, appsTab, installAppIcons } from './apps';
import { openStartWindow } from '../ui/start-window';
import { messageDialog } from '@rto5s/ui-shell/shell/dialogs.ts';
import { withIcon } from './ribbon-icons';
import { model } from '../model-store';
import { boardOf } from '../engine/boards';
import './style-app';
import type { StyleApp } from './style-app';
import './can-app';
import type { CanApp } from './can-app';
import './circuit-app';
import './schematic-app';
import type { SchematicApp } from './schematic-app';
import type { CircuitApp } from './circuit-app';
import type { LatexApp } from './latex-app';

const KINDS = Object.keys(KIND_LABEL) as FileKind[];

@customElement('studio-app')
export class StudioApp extends LitElement implements WorkspaceApp {
  @query('model-app') model!: ModelApp;
  @query('script-app') script!: ScriptApp;
  @query('code-app') code!: CodeApp;
  @query('monitor-app') monitor!: MonitorApp;
  @query('style-app') styleView!: StyleApp;
  @query('can-app') canView!: CanApp;
  @query('circuit-app') circuitView!: CircuitApp;
  @query('schematic-app') schematicView!: SchematicApp;
  @query('latex-app') latexView!: LatexApp;
  @state() private kind?: DocKind;
  private view?: HTMLElement & WorkspaceApp;
  private front?: Doc;
  /** Zuletzt veröffentlichter Stand: ohne Änderung wird nichts neu gezeichnet. */
  private ribbon?: RibbonTab[];
  private startState = '';
  private status?: AppStatus | null;

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    installAppIcons();
    project.subscribe(() => this.sync());
    onAppRibbonChange(() => this.publish());
    onAppStatusChange(() => this.publish());
    deviceConnection.onChange(() => this.publish());
    addEventListener('explorer-toggle', () => this.publish());
    learn.subscribe(() => this.publish());
    progress.subscribe(() => this.publish());
    // Strg+B: Dateiliste ein/aus (auch über das Ribbon und ◂ im Kopf der Liste)
    addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && !(e.target as HTMLElement).closest?.('input, textarea, select, .monaco-editor')) { e.preventDefault(); toggleExplorer(); }
    });
    this.sync();
  }
  onShow() {}
  onHide() {}

  private sync() {
    const d = documents.front;
    this.kind = d?.kind;
    if (d !== this.front) {
      this.front = d;
      // Zum Dokument gehört sein Reiter. Eingeklappt bleibt das Ribbon zu.
      if (d) void this.updateComplete.then(() => setTimeout(() => {
        if (documents.front !== d || document.querySelector('.shell-ribbon-collapsed')) return;
        // Kontextreiter (z. B. Schaltplan) stehen ganz rechts: den ersten Reiter des Dokuments über seine Beschriftung suchen
        const first = this.ribbon?.find(t => t.id !== 'model-hw' && t.id !== 'device-hw')?.label, tabs = [...document.querySelectorAll<HTMLElement>('.rb-tab')];
        (tabs.find(t => first && t.textContent?.trim() === first) ?? tabs[1])?.click();
      }));
    }
    this.publish();
  }

  /** Der LaTeX-Editor lädt erst beim ersten LaTeX-Dokument (eigener Chunk mit ProseMirror, KaTeX, pdf.js) */
  latexReady(): Promise<LatexApp> {
    return import('./latex-app').then(() => customElements.whenDefined('latex-app')).then(() => this.updateComplete).then(() => this.latexView);
  }

  protected updated() {
    if (this.kind === 'paper' && !customElements.get('latex-app')) { void this.latexReady().then(() => this.requestUpdate()); return; }
    const next = this.kind && { model: this.model, script: this.script, blocks: this.code, device: this.monitor, plotstyle: this.styleView, can: this.canView, circuit: this.circuitView, schematic: this.schematicView, paper: this.latexView }[this.kind];
    if (next === this.view) return;
    this.view?.onHide();
    this.view = next;
    next?.onShow();
    this.publish();
  }

  private publish() {
    const tabs = this.view && appRibbonOf(this.view), d = documents.front;
    const state = [project.ready, project.kind, project.canOpenFolder, !!d && !(d instanceof DeviceDoc), JSON.stringify(favorites.list),
      learn.open, learn.courses.map(c => `${c.id}:${progress.share(c)}`), !!connectedDevice(), explorerShown(), model.board].join();
    if (tabs !== this.ribbon || state !== this.startState) {
      this.ribbon = tabs;
      this.startState = state;
      // „Hardware“, „Apps“ und „Lernen“ stehen hinten: der erste Reiter des Dokuments bleibt der zweite (siehe sync).
      // Der Hardware-Teil eines Modells (model-hw) bzw. des Gerätemonitors (device-hw, CAN) geht im immer sichtbaren Reiter „Hardware“ auf.
      // Der Reiter „LaTeX“ (Formatierungen des LaTeX-Editors) steht ganz rechts (Klaus, 16.12.2026).
      const hw = tabs?.find(t => t.id === 'model-hw' || t.id === 'device-hw'), latex = tabs?.find(t => t.id === 'latex');
      const rest = (tabs ?? []).filter(t => t !== hw && t !== latex);
      setAppRibbon(this, [this.start(), ...rest, this.hardwareTab(hw), appsTab(), this.learnTab(), this.viewTab(), ...(latex ? [latex] : [])]);
    }
    const status = this.view ? appStatusOf(this.view) : { text: project.ready ? 'Keine Datei geöffnet' : 'Kein Ordner geöffnet', kind: 'idle' as const };
    if (status && (status !== this.status) && !(status.text === this.status?.text && status.kind === this.status.kind && !status.extra && !this.status.extra)) {
      this.status = status;
      setAppStatus(this, status);
    }
  }

  private start(): RibbonTab {
    const closed = !project.ready, d = documents.front, file = d && !(d instanceof DeviceDoc) ? d : undefined;
    return { id: 'start', label: 'Start', groups: [
      { label: 'Datei', commands: [
        ...KINDS.map((k): RibbonCommand => ({ id: `new-${k}`, label: KIND_LABEL[k], icon: KIND_ICON[k], size: 'small', disabled: closed, title: `${KIND_LABEL[k]} als neue Datei im Projekt`,
          run: () => void guarded('Datei anlegen', () => createFile(k)) })),
        { id: 'save', label: 'Speichern', icon: 'save', disabled: !file, title: 'Im Projekt speichern (Strg+S)', run: () => this.save() },
        { id: 'open', label: 'Ordner öffnen', icon: 'open', size: 'small', disabled: !closed, title: !closed ? 'Erst den offenen Ordner schließen' : project.canOpenFolder ? 'Ordner auf diesem Rechner öffnen' : 'Arbeitsordner im Browser-Speicher öffnen, neu anlegen oder vom Rechner importieren (dieser Browser kann keine Ordner auf dem Rechner öffnen)', run: () => void guarded('Ordner öffnen', () => project.openFolder()) },
        withIcon({ id: 'close', label: 'Ordner schließen', icon: 'open', size: 'small', title: 'alle Dateien zu, zurück zur Startseite', disabled: closed, run: () => void guarded('Ordner schließen', closeProject) }),
      ] },
      { label: 'Importieren', commands: [
        { id: 'import', label: 'Modell importieren', icon: 'import', size: 'small', disabled: closed, title: 'Modelldatei von außerhalb ins Projekt übernehmen', run: () => void guarded('Importieren', () => this.model.importFile()) },
        appCommand('m-import', 'small'),
      ] },
      { label: 'Favoriten', commands: [
        { id: 'fav-add', label: 'Favorit anlegen', icon: 'add', size: 'small', title: 'Befehl als Schaltfläche speichern', run: () => void favorites.add() },
        withIcon({ id: 'fav-remove', label: 'Favorit entfernen', icon: 'clear', size: 'small', title: 'Eine gespeicherte Schaltfläche entfernen', disabled: !favorites.list.length, run: () => void favorites.remove() }),
        ...favorites.list.map((x): RibbonCommand => ({ id: `fav-${x.name}`, label: x.name, icon: 'run', size: 'small', title: x.command, run: () => favorites.run(x) })),
      ] },
    ] };
  }

  /** Gruppe „Seiten“ vorn im Reiter „Ansicht“ der ui-shell (Id shell-view: die Shell hängt ihre Gruppen dahinter) */
  private viewTab(): RibbonTab {
    return { id: 'shell-view', label: 'Ansicht', groups: [{ label: 'Seiten', commands: [
      withIcon({ id: 'start-window', label: 'Startseite', icon: 'home', title: 'Startfenster: RT-Labor, Lernprogramme, Beispiele (nur lesbar oder als Arbeitsordner)', run: () => this.startWindow() }),
      withIcon({ id: 'explorer', label: 'Dateiliste', icon: 'page', size: 'small', active: explorerShown(), title: 'Projekt-Explorer links ein- oder ausblenden (Strg+B)', run: () => toggleExplorer() }),
    ] }] };
  }

  /**
   * Reiter „Hardware“, immer da: die Gruppe „Gerät“ (Verbinden, Trennen, Gerätemonitor, Firmware). Ist ein Modell vorn,
   * kommen dessen Gruppen dazu (model-app.ts, Reiter model-hw): Zielhardware, Ausführen, Zeit und Solver; ist der
   * Gerätemonitor vorn, die Gruppe CAN (monitor-app.ts, Reiter device-hw).
   * Mit Modell verbindet „Verbinden“ das Board unter „Zielhardware“, ohne Modell gibt es WebUSB und USB CDC zur Wahl.
   */
  private hardwareTab(hw?: RibbonTab): RibbonTab {
    const isModel = hw?.id === 'model-hw', on = !!connectedDevice(), board = isModel ? boardOf(model.board) : undefined, busy = isModel && this.model.running;
    const way = (t: Transport) => t === 'serial' ? 'Web Serial' : 'WebUSB';
    // Ohne WebUSB/Web Serial (Firefox, Safari): Hinweis statt Fehler, Hardware nur mit Chrome oder Edge
    const usb = 'usb' in navigator, serial = 'serial' in navigator, can = (t: Transport) => (t === 'serial' ? serial : usb);
    const noHw = (t: Transport) => () => void messageDialog({ title: 'Hardware nur mit Chrome oder Edge',
      message: [`Dieser Browser kann kein ${way(t)}. Verbinden, Gerätemonitor und Firmware installieren gehen nur mit Chrome oder Edge (über https:// oder localhost).`,
        'Modelle, Skripte, Simulation und Diagramme funktionieren hier ganz normal.'] });
    const only = (t: Transport) => (can(t) ? '' : ' – nur mit Chrome oder Edge, dieser Browser kann kein ' + way(t));
    const connect: RibbonCommand[] = board
      ? [{ id: 'hw-connect', label: 'Verbinden', icon: 'network', disabled: on, title: `${board.name} verbinden (${way(board.transport)}, Chrome/Edge): das Board unter „Zielhardware“${only(board.transport)}`, run: can(board.transport) ? () => this.connectDevice(board.transport) : noHw(board.transport) }]
      : [{ id: 'hw-connect', label: 'WebUSB verbinden', icon: 'network', disabled: on, title: `ESP32-S3- oder STM32G431-Board über WebUSB verbinden (Chrome/Edge): für Boards, auf die vorher die MatPerfekt-Firmware aufgespielt wurde (Firmware installieren)${only('usb')}`, run: usb ? () => this.connectDevice('usb') : noHw('usb') },
         { id: 'hw-connect-serial', label: 'USB CDC verbinden', icon: 'network', disabled: on, title: `Arduino Mega 2560 über USB CDC (Web Serial, Chrome/Edge) verbinden: für Boards mit Arduino-Bootloader, die MatPerfekt-Firmware kommt über „Firmware installieren“ drauf${only('serial')}`, run: serial ? () => this.connectDevice('serial') : noHw('serial') }];
    const device: RibbonGroup = { label: 'Gerät', commands: [
      ...connect,
      withIcon({ id: 'hw-disconnect', label: 'Trennen', icon: 'power', disabled: !on || !!busy, title: busy ? 'Erst den Lauf stoppen' : 'Verbindung zum Gerät trennen', run: () => this.monitor.disconnect() }),
      { id: 'monitor', label: 'Gerätemonitor', icon: 'hmi', size: 'small', title: `Signale des Geräts live, Parameter verstellen (Monitor & Tune); verbindet auch${usb || serial ? '' : only('usb')}`, run: usb || serial ? () => this.openDevice() : noHw('usb') },
      { id: 'firmware', label: 'Firmware installieren', icon: 'download', size: 'small', title: board ? `MatPerfekt-Firmware auf ${board.name} (Zielhardware) flashen, auch zum Aktualisieren` : `MatPerfekt-Firmware auf einen ESP32-S3, Arduino Mega 2560 (Web Serial) oder STM32G431 (WebUSB) flashen (Chrome/Edge), auch zum Aktualisieren${usb || serial ? '' : only('usb')}`, run: usb || serial ? () => void this.monitor.installFirmware(board?.id) : noHw(board?.transport ?? 'usb') },
    ] };
    const g = hw?.groups ?? [];
    return { id: 'hardware', label: 'Hardware', groups: isModel ? [g[0], device, ...g.slice(1)] : [device, ...g] };
  }

  private learnTab(): RibbonTab {
    return { id: 'learn', label: 'Lernen', groups: [
      { label: 'Kurse', commands: [
        { id: 'learn-overview', label: 'Kursübersicht', icon: 'book', title: 'Alle Kurse mit Fortschritt', run: () => learn.overview() },
        appCommand('rt-labor'),
        ...learn.courses.map((c): RibbonCommand => ({ id: `learn-${c.id}`, label: `${c.title} (${Math.round(100 * progress.share(c))} %)`, icon: 'page', size: 'small', title: c.description, run: () => learn.pick(c) })),
      ] },
      { label: 'Panel', commands: [
        { id: 'learn-panel', label: 'Lernpanel', icon: 'info', active: learn.open, title: 'Lernpanel rechts ein- oder ausblenden', run: () => learn.show(!learn.open) },
        { id: 'learn-reload', label: 'Kurse neu laden', icon: 'refresh', size: 'small', title: 'Liest eigene Kurse aus kurse/ im Projekt neu ein', run: () => void guarded('Kurse laden', () => learn.load()) },
      ] },
      { label: 'Fortschritt', commands: [
        { id: 'learn-export', label: 'Exportieren', icon: 'export', size: 'small', title: 'Lernfortschritt als JSON-Datei speichern', run: () => this.exportProgress() },
        { id: 'learn-import', label: 'Importieren', icon: 'import', size: 'small', title: 'Exportierten Lernfortschritt übernehmen', run: () => this.importProgress() },
      ] },
    ] };
  }

  private exportProgress() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([progress.export(learn.courses)], { type: 'application/json' }));
    a.download = 'lernfortschritt.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private importProgress() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.onchange = () => { const f = input.files?.[0]; if (f) void guarded('Lernfortschritt importieren', async () => progress.import(await f.text())); };
    input.click();
  }

  /** Startfenster (ui/start-window.ts); beim App-Start aus app.ts */
  startWindow() {
    return openStartWindow({
      labor: () => APPS.find(a => a.id === 'rt-labor')!.start(),
      learn: () => learn.overview(),
      examples: () => guarded('Beispielordner öffnen', () => project.openExamples()),
      copyExamples: () => guarded('Beispiele kopieren', async () => { await project.copyExamples(); }),
    });
  }

  /** Verbindet nur, ohne den Gerätemonitor zu öffnen */
  connectDevice(transport?: Transport) { this.monitor.connect(transport); }
  /** Gerätemonitor öffnen, verbindet auch */
  openDevice() {
    documents.activate(documents.active('device') ?? new DeviceDoc());
    this.monitor.connect();
  }

  /** Speichert das sichtbare Dokument. */
  save() {
    const d = documents.front;
    if (!d || d instanceof DeviceDoc) return;
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); // Eingabe übernehmen
    void guarded('Speichern', () => save(d));
  }

  render() {
    const k = this.kind;
    return html`<project-explorer></project-explorer><doc-tabs></doc-tabs><start-page ?hidden=${!!k}></start-page>
      <model-app ?hidden=${k !== 'model'}></model-app><script-app ?hidden=${k !== 'script'}></script-app>
      <code-app ?hidden=${k !== 'blocks'}></code-app><monitor-app ?hidden=${k !== 'device'}></monitor-app>
      <style-app ?hidden=${k !== 'plotstyle'}></style-app><can-app ?hidden=${k !== 'can'}></can-app>
      <circuit-app ?hidden=${k !== 'circuit'}></circuit-app><schematic-app ?hidden=${k !== 'schematic'}></schematic-app>
      <latex-app ?hidden=${k !== 'paper'}></latex-app>
      <output-panel></output-panel><learn-panel></learn-panel>`;
  }
}
