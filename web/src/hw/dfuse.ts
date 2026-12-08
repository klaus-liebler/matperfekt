// Firmware auf einen STM32 flashen, direkt aus dem Browser über WebUSB (wie dfu-util, aber nur das Nötige): Der
// DFU-Bootloader im ROM des Chips (VID 0483, PID DF11) spricht USB DFU 1.1 mit den Erweiterungen von ST (DfuSe):
// Befehle stehen im ersten Block eines DFU_DNLOAD (wBlockNum 0): 0x21 Adresszeiger setzen, 0x41 Seite löschen.
// Daten gehen in Blöcken ab wBlockNum 2 an Adresszeiger + (wBlockNum − 2) · wTransferSize. Nach jedem DFU_DNLOAD
// meldet DFU_GETSTATUS „beschäftigt“ mit einer Wartezeit, bis der Chip fertig ist. Geprüft wird durch Zurücklesen
// (DFU_UPLOAD). Ein DFU_DNLOAD ohne Daten mit anschließendem DFU_GETSTATUS verlässt den Bootloader und startet die
// Firmware ab dem Adresszeiger.
// Beschreibung: ST AN3156 „USB DFU protocol used in the STM32 bootloader“; DFU 1.1 (USB-IF). Gegenstück im Test:
// test/dfuse.test.ts (Nachbildung des Bootloaders).
//
// Windows bindet an den ROM-Bootloader keinen Treiber, den der Browser öffnen darf: einmal WinUSB für 0483:DF11
// installieren (Treiberhelfer tools/g431-treiber, web/public/tools/matperfekt-g431-treiber.exe). macOS braucht nichts, Linux eine udev-Regel
// (firmware/README.md).

/** Anfragen von DFU 1.1 (Klasse, an das Interface) */
export const Req = { Detach: 0, Dnload: 1, Upload: 2, GetStatus: 3, ClrStatus: 4, GetState: 5, Abort: 6 } as const;
/** Zustände von DFU 1.1 */
export const State = { appIdle: 0, appDetach: 1, dfuIdle: 2, dnloadSync: 3, dnBusy: 4, dnloadIdle: 5, manifestSync: 6, manifest: 7,
  manifestWaitReset: 8, uploadIdle: 9, error: 10 } as const;
/** Befehle von DfuSe im Block 0 */
export const Cmd = { SetAddress: 0x21, Erase: 0x41, ReadUnprotect: 0x92 } as const;
/** ROM-Bootloader der STM32 */
export const ST_DFU: USBDeviceFilter = { vendorId: 0x0483, productId: 0xdf11 };
/** Startadresse der Firmware im Flash */
export const FLASH_BASE = 0x08000000;

const STATUS_TEXT = ['OK', 'errTARGET', 'errFILE', 'errWRITE', 'errERASE', 'errCHECK_ERASED', 'errPROG', 'errVERIFY', 'errADDRESS',
  'errNOTDONE', 'errFIRMWARE', 'errVENDOR', 'errUSBR', 'errPOR', 'errUNKNOWN', 'errSTALLEDPKT'];

/** Was der Flasher vom Gerät braucht: Steuerübertragungen an das DFU-Interface (WebUSB: webUsbDfu, Tests: Nachbildung) */
export interface DfuTransport {
  controlOut(request: number, value: number, data?: Uint8Array): Promise<void>;
  controlIn(request: number, value: number, length: number): Promise<Uint8Array>;
}
export interface DfuStatus { status: number; pollMs: number; state: number }

/** Ein Bereich des Speichers aus dem Namen der Alternate Setting, z. B. „@Internal Flash  /0x08000000/64*02Kg“ */
export interface Segment { start: number; pages: number; pageSize: number; readable: boolean; erasable: boolean; writable: boolean }
export interface MemoryLayout { name: string; segments: Segment[] }

