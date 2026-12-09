// Monitor & Tune (Tab "Gerät"): Live-Signale eines Geräts über WebUSB, Parameter im Betrieb verstellen.
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import type { ConnectionState } from '@klaus-liebler/ui-shell/shell/app-shell.ts';
import { Monitor } from '../ui/monitor';
import type { Transport } from '../hw/link';
import type { BoardId } from '../engine/boards';
import { log } from '../log';
import { project } from '../project/project';
import { canAdapter, FD_DATA_BITRATES, onCanFrame, setCanAdapter, SLCAN_BITRATES, type CanAdapter } from '../hw/can';
import { CanTrace, parseFrameText } from '../ui/can-trace';
import { serialApi } from '../hw/webserial';
import { withIcon } from './ribbon-icons';

const listeners = new Set<() => void>();
let connState: ConnectionState = 'closed';
let device: Monitor | undefined;
/** Das verbundene Gerät für Modelle in Echtzeit. */
export const connectedDevice = () => (device?.connected ? device : undefined);
/**
 * Verbundenes Gerät oder jetzt verbinden: ein schon freigegebenes Gerät ohne Dialog, sonst die Geräteauswahl des Browsers.
 * transport: Weg des Boards, für das das Modell eingestellt ist (usb: ESP32-S3, STM32G431; serial: Arduino Mega).
 * Aus dem Klick-Handler aufrufen (die Auswahl braucht die Geste des Klicks). undefined: abgebrochen oder kein Gerät.
 */
export async function ensureDevice(transport: Transport = Monitor.lastTransport()): Promise<Monitor | undefined> {
  if (!device || device.connected) return connectedDevice();
  if (!(await device.connect(true, transport)) && !(await device.connect(false, transport))) return undefined;
  return connectedDevice();
}
/** Für die Verbindungsanzeige in der Statusleiste. */
export const deviceConnection = {
  state: () => connState,
  onChange: (cb: () => void) => { listeners.add(cb); },
  get name() { return connectedDevice()?.deviceName; },
  get title() { return this.name ? `Über ${connectedDevice()?.transport === 'serial' ? 'Web Serial' : 'WebUSB'} verbunden mit ${this.name}. Klick öffnet den Gerätemonitor.` : 'Kein Gerät verbunden. Klick verbindet ein Gerät (ESP32-S3 und STM32G431 über WebUSB, Arduino über Web Serial).'; },
};

