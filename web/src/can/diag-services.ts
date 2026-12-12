// OBD-2- und UDS-Dienste: Anfragen, Antworten, Tabellen (docs/can-obd.md). Texte und Formeln stehen in diag-tables/*.json.
import type { CanFrame } from '../hw/can';
import { IsoTpLink } from '../hw/diag/isotp';
import { realTimer, type DiagPort, type Timer } from '../hw/diag/port';
import pidTable from './diag-tables/obd-pids.json';
import serviceTable from './diag-tables/dienste.json';

export interface Pid { pid: number; name: string; bytes: number; faktor: number; offset: number; einheit: string }
export const PIDS = new Map<number, Pid>(pidTable.pids.map(p => [parseInt(p.pid, 16), { ...p, pid: parseInt(p.pid, 16) }]));
export const pidValue = (p: Pid, d: ArrayLike<number>) => {
  let raw = 0;
  for (let i = 0; i < p.bytes; i++) raw = raw * 256 + d[i];
  return raw * p.faktor + p.offset;
};

const texts = (art: string) => new Map(serviceTable.zeilen.filter(z => z.art === art).map(z => [z.nr, z.name]));
const OBD = texts('obd'), UDS = texts('uds'), NRC = texts('ablehnung'), AREAS = texts('fehlerbereich');
export const hex = (n: number, w = 2) => n.toString(16).toUpperCase().padStart(w, '0');
export const hexBytes = (d: ArrayLike<number>) => Array.from(d, b => hex(b)).join(' ');
export const serviceText = (sid: number) => OBD.get(hex(sid)) ?? UDS.get(hex(sid)) ?? 'unbekannter Dienst';
export const nrcText = (c: number) => `${hex(c)}h ${NRC.get(hex(c)) ?? 'unbekannter Grund'}`;

/** Eine vollständige Diagnosebotschaft als Text (Trace) */
export function describeService(d: Uint8Array): string {
  const s = d[0];
  if (s === 0x7f && d.length >= 3) return `abgelehnt: ${serviceText(d[1])}, ${nrcText(d[2])}`;
  const answer = !!(s & 0x40), sid = s & ~0x40;
  if (!OBD.has(hex(sid)) && !UDS.has(hex(sid))) return '';
  let more = '';
  if (sid === 1 && d.length > 1) {
    const p = PIDS.get(d[1]);
    more = `, PID ${hex(d[1])}${p ? ` ${p.name}` : ''}${p && answer && d.length >= 2 + p.bytes ? ` = ${+pidValue(p, d.subarray(2)).toFixed(2)} ${p.einheit}`.trimEnd() : ''}`;
  } else if ((sid === 0x22 || sid === 0x2e) && d.length > 2) more = `, ${hex(d[1] << 8 | d[2], 4)}`;
  return `${answer ? 'Antwort' : 'Anfrage'} ${hex(sid)} ${serviceText(sid)}${more}`;
}

// ---- Fehlercodes ----

export interface Dtc { code: string; text: string; art: string }
export const dtcCode = (a: number, b: number) => `${'PCBU'[a >> 6]}${a >> 4 & 3}${hex(a & 15, 1)}${hex(b)}`;
const SYSTEM: Record<string, string> = { P: 'Antrieb', C: 'Fahrwerk', B: 'Karosserie', U: 'Netzwerk' };
/** Belegter Klartext: System und bei P0xxx der Bereich. Der einzelne Fehler steht in keiner freien Liste. */
export const dtcText = (code: string) => AREAS.get(code.slice(0, 3)) ?? `${SYSTEM[code[0]]}${code[0] === 'P' && code[1] === '1' ? ', herstellereigen' : ''}`;