/** DfuSe-Speicherbeschreibung lesen: „@Name/Adresse/Anzahl*Größe Einheit Typ, …/Adresse/…“ (AN3156, Abschnitt 4.2) */
export function parseLayout(text: string): MemoryLayout {
  const m = /^@\s*([^/]*?)\s*(\/.*)$/.exec(text.trim());
  if (!m) throw new FlashError(`Unbekannte Speicherbeschreibung: ${text}`);
  const segments: Segment[] = [];
  for (const part of m[2].matchAll(/\/\s*0x([0-9a-f]+)\s*\/([^/]+)/gi)) {
    let start = parseInt(part[1], 16);
    for (const s of part[2].split(',')) {
      const d = /^\s*(\d+)\s*\*\s*(\d+)\s*([ BKM]?)\s*([a-g])\s*$/i.exec(s);
      if (!d) throw new FlashError(`Unbekannte Speicherbeschreibung: ${s}`);
      const pageSize = +d[2] * ({ K: 1024, M: 1024 * 1024 }[d[3].toUpperCase()] ?? 1), pages = +d[1], type = d[4].toLowerCase().charCodeAt(0) - 0x60;
      segments.push({ start, pages, pageSize, readable: !!(type & 1), erasable: !!(type & 2), writable: !!(type & 4) });
      start += pages * pageSize;
    }
  }
  return { name: m[1], segments };
}

export class FlashError extends Error {}

const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const hex = (v: number) => '0x' + (v >>> 0).toString(16).padStart(8, '0');

export class DfuSe {
  constructor(private io: DfuTransport, private log: (s: string) => void = () => {},
    private sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms))) {}

  async status(): Promise<DfuStatus> {
    const r = await this.io.controlIn(Req.GetStatus, 0, 6);
    if (r.length < 6) throw new FlashError('DFU_GETSTATUS: Antwort zu kurz');
    return { status: r[0], pollMs: r[1] | (r[2] << 8) | (r[3] << 16), state: r[4] };
  }

  /** Nach DFU_DNLOAD: warten, solange der Chip arbeitet (bwPollTimeout), dann muss er im Zustand want sein */
  private async settle(what: string, want: number = State.dnloadIdle): Promise<DfuStatus> {
    for (let i = 0; i < 1000; i++) {
      const s = await this.status();
      if (s.status !== 0) {
        await this.io.controlOut(Req.ClrStatus, 0).catch(() => {});
        throw new FlashError(`${what}: Bootloader meldet ${STATUS_TEXT[s.status] ?? s.status}`);
      }
      if (s.state === State.dnBusy || s.state === State.dnloadSync) { await this.sleep(s.pollMs); continue; }
      if (s.state !== want) throw new FlashError(`${what}: Bootloader im Zustand ${s.state} statt ${want}`);
      return s;
    }
    throw new FlashError(`${what}: Bootloader wird nicht fertig`);
  }

  /** In den Ruhezustand dfuIDLE: Fehler löschen, Laufendes abbrechen */
  async idle() {
    let s = await this.status();
    if (s.state === State.error) { await this.io.controlOut(Req.ClrStatus, 0); s = await this.status(); }
    if (s.state !== State.dfuIdle) { await this.io.controlOut(Req.Abort, 0); s = await this.status(); }
    if (s.state !== State.dfuIdle) throw new FlashError(`Bootloader nicht bereit (Zustand ${s.state})`);
  }

  /** DfuSe-Befehl (Block 0) */
  private async command(cmd: number, address: number | undefined, what: string) {
    await this.io.controlOut(Req.Dnload, 0, new Uint8Array(address === undefined ? [cmd] : [cmd, ...u32(address)]));
    await this.settle(what);
  }
  setAddress(address: number) { return this.command(Cmd.SetAddress, address, `Adresse ${hex(address)}`); }
  erasePage(address: number) { return this.command(Cmd.Erase, address, `Löschen ab ${hex(address)}`); }

  /** Die Seiten, die [address, address + length) berühren */
  static pages(layout: MemoryLayout, address: number, length: number): number[] {
    const out: number[] = [], end = address + length;
    for (const s of layout.segments) {
      for (let k = 0; k < s.pages; k++) {
        const a = s.start + k * s.pageSize;
        if (a < end && a + s.pageSize > address) {
          if (!s.erasable || !s.writable) throw new FlashError(`Seite ${hex(a)} ist nicht beschreibbar`);
          out.push(a);
        }
      }
    }
    if (!length || out.length === 0 || Math.min(...out) > address) throw new FlashError(`Bereich ${hex(address)} … ${hex(end)} liegt nicht im Flash`);
    const last = out[out.length - 1], seg = layout.segments.find(s => last >= s.start && last < s.start + s.pages * s.pageSize)!;
    if (last + seg.pageSize < end) throw new FlashError(`Bereich ${hex(address)} … ${hex(end)} ist größer als der Flash`);
    return out;
  }

  /**
   * Bild ab address schreiben: Seiten löschen, in Blöcken zu transferSize übertragen, zurücklesen und vergleichen.
   * progress: 0…1 über Löschen, Schreiben und Prüfen
   */
  async flash(image: Uint8Array, opts: { address: number; layout: MemoryLayout; transferSize: number },
    progress: (f: number, what: string) => void = () => {}) {
    const { address, layout, transferSize } = opts, pages = DfuSe.pages(layout, address, image.length);
    const blocks = Math.ceil(image.length / transferSize), total = pages.length + 2 * blocks;
    await this.idle();
    this.log(`${image.length} Byte nach ${hex(address)}: ${pages.length} Seiten löschen, ${blocks} Blöcke zu ${transferSize} Byte`);
    for (let i = 0; i < pages.length; i++) { await this.erasePage(pages[i]); progress((i + 1) / total, 'Löschen'); }
    await this.setAddress(address);
    for (let i = 0; i < blocks; i++) {
      await this.io.controlOut(Req.Dnload, i + 2, image.subarray(i * transferSize, (i + 1) * transferSize));
      await this.settle(`Block ${i}`);
      progress((pages.length + i + 1) / total, 'Schreiben');
    }
    await this.verify(image, address, transferSize, f => progress((pages.length + blocks + f * blocks) / total, 'Prüfen'));
    this.log('Geprüft (zurückgelesen).');
  }

  /**
   * Zurücklesen ab address (Adresszeiger setzen, nach dfuIDLE, DFU_UPLOAD ab Block 2) und vergleichen. Immer ganze Blöcke
   * anfordern: Der Bootloader rechnet die Adresse aus Blocknummer · wLength, ein kürzerer letzter Block läge sonst falsch.
   */
  async verify(image: Uint8Array, address: number, transferSize: number, progress: (f: number) => void = () => {}) {
    await this.setAddress(address);
    await this.io.controlOut(Req.Abort, 0);
    const blocks = Math.ceil(image.length / transferSize);
    for (let i = 0; i < blocks; i++) {
      const want = image.subarray(i * transferSize, (i + 1) * transferSize), got = await this.io.controlIn(Req.Upload, i + 2, transferSize);
      const bad = want.findIndex((b, k) => got[k] !== b);
      if (got.length < want.length || bad >= 0) throw new FlashError(`Flash weicht ab bei ${hex(address + i * transferSize + Math.max(0, bad))}`);
      progress((i + 1) / blocks);
    }
    await this.io.controlOut(Req.Abort, 0);
  }

  /** Bootloader verlassen und die Firmware ab address starten (der Chip meldet sich dabei vom Bus ab) */
  async leave(address = FLASH_BASE) {
    await this.setAddress(address);
    await this.io.controlOut(Req.Dnload, 2, new Uint8Array());   // leerer Block: Ende des Downloads (wie dfu-util)
    try {
      const s = await this.status();   // startet die Manifestation, danach der Sprung in die Firmware
      if (s.status !== 0) throw new FlashError(`Start der Firmware: Bootloader meldet ${STATUS_TEXT[s.status] ?? s.status}`);
    } catch (e) {
      if (e instanceof FlashError) throw e;   // sonst: Gerät ist schon weg, das ist gewollt
    }
  }
}

