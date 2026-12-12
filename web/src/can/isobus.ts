// Modus ISOBUS einer CAN-Messung (Abschnitt „isobus“ im Dokument, docs/can-isobus.md): Teilnehmer, Fehler (DM1/DM2),
// Maschinendaten, MatPerfekt als Task Controller und als Virtual Terminal (isobus-vt.ts). Gehört zur CanSession; die Ansicht isobus-view fragt nach und zeichnet.
// Abläufe und Zahlenwerte nach AgIsoStack++ (MIT), eigener Code.
import { channelPort, realTimer, siblings, type DiagPort, type Timer } from '../hw/diag/port';
import type { CanHub } from '../hw/can-hub';
import { decodeName, GLOBAL, J1939Node, PGN, type DeviceName, type J1939Message } from '../hw/diag/j1939';
import { parseDdop, type Ddop, type DdopObject } from '../hw/diag/ddop';
import type { Measurement } from './measurement';
import { booms, DDI_AUTO, isSectionSetpoint, SECTION_STATES, sectionSetpoints, type Boom } from './isobus-sections';
import { hex } from './diag-services';
import { VirtualTerminal } from './isobus-vt';
import table from './diag-tables/isobus.json';

export interface IsobusHost { hub: CanHub; running: boolean; onValue?: (key: string, unit: string, value: number) => void; onLog?: (text: string, level?: 'info' | 'warn' | 'error') => void }

interface Row { art: string; nr: number; name: string; einheit?: string; aufloesung?: number }
const rows = (art: string) => new Map((table.zeilen as Row[]).filter(z => z.art === art).map(z => [z.nr, z]));
export const DDIS = rows('ddi');
const FMI = rows('fmi'), CLASSES = rows('klasse'), FUNCTIONS = rows('funktion'), GENERAL = rows('funktion-allgemein');
export const fmiText = (n: number) => FMI.get(n)?.name ?? `FMI ${n}`;
/** Gerät aus dem NAME: Funktion und Klasse; die Nummern gelten nur für die Landwirtschaft (Branche 2) */
export function nameText(n: DeviceName) {
  const f = FUNCTIONS.get(n.function)?.name ?? (n.industryGroup === 2 && n.deviceClass === 0 ? GENERAL.get(n.function)?.name : undefined) ?? `Funktion ${n.function}`;
  return n.industryGroup === 2 && n.deviceClass ? `${CLASSES.get(n.deviceClass)?.name ?? `Klasse ${n.deviceClass}`}, ${f}` : f;
}

// ---- Fehler (DM1, DM2) ----

export interface J1939Fault { spn: number; fmi: number; count: number }
/** Zwei Byte Lampen, dann je Fehler vier Byte; SPN 0 mit FMI 0 heißt: kein Fehler */
export function parseFaults(d: Uint8Array): J1939Fault[] {
  const r: J1939Fault[] = [];
  for (let i = 2; i + 3 < d.length; i += 4) {
    const spn = d[i] | d[i + 1] << 8 | d[i + 2] >> 5 << 16, fmi = d[i + 2] & 31;
    if ((spn || fmi) && spn !== 0x7ffff) r.push({ spn, fmi, count: d[i + 3] & 127 });
  }
  return r;
}
export function encodeFaults(faults: J1939Fault[], lamps = faults.length ? 0x04 : 0) {
  const list = faults.length ? faults : [{ spn: 0, fmi: 0, count: 0 }];
  const b = [lamps, 0xff, ...list.flatMap(f => [f.spn & 255, f.spn >> 8 & 255, f.spn >> 16 << 5 | f.fmi & 31, f.count & 127])];
  while (b.length < 8) b.push(0xff);
  return Uint8Array.from(b);
}

// ---- Prozessdaten ----

