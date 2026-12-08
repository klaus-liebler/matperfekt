// WebUSB-Transport für das Monitor-&-Tune-Protokoll (ESP32-S3, STM32G431; nur Chromium-Browser, https oder localhost).
import { MtLink } from './link';

// ESP32-S3 (Espressif-VID, MatPerfekt-PID) und STM32G431 (pid.codes, firmware/stm32g431/src/main.cpp)
export const USB_FILTERS: USBDeviceFilter[] = [{ vendorId: 0x303a, productId: 0x8150 }, { vendorId: 0x1209, productId: 0x0001 }];

export class MtDevice extends MtLink {
  readonly transport = 'usb' as const;
  readonly writeGapMs = 0;
  readonly resetsOnOpen = false;
  private ep = { in: 1, out: 1, itf: 0 };
  private running = false;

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
      for (const e of alt.endpoints) e.direction === 'in' ? (dev.ep.in = e.endpointNumber) : (dev.ep.out = e.endpointNumber);
    }
    await d.claimInterface(dev.ep.itf);
    dev.running = true;
    dev.readLoop();
    return dev;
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
