// Logikanalysatoren mit Cypress EZ-USB FX2LP (Saleae-Nachbau, 0925:3881) über WebUSB.
// Der Chip hat keine Firmware im Speicher: Der Browser schreibt sie bei jeder Aufnahme ins RAM (Vendor-Request 0xA0).
// Eigene kleine Firmware, geschrieben nach dem Handbuch „EZ-USB Technical Reference Manual“ (001-13670 Rev. *G, kurz TRM),
// kein Code aus sigrok/fx2lafw (GPL). Unterschied zu fx2lafw: Das Gerät meldet sich nicht neu an (RENUM = 0). Es bleibt das
// „Default USB Device“ (TRM 3.3 und 3.6), dessen Alternate Setting 1 den Bulk-IN-Endpunkt 6 mit 512 Byte schon hat. Damit
// genügen eine WebUSB-Freigabe und ein Treiber für 0925:3881.

export const FX2_FILTERS: USBDeviceFilter[] = [
  { vendorId: 0x0925, productId: 0x3881 }, // Saleae Logic und Nachbauten
  { vendorId: 0x04b4, productId: 0x8613 }, // FX2LP ohne EEPROM (TRM Tabelle 3-3)
];
export const FX2_NONE_HINT = 'Kein Logikanalysator ausgewählt. Fehlt er in der Liste: USB-Kabel prüfen; unter Windows einmalig den Treiberhelfer starten (Link „Windows-Treiber“).';

export const RATES = [20e3, 25e3, 50e3, 100e3, 200e3, 250e3, 500e3, 1e6, 2e6, 3e6, 4e6, 6e6, 8e6, 12e6, 16e6, 24e6];
export const PACKET = 512;
/** So viele Bytes am Anfang jeder Aufnahme verwerfen: Volle Pakete der vorigen überleben FIFORESET, am Gerät gemessen (30.12.2026). Vier passen in den FIFO. */
export const LEFTOVER = 4 * PACKET;
const EP = 6;
const CPUCS = 0xe600, STATUS = 0xe000;
/** Merker der Firmware in STATUS */
export const Fx2State = { Ready: 1, Running: 2, Full: 3 } as const;

/** Takt des GPIF und Takte je Abtastwert: 48 oder 30 MHz, 2 … 1537 Takte (6 Wartezustände zu 256 und der Entscheidungszustand) */
export function timing(rate: number): { fast: boolean; ticks: number } {
  for (const fast of [true, false]) {
    const ticks = (fast ? 48e6 : 30e6) / rate;
    if (Number.isInteger(ticks) && ticks >= 2 && ticks <= 6 * 256 + 1) return { fast, ticks };
  }
  throw new Error(`Abtastrate ${rate} Hz geht mit diesem Gerät nicht`);
}

/** GPIF-Wellenform 0 (TRM 10.3.4): warten, dann abtasten und, solange der FIFO nicht voll ist, von vorn.
 *  clock: CTL-Ausgänge, die in der ersten Hälfte jeder Periode high sind (Takt für einen Wandler) */
export function waveform(ticks: number, clock = 0): Uint8Array {
  const w = new Uint8Array(32);
  let s = 0;
  const wait = (n: number, out: number) => { for (let rest = n; rest > 0; rest -= 256) { w[16 + s] = out; w[s++] = Math.min(rest, 256) & 0xff; } }; // Länge, 0 heißt 256; Opcode 0: nur warten
  if (clock) { wait(ticks >> 1, clock); wait(ticks - 1 - (ticks >> 1), 0); } else wait(ticks - 1, 0);
  w[s] = 7 << 3 | 0;        // Verzweigung: FIFO voll → Zustand 7 (Idle), sonst → Zustand 0
  w[8 + s] = 0b11;          // DATA: Bus abtasten, DP: Entscheidungszustand
  w[24 + s] = 6 << 3 | 6;   // Bedingung: FIFO-Flag UND FIFO-Flag (EP6GPIFFLGSEL: voll)
  return w;
}

/** Abweichungen für andere Geräte mit FX2LP */
export interface FirmwareOptions {
  /** 16 Bit je Abtastwert: Port B, dann Port D */
  wide?: boolean;
  /** CTL-Ausgänge mit dem Abtasttakt (Bit k: CTLk) */
  clock?: number;
  /** 8051-Code vor dem Einrichten des GPIF: Ports, Timer */
  setup?: number[];
  /** Interruptroutine für Timer 2, höchstens 24 Byte (TRM Tabelle 4-1: Adresse 0x2B) */
  timer2?: number[];
}

/**
 * Firmware für eine Abtastrate als 8051-Code ab Adresse 0. Ablauf: Register setzen, warten, bis der Rechner Daten abholen
 * will (IN-NAK an EP6), GPIF starten, warten, bis er steht (FIFO voll: der Rechner kam nicht nach), Merker setzen, Ende.
 */
