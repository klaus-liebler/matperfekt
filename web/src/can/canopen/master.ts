// CANopen-Netz aus Sicht des Testers (Master): Knotenliste aus Boot-up und Heartbeat, Überwachung mit Zeitgrenze,
// NMT-Befehle, SYNC-Erzeuger, EMCY-Protokoll, SDO-Client je Knoten, PDO-Werte über die EDS des Knotens.
// Gesendet wird nur über den Port; ein Kanal „nur mithören“ wirft dort, damit bleibt alles Lesende nutzbar.
import type { CanFrame } from '../../hw/can';
import type { CanHub } from '../../hw/can-hub';
import { classify, cob, decodeValue, encodeValue, nmtFrame, parseEmcy, stateName, syncFrame, type Emcy, type NmtCommand, type NmtState } from './protocol';
import { SdoClient, type SdoMode, type Timer } from './sdo';
import { odVar, type ObjectDictionary } from './eds';
import { decodePdo, pdoByCobId, type PdoConfig, type PdoValue } from './pdo';

const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** Anschluss an einen Bus: senden und empfangen (der Hub-Kanal oder ein virtueller Bus in Tests) */
export interface CanPort {
  send(f: Omit<CanFrame, 't'>): void | Promise<void>;
  subscribe(cb: (f: CanFrame) => void): () => void;
}

/** Port auf einen Kanal des CAN-Hubs */
export const hubPort = (hub: CanHub, ch: string): CanPort => ({
  send: f => hub.send({ ...f, ch }),
  subscribe: cb => hub.subscribe(cb, { ch }),
});

export interface NodeInfo {
  id: number;
  state: NmtState;
  /** Zeit der letzten Botschaft des Knotens (Heartbeat, Boot-up) in s, Uhr des Masters */
  lastSeen: number;
  /** gemessener Abstand der Heartbeats in ms (0 = noch unbekannt) */
  periodMs: number;
  /** Überwachungszeit in ms (0 = keine); überschritten → timedOut */
  watchMs: number;
  timedOut: boolean;
  bootups: number;
  emcy: Emcy[];
  /** Objektverzeichnis aus EDS/DCF, wenn zugeordnet */
  od?: ObjectDictionary;
  /** letzte PDO-Werte je COB-ID */
  pdo: Map<number, { t: number; cfg: PdoConfig; values: PdoValue[] }>;
}

export interface PdoEvent { node: number; cfg: PdoConfig; t: number; values: PdoValue[] }

export class CanopenMaster {
  readonly nodes = new Map<number, NodeInfo>();
  readonly emcyLog: Emcy[] = [];
  /** Höchstzahl im EMCY-Protokoll */
  emcyMax = 500;
  /** SYNC-Zähler 1 … overflow (0 = SYNC ohne Daten) */
  syncOverflow = 0;
  onPdo?: (e: PdoEvent) => void;
  onEmcy?: (e: Emcy) => void;

  private listeners = new Set<() => void>();
  private off: () => void;
  private sdos = new Map<number, { client: SdoClient; rx: Set<(d: Uint8Array) => void> }>();
  private pdoMap = new Map<number, { node: number; cfg: PdoConfig }>();
  private syncH?: unknown;
  private syncCounter = 0;
  private watchH?: unknown;

  constructor(private port: CanPort, private timer: Timer = realTimer, private now: () => number = () => performance.now() / 1000) {
    this.off = port.subscribe(f => this.receive(f));
    this.scheduleWatch();
  }

  dispose() {
    this.off();
    this.stopSync();
    if (this.watchH) this.timer.clear(this.watchH);
    this.sdos.forEach(s => s.client.dispose());
  }

  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { this.listeners.forEach(l => l()); }

  private node(id: number): NodeInfo {
    let n = this.nodes.get(id);
    if (!n) {
      n = { id, state: 'unbekannt', lastSeen: 0, periodMs: 0, watchMs: 0, timedOut: false, bootups: 0, emcy: [], pdo: new Map() };
      this.nodes.set(id, n);
    }
    return n;
  }

  /** EDS/DCF einem Knoten zuordnen: PDOs werden damit zerlegt, SDO-Werte mit Datentyp gelesen */
  assign(id: number, od: ObjectDictionary | undefined) {
    const n = this.node(id);
    n.od = od;
    n.pdo.clear();
    this.rebuildPdoMap();
    this.changed();
  }

  /** PDO-Zuordnung neu aufbauen (nach Änderung der Abbildung im Verzeichnis) */
  rebuildPdoMap() {
    this.pdoMap.clear();
    for (const n of this.nodes.values()) if (n.od) for (const [id, cfg] of pdoByCobId(n.od)) this.pdoMap.set(id, { node: n.id, cfg });
  }

  /** PDO einer Kennung (aus den zugeordneten EDS) mit Zerleger, sonst undefined */
  pdoInfo(cobId: number) {
    const p = this.pdoMap.get(cobId);
    return p && { node: p.node, cfg: p.cfg, values: (d: Uint8Array) => decodePdo(p.cfg, d) };
  }

  /** Überwachungszeit setzen (0 = aus) */
  watch(id: number, ms: number) { const n = this.node(id); n.watchMs = ms; n.timedOut = false; this.changed(); }

  private scheduleWatch() {
    this.watchH = this.timer.set(() => { this.checkTimeouts(); this.scheduleWatch(); }, 100);
  }

  /** Zeitgrenzen prüfen (läuft alle 100 ms) */
  checkTimeouts(t = this.now()) {
    let any = false;
    for (const n of this.nodes.values()) {
      if (!n.watchMs || n.timedOut || !n.lastSeen) continue;
      if ((t - n.lastSeen) * 1000 > n.watchMs) { n.timedOut = true; any = true; }
    }
    if (any) this.changed();
  }

