// CANopen-Netz einer CAN-Messung (Abschnitt „canopen“ im Dokument): Master am Kanal, EDS je Knoten, virtuelle Knoten
// am virtuellen Bus, SYNC beim Start. Gehört zur CanSession; die App „CANopen“ zeichnet nur.
import type { Measurement, CanopenNodeDef } from '../measurement';
import type { CanHub } from '../../hw/can-hub';
import type { VirtualCanBus } from '../../hw/can-hub';
import { CanopenMaster, hubPort } from './master';
import { cloneOd, parseEds, type ObjectDictionary } from './eds';
import { VirtualCanopenNode } from './node';
import { FcuNode, fcuDictionary, isFcu } from './fcu';
import { describeFrame } from './protocol';
import type { CanFrame } from '../../hw/can';

/** Was die Sitzung dem Netz bietet */
export interface CanopenHost {
  hub: CanHub;
  virtualBus(name: string): VirtualCanBus;
  onLog?: (text: string, level?: 'info' | 'warn' | 'error') => void;
}

/** Mitgelieferte EDS: Name im Feld eds */
export const BUILTIN_EDS = { FCU: 'Factory Control Unit (mitgeliefert)' } as const;

export class CanopenNetwork {
  master?: CanopenMaster;
  /** Kanal des Netzes */
  channel = '';
  readonly virtualNodes = new Map<number, VirtualCanopenNode>();
  /** EDS je Knoten, wie geladen (Vorlage für die Kopie im Master) */
  readonly eds = new Map<number, ObjectDictionary>();
  private def?: Measurement['canopen'];
  private key = '';
  private listeners = new Set<() => void>();
  private offMaster?: () => void;

  constructor(private host: CanopenHost) {}

  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { this.listeners.forEach(l => l()); }

  get active() { return !!this.master; }

  /** Messung übernehmen: Master neu, EDS laden, virtuelle Knoten anlegen (eingeschaltet werden sie mit start) */
  async apply(m: Measurement, read: (path: string) => Promise<string>) {
    // Nur neu aufbauen, wenn sich das Netz oder sein Kanal geändert hat (sonst booten die virtuellen Knoten bei jeder Änderung)
    const key = JSON.stringify([m.canopen, m.kanaele.find(k => k.name === (m.canopen?.kanal || m.kanaele[0]?.name))]);
    if (key === this.key && (this.master || !m.canopen)) return false;
    this.close();
    this.key = key;
    this.def = m.canopen;
    if (!m.canopen) { this.changed(); return true; }
    this.channel = m.canopen.kanal || m.kanaele[0]?.name || '';
    const ch = m.kanaele.find(k => k.name === this.channel);
    this.master = new CanopenMaster(hubPort(this.host.hub, this.channel));
    this.offMaster = this.master.onChange(() => this.changed());
    for (const k of m.canopen.knoten) {
      const od = await this.load(k, read);
      if (od) this.eds.set(k.id, od);
      this.master.assign(k.id, od && cloneOd(od));
      if (k.ueberwachungMs) this.master.watch(k.id, k.ueberwachungMs);
      if (!k.virtuell) continue;
      if (ch?.adapter !== 'virtuell') { this.host.onLog?.(`CANopen: Knoten ${k.id} virtuell geht nur an einem virtuellen Kanal (${this.channel} ist ${ch?.adapter ?? 'unbekannt'})`, 'warn'); continue; }
      if (!od) { this.host.onLog?.(`CANopen: virtueller Knoten ${k.id} braucht eine EDS`, 'warn'); continue; }
      const bus = this.host.virtualBus(ch.bus ?? 'virtuell');
      // EDS der FCU (mitgeliefert oder als Datei): virtuelle FCU mit ihren simulierten Werten
      this.virtualNodes.set(k.id, isFcu(od) ? new FcuNode(bus, { nodeId: k.id, od: cloneOd(od, k.id) }) : new VirtualCanopenNode(bus, cloneOd(od, k.id), { nodeId: k.id }));
    }
    this.changed();
    return true;
  }

  private async load(k: CanopenNodeDef, read: (path: string) => Promise<string>) {
    if (!k.eds) return undefined;
    try {
      if (k.eds === 'FCU') return fcuDictionary(k.id);
      return parseEds(await read(k.eds), { fileName: k.eds, nodeId: k.id });
    } catch (e) {
      this.host.onLog?.(`CANopen: EDS ${k.eds} für Knoten ${k.id}: ${(e as Error).message}`, 'error');
      return undefined;
    }
  }

  /** Beim Start der Messung: virtuelle Knoten einschalten, SYNC starten */
  start() {
    for (const n of this.virtualNodes.values()) n.start();
    if (this.def?.syncMs) this.master?.startSync(this.def.syncMs);
  }

  /** Beim Stopp: SYNC aus, virtuelle Knoten aus */
  stop() {
    this.master?.stopSync();
    for (const n of this.virtualNodes.values()) n.stop();
  }

  close() {
    this.stop();
    this.key = '';
    this.offMaster?.(); this.offMaster = undefined;
    this.master?.dispose();
    this.master = undefined;
    this.virtualNodes.clear();
    this.eds.clear();
    this.changed();
  }

  /** Spalte „CANopen“ im Trace: nur für den Kanal des Netzes, PDOs mit Werten aus der EDS */
  describe(f: CanFrame): string {
    if (!this.master || f.ch !== this.channel) return '';
    const base = describeFrame(f);
    const p = this.master.pdoInfo(f.id);
    if (!p || f.rtr) return base;
    return `${p.cfg.dir === 'tx' ? 'TPDO' : 'RPDO'}${p.cfg.num} Knoten ${p.node}: ${p.values(f.data).map(v => `${v.name}=${v.text}`).join(', ')}`;
  }
}
