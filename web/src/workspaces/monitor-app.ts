// Arbeitsbereich "Monitor & Tune": Live-Signale eines Geräts über WebUSB, Parameter im Betrieb verstellen.
import { LitElement, html } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import type { ConnectionState } from '@klaus-liebler/ui-shell/shell/app-shell.ts';
import { Monitor } from '../ui/monitor';
import { log } from '../log';

const listeners = new Set<() => void>();
let connState: ConnectionState = 'closed';
/** Für die Verbindungsanzeige in der Titelleiste. */
export const deviceConnection = {
  state: () => connState,
  onChange: (cb: () => void) => { listeners.add(cb); },
  title: 'WebUSB-Verbindung zum Gerät (Monitor & Tune)',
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
    this.monitor.onChange = () => {
      connState = this.monitor!.connected ? 'open' : 'closed';
      listeners.forEach(l => l());
      this.tick++;
    };
  }

  // Verlustzähler in der Statusleiste einmal pro Sekunde auffrischen
  onShow() { this.visible = true; this.timer = window.setInterval(() => this.tick++, 1000); }
  onHide() { this.visible = false; clearInterval(this.timer); }

  protected willUpdate() {
    const m = this.monitor;
    const on = !!m?.connected;
    setAppStatus(this, {
      text: on ? `Verbunden: ${m!.deviceName ?? 'Gerät'}` : 'Kein Gerät verbunden',
      kind: on ? 'ok' : 'idle',
      extra: on ? html`<span class="sb-chip">${m!.rateHz.toFixed(0)} Hz</span>${m!.lost ? html`<span class="sb-warn">${m!.lost} Rahmen verloren</span>` : ''}` : null,
    });
    setAppRibbon(this, [
      { id: 'hw', label: 'Gerät', groups: [
        { label: 'Verbindung', commands: [
          { id: 'connect', label: 'Verbinden', icon: 'device', disabled: on, title: 'ESP32-S3 über WebUSB verbinden (Chrome/Edge)', run: () => void m?.connect() },
          { id: 'disconnect', label: 'Trennen', icon: 'stop', disabled: !on, run: () => void m?.disconnect() },
        ] },
      ] },
    ]);
  }

  render() {
    void this.tick;
    return html`<div class="mon-live"><canvas id="live"></canvas></div><aside class="mon-params"></aside>`;
  }
}