@customElement('monitor-app')
export class MonitorApp extends LitElement implements WorkspaceApp {
  @state() private tick = 0;
  @query('#live') private canvas!: HTMLCanvasElement;
  @query('.mon-params') private panel!: HTMLElement;
  private monitor?: Monitor;
  private visible = false;
  private timer = 0;
  /** CAN-Adapter und Trace (hw/can.ts, ui/can-trace.ts); die Echtzeit holt sich den Adapter über canAdapter() */
  readonly trace = new CanTrace();
  private canTimer = 0;
  private bitrate = Number(localStorage.getItem('mp.can.bitrate')) || 500000;
  private listenOnly = false;
  /** Datenbitrate für CAN FD, 0: klassisches CAN */
  private dataBitrate = Number(localStorage.getItem('mp.can.dbitrate')) || 0;
  private sendText = '123#DEADBEEF';

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    onCanFrame(f => this.trace.add(f));
    this.monitor = new Monitor(this.canvas, this.panel, (s, level = 'info') => log('Hardware', s, level), () => this.visible);
    device = this.monitor;
    // Alle Boards gleich: ohne aktuelle Firmware gleich der Dialog „Firmware aktualisieren“ mit dem Flash-Weg des Boards
    this.monitor.onOutdated = reason => void this.installFirmware(this.monitor?.board?.id, reason);
    this.monitor.onChange = () => {
      connState = this.monitor!.connected ? 'open' : 'closed';
      listeners.forEach(l => l());
      this.tick++;
    };
  }

  // Verlustzähler in der Statusleiste einmal pro Sekunde auffrischen
  onShow() { this.visible = true; this.timer = window.setInterval(() => this.tick++, 1000); this.monitor?.visibilityChanged(); }
  onHide() { this.visible = false; clearInterval(this.timer); this.monitor?.visibilityChanged(); }

  /** transport fehlt: der zuletzt benutzte Weg */
  connect(transport?: Transport) { if (this.monitor && !this.monitor.connected) void this.monitor.connect(false, transport); }
  disconnect() { if (this.monitor?.connected) void this.monitor.disconnect(); }
  /** Dialog „Firmware installieren“ (wird erst jetzt geladen) */
  /** board: im Dialog vorgewählt (Zielhardware des Modells) */
  async installFirmware(board?: BoardId, reason = '') {
    const m = this.monitor;
    const { openFirmwareDialog } = await import('../ui/firmware-dialog');
    openFirmwareDialog(m && {
      get connected() { return m.connected; }, get firmware() { return m.firmware; },
      get board() { return m.board?.id; }, get transport() { return m.transport; },
      bootloader: () => m.bootloader(), reconnect: t => m.connect(true, t), disconnect: () => m.disconnect(),
    }, board, reason);
  }

  /** CANable verbinden: candleLight (gs_usb, WebUSB) oder slcan (Web Serial). Aus dem Klick-Handler aufrufen. */
  async connectCan(kind: 'gs_usb' | 'slcan') {
    try {
      let a: CanAdapter;
      if (kind === 'gs_usb') a = await (await import('../hw/gs-usb')).GsUsbAdapter.request();
      else {
        const api = serialApi();
        if (!api) throw new Error('Dieser Browser kann kein Web Serial (Chrome oder Edge nehmen)');
        a = await (await import('../hw/slcan')).SlcanAdapter.request(api);
      }
      await canAdapter()?.close();
      a.onError = m => { log('CAN', m, 'error'); this.canChanged(); };
      setCanAdapter(a);
      await a.start(this.bitrate, this.listenOnly, this.dataBitrate);
      log('CAN', `${a.name} verbunden, ${this.bitrate / 1000} kbit/s${this.dataBitrate ? `, CAN FD ${this.dataBitrate / 1e6} Mbit/s` : ''}${this.listenOnly ? ', nur mithören' : ''}`);
    } catch (e) {
      if ((e as Error).name !== 'NotFoundError') log('CAN', (e as Error).message, 'error'); // NotFoundError: Auswahl abgebrochen
    }
    this.canChanged();
  }
  async disconnectCan() { await canAdapter()?.close(); setCanAdapter(undefined); this.canChanged(); }
  private canChanged() {
    clearInterval(this.canTimer);
    if (canAdapter()) this.canTimer = window.setInterval(() => { if (this.trace.dirty) { this.trace.dirty = false; this.tick++; } }, 250);
    this.tick++;
  }
  private async restartCan() {
    localStorage.setItem('mp.can.bitrate', String(this.bitrate));
    localStorage.setItem('mp.can.dbitrate', String(this.dataBitrate));
    try { await canAdapter()?.start(this.bitrate, this.listenOnly, this.dataBitrate); } catch (e) { log('CAN', (e as Error).message, 'error'); }
    this.tick++;
  }
  private async sendFrame() {
    try {
      const a = canAdapter();
      if (!a) throw new Error('Kein CAN-Adapter verbunden');
      await a.send(parseFrameText(this.sendText));
    }
    catch (e) { log('CAN', (e as Error).message, 'error'); }
  }
  /** DBC aus dem Projekt für die Klartextspalte */
  private async useDbc(path: string) {
    try { const n = this.trace.setDbc(path ? await project.read(path) : '', path); if (path) log('CAN', `${path}: ${n} Botschaften`); }
    catch (e) { log('CAN', (e as Error).message, 'error'); }
    this.tick++;
  }
  /** Mitschnitt als candump-Log ins Projekt (CanLog.Load im Skript) */
  async saveTrace() {
    if (!this.trace.count) { log('CAN', 'Der Mitschnitt ist leer'); return; }
    if (!project.ready) { log('CAN', 'Erst einen Projektordner öffnen, dann speichern', 'error'); return; }
    const name = `can-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`;
    await project.write(name, this.trace.candump());
    log('CAN', `${this.trace.count} Botschaften gespeichert: ${name}. Im Skript: CanLog.Load("${name.replace(/\.log$/, '')}")`);
  }

  private canView() {
    const a = canAdapter(), t = this.trace;
    if (!a && !t.count) return '';
    const dbcs = project.ready ? project.files.filter(f => /\.dbc$/i.test(f)) : [];
    return html`<section class="can-trace">
      <div class="can-bar">
        <b>${a ? a.name : 'CAN: kein Adapter'}</b>
        <select title="Bitrate" @change=${(e: Event) => { this.bitrate = +(e.target as HTMLSelectElement).value; void this.restartCan(); }}>
          ${SLCAN_BITRATES.map(b => html`<option value=${b} ?selected=${b === this.bitrate}>${b / 1000} kbit/s</option>`)}
        </select>
        <select title="CAN FD: Datenbitrate (nur slcan, z. B. WeAct USB2CANFD, CANable 2.0)" @change=${(e: Event) => { this.dataBitrate = +(e.target as HTMLSelectElement).value; void this.restartCan(); }}>
          <option value="0" ?selected=${!this.dataBitrate}>klassisch</option>
          ${FD_DATA_BITRATES.map(b => html`<option value=${b} ?selected=${b === this.dataBitrate}>FD ${b / 1e6} Mbit/s</option>`)}
        </select>
        <label title="Keine Bestätigung (ACK) senden: am fremden Bus sicher mithören"><input type="checkbox" .checked=${this.listenOnly}
          @change=${(e: Event) => { this.listenOnly = (e.target as HTMLInputElement).checked; void this.restartCan(); }}> nur mithören</label>
        <select title="DBC aus dem Projekt: Signale im Klartext" @change=${(e: Event) => void this.useDbc((e.target as HTMLSelectElement).value)}>
          <option value="">ohne DBC</option>${dbcs.map(f => html`<option value=${f} ?selected=${f === t.dbcName}>${f}</option>`)}
        </select>
        <input class="can-send" .value=${this.sendText} title="Botschaft wie candump: Kennung#Daten, CAN FD Kennung##1Daten (bis 64 Byte)" @input=${(e: Event) => { this.sendText = (e.target as HTMLInputElement).value; }}
          @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') void this.sendFrame(); }}>
        <button ?disabled=${!a || this.listenOnly} @click=${() => void this.sendFrame()}>Senden</button>
        <span class="can-count">${t.count} Botschaften</span>
        <button @click=${() => { t.clear(); this.tick++; }}>Leeren</button>
      </div>
      <div class="can-rows"><table class="log-table">
        <thead><tr><th>Kennung</th><th>Anzahl</th><th>Abstand</th><th>Daten</th>${t.dbcName ? html`<th>Bedeutung</th>` : ''}</tr></thead>
        <tbody>${t.rows().map(r => html`<tr class=${r.tx ? 'can-tx' : ''}>
          <td>${CanTrace.text(r.last).split('#')[0]}${r.tx ? ' ↑' : ''}</td><td>${r.count}</td><td>${r.period ? `${r.period.toFixed(1)} ms` : ''}</td>
          <td class="can-data">${CanTrace.data(r.last)}</td>${t.dbcName ? html`<td>${t.meaning(r.last)}</td>` : ''}</tr>`)}</tbody>
      </table></div>
    </section>`;
  }

  protected willUpdate() {
    const m = this.monitor;
    const on = !!m?.connected;
    setAppStatus(this, {
      text: on ? `Verbunden: ${m!.deviceName ?? 'Gerät'}` : 'Kein Gerät verbunden',
      kind: on ? 'ok' : 'idle',
      extra: on ? html`<span class="sb-chip">${m!.rateHz.toFixed(0)} Hz</span>${m!.lost ? html`<span class="sb-warn">${m!.lost} Rahmen verloren</span>` : ''}` : null,
    });
    setAppRibbon(this, [
      // geht im Reiter „Hardware“ auf (studio-app.ts hardwareTab): neben der Gruppe „Gerät“ steht dort „CAN“
      { id: 'device-hw', label: 'Hardware', groups: [
        { label: 'CAN', commands: [
          { id: 'can-gs', label: 'CANable (candleLight)', icon: 'can', disabled: !!canAdapter(), title: 'CAN-Adapter mit candleLight-Firmware (gs_usb) über WebUSB verbinden: CANable 1.0/2.0 (Chrome/Edge)', run: () => void this.connectCan('gs_usb') },
          { id: 'can-slcan', label: 'CANable (slcan)', icon: 'can', size: 'small', disabled: !!canAdapter(), title: 'CAN-Adapter mit slcan-Firmware über Web Serial verbinden: CANable, WeAct USB2CANFD (auch CAN FD) (Chrome/Edge)', run: () => void this.connectCan('slcan') },
          withIcon({ id: 'can-off', label: 'CAN trennen', icon: 'stop', size: 'small', disabled: !canAdapter(), title: 'CAN-Adapter freigeben', run: () => void this.disconnectCan() }),
          { id: 'can-save', label: 'Mitschnitt speichern', icon: 'save', size: 'small', disabled: !this.trace.count, title: 'Alle Botschaften als candump-Log (.log) ins Projekt; im Skript mit CanLog.Load lesen', run: () => void this.saveTrace() },
        ] },
      ] },
    ]);
  }

  render() {
    void this.tick;
    return html`<div class="mon-live"><canvas id="live"></canvas></div><aside class="mon-params"></aside>${this.canView()}`;
  }
}
