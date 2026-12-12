// J1939 und ISO 11783-3/-5: Kennung zerlegen, Transportprotokoll (BAM, RTS/CTS, erweitert bis 1 MB), NAME, Adressvergabe (docs/can-diagnose.md).
// Zahlenwerte und Abläufe nach AgIsoStack++ (MIT, github.com/Open-Agriculture/AgIsoStack-plus-plus), eigener Code.
import type { CanFrame } from '../can';
import { realTimer, type DiagPort, type Timer } from './port';

export const GLOBAL = 0xff, NULL_ADDRESS = 0xfe;
export const PGN = { request: 0xea00, tpData: 0xeb00, etpData: 0xc700, etpControl: 0xc800, processData: 0xcb00, ack: 0xe800, workingSetMaster: 0xfe0d, productId: 0xfc8d, ecuId: 0xfdc5, wheelSpeed: 0xfe48, groundSpeed: 0xfe49, machineSpeed: 0xf022, tpControl: 0xec00, addressClaim: 0xee00, dm1: 0xfeca, dm2: 0xfecb, dm3: 0xfecc, dm11: 0xfed3, softwareId: 0xfeda, vtToEcu: 0xe600, ecuToVt: 0xe700, language: 0xfe0f } as const;

/** Bekannte Parametergruppen, eigene Bezeichnungen. Nummern: AgIsoStack++ (can_general_parameter_group_numbers.hpp, MIT);
 *  F004h, FEE3h, FEE5h: csselectronics.com, Einführung J1939. Was dort nicht belegt ist, fehlt hier. */
export const PGN_NAMES: Record<number, string> = {
  0xac00: 'Lenksystem: Maschinendaten', 0xad00: 'Lenksystem: Vorgabe', 0xc700: 'ETP Daten', 0xc800: 'ETP Verwaltung', 0xcb00: 'Prozessdaten (TC)',
  0xcc00: 'Wiederholrate anfordern', 0xd700: 'DM16 Speicherdaten', 0xd800: 'DM15 Speicherantwort', 0xd900: 'DM14 Speicheranfrage', 0xdf00: 'DM13 Sendestopp',
  0xe600: 'VT an Gerät', 0xe700: 'Gerät an VT', 0xe800: 'Bestätigung', 0xea00: 'Anfrage', 0xeb00: 'TP Daten', 0xec00: 'TP Verwaltung', 0xee00: 'Adresse beansprucht',
  0xef00: 'herstellereigen A', 0xf004: 'Motorregelung 1', 0xf022: 'gewählte Maschinengeschwindigkeit', 0xfc8d: 'Produktkennung', 0xfc8e: 'Gerätefunktionen',
  0xfd32: 'Diagnoseprotokoll', 0xfdc5: 'Steuergerätekennung', 0xfe0c: 'Arbeitsgruppe: Mitglied', 0xfe0d: 'Arbeitsgruppe: Leiter', 0xfe0f: 'Sprache und Einheiten',
  0xfe47: 'Versorgung halten', 0xfe48: 'Radgeschwindigkeit und Weg', 0xfe49: 'Bodengeschwindigkeit und Weg', 0xfeca: 'DM1 aktive Fehler', 0xfecb: 'DM2 frühere Fehler',
  0xfecc: 'DM3 frühere Fehler löschen', 0xfed3: 'DM11 aktive Fehler löschen', 0xfed8: 'Adresse zuweisen', 0xfeda: 'Softwarekennung', 0xfee3: 'Motorkennfeld',
  0xfee5: 'Motorbetriebsstunden', 0xfee6: 'Uhrzeit und Datum', 0xfeeb: 'Bauteilkennung',
};
export const pgnText = (pgn: number) => `${pgn.toString(16).toUpperCase().padStart(4, '0')}h${PGN_NAMES[pgn] ? ` ${PGN_NAMES[pgn]}` : ''}`;

