// SDO (Service Data Object, CiA 301): Zugriff auf das Objektverzeichnis eines Knotens. Client (Tester, App, Skript)
// und Server (virtueller Knoten) für alle drei Übertragungsarten: beschleunigt (bis 4 Byte in einer Botschaft),
// segmentiert (7 Byte je Botschaft mit Toggle-Bit) und Block (bis 127 Botschaften je Block, Quittung, CRC).
// Aufbau der Botschaften nach öffentlichen Beschreibungen (Wikipedia „CANopen“, CANopenNode CO_SDOclient.c/CO_SDOserver.c,
// Apache-2.0), in eigenen Worten umgesetzt.

/** Abbruchcodes mit Klartext (Quelle: CANopenNode CO_SDO_abortCode_t, Apache-2.0; Texte eigene Übersetzung) */
export const SDO_ABORT: Record<number, string> = {
  0x05030000: 'Toggle-Bit nicht gewechselt',
  0x05040000: 'Zeitüberschreitung',
  0x05040001: 'Befehl unbekannt oder ungültig',
  0x05040002: 'Blockgröße ungültig',
  0x05040003: 'Folgenummer ungültig',
  0x05040004: 'CRC-Fehler',
  0x05040005: 'Speicher reicht nicht',
  0x06010000: 'Zugriff auf das Objekt nicht möglich',
  0x06010001: 'Objekt kann nur geschrieben werden',
  0x06010002: 'Objekt kann nur gelesen werden',
  0x06020000: 'Objekt gibt es nicht',
  0x06040041: 'Objekt lässt sich nicht in ein PDO abbilden',
  0x06040042: 'Anzahl und Länge der Objekte sprengen das PDO',
  0x06040043: 'Parameter passen nicht zusammen',
  0x06040047: 'Gerät intern nicht verträglich',
  0x06060000: 'Hardwarefehler beim Zugriff',
  0x06070010: 'Datentyp oder Länge passt nicht',
  0x06070012: 'Datentyp passt nicht, Länge zu groß',
  0x06070013: 'Datentyp passt nicht, Länge zu klein',
  0x06090011: 'Subindex gibt es nicht',
  0x06090030: 'Wert außerhalb des Bereichs',
  0x06090031: 'Wert zu groß',
  0x06090032: 'Wert zu klein',
  0x06090036: 'Höchstwert kleiner als Mindestwert',
  0x060a0023: 'Betriebsmittel nicht verfügbar (SDO-Verbindung)',
  0x08000000: 'allgemeiner Fehler',
  0x08000020: 'Daten lassen sich nicht übertragen oder speichern',
  0x08000021: 'Daten nicht übertragbar: lokale Steuerung',
  0x08000022: 'Daten nicht übertragbar: Gerätezustand',
  0x08000023: 'Objektverzeichnis nicht vorhanden',
  0x08000024: 'keine Daten verfügbar',
};
export const abortText = (code: number) => SDO_ABORT[code >>> 0] ?? 'unbekannter Abbruchcode';
const hex = (n: number, w: number) => (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
export const objText = (index: number, sub: number) => `${hex(index, 4)}h:${hex(sub, 2)}h`;

export class SdoError extends Error {
  constructor(readonly code: number, readonly index: number, readonly sub: number, readonly fromServer = true) {
    super(`SDO ${objText(index, sub)}: ${abortText(code)} (${hex(code, 8)}h${fromServer ? '' : ', Client'})`);
  }
}

/** CRC-16 der Block-Übertragung: Polynom x^16 + x^12 + x^5 + 1 (1021h), Startwert 0 */
export function crc16(data: Uint8Array, crc = 0) {
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** Verbindung für SDO: rohe 8-Byte-Botschaften in eine Richtung senden, die der Gegenseite empfangen */
export interface SdoLink {
  send(data: Uint8Array): void | Promise<void>;
  onReceive(cb: (data: Uint8Array) => void): () => void;
}

const u32 = (d: Uint8Array, o: number) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
const putU32 = (d: Uint8Array, o: number, v: number) => { d[o] = v & 0xff; d[o + 1] = (v >>> 8) & 0xff; d[o + 2] = (v >>> 16) & 0xff; d[o + 3] = (v >>> 24) & 0xff; };
function frame(b0: number, index = 0, sub = 0, rest: ArrayLike<number> = []) {
  const d = new Uint8Array(8);
  d[0] = b0; d[1] = index & 0xff; d[2] = index >> 8; d[3] = sub;
  d.set(Array.from(rest).slice(0, 4), 4);
  return d;
}
const abortFrame = (index: number, sub: number, code: number) => { const d = frame(0x80, index, sub); putU32(d, 4, code); return d; };
const muxOf = (d: Uint8Array) => ({ index: d[1] | (d[2] << 8), sub: d[3] });

export interface Timer { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }
const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };

export type SdoMode = 'auto' | 'segmented' | 'block';

/** SDO-Client: eine Übertragung zur Zeit, weitere warten in der Reihe */
export class SdoClient {
  /** Wartezeit auf jede Antwort in ms */
  timeout = 1000;
  /** Botschaften je Block bei Block-Übertragung (1 … 127) */
  blockSize = 127;
  private queue: Uint8Array[] = [];
  private waiter?: (d: Uint8Array | undefined) => void;
  private chain: Promise<unknown> = Promise.resolve();
  private off: () => void;

  constructor(private link: SdoLink, private timer: Timer = realTimer) {
    this.off = link.onReceive(d => { if (this.waiter) { const w = this.waiter; this.waiter = undefined; w(d); } else this.queue.push(d); });
  }
  dispose() { this.off(); }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => {});
    return run;
  }

  private next(index: number, sub: number): Promise<Uint8Array> {
    const q = this.queue.shift();
    if (q) return Promise.resolve(q);
    return new Promise((resolve, reject) => {
      const h = this.timer.set(() => { this.waiter = undefined; void this.link.send(abortFrame(index, sub, 0x05040000)); reject(new SdoError(0x05040000, index, sub, false)); }, this.timeout);
      this.waiter = d => { this.timer.clear(h); resolve(d!); };
    });
  }

  /** Antwort holen; Abbruch des Servers wird zum Fehler */
  private async reply(index: number, sub: number) {
    const d = await this.next(index, sub);
    if (d[0] === 0x80) throw new SdoError(u32(d, 4), index, sub);
    return d;
  }

  private async fail(index: number, sub: number, code: number): Promise<never> {
    await this.link.send(abortFrame(index, sub, code));
    throw new SdoError(code, index, sub, false);
  }

  /** Lesen (Upload). mode block: Block-Übertragung, sonst beschleunigt oder segmentiert, wie der Server antwortet */
  upload(index: number, sub: number, mode: SdoMode = 'auto'): Promise<Uint8Array> {
    return this.serial(() => (mode === 'block' ? this.blockUpload(index, sub) : this.normalUpload(index, sub)));
  }

  /** Schreiben (Download). auto: bis 4 Byte beschleunigt, sonst segmentiert */
  download(index: number, sub: number, data: Uint8Array, mode: SdoMode = 'auto'): Promise<void> {
    return this.serial(() => (mode === 'block' ? this.blockDownload(index, sub, data) : data.length <= 4 && mode === 'auto' ? this.expeditedDownload(index, sub, data) : this.segmentedDownload(index, sub, data)));
  }

  private async normalUpload(index: number, sub: number) {
    this.queue = [];
    await this.link.send(frame(0x40, index, sub));
    const r = await this.reply(index, sub);
    if (r[0] >> 5 !== 2) return this.fail(index, sub, 0x05040001);
    const m = muxOf(r);
    if (m.index !== index || m.sub !== sub) return this.fail(index, sub, 0x08000000);
    const e = r[0] & 2, s = r[0] & 1;
    if (e) return r.slice(4, 4 + (s ? 4 - ((r[0] >> 2) & 3) : 4));
    const size = s ? u32(r, 4) : undefined, parts: number[] = [];
    for (let toggle = 0; ; toggle ^= 1) {
      await this.link.send(frame(0x60 | (toggle << 4)));
      const g = await this.reply(index, sub);
      if (g[0] >> 5 !== 0) return this.fail(index, sub, 0x05040001);
      if (((g[0] >> 4) & 1) !== toggle) return this.fail(index, sub, 0x05030000);
      parts.push(...g.slice(1, 8 - ((g[0] >> 1) & 7)));
      if (g[0] & 1) break;
      if (size !== undefined && parts.length > size) return this.fail(index, sub, 0x06070012);
    }
    if (size !== undefined && parts.length !== size) return this.fail(index, sub, 0x06070010);
    return Uint8Array.from(parts);
  }

  private async expeditedDownload(index: number, sub: number, data: Uint8Array) {
    this.queue = [];
    await this.link.send(frame(0x23 | ((4 - data.length) << 2), index, sub, data));
    const r = await this.reply(index, sub);
    if (r[0] !== 0x60) return this.fail(index, sub, 0x05040001);
  }

  private async segmentedDownload(index: number, sub: number, data: Uint8Array) {
    this.queue = [];
    const init = frame(0x21, index, sub);
    putU32(init, 4, data.length);
    await this.link.send(init);
    const r = await this.reply(index, sub);
    if (r[0] !== 0x60) return this.fail(index, sub, 0x05040001);
    let toggle = 0;
    for (let pos = 0; pos < data.length || pos === 0; pos += 7) {
      const chunk = data.slice(pos, pos + 7), last = pos + 7 >= data.length, d = new Uint8Array(8);
      d[0] = (toggle << 4) | ((7 - chunk.length) << 1) | (last ? 1 : 0);
      d.set(chunk, 1);
      await this.link.send(d);
      const g = await this.reply(index, sub);
      if (g[0] >> 5 !== 1) return this.fail(index, sub, 0x05040001);
      if (((g[0] >> 4) & 1) !== toggle) return this.fail(index, sub, 0x05030000);
      toggle ^= 1;
      if (last) break;
    }
  }

  private async blockUpload(index: number, sub: number) {
    this.queue = [];
    const init = frame(0xa4, index, sub); // Block-Upload, CRC unterstützt
    init[4] = this.blockSize; init[5] = 0;
    await this.link.send(init);
    const r = await this.reply(index, sub);
    if (r[0] >> 5 !== 6 || r[0] & 1) return this.fail(index, sub, 0x05040001);
    const crcOn = !!(r[0] & 4), size = r[0] & 2 ? u32(r, 4) : undefined;
    const data: number[] = [];
    await this.link.send(frame(0xa3));
    let blk = this.blockSize;
    for (;;) {
      let expected = 1, done = false;
      for (;;) {
        const g = await this.next(index, sub);
        if (g[0] === 0x80 && g.length === 8 && expected === 1 && data.length === 0 && u32(g, 4) >= 0x05000000) throw new SdoError(u32(g, 4), index, sub);
        const seq = g[0] & 0x7f, last = !!(g[0] & 0x80);
        if (seq === expected) { data.push(...g.slice(1, 8)); expected++; if (last) { done = true; break; } }
        if (seq === blk || (last && seq !== expected - 1)) break;
        if (expected > blk) break;
      }
      await this.link.send(Uint8Array.of(0xa2, expected - 1, blk, 0, 0, 0, 0, 0));
      if (done) break;
      blk = this.blockSize;
    }
    const end = await this.reply(index, sub);
    if (end[0] >> 5 !== 6 || (end[0] & 3) !== 1) return this.fail(index, sub, 0x05040001);
    const out = Uint8Array.from(data.slice(0, data.length - ((end[0] >> 2) & 7)));
    if (crcOn && crc16(out) !== (end[1] | (end[2] << 8))) return this.fail(index, sub, 0x05040004);
    if (size !== undefined && out.length !== size) return this.fail(index, sub, 0x06070010);
    await this.link.send(frame(0xa1));
    return out;
  }

  private async blockDownload(index: number, sub: number, data: Uint8Array) {
    this.queue = [];
    const init = frame(0xc6, index, sub); // CRC unterstützt, Größe angegeben
    putU32(init, 4, data.length);
    await this.link.send(init);
    const r = await this.reply(index, sub);
    if (r[0] >> 5 !== 5 || r[0] & 3) return this.fail(index, sub, 0x05040001);
    const crcOn = !!(r[0] & 4);
    let blk = r[4];
    if (blk < 1 || blk > 127) return this.fail(index, sub, 0x05040002);
    let pos = 0;
    const segs = Math.max(1, Math.ceil(data.length / 7));
    let seg = 0; // nächstes Segment (0-basiert)
    while (seg < segs) {
      const start = seg;
      for (let seq = 1; seq <= blk && seg < segs; seq++, seg++) {
        pos = seg * 7;
        const chunk = data.slice(pos, pos + 7), d = new Uint8Array(8);
        d[0] = (seg === segs - 1 ? 0x80 : 0) | seq;
        d.set(chunk, 1);
        await this.link.send(d);
      }
      const ack = await this.reply(index, sub);
      if (ack[0] !== 0xa2) return this.fail(index, sub, 0x05040001);
      seg = start + ack[1]; // Wiederholen ab dem ersten nicht quittierten
      blk = ack[2];
      if (blk < 1 || blk > 127) return this.fail(index, sub, 0x05040002);
    }
    const lastLen = data.length - (segs - 1) * 7, crc = crcOn ? crc16(data) : 0;
    await this.link.send(Uint8Array.of(0xc1 | ((7 - lastLen) << 2), crc & 0xff, crc >> 8, 0, 0, 0, 0, 0));
    const end = await this.reply(index, sub);
    if (end[0] !== 0xa1) return this.fail(index, sub, 0x05040001);
  }
}

