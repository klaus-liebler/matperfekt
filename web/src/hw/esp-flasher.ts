// Firmware auf einen ESP32-S3 flashen, direkt aus dem Browser über Web Serial (wie esptool, aber nur das Nötige):
// Der ROM-Bootloader des Chips spricht SLIP-Rahmen mit Befehlen (SYNC, READ_REG, FLASH_DEFL_* …), die Bilder gehen
// zlib-komprimiert hinüber (CompressionStream), geprüft wird mit MD5 aus dem Flash. Danach startet ein Watchdog-Reset
// die neue Firmware. Normaler Betrieb läuft weiter über WebUSB (webusb.ts); Web Serial dient nur dem Flashen.
// Beschreibung des Protokolls: https://docs.espressif.com/projects/esptool/en/latest/esp32s3/advanced-topics/serial-protocol.html

/** Was der Flasher von einer seriellen Schnittstelle braucht (Web Serial: serialTransport, Tests: Nachbildung) */
export interface Transport {
  write(data: Uint8Array): Promise<void>;
  /** Nächste empfangene Bytes; leer nach ms ohne Daten */
  read(ms: number): Promise<Uint8Array>;
  /** DTR/RTS setzen (Reset-Folgen); fehlt: geht nicht */
  setSignals?(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
}

export const Op = { FlashBegin: 0x02, FlashData: 0x03, FlashEnd: 0x04, WriteReg: 0x09, ReadReg: 0x0a, Sync: 0x08, SpiSetParams: 0x0b, SpiAttach: 0x0d,
  DeflBegin: 0x10, DeflData: 0x11, DeflEnd: 0x12, Md5: 0x13, SecurityInfo: 0x14 } as const;
/** Blockgröße des ROM-Bootloaders beim Schreiben */
export const BLOCK = 0x400;
const CHIP_MAGIC_REG = 0x40001000;
/** Chip-IDs aus GET_SECURITY_INFO bzw. Werte des Magic-Registers, für verständliche Fehlermeldungen */
const CHIPS: Record<number, string> = { 0: 'ESP32', 2: 'ESP32-S2', 5: 'ESP32-C3', 9: 'ESP32-S3', 12: 'ESP32-C2', 13: 'ESP32-C6', 16: 'ESP32-H2', 18: 'ESP32-P4', 23: 'ESP32-C5', 20: 'ESP32-C61' };
const MAGIC: Record<number, string> = { 0x00f01d83: 'ESP32', 0x000007c6: 'ESP32-S2', 0x9: 'ESP32-S3', 0x6921506f: 'ESP32-C3', 0x1b31506f: 'ESP32-C3', 0x2ce0806f: 'ESP32-C6', 0xd7b73e80: 'ESP32-H2' };
// Watchdog des RTC (ESP32-S3) für den Neustart in die Firmware, und das Register mit „beim nächsten Start Bootloader“
const RTC = 0x60008000, WDT_CONFIG0 = RTC + 0x98, WDT_CONFIG1 = RTC + 0x9c, WDT_PROTECT = RTC + 0xb0, WDT_KEY = 0x50d83aa1, OPTION1 = RTC + 0x12c;

// ---- SLIP ----------------------------------------------------------------------
export function slipEncode(p: Uint8Array): Uint8Array {
  const out = [0xc0];
  for (const b of p) { if (b === 0xc0) out.push(0xdb, 0xdc); else if (b === 0xdb) out.push(0xdb, 0xdd); else out.push(b); }
  out.push(0xc0);
  return new Uint8Array(out);
}
/** Setzt SLIP-Rahmen aus beliebigen Stücken zusammen */
export class SlipDecoder {
  private buf: number[] = []; private inFrame = false; private esc = false;
  push(chunk: Uint8Array, out: (frame: Uint8Array) => void) {
    for (const b of chunk) {
      if (b === 0xc0) { if (this.inFrame && this.buf.length) out(new Uint8Array(this.buf)); this.buf = []; this.inFrame = true; this.esc = false; continue; }
      if (!this.inFrame) continue;
      if (this.esc) { this.buf.push(b === 0xdc ? 0xc0 : b === 0xdd ? 0xdb : b); this.esc = false; }
      else if (b === 0xdb) this.esc = true;
      else this.buf.push(b);
    }
  }
}

// ---- Hilfen ----------------------------------------------------------------------
const u32 = (...v: number[]) => { const b = new Uint8Array(4 * v.length), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(4 * i, x >>> 0, true)); return b; };
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
export const checksum = (data: Uint8Array) => data.reduce((c, b) => c ^ b, 0xef);
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

