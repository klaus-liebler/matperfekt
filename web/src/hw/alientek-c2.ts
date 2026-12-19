// USB-Leistungsmesser ALIENTEK C2 / C2 Pro (2e88:c2c2) über WebUSB: Protokoll und Gerät. Herstellereigene Klasse 255 mit
// zwei Bulk-Endpunkten (0x01 zum Gerät, 0x82 vom Gerät, je 64 Byte). Rahmen in beide Richtungen, mit Nullen aufgefüllt:
//   EE | Befehl | Länge n | n Datenbytes | Prüfsumme | FF          Summe ab EE einschließlich Prüfsumme = 0 (mod 256)
// Der Hersteller veröffentlicht kein Protokoll. Quelle: Mitschnitte auf techtest.org (TTS-Artikel, Abschnitt 7, C2 Pro mit
// Firmware V2.4.4 / V2.5.0). HW-TEST AUSSTEHEND: hier noch an keinem echten Gerät geprüft (Prüfliste: docs/alientek-c2.md).

export const C2_FILTERS: USBDeviceFilter[] = [{ vendorId: 0x2e88, productId: 0xc2c2 }];
export const C2_PACKET = 64;
/** Auf so viele Byte füllt die Hersteller-Software ihre Befehle auf */
const C2_PADDED = 63;
export const C2Cmd = { Info: 0x01, Measure: 0x04 } as const;
/** Länge der Daten eines Messpakets (EE 04 39 …) */
export const C2_MEASURE_BYTES = 57;

const sum = (b: ArrayLike<number>, n: number) => { let s = 0; for (let i = 0; i < n; i++) s += b[i]; return s & 0xff; };

/** Rahmen mit Prüfsumme, auf 63 Byte aufgefüllt */
export function buildFrame(cmd: number, data: ArrayLike<number>): Uint8Array<ArrayBuffer> {
  const n = data.length, b = new Uint8Array(C2_PADDED);
  if (n + 5 > C2_PADDED) throw new Error(`C2: höchstens ${C2_PADDED - 5} Datenbytes, nicht ${n}`);
  b[0] = 0xee; b[1] = cmd; b[2] = n;
  b.set(Array.from(data), 3);
  b[3 + n] = (0x100 - sum(b, 3 + n)) & 0xff;
  b[4 + n] = 0xff;
  return b;
}
/** Geräteinfo abfragen */
export const infoFrame = () => buildFrame(C2Cmd.Info, [0, 0]);
/** Messstrom einschalten: danach kommen 50 Messpakete je Sekunde. Ein Befehl zum Ausschalten ist nicht bekannt. */
export const startFrame = () => buildFrame(C2Cmd.Measure, [1, 0]);

export interface C2Frame { cmd: number; data: Uint8Array }
/** Zerlegt ein Paket; wirft mit Begründung, wenn es nicht zum Rahmen passt */
export function parseFrame(b: Uint8Array): C2Frame {
  if (b.length < 5) throw new Error(`zu kurz (${b.length} Byte)`);
  if (b[0] !== 0xee) throw new Error(`beginnt mit ${hexByte(b[0])} statt EE`);
  const n = b[2];
  // Das Endezeichen FF wird nicht verlangt: Pakete mit Rohdaten der CC-Leitung (EE 0D 3B) enden mit 00
  if (n + 4 > b.length) throw new Error(`Länge ${n} passt nicht in ${b.length} Byte`);
  if (sum(b, n + 4) !== 0) throw new Error(`Prüfsumme ${hexByte(b[3 + n])} falsch, erwartet ${hexByte((0x100 - sum(b, 3 + n)) & 0xff)}`);
  return { cmd: b[1], data: b.slice(3, 3 + n) };
}

/** Werte eines Messpakets: V, A, W; D+, D−, CC1, CC2 in V */
export interface C2Values { u: number; i: number; p: number; dp: number; dm: number; cc1: number; cc2: number }
export interface C2Field { key: Exclude<keyof C2Values, 'p'>; label: string; unit: string; at: number; bytes: 2 | 3; signed?: boolean; scale: number }
/** Lage der Werte im Messpaket, at ab dem ersten Datenbyte (im ganzen Paket + 3). Die einzige Stelle mit Offsets. */
export const C2_FIELDS: C2Field[] = [
  { key: 'u', label: 'VBUS', unit: 'V', at: 0, bytes: 3, scale: 1e-5 },
  { key: 'i', label: 'Strom', unit: 'A', at: 12, bytes: 3, signed: true, scale: 1e-5 },
  { key: 'dp', label: 'D+', unit: 'V', at: 24, bytes: 2, scale: 1e-3 },
  { key: 'dm', label: 'D−', unit: 'V', at: 32, bytes: 2, scale: 1e-3 },
  { key: 'cc1', label: 'CC1', unit: 'V', at: 40, bytes: 2, scale: 1e-3 },   // welcher der beiden CC1 ist, lässt die Quelle offen
  { key: 'cc2', label: 'CC2', unit: 'V', at: 48, bytes: 2, scale: 1e-3 },
];