export function firmware(rate: number, { wide = false, clock = 0, setup = [], timer2 }: FirmwareOptions = {}): Uint8Array<ArrayBuffer> {
  const { fast, ticks } = timing(rate), code: number[] = [];
  // MOV DPTR,#a; MOV A,#v; MOVX @DPTR,A; 8 × NOP als Wartezeit zwischen Registerzugriffen (TRM 15.15)
  const poke = (a: number, ...values: number[]) => { for (const v of values) code.push(0x90, a >> 8, a & 0xff, 0x74, v, 0xf0, 0, 0, 0, 0, 0, 0, 0, 0); };
  if (timer2) { const start = 0x2b + timer2.length; code.push(0x02, 0, start, ...new Array(0x28).fill(0), ...timer2); } // LJMP start, Routine
  poke(CPUCS, 0x10);                        // CPU 48 MHz
  code.push(...setup);
  poke(STATUS, 0);
  poke(0xe601, fast ? 0xca : 0x8a);         // IFCONFIG: interner Takt 48/30 MHz, GPIF-Master
  poke(0xe6f5, 0xff);                       // GPIFABORT: was von der letzten Aufnahme noch läuft
  poke(0xe60b, 3);                          // REVCTL: DYN_OUT, ENH_PKT (vom Handbuch empfohlen)
  poke(0xe612, 0x22); poke(0xe613, 0x20); poke(0xe615, 0x60); // EP2, EP4, EP8 aus
  poke(0xe614, 0xe0);                       // EP6: an, IN, Bulk, 512 Byte, vierfach gepuffert
  poke(0xe604, 0x80, 0x82, 0x84, 0x86, 0x88, 0x00); // FIFORESET: alte Pakete verwerfen
  poke(0xe618, 0); poke(0xe619, 0); poke(0xe61b, 0); // FIFOs 8 Bit breit, sonst gehört Port D zum Bus
  poke(0xe61a, 0, wide ? 0x09 : 0x08);                    // EP6: volle Pakete von selbst abschicken (AUTOIN)
  poke(0xe624, PACKET >> 8); poke(0xe625, 0);
  poke(0xe6e2, 2); poke(0xe6e3, 0);         // EP6: GPIF-Flag „voll“, Halt nur über die Wellenform
  for (const a of [0xe6f3, 0xe6c3, 0xe6c1, 0xe6c2, 0xe6c6]) poke(a, 0); // RDY, CTL, Ruhezustand hochohmig, kein Flow State
  poke(0xe6c0, 0xe4);                       // FIFO lesen: Wellenform 0
  waveform(ticks, clock).forEach((v, k) => poke(0xe400 + k, v));
  poke(0xe6ce, 0); poke(0xe6cf, 0); poke(0xe6d0, 0); poke(0xe6d1, 1); // ein Durchlauf, der erst bei vollem FIFO endet
  poke(STATUS, Fx2State.Ready);
  poke(0xe659, 0x10);                       // IBNIRQ: Merker „EP6 wurde vergeblich abgefragt“ löschen
  code.push(0x90, 0xe6, 0x59, 0xe0, 0x30, 0xe4, 0xfc);        // MOV DPTR,#IBNIRQ; l: MOVX A,@DPTR; JNB ACC.4,l
  poke(STATUS, Fx2State.Running);
  code.push(0x75, 0xbb, 0x06, 0, 0, 0, 0, 0, 0, 0, 0);        // MOV GPIFTRIG,#06: FIFO lesen, EP6
  code.push(0xe5, 0xbb, 0x30, 0xe7, 0xfb);                    // l: MOV A,GPIFTRIG; JNB ACC.7,l
  poke(STATUS, Fx2State.Full);
  code.push(0x80, 0xfe);                                      // SJMP $
  return Uint8Array.from(code);
}

export interface LogicSource {
  readonly name: string;
  /** Läuft, bis stop() gerufen wird; onEnd nur, wenn die Aufnahme von selbst abbricht */
  start(rate: number, onData: (d: Uint8Array) => void, onEnd: (reason: string) => void): Promise<void>;
  stop(): Promise<void>;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Gerät mit FX2LP ohne eigene Firmware: öffnen, Firmware ins RAM schreiben, starten, Merker lesen */
export abstract class Fx2Usb {
  /** what: „Der Logikanalysator“; doc: Hinweise zum Treiber */
  protected constructor(readonly dev: USBDevice, private what: string, private doc: string) {}

  static supported() { return 'usb' in navigator; }
  /** Schon freigegebenes Gerät ohne Dialog, sonst Auswahl des Browsers (aus dem Klick-Handler aufrufen) */
  protected static async pick(filters: USBDeviceFilter[]) {
    const known = (await navigator.usb.getDevices()).find(d => filters.some(f => f.vendorId === d.vendorId && f.productId === d.productId));
    return known ?? await navigator.usb.requestDevice({ filters });
  }

  protected async open() {
    const d = this.dev;
    try {
      if (!d.opened) await d.open();
      if (!d.configuration) await d.selectConfiguration(1);
      if (!d.configuration!.interfaces[0].claimed) await d.claimInterface(0);
    } catch (e) {
      throw new Error(`${this.what} lässt sich nicht öffnen (${(e as Error).message}). ${this.doc}`);
    }
    const alt = d.configuration!.interfaces[0].alternates.find(a => a.alternateSetting === 1);
    if (!alt?.endpoints.some(e => e.endpointNumber === EP && e.direction === 'in' && e.type === 'bulk')) {
      await d.close();
      throw new Error('Auf dem Gerät läuft schon eine andere Firmware (vom Hersteller oder von sigrok). Bitte kurz abziehen und neu anstecken.');
    }
  }