export interface J1939Id { priority: number; pgn: number; source: number; /** Zieladresse; GLOBAL bei Rundruf */ dest: number }
export function parseId(id: number): J1939Id {
  const pf = id >>> 16 & 0xff, ps = id >>> 8 & 0xff, page = (id >>> 24 & 3) << 16;
  return pf < 240 ? { priority: id >>> 26 & 7, pgn: page | pf << 8, source: id & 0xff, dest: ps } : { priority: id >>> 26 & 7, pgn: page | pf << 8 | ps, source: id & 0xff, dest: GLOBAL };
}
export function buildId(j: J1939Id) {
  const ps = (j.pgn >> 8 & 0xff) < 240 ? j.dest : j.pgn & 0xff;
  return ((j.priority & 7) << 26 | (j.pgn >> 16 & 3) << 24 | (j.pgn >> 8 & 0xff) << 16 | ps << 8 | j.source) >>> 0;
}

const pgnBytes = (pgn: number) => [pgn & 0xff, pgn >> 8 & 0xff, pgn >> 16 & 0xff];
const pgnAt = (d: Uint8Array, i: number) => d[i] | d[i + 1] << 8 | d[i + 2] << 16;
const adr = (a: number) => a === GLOBAL ? 'alle' : a === NULL_ADDRESS ? 'ohne Adresse' : a.toString(16).toUpperCase().padStart(2, '0') + 'h';

// ---- NAME ----

export interface DeviceName {
  identity: number; manufacturer: number; ecuInstance: number; functionInstance: number; function: number;
  deviceClass: number; deviceClassInstance: number; industryGroup: number;
  /** Darf bei einem Konflikt auf eine andere Adresse ausweichen */ arbitrary: boolean;
}
/** Feld, erstes Bit, Breite (Bit 48 ist reserviert) */
const NAME_BITS: [Exclude<keyof DeviceName, 'arbitrary'>, number, number][] = [['identity', 0, 21], ['manufacturer', 21, 11], ['ecuInstance', 32, 3],
  ['functionInstance', 35, 5], ['function', 40, 8], ['deviceClass', 49, 7], ['deviceClassInstance', 56, 4], ['industryGroup', 60, 3]];

export function encodeName(n: Partial<DeviceName>): bigint {
  let v = n.arbitrary ? 1n << 63n : 0n;
  for (const [k, at, bits] of NAME_BITS) {
    const x = n[k] ?? 0;
    if (!Number.isInteger(x) || x < 0 || x >= 2 ** bits) throw new RangeError(`NAME: ${k} = ${x} passt nicht in ${bits} Bit`);
    v |= BigInt(x) << BigInt(at);
  }
  return v;
}
export function decodeName(v: bigint): DeviceName {
  const r = { arbitrary: !!(v >> 63n) } as DeviceName;
  for (const [k, at, bits] of NAME_BITS) r[k] = Number(v >> BigInt(at) & (1n << BigInt(bits)) - 1n);
  return r;
}
export const nameBytes = (v: bigint) => Uint8Array.from({ length: 8 }, (_, i) => Number(v >> BigInt(8 * i) & 0xffn));
export const nameFromBytes = (d: Uint8Array) => d.reduceRight((a, b) => a << 8n | BigInt(b), 0n);

// ---- Transportprotokoll ----

export const TP_MAX = 1785;
/** Größte angenommene Botschaft des erweiterten Transportprotokolls (erlaubt wären 117 MB) */
export const ETP_MAX = 1 << 20;
const E_RTS = 20, E_CTS = 21, E_DPO = 22, E_ACK = 23;
const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) & 255);
const u24 = (d: Uint8Array, i: number) => d[i] | d[i + 1] << 8 | d[i + 2] << 16;
const u32 = (d: Uint8Array, i: number) => (u24(d, i) | d[i + 3] << 24) >>> 0;
const RTS = 16, CTS = 17, ACK = 19, BAM = 32, ABORT = 255;
/** Zeitgrenzen in ms */
const T1 = 750, T2 = 1250, T3 = 1250, T4 = 1050, BAM_GAP = 50;
const ABORT_TEXT: Record<number, string> = { 1: 'Verbindung besteht schon', 2: 'keine Mittel frei', 3: 'Zeit abgelaufen', 4: 'Freigabe während der Übertragung', 5: 'zu viele Wiederholungen', 6: 'unerwartetes Paket', 7: 'falsche Folgenummer', 8: 'doppelte Folgenummer', 9: 'Botschaft zu lang' };
const E_ABORT_TEXT: Record<number, string> = { 9: 'unerwarteter Versatz', 10: 'Versatz für falsche Parametergruppe', 11: 'Versatz größer als freigegeben', 12: 'falscher Versatz', 14: 'Freigabe für falsche Parametergruppe', 15: 'mehr Pakete angefordert als vorhanden' };
const abortText = (r: number, ext = false) => (ext ? E_ABORT_TEXT[r] : undefined) ?? ABORT_TEXT[r] ?? `Grund ${r}`;

