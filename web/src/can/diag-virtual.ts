// Virtuelle Steuergeräte der CAN-Messung (docs/can-diagnose.md): antworten am virtuellen Bus wie ein Gerät am Stecker,
// damit Diagnose ohne Fahrzeug und Traktor gezeigt und getestet werden kann. Alle Werte sind ausgedacht.
import type { VirtualCanBus } from '../hw/can-hub';
import { IsoTpLink } from '../hw/diag/isotp';
import { J1939Node, PGN, type DeviceName } from '../hw/diag/j1939';
import { hex } from './diag-services';
import { busPort, realTimer, type DiagPort, type Timer } from '../hw/diag/port';

export interface VirtualEcu { readonly label: string; start(): void; stop(): void }

/** Fehlercode „P0301“ als zwei Byte (Buchstabe in den oberen zwei Bit) */
export function dtcBytes(code: string): [number, number] {
  const m = /^([PCBU])([0-3])([0-9A-F]{3})$/i.exec(code);
  if (!m) throw new Error(`Kein Fehlercode: „${code}“ (z. B. P0301)`);
  const v = 'PCBU'.indexOf(m[1].toUpperCase()) << 14 | +m[2] << 12 | parseInt(m[3], 16);
  return [v >> 8, v & 0xff];
}

const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));

/** OBD-2-Motorsteuergerät: Anfragen an alle (7DFh) oder gezielt (7E0h), Antworten auf 7E8h */
export class ObdEcu implements VirtualEcu {
  readonly label = 'OBD-2-Motorsteuergerät (7E0h/7E8h)';
  private uds = new UdsData({ 0xf187: 'MP 906 001', 0xf190: 'MATPERFEKT0000001', 0xf197: 'MOTOR VIRTUELL' });
  /** Physikalische Werte: Last %, Kühlmittel °C, Drehzahl 1/min, Geschwindigkeit km/h, Drosselklappe % */
  values = { load: 25, coolant: 88, rpm: 850, speed: 0, throttle: 12 };
  dtcs = ['P0301'];
  /** Permanente Fehler löscht Dienst 04 nicht */
  permanent = ['P0420'];
  vin = 'MATPERFEKT0000001';
  private link?: IsoTpLink;
  private off?: () => void;
  private port: DiagPort;
  constructor(bus: VirtualCanBus, private timer: Timer = realTimer) { this.port = busPort(bus); }

  start() {
    if (this.link) return;
    this.link = new IsoTpLink(this.port, { txId: 0x7e8, rxId: 0x7e0, timer: this.timer });
    this.link.onMessage = d => this.answer(d, false);
    this.off = this.port.subscribe(f => {
      const n = f.data[0];
      if (!f.tx && !f.ext && f.id === 0x7df && n >= 1 && n <= 7 && f.data.length > n) this.answer(f.data.slice(1, 1 + n), true);
    });
  }
  stop() { this.off?.(); this.off = undefined; this.link?.close(); this.link = undefined; }

  private answer(q: Uint8Array, toAll: boolean) {
    const r = this.respond(q);
    // Auf eine Anfrage an alle schweigt ein Steuergerät, das den Dienst nicht kennt
    if (r) this.link?.send(r).catch(() => {}); else if (!toAll) this.link?.send(Uint8Array.of(0x7f, q[0], 0x11)).catch(() => {});
  }

  private pid(p: number): number[] | undefined {
    const v = this.values;
    switch (p) {
      case 0x01: return [(this.dtcs.length ? 0x80 : 0) | this.dtcs.length, 0, 0, 0];
      case 0x04: return [clamp(v.load * 2.55, 255)];
      case 0x05: return [clamp(v.coolant + 40, 255)];
      case 0x0c: { const n = clamp(v.rpm * 4, 65535); return [n >> 8, n & 255]; }
      case 0x0d: return [clamp(v.speed, 255)];
      case 0x11: return [clamp(v.throttle * 2.55, 255)];
      case 0x00: {
        const bits = [1, 4, 5, 0x0c, 0x0d, 0x11].reduce((a, x) => a | 2 ** (32 - x), 0) >>> 0;
        return [bits >>> 24, bits >>> 16 & 255, bits >>> 8 & 255, bits & 255];
      }
    }
    return undefined;
  }

