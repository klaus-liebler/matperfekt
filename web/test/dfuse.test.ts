// Firmware auf den STM32G431 über den DFU-Bootloader im ROM (DfuSe, ST AN3156), geprüft gegen eine Nachbildung des
// Bootloaders: Zustände von DFU 1.1, DFU_GETSTATUS mit Wartezeit, Seiten löschen (0x41), Adresszeiger (0x21),
// Blocknummern ab 2, Zurücklesen, Verlassen (leerer DFU_DNLOAD, Manifestation) und Fehlerfälle. Dazu die
// Speicherbeschreibung der Alternate Setting, der Funktionsdeskriptor und das mitgelieferte Manifest.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Cmd, DfuSe, FLASH_BASE, FlashError, interfacesOf, parseLayout, pickFlash, Req, State, stringOf, transferSizeOf, webUsbDfu, type DfuTransport } from '../src/hw/dfuse';

const PAGE = 2048, PAGES = 64, ALT_NAME = '@Internal Flash  /0x08000000/64*02Kg';
const errWRITE = 3, errTARGET = 1, errUNKNOWN = 14;

/** ROM-Bootloader des STM32G431 (128 KB Flash, Seiten zu 2 KB), so weit der Flasher ihn braucht */
class FakeDfu implements DfuTransport {
  flash = new Uint8Array(PAGE * PAGES).fill(0xff);
  state: number = State.dfuIdle; status = 0; pointer = FLASH_BASE;
  /** wartet auf DFU_GETSTATUS: was der Chip dann tut */
  private pending?: () => number;
  log: string[] = [];
  erased: number[] = []; blocks: number[] = []; busyPolls = 0; uploads: { block: number; length: number }[] = [];
  started = false; gone = false;
  /** Seite, deren Löschen schiefgeht */
  badErase = -1;
  /** Block, der beim Schreiben verfälscht wird (Zurücklesen findet es) */
  corrupt = -1;
  constructor(public transferSize = PAGE) {}

  private stall(why: string): never { this.state = State.error; this.status = errUNKNOWN; throw new Error(`stall: ${why}`); }

  async controlOut(request: number, value: number, data = new Uint8Array()) {
    if (this.gone) throw new Error('NetworkError: Gerät getrennt');
    this.log.push(`OUT ${request} ${value} ${data.length}`);
    switch (request) {
      case Req.ClrStatus: this.status = 0; this.state = State.dfuIdle; return;
      case Req.Abort: this.state = State.dfuIdle; return;
      case Req.Dnload: {
        if (this.state !== State.dfuIdle && this.state !== State.dnloadIdle) this.stall(`DNLOAD im Zustand ${this.state}`);
        if (data.length > this.transferSize) this.stall('Block zu groß');
        if (data.length === 0) { this.state = State.manifestSync; this.pending = () => { this.started = true; this.gone = true; return 0; }; return; }
        if (value === 0) {
          const addr = data.length === 5 ? data[1] | data[2] << 8 | data[3] << 16 | (data[4] << 24) >>> 0 : -1;
          if (data[0] === Cmd.SetAddress && addr >= 0) this.pending = () => { this.pointer = addr >>> 0; return 0; };
          else if (data[0] === Cmd.Erase && addr >= 0) this.pending = () => {
            const off = (addr >>> 0) - FLASH_BASE;
            if (off < 0 || off >= this.flash.length || off % PAGE) return errTARGET;
            if (off / PAGE === this.badErase) return 4;   // errERASE
            this.flash.fill(0xff, off, off + PAGE); this.erased.push(addr >>> 0); return 0;
          };
          else this.stall(`unbekannter Befehl ${data[0]}`);
        } else if (value === 1) this.stall('Block 1');
        else {
          const block = value, bytes = data.slice();
          this.pending = () => {
            const off = this.pointer - FLASH_BASE + (block - 2) * this.transferSize;
            if (off < 0 || off + bytes.length > this.flash.length) return errTARGET;
            if (this.flash.subarray(off, off + bytes.length).some(b => b !== 0xff)) return errWRITE;   // nicht gelöscht
            if (block - 2 === this.corrupt) bytes[0] ^= 0x55;
            this.flash.set(bytes, off); this.blocks.push(block); return 0;
          };
        }
        this.state = State.dnloadSync;
        return;
      }
      default: this.stall(`Anfrage ${request}`);
    }
  }