export interface J1939Message { t: number; ch?: string; pgn: number; source: number; dest: number; priority: number; data: Uint8Array; /** über TP zusammengesetzt */ long: boolean }

/** Eine Botschaft als Text für den Trace */
export function describeJ1939(f: CanFrame): string {
  if (!f.ext || f.err) return '';
  const j = parseId(f.id), d = f.data, head = `${pgnText(j.pgn)}, ${adr(j.source)} → ${adr(j.dest)}`;
  if (j.pgn === PGN.request && d.length >= 3) return `${head}: ${pgnText(pgnAt(d, 0))}`;
  if (j.pgn === PGN.etpData && d.length) return `${head}: Paket ${d[0]} des Blocks`;
  if (j.pgn === PGN.etpControl && d.length === 8) {
    const what = d[0] === E_RTS ? `Sendewunsch, ${u32(d, 1)} Byte` : d[0] === E_CTS ? (d[1] ? `frei für ${d[1]} Pakete ab ${u24(d, 2)}` : 'warten') : d[0] === E_DPO ? `${d[1]} Pakete ab ${u24(d, 2) + 1}` : d[0] === E_ACK ? 'vollständig empfangen' : d[0] === ABORT ? `Abbruch: ${abortText(d[1], true)}` : '';
    return what ? `${head}: ${what} (${pgnText(pgnAt(d, 5))})` : head;
  }
  if (j.pgn === PGN.tpData && d.length) return `${head}: Paket ${d[0]}`;
  if (j.pgn === PGN.tpControl && d.length === 8) {
    const p = pgnText(pgnAt(d, 5)), size = `${d[1] | d[2] << 8} Byte in ${d[3]} Paketen`;
    const what = d[0] === RTS ? `Sendewunsch, ${size}` : d[0] === BAM ? `Rundruf, ${size}` : d[0] === CTS ? (d[1] ? `frei für ${d[1]} Pakete ab ${d[2]}` : 'warten') : d[0] === ACK ? 'vollständig empfangen' : d[0] === ABORT ? `Abbruch: ${abortText(d[1])}` : '';
    return what ? `${head}: ${what} (${p})` : head;
  }
  if (j.pgn === PGN.addressClaim && d.length === 8) {
    const n = decodeName(nameFromBytes(d));
    return `${head}: Hersteller ${n.manufacturer}, Funktion ${n.function}, Klasse ${n.deviceClass}, Branche ${n.industryGroup}, Nr. ${n.identity}`;
  }
  return head;
}