  /** Antwort auf eine Anfrage; undefined: Dienst oder Kennung gibt es nicht */
  respond(q: Uint8Array): Uint8Array | undefined {
    const codes = () => this.dtcs.flatMap(dtcBytes);
    if (q[0] === 0x01) {
      const out = [...q.subarray(1)].flatMap(p => { const b = this.pid(p); return b ? [p, ...b] : []; });
      return out.length ? Uint8Array.of(0x41, ...out) : undefined;
    }
    if (q[0] === 0x03) return Uint8Array.of(0x43, this.dtcs.length, ...codes());
    if (q[0] === 0x07) return Uint8Array.of(0x47, 0);
    if (q[0] === 0x0a) return Uint8Array.of(0x4a, this.permanent.length, ...this.permanent.flatMap(dtcBytes));
    if (q[0] === 0x04) { this.dtcs = []; return Uint8Array.of(0x44); }
    if (q[0] === 0x09 && q[1] === 0x00) return Uint8Array.of(0x49, 0, 0x40, 0, 0, 0);
    if (q[0] === 0x09 && q[1] === 0x02) return Uint8Array.of(0x49, 2, 1, ...new TextEncoder().encode(this.vin));
    return this.uds.respond(q);
  }
}

/** UDS-Teil eines virtuellen Steuergeräts: Kennungen lesen, in der erweiterten Sitzung schreiben, Fehlerspeicher */
class UdsData {
  private data = new Map<number, Uint8Array>();
  private session = 1;
  constructor(texts: Record<number, string>, readonly writable: Record<number, number[]> = {}, public dtcs: [string, number, number][] = []) {
    for (const [k, t] of Object.entries(texts)) this.data.set(+k, new TextEncoder().encode(t));
    for (const [k, b] of Object.entries(writable)) this.data.set(+k, Uint8Array.from(b));
  }
  respond(q: Uint8Array): Uint8Array | undefined {
    const no = (c: number) => Uint8Array.of(0x7f, q[0], c), did = q[1] << 8 | q[2];
    switch (q[0]) {
      case 0x3e: return Uint8Array.of(0x7e, 0);
      case 0x10: if (q[1] !== 1 && q[1] !== 3) return no(0x12); this.session = q[1]; return Uint8Array.of(0x50, q[1], 0, 50, 1, 0xf4);
      case 0x22: { const d = this.data.get(did); return q.length === 3 && d ? Uint8Array.of(0x62, q[1], q[2], ...d) : no(0x31); }
      case 0x2e:
        if (this.session !== 3) return no(0x7f);
        if (!(did in this.writable)) return no(0x31);
        if (q.length - 3 !== this.data.get(did)!.length) return no(0x13);
        this.data.set(did, q.slice(3));
        return Uint8Array.of(0x6e, q[1], q[2]);
      case 0x19: return q[1] === 2 ? Uint8Array.of(0x59, 2, 0xff, ...this.dtcs.flatMap(([c, type, s]) => [...dtcBytes(c), type, s])) : no(0x12);
    }
    return undefined;
  }
}

/** Steuergerät nur mit UDS, gezielt angesprochen */
export class UdsEcu implements VirtualEcu {
  readonly label: string;
  private link?: IsoTpLink;
  constructor(private bus: VirtualCanBus, private tx: number, private rx: number, private data: UdsData, private timer: Timer = realTimer) { this.label = `UDS-Steuergerät ${hex(rx, 3)}h`; }
  start() {
    if (this.link) return;
    this.link = new IsoTpLink(busPort(this.bus), { txId: this.tx, rxId: this.rx, timer: this.timer });
    this.link.onMessage = q => { this.link?.send(this.data.respond(q) ?? Uint8Array.of(0x7f, q[0], 0x11)).catch(() => {}); };
  }
  stop() { this.link?.close(); this.link = undefined; }
}