export function fieldValue(d: Uint8Array, f: C2Field): number {
  let v = 0;
  for (let k = 0; k < f.bytes; k++) v += d[f.at + k] * 256 ** k;
  if (f.signed && v >= 2 ** (8 * f.bytes - 1)) v -= 2 ** (8 * f.bytes);
  return v / Math.round(1 / f.scale);   // Division statt · 1e-5: 485358 ergibt genau 4.85358
}
/** Messwerte; undefined, wenn der Rahmen kein Messpaket ist */
export function parseMeasurement(f: C2Frame): C2Values | undefined {
  if (f.cmd !== C2Cmd.Measure || f.data.length !== C2_MEASURE_BYTES) return undefined;
  const r = Object.fromEntries(C2_FIELDS.map(x => [x.key, fieldValue(f.data, x)])) as unknown as C2Values;
  r.p = r.u * r.i;
  return r;
}
/** Geräteinfo: Der Aufbau ist nicht dokumentiert, darum nur die lesbaren Texte (Seriennummer, Name) ab 4 Zeichen */
export const infoTexts = (d: Uint8Array) => (String.fromCharCode(...d).match(/[\x20-\x7e]{4,}/g) ?? []).map(s => s.trim()).filter(Boolean);

export const hexByte = (b: number) => b.toString(16).toUpperCase().padStart(2, '0');
export const hexText = (b: ArrayLike<number>) => Array.from(b, hexByte).join(' ');

/** Was bei Fehlern beim Öffnen zu tun ist; die Meldungen des Browsers sagen es nicht */
export const C2_ACCESS_HINT = 'Läuft die ALIENTEK-Software oder ein anderer Tab mit dem C2? Dann dort schließen. Sonst braucht der C2 unter Windows den WinUSB-Treiber (Geräte-Manager ▸ Treiber; notfalls mit Zadig zuweisen, siehe docs/alientek-c2.md), unter Linux eine udev-Regel.';
export const C2_NONE_HINT = 'Kein C2 gewählt. Zeigt die Auswahl nichts an: Das Kabel zum Rechner muss an der Buchse „PC-USB In“ des C2 stecken.';

export class C2Device {
  /** Jedes Paket in beide Richtungen, ungeprüft */
  onPacket: (bytes: Uint8Array, out: boolean) => void = () => {};
  /** Verbindung zu Ende; Grund fehlt beim Trennen durch die App */
  onClose: (reason?: string) => void = () => {};
  private ep = { itf: 0, in: 2, out: 1 };
  private running = false;

  private constructor(private usb: USBDevice) {}

  static supported() { return 'usb' in navigator; }
  /** Schon freigegebenes Gerät ohne Auswahl, sonst die Geräteauswahl des Browsers (aus einem Klick-Handler aufrufen) */
  static async request(usb: USB = navigator.usb) {
    const known = (await usb.getDevices()).find(d => C2_FILTERS.some(f => f.vendorId === d.vendorId && f.productId === d.productId));
    return C2Device.open(known ?? await usb.requestDevice({ filters: C2_FILTERS }));
  }

  /** Nach dem Öffnen onPacket und onClose setzen, dann start() */
  static async open(d: USBDevice) {
    const dev = new C2Device(d);
    try {
      await d.open();
      if (!d.configuration) await d.selectConfiguration(1);
      const bulk = (i: USBInterface, dir: USBDirection) => i.alternates[0]?.endpoints.find(e => e.type === 'bulk' && e.direction === dir)?.endpointNumber;
      const itf = d.configuration?.interfaces.find(i => i.alternates[0]?.interfaceClass === 0xff && bulk(i, 'in') && bulk(i, 'out'));
      if (!itf) throw new Error('keine herstellereigene Schnittstelle mit zwei Bulk-Endpunkten gefunden');
      dev.ep = { itf: itf.interfaceNumber, in: bulk(itf, 'in')!, out: bulk(itf, 'out')! };
      await d.claimInterface(dev.ep.itf);
    } catch (e) {
      await d.close().catch(() => {});
      throw new Error(`C2 lässt sich nicht öffnen: ${(e as Error).message} ${C2_ACCESS_HINT}`);
    }
    return dev;
  }

  async start() {
    this.running = true;
    void this.readLoop();
    await this.send(infoFrame());
    await this.send(startFrame());
  }

  async send(frame: Uint8Array<ArrayBuffer>) {
    this.onPacket(frame, true);
    const r = await this.usb.transferOut(this.ep.out, frame);
    if (r.status !== 'ok') throw new Error(`C2: Befehl nicht angenommen (${r.status})`);
  }

  private async readLoop() {
    let reason: string | undefined, bad = 0;
    try {
      while (this.running) {
        // Genau ein Paket je Übertragung: Ein volles Paket (64 Byte) schließt sie sonst nicht ab
        const r = await this.usb.transferIn(this.ep.in, C2_PACKET);
        if (!this.running) break;
        if (r.status !== 'ok') {
          if (++bad > 5) throw new Error(`Endpunkt meldet ${r.status}`);
          if (r.status === 'stall') await this.usb.clearHalt('in', this.ep.in);
          continue;
        }
        bad = 0;
        if (r.data?.byteLength) this.onPacket(new Uint8Array(r.data.buffer.slice(r.data.byteOffset, r.data.byteOffset + r.data.byteLength) as ArrayBuffer), false);
      }
    } catch (e) { if (this.running) reason = (e as Error).message; }
    if (!this.running) return;   // close() hat schon gemeldet
    this.running = false;
    await this.usb.close().catch(() => {});
    this.onClose(reason);
  }

  async close() {
    if (!this.running) { await this.usb.close().catch(() => {}); return; }
    this.running = false;
    try { await this.usb.releaseInterface(this.ep.itf); } catch { /* Gerät evtl. schon weg */ }
    try { await this.usb.close(); } catch { /* ebenso */ }
    this.onClose();
  }
}