// ---- WebUSB ------------------------------------------------------------------------------------------------------
/** Schon freigegebener ROM-Bootloader (kein Auswahldialog), sonst undefined */
export async function knownDfu(): Promise<USBDevice | undefined> {
  if (!('usb' in navigator)) return undefined;
  return (await navigator.usb.getDevices()).find(d => d.vendorId === ST_DFU.vendorId && d.productId === ST_DFU.productId);
}

/** wTransferSize aus dem DFU-Funktionsdeskriptor (Typ 0x21) der Konfiguration; fehlt er: 2048 (ROM der STM32) */
export function transferSizeOf(config: Uint8Array): number {
  for (let o = 0; o + 1 < config.length && config[o] > 0; o += config[o])
    if (config[o + 1] === 0x21 && config[o] >= 7) return config[o + 5] | (config[o + 6] << 8);
  return 2048;
}

/** Interface-Deskriptoren (Typ 4) der Konfiguration: Nummer, Alternate Setting, Klasse, Unterklasse, Index des Namens */
export interface InterfaceDesc { itf: number; alt: number; cls: number; sub: number; iName: number }
export function interfacesOf(config: Uint8Array): InterfaceDesc[] {
  const list: InterfaceDesc[] = [];
  for (let o = 0; o + 1 < config.length && config[o] > 0; o += config[o])
    if (config[o + 1] === 4 && config[o] >= 9) list.push({ itf: config[o + 2], alt: config[o + 3], cls: config[o + 5], sub: config[o + 6], iName: config[o + 8] });
  return list;
}

