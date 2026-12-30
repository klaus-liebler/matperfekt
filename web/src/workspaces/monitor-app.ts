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
import { canAdapter, FD_DATA_BITRATES, setCanAdapter, SLCAN_BITRATES, type CanAdapter } from '../hw/can';
import { hub } from '../hw/can-hub';
import { serialApi } from '../hw/webserial';
import { withIcon } from './ribbon-icons';
import { C2Device, C2_NONE_HINT } from '../hw/alientek-c2';
import { powerMeter } from '../hw/power-meter';
import { Ppk2Device } from '../hw/ppk2';
import { profiler } from '../hw/power-profiler';
import './power-view';
import './ppk2-view';
import { analyzer } from '../logic/analyzer';
import './logic-view';
import { oscilloscope } from '../osc/oscilloscope';
import './osc-view';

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
  get title() { return this.name ? `Über ${connectedDevice()?.transport === 'serial' ? 'Web Serial' : 'WebUSB'} verbunden mit ${this.name}. Klick öffnet den Gerätemonitor.` : 'Kein Gerät verbunden. Klick verbindet ein Gerät (ESP32-S3, STM32G431 und Factory in a Box über WebUSB, Arduino über Web Serial).'; },
};

@customElement('monitor-app')
export class MonitorApp extends LitElement implements WorkspaceApp {
  @state() private tick = 0;
  @query('#live') private canvas!: HTMLCanvasElement;
  @query('.mon-params') private panel!: HTMLElement;
  private monitor?: Monitor;
  private visible = false;
  private timer = 0;
  /** CAN-Adapter als erster Kanal des CAN-Hubs (hw/can-hub.ts); Trace, Senden und Mitschnitt in der App „CAN-Analyse“ */
  private bitrate = Number(localStorage.getItem('mp.can.bitrate')) || 500000;
  private listenOnly = false;
  /** Ansicht eines Leistungsmessers; bleibt nach dem Trennen stehen, damit die Messung noch gespeichert werden kann */
  @state() private power?: 'c2' | 'ppk2' | 'logic' | 'osc';
  /** Datenbitrate für CAN FD, 0: klassisches CAN */
  private dataBitrate = Number(localStorage.getItem('mp.can.dbitrate')) || 0;

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    this.monitor = new Monitor(this.canvas, this.panel, (s, level = 'info') => log('Hardware', s, level), () => this.visible);
    device = this.monitor;
    powerMeter.onLog = (s, level = 'info') => log('Leistungsmesser', s, level);
    powerMeter.onChange(() => this.tick++);
    profiler.onLog = (s, level = 'info') => log('Power Profiler', s, level);
    profiler.onChange(() => this.tick++);
    analyzer.onLog = (s, level = 'info') => log('Logikanalysator', s, level);
    oscilloscope.onLog = (s, level = 'info') => log('Oszilloskop', s, level);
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
      await hub.start('', { bitrate: this.bitrate, listenOnly: this.listenOnly, dataBitrate: this.dataBitrate });
      log('CAN', `${a.name} verbunden, ${this.bitrate / 1000} kbit/s${this.dataBitrate ? `, CAN FD ${this.dataBitrate / 1e6} Mbit/s` : ''}${this.listenOnly ? ', nur mithören' : ''}`);
    } catch (e) {
      if ((e as Error).name !== 'NotFoundError') log('CAN', (e as Error).message, 'error'); // NotFoundError: Auswahl abgebrochen
    }
    this.canChanged();
  }
  /** Ansicht öffnen und den ALIENTEK C2 verbinden. Aus dem Klick-Handler aufrufen. */
  async openPower() {
    this.power = 'c2';
    if (powerMeter.connected) return;
    if (!C2Device.supported()) { log('Leistungsmesser', 'Dieser Browser kann kein WebUSB (Chrome oder Edge nehmen)', 'error'); return; }
    try {
      await powerMeter.connect(await C2Device.request());
      log('Leistungsmesser', 'ALIENTEK C2 verbunden');
    } catch (e) {
      if ((e as Error).name === 'NotFoundError') log('Leistungsmesser', C2_NONE_HINT); // Auswahl abgebrochen
      else log('Leistungsmesser', (e as Error).message, 'error');
    }
  }
  private async closePower() { await powerMeter.disconnect(); this.power = this.others(); }
  /** Ansicht eines anderen Messgeräts, das noch verbunden ist */
  private others() { return powerMeter.connected ? 'c2' : profiler.connected ? 'ppk2' : analyzer.source ? 'logic' : oscilloscope.source ? 'osc' : undefined; }
  /** Ansicht des Logikanalysators; verbunden wird dort (Gerät, Demo oder Datei) */
  openLogic() { this.power = 'logic'; }
  /** Ansicht des Oszilloskops (bisher nur nachgebildetes Signal) */
  openScope() { this.power = 'osc'; }
  private async closeScope() { await oscilloscope.disconnect(); this.power = this.others(); }
  private async closeLogic() { await analyzer.disconnect(); this.power = this.others(); }
  /** Ansicht öffnen und das PPK2 verbinden. Aus dem Klick-Handler aufrufen. */
  async openProfiler() {
    this.power = 'ppk2';
    if (profiler.connected) return;
    if (!Ppk2Device.supported()) { log('Power Profiler', 'Dieser Browser kann kein Web Serial (Chrome oder Edge nehmen)', 'error'); return; }
    try {
      await profiler.connect(await Ppk2Device.request());
      log('Power Profiler', 'PPK2 verbunden, Ausgang aus');
    } catch (e) {
      if ((e as Error).name === 'NotFoundError') log('Power Profiler', 'Kein PPK2 ausgewählt. Fehlt es in der Liste: Schalter am PPK2 einschalten und USB-Kabel an die Datenbuchse stecken.');
      else log('Power Profiler', (e as Error).message, 'error');
    }
  }
  private async closeProfiler() { await profiler.disconnect(); this.power = this.others(); }

  async disconnectCan() { await canAdapter()?.close(); setCanAdapter(undefined); this.canChanged(); }
  private canChanged() { this.tick++; }
  private async restartCan() {
    localStorage.setItem('mp.can.bitrate', String(this.bitrate));
    localStorage.setItem('mp.can.dbitrate', String(this.dataBitrate));
    try { if (canAdapter()) await hub.start('', { bitrate: this.bitrate, listenOnly: this.listenOnly, dataBitrate: this.dataBitrate }); } catch (e) { log('CAN', (e as Error).message, 'error'); }
    this.tick++;
  }
  private canView() {
    const a = canAdapter();
    if (!a) return '';
    return html`<section class="can-trace">
      <div class="can-bar">
        <b>${a.name}</b> (Kanal can0)
        <select title="Bitrate" @change=${(e: Event) => { this.bitrate = +(e.target as HTMLSelectElement).value; void this.restartCan(); }}>
          ${SLCAN_BITRATES.map(b => html`<option value=${b} ?selected=${b === this.bitrate}>${b / 1000} kbit/s</option>`)}
        </select>
        <select title="CAN FD: Datenbitrate (nur slcan, z. B. WeAct USB2CANFD, CANable 2.0)" @change=${(e: Event) => { this.dataBitrate = +(e.target as HTMLSelectElement).value; void this.restartCan(); }}>
          <option value="0" ?selected=${!this.dataBitrate}>klassisch</option>
          ${FD_DATA_BITRATES.map(b => html`<option value=${b} ?selected=${b === this.dataBitrate}>FD ${b / 1e6} Mbit/s</option>`)}
        </select>
        <label title="Keine Bestätigung (ACK) senden: am fremden Bus sicher mithören"><input type="checkbox" .checked=${this.listenOnly}
          @change=${(e: Event) => { this.listenOnly = (e.target as HTMLInputElement).checked; void this.restartCan(); }}> nur mithören</label>
        <span class="can-count">Trace, Senden und Mitschnitt: Apps ▸ CAN-Analyse (Kanal can0 in der CAN-Messung)</span>
      </div>
    </section>`;
  }

  protected willUpdate() {
    const m = this.monitor;
    const on = !!m?.connected;
    // Ohne Board gehört der ganze Platz dem Leistungsmesser
    this.classList.toggle('mon-power-only', !!this.power && !on);
    setAppStatus(this, {
      text: on ? `Verbunden: ${m!.deviceName ?? 'Gerät'}` : powerMeter.connected ? `Verbunden: ${powerMeter.name}` : profiler.connected ? 'Verbunden: PPK2' : 'Kein Gerät verbunden',
      kind: on || powerMeter.connected || profiler.connected ? 'ok' : 'idle',
      extra: on ? html`<span class="sb-chip">${m!.rateHz.toFixed(0)} Hz</span>${m!.lost ? html`<span class="sb-warn">${m!.lost} Rahmen verloren</span>` : ''}` : null,
    });
    setAppRibbon(this, [
      // geht im Reiter „Hardware“ auf (studio-app.ts hardwareTab): neben der Gruppe „Gerät“ steht dort „CAN“
      { id: 'device-hw', label: 'Hardware', groups: [
        { label: 'CAN', commands: [
          { id: 'can-gs', label: 'CANable (candleLight)', icon: 'can', disabled: !!canAdapter(), title: 'CAN-Adapter mit candleLight-Firmware (gs_usb) über WebUSB verbinden: CANable 1.0/2.0 (Chrome/Edge)', run: () => void this.connectCan('gs_usb') },
          { id: 'can-slcan', label: 'CANable (slcan)', icon: 'can', size: 'small', disabled: !!canAdapter(), title: 'CAN-Adapter mit slcan-Firmware über Web Serial verbinden: CANable, WeAct USB2CANFD (auch CAN FD) (Chrome/Edge)', run: () => void this.connectCan('slcan') },
          withIcon({ id: 'can-off', label: 'CAN trennen', icon: 'stop', size: 'small', disabled: !canAdapter(), title: 'CAN-Adapter freigeben', run: () => void this.disconnectCan() }),
        ] },
        { label: 'Leistungsmesser', commands: [
          { id: 'c2', label: 'ALIENTEK C2', icon: 'watch', title: 'USB-Leistungsmesser ALIENTEK C2 / C2 Pro über WebUSB verbinden (Chrome/Edge): Spannung, Strom, Leistung, Energie', run: () => void this.openPower() },
          withIcon({ id: 'c2-off', label: 'C2 trennen', icon: 'stop', size: 'small', disabled: !powerMeter.connected, title: 'C2 freigeben; die Messung bleibt stehen', run: () => void powerMeter.disconnect() }),
          { id: 'ppk2', label: 'Nordic PPK2', icon: 'watch', title: 'Power Profiler Kit II über Web Serial verbinden (Chrome/Edge): Strom mit 100 000 Werten/s, Energie je Ereignis an D0…D7', run: () => void this.openProfiler() },
          withIcon({ id: 'ppk2-off', label: 'PPK2 trennen', icon: 'stop', size: 'small', disabled: !profiler.connected, title: 'Ausgang aus, PPK2 freigeben; die Messung bleibt stehen', run: () => void profiler.disconnect() }),
        ] },
        { label: 'Logik', commands: [
          { id: 'logic', label: 'Logikanalysator', icon: 'watch', title: 'Saleae-Nachbau (FX2LP) über WebUSB (Chrome/Edge): 8 Kanäle bis 24 MHz, Trigger, Protokoll-Decoder', run: () => this.openLogic() },
        ] },
        { label: 'Oszilloskop', commands: [
          { id: 'osc', label: 'Oszilloskop', icon: 'watch', title: 'Zwei Kanäle mit Trigger, Messwerten und 3D-Spektrum; bisher nur nachgebildete Signale', run: () => this.openScope() },
        ] },
      ] },
    ]);
  }

  render() {
    void this.tick;
    return html`<div class="mon-live"><canvas id="live"></canvas></div><aside class="mon-params"></aside>${this.canView()}${this.power === 'c2' ? html`<power-view .close=${() => void this.closePower()}></power-view>` : this.power === 'ppk2' ? html`<ppk2-view .close=${() => void this.closeProfiler()}></ppk2-view>` : this.power === 'logic' ? html`<logic-view .close=${() => void this.closeLogic()}></logic-view>` : this.power === 'osc' ? html`<osc-view .close=${() => void this.closeScope()}></osc-view>` : ''}`;
  }
}