  async controlIn(request: number, value: number, length: number) {
    if (this.gone) throw new Error('NetworkError: Gerät getrennt');
    switch (request) {
      case Req.GetStatus: {
        let poll = 0;
        if (this.state === State.manifestSync) {
          // Antwort „dfuMANIFEST“, danach springt der Chip in die Firmware und meldet sich vom Bus ab
          this.state = State.manifest; this.pending!(); this.pending = undefined;
        } else if (this.state === State.dnloadSync) {
          // erst „beschäftigt“ mit Wartezeit, wie der echte Bootloader
          this.state = State.dnBusy; poll = 7;
        } else if (this.state === State.dnBusy) {
          this.busyPolls++;
          const s = this.pending!(); this.pending = undefined;
          if (s) { this.status = s; this.state = State.error; } else this.state = State.dnloadIdle;
        }
        return new Uint8Array([this.status, poll, 0, 0, this.state, 0]);
      }
      case Req.GetState: return new Uint8Array([this.state]);
      case Req.Upload: {
        if (this.state !== State.dfuIdle && this.state !== State.uploadIdle) this.stall(`UPLOAD im Zustand ${this.state}`);
        if (value < 2) this.stall('UPLOAD-Befehle braucht der Flasher nicht');
        this.uploads.push({ block: value, length });
        this.state = State.uploadIdle;
        const off = this.pointer - FLASH_BASE + (value - 2) * length;   // wie AN3156: Blocknummer · wLength
        return this.flash.slice(off, off + length);
      }
      default: this.stall(`Anfrage ${request}`);
    }
  }
}

const layout = parseLayout(ALT_NAME);
const image = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
const noSleep = async () => {};

