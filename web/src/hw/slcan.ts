// CAN-Adapter mit slcan-Firmware (Lawicel-Protokoll, z. B. CANable 1.0/2.0 mit der Firmware von canable.io, WeAct
// USB2CANFD mit seiner Werks-Firmware) über Web Serial.
// Textbefehle mit \r am Ende: „S6“ Bitrate 500 kbit/s, „O“ öffnen, „L“ nur mithören, „C“ schließen,
// „t1238DEADBEEF00000000“ senden (Standard-Kennung, Länge, Daten), „T“ mit 29-Bit-Kennung, „r“/„R“ Anfrage (RTR).
// Antwort \r (ok), \x07 (Fehler), beim Senden „z“/„Z“. Empfangene Botschaften kommen im selben Format.
// CAN FD (nicht genormt; wie die CANable-2.0-Firmware und WeAct): „Y2“ Datenbitrate 2 Mbit/s (Y1…Y5: 1…5 Mbit/s),
// Botschaften „d“/„D“ (FD ohne Umschaltung der Bitrate), „b“/„B“ (FD mit BRS); die Längenziffer ist der DLC
// (0…8, 9 = 12, A = 16, B = 20, C = 24, D = 32, E = 48, F = 64 Byte).
// Nur mithören: WeAct kennt kein „L“, sondern „M1“ (stumm) vor „O“; der Treiber versucht „L“ und nimmt sonst „M1“.
// slcan meldet eigene Botschaften nicht zurück: Das Echo (tx) für das Trace-Fenster bildet der Treiber nach.
import type { SerialApi } from './webserial';
import type { SerialPortLike } from './esp-flasher';
import { FD_DATA_BITRATES, FD_LENGTHS, isFd, SLCAN_BITRATES, type CanAdapter, type CanFrame } from './can';

/** CANable mit slcan-Firmware (canable.io) und STM32 Virtual COM Port (auch WeAct USB2CANFD) */
export const SLCAN_FILTERS = [{ usbVendorId: 0x16d0, usbProductId: 0x117e }, { usbVendorId: 0x0483, usbProductId: 0x5740 }];

const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');

/** Befehl zum Senden, ohne \r. Mehr als 8 Byte oder fd: CAN FD (brs: mit Umschaltung auf die Datenbitrate) */
export function slcanCommand(f: Omit<CanFrame, 't'>): string {
  const id = f.ext ? hex(f.id & 0x1fffffff, 8) : hex(f.id & 0x7ff, 3);
  const data = [...f.data].map(b => hex(b, 2)).join('');
  if (isFd(f)) {
    if (f.rtr) throw new Error('CAN FD kennt keine Anfrage (RTR)');
    const dlc = FD_LENGTHS.indexOf(f.data.length);
    if (dlc < 0) throw new Error(`CAN FD: ${f.data.length} Byte geht nicht. Möglich: ${FD_LENGTHS.join(', ')}`);
    return (f.brs ? (f.ext ? 'B' : 'b') : (f.ext ? 'D' : 'd')) + id + dlc.toString(16).toUpperCase() + data;
  }
  const c = f.rtr ? (f.ext ? 'R' : 'r') : (f.ext ? 'T' : 't');
  return c + id + f.data.length + (f.rtr ? '' : data);
}

/** Empfangene Zeile (ohne \r) als Botschaft; undefined: keine Botschaft (Antwort, Status) */
export function parseSlcan(line: string): Omit<CanFrame, 't'> | undefined {
  const m = /^([tTrRdDbB])([0-9A-Fa-f]+)$/.exec(line);
  if (!m) return undefined;
  const c = m[1], ext = c === c.toUpperCase(), rtr = c === 'r' || c === 'R', fd = /[dDbB]/.test(c), body = m[2], w = ext ? 8 : 3;
  if (body.length < w + 1) return undefined;
  const id = parseInt(body.slice(0, w), 16), dlc = parseInt(body[w], 16);
  if (!fd && dlc > 8) return undefined;
  const len = fd ? FD_LENGTHS[dlc] : dlc;
  const bytes = rtr ? '' : body.slice(w + 1, w + 1 + 2 * len);
  if (bytes.length !== (rtr ? 0 : 2 * len)) return undefined;
  // Dahinter darf ein Zeitstempel stehen (4 Hex-Ziffern, Befehl Z1); den brauchen wir nicht
  const data = Uint8Array.from({ length: rtr ? 0 : len }, (_, i) => parseInt(bytes.slice(2 * i, 2 * i + 2), 16));
  return fd ? { id, ext, data, fd: true, brs: c === 'b' || c === 'B' } : { id, ext, rtr: rtr || undefined, data };
}

export class SlcanAdapter implements CanAdapter {
  readonly kind = 'slcan' as const;
  onFrame?: (f: CanFrame) => void;
  onError?: (message: string) => void;
  open = false;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private writer?: WritableStreamDefaultWriter<Uint8Array>;
  private line = '';
  private t0 = 0;
  /** Antworten auf Befehle (\r oder \x07), der Reihe nach */
  private waiting: ((ok: boolean) => void)[] = [];
  /** Mit Datenbitrate gestartet: FD-Botschaften gehen mit BRS hinaus */
  private dataBitrate = 0;
  /** Stumm geschaltet mit „M1“ (statt „L“): vor dem normalen Öffnen „M0“ */
  private silent = false;