export const CMD = { technical: 0, device: 1, request: 2, value: 3, setAck: 10, ack: 13, status: 14, task: 15 } as const;
export const processData = (cmd: number, element: number, ddi: number, value = 0) => {
  const b = new DataView(new ArrayBuffer(8));
  b.setUint8(0, cmd | (element & 15) << 4); b.setUint8(1, element >> 4); b.setUint16(2, ddi, true); b.setInt32(4, value, true);
  return new Uint8Array(b.buffer);
};
export const parseProcessData = (d: Uint8Array) => ({ cmd: d[0] & 15, element: d[0] >> 4 | d[1] << 4, ddi: d[2] | d[3] << 8, value: d[4] | d[5] << 8 | d[6] << 16 | d[7] << 24 });
const ACK_ERRORS = ['Befehl nicht unterstützt', 'Element unbekannt', 'DDI am Element unbekannt', 'Auslöser nicht unterstützt', 'nicht einstellbar', 'Abstand oder Schwelle ungültig', 'Wert passt nicht zur DDI', 'Wert außerhalb des Bereichs'];

export interface Member { address: number; name: DeviceName; software: string; product: string; active?: J1939Fault[]; former?: J1939Fault[]; self: boolean }
export interface TcClient {
  address: number; version?: number; state: 'meldet sich' | 'lädt Beschreibung' | 'aktiv' | 'abgemeldet';
  pool?: Uint8Array; ddop?: Ddop;
  /** Rohwerte, Schlüssel „Element|DDI“ */
  values: Map<string, number>; lastTask: number; h?: unknown;
  /** Zuletzt gesendete Sollzustände der Abschnitte je Element, gültig bis zum Wechsel Hand/Automatik */
  sections: Map<number, number[]>;
}
export interface ProcessValue { address: number; element: number; ddi: number; name: string; unit: string; value: number }
export interface ValueChange { address: number; name: bigint; element: number; ddi: number; raw: number; text: string; pool: Uint8Array }
export interface SectionChange { address: number; name: bigint; element: number; nrs: number[]; on: boolean; text: string; pool: Uint8Array }

type Value = Extract<DdopObject, { kind: 'DPD' | 'DPT' }>;
/** Anzeige eines Rohwerts: (roh + offset) · scale aus der Gerätebeschreibung, sonst Auflösung der DDI */
export function display(pool: Ddop, o: Value, raw: number) {
  const p = pool.presentation(o.presentation), d = DDIS.get(o.ddi), res = d?.aufloesung ?? 1;
  return p ? { value: (raw + p.offset) * p.scale, unit: p.unit, decimals: Math.min(p.decimals, 7) } : { value: raw * res, unit: d?.einheit ?? '', decimals: res < 1 ? 2 : 0 };
}
export function displayText(pool: Ddop, o: Value, raw: number) {
  const v = display(pool, o, raw);
  return `${v.value.toLocaleString('de-DE', { minimumFractionDigits: v.decimals, maximumFractionDigits: v.decimals })} ${v.unit}`.trim();
}
function toRaw(pool: Ddop, o: Value, shown: number) {
  const p = pool.presentation(o.presentation);
  return Math.round(p ? shown / p.scale - p.offset : shown / (DDIS.get(o.ddi)?.aufloesung ?? 1));
}

export function isobusChannel(m: Measurement) {
  const k = m.isobus?.kanal;
  return k && m.kanaele.some(c => c.name === k) ? k : m.kanaele[0]?.name ?? '';
}

export class IsobusNet {
  channel = '';
  node?: J1939Node;
  readonly members = new Map<number, Member>();
  readonly clients = new Map<number, TcClient>();
  /** Maschinendaten in km/h (Rad, Boden, gewählt) */
  readonly machine: { rad?: number; boden?: number; gewaehlt?: number } = {};
  tcOn = false;
  /** Eigenes Virtual Terminal, ein zweiter Teilnehmer neben dem Task Controller */
  vt?: VirtualTerminal;
  private vtPools = new Map<string, Uint8Array>();
  private otherVt?: { address: number; t: number };
  private newPort?: () => DiagPort;
  private def: NonNullable<Measurement['isobus']> = { kanal: '', adresse: 0xf7, zyklusMs: 1000 };
  private key = '';
  private joinedAt = 0;
  /** Letzte Statusbotschaft eines anderen Task Controllers */
  private otherTc?: { address: number; t: number };
  private round = 0;
  private waits = new Set<{ match: (m: J1939Message) => boolean; resolve: (m?: J1939Message) => void; h: unknown }>();
  private statusH?: unknown;
  private listeners = new Set<() => void>();