/** Objektverzeichnis des Servers: wirft einen Abbruchcode (Zahl), wenn es nicht geht */
export interface SdoDictionary {
  read(index: number, sub: number): Uint8Array;
  write(index: number, sub: number, data: Uint8Array): void;
}

type ServerState =
  | { kind: 'idle' }
  | { kind: 'up'; index: number; sub: number; data: Uint8Array; pos: number; toggle: number }
  | { kind: 'down'; index: number; sub: number; size?: number; buf: number[]; toggle: number }
  | { kind: 'blockUp'; index: number; sub: number; data: Uint8Array; blk: number; seg: number; started: boolean; crc: boolean; ended: boolean }
  | { kind: 'blockDown'; index: number; sub: number; size?: number; buf: number[]; expected: number; blk: number; crc: boolean; done: boolean };

/** SDO-Server (virtueller Knoten): beantwortet jede Anfrage sofort */
export class SdoServer {
  private st: ServerState = { kind: 'idle' };
  blockSize = 127;
  constructor(private dict: SdoDictionary, private reply: (d: Uint8Array) => void) {}

  private abort(index: number, sub: number, code: number) { this.st = { kind: 'idle' }; this.reply(abortFrame(index, sub, code)); }

  private tryDo<T>(index: number, sub: number, fn: () => T): T | undefined {
    try { return fn(); } catch (e) { this.abort(index, sub, typeof e === 'number' ? e : 0x08000000); return undefined; }
  }

