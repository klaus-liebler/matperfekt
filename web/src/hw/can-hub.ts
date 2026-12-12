// CAN-Hub (docs/can-app-konzept.md, Abschnitt 4.2): benannte Kanäle (can0, can1, virtuell0 …), je Kanal ein Adapter.
// Alle Botschaften laufen durch den Hub: Er setzt den Kanalnamen, legt sie im Ringpuffer der Messung ab und gibt sie an
// die Abonnenten (Trace, Echtzeitlauf, Diagnose, Skripte). Senden geht über den Hub, damit „nur mithören“ und
// „Senden gesperrt“ an einer Stelle gelten.
//
// canAdapter(), setCanAdapter() und onCanFrame() sind die alte Schnittstelle (ein Adapter für die ganze App) und
// beziehen sich auf den ersten Kanal.
import type { CanAdapter, CanFrame } from './can';

export interface CanChannel {
  /** z. B. can0 */
  readonly name: string;
  readonly adapter: CanAdapter;
  /** Kanal am Adapter (mehrkanalige gs_usb-Adapter); 0 bei allen anderen */
  index: number;
  bitrate: number;
  /** 0: klassisches CAN */
  dataBitrate: number;
  /** Keine Bestätigung auf dem Bus; der Hub lehnt Senden ab */
  listenOnly: boolean;
  /** Senden gesperrt (Netzwerk-Rechte): Der Adapter bestätigt, aber der Hub schickt nichts */
  txLocked: boolean;
}

export interface CanFilter {
  /** Nur dieser Kanal */
  ch?: string;
  /** Kennung und Maske: passt, wenn (Kennung & Maske) == (id & Maske); ohne Maske genau diese Kennung */
  id?: number;
  mask?: number;
  /** Nur 11 Bit (false) oder nur 29 Bit (true) */
  ext?: boolean;
  /** Eigene Botschaften (Echo) mitliefern; Standard: ja */
  tx?: boolean;
}

export function matches(f: CanFrame, flt?: CanFilter) {
  if (!flt) return true;
  if (flt.ch !== undefined && f.ch !== flt.ch) return false;
  if (flt.ext !== undefined && f.ext !== flt.ext) return false;
  if (flt.tx === false && f.tx) return false;
  if (flt.id !== undefined) {
    const m = flt.mask ?? (f.ext ? 0x1fffffff : 0x7ff);
    if (((f.id ^ flt.id) & m) >>> 0) return false;
  }
  return true;
}

const F_EXT = 1, F_RTR = 2, F_TX = 4, F_FD = 8, F_BRS = 16, F_ERR = 32;

/**
 * Ringpuffer der Messung als Struct-of-Arrays: Zeit, Kennung, Merker, Länge, Kanal, Daten (64 Byte je Platz).
 * Bei vollem Puffer fallen die ältesten Botschaften heraus.
 */
export class CanRing {
  readonly t: Float64Array;
  readonly id: Uint32Array;
  readonly flags: Uint8Array;
  readonly len: Uint8Array;
  readonly ch: Uint16Array;
  readonly data: Uint8Array;
  /** Kanalnamen zu den Nummern in ch */
  readonly names: string[] = [];
  private head = 0;
  /** Zahl der Botschaften im Puffer */
  size = 0;
  /** Alle seit dem Leeren, auch die herausgefallenen */
  total = 0;

  constructor(readonly capacity = 100_000) {
    this.t = new Float64Array(capacity); this.id = new Uint32Array(capacity); this.flags = new Uint8Array(capacity);
    this.len = new Uint8Array(capacity); this.ch = new Uint16Array(capacity); this.data = new Uint8Array(capacity * 64);
  }

  push(f: CanFrame) {
    const i = this.head;
    let c = this.names.indexOf(f.ch ?? '');
    if (c < 0) c = this.names.push(f.ch ?? '') - 1;
    const n = Math.min(64, f.data.length);
    this.t[i] = f.t; this.id[i] = f.id; this.len[i] = n; this.ch[i] = c;
    this.flags[i] = (f.ext ? F_EXT : 0) | (f.rtr ? F_RTR : 0) | (f.tx ? F_TX : 0) | (f.fd ? F_FD : 0) | (f.brs ? F_BRS : 0) | (f.err ? F_ERR : 0);
    this.data.set(f.data.subarray(0, n), i * 64);
    this.head = (i + 1) % this.capacity;
    this.size = Math.min(this.capacity, this.size + 1);
    this.total++;
  }