/** Antwort auf 03, 07 oder 0A: je Fehler zwei Byte; bei CAN davor ihre Zahl (dann ist die Länge ungerade) */
export function parseObdDtcs(d: Uint8Array, art: string): Dtc[] {
  const r: Dtc[] = [];
  for (let i = d.length % 2 ? 1 : 2; i + 1 < d.length; i += 2) if (d[i] || d[i + 1]) { const code = dtcCode(d[i], d[i + 1]); r.push({ code, text: dtcText(code), art }); }
  return r;
}
/** Antwort auf 19 02: Echo, Maske, dann je Fehler drei Byte Code und ein Byte Zustand */
export function parseUdsDtcs(d: Uint8Array): Dtc[] {
  const r: Dtc[] = [];
  for (let i = 3; i + 3 < d.length; i += 4) {
    const code = dtcCode(d[i], d[i + 1]), s = d[i + 3];
    r.push({ code: `${code}-${hex(d[i + 2])}`, text: dtcText(code), art: [s & 1 && 'liegt an', s & 8 && 'gespeichert', s & 4 && 'anstehend'].filter(Boolean).join(', ') || 'nicht aktiv' });
  }
  return r;
}

export const asciiText = (d: Uint8Array) => Array.from(d, b => b >= 32 && b < 127 ? String.fromCharCode(b) : '').join('').trim();

// ---- Anfrage und Antwort ----

/** Dienste, die nur lesen. Alles andere braucht die ausdrückliche Freigabe je Anfrage. */
const READ = new Set([0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0a, 0x19, 0x22, 0x3e]);
export const isReadOnly = (q: ArrayLike<number>) => READ.has(q[0]) || (q[0] === 0x10 && q[1] === 1);

export class NegativeResponse extends Error {
  constructor(readonly service: number, readonly code: number) { super(`Steuergerät lehnt ab: ${serviceText(service)}, ${nrcText(code)}`); }
}
export class NoResponse extends Error {}

/** So viele Byte nach der Dienstnummer wiederholt die Antwort */
const echo = (sid: number) => [0x22, 0x2e, 0x2f].includes(sid) ? 2 : [0x01, 0x02, 0x09, 0x10, 0x19, 0x27, 0x31, 0x3e].includes(sid) ? 1 : 0;

/** Verbindung zu einem Steuergerät: eine Anfrage nach der anderen, wartet bei „Antwort folgt“ länger */
export class DiagClient {
  private link: IsoTpLink;
  private queue: Promise<unknown> = Promise.resolve();
  private wait?: { q: Uint8Array; resolve: (d: Uint8Array) => void; reject: (e: Error) => void; h: unknown };
  private closed = false;
  constructor(port: DiagPort, readonly tx: number, readonly rx: number, ext = false, private timer: Timer = realTimer) {
    this.link = new IsoTpLink(port, { txId: tx, rxId: rx, ext, timer });
    this.link.onMessage = d => this.received(d);
    this.link.onError = e => this.end()?.reject(e);
  }
  /** Antwort ohne eigene Anfrage (auf eine Anfrage an alle) */
  onUnsolicited?: (d: Uint8Array) => void;

  /** write: der Nutzer hat genau diese Anfrage bestätigt (nur nötig, wenn sie etwas verändert) */
  request(q: ArrayLike<number>, opts: { timeout?: number; write?: boolean } = {}): Promise<Uint8Array> {
    const data = Uint8Array.from(q);
    if (!isReadOnly(data) && !opts.write) return Promise.reject(new Error(`${serviceText(data[0])} verändert das Steuergerät und braucht eine Bestätigung`));
    const r = this.queue.then(() => this.exchange(data, opts.timeout ?? 1000));
    this.queue = r.catch(() => {});
    return r;
  }
  close() { this.closed = true; this.link.close(); this.end()?.reject(new Error('Diagnose beendet')); }

  private end() { const w = this.wait; this.wait = undefined; if (w) this.timer.clear(w.h); return w; }
  private exchange(q: Uint8Array, ms: number) {
    if (this.closed) return Promise.reject(new Error('Diagnose beendet'));
    return new Promise<Uint8Array>((resolve, reject) => {
      this.wait = { q, resolve, reject, h: undefined };
      this.arm(ms);
      this.link.send(q).catch(e => this.end()?.reject(e as Error));
    });
  }
  private arm(ms: number) {
    const w = this.wait!;
    this.timer.clear(w.h);
    w.h = this.timer.set(() => this.end()?.reject(new NoResponse(`Keine Antwort von ${hex(this.rx, 3)}h`)), ms);
  }
  private received(d: Uint8Array) {
    const w = this.wait;
    if (w && d[0] === 0x7f && d[1] === w.q[0]) {
      if (d[2] === 0x78) this.arm(5000); else this.end()!.reject(new NegativeResponse(d[1], d[2]));
      return;
    }
    if (w && d[0] === w.q[0] + 0x40 && Array.from({ length: echo(w.q[0]) }, (_, i) => d[1 + i] === w.q[1 + i]).every(Boolean)) { this.end()!.resolve(d); return; }
    this.onUnsolicited?.(d);
  }
}