/** Setzt mitgehörte TP-Botschaften zusammen; kurze Botschaften kommen sofort zurück. Gesendet wird nie. */
export class J1939Monitor {
  private open = new Map<string, { pgn: number; buf: Uint8Array; next: number; priority: number; offset?: number }>();
  feed(f: CanFrame): J1939Message | undefined {
    if (!f.ext || f.rtr || f.err) return undefined;
    const j = parseId(f.id), d = f.data, ext = j.pgn === PGN.etpControl || j.pgn === PGN.etpData, at = `${ext ? 'e' : ''}${f.ch ?? ''}`, key = `${at}|${j.source}|${j.dest}`;
    if (j.pgn === PGN.etpControl) {
      if (d.length !== 8) return undefined;
      const back = this.open.get(`${at}|${j.dest}|${j.source}`), own = this.open.get(key);
      if (d[0] === E_RTS) { const size = u32(d, 1); if (size > TP_MAX && size <= ETP_MAX) this.open.set(key, { pgn: pgnAt(d, 5), buf: new Uint8Array(size), next: 1, priority: j.priority }); }
      else if (d[0] === E_CTS && d[1] && back && u24(d, 2) < back.next) back.next = u24(d, 2);
      else if (d[0] === E_DPO && own) own.offset = u24(d, 2);
      else if (d[0] === ABORT) { this.open.delete(key); this.open.delete(`${at}|${j.dest}|${j.source}`); }
      return undefined;
    }
    if (j.pgn === PGN.tpControl) {
      if (d.length !== 8) return undefined;
      if (d[0] === RTS || d[0] === BAM) {
        const size = d[1] | d[2] << 8;
        if (size > 8 && size <= TP_MAX && d[3] === Math.ceil(size / 7)) this.open.set(key, { pgn: pgnAt(d, 5), buf: new Uint8Array(size), next: 1, priority: j.priority });
      } else if (d[0] === ABORT) { this.open.delete(key); this.open.delete(`${f.ch ?? ''}|${j.dest}|${j.source}`); }
      else if (d[0] === CTS && d[1]) {
        // Der Empfänger darf ab einem früheren Paket neu anfordern
        const s = this.open.get(`${f.ch ?? ''}|${j.dest}|${j.source}`);
        if (s && d[2] < s.next) s.next = d[2];
      }
      return undefined;
    }
    if (j.pgn === PGN.tpData || j.pgn === PGN.etpData) {
      const s = this.open.get(key);
      if (!s) return undefined;
      if (d[0] + (s.offset ?? 0) !== s.next) { this.open.delete(key); return undefined; }
      const at = (s.next - 1) * 7;
      s.buf.set(d.subarray(1, 1 + Math.min(7, s.buf.length - at)), at);
      s.next++;
      if (at + 7 < s.buf.length) return undefined;
      this.open.delete(key);
      return { t: f.t, ch: f.ch, pgn: s.pgn, source: j.source, dest: j.dest, priority: s.priority, data: s.buf, long: true };
    }
    return { t: f.t, ch: f.ch, ...j, data: d, long: false };
  }
  clear() { this.open.clear(); }
}

// ---- Teilnehmer ----

export type AddressState = 'aus' | 'beansprucht' | 'aktiv' | 'ohne Adresse';

export interface J1939NodeOptions { name: Partial<DeviceName>; /** Wunschadresse */ address: number; timer?: Timer }

interface TxSession { key: string; /** erweitertes Transportprotokoll */ ext: boolean; dest: number; pgn: number; data: Uint8Array; packets: number; resolve: () => void; reject: (e: Error) => void; h?: unknown; run: number }
interface RxSession { ext: boolean; /** Versatz des Blocks (nur erweitert) */ offset?: number; pgn: number; buf: Uint8Array; next: number; blockEnd: number; perBlock: number; priority: number; h?: unknown }

/** Suchbereich für freie Adressen je Branche (2 = Landwirtschaft und Forst) */
const freeRange = (group: number): [number, number] => [128, group === 0 ? 247 : group === 1 ? 158 : group === 2 ? 235 : 207];

/**
 * Teilnehmer mit eigenem NAME: beansprucht eine Adresse, verteidigt sie oder weicht aus, beantwortet Anfragen,
 * sendet und empfängt auch lange Botschaften (TP). Für den Tester und für virtuelle Geräte.
 */
export class J1939Node {
  state: AddressState = 'aus';
  address: number;
  readonly name: bigint;
  /** Alle Teilnehmer, die eine Adresse beansprucht haben: Adresse → NAME */
  readonly members = new Map<number, bigint>();
  onMessage?: (m: J1939Message) => void;
  onMembers?: () => void;
  onState?: (s: AddressState) => void;
  /** Antwort auf eine Anfrage: Daten der PGN, „ok“ (ausgeführt, nur bestätigen) oder undefined: gibt es hier nicht */
  onRequest?: (pgn: number, from: number) => Uint8Array | 'ok' | undefined;

  private timer: Timer;
  private off?: () => void;
  private claimH?: unknown;
  private tx = new Map<string, TxSession>();
  private rx = new Map<string, RxSession>();
  private gaps = new Map<() => void, unknown>();
  private bam: Promise<unknown> = Promise.resolve();

