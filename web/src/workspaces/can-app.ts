// App „CAN-Analyse“ (docs/can-app-konzept.md, Abschnitt 4): Ansicht für das Dokument CAN-Messung (*.mpcan.json).
// Oben die Kanäle der Messung, darunter Filterleiste, Trace (je Kennung oder fortlaufend) und die Senden-Zeile.
// Logik in can/session.ts und can/trace.ts; hier wird nur gezeichnet und das Dokument geändert.
import { LitElement, html, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon, type RibbonTab } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { log } from '../log';
import { project } from '../project/project';
import type { TextDoc } from '../project/documents';
import { FD_DATA_BITRATES, SLCAN_BITRATES, type CanAdapter, type CanFrame } from '../hw/can';
import { serialApi } from '../hw/webserial';
import { parseFrameText } from '../ui/can-trace';
import { ECU_KINDS, type EcuKind } from '../can/diag-virtual';
import { PROTOCOL_LABEL } from '../can/diag-trace';
import { ADAPTER_LABEL, freeChannelName, measurementText, NEW_SIGNALS, parseMeasurement, type AdapterKind, type Measurement, type MeasurementChannel } from '../can/measurement';
import { canSession } from '../can/session';
import { ScriptLink } from '../can/script-link';
import { ascText } from '../can/asc';
import { scripts } from '../script/engine';
import { documents } from '../project/documents';
import { kindOf } from '../project/files';
import { candumpText, changedBytes, dataText, idText, timeText, type TimeMode } from '../can/trace';
import './canopen-view';
import type { CanopenView } from './canopen-view';
import './obd-view';
import type { ObdView } from './obd-view';
import './isobus-view';
import type { IsobusView } from './isobus-view';
import './tx-view';
import type { TxView } from './tx-view';
import './signals-view';
import { WINDOWS, type SignalsView } from './signals-view';

const ROW_H = 22;
/** Farben der Kontextreiter (wie „Tabellenentwurf“ in Word): je Modus ein eigener Reiter ganz rechts */
const TRACE_COLOR = '#1565c0', CANOPEN_COLOR = '#2e7d32', OBD_COLOR = '#b45309', ISOBUS_COLOR = '#6a1b9a', TX_COLOR = '#c62828', SIGNALS_COLOR = '#00838f';

@customElement('can-app')
export class CanApp extends LitElement implements WorkspaceApp {
  @state() private tick = 0;
  @state() private listTop = 0;
  @query('.ca-rolling') private list?: HTMLElement;
  @query('canopen-view') private coView?: CanopenView;
  @query('obd-view') private obdView?: ObdView;
  @query('isobus-view') private ibView?: IsobusView;
  @query('tx-view') private txView?: TxView;
  @query('signals-view') private sgView?: SignalsView;
  private doc?: TextDoc;
  private seen = '';
  private visible = false;
  private timer = 0;
  private follow = true;
  private sendText = '123#DEADBEEF';
  private sendCh = '';
  readonly session = canSession;
  private pending = 0;

  protected createRenderRoot() { return this; }

  connectedCallback() {
    super.connectedCallback();
    // Änderungen am Text (JSON-Editor, Strg+Z) übernehmen
    project.subscribe(() => { if (this.doc && this.doc.text !== this.seen) void this.load(); });
    // Gebündelt je Bildschirmbild: Bei Botschaftsfluten (tausende je Sekunde) sonst ein Neuzeichnen je USB-Paket
    this.session.onChange(() => { if (this.pending) return; this.pending = requestAnimationFrame(() => { this.pending = 0; this.tick++; }); });
    this.session.onLog = (t, level = 'info') => log('CAN', t, level);
    scripts.connectCan = host => new ScriptLink(this.session, host);
  }

  onShow() { this.visible = true; this.timer = window.setInterval(() => this.refresh(), 200); }
  onHide() { this.visible = false; clearInterval(this.timer); }

  private refresh() {
    if (!this.visible || this.session.paused) return;
    const a = this.session.trace.dirty, b = this.session.rolling.update();
    if (a || b) { this.session.trace.dirty = false; this.tick++; }
  }

  async showDoc(d: TextDoc | undefined) {
    if (d === this.doc) return;
    this.session.close();
    this.doc = d;
    if (d) await this.load();
    this.tick++;
  }

  private get parsed() { return parseMeasurement(this.doc?.text ?? ''); }
  get m(): Measurement | undefined { return this.session.m; }

  /** Datei von außen geändert und neu geladen (project/watch.ts) */
  async reloaded(d: unknown) { if (d === this.doc) { await this.load(); this.tick++; } }
  busyWith(d: unknown): string | undefined { return d === this.doc && this.session.running ? 'Messung läuft' : undefined; }

  private async load() {
    if (!this.doc) return;
    this.seen = this.doc.text;
    this.session.title = this.doc.title.replace(/\.mpcan\.json$/, '');
    const { m, errors } = this.parsed;
    if (errors.length) log('CAN', `${this.doc.title}: ${errors.join('; ')}`, 'warn');
    await this.session.apply(m, p => project.read(p));
    this.tick++;
  }

  /** Messung ändern: als neuer Text des Dokuments (Speichern, Rückgängig wie bei anderen Dateien) */
  private async edit(change: (m: Measurement) => void) {
    if (!this.doc || !this.m) return;
    const m = structuredClone(this.m);
    change(m);
    this.doc.text = measurementText(m);
    await this.load();
  }

  private async addChannel(adapter: AdapterKind) {
    await this.edit(m => {
      const name = freeChannelName(m, adapter === 'virtuell' ? 'virtuell' : 'can');
      m.kanaele.push({ name, adapter, bitrate: 500000, datenbitrate: 0, nurMithoeren: adapter !== 'virtuell', sendenGesperrt: false, dbc: [] });
    });
  }

