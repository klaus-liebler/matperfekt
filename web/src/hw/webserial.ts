// Web-Serial-Transport für das Monitor-&-Tune-Protokoll: Arduino Mega 2560 über seinen USB-Seriell-Wandler
// (ATmega16U2 beim Original, CH340 bei Nachbauten), 500000 Baud (bei 16 MHz exakt), dieselben Nachrichten wie über WebUSB,
// aber jeder Rahmen mit CRC-16 dahinter: Die serielle Leitung prüft selbst nichts (docs/protocol.md).
// Beim Öffnen setzt DTR den Mega zurück: Der Bootloader läuft gut eine Sekunde, erst dann antwortet die Firmware.
import { MtLink } from './link';
import { FrameDecoder, withCrc } from './protocol';
import type { SerialPortLike } from './esp-flasher';

/** USB-Kennungen in der Auswahl: Arduino (zwei Hersteller), CH340, FTDI, CP210x. Nicht 0x303a: der ESP32-S3 geht über WebUSB */
export const SERIAL_FILTERS = [{ usbVendorId: 0x2341 }, { usbVendorId: 0x2a03 }, { usbVendorId: 0x1a86 }, { usbVendorId: 0x0403 }, { usbVendorId: 0x10c4 }];
export const BAUD = 500000;

export interface SerialApi {
  requestPort(o?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}
export const serialApi = (): SerialApi | undefined => (globalThis.navigator as Navigator & { serial?: SerialApi } | undefined)?.serial;
const ours = (p: SerialPortLike) => SERIAL_FILTERS.some(f => f.usbVendorId === p.getInfo().usbVendorId);

export class MtSerial extends MtLink {
  readonly transport = 'serial' as const;
  readonly writeGapMs = 10;
  readonly resetsOnOpen = true;
  private running = false;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private writer?: WritableStreamDefaultWriter<Uint8Array>;

  protected decoder = new FrameDecoder(true);

  private constructor(readonly port: SerialPortLike) { super(); }

  static supported() { return !!serialApi(); }
  /** Muss aus einem Klick-Handler aufgerufen werden (Portauswahl des Browsers). */
  static async request(api = serialApi()!): Promise<MtSerial> { return MtSerial.open(await api.requestPort({ filters: SERIAL_FILTERS })); }
  /** Bereits freigegebene Ports eines Arduino ohne Dialog */
  static async known(api = serialApi()): Promise<SerialPortLike[]> { return api ? (await api.getPorts()).filter(ours) : []; }

  static async open(port: SerialPortLike): Promise<MtSerial> {
    const dev = new MtSerial(port);
    await port.open({ baudRate: BAUD });
    dev.reader = port.readable!.getReader();
    dev.writer = port.writable!.getWriter();
    dev.running = true;
    void dev.readLoop();
    return dev;
  }

  private async readLoop() {
    try {
      while (this.running) {
        const { value, done } = await this.reader!.read();
        if (done) break;
        if (value?.length) this.received(value);
      }
    } catch (e) {
      if (this.running) console.warn('Web-Serial-Lesefehler', e);
    } finally {
      const was = this.running;
      this.running = false;
      if (was) { await this.release(); this.onClose(); }
    }
  }

  async send(frame: Uint8Array<ArrayBuffer>) {
    if (!this.writer) throw new Error('Verbindung zum Gerät verloren');
    await this.writer.write(withCrc(frame));
  }

  private async release() {
    try { await this.reader?.cancel(); } catch { /* schon weg */ }
    try { this.reader?.releaseLock(); this.writer?.releaseLock(); } catch { /* ignorieren */ }
    this.reader = this.writer = undefined;
    await this.port.close().catch(() => {});
  }

  async close() {
    if (!this.running) return;
    try { await this.stop(); } catch { /* Gerät evtl. schon weg */ }
    this.running = false;
    await this.release();
  }
}
