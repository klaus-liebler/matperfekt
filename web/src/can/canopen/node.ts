// Virtueller CANopen-Knoten (Slave) nach CiA 301 an einem virtuellen Bus: NMT, Boot-up, Heartbeat (1017h) und
// Node Guarding, SDO-Server über das Objektverzeichnis (beschleunigt, segmentiert, Block), EMCY mit 1001h/1003h,
// TPDOs synchron und ereignisgesteuert, RPDOs, SYNC-Verbraucher, Heartbeat-Verbraucher (1016h), Speichern (1010h/1011h).
// Verhalten wie im Konzept der Factory Control Unit: Ausgänge (RPDO-Daten) wirken nur in OPERATIONAL; Verlassen von
// OPERATIONAL und Heartbeat-Ausfall des Masters setzen die abgebildeten Ausgänge auf 0.
import type { CanFrame } from '../../hw/can';
import type { VirtualCanBus, VirtualNode } from '../../hw/can-hub';
import { classify, cob, emcyFrame, NMT, STATE_BYTE, type NmtState } from './protocol';
import { SdoServer, type SdoDictionary, type Timer } from './sdo';
import { checkLimits, odNumber, odVar, setOdValue, valueFromText, type ObjectDictionary, type OdVar } from './eds';
import { applyPdo, encodePdo, pdoConfigs, type PdoConfig } from './pdo';

const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
const SAVE = 0x65766173, LOAD = 0x64616f6c; // „save“ und „load“ als UNSIGNED32 (Signatur für 1010h/1011h)

/** Objektverzeichnis als SDO-Wörterbuch mit Prüfung von Zugriff, Länge und Grenzen (wirft Abbruchcodes) */
export function sdoDictionary(od: ObjectDictionary, hooks: { canWrite?: (v: OdVar, index: number) => number | undefined; written?: (index: number, sub: number) => void } = {}): SdoDictionary {
  const find = (index: number, sub: number) => {
    const o = od.objects.get(index);
    if (!o) throw 0x06020000;
    const v = o.subs.get(sub);
    if (!v) throw 0x06090011;
    return v;
  };
  return {
    read(index, sub) {
      const v = find(index, sub);
      if (v.access === 'wo') throw 0x06010001;
      return v.value.slice();
    },
    write(index, sub, data) {
      const v = find(index, sub);
      if (v.access === 'ro' || v.access === 'const') throw 0x06010002;
      const n = v.type.bits / 8;
      if (n && data.length > n) throw 0x06070012;
      if (n && data.length < n) throw 0x06070013;
      const veto = hooks.canWrite?.(v, index);
      if (veto) throw veto;
      try { checkLimits(v, data); } catch { throw 0x06090030; }
      v.value = data.slice(); v.changed = true;
      hooks.written?.(index, sub);
    },
  };
}

export interface VirtualNodeOptions { nodeId?: number; timer?: Timer }

export class VirtualCanopenNode implements VirtualNode {
  readonly nodeId: number;
  state: NmtState = 'Boot-up';
  /** Botschaften gezählt wie die FCU (Register CAN_TX_COUNT/CAN_RX_COUNT) */
  txCount = 0;
  rxCount = 0;
  /** RPDO-Werte übernommen (in OPERATIONAL) oder Ausgänge auf 0 gesetzt */
  onOutputs?: (vars: OdVar[]) => void;
  /** Zustandswechsel */
  onState?: (s: NmtState) => void;

  private timer: Timer;
  private off?: () => void;
  private sdo: SdoServer;
  private hbTimer?: unknown;
  private guardToggle = 0;
  private tpdos: PdoConfig[] = [];
  private rpdos: PdoConfig[] = [];
  private syncCount = new Map<number, number>();
  private eventTimers = new Map<number, unknown>();
  private lastSent = new Map<number, number>();
  private pending = new Set<number>();
  private consumers = new Map<number, { ms: number; h?: unknown }>();
  private defaults: Map<string, Uint8Array>;
  private saved?: Map<string, Uint8Array>;
  private errors: number[] = [];

