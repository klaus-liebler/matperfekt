// Aufnahme eines Logikanalysators: 8 Kanäle, ein Byte je Abtastwert, dazu ODER/UND je 256 und je 65536 Werte. Damit sind
// Zeichnen beliebiger Ausschnitte und die Suche nach der nächsten Flanke auch bei vielen Millionen Werten schnell.

const CB = 20, CHUNK = 1 << CB, CM = CHUNK - 1;
export const MAX_SAMPLES = 500_000_000;

/** Wachsendes Byte-Feld */
class Bytes {
  data = new Uint8Array(1024);
  set(i: number, v: number) { if (i >= this.data.length) { const d = new Uint8Array(this.data.length * 2); d.set(this.data); this.data = d; } this.data[i] = v; }
}

export class Capture {
  n = 0;
  /** Abtastwert des Triggers */
  trigger?: number;
  names: string[] = [];
  private chunks: Uint8Array[] = [];
  private or1 = new Bytes(); private and1 = new Bytes(); private or2 = new Bytes(); private and2 = new Bytes();
  constructor(readonly rate: number) {}

  get seconds() { return this.n / this.rate; }
  at(i: number) { return this.chunks[i >>> CB][i & CM]; }

  append(d: Uint8Array) {
    for (let k = 0; k < d.length;) {
      const c = this.n >>> CB, o = this.n & CM, take = Math.min(d.length - k, 256 - (this.n & 255));
      if (c === this.chunks.length) this.chunks.push(new Uint8Array(CHUNK));
      const chunk = this.chunks[c];
      let or = 0, and = 255;
      for (let j = 0; j < take; j++) { const v = d[k + j]; chunk[o + j] = v; or |= v; and &= v; }
      const b = this.n >>> 8, bb = b >>> 8;
      if (this.n & 255) { or |= this.or1.data[b]; and &= this.and1.data[b]; }
      this.or1.set(b, or); this.and1.set(b, and);
      this.or2.set(bb, this.n & 65535 ? this.or2.data[bb] | or : or); this.and2.set(bb, this.n & 65535 ? this.and2.data[bb] & and : and);
      this.n += take; k += take;
    }
  }

  /** ODER und UND der Werte a … b−1 */
  range(a: number, b: number): [number, number] {
    let or = 0, and = 255;
    for (let i = Math.max(0, a), end = Math.min(this.n, b); i < end;) {
      if (!(i & 65535) && i + 65536 <= end) { or |= this.or2.data[i >>> 16]; and &= this.and2.data[i >>> 16]; i += 65536; }
      else if (!(i & 255) && i + 256 <= end) { or |= this.or1.data[i >>> 8]; and &= this.and1.data[i >>> 8]; i += 256; }
      else { const v = this.at(i++); or |= v; and &= v; }
    }
    return [or, and];
  }

  /** Erster Wert nach i, der sich in mask von Wert i unterscheidet; n, wenn keiner */
  next(i: number, mask: number): number {
    if (i >= this.n - 1) return this.n;
    const v = this.at(i) & mask;
    for (let k = i + 1; k < this.n;) {
      if (!(k & 65535) && (this.or2.data[k >>> 16] & mask) === v && (this.and2.data[k >>> 16] & mask) === v) { k += 65536; continue; }
      if (!(k & 255) && (this.or1.data[k >>> 8] & mask) === v && (this.and1.data[k >>> 8] & mask) === v) { k += 256; continue; }
      const c = this.chunks[k >>> CB], end = Math.min(this.n, (k | 255) + 1);
      for (; k < end; k++) if ((c[k & CM] & mask) !== v) return k;
    }
    return this.n;
  }
  /** Beginn des Abschnitts, in dem mask denselben Wert hat wie bei i (die Flanke davor); 0, wenn keine */
  start(i: number, mask: number): number {
    const v = this.at(i) & mask;
    for (let k = i; k > 0;) {
      const p = k - 1; // zu prüfender Wert
      if ((k & 65535) === 0 && (this.or2.data[p >>> 16] & mask) === v && (this.and2.data[p >>> 16] & mask) === v) { k -= 65536; continue; }
      if ((k & 255) === 0 && (this.or1.data[p >>> 8] & mask) === v && (this.and1.data[p >>> 8] & mask) === v) { k -= 256; continue; }
      if ((this.at(p) & mask) !== v) return k;
      k = p;
    }
    return 0;
  }
  /** Werte a … b−1 als ein Feld */
  slice(a: number, b: number): Uint8Array<ArrayBuffer> {
    const end = Math.min(b, this.n), out = new Uint8Array(Math.max(0, end - a));
    for (let i = a; i < end;) { const take = Math.min(end - i, CHUNK - (i & CM)); out.set(this.chunks[i >>> CB].subarray(i & CM, (i & CM) + take), i - a); i += take; }
    return out;
  }
}