  constructor(private port: DiagPort, private opts: J1939NodeOptions) {
    if (!(opts.address >= 0 && opts.address < NULL_ADDRESS)) throw new RangeError(`Adresse ${opts.address} liegt nicht in 0 … 253`);
    this.name = encodeName(opts.name);
    this.address = opts.address;
    this.timer = opts.timer ?? realTimer;
  }

  /** An den Bus: alle nach ihren Adressen fragen und die eigene beanspruchen */
  start() {
    if (this.off) return;
    this.members.clear();
    this.address = this.opts.address;
    this.off = this.port.subscribe(f => this.receive(f));
    this.post({ priority: 6, pgn: PGN.request, source: NULL_ADDRESS, dest: GLOBAL }, pgnBytes(PGN.addressClaim));
    // Auf die Anfrage kann schon ein stärkerer NAME geantwortet haben; dann bleibt es bei „ohne Adresse“
    if (this.address !== NULL_ADDRESS) this.claim(this.address);
  }

  stop() {
    this.off?.(); this.off = undefined;
    this.timer.clear(this.claimH);
    for (const s of this.tx.values()) { this.timer.clear(s.h); s.reject(new Error('J1939: Teilnehmer gestoppt')); }
    for (const s of this.rx.values()) this.timer.clear(s.h);
    this.tx.clear(); this.rx.clear();
    for (const [wake, h] of [...this.gaps]) { this.timer.clear(h); wake(); }
    this.gaps.clear();
    this.setState('aus');
  }

  private setState(s: AddressState) { if (s !== this.state) { this.state = s; this.onState?.(s); } }

  private async put(j: J1939Id, bytes: ArrayLike<number>) { await this.port.send({ id: buildId(j), ext: true, data: Uint8Array.from(bytes) }); }
  /** Senden ohne Rückmeldung (Antworten des Protokolls); an einem gesperrten Kanal geht nichts hinaus */
  private post(j: J1939Id, bytes: ArrayLike<number>) { this.put(j, bytes).catch(() => {}); }

  /** Teilnehmer vergessen, der sicher weg ist (ein zweiter eigener) */
  forget(address: number) { this.members.delete(address); }

  // ---- Adressvergabe ----

  private claim(address: number) {
    this.address = address;
    this.setState('beansprucht');
    this.timer.clear(this.claimH);
    this.claimH = this.timer.set(() => this.setState('aktiv'), 250);
    this.sendClaim();
  }
  private sendClaim() { this.post({ priority: 6, pgn: PGN.addressClaim, source: this.address, dest: GLOBAL }, nameBytes(this.name)); }

  private freeAddress() {
    const [from, to] = freeRange(decodeName(this.name).industryGroup);
    for (let a = from; a <= to; a++) if (a !== this.address && !this.members.has(a)) return a;
    return undefined;
  }

  private claimed(source: number, name: bigint) {
    if (name === this.name) return;
    for (const [a, n] of this.members) if (n === name && a !== source) this.members.delete(a);
    if (source === this.address && this.state !== 'ohne Adresse') {
      // Der kleinere NAME behält die Adresse
      if (this.name < name) { this.sendClaim(); this.onMembers?.(); return; }
      this.members.set(source, name);
      const next = this.opts.name.arbitrary ? this.freeAddress() : undefined;
      if (next !== undefined) this.claim(next);
      else { this.timer.clear(this.claimH); this.address = NULL_ADDRESS; this.setState('ohne Adresse'); this.sendClaim(); }
    } else if (source < NULL_ADDRESS) this.members.set(source, name);
    this.onMembers?.();
  }

  // ---- Senden ----

  /** Andere Teilnehmer nach einer Parametergruppe fragen */
  request(pgn: number, dest = GLOBAL) { return this.send(PGN.request, pgnBytes(pgn), dest); }