  constructor(private host: IsobusHost, private timer: Timer = realTimer, private now: () => number = () => Date.now()) {}
  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { this.listeners.forEach(l => l()); }
  private valueListeners = new Set<(v: ProcessValue) => void>();
  /** Jeder Prozessdatenwert, den ein angemeldetes Gerät schickt (Skripte) */
  onProcessValue(l: (v: ProcessValue) => void) { this.valueListeners.add(l); return () => { this.valueListeners.delete(l); }; }
  private log(t: string, level?: 'info' | 'warn' | 'error') { this.host.onLog?.(`ISOBUS: ${t}`, level); }

  apply(m: Measurement) {
    this.def = m.isobus ?? { kanal: '', adresse: 0xf7, zyklusMs: 1000 };
    const channel = isobusChannel(m), key = JSON.stringify([m.kanaele.find(c => c.name === channel), this.def.adresse]);
    if (key !== this.key) { this.leave(); this.key = key; }
    this.channel = channel;
  }

  // ---- Teilnahme ----

  /** Mit eigenem NAME teilnehmen (Task Controller der Branche Landwirtschaft, Hersteller 0 = nicht vergeben) */
  join() {
    if (!this.host.running) throw new Error('Erst die Messung starten (CAN ▸ Start)');
    if (this.node) return;
    this.members.clear(); this.clients.clear();
    this.newPort = siblings(channelPort(this.host.hub, this.channel));
    const port = this.newPort();
    const n = this.node = new J1939Node({
      subscribe: port.subscribe,
      send: async f => {
        try { await port.send(f); }
        catch (e) { if (this.node === n) { this.log(`${(e as Error).message}; Teilnahme beendet`, 'error'); this.leave(); } throw e; }
      },
    }, { name: { identity: 1, function: 130, industryGroup: 2, arbitrary: true }, address: this.def.adresse, timer: this.timer });
    n.onMembers = () => { if (this.node === n) this.syncMembers(); };
    n.onState = s => {
      if (this.node !== n) return;
      if (s === 'aktiv') { this.log(`Adresse ${hex(n.address)}h an ${this.channel}`); this.syncMembers(); }
      else if (s === 'ohne Adresse') this.log('keine freie Adresse', 'error');
      this.changed();
    };
    n.onMessage = m => this.receive(m);
    n.onRequest = pgn => pgn === PGN.softwareId ? Uint8Array.of(1, ...new TextEncoder().encode('MatPerfekt*')) : undefined;
    this.joinedAt = this.now(); this.otherTc = this.otherVt = undefined;
    n.start();
    this.changed();
  }

  leave() {
    const n = this.node;
    this.round++;
    this.stopTc(); this.stopVt();
    this.node = undefined;
    for (const w of [...this.waits]) { this.timer.clear(w.h); w.resolve(undefined); }
    this.waits.clear();
    n?.stop();
    this.changed();
  }