  receive(f: CanFrame) {
    if (f.ext) return;
    const s = classify(f.id);
    switch (s.kind) {
      case 'heartbeat': {
        if (f.rtr) return;
        const known = this.nodes.has(s.node), n = this.node(s.node), t = this.now(), before = `${n.state}|${n.timedOut}`;
        if (f.data[0] === 0) { n.bootups++; n.state = 'Pre-Operational'; n.periodMs = 0; }
        else {
          if (n.lastSeen && n.state !== 'unbekannt') {
            const dt = (t - n.lastSeen) * 1000;
            n.periodMs = n.periodMs ? n.periodMs * 0.8 + dt * 0.2 : dt;
          }
          n.state = stateName(f.data[0]);
        }
        n.lastSeen = t;
        n.timedOut = false;
        // Nur bei neuem Knoten, Boot-up oder anderem Zustand melden: Ein Knoten ohne Bestätigung am Bus wiederholt seinen
        // Heartbeat tausendfach je Sekunde; Abstand und Zeit liest die Ansicht in ihrem eigenen Takt
        if (!known || f.data[0] === 0 || `${n.state}|${n.timedOut}` !== before) this.changed();
        return;
      }
      case 'emcy': {
        if (!f.data.length) return; // SYNC hat 080h, EMCY ab 081h
        const e = parseEmcy(f, s.node), n = this.node(s.node);
        n.emcy.unshift(e);
        if (n.emcy.length > 50) n.emcy.length = 50;
        this.emcyLog.unshift(e);
        if (this.emcyLog.length > this.emcyMax) this.emcyLog.length = this.emcyMax;
        this.onEmcy?.(e);
        this.changed();
        return;
      }
      case 'sdo-tx': {
        const s2 = this.sdos.get(s.node);
        s2?.rx.forEach(cb => cb(f.data));
        return;
      }
      case 'tpdo': case 'rpdo': case 'other': {
        const p = this.pdoMap.get(f.id);
        if (!p || f.rtr) return;
        const values = decodePdo(p.cfg, f.data), n = this.node(p.node);
        n.pdo.set(f.id, { t: f.t, cfg: p.cfg, values });
        this.onPdo?.({ node: p.node, cfg: p.cfg, t: f.t, values });
        return;
      }
    }
  }

  /** NMT-Befehl an einen Knoten (0 = alle) */
  async nmt(cmd: NmtCommand, node = 0) {
    await this.port.send(nmtFrame(cmd, node));
  }

  /** SYNC zyklisch senden; ms ≤ 0 hält an */
  startSync(ms: number) {
    this.stopSync();
    if (ms <= 0) return;
    const tick = () => {
      this.syncCounter = this.syncOverflow ? (this.syncCounter % this.syncOverflow) + 1 : 0;
      Promise.resolve(this.port.send(syncFrame(this.syncOverflow ? this.syncCounter : undefined))).catch(() => this.stopSync());
      this.syncH = this.timer.set(tick, ms);
    };
    this.syncH = this.timer.set(tick, ms);
    this.changed();
  }
  stopSync() { if (this.syncH) { this.timer.clear(this.syncH); this.syncH = undefined; this.changed(); } }
  get syncRunning() { return this.syncH !== undefined; }

  /** Eine SYNC sofort senden */
  async sync() { await this.port.send(syncFrame(this.syncOverflow ? (this.syncCounter = (this.syncCounter % this.syncOverflow) + 1) : undefined)); }

  /** SDO-Client für einen Knoten (eine Übertragung zur Zeit je Knoten) */
  sdo(node: number): SdoClient {
    let s = this.sdos.get(node);
    if (!s) {
      const rx = new Set<(d: Uint8Array) => void>();
      const client = new SdoClient({
        send: d => this.port.send({ id: cob.sdoRx(node), ext: false, data: d }),
        onReceive: cb => { rx.add(cb); return () => rx.delete(cb); },
      }, this.timer);
      this.sdos.set(node, s = { client, rx });
    }
    return s.client;
  }

  /** Lesen als Bytes */
  read(node: number, index: number, sub: number, mode: SdoMode = 'auto') { return this.sdo(node).upload(index, sub, mode); }

  /** Lesen mit dem Datentyp aus der EDS des Knotens (ohne EDS: Bytes) */
  async readValue(node: number, index: number, sub: number, mode: SdoMode = 'auto') {
    const b = await this.read(node, index, sub, mode), v = this.nodes.get(node)?.od && odVar(this.nodes.get(node)!.od!, index, sub);
    if (v) v.value = b;
    return v ? decodeValue(v.type, b) : b;
  }

  /** Schreiben: Bytes oder Wert (dann mit dem Datentyp aus der EDS) */
  async write(node: number, index: number, sub: number, value: Uint8Array | number | bigint | string, mode: SdoMode = 'auto') {
    const v = this.nodes.get(node)?.od && odVar(this.nodes.get(node)!.od!, index, sub);
    let b: Uint8Array;
    if (value instanceof Uint8Array) b = value;
    else if (v) b = encodeValue(v.type, value);
    else throw new Error(`Für ${index.toString(16).toUpperCase()}h:${sub} fehlt die EDS des Knotens ${node}: Wert als Bytes angeben`);
    await this.sdo(node).download(index, sub, b, mode);
    if (v) { v.value = b.slice(); v.changed = true; }
  }

  /** Knotenliste sortiert */
  list() { return [...this.nodes.values()].sort((a, b) => a.id - b.id); }

  /** Knoten vergessen (z. B. nach Neustart der Messung) */
  clear() { this.nodes.clear(); this.emcyLog.length = 0; this.pdoMap.clear(); this.changed(); }
}