  receive(d: Uint8Array) {
    const st = this.st, cs = d[0] >> 5;
    // Block-Download: Segmente haben keine Befehlsbits
    if (st.kind === 'blockDown' && !st.done) return this.blockDownSegment(st, d);
    if (d[0] === 0x80) { this.st = { kind: 'idle' }; return; }
    const { index, sub } = muxOf(d);
    switch (cs) {
      case 2: { // Upload einleiten
        const data = this.tryDo(index, sub, () => this.dict.read(index, sub));
        if (!data) return;
        if (data.length <= 4) { this.st = { kind: 'idle' }; this.reply(frame(0x43 | ((4 - data.length) << 2), index, sub, data)); return; }
        const r = frame(0x41, index, sub); putU32(r, 4, data.length);
        this.st = { kind: 'up', index, sub, data, pos: 0, toggle: 0 };
        this.reply(r);
        return;
      }
      case 3: { // Upload-Segment
        if (st.kind !== 'up') return this.abort(0, 0, 0x05040001);
        const t = (d[0] >> 4) & 1;
        if (t !== st.toggle) return this.abort(st.index, st.sub, 0x05030000);
        const chunk = st.data.slice(st.pos, st.pos + 7), last = st.pos + 7 >= st.data.length, r = new Uint8Array(8);
        r[0] = (t << 4) | ((7 - chunk.length) << 1) | (last ? 1 : 0);
        r.set(chunk, 1);
        st.pos += 7; st.toggle ^= 1;
        if (last) this.st = { kind: 'idle' };
        this.reply(r);
        return;
      }
      case 1: { // Download einleiten
        const e = d[0] & 2, s = d[0] & 1;
        if (e) {
          const data = d.slice(4, 4 + (s ? 4 - ((d[0] >> 2) & 3) : 4));
          if (this.tryDo(index, sub, () => { this.dict.write(index, sub, data); return true; })) { this.st = { kind: 'idle' }; this.reply(frame(0x60, index, sub)); }
          return;
        }
        this.st = { kind: 'down', index, sub, size: s ? u32(d, 4) : undefined, buf: [], toggle: 0 };
        this.reply(frame(0x60, index, sub));
        return;
      }
      case 0: { // Download-Segment
        if (st.kind !== 'down') return this.abort(0, 0, 0x05040001);
        const t = (d[0] >> 4) & 1;
        if (t !== st.toggle) return this.abort(st.index, st.sub, 0x05030000);
        st.buf.push(...d.slice(1, 8 - ((d[0] >> 1) & 7)));
        const r = Uint8Array.of(0x20 | (t << 4), 0, 0, 0, 0, 0, 0, 0);
        st.toggle ^= 1;
        if (d[0] & 1) {
          if (st.size !== undefined && st.size !== st.buf.length) return this.abort(st.index, st.sub, 0x06070010);
          const data = Uint8Array.from(st.buf);
          if (!this.tryDo(st.index, st.sub, () => { this.dict.write(st.index, st.sub, data); return true; })) return;
          this.st = { kind: 'idle' };
        }
        this.reply(r);
        return;
      }
      case 5: { // Block-Upload: einleiten (0), Start (3), Quittung (2), Ende (1)
        const sc = d[0] & 3;
        if (sc === 0) {
          const data = this.tryDo(index, sub, () => this.dict.read(index, sub));
          if (!data) return;
          const blk = d[4];
          if (blk < 1 || blk > 127) return this.abort(index, sub, 0x05040002);
          this.st = { kind: 'blockUp', index, sub, data, blk, seg: 0, started: false, crc: !!(d[0] & 4), ended: false };
          const r = frame(0xc6, index, sub); putU32(r, 4, data.length);
          this.reply(r);
          return;
        }
        if (st.kind !== 'blockUp') return this.abort(0, 0, 0x05040001);
        if (sc === 3) { st.started = true; return this.sendBlock(st); }
        if (sc === 2) {
          const segs = Math.max(1, Math.ceil(st.data.length / 7));
          st.seg = Math.min(segs, st.seg + d[1]);
          st.blk = d[2];
          if (st.blk < 1 || st.blk > 127) return this.abort(st.index, st.sub, 0x05040002);
          if (st.seg >= segs) {
            const n = 7 - (st.data.length - (segs - 1) * 7), crc = st.crc ? crc16(st.data) : 0;
            st.ended = true;
            this.reply(Uint8Array.of(0xc1 | (n << 2), crc & 0xff, crc >> 8, 0, 0, 0, 0, 0));
            return;
          }
          return this.sendBlock(st);
        }
        if (sc === 1) { this.st = { kind: 'idle' }; return; }
        return this.abort(st.index, st.sub, 0x05040001);
      }
      case 6: { // Block-Download: einleiten (0) oder Ende (1)
        if (!(d[0] & 1)) {
          this.st = { kind: 'blockDown', index, sub, size: d[0] & 2 ? u32(d, 4) : undefined, buf: [], expected: 1, blk: this.blockSize, crc: !!(d[0] & 4), done: false };
          const r = frame(0xa4, index, sub); r[4] = this.blockSize;
          this.reply(r);
          return;
        }
        if (st.kind !== 'blockDown' || !st.done) return this.abort(0, 0, 0x05040001);
        const data = Uint8Array.from(st.buf.slice(0, st.buf.length - ((d[0] >> 2) & 7)));
        if (st.crc && crc16(data) !== (d[1] | (d[2] << 8))) return this.abort(st.index, st.sub, 0x05040004);
        if (st.size !== undefined && st.size !== data.length) return this.abort(st.index, st.sub, 0x06070010);
        if (!this.tryDo(st.index, st.sub, () => { this.dict.write(st.index, st.sub, data); return true; })) return;
        this.st = { kind: 'idle' };
        this.reply(Uint8Array.of(0xa1, 0, 0, 0, 0, 0, 0, 0));
        return;
      }
      default: return this.abort(index, sub, 0x05040001);
    }
  }

  private sendBlock(st: Extract<ServerState, { kind: 'blockUp' }>) {
    const segs = Math.max(1, Math.ceil(st.data.length / 7));
    for (let seq = 1, k = st.seg; seq <= st.blk && k < segs; seq++, k++) {
      const chunk = st.data.slice(k * 7, k * 7 + 7), r = new Uint8Array(8);
      r[0] = (k === segs - 1 ? 0x80 : 0) | seq;
      r.set(chunk, 1);
      this.reply(r);
    }
  }

  private blockDownSegment(st: Extract<ServerState, { kind: 'blockDown' }>, d: Uint8Array) {
    if (d[0] === 0x80) { this.st = { kind: 'idle' }; return; }
    const seq = d[0] & 0x7f, last = !!(d[0] & 0x80);
    if (seq === st.expected) { st.buf.push(...d.slice(1, 8)); st.expected++; }
    if (seq === st.blk || last) {
      const ack = st.expected - 1;
      if (last && seq === ack) st.done = true;
      st.expected = 1;
      this.reply(Uint8Array.of(0xa2, ack, st.blk, 0, 0, 0, 0, 0));
    }
  }
}
