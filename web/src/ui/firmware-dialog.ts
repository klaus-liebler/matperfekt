// Dialog „Firmware installieren“: MatPerfekt-Firmware aus der App auf einen ESP32-S3 flashen (wie in Thonny), über
// Web Serial und den ROM-Bootloader (hw/esp-flasher.ts). Ist schon MatPerfekt-Firmware drauf, schaltet die App das Gerät
// selbst in den Bootloader; sonst führt der Dialog durch BOOT/RESET. Danach verbindet er wieder über WebUSB.
// Wird erst beim Öffnen geladen (import() in monitor-app.ts).
import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { EspLoader, firmwareState, loadFirmware, serialTransport, webSerial, type FirmwareManifest } from '../hw/esp-flasher';
import { FIRMWARE, FIRMWARE_MANIFEST } from '../hw/firmware-dir';

/** Die Seite des Gerätemonitors, die der Dialog braucht */
export interface DeviceSide {
  connected: boolean;
  firmware?: string;
  /** Gerät über WebUSB in den Bootloader schalten */
  bootloader(): Promise<void>;
  /** Nach dem Flashen ohne Auswahl wieder verbinden (schon freigegebenes Gerät); false: keins gefunden */
  reconnect(): Promise<boolean>;
}

/** USB-Kennungen in der Auswahl: ESP32-S3 (USB-Serial/JTAG) und übliche USB-UART-Wandler der DevKits */
const FILTERS = [{ usbVendorId: 0x303a }, { usbVendorId: 0x1a86 }, { usbVendorId: 0x10c4 }, { usbVendorId: 0x0403 }];
const STATE_TEXT = { missing: 'ältere MatPerfekt-Firmware ohne Fassung', older: 'älter als die mitgelieferte', newer: 'neuer als die mitgelieferte', other: 'andere Fassung', same: 'aktuell' };

@customElement('firmware-dialog')
export class FirmwareDialog extends LitElement {
  @state() private step: 'start' | 'flashing' | 'done' | 'error' = 'start';
  @state() private progress = 0;
  @state() private what = '';
  @state() private message = '';
  @state() private lines: string[] = [];
  device?: DeviceSide;
  manifestUrl = FIRMWARE_MANIFEST;
  shipped = FIRMWARE;

  protected createRenderRoot() { return this; }
  private get dialog() { return this.querySelector('dialog')!; }
  protected firstUpdated() { this.dialog.showModal(); }
  private close() { if (this.step === 'flashing') return; this.dialog.close(); this.remove(); }
  private log(s: string) { this.lines = [...this.lines, s]; }

  /** Port wählen (Klick des Nutzers), flashen, neu starten, wieder verbinden */
  private async flash() {
    const serial = webSerial();
    if (!serial) { this.fail('Dieser Browser kann kein Web Serial. Bitte Chrome oder Edge verwenden.'); return; }
    try {
      if (this.device?.connected && this.device.firmware) { this.log('Gerät wechselt in den Bootloader …'); await this.device.bootloader(); await new Promise(r => setTimeout(r, 1500)); }
      const port = await serial.requestPort({ filters: FILTERS });
      this.step = 'flashing'; this.progress = 0; this.what = 'Verbinden';
      const { manifest, parts } = await loadFirmware(this.manifestUrl);
      const io = await serialTransport(port);
      try {
        const esp = new EspLoader(io, s => this.log(s));
        const chip = await esp.connect();
        this.log(`Gefunden: ${chip}`);
        await esp.flash(parts, (f, what) => { this.progress = f; this.what = what; });
        this.log('Geprüft (MD5). Neustart …');
        await esp.reboot();
      } finally { await io.close(); }
      this.message = await this.reconnect(manifest);
      this.step = 'done';
    } catch (e) {
      // Abbruch der Portauswahl ist kein Fehler
      if ((e as Error).name === 'NotFoundError') { this.step = 'start'; return; }
      // Nach dem Wechsel in den Bootloader ist die Klick-Berechtigung manchmal schon abgelaufen
      if ((e as Error).name === 'SecurityError') { this.step = 'start'; this.log('Das Gerät ist jetzt im Bootloader. Bitte noch einmal „Installieren“ klicken.'); return; }
      this.fail((e as Error).message);
    }
  }

  private async reconnect(m: FirmwareManifest) {
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 700));
      if (await this.device?.reconnect()) return `Firmware ${m.firmware} installiert, Gerät ist wieder verbunden.`;
    }
    return `Firmware ${m.firmware} installiert. Jetzt über „Verbinden“ das Gerät wählen (Eintrag „MatPerfekt ESP32-S3“).`;
  }

  private fail(msg: string) { this.message = msg; this.step = 'error'; }

  private renderStart() {
    const state = this.device?.connected ? firmwareState(this.device.firmware, this.shipped) : undefined;
    return html`
      <p>Mitgeliefert: MatPerfekt-Firmware <b>${this.shipped || '–'}</b> für den ESP32-S3.</p>
      ${state ? html`<p>Auf dem verbundenen Gerät: <b>${this.device!.firmware || '?'}</b> (${STATE_TEXT[state]}).
        ${this.device!.firmware ? 'Das Gerät wechselt selbst in den Bootloader.' : html`Bitte das Board in den Download-Modus bringen (siehe unten).`}</p>` : nothing}
      ${!this.device?.connected || !this.device.firmware ? html`<ol class="fw-steps">
        <li>Board an der <b>nativen USB-Buchse</b> anstecken („USB“/„OTG“). Bei Boards mit Wandler geht auch „COM“/„UART“.</li>
        <li>Download-Modus: <b>BOOT</b> gedrückt halten, <b>RESET</b> kurz drücken, BOOT loslassen.</li>
        <li>„Installieren“ und in der Auswahl die serielle Schnittstelle wählen (z. B. „USB JTAG/serial debug unit“).</li>
      </ol>` : nothing}
      <div class="fw-buttons"><button class="primary" ?disabled=${!this.shipped} @click=${() => this.flash()}>Installieren</button>
        <button @click=${() => this.close()}>Abbrechen</button></div>`;
  }

  render() {
    return html`<dialog class="fw-dialog" @cancel=${(e: Event) => { e.preventDefault(); this.close(); }}>
      <h3>Firmware installieren</h3>
      ${this.step === 'start' ? this.renderStart() : nothing}
      ${this.step === 'flashing' ? html`<p>${this.what} …</p><progress max="1" .value=${this.progress}></progress>
        <p class="hint">Nicht abziehen, bis „installiert“ erscheint.</p>` : nothing}
      ${this.step === 'done' ? html`<p class="ok">${this.message}</p>` : nothing}
      ${this.step === 'error' ? html`<p class="bad">${this.message}</p>` : nothing}
      ${this.lines.length ? html`<pre class="fw-log">${this.lines.join('\n')}</pre>` : nothing}
      ${this.step === 'done' || this.step === 'error' ? html`<div class="fw-buttons">
        ${this.step === 'error' ? html`<button @click=${() => { this.step = 'start'; this.lines = []; }}>Noch einmal</button>` : nothing}
        <button class="primary" @click=${() => this.close()}>Schließen</button></div>` : nothing}
    </dialog>`;
  }
}

/** Dialog öffnen */
export function openFirmwareDialog(device?: DeviceSide) {
  const d = new FirmwareDialog();
  d.device = device;
  document.body.append(d);
  return d;
}