  constructor(private bus: VirtualCanBus, readonly od: ObjectDictionary, opts: VirtualNodeOptions = {}) {
    this.nodeId = opts.nodeId ?? od.nodeId;
    if (this.nodeId < 1 || this.nodeId > 127) throw new RangeError(`Node-ID ${this.nodeId} liegt nicht in 1 … 127`);
    this.timer = opts.timer ?? realTimer;
    this.defaults = this.snapshot();
    this.sdo = new SdoServer(sdoDictionary(od, { canWrite: (v, i) => this.vetoWrite(v, i), written: (i, s) => this.written(i, s) }), d => this.send({ id: cob.sdoTx(this.nodeId), ext: false, data: d }));
  }

  /** Einschalten: an den Bus, Boot-up senden, PRE-OPERATIONAL */
  start() {
    if (!this.off) this.off = this.bus.attach(this);
    this.boot();
  }

  /** Ausschalten: vom Bus, alle Zeitgeber aus */
  stop() {
    this.off?.(); this.off = undefined;
    this.clearTimers();
    this.state = 'Boot-up';
  }

  private snapshot() {
    const m = new Map<string, Uint8Array>();
    for (const o of this.od.objects.values()) for (const v of o.subs.values()) m.set(`${o.index}:${v.sub}`, v.value.slice());
    return m;
  }
  private restore(from: Map<string, Uint8Array>, filter: (index: number) => boolean) {
    for (const o of this.od.objects.values()) {
      if (!filter(o.index)) continue;
      for (const v of o.subs.values()) { const b = from.get(`${o.index}:${v.sub}`); if (b) v.value = b.slice(); }
    }
  }

  private send(f: Omit<CanFrame, 't'>) {
    if (!this.off) return;
    this.txCount++;
    this.bus.transmit(this, f);
  }

  private setState(s: NmtState) {
    if (s === this.state) return;
    const leftOp = this.state === 'Operational';
    this.state = s;
    if (leftOp) this.zeroOutputs();
    this.onState?.(s);
    if (s === 'Operational') this.tpdos.forEach(p => this.armEvent(p));
    else { this.eventTimers.forEach(h => this.timer.clear(h)); this.eventTimers.clear(); }
  }

  private boot() {
    this.clearTimers();
    this.state = 'Boot-up';
    this.configure();
    this.send({ id: cob.heartbeat(this.nodeId), ext: false, data: Uint8Array.of(0) });
    this.setState('Pre-Operational');
    this.armHeartbeat();
  }

  private clearTimers() {
    if (this.hbTimer) this.timer.clear(this.hbTimer);
    this.hbTimer = undefined;
    this.eventTimers.forEach(h => this.timer.clear(h)); this.eventTimers.clear();
    this.consumers.forEach(c => c.h && this.timer.clear(c.h));
  }

  /** PDOs und Heartbeat-Verbraucher aus dem Verzeichnis lesen */
  private configure() {
    const all = pdoConfigs(this.od);
    this.tpdos = all.filter(p => p.dir === 'tx' && p.valid);
    this.rpdos = all.filter(p => p.dir === 'rx' && p.valid);
    this.consumers.forEach(c => c.h && this.timer.clear(c.h));
    this.consumers.clear();
    const hb = this.od.objects.get(0x1016);
    if (hb) for (const v of hb.subs.values()) {
      if (!v.sub) continue;
      const x = odNumber(this.od, 0x1016, v.sub), node = (x >>> 16) & 0x7f, ms = x & 0xffff;
      if (node && ms) this.consumers.set(node, { ms });
    }
  }

  private armHeartbeat() {
    if (this.hbTimer) this.timer.clear(this.hbTimer);
    this.hbTimer = undefined;
    const ms = odNumber(this.od, 0x1017, 0);
    if (!ms) return;
    const tick = () => {
      this.send({ id: cob.heartbeat(this.nodeId), ext: false, data: Uint8Array.of(STATE_BYTE[this.state as Exclude<NmtState, 'unbekannt'>] ?? 0) });
      this.hbTimer = this.timer.set(tick, ms);
    };
    this.hbTimer = this.timer.set(tick, ms);
  }

  private armEvent(p: PdoConfig) {
    const old = this.eventTimers.get(p.num);
    if (old) this.timer.clear(old);
    if (this.state !== 'Operational' || p.transmission < 254 || !p.eventMs) return;
    this.eventTimers.set(p.num, this.timer.set(() => this.sendTpdo(p), p.eventMs));
  }