/** MD5 (für den Vergleich mit dem Flash-Inhalt; WebCrypto kennt kein MD5) */
export function md5(data: Uint8Array): string {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const n = ((data.length + 8) >> 6) + 1, words = new Uint32Array(n * 16);
  for (let i = 0; i < data.length; i++) words[i >> 2] |= data[i] << ((i % 4) * 8);
  words[data.length >> 2] |= 0x80 << ((data.length % 4) * 8);
  words[n * 16 - 2] = (data.length * 8) >>> 0; words[n * 16 - 1] = Math.floor(data.length / 0x20000000);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < words.length; o += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = b;
      const x = (a + f + K[i] + words[o + g]) >>> 0, s = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) >>> 0; a = t;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return hex(u32(a0, b0, c0, d0));
}

/** zlib (RFC 1950), wie es FLASH_DEFL_DATA erwartet */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---- Firmware-Bilder ---------------------------------------------------------------
/** Ein Teil der Firmware: an diese Stelle im Flash */
export interface FlashPart { offset: number; name: string; data: Uint8Array }
/** Beschreibung der mitgelieferten Firmware (scripts/copy-firmware*.mjs). board: Datei nur für dieses Board (STM32G431: ein Bild je Board) */
export interface FirmwareManifest { chip: string; version: string; id: string; firmware: string; files: { offset: number; name: string; size: number; md5: string; board?: string }[] }

/**
 * Fassung aus dem App-Bild (esp_app_desc_t nach Bild- und Segmentkopf): Version und die ersten 4 Byte des
 * ELF-SHA-256, so wie die Firmware sie in INFO meldet („2026.12.6 1a2b3c4d“).
 */
export function appVersion(app: Uint8Array): { version: string; id: string } | undefined {
  const d = new DataView(app.buffer, app.byteOffset, app.byteLength), o = 24 + 8;
  if (app.length < o + 256 || app[0] !== 0xe9 || d.getUint32(o, true) !== 0xabcd5432) return undefined;
  const str = (at: number, n: number) => new TextDecoder().decode(app.subarray(at, at + n)).replace(/\0.*$/s, '');
  return { version: str(o + 16, 32), id: hex(app.subarray(o + 144, o + 148)) };
}

/** Ist die Firmware auf dem Gerät älter oder anders als die mitgelieferte? (Fassungen wie „2026.12.6 1a2b3c4d“) */
export function firmwareState(device: string | undefined, shipped: string): 'missing' | 'older' | 'newer' | 'other' | 'same' {
  if (!device) return 'missing';
  if (device === shipped) return 'same';
  const v = (s: string) => s.split(' ')[0].split('.').map(Number), a = v(device), b = v(shipped);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) break;
    if (x !== y) return x < y ? 'older' : 'newer';
  }
  return 'other';
}

// ---- ROM-Bootloader ------------------------------------------------------------------
export class FlashError extends Error {}

export class EspLoader {
  private slip = new SlipDecoder();
  private frames: Uint8Array[] = [];
  chip = '';

  constructor(private io: Transport, private log: (s: string) => void = () => {}) {}

  private async frame(ms: number): Promise<Uint8Array | undefined> {
    const end = performance.now() + ms;
    while (!this.frames.length) {
      const left = end - performance.now();
      if (left <= 0) return undefined;
      const chunk = await this.io.read(left);
      this.slip.push(chunk, f => this.frames.push(f));
    }
    return this.frames.shift();
  }

