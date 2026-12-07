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
  protected decoder = new FrameDecoder();
  onMessage: (m: DeviceMessage) => void = () => {};
  onClose: () => void = () => {};

  abstract send(frame: Uint8Array<ArrayBuffer>): Promise<void>;
  abstract close(): Promise<void>;
  /** Empfangene Bytes, beliebig zerstückelt */
  protected received(bytes: Uint8Array) { this.decoder.push(bytes, m => this.onMessage(m)); }

  hello() { return this.send(encode.hello()); }
  list() { return this.send(encode.list()); }
  start(decimation: number, mask: number) { return this.send(encode.start(decimation, mask)); }
  stop() { return this.send(encode.stop()); }
  setParam(id: number, value: number) { return this.send(encode.setParam(id, value)); }
}
