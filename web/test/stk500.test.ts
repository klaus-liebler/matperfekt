// Firmware auf den Arduino Mega über den eingebauten Arduino-Bootloader (STK500v2-Protokoll, wie avrdude -c wiring),
// geprüft gegen eine Nachbildung des Bootloaders: Rahmen, Reset und Anmelden, Signatur, seitenweises Schreiben mit
// erweiterter Adresse (über 128 KB), Zurücklesen, Fehlerfälle. Intel-HEX wie aus avr-objcopy.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MEGA2560, parseHex, Stk500, StkDecoder, stkFrame, STK } from '../src/hw/stk500';
import type { Transport } from '../src/hw/esp-flasher';

/** Bootloader des Mega: antwortet erst nach einem Reset (DTR), schreibt Seiten an die geladene Adresse */
class FakeBootloader implements Transport {
  flash = new Uint8Array(MEGA2560.flash + 0x2000).fill(0xff);
  out: Uint8Array[] = [];
  awake = false; started = false; addr = 0; resets = 0;
  signature = MEGA2560.signature;
  /** Seite, deren Schreiben schiefgeht (Zurücklesen findet es) */
  broken = -1;
  private dec = new StkDecoder();
  async setSignals(s: { dataTerminalReady?: boolean }) { if (s.dataTerminalReady === false) { this.resets++; this.awake = true; } }
  async write(data: Uint8Array) { this.dec.push(data, (seq, b) => { if (this.awake) this.answer(seq, b); }); }
  async read(ms: number) { const f = this.out.shift(); if (!f) await new Promise(r => setTimeout(r, Math.min(ms, 5))); return f ?? new Uint8Array(); }
  private reply(seq: number, ...body: number[]) {
    const f = stkFrame(seq, body);
    // in Stücken, wie über USB
    for (let i = 0; i < f.length; i += 7) this.out.push(f.subarray(i, i + 7));
  }
  private answer(seq: number, b: Uint8Array) {
    switch (b[0]) {
      case STK.SignOn: return this.reply(seq, STK.SignOn, 0, 8, ...new TextEncoder().encode('AVRISP_2'));
      case STK.ReadSignature: return this.reply(seq, b[0], 0, this.signature[b[4]], 0);
      case STK.EnterProgmode: return this.reply(seq, b[0], 0);
      case STK.LoadAddress: {
        expect(b[1] & 0x80).toBe(0x80);   // erweiterte Adresse wie avrdude
        this.addr = ((b[1] & 0x7f) << 24 | b[2] << 16 | b[3] << 8 | b[4]) * 2;
        return this.reply(seq, b[0], 0);
      }
      case STK.ProgramFlash: {
        const n = b[1] << 8 | b[2], data = b.subarray(10, 10 + n);
        if (this.addr / MEGA2560.page !== this.broken) this.flash.set(data, this.addr);
        this.addr += n;
        return this.reply(seq, b[0], 0);
      }
      case STK.ReadFlash: {
        const n = b[1] << 8 | b[2];
        const r = this.reply(seq, b[0], 0, ...this.flash.subarray(this.addr, this.addr + n), 0);
        this.addr += n;
        return r;
      }
      case STK.LeaveProgmode: this.started = true; return this.reply(seq, b[0], 0);
      default: return this.reply(seq, b[0], 0xc0);   // STATUS_CMD_FAILED
    }
  }
}

const hexLine = (type: number, addr: number, data: number[]) => {
  const b = [data.length, addr >> 8, addr & 0xff, type, ...data];
  return ':' + [...b, (256 - (b.reduce((s, x) => s + x, 0) & 0xff)) & 0xff].map(x => x.toString(16).padStart(2, '0').toUpperCase()).join('');
};