  /** Virtuelles Steuergerät am ersten virtuellen Kanal ein- oder austragen */
  private toggleEcu(art: EcuKind) {
    return this.edit(m => {
      const list = m.steuergeraete ?? [], kanal = m.kanaele.find(c => c.adapter === 'virtuell')?.name;
      m.steuergeraete = list.some(g => g.art === art) ? list.filter(g => g.art !== art) : kanal ? [...list, { art, kanal }] : list;
    });
  }

  private setChannel(name: string, patch: Partial<MeasurementChannel>) {
    void this.edit(m => { const c = m.kanaele.find(k => k.name === name); if (c) Object.assign(c, patch); });
  }

  /** Adapter verbinden (Auswahl des Browsers): aus dem Klick heraus */
  private async connect(c: MeasurementChannel) {
    const request = async (): Promise<CanAdapter> => {
      if (c.adapter === 'gs_usb') return (await import('../hw/gs-usb')).GsUsbAdapter.request();
      const api = serialApi();
      if (!api) throw new Error('Dieser Browser kann kein Web Serial (Chrome oder Edge nehmen)');
      return (await import('../hw/slcan')).SlcanAdapter.request(api);
    };
    try { await this.session.connect(c.name, request); }
    catch (e) { if ((e as Error).name !== 'NotFoundError') log('CAN', `${c.name}: ${(e as Error).message}`, 'error'); }
  }

  private async toggleRun() {
    try {
      if (this.session.running) { this.session.stopMeasurement(); return; }
      await this.session.startMeasurement();
      if (this.m?.autostart) await this.autostart(this.m.autostart);
    } catch (e) { log('CAN', (e as Error).message, 'error'); }
  }

  /** Skript der Messung starten, mit dem Stand aus dem Editor, wenn es offen ist. Startet ein Skript die Messung, läuft es nicht */
  private async autostart(path: string) {
    if (scripts.busy) { log('CAN', `${path} nicht gestartet: Es läuft schon ein Skript`, 'warn'); return; }
    const open = documents.files.find(d => d.file === path) as TextDoc | undefined;
    const text = open?.text ?? await project.read(path).catch(e => { throw new Error(`Skript beim Start: ${path} ist nicht lesbar (${(e as Error).message})`); });
    log('CAN', `Skript beim Start: ${path}`);
    await scripts.run('script', text);
  }

  private async send() {
    try { await this.session.send({ ...parseFrameText(this.sendText), ch: this.sendCh || undefined }); }
    catch (e) { log('CAN', (e as Error).message, 'error'); }
  }

  /** Mitschnitt (gefiltert) als candump-Log oder Vector ASC ins Projekt; CanLog.Load im Skript liest beide */
  private async saveLog(ext: 'log' | 'asc' = 'log') {
    const ring = this.session.hub.ring, names = this.m?.kanaele.map(c => c.name) ?? [], mine = (f: CanFrame) => names.includes(f.ch ?? '') && this.session.filter(f);
    const frames = Array.from({ length: ring.size }, (_, k) => ring.get(k)).filter(mine);
    const text = !frames.length ? '' : ext === 'asc' ? ascText(frames, names) : candumpText(ring, mine);
    if (!text) { log('CAN', 'Der Mitschnitt ist leer'); return; }
    if (!project.ready) { log('CAN', 'Erst einen Ordner öffnen', 'error'); return; }
    const name = `can-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`;
    await project.write(name, text);
    log('CAN', `${frames.length} Botschaften gespeichert: ${name}. Im Skript: CanLog.Load("${name}")`);
  }