  private syncMembers() {
    const n = this.node!;
    for (const [a, raw] of n.members) {
      const name = decodeName(raw), old = this.members.get(a);
      if (!old || (old.self && a === n.address) || JSON.stringify(old.name) !== JSON.stringify(name)) this.members.set(a, { address: a, name, software: '', product: '', self: false });
    }
    for (const m of this.members.values()) if ((m.self = n.members.get(m.address) === this.vt?.node.name)) m.software = 'MatPerfekt';
    for (const a of [...this.members.keys()]) if (!n.members.has(a)) { this.members.delete(a); this.dropClient(a); }
    if (n.state === 'aktiv') {
      this.members.set(n.address, { address: n.address, name: decodeName(n.name), software: 'MatPerfekt', product: '', self: true });
      for (const m of this.members.values()) if (!m.self && !m.software && !this.asked.has(m)) { this.asked.add(m); void this.ask(m.address); }
    }
    this.changed();
  }
  private asked = new WeakSet<Member>();
  private async ask(address: number) {
    for (const pgn of [PGN.softwareId, PGN.productId]) await this.node?.request(pgn, address).catch(() => {});
  }
  private dropClient(a: number) { const c = this.clients.get(a); if (c) { this.timer.clear(c.h); this.clients.delete(a); } }

  /** Wartet auf eine passende Botschaft; undefined nach ms oder beim Ende der Teilnahme */
  private wait(match: (m: J1939Message) => boolean, ms: number) {
    return new Promise<J1939Message | undefined>(resolve => {
      const w = { match, resolve, h: undefined as unknown };
      w.h = this.timer.set(() => { this.waits.delete(w); resolve(undefined); }, ms);
      this.waits.add(w);
    });
  }
  private need() { const n = this.node; if (n?.state !== 'aktiv') throw new Error('Erst „Teilnehmen“ und die Adressvergabe abwarten'); return n; }
  private needMember(address: number) { const m = this.members.get(address); if (!m || m.self) throw new Error('Teilnehmer gibt es nicht mehr'); return m; }

  // ---- Fehler ----

  /** Aktive (DM1) und frühere (DM2) Fehler eines Teilnehmers anfordern */
  async readFaults(address: number) {
    const n = this.need(), m = this.needMember(address);
    for (const [pgn, text] of [[PGN.dm1, 'aktiven'], [PGN.dm2, 'früheren']] as const) {
      const answer = this.wait(x => x.source === address && (x.pgn === pgn || this.isAck(x, pgn)), 1500);
      await n.request(pgn, address);
      const x = await answer;
      if (!x || x.pgn === PGN.ack) this.log(`${hex(address)}h liefert keine ${text} Fehler${x ? ' (abgelehnt)' : ''}`, 'warn');
      else if (pgn === PGN.dm1) m.active = parseFaults(x.data); else m.former = parseFaults(x.data);
    }
    this.changed();
  }
  private isAck(x: J1939Message, pgn: number) {
    const d = x.data, own = this.node?.address;
    return x.pgn === PGN.ack && d.length === 8 && (d[5] | d[6] << 8 | d[7] << 16) === pgn && (d[4] === own || x.dest === own);
  }
  /** Fehler löschen (DM11 aktive, DM3 frühere); die Ansicht hat vorher nachgefragt */
  async clearFaults(address: number, which: 'aktive' | 'frühere') {
    const n = this.need(), pgn = which === 'aktive' ? PGN.dm11 : PGN.dm3;
    this.needMember(address);
    const answer = this.wait(x => x.source === address && this.isAck(x, pgn), 1500);
    await n.request(pgn, address);
    const x = await answer;
    if (!x) throw new Error(`${hex(address)}h bestätigt das Löschen nicht`);
    if (x.data[0] !== 0) throw new Error(`${hex(address)}h lehnt das Löschen ab`);
    this.log(`${which} Fehler von ${hex(address)}h gelöscht`);
    await this.readFaults(address);
  }

  // ---- Empfang ----

