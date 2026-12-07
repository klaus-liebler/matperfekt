// Firmware auf einen Arduino Mega 2560 flashen, direkt aus dem Browser über Web Serial (wie avrdude -c wiring):
// Nach dem Reset (DTR) wartet der Bootloader des Mega etwa eine Sekunde auf STK500v2-Nachrichten. Geschrieben wird
// seitenweise (256 Byte), danach liest der Flasher alles zurück und vergleicht. LEAVE_PROGMODE startet die Firmware.
// Protokoll: Atmel AVR068 „STK500 Communication Protocol“; Gegenstück im Test: test/stk500.test.ts (Nachbildung des Bootloaders).
import type { Transport } from './esp-flasher';

export const STK = { SignOn: 0x01, LoadAddress: 0x06, EnterProgmode: 0x10, LeaveProgmode: 0x11, ProgramFlash: 0x13, ReadFlash: 0x14, ReadSignature: 0x1b } as const;
const START = 0x1b, TOKEN = 0x0e, OK = 0x00;
/** ATmega2560: Signatur, Größe des Flash ohne Bootloader (8 KB oben), Seitengröße */
export const MEGA2560 = { signature: [0x1e, 0x98, 0x01], flash: 0x40000 - 0x2000, page: 256 };

/** Eine Nachricht: Start, Folgenummer, Länge, Token, Inhalt, XOR-Prüfsumme über alles davor */
export function stkFrame(seq: number, body: ArrayLike<number>): Uint8Array {
  const f = new Uint8Array(6 + body.length);
  f.set([START, seq & 0xff, body.length >> 8, body.length & 0xff, TOKEN]);
  f.set(body, 5);
  f[f.length - 1] = f.subarray(0, -1).reduce((c, b) => c ^ b, 0);
  return f;
}

/** Setzt Antworten aus beliebigen Stücken zusammen; Müll davor (z. B. Ausgaben der alten Firmware) fällt weg */
export class StkDecoder {
  private buf: number[] = [];
  push(chunk: Uint8Array, out: (seq: number, body: Uint8Array) => void) {
    for (const b of chunk) {
      if (!this.buf.length && b !== START) continue;
      this.buf.push(b);
      if (this.buf.length === 5 && this.buf[4] !== TOKEN) { this.buf = []; continue; }
      if (this.buf.length < 5) continue;
      const n = this.buf[2] << 8 | this.buf[3];
      if (this.buf.length < 6 + n) continue;
      const f = this.buf;
      this.buf = [];
      if (f.slice(0, -1).reduce((c, x) => c ^ x, 0) === f[f.length - 1]) out(f[1], new Uint8Array(f.slice(5, 5 + n)));
    }
  }
}

/** Intel-HEX (Ausgabe von avr-objcopy) als Speicherbild ab Adresse 0, Lücken 0xFF */
export function parseHex(text: string): Uint8Array {
  const parts: { at: number; data: number[] }[] = [];
  let base = 0, end = 0, done = false;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (done) throw new Error(`Intel-HEX: Daten nach dem Ende (Zeile ${i + 1})`);
    if (!/^:([0-9a-fA-F]{2}){5,}$/.test(line)) throw new Error(`Intel-HEX: Zeile ${i + 1} ist ungültig`);
    const b = line.slice(1).match(/../g)!.map(h => parseInt(h, 16));
    if (b.length !== b[0] + 5) throw new Error(`Intel-HEX: falsche Länge in Zeile ${i + 1}`);
    if (b.reduce((s, x) => s + x, 0) & 0xff) throw new Error(`Intel-HEX: Prüfsumme falsch in Zeile ${i + 1}`);
    const addr = b[1] << 8 | b[2], data = b.slice(4, -1);
    switch (b[3]) {
      case 0: parts.push({ at: base + addr, data }); end = Math.max(end, base + addr + data.length); break;
      case 1: done = true; break;
      case 2: base = (data[0] << 8 | data[1]) * 16; break;
      case 4: base = (data[0] << 8 | data[1]) * 65536; break;
      case 3: case 5: break;   // Startadresse: für den Bootloader ohne Bedeutung
      default: throw new Error(`Intel-HEX: unbekannter Satz ${b[3]} in Zeile ${i + 1}`);
    }
  }
  if (!done) throw new Error('Intel-HEX: Endsatz fehlt (Datei abgeschnitten?)');
  const image = new Uint8Array(end).fill(0xff);
  for (const p of parts) image.set(p.data, p.at);
  return image;
}

export class Stk500 {
  private seq = 0;
  private decoder = new StkDecoder();
  private inbox: { seq: number; body: Uint8Array }[] = [];
  constructor(private io: Transport, private log: (s: string) => void = () => {}) {}