/** Virtuelles Fahrzeug zur Vorlage examples/fahrzeuge/virtuell.diag.json: Motor, Komfortsystem, Airbag */
export class VirtualCar implements VirtualEcu {
  readonly label = 'virtuelles Fahrzeug';
  readonly engine: ObdEcu;
  private all: VirtualEcu[];
  constructor(bus: VirtualCanBus, timer: Timer = realTimer) {
    this.engine = new ObdEcu(bus, timer);
    this.all = [this.engine,
      new UdsEcu(bus, 0x77a, 0x710, new UdsData({ 0xf187: 'MP 959 046', 0xf197: 'KOMFORT VIRTUELL' }, { 0x0600: [0x12, 0x08, 0x40] }, [['B1000', 0x11, 0x08]]), timer),
      new UdsEcu(bus, 0x77f, 0x715, new UdsData({ 0xf187: 'MP 959 015', 0xf197: 'AIRBAG VIRTUELL' }), timer)];
  }
  start() { for (const e of this.all) e.start(); }
  stop() { for (const e of this.all) e.stop(); }
}

export interface J1939Fault { spn: number; fmi: number; count: number }

/** DM1/DM2: zwei Byte Lampen, dann je Fehler vier Byte; kurze Botschaften auf 8 Byte gefüllt */
export function encodeFaults(faults: J1939Fault[], lamps = faults.length ? 0x04 : 0) {
  const list = faults.length ? faults : [{ spn: 0, fmi: 0, count: 0 }];
  const b = [lamps, 0xff, ...list.flatMap(f => [f.spn & 255, f.spn >> 8 & 255, f.spn >> 16 << 5 | f.fmi & 31, f.count & 127])];
  while (b.length < 8) b.push(0xff);
  return Uint8Array.from(b);
}

/** Anbaugerät am J1939/ISOBUS: beansprucht eine Adresse, meldet jede Sekunde DM1, nennt auf Anfrage seine Software */
export class J1939Device implements VirtualEcu {
  readonly label = 'J1939-Teilnehmer (Adresse 80h)';
  readonly node: J1939Node;
  /** Zwei Fehler: DM1 ist dann länger als 8 Byte und geht über das Transportprotokoll. SPN im herstellereigenen Bereich. */
  faults: J1939Fault[] = [{ spn: 520192, fmi: 3, count: 1 }, { spn: 520193, fmi: 4, count: 2 }];
  private h?: unknown;
  constructor(bus: VirtualCanBus, private timer: Timer = realTimer, name: Partial<DeviceName> = { identity: 1, function: 130, industryGroup: 2, arbitrary: true }, address = 0x80) {
    this.node = new J1939Node(busPort(bus), { name, address, timer });
    this.node.onRequest = pgn => pgn === PGN.dm1 ? encodeFaults(this.faults) : pgn === PGN.softwareId ? Uint8Array.of(1, ...new TextEncoder().encode('MatPerfekt virtuell*')) : undefined;
  }
  start() { if (this.h !== undefined) return; this.node.start(); this.cycle(); }
  stop() { this.timer.clear(this.h); this.h = undefined; this.node.stop(); }
  private cycle() {
    this.h = this.timer.set(() => {
      this.cycle();
      if (this.node.state === 'aktiv') this.node.send(PGN.dm1, encodeFaults(this.faults)).catch(() => {});
    }, 1000);
  }
}

export const ECU_KINDS = { obd: 'Virtuelles Fahrzeug', j1939: 'J1939-Teilnehmer' } as const;
export type EcuKind = keyof typeof ECU_KINDS;
export const createEcu = (art: EcuKind, bus: VirtualCanBus): VirtualEcu => art === 'obd' ? new VirtualCar(bus) : new J1939Device(bus);
