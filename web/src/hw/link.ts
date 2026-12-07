// Verbindung zum Gerät, unabhängig vom Weg: WebUSB (ESP32-S3, webusb.ts) oder Web Serial (Arduino Mega, webserial.ts).
// Beide tragen dieselben Rahmen (docs/protocol.md); der Gerätemonitor (ui/monitor.ts) kennt nur diese Klasse.
import { encode, FrameDecoder, type DeviceMessage } from './protocol';

export type Transport = 'usb' | 'serial';

export abstract class MtLink {
  abstract readonly transport: Transport;
  /** Kleinster Abstand zwischen zwei IO_WRITE in ms: Die serielle Leitung (115200 Baud) schafft gut 11 Byte je ms */
  abstract readonly writeGapMs: number;
  /** Öffnen startet das Gerät neu (Arduino: DTR), es antwortet erst nach dem Bootloader: HELLO wiederholen */
  abstract readonly resetsOnOpen: boolean;
  /** So lange wartet greet() nach dem Öffnen auf die Meldung der Firmware, bevor es selbst fragt: Der Bootloader des
   *  Arduino Mega läuft nach dem Reset knapp 1 s, und jedes Byte in dieser Zeit hält ihn fest (am Mega gemessen, 7.12.2026) */
  static readonly ANNOUNCE_MS = 2000;
  protected decoder = new FrameDecoder();
  onMessage: (m: DeviceMessage) => void = () => {};
  onClose: () => void = () => {};

  abstract send(frame: Uint8Array<ArrayBuffer>): Promise<void>;
  abstract close(): Promise<void>;
  /** Empfangene Bytes, beliebig zerstückelt */
  protected received(bytes: Uint8Array) { this.decoder.push(bytes, m => this.onMessage(m)); }

  hello() { return this.send(encode.hello()); }
  /**
   * Erste Begrüßung nach dem Öffnen, bis ready() gilt oder ms um sind. Ein Gerät, das beim Öffnen neu startet (Arduino),
   * meldet sich nach dem Bootloader selbst mit INFO: Bis dahin nichts senden. Kommt nach wait ms nichts (Board ohne
   * Reset beim Öffnen oder ältere Firmware), ist der Bootloader sicher vorbei: dann HELLO, jede Sekunde wieder.
   * Andere Geräte (WebUSB): STOP (falls vom letzten Mal noch gestreamt wird) und gleich einmal HELLO.
   */
  async greet(ready: () => boolean, ms = this.resetsOnOpen ? 5000 : 3000, wait = MtLink.ANNOUNCE_MS) {
    const sleep = (t: number) => new Promise(r => setTimeout(r, t)), t0 = performance.now();
    let ask = t0 + wait;
    if (!this.resetsOnOpen) { await this.stop(); await this.hello(); ask = Infinity; }   // WebUSB: einmal genügt
    while (!ready() && performance.now() < t0 + ms) {
      if (performance.now() >= ask) { ask += 1000; await this.hello().catch(() => {}); }
      await sleep(20);
    }
    return ready();
  }
  list() { return this.send(encode.list()); }
  start(decimation: number, mask: number) { return this.send(encode.start(decimation, mask)); }
  stop() { return this.send(encode.stop()); }
  setParam(id: number, value: number) { return this.send(encode.setParam(id, value)); }
}
