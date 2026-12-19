// Dialog „Firmware installieren“: MatPerfekt-Firmware aus der App auf ein Board flashen, über Web Serial.
// ESP32-S3 (wie in Thonny): ROM-Bootloader (hw/esp-flasher.ts). Ist schon MatPerfekt-Firmware drauf, schaltet die App das Gerät
// selbst in den Bootloader; sonst führt der Dialog durch BOOT/RESET. Danach verbindet er wieder über WebUSB.
// Arduino Mega 2560 (wie der Upload der Arduino-IDE): der eingebaute Arduino-Bootloader über dasselbe USB-Kabel (hw/stk500.ts),
// kein Programmer nötig. Danach verbindet er wieder über Web Serial.
// STM32G431 (HSOS MiniG431, WeAct G431 Core): DFU-Bootloader im ROM des Chips über WebUSB (hw/dfuse.ts). Ist schon MatPerfekt-
// Firmware drauf, schaltet die App das Gerät selbst in den Bootloader; das erste Mal per SWD oder BOOT0 (firmware/README.md).
// Wird erst beim Öffnen geladen (import() in monitor-app.ts).
import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { EspLoader, firmwareState, loadFirmware, serialTransport, webSerial, type FirmwareManifest } from '../hw/esp-flasher';
import { FIRMWARE, FIRMWARE_MANIFEST, FIRMWARES } from '../hw/firmware-dir';
import { FCU_FIRMWARE } from '../hw/firmware-check';
import { parseHex, Stk500 } from '../hw/stk500';
import { SERIAL_FILTERS } from '../hw/webserial';
import type { Transport } from '../hw/link';
import { BOARDS, type BoardId } from '../engine/boards';
import { DfuSe, FLASH_BASE, knownDfu, ST_DFU, webUsbDfu } from '../hw/dfuse';

/** Die Seite des Gerätemonitors, die der Dialog braucht */
export interface DeviceSide {
  connected: boolean;
  firmware?: string;
  /** Gerät über WebUSB in den Bootloader schalten */
  bootloader(): Promise<void>;
  /** Nach dem Flashen ohne Auswahl wieder verbinden (schon freigegebenes Gerät); false: keins gefunden */
  reconnect(transport: Transport): Promise<boolean>;
  /** Board und Weg des verbundenen Geräts */
  board?: BoardId;
  transport?: Transport;
  /** Verbindung trennen (der serielle Port gehört dann dem Flasher) */
  disconnect(): Promise<void>;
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
  /** Warum der Dialog aufgeht: Gerät hat nicht die aktuelle Firmware (hw/firmware-check.ts) */
  @state() reason = '';
  @state() board: BoardId = 'esp32s3';
  manifestUrl = FIRMWARE_MANIFEST;
  shipped = FIRMWARE;
  pick(board: BoardId) {
    this.board = board;
    const fw = BOARDS[board].firmware;
    if (fw === 'fcu') { this.manifestUrl = this.shipped = ''; return; }   // Anleitung statt Bild
    this.manifestUrl = fw === 'esp32s3' ? FIRMWARE_MANIFEST : FIRMWARES[fw].manifest;
    this.shipped = fw === 'esp32s3' ? FIRMWARE : FIRMWARES[fw].firmware;
  }

  protected createRenderRoot() { return this; }
  private get dialog() { return this.querySelector('dialog')!; }
  protected firstUpdated() { this.dialog.showModal(); }
  private close() { if (this.step === 'flashing') return; this.dialog.close(); this.remove(); }
  private log(s: string) { this.lines = [...this.lines, s]; }