  /** Botschaft senden: bis 8 Byte direkt, sonst als Rundruf (BAM) oder mit Verbindung (RTS/CTS); über 1785 Byte nur mit Verbindung */
  async send(pgn: number, data: ArrayLike<number>, dest = GLOBAL, priority = 6): Promise<void> {
    if (this.state !== 'aktiv') throw new Error(`J1939: Teilnehmer hat keine gültige Adresse (${this.state})`);
    const d = Uint8Array.from(data);
    if (d.length <= 8) return this.put({ priority, pgn, source: this.address, dest }, d);
    const max = dest === GLOBAL ? TP_MAX : ETP_MAX;
    if (d.length > max) throw new RangeError(`J1939: höchstens ${max} Byte, nicht ${d.length}`);
    if (dest !== GLOBAL) return this.sendTo(pgn, d, dest);
    const r = this.bam.then(() => this.broadcast(pgn, d));
    this.bam = r.catch(() => {});
    return r;
  }

  private control(dest: number, bytes: number[], pgn: number, ext = false) { return this.put({ priority: 7, pgn: ext ? PGN.etpControl : PGN.tpControl, source: this.address, dest }, [...bytes, ...pgnBytes(pgn)]); }
  /** Paket nr (ab 1); erweitert zählt die Folgenummer ab dem Versatz des Blocks */
  private packet(dest: number, data: Uint8Array, nr: number, offset = 0, ext = false) {
    const b = new Uint8Array(8).fill(0xff);
    b[0] = nr - offset; b.set(data.subarray((nr - 1) * 7, nr * 7), 1);
    return this.put({ priority: 7, pgn: ext ? PGN.etpData : PGN.tpData, source: this.address, dest }, b);
  }
  private pause(ms: number) {
    return new Promise<void>(resolve => { const h = this.timer.set(() => { this.gaps.delete(resolve); resolve(); }, ms); this.gaps.set(resolve, h); });
  }

  private async broadcast(pgn: number, d: Uint8Array) {
    const n = Math.ceil(d.length / 7);
    await this.control(GLOBAL, [BAM, d.length & 0xff, d.length >> 8, n, 0xff], pgn);
    for (let k = 1; k <= n; k++) {
      await this.pause(BAM_GAP);
      if (this.state !== 'aktiv') throw new Error('J1939: Rundruf abgebrochen');
      await this.packet(GLOBAL, d, k);
    }
  }

  private sendTo(pgn: number, data: Uint8Array, dest: number) {
    const ext = data.length > TP_MAX, key = `${ext ? 'e' : ''}${dest}`;
    if (this.tx.has(key)) return Promise.reject(new Error(`J1939: Verbindung zu ${adr(dest)} ist noch belegt`));
    return new Promise<void>((resolve, reject) => {
      const s: TxSession = { key, ext, dest, pgn, data, packets: Math.ceil(data.length / 7), resolve, reject, run: 0 };
      this.tx.set(key, s);
      this.armTx(s, T3);
      this.control(dest, ext ? [E_RTS, ...le(data.length, 4)] : [RTS, data.length & 0xff, data.length >> 8, s.packets, 0xff], pgn, ext).catch(e => this.endTx(s, e as Error));
    });
  }
  private armTx(s: TxSession, ms: number) {
    this.timer.clear(s.h);
    s.h = this.timer.set(() => { this.control(s.dest, [ABORT, 3, 0xff, 0xff, 0xff], s.pgn, s.ext).catch(() => {}); this.endTx(s, new Error(`J1939: ${adr(s.dest)} antwortet nicht`)); }, ms);
  }
  private endTx(s: TxSession, e?: Error) {
    if (this.tx.get(s.key) !== s) return;
    this.tx.delete(s.key);
    this.timer.clear(s.h); s.run++;
    if (e) s.reject(e); else s.resolve();
  }
  private async burst(s: TxSession, count: number, first: number) {
    const run = ++s.run;
    this.timer.clear(s.h);
    const last = Math.min(s.packets, first + count - 1), offset = s.ext ? first - 1 : 0;
    if (s.ext) await this.control(s.dest, [E_DPO, last - offset, ...le(offset, 3)], s.pgn, true);
    // Vor dem letzten Paket scharf stellen: Die Antwort kann schon währenddessen kommen
    for (let k = first; k <= last && s.run === run; k++) { if (k === last) this.armTx(s, T3); await this.packet(s.dest, s.data, k, offset, s.ext); }
  }