  /** Befehl senden, Antwort mit demselben Befehl abwarten. Status: 4 Byte am Ende (ROM), erstes ≠ 0 heißt Fehler */
  async command(op: number, data: Uint8Array = new Uint8Array(), chk = 0, ms = 3000): Promise<{ value: number; data: Uint8Array }> {
    const head = new Uint8Array(8), d = new DataView(head.buffer);
    d.setUint8(0, 0); d.setUint8(1, op); d.setUint16(2, data.length, true); d.setUint32(4, chk, true);
    await this.io.write(slipEncode(concat(head, data)));
    for (const end = performance.now() + ms; ;) {
      const r = await this.frame(end - performance.now());
      if (!r) throw new FlashError(`Der Bootloader antwortet nicht (Befehl 0x${op.toString(16)})`);
      if (r.length < 8 || r[0] !== 1 || r[1] !== op) continue;
      const v = new DataView(r.buffer, r.byteOffset), size = v.getUint16(2, true), body = r.subarray(8, 8 + size);
      const status = body.length >= 4 ? body.subarray(body.length - 4) : body.subarray(body.length - 2);
      if (status[0] !== 0) throw new FlashError(`Bootloader meldet Fehler 0x${status[1].toString(16)} bei Befehl 0x${op.toString(16)}`);
      return { value: v.getUint32(4, true), data: body.subarray(0, body.length - status.length) };
    }
  }

  /** Verbindung zum ROM-Bootloader: SYNC, bis er antwortet; dazwischen Reset-Folgen über DTR/RTS */
  async connect(attempts = 6) {
    const sync = concat(new Uint8Array([0x07, 0x07, 0x12, 0x20]), new Uint8Array(32).fill(0x55));
    for (let k = 0; k < attempts; k++) {
      if (k > 0 && this.io.setSignals) await this.resetIntoBootloader(k % 2 === 1);
      for (let i = 0; i < 4; i++) {
        try {
          await this.command(Op.Sync, sync, 0, 150);
          // Der ROM schickt auf SYNC mehrere Antworten: restliche abholen
          while (await this.frame(50)) { /* weg */ }
          this.chip = await this.detectChip();
          return this.chip;
        } catch (e) { if (!(e instanceof FlashError)) throw e; }
      }
    }
    throw new FlashError('Keine Verbindung zum Bootloader. Board in den Download-Modus bringen: BOOT gedrückt halten, RESET kurz drücken, BOOT loslassen. Dann noch einmal.');
  }

  /** usbJtag: Folge für die USB-Serial/JTAG-Schnittstelle des ESP32-S3, sonst die klassische für USB-UART-Wandler */
  private async resetIntoBootloader(usbJtag: boolean) {
    const s = (dtr: boolean, rts: boolean) => this.io.setSignals!({ dataTerminalReady: dtr, requestToSend: rts });
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    if (usbJtag) { await s(false, false); await wait(100); await s(true, false); await wait(100); await s(false, true); await wait(100); await s(false, false); await wait(100); }
    else { await s(false, true); await wait(100); await s(true, false); await wait(50); await s(false, false); await wait(100); }
  }

  async readReg(addr: number) { return (await this.command(Op.ReadReg, u32(addr))).value >>> 0; }
  async writeReg(addr: number, value: number, mask = 0xffffffff) { await this.command(Op.WriteReg, u32(addr, value, mask, 0)); }

  private async detectChip(): Promise<string> {
    try {
      const r = await this.command(Op.SecurityInfo, new Uint8Array(), 0, 500);
      if (r.data.length >= 20) { const id = new DataView(r.data.buffer, r.data.byteOffset).getUint32(12, true); return CHIPS[id] ?? `Chip ${id}`; }
    } catch { /* ältere Chips kennen den Befehl nicht */ }
    const m = await this.readReg(CHIP_MAGIC_REG);
    return MAGIC[m] ?? `unbekannter Chip (0x${m.toString(16)})`;
  }

