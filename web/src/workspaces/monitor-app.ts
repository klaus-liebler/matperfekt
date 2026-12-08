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

  protected createRenderRoot() { return this; }

  protected firstUpdated() {
    this.monitor = new Monitor(this.canvas, this.panel, (s, level = 'info') => log('Hardware', s, level), () => this.visible);
    device = this.monitor;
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
  async installFirmware(board?: BoardId) {
    const m = this.monitor;
    const { openFirmwareDialog } = await import('../ui/firmware-dialog');
    openFirmwareDialog(m && {
      get connected() { return m.connected; }, get firmware() { return m.firmware; },
      get board() { return m.board?.id; }, get transport() { return m.transport; },
      bootloader: () => m.bootloader(), reconnect: t => m.connect(true, t), disconnect: () => m.disconnect(),
    }, board);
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
      { id: 'doc', label: 'Gerät', groups: [
        { label: 'Verbindung', commands: [
          { id: 'connect', label: 'USB-Gerät verbinden', icon: 'device', disabled: on, title: 'ESP32-S3 oder STM32G431 über WebUSB verbinden (Chrome/Edge)', run: () => this.connect('usb') },
          { id: 'connect-serial', label: 'Arduino verbinden', icon: 'device', disabled: on, title: 'Arduino Mega 2560 mit MatPerfekt-Firmware über Web Serial verbinden (Chrome/Edge)', run: () => this.connect('serial') },
          { id: 'disconnect', label: 'Trennen', icon: 'stop', disabled: !on, run: () => this.disconnect() },
        ] },
        { label: 'Firmware', commands: [
          { id: 'firmware', label: 'Firmware installieren', icon: 'download-run', title: 'MatPerfekt-Firmware auf einen ESP32-S3, Arduino Mega 2560 (Web Serial) oder STM32G431 (WebUSB) flashen (Chrome/Edge), auch zum Aktualisieren', run: () => void this.installFirmware() },
        ] },
      ] },
    ]);
  }

  render() {
    void this.tick;
    return html`<div class="mon-live"><canvas id="live"></canvas></div><aside class="mon-params"></aside>`;
  }
}