  private constructor(private port: SerialPortLike, readonly name: string, private now: () => number) {}

  /** Muss aus einem Klick-Handler kommen (Portauswahl des Browsers) */
  static async request(api: SerialApi, now = () => performance.now()) {
    return SlcanAdapter.connect(await api.requestPort({ filters: SLCAN_FILTERS }), now);
  }

  static async connect(port: SerialPortLike, now = () => performance.now()) {
    await port.open({ baudRate: 115200 });
    const a = new SlcanAdapter(port, 'CAN-Adapter (slcan)', now);
    a.reader = port.readable!.getReader();
    a.writer = port.writable!.getWriter();
    a.open = true;
    void a.readLoop();
    return a;
  }

  private async readLoop() {
    const dec = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await this.reader!.read();
        if (done) break;
        for (const ch of dec.decode(value, { stream: true })) {
          if (ch === '\r' || ch === '\x07') { this.lineDone(this.line, ch === '\r'); this.line = ''; }
          else if (ch !== '\n') this.line += ch;
        }
      }
    } catch (e) {
      if (this.open) this.onError?.(`CAN-Adapter: ${(e as Error).message}`);
    }
    if (this.open) { this.open = false; this.onError?.('CAN-Adapter getrennt'); }
  }

  private lineDone(line: string, ok: boolean) {
    const f = ok ? parseSlcan(line) : undefined;
    if (f) { this.onFrame?.({ ...f, t: (this.now() - this.t0) / 1000 }); return; }
    // „z“/„Z“: Senden angenommen; sonst die Antwort auf einen Befehl
    const w = this.waiting.shift();
    if (w) w(ok);
    // Fehler ohne offenen Befehl: Senden gescheitert (WeAct meldet so jede Botschaft ohne Bestätigung, etwa ohne Bus)
    else if (!ok && this.now() - this.lastTxError > 1000) {
      this.lastTxError = this.now();
      this.onError?.('CAN-Adapter: Senden gescheitert (keine Bestätigung auf dem Bus? Bus angeschlossen, Bitrate richtig, Abschluss 120 Ω?)');
    }
  }
  private lastTxError = -Infinity;

  private async command(c: string, what: string) {
    const answered = new Promise<boolean>(res => this.waiting.push(res));
    await this.writer!.write(new TextEncoder().encode(c + '\r'));
    const ok = await Promise.race([answered, new Promise<boolean>(res => setTimeout(() => res(false), 1000))]);
    if (!ok) throw new Error(`CAN-Adapter lehnt „${c}“ ab (${what})`);
  }

  async start(bitrate: number, listenOnly = false, dataBitrate = 0) {
    const k = SLCAN_BITRATES.indexOf(bitrate);
    if (k < 0) throw new Error(`slcan kennt ${bitrate} bit/s nicht. Möglich: ${SLCAN_BITRATES.map(b => b / 1000).join(', ')} kbit/s`);
    const y = dataBitrate ? FD_DATA_BITRATES.indexOf(dataBitrate) + 1 : 0;
    if (dataBitrate && !y) throw new Error(`CAN FD: Datenbitrate ${dataBitrate} bit/s geht nicht. Möglich: ${FD_DATA_BITRATES.map(b => b / 1e6).join(', ')} Mbit/s`);
    // Erst schließen (falls noch offen; die Antwort darf ein Fehler sein), dann Bitrate(n) und Öffnen
    await this.command('C', 'schließen').catch(() => {});
    await this.command(`S${k}`, 'Bitrate');
    if (y) await this.command(`Y${y}`, 'Datenbitrate für CAN FD; kann der Adapter FD?');
    this.dataBitrate = dataBitrate;
    if (listenOnly) {
      // „L“ (CANable) oder „M1“ + „O“ (WeAct)
      if (!await this.command('L', 'nur mithören').then(() => true, () => false)) {
        await this.command('M1', 'nur mithören');
        this.silent = true;
        await this.command('O', 'öffnen');
      }
    } else {
      if (this.silent) { await this.command('M0', 'normal').catch(() => {}); this.silent = false; }
      await this.command('O', 'öffnen');
    }
    this.t0 = this.now();
  }

  async send(f: Omit<CanFrame, 't'>) {
    // FD ohne Angabe: mit BRS, wenn eine Datenbitrate eingestellt ist
    if (isFd(f)) f = { ...f, fd: true, brs: f.brs ?? this.dataBitrate > 0 };
    await this.writer!.write(new TextEncoder().encode(slcanCommand(f) + '\r'));
    this.onFrame?.({ ...f, t: (this.now() - this.t0) / 1000, tx: true });
  }

  async close() {
    if (!this.open) return;
    this.open = false;
    await this.writer!.write(new TextEncoder().encode('C\r')).catch(() => {});
    await this.reader!.cancel().catch(() => {});
    this.reader!.releaseLock(); this.writer!.releaseLock();
    await this.port.close().catch(() => {});
  }
}
