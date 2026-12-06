// Flashen aus dem Browser (src/hw/esp-flasher.ts) gegen einen nachgebildeten ROM-Bootloader des ESP32-S3: SLIP, SYNC,
// Chip-Erkennung, komprimiertes Schreiben, MD5-Prüfung, Watchdog-Neustart. Dazu die Fassung aus dem mitgelieferten
// App-Bild und der Vergleich mit der Fassung auf dem Gerät.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appVersion, checksum, EspLoader, firmwareState, md5, Op, SlipDecoder, slipEncode, type FirmwareManifest, type Transport } from '../src/hw/esp-flasher';

/** ROM-Bootloader im Speicher: Flash 4 MB, antwortet wie der echte (4 Statusbytes) */
class FakeRom implements Transport {
  flash = new Uint8Array(4 << 20).fill(0xff);
  regs = new Map<number, number>();
  synced = false; chipId = 9; badChecksums = 0; corrupt = false; asleep = 0;
  private out: Uint8Array[] = [];
  private slip = new SlipDecoder();
  private defl?: { offset: number; erase: number; chunks: Uint8Array[] };

  async write(data: Uint8Array) { const frames: Uint8Array[] = []; this.slip.push(data, f => frames.push(f)); for (const f of frames) await this.handle(f); }
  async read(ms: number) { if (!this.out.length) { await new Promise(r => setTimeout(r, Math.min(ms, 5))); return new Uint8Array(); } return this.out.shift()!; }
  async setSignals() { this.asleep = 0; }

  private reply(op: number, value = 0, data = new Uint8Array(), status = 0, error = 0) {
    const p = new Uint8Array(8 + data.length + 4), v = new DataView(p.buffer);
    v.setUint8(0, 1); v.setUint8(1, op); v.setUint16(2, data.length + 4, true); v.setUint32(4, value, true);
    p.set(data, 8); p[8 + data.length] = status; p[9 + data.length] = error;
    const enc = slipEncode(p);
    this.out.push(enc.subarray(0, 7), enc.subarray(7)); // in Stücken wie über USB
  }