  /** Teile schreiben (komprimiert) und per MD5 prüfen; progress: 0…1 über alle Teile */
  async flash(parts: FlashPart[], progress: (f: number, what: string) => void = () => {}) {
    if (this.chip !== 'ESP32-S3') throw new FlashError(`Gefunden: ${this.chip}. Die MatPerfekt-Firmware gibt es nur für den ESP32-S3.`);
    await this.command(Op.SpiAttach, u32(0, 0));
    await this.command(Op.SpiSetParams, u32(0, 16 * 1024 * 1024, 64 * 1024, 4096, 256, 0xffff));
    const total = parts.reduce((n, p) => n + p.data.length, 0);
    let done = 0;
    for (const p of parts) {
      const packed = await deflate(p.data), blocks = Math.ceil(packed.length / BLOCK), erase = Math.ceil(p.data.length / BLOCK) * BLOCK;
      this.log(`${p.name}: ${p.data.length} Byte (komprimiert ${packed.length}) nach 0x${p.offset.toString(16)}`);
      // Löschen dauert: je MB etwa 2 s
      await this.command(Op.DeflBegin, u32(erase, blocks, BLOCK, p.offset, 0), 0, 3000 + erase / 1e6 * 4000);
      for (let i = 0; i < blocks; i++) {
        const chunk = packed.subarray(i * BLOCK, (i + 1) * BLOCK);
        await this.command(Op.DeflData, concat(u32(chunk.length, i, 0, 0), chunk), checksum(chunk), 5000);
        progress((done + p.data.length * (i + 1) / blocks) / total, p.name);
      }
      done += p.data.length;
      const r = await this.command(Op.Md5, u32(p.offset, p.data.length, 0, 0), 0, 3000 + p.data.length / 1e6 * 8000);
      const got = r.data.length === 32 ? new TextDecoder().decode(r.data) : hex(r.data), want = md5(p.data);
      if (got !== want) throw new FlashError(`${p.name}: Prüfsumme im Flash falsch (${got} statt ${want})`);
    }
  }

  /** Neustart in die Firmware über den RTC-Watchdog (geht auch über USB-Serial/JTAG) */
  async reboot() {
    await this.writeReg(OPTION1, 0, 1);                  // „Bootloader beim nächsten Start“ löschen
    await this.writeReg(WDT_PROTECT, WDT_KEY);
    await this.writeReg(WDT_CONFIG1, 2000);
    await this.writeReg(WDT_CONFIG0, (1 << 31) | (5 << 28) | (1 << 8) | 2);
    await this.writeReg(WDT_PROTECT, 0).catch(() => {}); // kann schon nicht mehr antworten
  }
}

/** Was der Flasher von Web Serial nutzt (die Typen gehören nicht zu TypeScripts DOM-Bibliothek) */
export interface SerialPortLike {
  open(o: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  setSignals(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
}
export interface SerialLike { requestPort(o?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SerialPortLike> }
/** navigator.serial, falls der Browser Web Serial kann (Chrome, Edge) */
export const webSerial = (): SerialLike | undefined => (navigator as Navigator & { serial?: SerialLike }).serial;

/** Web-Serial-Port als Transport (offen, 115200 Baud; über USB-Serial/JTAG ist die Baudrate egal) */
export async function serialTransport(port: SerialPortLike): Promise<Transport & { close(): Promise<void> }> {
  await port.open({ baudRate: 115200 });
  const reader = port.readable!.getReader(), writer = port.writable!.getWriter();
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  return {
    write: data => writer.write(data),
    async read(ms) {
      pending ??= reader.read();
      let timer = 0;
      const r = await Promise.race([pending, new Promise<undefined>(res => { timer = window.setTimeout(() => res(undefined), ms); })]);
      clearTimeout(timer);
      if (!r) return new Uint8Array();
      pending = undefined;
      return r.value ?? new Uint8Array();
    },
    setSignals: s => port.setSignals(s),
    async close() { await reader.cancel().catch(() => {}); reader.releaseLock(); writer.releaseLock(); await port.close().catch(() => {}); },
  };
}

/** Mitgelieferte Firmware laden (Teile in der Reihenfolge des Manifests; mit board nur die Teile ohne oder mit diesem Board) */
export async function loadFirmware(manifestUrl: string, board?: string): Promise<{ manifest: FirmwareManifest; parts: FlashPart[] }> {
  const res = await fetch(manifestUrl);
  if (!res.ok) throw new Error('Firmware nicht gefunden: ' + manifestUrl);
  const manifest = await res.json() as FirmwareManifest;
  const parts = await Promise.all(manifest.files.filter(f => !f.board || !board || f.board === board).map(async f => {
    const data = new Uint8Array(await (await fetch(new URL(f.name, new URL(manifestUrl, document.baseURI)))).arrayBuffer());
    if (data.length !== f.size || md5(data) !== f.md5) throw new Error(`Firmware-Datei ${f.name} ist beschädigt`);
    return { offset: f.offset, name: f.name, data };
  }));
  return { manifest, parts };
}