  /** Port wählen (Klick des Nutzers), flashen, neu starten, wieder verbinden */
  private async flash() {
    if (BOARDS[this.board].flasher === 'dfu') { await this.flashDfu(); return; }
    const serial = webSerial();
    if (!serial) { this.fail('Dieser Browser kann kein Web Serial. Bitte Chrome oder Edge verwenden.'); return; }
    if (this.board === 'mega2560') { await this.flashMega(serial); return; }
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

  /** Arduino Mega: über den eingebauten Arduino-Bootloader, wie der Upload der Arduino-IDE */
  private async flashMega(serial: NonNullable<ReturnType<typeof webSerial>>) {
    try {
      const port = await serial.requestPort({ filters: SERIAL_FILTERS });
      if (this.device?.connected && this.device.transport === 'serial') await this.device.disconnect();   // der Port wird gebraucht
      this.step = 'flashing'; this.progress = 0; this.what = 'Verbinden';
      const { manifest, parts } = await loadFirmware(this.manifestUrl);
      const image = parseHex(new TextDecoder().decode(parts[0].data));
      const io = await serialTransport(port);
      try {
        const stk = new Stk500(io, s => this.log(s));
        await stk.connect();
        await stk.flash(image, (f, what) => { this.progress = f; this.what = what; });
        await stk.leave();
        this.log('Firmware startet …');
      } finally { await io.close(); }
      this.message = await this.reconnect(manifest, 'serial');
      this.step = 'done';
    } catch (e) {
      if ((e as Error).name === 'NotFoundError') { this.step = 'start'; return; }
      this.fail((e as Error).message);
    }
  }

  /**
   * STM32G431: ROM-Bootloader (DFU, 0483:DF11) über WebUSB. Läuft MatPerfekt-Firmware, schickt die App sie in den Bootloader;
   * ein schon freigegebener Bootloader wird ohne Auswahl genommen, sonst wählt der Nutzer ihn aus („STM32 BOOTLOADER“).
   */
  private async flashDfu() {
    if (!('usb' in navigator)) { this.fail('Dieser Browser kann kein WebUSB. Bitte Chrome oder Edge verwenden.'); return; }
    try {
      let dev = await knownDfu();
      if (!dev && this.device?.connected && this.device.firmware && this.device.transport === 'usb') {
        this.log('Gerät wechselt in den Bootloader …');
        await this.device.bootloader();
        await new Promise(r => setTimeout(r, 1500));
        dev = await knownDfu();
      }
      dev ??= await navigator.usb.requestDevice({ filters: [ST_DFU] });
      this.step = 'flashing'; this.progress = 0; this.what = 'Verbinden';
      const { manifest, parts } = await loadFirmware(this.manifestUrl, this.board);
      if (parts.length !== 1 || parts[0].offset !== FLASH_BASE) throw new Error(`Mitgelieferte Firmware passt nicht zu ${BOARDS[this.board].name}`);
      const dfu = await webUsbDfu(dev);
      try {
        this.log(`Gefunden: ${dfu.layout.name} (Blöcke zu ${dfu.transferSize} Byte)`);
        const loader = new DfuSe(dfu.io, s => this.log(s));
        await loader.flash(parts[0].data, { address: FLASH_BASE, layout: dfu.layout, transferSize: dfu.transferSize }, (f, what) => { this.progress = f; this.what = what; });
        this.log('Firmware startet …');
        await loader.leave(FLASH_BASE);
      } finally { await dfu.close(); }
      this.message = await this.reconnect(manifest);
      this.step = 'done';
    } catch (e) {
      const name = (e as Error).name;
      // Keine Auswahl getroffen: unter Windows meist, weil der Bootloader noch keinen WinUSB-Treiber hat
      if (name === 'NotFoundError') { this.step = 'start'; this.log('Kein Bootloader gewählt. Unter Windows erscheint er erst mit WinUSB-Treiber (siehe Hinweis).'); return; }
      if (name === 'SecurityError') { this.step = 'start'; this.log('Das Gerät ist jetzt im Bootloader. Bitte noch einmal „Installieren“ klicken.'); return; }
      this.fail((e as Error).message);
    }
  }

  private async reconnect(m: FirmwareManifest, transport: Transport = 'usb') {
    for (let i = 0; i < (transport === 'serial' ? 2 : 10); i++) {
      await new Promise(r => setTimeout(r, 700));
      if (await this.device?.reconnect(transport)) return `Firmware ${m.firmware} installiert, Gerät ist wieder verbunden.`;
    }
    return transport === 'serial' ? `Firmware ${m.firmware} installiert. Jetzt über „USB CDC verbinden“ den Port des Mega wählen.`
      : `Firmware ${m.firmware} installiert. Jetzt über „Verbinden“ das Gerät wählen (Eintrag „${BOARDS[this.board].firmware === 'esp32s3' ? 'MatPerfekt ESP32-S3' : this.dfuName}“).`;
  }

  private fail(msg: string) { this.message = msg; this.step = 'error'; }
  /** Produktname des Geräts in der Auswahl des Browsers (firmware/stm32g431/src/board.hpp) */
  private get dfuName() { return this.board === 'stm32g431-weact' ? 'WeAct G431 MatPerfekt' : 'HSOS MiniG431 MatPerfekt'; }

  /** STM32G431: Schritte und Treiberhinweis */
  private renderDfu(boards: unknown, state: ReturnType<typeof firmwareState> | undefined) {
    const os = /Windows/.test(navigator.userAgent) ? 'win' : /Mac OS/.test(navigator.userAgent) ? 'mac' : 'linux';
    const auto = this.device?.connected && this.device.firmware && this.device.transport === 'usb';
    return html`${boards}
      <p>Mitgeliefert: MatPerfekt-Firmware <b>${this.shipped || '–'}</b> für ${BOARDS[this.board].name}.</p>
      ${state ? html`<p>Auf dem verbundenen Gerät: <b>${this.device!.firmware || '?'}</b> (${STATE_TEXT[state]}).
        ${auto ? 'Das Gerät wechselt selbst in den Bootloader.' : nothing}</p>` : nothing}
      ${!auto ? html`<ol class="fw-steps">
        ${this.board === 'stm32g431-weact'
          ? html`<li>Bootloader: <b>BOOT0</b> gedrückt halten, <b>NRST</b> kurz drücken, BOOT0 loslassen.</li>`
          : html`<li>Erstes Mal (noch keine MatPerfekt-Firmware): Board hat keinen BOOT0-Taster. Entweder über SWD flashen (STM32CubeProgrammer, Stecker STDC14) oder beim Einstecken die Brücke BOOT0 (PB8) nach 3,3 V schließen. Danach geht jedes Update aus der App.</li>`}
        <li>„Installieren“ und in der Auswahl „STM32 BOOTLOADER“ wählen.</li>
      </ol>` : nothing}
      <p class="hint">${os === 'win' ? html`Windows: Erscheint kein „STM32 BOOTLOADER“ in der Auswahl, fehlt der WinUSB-Treiber für den Bootloader (USB-ID 0483:DF11).
          Einmalig einrichten: <a href="tools/matperfekt-g431-treiber.exe" download>Treiberhelfer herunterladen</a> und starten (fragt nach Administratorrechten), dann das Board in den Bootloader schalten.
          Ist der STM32CubeProgrammer installiert, ist WinUSB meist schon da.`
        : os === 'mac' ? 'macOS: Chrome spricht direkt mit dem Bootloader, kein Treiber nötig.'
        : html`Linux: Chrome braucht Zugriff auf den Bootloader (0483:DF11) und das Gerät (1209:0001), einmalig per udev-Regel (firmware/README.md).`}</p>
      <div class="fw-buttons"><button class="primary" ?disabled=${!this.shipped} @click=${() => this.flash()}>${this.reason ? 'Firmware aktualisieren' : 'Installieren'}</button>
        <button @click=${() => this.close()}>Abbrechen</button></div>`;
  }

  private renderStart() {
    const same = this.device?.connected && (this.device.board ?? 'esp32s3') === this.board;
    const state = same ? firmwareState(this.device!.firmware, this.shipped) : undefined;
    const boards = html`<p class="fw-boards">Board: ${(Object.keys(BOARDS) as BoardId[]).map(b => html`<label><input type="radio" name="fw-board" .checked=${this.board === b}
      @change=${() => this.pick(b)}> ${BOARDS[b].name}</label> `)}</p>`;
    if (BOARDS[this.board].flasher === 'none') return html`${boards}
      <p>Die Firmware der Factory Control Unit liegt der App nicht bei: Jedes Bild enthält Zertifikate und Schlüssel seines Geräts. MatPerfekt braucht die Fassung <b>${FCU_FIRMWARE}</b> oder neuer.</p>
      <p>Bauen und flashen im Ordner <code>firmware_factory_control_unit</code> des Repos factory_in_a_box, mit ST-LINK (<code>FlashFirmware</code>) oder über USB (<code>FlashFirmwareDfu</code>). Schritte: docs/fiab.md, Abschnitt „Firmware“.</p>
      <div class="fw-buttons"><button @click=${() => this.close()}>Schließen</button></div>`;
    if (BOARDS[this.board].flasher === 'dfu') return this.renderDfu(boards, state);
    if (this.board === 'mega2560') return html`${boards}
      <p>Mitgeliefert: MatPerfekt-Firmware <b>${this.shipped || '–'}</b> für den Arduino Mega 2560.</p>
      ${state ? html`<p>Auf dem verbundenen Gerät: <b>${this.device!.firmware || '?'}</b> (${STATE_TEXT[state]}).</p>` : nothing}
      <ol class="fw-steps">
        <li>Mega mit dem normalen USB-Kabel anschließen. Kein Programmer nötig: Die App spricht mit dem Arduino-Bootloader, der schon auf dem Board ist (wie „Hochladen“ in der Arduino-IDE).</li>
        <li>„Installieren“ und in der Auswahl den Port des Mega wählen (z. B. „Arduino Mega 2560“ oder „USB-SERIAL CH340“).</li>
        <li>Klappt es nicht: Arduino-IDE und andere Programme schließen, die den Port offen halten, und noch einmal.</li>
      </ol>
      <div class="fw-buttons"><button class="primary" ?disabled=${!this.shipped} @click=${() => this.flash()}>${this.reason ? 'Firmware aktualisieren' : 'Installieren'}</button>
        <button @click=${() => this.close()}>Abbrechen</button></div>`;
    return html`${boards}
      <p>Mitgeliefert: MatPerfekt-Firmware <b>${this.shipped || '–'}</b> für den ESP32-S3.</p>
      ${state ? html`<p>Auf dem verbundenen Gerät: <b>${this.device!.firmware || '?'}</b> (${STATE_TEXT[state]}).
        ${this.device!.firmware ? 'Das Gerät wechselt selbst in den Bootloader.' : html`Bitte das Board in den Download-Modus bringen (siehe unten).`}</p>` : nothing}
      ${!this.device?.connected || !this.device.firmware ? html`<ol class="fw-steps">
        <li>Board an der <b>nativen USB-Buchse</b> anstecken („USB“/„OTG“). Bei Boards mit Wandler geht auch „COM“/„UART“.</li>
        <li>Download-Modus: <b>BOOT</b> gedrückt halten, <b>RESET</b> kurz drücken, BOOT loslassen.</li>
        <li>„Installieren“ und in der Auswahl die serielle Schnittstelle wählen (z. B. „USB JTAG/serial debug unit“).</li>
      </ol>` : nothing}
      <div class="fw-buttons"><button class="primary" ?disabled=${!this.shipped} @click=${() => this.flash()}>${this.reason ? 'Firmware aktualisieren' : 'Installieren'}</button>
        <button @click=${() => this.close()}>Abbrechen</button></div>`;
  }

  render() {
    return html`<dialog class="fw-dialog" @cancel=${(e: Event) => { e.preventDefault(); this.close(); }}>
      <h3>${this.reason ? 'Firmware aktualisieren' : 'Firmware installieren'}${this.board === 'esp32s3' ? '' : ` (${BOARDS[this.board].name})`}</h3>
      ${this.reason && this.step === 'start' ? html`<p class="bad fw-reason">${this.reason}</p>` : nothing}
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
export function openFirmwareDialog(device?: DeviceSide, board?: BoardId, reason = '') {
  const open = document.querySelector<FirmwareDialog>('firmware-dialog');
  if (reason && open) return open;   // schon offen: nicht doppelt
  const d = new FirmwareDialog();
  d.reason = reason;
  d.device = device;
  d.pick(board ?? device?.board ?? (device?.transport === 'serial' ? 'mega2560' : 'esp32s3'));
  document.body.append(d);
  return d;
}