  private receive(m: J1939Message) {
    for (const w of [...this.waits]) if (w.match(m)) { this.waits.delete(w); this.timer.clear(w.h); w.resolve(m); }
    const d = m.data, who = this.members.get(m.source);
    // Textfelder mit * getrennt, hinten mit FFh gefüllt
    const fields = (from: number) => { const end = d.lastIndexOf(0x2a); return new TextDecoder().decode(d.subarray(from, Math.max(from, end))).split('*').map(s => s.trim()).filter(Boolean).join(', '); };
    const speed = (name: string) => {
      const raw = d[0] | d[1] << 8, v = d.length === 8 && raw <= 64255 ? raw * 0.0036 : undefined;
      if (v !== undefined) this.host.onValue?.(`ISOBUS/Geschwindigkeit ${name}`, 'km/h', v);
      return v;
    };
    switch (m.pgn) {
      // Laufende Botschaften melden keine Änderung, die Ansicht zeichnet ohnehin zyklisch
      case PGN.dm1: if (who) who.active = parseFaults(d); return;
      case PGN.wheelSpeed: this.machine.rad = speed('Rad'); return;
      case PGN.groundSpeed: this.machine.boden = speed('Boden'); return;
      case PGN.machineSpeed: this.machine.gewaehlt = speed('gewählt'); return;
      case PGN.processData: this.process(m); return;
      case PGN.vtToEcu:
        if (d[0] !== 0xfe || m.dest !== GLOBAL || m.source === this.vt?.node.address) return;
        this.otherVt = { address: m.source, t: this.now() };
        if (this.vt) { this.stopVt(); this.log(`Ein anderes Virtual Terminal (${hex(m.source)}h) arbeitet am Bus, das eigene ist aus`, 'warn'); }
        return;
      case PGN.softwareId: if (who) who.software = fields(1); this.changed(); return;
      case PGN.productId: if (who) who.product = fields(0); this.changed(); return;
    }
  }

  // ---- Virtual Terminal ----

  /** Als Virtual Terminal anmelden. Erst horchen: Geräte sollen nicht zwischen zwei Terminals wählen müssen. */
  async startVt() {
    this.need();
    if (this.vt) return;
    const round = this.round, left = this.joinedAt + 5000 - this.now();
    if (left > 0) await this.wait(() => false, left);
    if (round !== this.round || this.vt) return;
    if (this.otherVt && this.now() - this.otherVt.t < 3500) throw new Error(`An ${this.channel} arbeitet schon ein Virtual Terminal (${hex(this.otherVt.address)}h)`);
    this.vt = new VirtualTerminal({ port: this.newPort!, timer: this.timer, now: this.now, versions: this.vtPools, log: (t, l) => this.log(t, l), changed: () => this.changed() });
    this.vt.start();
    this.changed();
  }
  stopVt() {
    const v = this.vt;
    if (!v) return;
    this.vt = undefined; v.stop();
    const a = [...this.members.values()].find(m => m.self && m.address !== this.node?.address)?.address;
    if (a !== undefined) { this.members.delete(a); this.node?.forget(a); }
    this.changed();
  }

  // ---- Task Controller ----

  /** Als Task Controller anmelden. Auf einem Bus darf es nur einen geben: erst horchen, dann senden. */
  async startTc() {
    this.need();
    if (this.tcOn) return;
    const round = this.round, left = this.joinedAt + 5000 - this.now();
    if (left > 0) await this.wait(() => false, left);
    if (round !== this.round || this.tcOn) return;
    if (this.otherTc && this.now() - this.otherTc.t < 6000) throw new Error(`An ${this.channel} arbeitet schon ein Task Controller (${hex(this.otherTc.address)}h)`);
    this.tcOn = true;
    this.log('Task Controller an');
    this.statusCycle();
    this.changed();
  }
  stopTc() {
    if (!this.tcOn) return;
    this.tcOn = false;
    this.timer.clear(this.statusH);
    for (const c of this.clients.values()) { this.timer.clear(c.h); c.state = 'abgemeldet'; }
    this.log('Task Controller aus');
    this.changed();
  }
  private statusCycle() {
    this.statusH = this.timer.set(() => this.statusCycle(), 2000);
    this.node?.send(PGN.processData, [0xfe, 0xff, 0xff, 0xff, 0, 0, 0, 0xff], GLOBAL, 3).catch(() => {});
    for (const c of this.clients.values()) if (c.state !== 'abgemeldet' && this.now() - c.lastTask > 6000) {
      c.state = 'abgemeldet'; this.timer.clear(c.h);
      this.log(`Gerät ${hex(c.address)}h meldet sich nicht mehr`, 'warn');
      this.changed();
    }
  }
  private reply(to: number, ...b: number[]) {
    while (b.length < 8) b.push(0xff);
    this.node?.send(PGN.processData, b, to, 5).catch(() => {});
  }