  protected willUpdate() {
    const s = this.session, m = this.m, mode = m?.trace.modus ?? 'kennung', zeit = m?.trace.zeit ?? 'relativ';
    setAppStatus(this, !m ? { text: 'Keine CAN-Messung offen', kind: 'idle' }
      : { text: `${s.running ? (s.paused ? 'Messung läuft, Anzeige angehalten' : 'Messung läuft') : 'Messung gestoppt'}: ${s.hub.ring.total} Botschaften${s.filterError ? `, Filter: ${s.filterError}` : ''}`, kind: s.filterError ? 'error' : s.running ? 'ok' : 'idle' });
    const sel = s.view === 'canopen' && s.canopen.active ? this.coView?.selected ?? 0 : 0;
    const timeCmd = (z: TimeMode, label: string, title: string) => ({ id: `can-time-${z}`, label, icon: 'delay' as const, size: 'small' as const, active: zeit === z, title, run: () => void this.edit(x => { x.trace.zeit = z; }) });
    const ecuCmd = (k: EcuKind) => ({ id: `can-ecu-${k}`, label: ECU_KINDS[k], icon: 'add' as const, size: 'small' as const, active: !!m?.steuergeraete?.some(g => g.art === k), disabled: !m?.kanaele.some(c => c.adapter === 'virtuell'),
      title: { obd: 'Motor, Komfortsystem und Airbag am ersten virtuellen Kanal ein/aus; ausprobieren mit 7DF#02010C5555555555 (Drehzahl)', j1939: 'Feldspritze am ersten virtuellen Kanal ein/aus: Adresse 80h, meldet jede Sekunde DM1, meldet sich an einem Task Controller an' }[k], run: () => void this.toggleEcu(k) });
    const ib = s.isobus, ibSel = s.view === 'isobus' ? this.ibView?.selected ?? -1 : -1, ibReady = ib.node?.state === 'aktiv';
    const sg = m?.signale ?? NEW_SIGNALS;
    const o = s.obd, obdReady = s.running && !o.busy;
    setAppRibbon(this, [
      { id: 'can', label: 'CAN', groups: [
        { label: 'Messung', commands: [
          { id: 'can-run', label: s.running ? 'Stopp' : 'Start', icon: s.running ? 'stop' : 'run', disabled: !m, title: s.running ? 'Messung stoppen' : 'Messung starten: Kanäle mit ihren Einstellungen öffnen, Trace hört mit', run: () => void this.toggleRun() },
          { id: 'can-pause', label: 'Anzeige anhalten', icon: 'pause', size: 'small', active: s.paused, disabled: !m, title: 'Trace einfrieren; die Messung läuft weiter', run: () => { s.paused = !s.paused; this.tick++; } },
          { id: 'can-clear', label: 'Leeren', icon: 'clear', size: 'small', disabled: !m, title: 'Trace und Puffer leeren', run: () => s.clear() },
        ] },
        { label: 'Neuer Kanal', commands: [
          { id: 'can-add-slcan', label: 'slcan', icon: 'can', size: 'small', disabled: !m, title: 'Kanal für einen Adapter mit slcan-Firmware (Web Serial): CANable, WeAct USB2CANFD (auch CAN FD)', run: () => void this.addChannel('slcan') },
          { id: 'can-add-gs', label: 'candleLight', icon: 'can', size: 'small', disabled: !m, title: 'Kanal für einen CANable mit candleLight-Firmware (gs_usb, WebUSB); verbinden in der Kanalliste', run: () => void this.addChannel('gs_usb') },
          { id: 'can-add-virtual', label: 'virtuell', icon: 'add', size: 'small', disabled: !m, title: 'Kanal ohne Hardware: hört alle virtuellen Kanäle desselben Busses (Tests, Lehre, Restbus-Simulation)', run: () => void this.addChannel('virtuell') },
        ] },
        { label: 'Modus', commands: [
          { id: 'can-view-trace', label: 'Trace', icon: 'log', active: s.view === 'trace', disabled: !m, title: 'Trace der Botschaften; Einstellungen im Reiter „Trace“ ganz rechts', run: () => { s.view = 'trace'; this.tick++; } },
          { id: 'can-view-tx', label: 'Senden', icon: 'export', active: s.view === 'senden', disabled: !m, title: 'Sendeliste: Botschaften von Hand, per Taste oder zyklisch senden; Bedienung im Reiter „Senden“ ganz rechts', run: () => { s.view = 'senden'; this.tick++; } },
          { id: 'can-view-signals', label: 'Signale', icon: 'chart', active: s.view === 'signale', disabled: !m, title: 'Verläufe aus DBC, Buslast, OBD-2, ISOBUS und CANopen; Bedienung im Reiter „Signale“ ganz rechts', run: () => { s.view = 'signale'; this.tick++; } },
          { id: 'can-view-canopen', label: 'CANopen', icon: 'registers', active: s.view === 'canopen', disabled: !m, title: 'CANopen-Netz: Knoten, NMT, Objektverzeichnis, PDOs, EMCY; Bedienung im Reiter „CANopen“ ganz rechts', run: () => { s.view = 'canopen'; this.tick++; } },
          { id: 'can-view-obd', label: 'OBD-2', icon: 'can', active: s.view === 'obd', disabled: !m, title: 'Fahrzeugdiagnose über den OBD-2-Stecker: Fehlerspeicher, Live-Daten, Fahrzeugscan; Bedienung im Reiter „OBD-2“ ganz rechts', run: () => { s.view = 'obd'; this.tick++; } },
          { id: 'can-view-isobus', label: 'ISOBUS', icon: 'can', active: s.view === 'isobus', disabled: !m, title: 'Landtechnik nach ISO 11783: Teilnehmer, Fehler, Task Controller, Virtual Terminal; Bedienung im Reiter „ISOBUS“ ganz rechts', run: () => { s.view = 'isobus'; this.tick++; } },
        ] },
      ] },
      ...(s.view === 'trace' ? [<RibbonTab>{ id: 'can-trace', label: 'Trace', contextual: { color: TRACE_COLOR }, groups: [
        { label: 'Darstellung', commands: [
          { id: 'can-mode-id', label: 'Je Kennung', icon: 'registers', active: mode === 'kennung', disabled: !m, title: 'Eine Zeile je Kanal und Kennung mit Anzahl, Abstand und letzten Daten', run: () => void this.edit(x => { x.trace.modus = 'kennung'; }) },
          { id: 'can-mode-roll', label: 'Fortlaufend', icon: 'log', active: mode === 'fortlaufend', disabled: !m, title: 'Jede Botschaft eine Zeile (Ringpuffer der Messung)', run: () => void this.edit(x => { x.trace.modus = 'fortlaufend'; }) },
        ] },
        { label: 'Zeit', commands: [
          timeCmd('absolut', 'Zeit absolut', 'Zeitstempel seit dem Öffnen des Adapters'),
          timeCmd('relativ', 'Zeit relativ', 'Zeit seit der ersten Botschaft der Messung'),
          timeCmd('delta', 'Abstand', 'Abstand zur vorigen Botschaft gleicher Kennung'),
        ] },
        { label: 'Hervorheben', commands: [
          { id: 'can-changed', label: 'Geänderte Bytes', icon: 'watch', size: 'small', active: !!m?.trace.geaenderteBytes, disabled: !m, title: 'Bytes hervorheben, die sich gegenüber der vorigen Botschaft gleicher Kennung geändert haben', run: () => void this.edit(x => { x.trace.geaenderteBytes = !x.trace.geaenderteBytes; }) },
        ] },
        { label: 'Protokoll', commands: (['ohne', 'isotp', 'j1939'] as const).map(k => ({ id: `can-proto-${k}`, label: PROTOCOL_LABEL[k], icon: 'registers' as const, size: 'small' as const, active: (m?.trace.protokoll ?? 'ohne') === k, disabled: !m,
          title: { ohne: 'Nur die rohen Botschaften', isotp: 'Diagnosebotschaften (OBD-2, UDS) deuten und lange zusammensetzen', j1939: 'J1939 und ISOBUS: Parametergruppe, Quelle, Ziel; lange Botschaften zusammensetzen' }[k], run: () => void this.edit(x => { x.trace.protokoll = k; }) })) },
        { label: 'Virtuelle Steuergeräte', commands: [ecuCmd('obd'), ecuCmd('j1939')] },
        { label: 'Aufzeichnung', commands: [
          { id: 'can-save-log', label: 'Mitschnitt speichern', icon: 'save', disabled: !m || !s.hub.ring.size, title: 'Botschaften der Messung (mit Filter) als candump-Log (.log) ins Projekt; im Skript mit CanLog.Load lesen', run: () => void this.saveLog() },
          { id: 'can-save-asc', label: 'Als ASC speichern', icon: 'save', size: 'small', disabled: !m || !s.hub.ring.size, title: 'Botschaften der Messung (mit Filter) im Format Vector ASC (.asc) ins Projekt, für CANalyzer, SavvyCAN und andere; CanLog.Load liest es auch', run: () => void this.saveLog('asc') },
        ] },
      ] }] : []),
      ...(s.view === 'senden' ? [<RibbonTab>{ id: 'can-tx', label: 'Senden', contextual: { color: TX_COLOR }, groups: [
        { label: 'Sendeliste', commands: [
          { id: 'tx-add', label: 'Neue Zeile', icon: 'add', disabled: !m?.kanaele.length, title: 'Botschaft in die Sendeliste aufnehmen', run: () => void this.txView?.addRow() },
          { id: 'tx-cyclic', label: s.tx.cyclic ? 'Zyklisch stoppen' : 'Zyklisch senden', icon: s.tx.cyclic ? 'stop' : 'run', active: s.tx.cyclic, disabled: !s.running, title: 'Alle aktiven Zeilen in ihrem Zyklus senden; endet mit der Messung', run: () => this.txView?.toggleCyclic() },
        ] },
      ] }] : []),
      ...(s.view === 'signale' ? [<RibbonTab>{ id: 'can-signals', label: 'Signale', contextual: { color: SIGNALS_COLOR }, groups: [
        { label: 'Darstellung', commands: ([['getrennt', 'Getrennt', 'Ein Diagramm je Signal, gemeinsame Zeitachse'], ['gemeinsam', 'Gemeinsam', 'Alle Signale in einem Diagramm'], ['xy', 'XY', 'Das erste gewählte Signal ist die x-Achse']] as const).map(([k, label, title]) => ({ id: `sg-${k}`, label, icon: 'chart' as const, size: 'small' as const, active: sg.darstellung === k, disabled: !m, title, run: () => void this.sgView?.change({ darstellung: k }) })) },
        { label: 'Zeitfenster', commands: WINDOWS.map(w => ({ id: `sg-window-${w}`, label: w ? `${w} s` : 'Alles', icon: 'delay' as const, size: 'small' as const, active: sg.fensterS === w, disabled: !m, title: w ? `Die letzten ${w} Sekunden` : 'Die ganze Messung', run: () => void this.sgView?.change({ fensterS: w }) })) },
        { label: 'Fenster', commands: [
          { id: 'sg-undock', label: this.sgView?.undocked ? 'Andocken' : 'Abdocken', icon: 'fullscreen', active: !!this.sgView?.undocked, disabled: !m, title: 'Anzeigen und Diagramm in ein eigenes Browserfenster, etwa auf dem zweiten Bildschirm. Es läuft auch in den anderen Modi weiter und schließt mit der Messung', run: () => this.sgView?.undock() },
        ] },
        { label: 'Weitergeben', commands: [
          { id: 'sg-workspace', label: 'In den Workspace', icon: 'terminal', disabled: !s.signals.chosen().length, title: 'Je gewähltem Signal eine TimeSeries für Skripte. Beim Stopp kommt die Messung außerdem in den Daten-Inspektor', run: () => this.sgView?.toWorkspace() },
          { id: 'sg-png', label: 'PNG', icon: 'save', size: 'small', disabled: !s.signals.chosen().length, title: 'Diagramm als Bild', run: () => void this.sgView?.saveImage('png') },
          { id: 'sg-svg', label: 'SVG', icon: 'save', size: 'small', disabled: !s.signals.chosen().length, title: 'Diagramm als Vektorgrafik', run: () => void this.sgView?.saveImage('svg') },
        ] },
      ] }] : []),
      ...(s.view === 'obd' ? [<RibbonTab>{ id: 'obd', label: 'OBD-2', contextual: { color: OBD_COLOR }, groups: [
        { label: 'Verbindung', commands: [
          { id: 'obd-connect', label: 'Steuergeräte suchen', icon: 'can', disabled: !obdReady, title: 'Anfrage an alle (7DFh, dann 18DB33F1h): Wer antwortet, wird mit Name, Fahrgestellnummer und Messwerten gelistet', run: () => void this.obdView?.connect() },
          { id: 'obd-virtual', label: 'Virtuelles Fahrzeug', icon: 'add', size: 'small', active: !!m?.steuergeraete?.some(g => g.art === 'obd'), disabled: !m?.kanaele.some(c => c.adapter === 'virtuell'), title: 'Motor, Komfortsystem und Airbag am ersten virtuellen Kanal ein/aus', run: () => void this.toggleEcu('obd') },
        ] },
        { label: 'Fehlerspeicher', commands: [
          { id: 'obd-dtc-read', label: 'Fehler lesen', icon: 'log', disabled: !obdReady || !o.connected, title: 'Gespeicherte, anstehende und permanente Fehler (Dienste 03, 07, 0A)', run: () => void this.obdView?.readDtcs() },
          { id: 'obd-freeze', label: 'Momentaufnahme', icon: 'import', size: 'small', disabled: !obdReady || !o.connected, title: 'Messwerte aus dem Augenblick, in dem der Fehler gespeichert wurde (Dienst 02)', run: () => void this.obdView?.readFreeze() },
          { id: 'obd-monitors', label: 'Überwachung', icon: 'registers', size: 'small', disabled: !obdReady || !o.connected, title: 'Ergebnisse der laufenden Überwachung mit ihren Grenzen, auch ohne Fehlereintrag (Dienst 06)', run: () => void this.obdView?.readMonitors() },
          { id: 'obd-dtc-clear', label: 'Fehler löschen', icon: 'clear', size: 'small', disabled: !obdReady || !o.connected, title: 'Dienst 04, mit Nachfrage', run: () => void this.obdView?.clearDtcs() },
        ] },
        { label: 'Live-Daten', commands: [
          { id: 'obd-live', label: o.liveOn ? 'Live-Daten aus' : 'Live-Daten', icon: o.liveOn ? 'stop' : 'run', active: o.liveOn, disabled: !s.running || !o.connected, title: 'Angekreuzte Messwerte zyklisch lesen (obd.zyklusMs der Messung)', run: () => void this.obdView?.toggleLive() },
        ] },
        { label: 'Fahrzeug', commands: [
          { id: 'obd-scan', label: 'Fahrzeugscan', icon: 'registers', disabled: !obdReady || !o.vehicle, title: 'Steuergeräte der Fahrzeugvorlage und weitere ab 700h lesen: Teilenummern, Namen, Fehler (nur lesend)', run: () => void this.obdView?.scan() },
          { id: 'obd-scan-save', label: 'Scan speichern', icon: 'save', size: 'small', disabled: !!o.busy || !o.scan.length, title: 'Ergebnis als *.scan.diag.json ins Projekt', run: () => void this.obdView?.saveScan() },
        ] },
      ] }] : []),
      ...(s.view === 'isobus' ? [<RibbonTab>{ id: 'isobus', label: 'ISOBUS', contextual: { color: ISOBUS_COLOR }, groups: [
        { label: 'Netz', commands: [
          { id: 'ib-join', label: ib.node ? 'Verlassen' : 'Teilnehmen', icon: ib.node ? 'stop' : 'can', active: !!ib.node, disabled: !s.running, title: 'Eigene Adresse beanspruchen und die Teilnehmer erfragen', run: () => void this.ibView?.toggleJoin() },
          { id: 'ib-virtual', label: 'Virtuelle Feldspritze', icon: 'add', size: 'small', active: !!m?.steuergeraete?.some(g => g.art === 'j1939'), disabled: !m?.kanaele.some(c => c.adapter === 'virtuell'), title: 'Anbaugerät am ersten virtuellen Kanal ein/aus', run: () => void this.toggleEcu('j1939') },
        ] },
        { label: ibSel >= 0 ? `Fehler ${ibSel.toString(16).toUpperCase().padStart(2, '0')}h` : 'Fehler', commands: [
          { id: 'ib-read', label: 'Fehler lesen', icon: 'log', disabled: !ibReady || ibSel < 0, title: 'Aktive und frühere Fehler des gewählten Teilnehmers (DM1, DM2)', run: () => void this.ibView?.readFaults() },
          { id: 'ib-clear-active', label: 'Aktive löschen', icon: 'clear', size: 'small', disabled: !ibReady || ibSel < 0, title: 'DM11, mit Nachfrage', run: () => void this.ibView?.clearFaults('aktive') },
          { id: 'ib-clear-former', label: 'Frühere löschen', icon: 'clear', size: 'small', disabled: !ibReady || ibSel < 0, title: 'DM3, mit Nachfrage', run: () => void this.ibView?.clearFaults('frühere') },
        ] },
        { label: 'Task Controller', commands: [
          { id: 'ib-tc', label: ib.tcOn ? 'TC stoppen' : 'TC starten', icon: ib.tcOn ? 'stop' : 'run', active: ib.tcOn, disabled: !ibReady, title: 'Als Task Controller anmelden: Anbaugeräte zeigen Aufbau, Messwerte, einstellbare Sollwerte und Teilbreiten', run: () => void this.ibView?.toggleTc() },
        ] },
        { label: 'Virtual Terminal', commands: [
          { id: 'ib-vt', label: ib.vt ? 'VT stoppen' : 'VT starten', icon: ib.vt ? 'stop' : 'fullscreen', active: !!ib.vt, disabled: !ibReady, title: 'Als Virtual Terminal anmelden: Geräte zeigen ihre eigenen Bedienmasken', run: () => void this.ibView?.toggleVt() },
        ] },
      ] }] : []),
      ...(s.view === 'canopen' ? [<RibbonTab>{ id: 'canopen', label: 'CANopen', contextual: { color: CANOPEN_COLOR }, groups: [
        { label: 'Netz', commands: [
          { id: 'co-add', label: 'Knoten', icon: 'add', disabled: !m, title: 'Knoten mit Node-ID ins Netz der Messung (EDS danach im Feld eds)', run: () => void this.coView?.addNode() },
          { id: 'co-add-fcu', label: 'Virtuelle FCU', icon: 'add', size: 'small', disabled: !m, title: 'Factory Control Unit als virtuellen Knoten (Node 20h, EDS mitgeliefert) am virtuellen Kanal', run: () => void this.coView?.addNode(true) },
        ] },
        { label: 'NMT an alle', commands: [
          { id: 'co-nmt-start', label: 'Start', icon: 'run', size: 'small', disabled: !s.canopen.active, title: 'Alle Knoten nach OPERATIONAL', run: () => void this.coView?.nmt('start') },
          { id: 'co-nmt-pre', label: 'Pre-Operational', icon: 'pause', size: 'small', disabled: !s.canopen.active, title: 'Alle Knoten nach PRE-OPERATIONAL', run: () => void this.coView?.nmt('preOperational') },
          { id: 'co-nmt-stop', label: 'Stopp', icon: 'stop', size: 'small', disabled: !s.canopen.active, title: 'Alle Knoten nach STOPPED', run: () => void this.coView?.nmt('stop') },
          { id: 'co-nmt-reset', label: 'Reset', icon: 'clear', size: 'small', disabled: !s.canopen.active, title: 'Alle Knoten zurücksetzen (Reset Node)', run: () => void this.coView?.nmt('resetNode') },
        ] },
        { label: sel ? `Knoten ${sel}` : 'Knoten', commands: [
          { id: 'co-sel-op', label: 'Operational', icon: 'run', size: 'small', disabled: !sel, title: 'Gewählten Knoten nach OPERATIONAL', run: () => void this.coView?.nmt('start', sel) },
          { id: 'co-sel-pre', label: 'Pre-Operational', icon: 'pause', size: 'small', disabled: !sel, title: 'Gewählten Knoten nach PRE-OPERATIONAL', run: () => void this.coView?.nmt('preOperational', sel) },
          { id: 'co-sel-stop', label: 'Stopp', icon: 'stop', size: 'small', disabled: !sel, title: 'Gewählten Knoten nach STOPPED', run: () => void this.coView?.nmt('stop', sel) },
          { id: 'co-sel-dcf', label: 'DCF speichern', icon: 'save', disabled: !sel || !s.canopen.master?.nodes.get(sel)?.od, title: 'Objektverzeichnis des gewählten Knotens mit den gelesenen Werten als DCF ins Projekt', run: () => void this.coView?.saveDcf(sel) },
        ] },
        { label: 'Takt', commands: [
          { id: 'co-sync', label: s.canopen.master?.syncRunning ? 'SYNC aus' : 'SYNC', icon: 'delay', active: !!s.canopen.master?.syncRunning, disabled: !s.canopen.active, title: 'SYNC-Erzeuger (Zyklus canopen.syncMs der Messung, sonst 100 ms)', run: () => void this.coView?.toggleSync() },
        ] },
      ] }] : []),
    ]);
  }