  /** k-te Botschaft im Puffer, 0 die älteste */
  get(k: number): CanFrame {
    if (k < 0 || k >= this.size) throw new RangeError(`Botschaft ${k} liegt nicht im Puffer (${this.size})`);
    const i = (this.head - this.size + k + this.capacity) % this.capacity, fl = this.flags[i];
    const f: CanFrame = { t: this.t[i], id: this.id[i], ext: !!(fl & F_EXT), data: this.data.slice(i * 64, i * 64 + this.len[i]), ch: this.names[this.ch[i]] };
    if (fl & F_RTR) f.rtr = true;
    if (fl & F_TX) f.tx = true;
    if (fl & F_FD) f.fd = true;
    if (fl & F_BRS) f.brs = true;
    if (fl & F_ERR) f.err = true;
    return f;
  }

  toArray() { return Array.from({ length: this.size }, (_, k) => this.get(k)); }
  clear() { this.head = 0; this.size = 0; this.total = 0; }
}

type Listener = { fn: (f: CanFrame) => void; filter?: CanFilter };

export class CanHub {
  private list: CanChannel[] = [];
  private subs = new Set<Listener>();
  private changeSubs = new Set<() => void>();
  ring: CanRing;

  constructor(capacity = 100_000) { this.ring = new CanRing(capacity); }

  get channels(): readonly CanChannel[] { return this.list; }
  /** Kanal nach Namen; leer oder ohne Namen: der erste */
  channel(name = ''): CanChannel | undefined { return name ? this.list.find(c => c.name === name) : this.list[0]; }
  /** Nächster freier Name mit diesem Anfang: can0, can1 … bzw. virtuell0 … */
  freeName(prefix = 'can') { let i = 0; while (this.list.some(c => c.name === prefix + i)) i++; return prefix + i; }

  /** Kanal anlegen; ein vorhandener gleichen Namens wird ersetzt (Adapter abgemeldet, nicht geschlossen) */
  add(name: string, adapter: CanAdapter, opts: Partial<Omit<CanChannel, 'name' | 'adapter'>> = {}): CanChannel {
    if (!/^[A-Za-z_][\w-]*$/.test(name)) throw new Error(`Ungültiger Kanalname „${name}“ (Buchstaben, Ziffern, _ und -)`);
    const ch: CanChannel = { name, adapter, index: 0, bitrate: 500000, dataBitrate: 0, listenOnly: false, txLocked: false, ...opts };
    const old = this.list.findIndex(c => c.name === name);
    if (old >= 0) { this.detach(this.list[old]); this.list[old] = ch; } else this.list.push(ch);
    adapter.onFrame = f => this.deliver({ ...f, ch: name });
    this.changed();
    return ch;
  }

  /** Kanal entfernen (Adapter abgemeldet, nicht geschlossen) */
  remove(name: string) {
    const i = this.list.findIndex(c => c.name === name);
    if (i < 0) return;
    this.detach(this.list[i]);
    this.list.splice(i, 1);
    this.changed();
  }

  private detach(c: CanChannel) { c.adapter.onFrame = undefined; }

  /** Bitrate usw. anwenden und den Adapter starten */
  async start(name = '', opts: Partial<Pick<CanChannel, 'bitrate' | 'dataBitrate' | 'listenOnly' | 'txLocked'>> = {}) {
    const c = this.need(name);
    Object.assign(c, opts);
    await c.adapter.start(c.bitrate, c.listenOnly, c.dataBitrate || undefined);
    this.changed();
  }

  /** Botschaft senden; ch fehlt: der erste Kanal */
  async send(f: Omit<CanFrame, 't'>) {
    const c = this.need(f.ch ?? '');
    if (c.listenOnly) throw new Error(`Kanal ${c.name} hört nur mit: Senden ist gesperrt`);
    if (c.txLocked) throw new Error(`Kanal ${c.name}: Senden gesperrt`);
    if (!c.adapter.open) throw new Error(`Kanal ${c.name}: Adapter ist nicht verbunden`);
    const { ch: _, ...rest } = f;
    await c.adapter.send(rest);
  }

  private need(name: string) {
    const c = this.channel(name);
    if (!c) throw new Error(name ? `Kein CAN-Kanal „${name}“` : 'Kein CAN-Adapter verbunden');
    return c;
  }

  /** Botschaften (mit Kanalnamen); Rückgabe meldet ab */
  subscribe(fn: (f: CanFrame) => void, filter?: CanFilter) {
    const l: Listener = { fn, filter };
    this.subs.add(l);
    return () => { this.subs.delete(l); };
  }
  /** Kanäle angelegt, entfernt oder gestartet */
  onChange(fn: () => void) { this.changeSubs.add(fn); return () => { this.changeSubs.delete(fn); }; }
  private changed() { this.changeSubs.forEach(l => l()); }