  private process(m: J1939Message) {
    const d = m.data, a = m.source;
    if (d.length < 8) return;
    if (d[0] === 0xfe && m.dest === GLOBAL) {
      this.otherTc = { address: a, t: this.now() };
      if (this.tcOn) { this.stopTc(); this.log(`Ein anderer Task Controller (${hex(a)}h) arbeitet am Bus, der eigene ist aus`, 'warn'); }
      return;
    }
    if (!this.tcOn || m.dest !== this.node?.address) return;
    let c = this.clients.get(a);
    if (!c || c.state === 'abgemeldet') { this.clients.set(a, c = { address: a, state: 'meldet sich', values: new Map(), sections: new Map(), lastTask: 0 }); this.changed(); }
    c.lastTask = this.now();
    const sub = d[0] >> 4, p = parseProcessData(d);
    if (p.cmd === CMD.technical) {
      // Version 3, Dokumentation und Abschnittssteuerung, 16 Gestänge, 255 Abschnitte
      if (sub === 0) { this.reply(a, 0x10, 3, 0xff, 0x11, 0, 16, 255, 0); if (c.version === undefined) this.reply(a, 0x00); }
      else if (sub === 1) c.version = d[1];
    } else if (p.cmd === CMD.device) this.device(c, sub, d);
    else if (p.cmd === CMD.value && c.ddop) {
      const key = `${p.element}|${p.ddi}`;
      if (p.ddi === DDI_AUTO && c.values.get(key) !== p.value) c.sections.delete(p.element);
      c.values.set(key, p.value);
      const pool = c.ddop, e = pool.elements.find(x => x.element === p.element), o = e && pool.values(e).find(x => x.ddi === p.ddi);
      if (o) {
        const v = display(pool, o, p.value), name = o.name || DDIS.get(o.ddi)?.name || `DDI ${o.ddi}`;
        this.host.onValue?.(`ISOBUS/${hex(a)}h/${p.element} ${name}`, v.unit, v.value);
        for (const l of [...this.valueListeners]) l({ address: a, element: p.element, ddi: p.ddi, name, unit: v.unit, value: v.value });
      }
    }
  }

  /** Gerätebeschreibung: das Gerät lädt sie hoch und schaltet sie aktiv */
  private device(c: TcClient, sub: number, d: Uint8Array) {
    const a = c.address, drop = () => { this.timer.clear(c.h); c.pool = undefined; c.ddop = undefined; };
    if (sub === 0) this.reply(a, 0x11);        // nichts gespeichert, also lädt das Gerät hoch
    else if (sub === 2) this.reply(a, 0x31);
    else if (sub === 4) { drop(); c.state = 'lädt Beschreibung'; this.reply(a, 0x51, 0); this.changed(); }
    else if (sub === 6) {
      const old = c.pool ?? new Uint8Array(0), n = d.length - 1;
      c.pool = new Uint8Array(old.length + n); c.pool.set(old); c.pool.set(d.subarray(1), old.length);
      this.reply(a, 0x71, 0, n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24);
    } else if (sub === 8 && d[1] === 0xff) {
      this.timer.clear(c.h);
      try {
        c.ddop = parseDdop(c.pool ?? new Uint8Array(0));
        c.state = 'aktiv'; c.values.clear(); c.sections.clear();
        this.reply(a, 0x91, 0, 0xff, 0xff, 0xff, 0xff, 0);
        this.log(`Gerät „${c.ddop.device!.name}“ (${hex(a)}h) angemeldet`);
        this.pollCycle(c);
      } catch (e) {
        drop(); c.state = 'meldet sich';
        this.log(`Gerät ${hex(a)}h: ${(e as Error).message}`, 'error');
        this.reply(a, 0x91, 1, 0xff, 0xff, 0xff, 0xff, 0);
      }
      this.changed();
    } else if (sub === 8) { this.timer.clear(c.h); c.state = 'abgemeldet'; this.reply(a, 0x91, 0, 0xff, 0xff, 0xff, 0xff, 0); this.changed(); }
    else if (sub === 10) { drop(); c.state = 'meldet sich'; this.reply(a, 0xb1, 0); this.changed(); }
  }