  protected updated() {
    if (this.follow && this.list) this.list.scrollTop = this.list.scrollHeight;
  }

  private channelRow(c: MeasurementChannel) {
    const st = this.session.state(c.name), real = c.adapter !== 'virtuell';
    const dbcFiles = project.files.filter(f => f.toLowerCase().endsWith('.dbc'));
    const num = (e: Event) => +(e.target as HTMLSelectElement).value;
    return html`<tr>
      <td><b>${c.name}</b></td>
      <td>${ADAPTER_LABEL[c.adapter]}${c.bus ? ` (Bus ${c.bus})` : ''}</td>
      <td><select title="Bitrate" @change=${(e: Event) => this.setChannel(c.name, { bitrate: num(e) })}>
        ${SLCAN_BITRATES.map(b => html`<option value=${b} ?selected=${b === c.bitrate}>${b / 1000} kbit/s</option>`)}</select></td>
      <td><select title="CAN FD: Datenbitrate (nur slcan mit FD und virtuell)" ?disabled=${c.adapter === 'gs_usb'} @change=${(e: Event) => this.setChannel(c.name, { datenbitrate: num(e) })}>
        <option value="0" ?selected=${!c.datenbitrate}>klassisch</option>
        ${FD_DATA_BITRATES.map(b => html`<option value=${b} ?selected=${b === c.datenbitrate}>FD ${b / 1e6} Mbit/s</option>`)}</select></td>
      <td><label title="Keine Bestätigung auf dem Bus, Senden gesperrt: sicher an einem fremden Bus"><input type="checkbox" .checked=${c.nurMithoeren} @change=${(e: Event) => this.setChannel(c.name, { nurMithoeren: (e.target as HTMLInputElement).checked })}> nur mithören</label></td>
      <td><label title="Der Adapter bestätigt, aber nichts wird gesendet"><input type="checkbox" .checked=${c.sendenGesperrt} @change=${(e: Event) => this.setChannel(c.name, { sendenGesperrt: (e.target as HTMLInputElement).checked })}> Senden gesperrt</label></td>
      <td><select title="DBC aus dem Projekt für Namen und Klartext" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; this.setChannel(c.name, { dbc: v ? [v] : [] }); }}>
        <option value="" ?selected=${!c.dbc.length}>ohne DBC</option>
        ${dbcFiles.map(f => html`<option value=${f} ?selected=${c.dbc.includes(f)}>${f}</option>`)}</select></td>
      <td class=${`ca-state ca-${st === 'nicht verbunden' ? 'off' : 'on'}`}>${st}</td>
      <td>${real ? (st === 'nicht verbunden'
        ? html`<button class="ui-btn" @click=${() => void this.connect(c)}>Verbinden</button>`
        : html`<button class="ui-btn" @click=${() => void this.session.disconnect(c.name)}>Trennen</button>`) : nothing}
        <button class="ui-btn" title="Kanal aus der Messung entfernen" @click=${() => void this.edit(m => { m.kanaele = m.kanaele.filter(k => k.name !== c.name); })}>✕</button></td>
    </tr>`;
  }