  /** Nachricht schicken und auf die Antwort mit derselben Folgenummer warten */
  async command(body: ArrayLike<number>, ms = 500): Promise<Uint8Array> {
    const seq = this.seq = (this.seq + 1) & 0xff;
    this.inbox = [];
    await this.io.write(stkFrame(seq, body));
    for (const end = performance.now() + ms; performance.now() < end;) {
      const got = this.inbox.find(m => m.seq === seq);
      if (got) {
        if (got.body[0] !== body[0] || got.body[1] !== OK) throw new Error(`Bootloader lehnt Befehl 0x${body[0].toString(16)} ab (Status 0x${(got.body[1] ?? 0).toString(16)})`);
        return got.body;
      }
      const chunk = await this.io.read(Math.max(1, end - performance.now()));
      this.decoder.push(chunk, (s, b) => this.inbox.push({ seq: s, body: b }));
    }
    throw new Error('Bootloader antwortet nicht');
  }

  /** Reset über DTR/RTS, dann SIGN_ON, bis der Bootloader antwortet. Liefert seinen Namen (Mega: „AVRISP_2“) */
  async connect(tries = 8): Promise<string> {
    for (let k = 0; k < tries; k++) {
      if (k % 4 === 0 && this.io.setSignals) {
        await this.io.setSignals({ dataTerminalReady: false, requestToSend: false });
        await new Promise(r => setTimeout(r, 100));
        await this.io.setSignals({ dataTerminalReady: true, requestToSend: true });
        await new Promise(r => setTimeout(r, 50));
      }
      try {
        const b = await this.command([STK.SignOn], 300);
        const name = new TextDecoder().decode(b.subarray(3, 3 + b[2]));
        this.log(`Bootloader: ${name}`);
        return name;
      } catch { /* weiter versuchen */ }
    }
    throw new Error('Kein Bootloader gefunden. Ist es ein Arduino Mega 2560? Sonst kurz RESET drücken und gleich noch einmal versuchen');
  }

  async signature(): Promise<number[]> {
    const sig: number[] = [];
    for (let i = 0; i < 3; i++) sig.push((await this.command([STK.ReadSignature, 0, 0x30, 0, i, 0]))[2]);
    return sig;
  }

  /** Wortadresse; Bit 31 = „erweitert“ (über 128 KB, wie avrdude) */
  private address(byte: number) {
    const w = (byte >>> 1) | 0x80000000;
    return this.command([STK.LoadAddress, w >>> 24 & 0xff, w >>> 16 & 0xff, w >>> 8 & 0xff, w & 0xff]);
  }

  /** Schreibt das Bild ab Adresse 0, liest es zurück und vergleicht; progress 0…1 (erst Schreiben, dann Prüfen) */
  async flash(image: Uint8Array, progress: (f: number, what: string) => void = () => {}) {
    const { page, flash, signature } = MEGA2560;
    if (image.length > flash) throw new Error(`Firmware ist zu groß: ${image.length} Byte, Platz ${flash}`);
    const sig = await this.signature();
    if (sig.some((b, i) => b !== signature[i])) throw new Error(`Kein ATmega2560 (Signatur ${sig.map(b => b.toString(16).padStart(2, '0')).join(' ')}). Nur der Arduino Mega 2560 wird unterstützt`);
    await this.command([STK.EnterProgmode, 200, 100, 25, 32, 0, 0x53, 3, 0xac, 0x53, 0, 0]);
    const pages = Math.ceil(image.length / page);
    for (let p = 0; p < pages; p++) {
      const data = new Uint8Array(page).fill(0xff);
      data.set(image.subarray(p * page, (p + 1) * page));
      await this.address(p * page);
      await this.command([STK.ProgramFlash, page >> 8, page & 0xff, 0xc1, 10, 0x40, 0x4c, 0x20, 0, 0, ...data], 1000);
      progress((p + 1) / pages / 2, 'Schreiben');
    }
    for (let p = 0; p < pages; p++) {
      await this.address(p * page);
      const got = (await this.command([STK.ReadFlash, page >> 8, page & 0xff, 0x20], 1000)).subarray(2, 2 + page);
      const want = image.subarray(p * page, (p + 1) * page);
      if (want.some((b, i) => got[i] !== b)) throw new Error(`Prüfen: Seite ${p} (Adresse 0x${(p * page).toString(16)}) weicht ab`);
      progress(0.5 + (p + 1) / pages / 2, 'Prüfen');
    }
    this.log(`${image.length} Byte geschrieben und geprüft`);
  }

  /** Programmiermodus verlassen: Der Bootloader startet die Firmware */
  async leave() { await this.command([STK.LeaveProgmode, 1, 1]); }
}