  /** Prozessdaten des Geräts zyklisch anfordern */
  private pollCycle(c: TcClient) {
    c.h = this.timer.set(() => this.pollCycle(c), this.def.zyklusMs);
    for (const e of c.ddop!.elements) for (const v of c.ddop!.values(e)) if (v.kind === 'DPD') this.reply(c.address, ...processData(CMD.request, e.element, v.ddi));
  }

  private registered(address: number) {
    const n = this.need(), c = this.clients.get(address);
    this.needMember(address);
    if (c?.state !== 'aktiv' || !c.ddop || !c.pool) throw new Error('Gerät ist nicht am Task Controller angemeldet');
    return { c, ddop: c.ddop, pool: c.pool, name: n.members.get(address)! };
  }
  private same(v: { address: number; name: bigint; pool: Uint8Array }) {
    const n = this.need(), c = this.clients.get(v.address);
    if (c?.state !== 'aktiv' || c.pool !== v.pool || n.members.get(v.address) !== v.name) throw new Error('Das Gerät hat sich inzwischen neu angemeldet, nichts gesendet');
    return { n, c };
  }

  /** Sollwert prüfen und umrechnen; gesendet wird noch nichts */
  prepareValue(address: number, element: number, ddi: number, shown: number): ValueChange {
    const { c, ddop, pool, name } = this.registered(address);
    const e = ddop.elements.find(x => x.element === element), o = e && ddop.values(e).find(v => v.ddi === ddi);
    if (o?.kind !== 'DPD' || !(o.properties & 2)) throw new Error('Der Wert ist nicht einstellbar');
    if (isSectionSetpoint(ddi)) throw new Error('Abschnitte einzeln schalten, nicht als Zahl');
    const raw = toRaw(ddop, o, shown), before = c.values.get(`${element}|${ddi}`);
    if (!Number.isFinite(raw) || raw < -0x80000000 || raw > 0x7fffffff) throw new Error('Wert außerhalb des Bereichs');
    const text = (x: number) => ddi === DDI_AUTO ? ['Hand', 'Automatik'][x] ?? String(x) : displayText(ddop, o, x);
    if (ddi === DDI_AUTO && raw !== 0 && raw !== 1) throw new Error('Abschnittssteuerung: 0 (Hand) oder 1 (Automatik)');
    return { address, name, element, ddi, raw, pool, text: `${o.name || DDIS.get(ddi)?.name || `DDI ${ddi}`}: ${before === undefined ? 'unbekannt' : text(before)} → ${text(raw)}` };
  }

  private answers(address: number, element: number, ddi: number, cmd: number) {
    const own = this.node?.address;
    return (m: J1939Message) => {
      if (m.source !== address || m.dest !== own || m.pgn !== PGN.processData || m.data.length !== 8) return false;
      const p = parseProcessData(m.data);
      return p.cmd === cmd && p.element === element && p.ddi === ddi;
    };
  }
  /** Rohwert senden: ab Version 4 mit Bestätigung des Geräts */
  private async put(n: J1939Node, c: TcClient, element: number, ddi: number, raw: number) {
    if ((c.version ?? 0) < 4) return n.send(PGN.processData, processData(CMD.value, element, ddi, raw), c.address, 3);
    const answer = this.wait(this.answers(c.address, element, ddi, CMD.ack), 1500);
    await n.send(PGN.processData, processData(CMD.setAck, element, ddi, raw), c.address, 3);
    const m = await answer;
    if (!m) throw new Error('Gerät bestätigt den Sollwert nicht');
    if (m.data[4]) throw new Error(`Gerät lehnt den Sollwert ab: ${ACK_ERRORS.filter((_, i) => m.data[4] & 1 << i).join(', ')}`);
  }
  private async read(n: J1939Node, c: TcClient, element: number, ddi: number) {
    const back = this.wait(this.answers(c.address, element, ddi, CMD.value), 1500);
    await n.send(PGN.processData, processData(CMD.request, element, ddi), c.address, 5);
    const m = await back;
    return m && parseProcessData(m.data).value;
  }

