// ISO-TP (ISO 15765-2): Botschaften bis 4095 Byte über CAN mit 8 Byte, Grundlage für OBD-2 und UDS (docs/can-diagnose.md).
// - IsoTpLink: aktive Verbindung (senden mit Flusssteuerung, empfangen mit eigener Flusssteuerung, Zeitgrenzen)
// - IsoTpMonitor: hört nur mit und setzt Botschaften aus dem Verkehr anderer zusammen (Trace)
// Quelle (öffentlich, in eigenen Worten): Wikipedia „ISO 15765-2“. Nur normale Adressierung, klassisches CAN.
import type { CanFrame } from '../can';
import { realTimer, type DiagPort, type Timer } from './port';

/** Längste Botschaft mit 12-Bit-Längenfeld */
export const ISOTP_MAX = 4095;

export type IsoTpFrame =
  | { kind: 'single'; data: Uint8Array }
  | { kind: 'first'; length: number; data: Uint8Array }
  | { kind: 'consecutive'; seq: number; data: Uint8Array }
  /** Flusssteuerung: 0 weiter, 1 warten, 2 Überlauf */
  | { kind: 'flow'; status: number; blockSize: number; stMin: number };

/** Botschaft als ISO-TP-Rahmen; undefined, wenn sie keiner sein kann */
export function parseIsoTp(d: Uint8Array): IsoTpFrame | undefined {
  if (!d.length) return undefined;
  const type = d[0] >> 4, low = d[0] & 15;
  if (type === 0) return low >= 1 && low <= 7 && d.length > low ? { kind: 'single', data: d.slice(1, 1 + low) } : undefined;
  if (type === 1) {
    const length = low << 8 | d[1];
    return d.length === 8 && length >= 8 ? { kind: 'first', length, data: d.slice(2) } : undefined;
  }
  if (type === 2) return d.length > 1 ? { kind: 'consecutive', seq: low, data: d.slice(1) } : undefined;
  if (type === 3) return d.length >= 3 && low <= 2 ? { kind: 'flow', status: low, blockSize: d[1], stMin: d[2] } : undefined;
  return undefined;
}

/** STmin in ms; 100 … 900 µs werden 1 ms (feiner kann der Browser nicht), reservierte Werte gelten als 127 ms */
export const stMinMs = (b: number) => b <= 0x7f ? b : b >= 0xf1 && b <= 0xf9 ? 1 : 127;

const FLOW = ['weiter', 'warten', 'Überlauf'];
/** Ein Rahmen als Text für den Trace */
export function describeIsoTp(d: Uint8Array): string {
  const p = parseIsoTp(d);
  switch (p?.kind) {
    case 'single': return `Einzelbotschaft, ${p.data.length} Byte`;
    case 'first': return `Anfang einer langen Botschaft, ${p.length} Byte`;
    case 'consecutive': return `Fortsetzung ${p.seq}`;
    case 'flow': return `Flusssteuerung: ${FLOW[p.status]}, Block ${p.blockSize || 'ohne Grenze'}, Abstand ${stMinMs(p.stMin)} ms`;
    default: return '';
  }
}

export class IsoTpError extends Error {}

export interface IsoTpOptions {
  /** Kennung, auf der gesendet wird */
  txId: number;
  /** Kennung, auf der die Gegenseite antwortet (auch ihre Flusssteuerung) */
  rxId: number;
  /** 29-Bit-Kennungen */
  ext?: boolean;
  /** Füllbyte bis 8 Byte */
  padding?: number;
  /** Eigene Flusssteuerung: Botschaften je Block (0 = ohne Grenze) und Mindestabstand (Rohwert STmin) */
  blockSize?: number;
  stMin?: number;
  /** Längste angenommene Botschaft; darüber meldet die Flusssteuerung Überlauf */
  maxLength?: number;
  /** Zeitgrenzen in ms: warten auf Flusssteuerung bzw. auf die nächste Fortsetzung */
  flowTimeout?: number;
  nextTimeout?: number;
  /** So oft darf die Gegenseite hintereinander „warten“ melden */
  maxWaits?: number;
  timer?: Timer;
}