  private bytesHtml(data: Uint8Array, prev: Uint8Array | undefined, fd: boolean, text: string) {
    if (!this.m?.trace.geaenderteBytes || !data.length) return text;
    const ch = changedBytes(data, prev);
    return html`${[...data].map((b, i) => html`<span class=${ch[i] ? 'ca-chg' : ''}>${b.toString(16).toUpperCase().padStart(2, '0')}</span> `)}${fd ? text.slice(text.indexOf('(')) : ''}`;
  }

  private aggregated() {
    const s = this.session, rows = s.trace.rows(s.filter), zeit = this.m!.trace.zeit, start = s.start ?? 0, dbc = !s.dbc.empty, co = s.canopen.active, pr = s.diag.mode !== 'ohne';
    return html`<div class="ca-rows"><table class="log-table ca-table">
      <thead><tr><th>Zeit</th><th>Kanal</th><th></th><th>Kennung</th>${dbc ? html`<th>Name</th>` : nothing}<th>Anzahl</th><th>Abstand</th><th>Länge</th><th>Daten</th>${dbc ? html`<th>Bedeutung</th>` : nothing}${co ? html`<th>CANopen</th>` : nothing}${pr ? html`<th>${PROTOCOL_LABEL[s.diag.mode]}</th>` : nothing}</tr></thead>
      <tbody>${rows.map(r => html`<tr class=${r.tx ? 'can-tx' : ''}>
        <td>${timeText(zeit, r.last.t, start, r.prevT)}</td><td>${r.ch}</td><td>${r.last.tx ? '↑' : '↓'}</td><td class="can-data">${idText(r)}</td>
        ${dbc ? html`<td>${s.dbc.name(r.last)}</td>` : nothing}
        <td>${r.count}</td><td>${r.period ? `${r.period.toFixed(1)} ms` : ''}</td><td>${r.last.data.length}</td>
        <td class="can-data">${this.bytesHtml(r.last.data, r.prev, !!r.last.fd, dataText(r.last))}</td>
        ${dbc ? html`<td>${s.dbc.meaning(r.last)}</td>` : nothing}${co ? html`<td>${s.canopen.describe(r.last)}</td>` : nothing}${pr ? html`<td>${s.diag.describe(r.last)}</td>` : nothing}</tr>`)}</tbody></table></div>`;
  }