describe('DfuSe (STM32-ROM-Bootloader)', () => {
  it('Speicherbeschreibung der Alternate Setting lesen', () => {
    expect(layout).toEqual({ name: 'Internal Flash', segments: [{ start: FLASH_BASE, pages: 64, pageSize: 2048, readable: true, erasable: true, writable: true }] });
    const f4 = parseLayout('@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg');
    expect(f4.segments.map(s => [s.start.toString(16), s.pages, s.pageSize])).toEqual([['8000000', 4, 16384], ['8010000', 1, 65536], ['8020000', 7, 131072]]);
    const ob = parseLayout('@Option Bytes  /0x1FFF7800/01*048 e');
    expect([ob.segments[0].pageSize, ob.segments[0].readable, ob.segments[0].erasable, ob.segments[0].writable]).toEqual([48, true, false, true]);
    expect(() => parseLayout('Internal Flash')).toThrow(FlashError);
  });

  it('wTransferSize aus dem DFU-Funktionsdeskriptor, sonst 2048', () => {
    // Konfiguration (9) + Interface (9) + Funktionsdeskriptor (9, Typ 0x21, wTransferSize 1024)
    const cfg = new Uint8Array([9, 2, 27, 0, 1, 1, 0, 0x80, 50, 9, 4, 0, 0, 0, 0xfe, 1, 2, 4, 9, 0x21, 0x0b, 0xff, 0, 0x00, 0x04, 0x1a, 0x01]);
    expect(transferSizeOf(cfg)).toBe(1024);
    expect(transferSizeOf(cfg.subarray(0, 18))).toBe(2048);
  });

  it('Seiten zum Bereich; außerhalb des Flash und zu groß ist ein Fehler', () => {
    expect(DfuSe.pages(layout, FLASH_BASE, 1)).toEqual([FLASH_BASE]);
    expect(DfuSe.pages(layout, FLASH_BASE, 4097).length).toBe(3);
    expect(DfuSe.pages(layout, FLASH_BASE + 2047, 2)).toEqual([FLASH_BASE, FLASH_BASE + 2048]);
    expect(() => DfuSe.pages(layout, 0x20000000, 16)).toThrow(/liegt nicht im Flash/);
    expect(() => DfuSe.pages(layout, FLASH_BASE, PAGE * PAGES + 1)).toThrow(/größer als der Flash/);
    expect(() => DfuSe.pages(layout, FLASH_BASE, 0)).toThrow(FlashError);
  });

  it('flashen: Seiten löschen, Adresszeiger, Blöcke ab 2, Wartezeit, zurücklesen, Firmware starten', async () => {
    const dev = new FakeDfu(), img = image(5000), sleeps: number[] = [], steps = new Set<string>();
    let last = 0;
    const dfu = new DfuSe(dev, () => {}, async ms => { sleeps.push(ms); });
    await dfu.flash(img, { address: FLASH_BASE, layout, transferSize: PAGE }, (f, what) => { expect(f).toBeGreaterThanOrEqual(last); last = f; steps.add(what); });
    expect(last).toBe(1);
    expect([...steps]).toEqual(['Löschen', 'Schreiben', 'Prüfen']);
    expect(dev.erased).toEqual([FLASH_BASE, FLASH_BASE + 2048, FLASH_BASE + 4096]);
    expect(dev.blocks).toEqual([2, 3, 4]);
    expect(Array.from(dev.flash.subarray(0, 5000))).toEqual(Array.from(img));
    expect(dev.flash[5000]).toBe(0xff);
    expect(sleeps.length).toBeGreaterThan(0);
    expect(sleeps.every(ms => ms === 7)).toBe(true);   // bwPollTimeout des Geräts
    // Zurücklesen in ganzen Blöcken, Blocknummern ab 2
    expect(dev.uploads).toEqual([{ block: 2, length: PAGE }, { block: 3, length: PAGE }, { block: 4, length: PAGE }]);
    // Reihenfolge: erst alle Seiten löschen (Block 0, 5 Byte), dann Adresse, dann Daten
    const dn = dev.log.filter(l => l.startsWith(`OUT ${Req.Dnload}`));
    expect(dn.slice(0, 4)).toEqual(['OUT 1 0 5', 'OUT 1 0 5', 'OUT 1 0 5', 'OUT 1 0 5']);
    expect(dn.slice(4)).toEqual(['OUT 1 2 2048', 'OUT 1 3 2048', 'OUT 1 4 904', 'OUT 1 0 5']);
    expect(dev.state).toBe(State.dfuIdle);   // nach dem Prüfen abgebrochen: bereit für das Verlassen
    await dfu.leave();
    expect(dev.started).toBe(true);
    expect(dev.pointer).toBe(FLASH_BASE);
    expect(dev.log.slice(-2)).toEqual(['OUT 1 0 5', 'OUT 1 2 0']);
  });

  it('kleinere wTransferSize: mehr Blöcke, gleiche Adressen', async () => {
    const dev = new FakeDfu(1024), img = image(3000);
    await new DfuSe(dev, () => {}, noSleep).flash(img, { address: FLASH_BASE, layout, transferSize: 1024 });
    expect(dev.blocks).toEqual([2, 3, 4]);
    expect(Array.from(dev.flash.subarray(0, 3000))).toEqual(Array.from(img));
  });

  it('aus dem Fehlerzustand: DFU_CLRSTATUS, aus einem halben Upload: DFU_ABORT', async () => {
    const dev = new FakeDfu();
    dev.state = State.error; dev.status = errUNKNOWN;
    await new DfuSe(dev, () => {}, noSleep).idle();
    expect(dev.log).toContain(`OUT ${Req.ClrStatus} 0 0`);
    dev.state = State.uploadIdle;
    await new DfuSe(dev, () => {}, noSleep).idle();
    expect(dev.log).toContain(`OUT ${Req.Abort} 0 0`);
    expect(dev.state).toBe(State.dfuIdle);
  });

  it('Fehler des Bootloaders: Löschen, nicht gelöschte Seite, falsch geschriebener Block', async () => {
    const bad = new FakeDfu(); bad.badErase = 1;
    await expect(new DfuSe(bad, () => {}, noSleep).flash(image(5000), { address: FLASH_BASE, layout, transferSize: PAGE }))
      .rejects.toThrow('Löschen ab 0x08000800: Bootloader meldet errERASE');
    expect(bad.state).toBe(State.dfuIdle);   // Fehler gelöscht

    // Schreiben ohne Löschen (direkt über die Befehle): der Chip meldet errWRITE
    const dirty = new FakeDfu(); dirty.flash.fill(0);
    const dfu = new DfuSe(dirty, () => {}, noSleep);
    await dfu.setAddress(FLASH_BASE);
    await dirty.controlOut(Req.Dnload, 2, image(16));
    await expect(dfu.status().then(() => dfu.status())).resolves.toMatchObject({ status: errWRITE, state: State.error });

    const corrupt = new FakeDfu(); corrupt.corrupt = 1;
    await expect(new DfuSe(corrupt, () => {}, noSleep).flash(image(5000), { address: FLASH_BASE, layout, transferSize: PAGE }))
      .rejects.toThrow('Flash weicht ab bei 0x08000800');
  });

  it('Verlassen: Gerät verschwindet beim Start der Firmware, das ist kein Fehler', async () => {
    const dev = new FakeDfu();
    await new DfuSe(dev, () => {}, noSleep).leave(FLASH_BASE);
    expect(dev.started && dev.gone).toBe(true);
    // manche Chips sind schon weg, bevor DFU_GETSTATUS antwortet
    const early = new FakeDfu(), get = early.controlIn.bind(early);
    early.controlIn = async (r, v, n) => { if (early.state === State.manifestSync) { early.gone = true; throw new Error('NetworkError: Gerät getrennt'); } return get(r, v, n); };
    await expect(new DfuSe(early, () => {}, noSleep).leave()).resolves.toBeUndefined();
  });

  it('mitgelieferte Firmware: je Board ein Bild ab 0x08000000, Größe und MD5 stimmen, passt in den Flash', () => {
    const root = resolve(__dirname, '../public/firmware/stm32g431');
    if (!existsSync(root)) return;   // keine mitgeliefert (vor npm run copy:firmware:g431)
    const id = readdirSync(root).find(d => /^[0-9a-f]{8}$/.test(d))!, dir = resolve(root, id);
    const m = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
    expect(m.firmware).toBe(`${m.version} ${id}`);
    expect(m.files.map((f: { board: string }) => f.board).sort()).toEqual(['stm32g431-mini', 'stm32g431-weact']);
    for (const f of m.files) {
      const data = readFileSync(resolve(dir, f.name));
      expect([f.offset, data.length, createHash('md5').update(data).digest('hex')]).toEqual([FLASH_BASE, f.size, f.md5]);
      expect(DfuSe.pages(layout, FLASH_BASE, data.length).length).toBe(Math.ceil(data.length / PAGE));
      // Vektortabelle: Stack im SRAM (32 KB ab 0x20000000), Reset-Handler im Flash (Thumb)
      const sp = data.readUInt32LE(0), reset = data.readUInt32LE(4);
      expect(sp > 0x20000000 && sp <= 0x20008000).toBe(true);
      expect(reset >= FLASH_BASE && reset < FLASH_BASE + data.length && (reset & 1) === 1).toBe(true);
    }
  });

  // ROM-Bootloader des STM32G431 (AN2606): ein DFU-Interface mit vier Alternate Settings; Chrome/Edge unter Windows
  // liefern dafür interfaceName = null, die Namen kommen dann aus den String-Deskriptoren 4…7
  const G431_NAMES = ['@Internal Flash   /0x08000000/64*02Kg', '@Option Bytes   /0x1FFF7800/01*048 e',
    '@OTP Memory   /0x1FFF7000/01*0001Ke', '@Device Feature/0xFFFF0000/01*004 e'];
  const g431Config = () => {
    const alts = G431_NAMES.flatMap((_, k) => [9, 4, 0, k, 0, 0xfe, 1, 2, 4 + k]);
    const func = [9, 0x21, 0x0b, 0xff, 0, 0x00, 0x08, 0x1a, 0x01];   // wTransferSize 2048
    const total = 9 + alts.length + func.length;
    return new Uint8Array([9, 2, total & 0xff, total >> 8, 1, 1, 0, 0xc0, 50, ...alts, ...func]);
  };
  const utf16 = (t: string) => new Uint8Array([2 + 2 * t.length, 3, ...[...t].flatMap(c => [c.charCodeAt(0), 0])]);

  it('Deskriptoren des G431: Interfaces, Namen, Flash-Bereich', () => {
    const itfs = interfacesOf(g431Config());
    expect(itfs.map(i => [i.itf, i.alt, i.cls, i.sub, i.iName])).toEqual([[0, 0, 0xfe, 1, 4], [0, 1, 0xfe, 1, 5], [0, 2, 0xfe, 1, 6], [0, 3, 0xfe, 1, 7]]);
    expect(stringOf(utf16(G431_NAMES[0]))).toBe(G431_NAMES[0]);
    expect(transferSizeOf(g431Config())).toBe(2048);
    const pick = pickFlash(G431_NAMES.map((name, alt) => ({ alt, name })).reverse());
    expect(pick?.alt).toBe(0);
    expect(pick?.layout.segments[0]).toMatchObject({ start: FLASH_BASE, pages: 64, pageSize: 2048, writable: true });
    // ohne „Internal Flash“ im Namen: der Bereich ab 0x08000000
    expect(pickFlash([{ alt: 2, name: '@Flash /0x08000000/64*02Kg' }, { alt: 1, name: '@OTP /0x1FFF7000/01*0001Ke' }])?.alt).toBe(2);
    expect(pickFlash([{ alt: 0, name: '' }])).toBeUndefined();
  });

  it('webUsbDfu: Namen über String-Deskriptoren, wenn der Browser keine liefert', async () => {
    const calls: string[] = [];
    const alternates = G431_NAMES.map((_, k) => ({ alternateSetting: k, interfaceClass: 0xfe, interfaceSubclass: 1, interfaceName: null }));
    const device = {
      configuration: { interfaces: [{ interfaceNumber: 0, alternates }] },
      async open() { calls.push('open'); }, async close() { calls.push('close'); },
      async selectConfiguration() {}, async claimInterface(i: number) { calls.push(`claim ${i}`); },
      async releaseInterface() {}, async selectAlternateInterface(i: number, a: number) { calls.push(`alt ${i} ${a}`); },
      async controlTransferIn(p: USBControlTransferParameters, length: number) {
        const data = p.value === 0x0200 ? g431Config() : utf16(G431_NAMES[(p.value & 0xff) - 4]);
        calls.push(`get ${p.value.toString(16)} ${p.index}`);
        return { status: 'ok', data: new DataView(data.buffer, 0, Math.min(length, data.length)) };
      },
    } as unknown as USBDevice;
    const r = await webUsbDfu(device);
    expect(r.layout.name).toBe('Internal Flash');
    expect(r.transferSize).toBe(2048);
    expect(calls).toEqual(['open', 'claim 0', 'get 200 0', 'get 304 1033', 'get 305 1033', 'get 306 1033', 'get 307 1033']);
    // ohne Flash-Bereich: Fehler nennt, was das Gerät gemeldet hat
    alternates.splice(0, 1);
    await expect(webUsbDfu(device)).rejects.toThrow(/Kein DFU-Bereich.*1: @Option Bytes/);
  });

  it('Treiberhelfer für Windows liegt bei und der Dialog verlinkt ihn', () => {
    const exe = resolve(__dirname, '../public/tools/matperfekt-g431-treiber.exe');
    expect(existsSync(exe)).toBe(true);
    const bytes = readFileSync(exe);
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('MZ');                  // Windows-Programm
    expect(bytes.includes(Buffer.from('requireAdministrator'))).toBe(true);       // fragt nach Administratorrechten
    expect(readFileSync(resolve(__dirname, '../src/ui/firmware-dialog.ts'), 'utf8')).toContain('href="tools/matperfekt-g431-treiber.exe"');
  });
});