  // ---- Empfangen ----

  private receive(f: CanFrame) {
    if (f.tx || !f.ext || f.rtr || f.err) return;
    const j = parseId(f.id), d = f.data;
    if (j.pgn === PGN.addressClaim) { if (d.length === 8) this.claimed(j.source, nameFromBytes(d)); return; }
    if (j.dest !== GLOBAL && j.dest !== this.address) return;
    if (j.pgn === PGN.request) { if (d.length >= 3) this.requested(pgnAt(d, 0), j); return; }
    if (j.pgn === PGN.tpControl) { if (d.length === 8) this.tpControl(j, d); return; }
    if (j.pgn === PGN.etpControl) { if (d.length === 8) this.etpControl(j, d); return; }
    if (j.pgn === PGN.tpData || j.pgn === PGN.etpData) { if (d.length === 8) this.tpData(f, j, d, j.pgn === PGN.etpData); return; }
    this.onMessage?.({ t: f.t, ch: f.ch, ...j, data: d, long: false });
  }

  private requested(pgn: number, j: J1939Id) {
    if (pgn === PGN.addressClaim) { this.sendClaim(); return; }
    if (this.state !== 'aktiv') return;
    const data = this.onRequest?.(pgn, j.source);
    if (data === 'ok') { if (j.dest !== GLOBAL) this.post({ priority: 6, pgn: PGN.ack, source: this.address, dest: GLOBAL }, [0, 0xff, 0xff, 0xff, j.source, ...pgnBytes(pgn)]); return; }
    if (data) { this.send(pgn, data, j.dest === GLOBAL ? GLOBAL : j.source).catch(() => {}); return; }
    // Gibt es hier nicht: nur auf eine gezielte Anfrage ablehnen
    if (j.dest !== GLOBAL) this.post({ priority: 6, pgn: PGN.ack, source: this.address, dest: GLOBAL }, [1, 0xff, 0xff, 0xff, j.source, ...pgnBytes(pgn)]);
  }

  private tpControl(j: J1939Id, d: Uint8Array) {
    const pgn = pgnAt(d, 5), s = this.tx.get(String(j.source)), key = `${j.source}|${j.dest}`;
    if (d[0] === BAM || d[0] === RTS) {
      const size = d[1] | d[2] << 8;
      const old = this.rx.get(key);
      if (old) { this.timer.clear(old.h); this.rx.delete(key); }
      if (size <= 8 || size > TP_MAX || d[3] !== Math.ceil(size / 7)) { if (d[0] === RTS) this.control(j.source, [ABORT, size > TP_MAX ? 9 : 250, 0xff, 0xff, 0xff], pgn).catch(() => {}); return; }
      const perBlock = d[0] === BAM ? 0 : Math.min(16, d[4] || 16);
      const r: RxSession = { ext: false, pgn, buf: new Uint8Array(size), next: 1, blockEnd: Math.min(d[3], perBlock), perBlock, priority: j.priority };
      this.rx.set(key, r);
      this.armRx(key, r, j, perBlock ? T2 : T1);
      if (perBlock) this.control(j.source, [CTS, r.blockEnd, 1, 0xff, 0xff], pgn).catch(() => {});
      return;
    }
    if (d[0] === ABORT) {
      const r = this.rx.get(key);
      if (r?.pgn === pgn) { this.timer.clear(r.h); this.rx.delete(key); }
      if (s?.pgn === pgn) this.endTx(s, new Error(`J1939: ${adr(j.source)} bricht ab (${abortText(d[1])})`));
      return;
    }
    if (!s || s.pgn !== pgn) return;
    if (d[0] === ACK) this.endTx(s);
    else if (d[0] === CTS) {
      if (!d[1]) this.armTx(s, T4);
      else if (d[2] >= 1 && d[2] <= s.packets) this.burst(s, d[1], d[2]).catch(e => this.endTx(s, e as Error));
    }
  }