  /** Fortlaufend: nur die sichtbaren Zeilen zeichnen (virtuelle Liste über dem Ringpuffer) */
  private rolling() {
    const s = this.session, r = s.rolling, zeit = this.m!.trace.zeit, start = s.start ?? 0, dbc = !s.dbc.empty, co = s.canopen.active, pr = s.diag.mode !== 'ohne';
    const height = this.list?.clientHeight || 400, first = Math.max(0, Math.floor(this.listTop / ROW_H) - 5), count = Math.ceil(height / ROW_H) + 10;
    const rows = r.slice(first, count);
    return html`<div class="ca-rolling" @scroll=${(e: Event) => {
        const el = e.target as HTMLElement;
        this.follow = el.scrollTop + el.clientHeight >= el.scrollHeight - ROW_H;
        this.listTop = el.scrollTop;
      }}>
      <div style=${`height:${r.length * ROW_H + ROW_H}px;position:relative`}>
        <table class="log-table ca-table" style=${`position:absolute;top:${first * ROW_H}px;left:0;right:0`}>
          <thead><tr><th>Nr.</th><th>Zeit</th><th>Kanal</th><th></th><th>Kennung</th>${dbc ? html`<th>Name</th>` : nothing}<th>Länge</th><th>Daten</th>${dbc ? html`<th>Bedeutung</th>` : nothing}${co ? html`<th>CANopen</th>` : nothing}${pr ? html`<th>${PROTOCOL_LABEL[s.diag.mode]}</th>` : nothing}</tr></thead>
          <tbody>${rows.map(({ f, prevT, index }) => html`<tr class=${f.tx ? 'can-tx' : ''} style=${`height:${ROW_H}px`}>
            <td>${index + 1}</td><td>${timeText(zeit, f.t, start, prevT)}</td><td>${f.ch}</td><td>${f.tx ? '↑' : '↓'}</td><td class="can-data">${idText(f)}</td>
            ${dbc ? html`<td>${s.dbc.name(f)}</td>` : nothing}<td>${f.data.length}</td><td class="can-data">${dataText(f)}</td>
            ${dbc ? html`<td>${s.dbc.meaning(f)}</td>` : nothing}${co ? html`<td>${s.canopen.describe(f)}</td>` : nothing}${pr ? html`<td>${s.diag.describe(f)}</td>` : nothing}</tr>`)}</tbody>
        </table>
      </div></div>`;
  }