  private sendTpdo(p: PdoConfig) {
    if (this.state !== 'Operational') return;
    this.pending.delete(p.num);
    this.lastSent.set(p.num, this.bus.time() * 1000);
    this.send({ id: p.cobId, ext: p.cobId > 0x7ff, data: encodePdo(p) });
    this.armEvent(p);
  }

  /** Abbildung eines Werts in TPDOs: ereignisgesteuert senden (mit Sperrzeit), azyklisch-synchron vormerken */
  private changedVar(v: OdVar) {
    for (const p of this.tpdos) {
      if (!p.map.some(e => e.v === v)) continue;
      if (p.transmission === 0) { this.pending.add(p.num); continue; }
      if (p.transmission < 254 || this.state !== 'Operational') continue;
      const since = this.bus.time() * 1000 - (this.lastSent.get(p.num) ?? -Infinity);
      if (since >= p.inhibitMs) this.sendTpdo(p);
      else if (!this.pending.has(p.num)) { this.pending.add(p.num); this.timer.set(() => this.pending.has(p.num) && this.sendTpdo(p), p.inhibitMs - since); }
    }
  }

  /** Wert im Gerät ändern (Eingang, Messwert); ereignisgesteuerte TPDOs folgen */
  setValue(index: number, sub: number, v: number | bigint | string | Uint8Array) {
    setOdValue(this.od, index, sub, v);
    const e = odVar(this.od, index, sub);
    if (e) this.changedVar(e);
  }

  /** Notfallbotschaft: Fehlerregister 1001h setzen, in 1003h eintragen und senden; code 0 meldet „Fehler behoben“ */
  emcy(code: number, register?: number, vendor: ArrayLike<number> = []) {
    const reg = register ?? (code ? (odNumber(this.od, 0x1001, 0) | 1) : 0);
    if (odVar(this.od, 0x1001, 0)) odVar(this.od, 0x1001, 0)!.value = Uint8Array.of(reg);
    if (code) this.errors.unshift(code >>> 0);
    const field = this.od.objects.get(0x1003);
    if (field) {
      const max = field.subs.size - 1;
      this.errors = this.errors.slice(0, max);
      field.subs.get(0)!.value = Uint8Array.of(this.errors.length);
      for (let i = 1; i <= max; i++) field.subs.get(i)!.value = valueFromText(field.subs.get(i)!.type, String(this.errors[i - 1] ?? 0), this.nodeId);
    }
    if (this.state === 'Stopped') return;
    const id = odVar(this.od, 0x1014, 0) ? odNumber(this.od, 0x1014, 0) & 0x7ff : cob.emcy(this.nodeId);
    this.send({ ...emcyFrame(this.nodeId, code, reg, vendor), id });
  }

  private zeroOutputs() {
    const vars: OdVar[] = [];
    for (const p of this.rpdos) for (const e of p.map) if (e.v && e.v.value.some(b => b)) { e.v.value = new Uint8Array(e.v.value.length); vars.push(e.v); }
    if (vars.length) this.onOutputs?.(vars);
  }

  private vetoWrite(v: OdVar, index: number): number | undefined {
    // Abbildung nur ändern, solange das PDO ungültig ist (Bit 31)
    if ((index >= 0x1600 && index < 0x1800) || (index >= 0x1a00 && index < 0x1c00)) {
      const comm = index - 0x200;
      if (!(odNumber(this.od, comm, 1) & 0x80000000) && v.sub !== 0) return 0x06010000;
    }
    return undefined;
  }

  private written(index: number, sub: number) {
    if (index === 0x1010) {
      if (odNumber(this.od, 0x1010, sub) !== SAVE) { odVar(this.od, 0x1010, sub)!.value = Uint8Array.of(1, 0, 0, 0); throw 0x08000020; }
      odVar(this.od, 0x1010, sub)!.value = Uint8Array.of(1, 0, 0, 0);
      this.saved = this.snapshot();
      return;
    }
    if (index === 0x1011) {
      if (odNumber(this.od, 0x1011, sub) !== LOAD) { odVar(this.od, 0x1011, sub)!.value = Uint8Array.of(1, 0, 0, 0); throw 0x08000020; }
      odVar(this.od, 0x1011, sub)!.value = Uint8Array.of(1, 0, 0, 0);
      this.saved = undefined;
      return;
    }
    if (index === 0x1017) return this.armHeartbeat();
    if (index === 0x1016 || (index >= 0x1400 && index < 0x1c00)) { this.configure(); if (this.state === 'Operational') this.tpdos.forEach(p => this.armEvent(p)); return; }
    const v = odVar(this.od, index, sub);
    if (v) this.changedVar(v);
  }