  private etpControl(j: J1939Id, d: Uint8Array) {
    if (j.dest === GLOBAL) return;
    const pgn = pgnAt(d, 5), s = this.tx.get(`e${j.source}`), key = `e${j.source}|${j.dest}`, r = this.rx.get(key);
    const refuse = (why: number) => { this.control(j.source, [ABORT, why, 0xff, 0xff, 0xff], pgn, true).catch(() => {}); };
    if (d[0] === E_RTS) {
      if (r) { this.timer.clear(r.h); this.rx.delete(key); }
      const size = u32(d, 1);
      if (size <= TP_MAX || size > ETP_MAX) { refuse(size > ETP_MAX ? 2 : 250); return; }
      const n: RxSession = { ext: true, pgn, buf: new Uint8Array(size), next: 1, blockEnd: 16, perBlock: 16, priority: j.priority };
      this.rx.set(key, n);
      this.armRx(key, n, j, T2);
      this.control(j.source, [E_CTS, 16, ...le(1, 3)], pgn, true).catch(() => {});
    } else if (d[0] === E_DPO) {
      if (!r || r.pgn !== pgn) return;
      if (u24(d, 2) !== r.next - 1) { this.timer.clear(r.h); this.rx.delete(key); refuse(12); return; }
      // Der Sender darf weniger Pakete schicken als freigegeben
      r.offset = r.next - 1; r.blockEnd = Math.min(r.blockEnd, r.offset + d[1]);
      this.armRx(key, r, j, T1);
    } else if (d[0] === ABORT) {
      if (r?.pgn === pgn) { this.timer.clear(r.h); this.rx.delete(key); }
      if (s?.pgn === pgn) this.endTx(s, new Error(`J1939: ${adr(j.source)} bricht ab (${abortText(d[1], true)})`));
    } else if (!s || s.pgn !== pgn) return;
    else if (d[0] === E_ACK) this.endTx(s);
    else if (d[0] === E_CTS) {
      const first = u24(d, 2);
      if (!d[1]) this.armTx(s, T4);
      else if (first >= 1 && first <= s.packets) this.burst(s, d[1], first).catch(e => this.endTx(s, e as Error));
    }
  }

  private armRx(key: string, r: RxSession, j: J1939Id, ms: number) {
    this.timer.clear(r.h);
    r.h = this.timer.set(() => { this.rx.delete(key); if (r.perBlock) this.control(j.source, [ABORT, 3, 0xff, 0xff, 0xff], r.pgn, r.ext).catch(() => {}); }, ms);
  }

  private tpData(f: CanFrame, j: J1939Id, d: Uint8Array, ext: boolean) {
    const key = `${ext ? 'e' : ''}${j.source}|${j.dest}`, r = this.rx.get(key);
    if (!r) return;
    if ((ext && r.offset === undefined) || d[0] + (r.offset ?? 0) !== r.next) {
      this.timer.clear(r.h); this.rx.delete(key);
      if (r.perBlock) this.control(j.source, [ABORT, 7, 0xff, 0xff, 0xff], r.pgn, ext).catch(() => {});
      return;
    }
    const at = (r.next - 1) * 7, total = Math.ceil(r.buf.length / 7);
    r.buf.set(d.subarray(1, 1 + Math.min(7, r.buf.length - at)), at);
    if (r.next++ === total) {
      this.timer.clear(r.h); this.rx.delete(key);
      if (r.perBlock) this.control(j.source, ext ? [E_ACK, ...le(r.buf.length, 4)] : [ACK, r.buf.length & 0xff, r.buf.length >> 8, total, 0xff], r.pgn, ext).catch(() => {});
      this.onMessage?.({ t: f.t, ch: f.ch, pgn: r.pgn, source: j.source, dest: j.dest, priority: r.priority, data: r.buf, long: true });
      return;
    }
    const blockDone = r.perBlock > 0 && r.next > r.blockEnd;
    this.armRx(key, r, j, blockDone ? T2 : T1);
    if (blockDone) {
      const n = Math.min(r.perBlock, total - r.blockEnd);
      r.blockEnd += n;
      r.offset = undefined;
      this.control(j.source, ext ? [E_CTS, n, ...le(r.next, 3)] : [CTS, n, r.next, 0xff, 0xff], r.pgn, ext).catch(() => {});
    }
  }
}