  render() {
    void this.tick;
    const m = this.m;
    if (!m) return html`<div class="ca-empty">Keine CAN-Messung offen. Start ▸ Neu ▸ CAN-Messung, oder eine *.mpcan.json im Projekt-Explorer doppelklicken.</div>`;
    return html`<section class="ca">
      <div class="ca-channels"><table class="log-table">
        <thead><tr><th>Kanal</th><th>Adapter</th><th>Bitrate</th><th>CAN FD</th><th colspan="2">Rechte</th><th>DBC</th><th>Zustand</th><th></th></tr></thead>
        <tbody>${m.kanaele.map(c => this.channelRow(c))}</tbody></table>
        ${this.autostartRow(m)}</div>
      ${this.session.view === 'senden' ? html`<tx-view .session=${this.session} .edit=${(c: (m: Measurement) => void) => this.edit(c)}></tx-view>`
        : this.session.view === 'signale' ? html`<signals-view .session=${this.session} .onDock=${() => { this.tick++; }} .edit=${(c: (m: Measurement) => void) => this.edit(c)}></signals-view>`
        : this.session.view === 'canopen' ? html`<canopen-view @co-select=${() => { this.tick++; }} .session=${this.session} .edit=${(c: (m: Measurement) => void) => this.edit(c)}></canopen-view>`
        : this.session.view === 'obd' ? html`<obd-view .session=${this.session} .edit=${(c: (m: Measurement) => void) => this.edit(c)}></obd-view>`
        : this.session.view === 'isobus' ? html`<isobus-view @ib-select=${() => { this.tick++; }} .session=${this.session} .edit=${(c: (m: Measurement) => void) => this.edit(c)}></isobus-view>` : this.traceView(m)}
    </section>`;
  }