  receive(f: CanFrame) {
    if (f.tx || f.ext) return;
    this.rxCount++;
    const s = classify(f.id);
    if (s.kind === 'nmt') return this.nmt(f.data);
    if (s.kind === 'heartbeat' && s.node === this.nodeId && f.rtr) {
      // Node Guarding: Zustand mit wechselndem Toggle-Bit
      this.send({ id: cob.heartbeat(this.nodeId), ext: false, data: Uint8Array.of((STATE_BYTE[this.state as Exclude<NmtState, 'unbekannt'>] ?? 0) | this.guardToggle) });
      this.guardToggle ^= 0x80;
      return;
    }
    if (s.kind === 'heartbeat') return this.consumerHeartbeat(s.node);
    if (this.state === 'Stopped') return;
    if (s.kind === 'sdo-rx' && s.node === this.nodeId) {
      try { this.sdo.receive(f.data); } catch (code) { if (typeof code !== 'number') throw code; }
      return;
    }
    if (f.id === (odVar(this.od, 0x1005, 0) ? odNumber(this.od, 0x1005, 0) & 0x7ff : cob.sync)) return this.sync();
    if (this.state !== 'Operational') return;
    const r = this.rpdos.find(p => p.cobId === f.id);
    if (r) {
      if (f.data.length < r.bytes) { this.emcy(0x8210, undefined, []); return; }
      const changed = applyPdo(r, f.data);
      if (changed.length) { this.onOutputs?.(changed); changed.forEach(v => this.changedVar(v)); }
      return;
    }
    const t = this.tpdos.find(p => p.cobId === f.id);
    if (t && f.rtr && (t.transmission === 252 || t.transmission === 253 || t.transmission >= 254)) this.sendTpdo(t);
  }

  private nmt(d: Uint8Array) {
    if (d.length < 2 || (d[1] !== 0 && d[1] !== this.nodeId)) return;
    switch (d[0]) {
      case NMT.start: this.setState('Operational'); break;
      case NMT.stop: this.setState('Stopped'); break;
      case NMT.preOperational: this.setState('Pre-Operational'); break;
      case NMT.resetNode:
        this.zeroOutputs();
        this.restore(this.saved ?? this.defaults, () => true);
        this.errors = [];
        this.boot();
        break;
      case NMT.resetCommunication:
        this.zeroOutputs();
        this.restore(this.saved ?? this.defaults, i => i >= 0x1000 && i < 0x2000);
        this.boot();
        break;
    }
  }

  private sync() {
    if (this.state !== 'Operational') return;
    for (const p of this.tpdos) {
      if (p.transmission === 0) { if (this.pending.has(p.num)) this.sendTpdo(p); continue; }
      if (p.transmission > 240) continue;
      const n = (this.syncCount.get(p.num) ?? 0) + 1;
      if (n >= p.transmission) { this.syncCount.set(p.num, 0); this.sendTpdo(p); } else this.syncCount.set(p.num, n);
    }
  }

  /** Heartbeat eines überwachten Knotens (1016h): Zeitgeber neu starten; Ausfall → EMCY 8130h, Ausgänge 0, 1029h */
  private consumerHeartbeat(node: number) {
    const c = this.consumers.get(node);
    if (!c) return;
    if (c.h) this.timer.clear(c.h);
    c.h = this.timer.set(() => {
      c.h = undefined;
      this.emcy(0x8130, (odNumber(this.od, 0x1001, 0) | 0x11) & 0xff);
      this.zeroOutputs();
      // 1029h:01 Kommunikationsfehler: 0 = nach PRE-OPERATIONAL (nur aus OPERATIONAL), 1 = bleiben, 2 = STOPPED
      const mode = odVar(this.od, 0x1029, 1) ? odNumber(this.od, 0x1029, 1) : 0;
      if (mode === 0 && this.state === 'Operational') this.setState('Pre-Operational');
      else if (mode === 2) this.setState('Stopped');
    }, c.ms);
  }
}