  private deliver(f: CanFrame) {
    this.ring.push(f);
    for (const l of [...this.subs]) if (matches(f, l.filter)) l.fn(f);
  }

  /** Größe des Ringpuffers ändern (leert ihn) */
  setCapacity(n: number) { if (n !== this.ring.capacity) { this.ring = new CanRing(n); this.changed(); } }

  /** Alle Kanäle entfernen und den Puffer leeren (Tests, neue Messung) */
  reset() { for (const c of this.list) this.detach(c); this.list = []; this.ring.clear(); this.changed(); }
}

/** Der Hub der App */
export const hub = new CanHub();

// ---- Virtuelle Kanäle: Rückschleife ohne Hardware ----

/** Teilnehmer an einem virtuellen Bus (virtueller Adapter, virtuelles Steuergerät) */
export interface VirtualNode { receive(f: CanFrame): void }

/**
 * Virtueller Bus: Was ein Teilnehmer sendet, hören alle anderen (wie auf dem echten Bus); der Absender bekommt es als
 * Echo mit tx. Zeit in s seit dem Anlegen.
 */
export class VirtualCanBus {
  private nodes = new Set<VirtualNode>();
  private queue: { from?: VirtualNode; f: CanFrame }[] = [];
  private busy = false;
  private t0: number;
  constructor(private now: () => number = () => performance.now()) { this.t0 = now(); }
  time() { return (this.now() - this.t0) / 1000; }
  attach(n: VirtualNode) { this.nodes.add(n); return () => { this.nodes.delete(n); }; }
  transmit(from: VirtualNode | undefined, f: Omit<CanFrame, 't' | 'tx' | 'ch'>) {
    // Antwortet ein Teilnehmer noch während der Zustellung, kommt seine Botschaft danach dran: Alle sehen dieselbe Reihenfolge
    this.queue.push({ from, f: { ...f, t: this.time() } });
    if (this.busy) return;
    this.busy = true;
    try {
      for (let q = this.queue.shift(); q; q = this.queue.shift()) for (const n of [...this.nodes]) n.receive(n === q.from ? { ...q.f, tx: true } : { ...q.f });
    } finally { this.busy = false; this.queue = []; }
  }
}

/** Adapter an einem virtuellen Bus; ohne Bus ein eigener (Rückschleife nur mit dem Echo) */
export class VirtualCanAdapter implements CanAdapter, VirtualNode {
  readonly kind = 'virtual' as const;
  open = true;
  started = false;
  listenOnly = false;
  onFrame?: (f: CanFrame) => void;
  onError?: (message: string) => void;
  private off: () => void;
  constructor(readonly bus = new VirtualCanBus(), readonly name = 'Virtueller Kanal') { this.off = bus.attach(this); }
  async start(_bitrate: number, listenOnly = false) { this.started = true; this.listenOnly = listenOnly; }
  async send(f: Omit<CanFrame, 't'>) {
    if (!this.open) throw new Error('Virtueller Kanal ist geschlossen');
    const { tx: _tx, ch: _ch, ...rest } = f;
    this.bus.transmit(this, rest);
  }
  receive(f: CanFrame) { if (this.open) this.onFrame?.(f); }
  async close() { this.open = false; this.off(); }
}

// ---- Alte Schnittstelle: ein Adapter, der erste Kanal ----

/** Adapter des ersten Kanals, wenn verbunden */
export const canAdapter = () => { const a = hub.channel()?.adapter; return a?.open ? a : undefined; };
/** Adapter als ersten Kanal (Name can0, wenn noch keiner da ist); undefined entfernt den ersten Kanal */
export function setCanAdapter(a: CanAdapter | undefined) {
  const first = hub.channel();
  if (!a) { if (first) hub.remove(first.name); return; }
  if (first) {
    const ch = hub.add(first.name, a, { bitrate: first.bitrate, dataBitrate: first.dataBitrate, listenOnly: first.listenOnly, txLocked: first.txLocked });
    // ersetzt an derselben Stelle, bleibt also der erste
    void ch;
  } else hub.add('can0', a);
}
export const onCanAdapterChange = (l: () => void) => hub.onChange(l);
/** Botschaften des ersten Kanals (Trace im Tab Gerät); Rückgabe meldet ab */
export function onCanFrame(l: (f: CanFrame) => void) {
  return hub.subscribe(f => { if (f.ch === hub.channel()?.name) l(f); });
}
