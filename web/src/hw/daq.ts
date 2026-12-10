// Messkarte (STM32G431): Blöcke des Messstroms vom Strom-Endpunkt (EP2 IN) entpacken und den Durchsatz messen.
// Format: firmware/common/mt_daq.h, docs/protocol.md („Messkarte“).

export const DAQ_BLOCK_BYTES = 512;
export const DAQ_HEAD_BYTES = 8;
export const DAQ_BLOCK_PAIRS = 168;
export const DaqFlag = { Last: 1, Lost: 2 } as const;

export interface DaqBlock {
  /** Nummer des ersten Wertepaars seit dem Start */
  first: number;
  count: number;
  flags: number;
  format: number;
  in1: Uint16Array;
  in2: Uint16Array;
}

/** Entpackt einen Block; wirft bei zu kurzem oder unstimmigem Block */
export function parseDaqBlock(b: Uint8Array): DaqBlock {
  if (b.length < DAQ_HEAD_BYTES) throw new Error(`Block zu kurz (${b.length} Byte)`);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const first = v.getUint32(0, true), count = v.getUint16(4, true), flags = b[6], format = b[7];
  if (format !== 0) throw new Error(`Unbekanntes Format ${format}`);
  if (b.length !== DAQ_HEAD_BYTES + 3 * count) throw new Error(`Block hat ${b.length} Byte, erwartet ${DAQ_HEAD_BYTES + 3 * count}`);
  const in1 = new Uint16Array(count), in2 = new Uint16Array(count);
  for (let i = 0, o = DAQ_HEAD_BYTES; i < count; i++, o += 3) {
    in1[i] = b[o] | ((b[o + 1] & 0x0f) << 8);
    in2[i] = (b[o + 1] >> 4) | (b[o + 2] << 4);
  }
  return { first, count, flags, format, in1, in2 };
}

/** Werte, die vom Testmuster abweichen (Wertepaar n: Eingang 1 = n mod 4096, Eingang 2 = 4095 − Eingang 1) */
export function testPatternErrors(blk: DaqBlock): number {
  let bad = 0;
  for (let i = 0; i < blk.count; i++) {
    const a = (blk.first + i) & 0xfff;
    if (blk.in1[i] !== a || blk.in2[i] !== 4095 - a) bad++;
  }
  return bad;
}

/** Zählt mit, was über den Strom-Endpunkt kommt: Durchsatz, Lücken, Fehler im Testmuster */
export class DaqMeter {
  bytes = 0;
  blocks = 0;
  pairs = 0;
  /** Wertepaare, die zwischen zwei Blöcken fehlen (oder vom Gerät als verloren gemeldet) */
  gaps = 0;
  /** Werte, die nicht zum Testmuster passen */
  errors = 0;
  last = false;
  private next = 0;
  private t0 = 0;
  private t1 = 0;

  constructor(private test = true) {}

  feed(raw: Uint8Array, nowMs: number) {
    const blk = parseDaqBlock(raw);
    if (!this.blocks) this.t0 = nowMs;
    this.t1 = nowMs;
    if (blk.first !== this.next || blk.flags & DaqFlag.Lost) this.gaps++;
    this.next = blk.first + blk.count;
    this.bytes += raw.length;
    this.blocks++;
    this.pairs += blk.count;
    if (this.test) this.errors += testPatternErrors(blk);
    if (blk.flags & DaqFlag.Last) this.last = true;
    return blk;
  }

  /** Zeit vom ersten bis zum letzten Block in s */
  get seconds() { return (this.t1 - this.t0) / 1000; }
  /** Durchsatz in Byte/s (ohne den ersten Block, der die Zeitmessung startet) */
  get bytesPerSecond() { return this.blocks > 1 && this.seconds > 0 ? (this.bytes - this.bytes / this.blocks) / this.seconds : 0; }
  /** Wertepaare je Sekunde = Abtastrate je Kanal */
  get pairsPerSecond() { return this.blocks > 1 && this.seconds > 0 ? (this.pairs - this.pairs / this.blocks) / this.seconds : 0; }
}