  /** Bestätigten Sollwert senden, immer mit Zurücklesen */
  async writeValue(v: ValueChange) {
    const { n, c } = this.same(v);
    await this.put(n, c, v.element, v.ddi, v.raw);
    const now = await this.read(n, c, v.element, v.ddi);
    if (now === undefined) throw new Error('Gerät meldet den neuen Sollwert nicht zurück');
    if (now !== v.raw) throw new Error(`Gerät meldet ${now} statt ${v.raw} zurück`);
    this.log(`Sollwert an ${hex(v.address)}h gesetzt: ${v.text}`);
  }

  // ---- Teilbreiten ----

  booms(address: number): Boom[] { const c = this.clients.get(address); return c?.ddop ? booms(c.ddop, c.values) : []; }
  private boom(address: number, element: number) {
    const b = this.booms(address).find(x => x.element === element);
    if (!b) throw new Error(`Element ${element} hat keine Abschnitte`);
    if (!b.switchable) throw new Error(`„${b.name}“ lässt seine Abschnitte nicht vom Task Controller schalten`);
    if (b.auto === false) throw new Error(`„${b.name}“ steht auf Hand; erst die Automatik einschalten`);
    if (b.sections.some(s => s.state === undefined)) throw new Error('Der Zustand der Abschnitte ist noch nicht gelesen');
    return b;
  }
  /** Schalten prüfen; gesendet wird noch nichts. nrs ab 1, leer: alle */
  prepareSections(address: number, element: number, nrs: number[], on: boolean): SectionChange {
    const { pool, name } = this.registered(address), b = this.boom(address, element);
    const bad = nrs.find(x => !b.sections.some(s => s.nr === x));
    if (bad !== undefined) throw new Error(`Abschnitt ${bad} gibt es nicht (1 … ${b.sections.length})`);
    const list = b.sections.filter(s => !nrs.length || nrs.includes(s.nr));
    return { address, name, pool, element, on, nrs: list.map(s => s.nr), text: list.map(s => `${s.name}: ${SECTION_STATES[s.state!]} → ${on ? 'an' : 'aus'}`).join(', ') };
  }
  /** Bestätigtes Schalten senden und auf den gemeldeten Zustand warten */
  async writeSections(v: SectionChange) {
    const { n, c } = this.same(v), b = this.boom(v.address, v.element);
    const { states, words } = sectionSetpoints(b, c.sections.get(v.element), v.nrs, v.on);
    for (const w of words) await this.put(n, c, v.element, w.ddi, w.raw);
    c.sections.set(v.element, states);
    const wrong = () => this.booms(v.address).find(x => x.element === v.element)?.sections.filter(s => v.nrs.includes(s.nr) && s.state !== Number(v.on)) ?? [];
    for (let k = 0; k < 10; k++) {
      for (let i = 0; i < words.length; i++) await this.read(n, c, v.element, 161 + i);
      if (!wrong().length) { this.log(`Abschnitte an ${hex(v.address)}h geschaltet: ${v.text}`); this.changed(); return; }
      await this.wait(() => false, 300);
      this.same(v);
    }
    throw new Error(`Gesendet, aber ${wrong().map(s => `${s.name} meldet „${SECTION_STATES[s.state ?? 3]}“`).join(', ')}. Ist der Hauptschalter des Geräts an?`);
  }
}
