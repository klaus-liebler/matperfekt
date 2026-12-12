// WebUSB-Transport für das Monitor-&-Tune-Protokoll (ESP32-S3, STM32G431; nur Chromium-Browser, https oder localhost).
import { MtLink } from './link';
import { DAQ_BLOCK_BYTES } from './daq';

// ESP32-S3 (Espressif-VID, MatPerfekt-PID) und STM32G431 (pid.codes, firmware/stm32g431/src/main.cpp)
export const USB_FILTERS: USBDeviceFilter[] = [{ vendorId: 0x303a, productId: 0x8150 }, { vendorId: 0x1209, productId: 0x0001 }];

export class MtDevice extends MtLink {
  readonly transport = 'usb' as const;
  readonly writeGapMs = 0;
  readonly resetsOnOpen = false;
  private ep = { in: 1, out: 1, itf: 0 };
  /** Strom-Endpunkte der Messkarte (STM32G431): das zweite Bulk-Paar der Schnittstelle, 0: keines */
  private streamEp = { in: 0, out: 0 };
  private running = false;
  /** Jeder Block vom Strom-Endpunkt (eine Übertragung), solange die Verbindung steht */
  onStreamBlock: (block: Uint8Array) => void = () => {};
  /** So viele Übertragungen hält die App am Strom-Endpunkt offen, damit der Rechner je Millisekunde mehrere Pakete abholt */
  static readonly STREAM_PARALLEL = 4;

  private constructor(public readonly usb: USBDevice) { super(); }

  static supported() { return 'usb' in navigator; }

  /** Muss aus einem Klick-Handler aufgerufen werden (Geräteauswahl des Browsers). */
  static async request(): Promise<MtDevice> {
    const d = await navigator.usb.requestDevice({ filters: USB_FILTERS });
    return MtDevice.open(d);
  }

  /** Bereits freigegebene Geräte ohne Dialog öffnen. */
  static async known(): Promise<USBDevice[]> {
    return (await navigator.usb.getDevices()).filter(d => USB_FILTERS.some(f => f.vendorId === d.vendorId && f.productId === d.productId));
  }

  static async open(d: USBDevice): Promise<MtDevice> {
    const dev = new MtDevice(d);
    await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    // Vendor-Interface (Klasse 0xFF) und seine Bulk-Endpunkte suchen
    for (const itf of d.configuration!.interfaces) {
      const alt = itf.alternates[0];
      if (alt.interfaceClass !== 0xff) continue;
      dev.ep.itf = itf.interfaceNumber;
      // das erste Bulk-Paar trägt das Protokoll, ein zweites (STM32G431) den Messstrom
      const eps = [...alt.endpoints].sort((a, b) => a.endpointNumber - b.endpointNumber);
      const ins = eps.filter(e => e.direction === 'in'), outs = eps.filter(e => e.direction === 'out');
      if (ins[0]) dev.ep.in = ins[0].endpointNumber;
      if (outs[0]) dev.ep.out = outs[0].endpointNumber;
      dev.streamEp = { in: ins[1]?.endpointNumber ?? 0, out: outs[1]?.endpointNumber ?? 0 };
    }
    await d.claimInterface(dev.ep.itf);
    dev.running = true;
    dev.readLoop();
    if (dev.streamEp.in) for (let i = 0; i < MtDevice.STREAM_PARALLEL; i++) dev.streamLoop();
    return dev;
  }

  /** Hat das Gerät eine Messkarte (Strom-Endpunkte)? */
  get hasStream() { return this.streamEp.in !== 0; }

  /** Eine von mehreren gleichzeitig offenen Übertragungen am Strom-Endpunkt; sie bleiben offen, solange die Verbindung
   *  steht (WebUSB kann eine offene Übertragung nicht abbrechen), und liefern Blöcke in der Reihenfolge des Geräts. */
  private async streamLoop() {
    try {
      while (this.running) {
        const r = await this.usb.transferIn(this.streamEp.in, DAQ_BLOCK_BYTES);
        if (r.data && r.data.byteLength) this.onStreamBlock(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength));
      }
    } catch (e) {
      if (this.running) console.warn('WebUSB-Lesefehler (Messstrom)', e);
    }
  }

  private async readLoop() {
    try {
      while (this.running) {
        const r = await this.usb.transferIn(this.ep.in, 4096);
        if (r.data && r.data.byteLength) this.received(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength));
      }
    } catch (e) {
      if (this.running) console.warn('WebUSB-Lesefehler', e);
    } finally {
      this.running = false;
      this.onClose();
    }
  }

  async send(frame: Uint8Array<ArrayBuffer>) { await this.usb.transferOut(this.ep.out, frame); }

  async close() {
    if (!this.running) return;
    try { await this.stop(); } catch { /* Gerät evtl. schon weg */ }
    this.running = false;
    try { await this.usb.releaseInterface(this.ep.itf); await this.usb.close(); } catch { /* ignorieren */ }
  }
}