/** Verteilt die Botschaften eines Ports nach Kennung; neue Steuergeräte legt der Tester bei ihrer ersten Botschaft an */
class IdPort implements DiagPort {
  private subs = new Set<(f: CanFrame) => void>();
  private off: () => void;
  onFrame?: (f: CanFrame) => void;
  constructor(private port: DiagPort) { this.off = port.subscribe(f => { this.onFrame?.(f); for (const s of [...this.subs]) s(f); }); }
  send(f: Omit<CanFrame, 't'>) { return this.port.send(f); }
  subscribe(cb: (f: CanFrame) => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  close() { this.off(); this.subs.clear(); }
}

/** OBD-Tester: fragt alle (7DFh oder 18DB33F1h) und führt je antwortendem Steuergerät eine Verbindung */
export class ObdTester {
  readonly ecus = new Map<number, DiagClient>();
  private port: IdPort;
  private collect?: (rx: number, d: Uint8Array) => void;
  private activity?: () => void;
  constructor(port: DiagPort, readonly ext: boolean, private timer: Timer = realTimer) {
    this.port = new IdPort(port);
    this.port.onFrame = f => {
      if (f.tx || f.ext !== ext || f.rtr || f.err) return;
      const ok = ext ? f.id >>> 8 === 0x18daf1 : f.id >= 0x7e8 && f.id <= 0x7ef;
      if (!ok) return;
      this.activity?.();
      if (!this.collect || this.ecus.has(f.id)) return;
      const c = new DiagClient(this.port, ext ? (0x18da00f1 | (f.id & 0xff) << 8) >>> 0 : f.id - 8, f.id, ext, timer);
      c.onUnsolicited = d => this.collect?.(f.id, d);
      this.ecus.set(f.id, c);
    };
  }
  /** Anfrage an alle: sammelt Antworten, bis 250 ms lang keine Botschaft mehr kommt */
  async requestAll(q: ArrayLike<number>): Promise<Map<number, Uint8Array>> {
    const data = Uint8Array.from(q);
    if (!isReadOnly(data)) throw new Error('An alle geht nur Lesen');
    const r = new Map<number, Uint8Array>();
    this.collect = (rx, d) => { if (d[0] === data[0] + 0x40) r.set(rx, d); };
    try {
      const bytes = new Uint8Array(8).fill(0x55);
      bytes[0] = data.length; bytes.set(data, 1);
      let h: unknown, done!: () => void;
      const quiet = new Promise<void>(resolve => { done = resolve; });
      this.activity = () => { this.timer.clear(h); h = this.timer.set(done, 250); };
      this.activity();
      try { await this.port.send({ id: this.ext ? 0x18db33f1 : 0x7df, ext: this.ext, data: bytes }); } catch (e) { this.timer.clear(h); throw e; }
      await quiet;
      return r;
    } finally { this.collect = undefined; this.activity = undefined; }
  }
  close() { for (const c of this.ecus.values()) c.close(); this.ecus.clear(); this.port.close(); }
}

/** Unterstützte PIDs: Bitfelder 00, 20, 40 …; das letzte Bit sagt, ob das nächste Feld vorhanden ist */
export async function supportedPids(c: DiagClient): Promise<number[]> {
  const r: number[] = [];
  for (let base = 0; base <= 0xe0; base += 0x20) {
    const d = await c.request([1, base]);
    for (let k = 0; k < 32; k++) if (d[2 + (k >> 3)] & 0x80 >> (k & 7)) r.push(base + k + 1);
    if (r.at(-1) !== base + 0x20) break;
  }
  return r.filter(p => p % 0x20);
}