interface Flow { status: number; blockSize: number; stMin: number }

export class IsoTpLink {
  /** Vollständig empfangene Botschaft */
  onMessage?: (data: Uint8Array) => void;
  /** Empfang abgebrochen (Folgenummer, Zeit) */
  onError?: (e: IsoTpError) => void;

  private o: Required<IsoTpOptions>;
  private off: () => void;
  private queue: Promise<unknown> = Promise.resolve();
  private flow?: { resolve: (f: Flow) => void; reject: (e: Error) => void; h: unknown };
  private rx?: { buf: Uint8Array; n: number; seq: number; inBlock: number; h?: unknown };
  private sleeping = new Set<() => void>();
  private closed = false;

  constructor(private port: DiagPort, opts: IsoTpOptions) {
    this.o = { ext: false, padding: 0x55, blockSize: 0, stMin: 0, maxLength: ISOTP_MAX, flowTimeout: 1000, nextTimeout: 1000, maxWaits: 10, timer: realTimer, ...opts };
    this.off = port.subscribe(f => this.receive(f));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.off();
    this.dropRx();
    this.endFlow()?.reject(new IsoTpError('ISO-TP: Verbindung geschlossen'));
    for (const wake of [...this.sleeping]) wake();
  }

  /** Botschaft senden; mehrere Aufrufe laufen nacheinander */
  send(data: Uint8Array): Promise<void> {
    const r = this.queue.then(() => this.transmit(data));
    this.queue = r.catch(() => {});
    return r;
  }

  private async transmit(data: Uint8Array) {
    if (!data.length || data.length > ISOTP_MAX) throw new IsoTpError(`ISO-TP: 1 … ${ISOTP_MAX} Byte, nicht ${data.length}`);
    this.check();
    if (data.length <= 7) return this.put([data.length, ...data]);
    // Die Flusssteuerung kann schon während des Sendens ankommen: erst warten, dann senden
    let wait = this.expectFlow();
    await this.putOrCancel([0x10 | data.length >> 8, data.length & 0xff, ...data.subarray(0, 6)]);
    let pos = 6, seq = 1;
    while (pos < data.length) {
      const fc = await this.clearToSend(wait), gap = stMinMs(fc.stMin);
      for (let k = 0; pos < data.length && (!fc.blockSize || k < fc.blockSize); k++) {
        if (gap) await this.sleep(gap);
        this.check();
        const part = data.subarray(pos, pos + 7);
        pos += part.length;
        const pause = pos < data.length && k + 1 === fc.blockSize;
        if (pause) wait = this.expectFlow();
        const bytes = [0x20 | seq, ...part];
        seq = seq + 1 & 15;
        if (pause) await this.putOrCancel(bytes); else await this.put(bytes);
      }
    }
  }

  private check() { if (this.closed) throw new IsoTpError('ISO-TP: Verbindung geschlossen'); }

  private async clearToSend(first: Promise<Flow>): Promise<Flow> {
    let wait = first;
    for (let waits = 0; ; waits++) {
      const f = await wait;
      if (f.status === 0) return f;
      if (f.status === 2) throw new IsoTpError('ISO-TP: Botschaft ist der Gegenseite zu lang (Überlauf)');
      if (waits >= this.o.maxWaits) throw new IsoTpError('ISO-TP: Gegenseite lässt zu lange warten');
      wait = this.expectFlow();
    }
  }

  private expectFlow(): Promise<Flow> {
    const p = new Promise<Flow>((resolve, reject) => {
      const h = this.o.timer.set(() => { this.flow = undefined; reject(new IsoTpError('ISO-TP: keine Flusssteuerung von der Gegenseite')); }, this.o.flowTimeout);
      this.flow = { resolve, reject, h };
    });
    p.catch(() => {}); // abgeholt wird der Fehler erst mit await
    return p;
  }
  private endFlow() { const f = this.flow; this.flow = undefined; if (f) this.o.timer.clear(f.h); return f; }

