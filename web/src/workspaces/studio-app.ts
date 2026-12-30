// Die eine Oberfläche: Projekt-Explorer, Tabs, sichtbares Dokument, Ausgabe.
// Das Ribbon hat immer "Start"; dazu kommt der Reiter der Ansicht, die das sichtbare Dokument zeigt.
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { appStatusOf, onAppStatusChange, setAppStatus, type AppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { appRibbonOf, onAppRibbonChange, setAppRibbon, type RibbonCommand, type RibbonGroup, type RibbonTab } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { DeviceDoc, documents, type Doc, type DocKind } from '../project/documents';
import { EXAMPLES, KIND_LABEL, closeProject, createFile, guarded, reloadFromDisk, save } from '../project/editors';
import type { FileKind } from '../project/files';
import { project } from '../project/project';
import { favorites } from '../script/favorites';
import { KIND_ICON, explorerShown, toggleExplorer } from '../project/project-explorer';
import '../project/doc-tabs';
import '../project/start-page';
import '../project/compare-view';
import type { CompareView } from '../project/compare-view';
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
import '../learn/learn-panel';
import type { Transport } from '../hw/link';
import { APPS, appCommand, appsTab, installAppIcons } from './apps';
import { openStartWindow } from '../ui/start-window';
import { messageDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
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
  @query('compare-view') compareView!: CompareView;
  @state() private kind?: DocKind;
  /** Im vorderen Tab läuft ein Vergleich mit der Datei (project/compare-view.ts) */
  @state() private comparing = false;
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
    const compared = this.comparing;
    this.comparing = !!this.compareView?.active;
    if (d !== this.front || (compared && !this.comparing)) {
      this.front = d;
      // Zum Dokument gehört sein Reiter. Eingeklappt bleibt das Ribbon zu.
      // Der Editor kann seine Reiter später liefern (LaTeX lädt als eigener Chunk): bis dahin kurz warten
      const pick = (tries: number) => {
        if (documents.front !== d || this.comparing || document.querySelector('.shell-ribbon-collapsed')) return;
        // Dokumentreiter können rechts stehen (LaTeX: Dokument hinter Ansicht): den ersten über seine Beschriftung suchen
        const first = this.ribbon?.find(t => t.id !== 'model-hw' && t.id !== 'device-hw')?.label, tabs = [...document.querySelectorAll<HTMLElement>('.rb-tab')];
        const tab = tabs.find(t => first && t.textContent?.trim() === first);
        if (!tab && tries > 0) { setTimeout(() => pick(tries - 1), 100); return; }
        (tab ?? tabs[1])?.click();
      };
      if (d) void this.updateComplete.then(() => setTimeout(() => pick(30)));
    }
    this.publish();
  }

  /** Der LaTeX-Editor lädt erst beim ersten LaTeX-Dokument (eigener Chunk mit ProseMirror, KaTeX, pdf.js) */
  latexReady(): Promise<LatexApp> {
    return import('./latex-app').then(() => customElements.whenDefined('latex-app')).then(() => this.updateComplete).then(() => this.latexView);
  }

  protected updated() {
    if (this.kind === 'paper' && !customElements.get('latex-app')) { void this.latexReady().then(() => this.requestUpdate()); return; }
    const next = this.comparing ? this.compareView : this.kind && { model: this.model, script: this.script, blocks: this.code, device: this.monitor, plotstyle: this.styleView, can: this.canView, circuit: this.circuitView, schematic: this.schematicView, paper: this.latexView }[this.kind];
    if (next === this.view) { if (this.comparing) this.compareView.onShow(); return; }
    this.view?.onHide();
    this.view = next;
    next?.onShow();
    this.publish();
  }

  private publish() {
    const tabs = this.view && appRibbonOf(this.view), d = documents.front;
    const state = [project.ready, project.kind, project.canOpenFolder, !!d && !(d instanceof DeviceDoc), JSON.stringify(favorites.list),
      !!connectedDevice(), explorerShown(), this.model.boardId(), this.kind].join();
    if (tabs !== this.ribbon || state !== this.startState) {
      this.ribbon = tabs;
      this.startState = state;
      // „Hardware“ und „Apps“ stehen hinten (Lernen ist eine App, Klaus 17.12.2026): der erste Reiter des Dokuments bleibt der zweite (siehe sync).
      // Der Hardware-Teil eines Modells (model-hw) bzw. des Gerätemonitors (device-hw, CAN) geht im immer sichtbaren Reiter „Hardware“ auf.
      // LaTeX-Dokument: „Dokument“ und „Formatierung“ sind LaTeX-eigen und stehen rechts hinter „Ansicht“
      // (Start · Apps · Ansicht · Dokument · Formatierung; Klaus, 16. und 17.12.2026).
      const hw = tabs?.find(t => t.id === 'model-hw' || t.id === 'device-hw'), latex = (tabs ?? []).filter(t => t.id === 'latex-doc' || t.id === 'latex');
      const rest = (tabs ?? []).filter(t => t !== hw && !latex.includes(t));
      // Ohne Bezug zur Hardware (LaTeX-Dokument, Plot-Stil, SPICE-Schaltung und -Schaltplan) kein Reiter „Hardware“
      // (Klaus, 17.12.2026: Reiter je Dateityp einheitlich, Liste in docs/ribbon-vorschlag.md)
      const noHw = this.kind === 'paper' || this.kind === 'plotstyle' || this.kind === 'circuit' || this.kind === 'schematic';
      setAppRibbon(this, [this.start(), ...rest, ...(noHw ? [] : [this.hardwareTab(hw)]), appsTab(), this.viewTab(), ...latex]);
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
        withIcon({ id: 'reload', label: 'Neu laden', icon: 'refresh', size: 'small', disabled: !file?.file, title: 'Datei neu von der Platte lesen (z. B. nach Änderungen durch ein anderes Programm); ungespeicherte Änderungen gehen verloren', run: () => void guarded('Neu laden', () => reloadFromDisk(file!)) }),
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
      withIcon({ id: 'start-window', label: 'Startseite', icon: 'home', title: 'Startfenster: RT-Labor, AT-Labor, Lernprogramme, Beispiele (nur lesbar oder als Arbeitsordner)', run: () => this.startWindow() }),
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
    const isModel = hw?.id === 'model-hw', on = !!connectedDevice(), board = isModel ? boardOf(this.model.boardId()) : undefined, busy = isModel && this.model.running;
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

  /** Startfenster (ui/start-window.ts); beim App-Start aus app.ts */
  startWindow() {
    return openStartWindow({
      labor: () => APPS.find(a => a.id === 'rt-labor')!.start(),
      atLabor: () => APPS.find(a => a.id === 'at-labor')!.start(),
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
    // Im Vergleich: erst dessen Ergebnis in den Tab, dann speichern
    void guarded('Speichern', async () => { if (await this.compareView.apply()) await save(d); });
  }

  render() {
    const k = this.comparing ? 'compare' : this.kind;
    return html`<project-explorer></project-explorer><doc-tabs></doc-tabs><start-page ?hidden=${!!k}></start-page>
      <model-app ?hidden=${k !== 'model'}></model-app><script-app ?hidden=${k !== 'script'}></script-app>
      <code-app ?hidden=${k !== 'blocks'}></code-app><monitor-app ?hidden=${k !== 'device'}></monitor-app>
      <style-app ?hidden=${k !== 'plotstyle'}></style-app><can-app ?hidden=${k !== 'can'}></can-app>
      <circuit-app ?hidden=${k !== 'circuit'}></circuit-app><schematic-app ?hidden=${k !== 'schematic'}></schematic-app>
      <latex-app ?hidden=${k !== 'paper'}></latex-app>
      <compare-view ?hidden=${!this.comparing}></compare-view>
      <output-panel></output-panel><learn-panel></learn-panel>`;
  }
}