/** String-Deskriptor (Typ 3, UTF-16LE) als Text */
export function stringOf(desc: Uint8Array): string {
  if (desc.length < 2 || desc[1] !== 3) return '';
  const n = Math.min(desc[0], desc.length);
  let t = '';
  for (let o = 2; o + 1 < n; o += 2) t += String.fromCharCode(desc[o] | (desc[o + 1] << 8));
  return t;
}

/**
 * Alternate Setting des internen Flashs: nach dem Namen („@Internal Flash …“), sonst nach dem Bereich ab 0x08000000.
 * names: Name je Alternate Setting
 */
export function pickFlash(names: { alt: number; name: string }[]): { alt: number; layout: MemoryLayout } | undefined {
  const parsed = names.flatMap(n => { try { return n.name.trim().startsWith('@') ? [{ alt: n.alt, layout: parseLayout(n.name) }] : []; } catch { return []; } });
  return parsed.find(p => /internal\s*flash/i.test(p.layout.name))
    ?? parsed.find(p => p.layout.segments.some(sg => sg.start === FLASH_BASE));
}

/**
 * DFU-Interface des Geräts öffnen: Alternate Setting „@Internal Flash“, Speicherbeschreibung und Blockgröße.
 * Chrome und Edge liefern unter Windows für alternate.interfaceName oft null; dann liest die App die Namen selbst
 * (Konfigurations- und String-Deskriptoren, wie dfu-util).
 */
export async function webUsbDfu(d: USBDevice): Promise<{ io: DfuTransport; layout: MemoryLayout; transferSize: number; close(): Promise<void> }> {
  await d.open();
  if (!d.configuration) await d.selectConfiguration(1);
  const dfuItf = d.configuration!.interfaces.find(i => i.alternates.some(a => a.interfaceClass === 0xfe && a.interfaceSubclass === 1));
  if (!dfuItf) { await d.close(); throw new FlashError('Das Gerät hat kein DFU-Interface (ist es im Bootloader?)'); }
  const itf = dfuItf.interfaceNumber;
  await d.claimInterface(itf);
  const get = async (value: number, index: number, length: number) => {
    const r = await d.controlTransferIn({ requestType: 'standard', recipient: 'device', request: 6, value, index }, length);
    return r.data ? new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) : new Uint8Array();
  };
  const config = await get(0x0200, 0, 512);
  const transferSize = transferSizeOf(config);
  const names: { alt: number; name: string }[] = [];
  const descs = interfacesOf(config).filter(x => x.itf === itf);
  for (const a of dfuItf.alternates) {
    let name = a.interfaceName ?? '';
    const desc = descs.find(x => x.alt === a.alternateSetting);
    if (!name && desc?.iName) { try { name = stringOf(await get(0x0300 | desc.iName, 0x0409, 255)); } catch { /* ohne Namen */ } }
    names.push({ alt: a.alternateSetting, name });
  }
  const flash = pickFlash(names);
  if (!flash) {
    try { await d.releaseInterface(itf); await d.close(); } catch { /* egal */ }
    throw new FlashError(`Kein DFU-Bereich für den internen Flash gefunden (gemeldet: ${names.map(n => `${n.alt}: ${n.name || '(ohne Namen)'}`).join('; ')})`);
  }
  const { alt, layout } = flash;
  if (alt) await d.selectAlternateInterface(itf, alt);
  const setup = (request: number, value: number): USBControlTransferParameters => ({ requestType: 'class', recipient: 'interface', request, value, index: itf });
  const io: DfuTransport = {
    async controlOut(request, value, data = new Uint8Array()) {
      const r = await d.controlTransferOut(setup(request, value), data as Uint8Array<ArrayBuffer>);
      if (r.status !== 'ok') throw new FlashError(`DFU-Anfrage ${request}: ${r.status}`);
    },
    async controlIn(request, value, length) {
      const r = await d.controlTransferIn(setup(request, value), length);
      if (r.status !== 'ok' || !r.data) throw new FlashError(`DFU-Anfrage ${request}: ${r.status}`);
      return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
    },
  };
  return { io, layout, transferSize, async close() { try { await d.releaseInterface(itf); await d.close(); } catch { /* Gerät schon weg */ } } };
}