  private autostartRow(m: Measurement) {
    const files = project.files.filter(f => kindOf(f) === 'script'), now = m.autostart ?? '';
    if (!files.length && !now) return nothing;
    return html`<label class="ca-autostart">Skript beim Start <select title="C#-Skript, das mit „Start“ losläuft und Can, CanOpen, Obd, Uds oder Isobus benutzt"
      @change=${(e: Event) => void this.edit(x => { const v = (e.target as HTMLSelectElement).value; if (v) x.autostart = v; else delete x.autostart; })}>
      <option value="" ?selected=${!now}>keins</option>${[...new Set([...files, ...(now ? [now] : [])])].map(f => html`<option value=${f} ?selected=${f === now}>${f}${files.includes(f) ? '' : ' (fehlt)'}</option>`)}</select></label>`;
  }

  /** Aus mehreren CAN-Botschaften zusammengesetzte Botschaften, neueste oben */
  private longMessages() {
    const s = this.session, zeit = this.m!.trace.zeit === 'absolut' ? 'absolut' : 'relativ';
    if (s.diag.mode === 'ohne') return nothing;
    const hex = (d: Uint8Array) => [...d].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    const ascii = (d: Uint8Array) => [...d].map(b => b >= 32 && b < 127 ? String.fromCharCode(b) : '·').join('');
    return html`<div class="ca-long"><b>Zusammengesetzte Botschaften</b> <span class="can-count">${s.diag.long.length || 'noch keine'}</span>
      ${s.diag.long.length ? html`<table class="log-table ca-table"><thead><tr><th>Zeit</th><th>Kanal</th><th></th><th>Von</th><th>Inhalt</th><th>Länge</th><th>Daten</th><th>Text</th></tr></thead>
      <tbody>${s.diag.long.slice(-50).reverse().map(l => html`<tr class=${l.tx ? 'can-tx' : ''}><td>${timeText(zeit, l.t, s.start ?? 0)}</td><td>${l.ch}</td><td>${l.tx ? '↑' : '↓'}</td><td class="can-data">${l.from}</td><td>${l.title}</td><td>${l.data.length}</td><td class="can-data">${hex(l.data)}</td><td class="can-data">${ascii(l.data)}</td></tr>`)}</tbody></table>` : nothing}</div>`;
  }

  private traceView(m: Measurement) {
    const f = m.filter;
    return html`
      <div class="can-bar ca-filter">
        <label>Filter <input class="ca-filter-text" .value=${f.text} placeholder="z. B. 100-1FF, 18DA00F1/1FFF00FF, Motor, !7DF"
          title="Kennung (hex), Bereich, Kennung/Maske oder Name aus der DBC; mehrere mit Komma; ! davor schließt aus; = davor erzwingt einen Namen"
          @change=${(e: Event) => void this.edit(x => { x.filter.text = (e.target as HTMLInputElement).value; })}></label>
        <select title="Kanal" @change=${(e: Event) => void this.edit(x => { x.filter.kanal = (e.target as HTMLSelectElement).value; })}>
          <option value="" ?selected=${!f.kanal}>alle Kanäle</option>${m.kanaele.map(c => html`<option ?selected=${f.kanal === c.name}>${c.name}</option>`)}</select>
        <select title="Richtung" @change=${(e: Event) => void this.edit(x => { x.filter.richtung = (e.target as HTMLSelectElement).value as 'alle'; })}>
          <option value="alle" ?selected=${f.richtung === 'alle'}>↑↓ alle</option><option value="rx" ?selected=${f.richtung === 'rx'}>↓ empfangen</option><option value="tx" ?selected=${f.richtung === 'tx'}>↑ gesendet</option></select>
        ${this.session.filterError ? html`<span class="ca-error">${this.session.filterError}</span>` : nothing}
        <span class="can-count">${this.session.hub.ring.size} im Puffer</span>
      </div>
      <div class="ca-trace">${m.trace.modus === 'fortlaufend' ? this.rolling() : this.aggregated()}</div>
      ${this.longMessages()}
      <div class="can-bar ca-send">
        <select title="Kanal zum Senden" @change=${(e: Event) => { this.sendCh = (e.target as HTMLSelectElement).value; }}>
          ${m.kanaele.map((c, i) => html`<option value=${c.name} ?selected=${this.sendCh ? this.sendCh === c.name : i === 0}>${c.name}</option>`)}</select>
        <input class="can-send" .value=${this.sendText} title="Botschaft wie candump: Kennung#Daten, 29 Bit mit 8 Ziffern, 123#R, CAN FD 123##1Daten"
          @input=${(e: Event) => { this.sendText = (e.target as HTMLInputElement).value; }} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') void this.send(); }}>
        <button class="ui-btn" @click=${() => void this.send()}>Senden</button>
      </div>`;
  }
}