  private sleep(ms: number) {
    return new Promise<void>(resolve => {
      const done = () => { this.o.timer.clear(h); this.sleeping.delete(done); resolve(); };
      const h = this.o.timer.set(done, ms);
      this.sleeping.add(done);
    });
  }

  private async put(bytes: number[]) {
    const data = new Uint8Array(8).fill(this.o.padding);
    data.set(bytes);
    await this.port.send({ id: this.o.txId, ext: this.o.ext, data });
  }
  private async putOrCancel(bytes: number[]) { try { await this.put(bytes); } catch (e) { this.endFlow(); throw e; } }

  private dropRx() { if (this.rx) this.o.timer.clear(this.rx.h); this.rx = undefined; }
  private failRx(text: string) { this.dropRx(); this.onError?.(new IsoTpError(`ISO-TP: ${text}`)); }
  private armRx() {
    const r = this.rx!;
    this.o.timer.clear(r.h);
    r.h = this.o.timer.set(() => this.failRx(`Fortsetzung fehlt nach ${r.n} von ${r.buf.length} Byte`), this.o.nextTimeout);
  }
  private sendFlow(status: number) {
    this.put([0x30 | status, this.o.blockSize, this.o.stMin]).catch(e => this.failRx(`Flusssteuerung nicht gesendet: ${(e as Error).message}`));
  }

  private receive(f: CanFrame) {
    if (this.closed || f.tx || f.rtr || f.err || f.id !== this.o.rxId || f.ext !== this.o.ext) return;
    const p = parseIsoTp(f.data);
    if (!p) return;
    if (p.kind === 'flow') { this.endFlow()?.resolve(p); return; }
    if (p.kind === 'single') { this.dropRx(); this.onMessage?.(p.data); return; }
    if (p.kind === 'first') {
      this.dropRx();
      if (p.length > this.o.maxLength) { this.sendFlow(2); return; }
      this.rx = { buf: new Uint8Array(p.length), n: 6, seq: 1, inBlock: 0 };
      this.rx.buf.set(p.data);
      this.armRx();
      this.sendFlow(0);
      return;
    }
    const r = this.rx;
    if (!r) return;
    if (p.seq !== r.seq) { this.failRx(`Folgenummer ${p.seq} statt ${r.seq}`); return; }
    const part = p.data.subarray(0, r.buf.length - r.n);
    r.buf.set(part, r.n);
    r.n += part.length; r.seq = r.seq + 1 & 15; r.inBlock++;
    if (r.n >= r.buf.length) { this.dropRx(); this.onMessage?.(r.buf); return; }
    this.armRx();
    if (this.o.blockSize && r.inBlock === this.o.blockSize) { r.inBlock = 0; this.sendFlow(0); }
  }
}

/** Setzt mitgehörte Botschaften zusammen, je Kanal und Kennung eine; gesendet wird nie */
export class IsoTpMonitor {
  private open = new Map<string, { buf: Uint8Array; n: number; seq: number }>();
  feed(f: CanFrame): Uint8Array | undefined {
    const key = `${f.ch ?? ''}|${f.ext}|${f.id}`, p = f.rtr || f.err ? undefined : parseIsoTp(f.data);
    if (!p || p.kind === 'flow') return undefined;
    if (p.kind === 'single') { this.open.delete(key); return p.data; }
    if (p.kind === 'first') {
      const buf = new Uint8Array(p.length);
      buf.set(p.data);
      this.open.set(key, { buf, n: 6, seq: 1 });
      return undefined;
    }
    const r = this.open.get(key);
    if (!r) return undefined;
    if (p.seq !== r.seq) { this.open.delete(key); return undefined; }
    const part = p.data.subarray(0, r.buf.length - r.n);
    r.buf.set(part, r.n);
    r.n += part.length; r.seq = r.seq + 1 & 15;
    if (r.n < r.buf.length) return undefined;
    this.open.delete(key);
    return r.buf;
  }
  clear() { this.open.clear(); }
}