/** Triggerbedingung je Kanal wie in sigrok: egal, low, high, steigend, fallend, beide Flanken. Alle müssen im selben Abtastwert zutreffen. */
export type Cond = '' | '0' | '1' | 'r' | 'f' | 'e';

export class Trigger {
  private hi = 0; private lo = 0; private rise = 0; private fall = 0; private edge = 0;
  private prev = -1;
  constructor(conds: Cond[]) {
    conds.forEach((c, k) => {
      const b = 1 << k;
      if (c === '1') this.hi |= b; else if (c === '0') this.lo |= b; else if (c === 'r') this.rise |= b; else if (c === 'f') this.fall |= b; else if (c === 'e') this.edge |= b;
    });
  }
  get empty() { return !(this.hi | this.lo | this.rise | this.fall | this.edge); }
  /** Stelle in d, an der die Bedingung zutrifft, sonst −1. Der letzte Wert zählt als Vorgänger des nächsten Stücks. */
  find(d: Uint8Array): number {
    const { hi, lo, rise, fall, edge } = this, edges = rise | fall | edge;
    let p = this.prev;
    for (let i = 0; i < d.length; i++) {
      const v = d[i];
      if ((v & hi) === hi && !(v & lo) && (!edges || (p >= 0 && (v & ~p & rise) === rise && (~v & p & fall) === fall && ((v ^ p) & edge) === edge))) return i;
      p = v;
    }
    this.prev = p;
    return -1;
  }
}

/** Nimmt den Datenstrom entgegen und schreibt Vorlauf, Trigger und Nachlauf in die Aufnahme */
export class Recorder {
  readonly capture: Capture;
  private trigger?: Trigger;
  private pre: Uint8Array[] = [];
  private preLength = 0;
  done = false;
  /** limit: Abtastwerte insgesamt; ratio: Anteil davon vor dem Trigger (0 … 1) */
  constructor(rate: number, readonly limit: number, conds: Cond[] = [], ratio = 0) {
    this.capture = new Capture(rate);
    const t = new Trigger(conds);
    if (!t.empty) { this.trigger = t; this.before = Math.round(limit * ratio); }
  }
  private before = 0;
  get waiting() { return !!this.trigger; }

  push(d: Uint8Array) {
    if (this.done) return;
    if (this.trigger) {
      const k = this.trigger.find(d);
      if (k < 0) {
        if (!this.before) return;
        this.pre.push(d); this.preLength += d.length;
        while (this.preLength - this.pre[0].length >= this.before) this.preLength -= this.pre.shift()!.length;
        return;
      }
      this.trigger = undefined;
      // k Werte dieses Stücks liegen vor dem Trigger, davor der gemerkte Vorlauf
      let skip = Math.max(0, this.preLength + k - this.before);
      for (const p of this.pre) { this.capture.append(p.subarray(Math.min(skip, p.length))); skip = Math.max(0, skip - p.length); }
      this.pre = [];
      this.capture.append(d.subarray(Math.min(skip, k), k));
      this.capture.trigger = this.capture.n;
      d = d.subarray(k);
    }
    const room = this.limit - this.capture.n;
    this.capture.append(d.length > room ? d.subarray(0, room) : d);
    this.done = this.capture.n >= this.limit;
  }
}