  private async handle(f: Uint8Array) {
    const v = new DataView(f.buffer, f.byteOffset), op = f[1], len = v.getUint16(2, true), chk = v.getUint32(4, true), d = f.subarray(8, 8 + len);
    const w = (i: number) => new DataView(d.buffer, d.byteOffset).getUint32(4 * i, true);
    if (this.asleep > 0) { this.asleep--; return; }      // braucht erst eine Reset-Folge
    if (op === Op.Sync) { this.synced = true; for (let i = 0; i < 3; i++) this.reply(op); return; }
    if (!this.synced) return;
    switch (op) {
      case Op.SecurityInfo: { const b = new Uint8Array(20); new DataView(b.buffer).setUint32(12, this.chipId, true); this.reply(op, 0, b); return; }
      case Op.ReadReg: this.reply(op, this.regs.get(w(0)) ?? 0); return;
      case Op.WriteReg: this.regs.set(w(0), (this.regs.get(w(0)) ?? 0) & ~w(2) | (w(1) & w(2))); this.reply(op); return;
      case Op.SpiAttach: case Op.SpiSetParams: this.reply(op); return;
      case Op.DeflBegin: this.defl = { erase: w(0), offset: w(3), chunks: [] }; this.flash.fill(0xff, w(3), w(3) + w(0)); this.reply(op); return;
      case Op.DeflData: {
        const data = d.subarray(16, 16 + w(0));
        if (checksum(data) !== chk) { this.badChecksums++; this.reply(op, 0, new Uint8Array(), 1, 0x07); return; }
        this.defl!.chunks.push(data.slice());
        // alles bisher Gesendete entpacken (der echte ROM entpackt fortlaufend)
        const all = new Uint8Array(this.defl!.chunks.reduce((n, c) => n + c.length, 0)); let o = 0;
        for (const c of this.defl!.chunks) { all.set(c, o); o += c.length; }
        try {
          const plain = new Uint8Array(await new Response(new Blob([all]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
          this.flash.set(plain, this.defl!.offset);
          if (this.corrupt) this.flash[this.defl!.offset] ^= 1;
        } catch { /* noch nicht vollständig */ }
        this.reply(op); return;
      }
      case Op.Md5: this.reply(op, 0, new TextEncoder().encode(md5(this.flash.subarray(w(0), w(0) + w(1))))); return;
      default: this.reply(op, 0, new Uint8Array(), 1, 0x05);
    }
  }
}

describe('Bausteine', () => {
  it('SLIP hin und zurück, auch zerstückelt', () => {
    const p = new Uint8Array([1, 0xc0, 2, 0xdb, 3]), enc = slipEncode(p);
    expect([...enc]).toEqual([0xc0, 1, 0xdb, 0xdc, 2, 0xdb, 0xdd, 3, 0xc0]);
    const got: Uint8Array[] = [], dec = new SlipDecoder();
    for (const b of [...enc, ...enc]) dec.push(new Uint8Array([b]), f => got.push(f));
    expect(got.map(f => [...f])).toEqual([[...p], [...p]]);
  });
  it('MD5 und Prüfsumme', () => {
    expect(md5(new Uint8Array())).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5(new TextEncoder().encode('abc'))).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe('9e107d9d372bb6826bd81d3542a419d6');
    expect(checksum(new Uint8Array([0xef]))).toBe(0);
  });
  it('Fassungen vergleichen', () => {
    expect(firmwareState(undefined, '2026.12.6 1a2b3c4d')).toBe('missing');
    expect(firmwareState('2026.12.6 1a2b3c4d', '2026.12.6 1a2b3c4d')).toBe('same');
    expect(firmwareState('2026.11.30 aaaaaaaa', '2026.12.6 1a2b3c4d')).toBe('older');
    expect(firmwareState('2026.12.10 aaaaaaaa', '2026.12.6 1a2b3c4d')).toBe('newer');
    expect(firmwareState('2026.12.6 aaaaaaaa', '2026.12.6 1a2b3c4d')).toBe('other');
  });
  it('mitgelieferte Firmware: Manifest passt zu den Bildern und zur Fassung im App-Bild', () => {
    const root = resolve(import.meta.dirname, '../public/firmware/esp32s3'), [id] = readdirSync(root);
    const m = JSON.parse(readFileSync(resolve(root, id, 'manifest.json'), 'utf8')) as FirmwareManifest;
    expect(m.chip).toBe('ESP32-S3');
    expect(m.files.map(f => f.offset)).toEqual([0, 0x8000, 0x10000]);
    for (const f of m.files) { const data = readFileSync(resolve(root, id, f.name)); expect(data.length).toBe(f.size); expect(md5(data)).toBe(f.md5); }
    const app = appVersion(readFileSync(resolve(root, id, m.files[2].name)));
    expect(app).toEqual({ version: m.version, id });
    expect(m.firmware).toBe(`${m.version} ${id}`);
    expect(appVersion(new Uint8Array(300))).toBeUndefined();
  });
});

describe('Flashen über den ROM-Bootloader', () => {
  const parts = [
    { offset: 0, name: 'bootloader.bin', data: new Uint8Array(21056).map((_, i) => (i * 7) & 255) },
    { offset: 0x10000, name: 'app.bin', data: new Uint8Array(70000).map((_, i) => (i % 251 === 0 ? 0xc0 : i % 13)) },
  ];

  it('erkennt den Chip, schreibt komprimiert, prüft per MD5 und startet neu', async () => {
    const rom = new FakeRom(), progress: number[] = [];
    const esp = new EspLoader(rom);
    expect(await esp.connect()).toBe('ESP32-S3');
    await esp.flash(parts, f => progress.push(f));
    for (const p of parts) expect(rom.flash.subarray(p.offset, p.offset + p.data.length)).toEqual(p.data);
    expect(progress.at(-1)).toBeCloseTo(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    rom.regs.set(0x6000812c, 1); // „Bootloader beim nächsten Start“
    await esp.reboot();
    expect(rom.regs.get(0x6000812c)).toBe(0);
    expect(rom.regs.get(0x60008098)! >>> 0).toBe(((1 << 31) | (5 << 28) | (1 << 8) | 2) >>> 0);
    expect(rom.badChecksums).toBe(0);
  }, 30000);

  it('braucht der Bootloader eine Reset-Folge, versucht es weiter', async () => {
    const rom = new FakeRom(); rom.asleep = 100;
    expect(await new EspLoader(rom).connect()).toBe('ESP32-S3');
  }, 30000);

  it('Fehler: anderer Chip, kein Bootloader, falsche Prüfsumme im Flash', async () => {
    const c6 = new FakeRom(); c6.chipId = 13;
    const esp = new EspLoader(c6);
    expect(await esp.connect()).toBe('ESP32-C6');
    await expect(esp.flash(parts)).rejects.toThrow(/Gefunden: ESP32-C6.*nur für den ESP32-S3/);
    const dead: Transport = { write: async () => {}, read: async ms => { await new Promise(r => setTimeout(r, Math.min(ms, 20))); return new Uint8Array(); } };
    await expect(new EspLoader(dead).connect(1)).rejects.toThrow(/BOOT gedrückt halten, RESET kurz drücken/);
    const bad = new FakeRom(); bad.corrupt = true;
    const e2 = new EspLoader(bad); await e2.connect();
    await expect(e2.flash(parts)).rejects.toThrow(/bootloader.bin: Prüfsumme im Flash falsch/);
  }, 30000);
});