  private async write(address: number, data: Uint8Array<ArrayBuffer>) {
    for (let k = 0; k < data.length; k += 1024) {
      const r = await this.dev.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: 0xa0, value: address + k, index: 0 }, data.slice(k, k + 1024));
      if (r.status !== 'ok') throw new Error(`${this.what} nimmt die Firmware nicht an`);
    }
  }
  protected reset(on: boolean) { return this.write(CPUCS, Uint8Array.of(on ? 1 : 0)); }
  /** Endpunkt zurücksetzen (Datenfolge), CPU anhalten, Firmware ins RAM; ohne code bleibt die letzte. Los geht es mit reset(false) */
  protected async load(code?: Uint8Array<ArrayBuffer>) {
    await this.dev.selectAlternateInterface(0, 1);
    await this.reset(true);
    if (code) await this.write(0, code);
  }
  /** Merker der Firmware; hält dafür die CPU an, das RAM ist nur dann lesbar (TRM 3.8) */
  protected async state(): Promise<number> {
    await this.reset(true);
    const r = await this.dev.controlTransferIn({ requestType: 'vendor', recipient: 'device', request: 0xa0, value: STATUS, index: 0 }, 2);
    return r.data?.getUint8(0) ?? 0;
  }
  protected transfer(size: number) { const p = this.dev.transferIn(EP, size); p.catch(() => { /* beim Schließen verworfen; Fehler meldet, wer wartet */ }); return p; }
}

export class Fx2Device extends Fx2Usb implements LogicSource {
  readonly name = 'Logikanalysator (FX2LP)';
  private run = 0;
  private active = false;
  private timer?: ReturnType<typeof setInterval>;
  private constructor(dev: USBDevice) {
    super(dev, 'Der Logikanalysator', 'Unter Windows fehlt meist der Treiber WinUSB (Treiberhelfer, docs/logikanalysator.md); PulseView oder ein anderer Tab müssen geschlossen sein.');
  }
  static async request(): Promise<Fx2Device> {
    const d = new Fx2Device(await Fx2Usb.pick(FX2_FILTERS));
    await d.open();
    return d;
  }

  async start(rate: number, onData: (d: Uint8Array) => void, onEnd: (reason: string) => void) {
    if (this.active) await this.stop();
    const code = firmware(rate);
    await this.open();
    await this.load(code);
    const id = ++this.run;
    this.active = true;
    // Je Übertragung etwa 10 ms, zusammen etwa 0,4 s Vorrat: So lange darf die Seite beschäftigt sein
    const size = Math.max(1, Math.ceil(rate / 100 / PACKET)) * PACKET, count = Math.max(4, Math.min(64, Math.ceil(0.4 * rate / size)));
    const quiet = Math.max(1000, 4000 * size / rate);
    let last = performance.now(), ended = false, skip = LEFTOVER;
    const end = async (reason: string) => { if (ended || id !== this.run) return; ended = true; await this.stop(); onEnd(reason); };
    const read = () => this.transfer(size);
    await this.reset(false);
    const queue = Array.from({ length: count }, read);
    void (async () => {
      try {
        while (id === this.run) {
          const r = await queue.shift()!;
          if (id !== this.run) return;
          if (r.status !== 'ok') throw new Error(`USB meldet „${r.status}“`);
          last = performance.now();
          queue.push(read());
          const n = r.data?.byteLength ?? 0, drop = Math.min(skip, n);
          skip -= drop;
          if (n > drop) onData(new Uint8Array(r.data!.buffer, r.data!.byteOffset + drop, n - drop));
        }
      } catch (e) { await end(`Verbindung zum Logikanalysator verloren: ${(e as Error).message}`); }
    })();
    this.timer = setInterval(() => {
      if (performance.now() - last < quiet || ended) return;
      last = Infinity;
      void this.state().catch(() => 0).then(s => end(s === Fx2State.Full
        ? 'USB kam nicht nach, der Puffer im Gerät war voll. Bis dahin ist die Aufnahme lückenlos. Niedrigere Abtastrate wählen oder das Gerät direkt am Rechner statt am Hub anstecken.'
        : `Der Logikanalysator liefert keine Daten (Zustand ${s})`));
    }, 250);
  }

  /** Hält an und verwirft offene Übertragungen; das geht in WebUSB nur durch Schließen */
  async stop() {
    this.run++;
    clearInterval(this.timer);
    if (!this.active) return;
    this.active = false;
    try { await this.reset(true); } catch { /* abgezogen */ }
    try { await this.dev.close(); } catch { /* abgezogen */ }
    await sleep(0);
  }
  async close() { await this.stop(); try { await this.dev.close(); } catch { /* schon zu */ } }
}