describe('Arduino-Bootloader (STK500v2) über Web Serial', () => {
  it('Rahmen: Start 0x1B, Folgenummer, Länge, Token, XOR-Prüfsumme; der Decoder überspringt Müll und kaputte Rahmen', () => {
    const f = stkFrame(7, [STK.SignOn]);
    expect([...f]).toEqual([0x1b, 7, 0, 1, 0x0e, 1, 0x1b ^ 7 ^ 1 ^ 0x0e ^ 1]);
    const got: number[][] = [], bad = stkFrame(8, [1, 2]);
    bad[bad.length - 1] ^= 0xff;
    new StkDecoder().push(new Uint8Array([0x41, 0x42, ...bad, ...f]), (seq, b) => got.push([seq, ...b]));
    expect(got).toEqual([[7, 1]]);
  });

  it('Intel-HEX: Daten, erweiterte Adresse (über 64 KB), Lücken 0xFF; Prüfsumme und Ende werden geprüft', () => {
    const text = [hexLine(0, 0, [1, 2, 3]), hexLine(0, 8, [9]), hexLine(4, 0, [0, 1]), hexLine(0, 2, [0xaa]), hexLine(1, 0, [])].join('\r\n');
    const img = parseHex(text);
    expect(img.length).toBe(0x10003);
    expect([...img.subarray(0, 9)]).toEqual([1, 2, 3, 0xff, 0xff, 0xff, 0xff, 0xff, 9]);
    expect(img[0x10002]).toBe(0xaa);
    expect(() => parseHex(hexLine(0, 0, [1]))).toThrow('Endsatz');
    expect(() => parseHex(hexLine(0, 0, [1]).slice(0, -2) + '00\n' + hexLine(1, 0, []))).toThrow('Prüfsumme');
  });

  it('mitgelieferte Firmware: Intel-HEX passt unter den Bootloader, beginnt mit dem Reset-Vektor, md5 im Manifest', () => {
    const root = resolve(__dirname, '../public/firmware/mega2560');
    const dirs = readdirSync(root);
    expect(dirs).toHaveLength(1);
    const dir = resolve(root, dirs[0]);
    const manifest = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
    expect(manifest.firmware).toMatch(/^\d{4}\.\d+\.\d+ [0-9a-f]{8}$/);
    expect(manifest.firmware.endsWith(dirs[0])).toBe(true);
    const img = parseHex(readFileSync(resolve(dir, manifest.files[0].name), 'utf8'));
    expect(img.length).toBeGreaterThan(4096);
    expect(img.length).toBeLessThanOrEqual(MEGA2560.flash);
    expect([img[0], img[1] & 0xfe]).toEqual([0x0c, 0x94]); // jmp __init
  });

  it('Reset, Anmelden, Signatur, Schreiben über 128 KB hinaus, Zurücklesen, Start der Firmware', async () => {
    const bl = new FakeBootloader(), log: string[] = [], steps: string[] = [];
    const image = Uint8Array.from({ length: 0x20000 + 300 }, (_, i) => (i * 7) & 0xff);
    const stk = new Stk500(bl, s => log.push(s));
    expect(await stk.connect()).toBe('AVRISP_2');
    expect(bl.resets).toBe(1);
    await stk.flash(image, (f, what) => { if (steps.at(-1) !== what) steps.push(what); });
    await stk.leave();
    expect([...bl.flash.subarray(0, image.length)]).toEqual([...image]);
    expect(bl.flash[image.length]).toBe(0xff);   // Rest der letzten Seite
    expect(steps).toEqual(['Schreiben', 'Prüfen']);
    expect(bl.started).toBe(true);
    expect(log.at(-1)).toBe(`${image.length} Byte geschrieben und geprüft`);
  }, 20000);

  it('Fehler: kein Bootloader, falscher Chip, Abweichung beim Prüfen, zu groß', async () => {
    const silent = new FakeBootloader();
    silent.setSignals = async () => {};   // Reset kommt nicht an
    await expect(new Stk500(silent).connect(2)).rejects.toThrow('Kein Bootloader gefunden');

    const uno = new FakeBootloader();
    uno.signature = [0x1e, 0x95, 0x0f];
    const s1 = new Stk500(uno);
    await s1.connect();
    await expect(s1.flash(new Uint8Array(10))).rejects.toThrow('Kein ATmega2560 (Signatur 1e 95 0f)');

    const flaky = new FakeBootloader();
    flaky.broken = 1;
    const s2 = new Stk500(flaky);
    await s2.connect();
    await expect(s2.flash(new Uint8Array(600).fill(1))).rejects.toThrow('Seite 1 (Adresse 0x100) weicht ab');

    await expect(s2.flash(new Uint8Array(MEGA2560.flash + 1))).rejects.toThrow('zu groß');
  });
});
