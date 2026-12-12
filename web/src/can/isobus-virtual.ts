// Virtuelle Feldspritze am ISOBUS (docs/can-isobus.md): Adresse, DM1 jede Sekunde, Fehler lesen und löschen, Anmeldung an
// einem Task Controller mit eigener Gerätebeschreibung. Alle Werte sind ausgedacht.
import type { VirtualCanBus } from '../hw/can-hub';
import { encodeDdop, NULL_OBJECT, type DdopObject } from '../hw/diag/ddop';
import { encodeName, GLOBAL, J1939Node, nameBytes, PGN, type DeviceName, type J1939Message } from '../hw/diag/j1939';
import { busPort, realTimer, type Timer } from '../hw/diag/port';
import { CMD, encodeFaults, parseProcessData, processData, type J1939Fault } from './isobus';
import { packSections, sectionAt } from './isobus-sections';
import { COLOUR_OFF, COLOUR_ON, ID, sprayerMasks } from './isobus-virtual-mask';
import { vtBytes, vtText } from '../hw/diag/vt-pool';

const te = new TextEncoder();
const SPRAYER_NAME: Partial<DeviceName> = { identity: 1, function: 128, deviceClass: 6, industryGroup: 2, arbitrary: true };

const SECTIONS = 6, SECTION_MM = 4000;
/** Gerätebeschreibung: Gerät, Gestänge (Breite, Ausbringmenge, Abschnitte), Behälter. 1 l/ha = 100 mm³/m², bei Auflösung 0,01 Rohwert 10000 */
export const sprayerDdop = () => encodeDdop([
  { kind: 'DVC', id: 1, name: 'MatPerfekt Spritze', software: '1.0', nameBytes: nameBytes(encodeName(SPRAYER_NAME)), serial: 'V1', structure: te.encode('MPSPR01'), localization: Uint8Array.of(0x64, 0x65, 0, 0, 0, 0, 0xff) },
  { kind: 'DET', id: 2, type: 1, name: 'Spritze', element: 0, parent: 1, children: [] },
  { kind: 'DET', id: 3, type: 2, name: 'Gestänge', element: 1, parent: 2, children: [10, 11, 12, 15, 16, 17] },
  { kind: 'DET', id: 4, type: 3, name: 'Behälter', element: 2, parent: 2, children: [13, 14] },
  { kind: 'DPT', id: 10, ddi: 67, value: SECTIONS * SECTION_MM, name: 'Arbeitsbreite', presentation: 20 },
  { kind: 'DPD', id: 11, ddi: 1, properties: 3, trigger: 8, name: 'Sollmenge', presentation: 21 },
  { kind: 'DPD', id: 12, ddi: 2, properties: 1, trigger: 9, name: 'Istmenge', presentation: 21 },
  { kind: 'DPD', id: 13, ddi: 72, properties: 1, trigger: 1, name: 'Füllstand', presentation: 22 },
  { kind: 'DPT', id: 14, ddi: 73, value: 3_000_000, name: 'Größe', presentation: 22 },
  { kind: 'DPD', id: 15, ddi: 160, properties: 3, trigger: 8, name: 'Abschnittssteuerung', presentation: NULL_OBJECT },
  { kind: 'DPD', id: 16, ddi: 161, properties: 1, trigger: 8, name: 'Abschnitte Istwert', presentation: NULL_OBJECT },
  { kind: 'DPD', id: 17, ddi: 290, properties: 2, trigger: 8, name: 'Abschnitte Sollwert', presentation: NULL_OBJECT },
  // Abschnitte von links nach rechts; Lage x 1,5 m hinter dem Bezugspunkt
  { kind: 'DPT', id: 18, ddi: 134, value: -1500, name: 'Lage x', presentation: 20 },
  { kind: 'DPT', id: 19, ddi: 67, value: SECTION_MM, name: 'Breite', presentation: 20 },
  ...Array.from({ length: SECTIONS }, (_, i): DdopObject[] => [
    { kind: 'DET', id: 30 + i, type: 4, name: `Abschnitt ${i + 1}`, element: 3 + i, parent: 3, children: [18, 40 + i, 19] },
    { kind: 'DPT', id: 40 + i, ddi: 135, value: (i - (SECTIONS - 1) / 2) * SECTION_MM, name: 'Lage y', presentation: 20 },
  ]).flat(),
  { kind: 'DVP', id: 20, offset: 0, scale: 0.001, decimals: 1, unit: 'm' },
  { kind: 'DVP', id: 21, offset: 0, scale: 0.0001, decimals: 1, unit: 'l/ha' },
  { kind: 'DVP', id: 22, offset: 0, scale: 0.001, decimals: 0, unit: 'l' },
]);

export class VirtualSprayer {
  readonly label = 'virtuelle Feldspritze (Adresse 80h)';
  readonly node: J1939Node;
  /** Zwei Fehler: DM1 ist dann länger als 8 Byte und geht über das Transportprotokoll. SPN im herstellereigenen Bereich. */
  faults: J1939Fault[] = [{ spn: 520192, fmi: 3, count: 1 }, { spn: 520193, fmi: 4, count: 2 }];
  former: J1939Fault[] = [{ spn: 520194, fmi: 13, count: 5 }];
  /** Rohwerte der Prozessdaten, Schlüssel „Element|DDI“ */
  readonly values = new Map([['1|1', 2_000_000], ['1|2', 2_000_000], ['2|72', 1_800_000]]);
  /** Hauptschalter, Automatik (folgt dem Task Controller) und gewünschter Zustand der Abschnitte */
  master = true;
  auto = false;
  readonly wanted = Array.from({ length: SECTIONS }, () => true);
  /** Adresse des Task Controllers, bei dem sich das Gerät meldet */
  tc?: number;
  connected = false;
  private ticks = 0;
  private lastTc = 0;
  private h?: unknown;

  /** version: gemeldete TC-Version; pool: andere Gerätebeschreibung (Tests) */
  constructor(bus: VirtualCanBus, private timer: Timer = realTimer, private version = 3, private pool = sprayerDdop()) {
    this.node = new J1939Node(busPort(bus), { name: SPRAYER_NAME, address: 0x80, timer });
    this.node.onMessage = m => { if (m.data.length < 8) return; if (m.pgn === PGN.processData) this.process(m); else if (m.pgn === PGN.vtToEcu) this.terminal(m); };
    this.node.onRequest = pgn => {
      switch (pgn) {
        case PGN.dm1: return encodeFaults(this.faults);
        case PGN.dm2: return encodeFaults(this.former);
        case PGN.dm11: this.faults = []; return 'ok';
        case PGN.dm3: this.former = []; return 'ok';
        case PGN.softwareId: return Uint8Array.of(1, ...te.encode('MatPerfekt virtuell*'));
        case PGN.productId: return te.encode('SPR-1*MatPerfekt*Feldspritze 24 m*');
      }
      return undefined;
    };
  }
  start() { if (this.h !== undefined) return; this.node.start(); this.cycle(); }
  stop() { this.timer.clear(this.h); this.h = undefined; this.node.stop(); this.tc = undefined; this.connected = false; this.leaveVt(); }

  private cycle() {
    this.h = this.timer.set(() => {
      this.cycle();
      if (this.node.state !== 'aktiv') return;
      this.node.send(PGN.dm1, encodeFaults(this.faults)).catch(() => {});
      this.ticks++;
      if (this.tc !== undefined && this.ticks - this.lastTc > 6) { this.tc = undefined; this.connected = false; this.auto = false; }
      if (this.tc !== undefined && this.ticks % 2 === 0) this.task();
      if (this.vt !== undefined && this.ticks - this.lastVt > 3) this.leaveVt();
      if (this.vt !== undefined) { this.tell(0xff, 0, 3); this.refresh(); }
    }, 1000);
  }
  /** Messwert oder Sollwert, wie ihn das Gerät meldet */
  private value(key: string) {
    switch (key) {
      case '1|160': return Number(this.auto);
      case '1|161': return packSections(this.wanted.map(w => Number(w && this.master)));
      case '1|290': return packSections(this.wanted.map(Number));
      default: return this.values.get(key);
    }
  }
  /** Sollwert vom Task Controller; Fehlerbits der Bestätigung, 0: übernommen */
  private set(key: string, v: number) {
    if (key === '1|1') {
      if (v < 0 || v > 5_000_000) return 0x80;
      this.values.set('1|1', v); this.values.set('1|2', v);
    } else if (key === '1|160') {
      if (v !== 0 && v !== 1) return 0x80;
      this.auto = v === 1;
    } else if (key === '1|290') {
      // Von Hand gestellt folgt das Gestänge dem Task Controller nicht
      if (!this.auto) return 0x10;
      this.wanted.forEach((_, i) => { const s = sectionAt(v, i); if (s < 2) this.wanted[i] = s === 1; });
    } else return 0x10;
    this.refresh();
    return 0;
  }
  private task() { this.say(0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0); }
  private say(...b: number[]) { while (b.length < 8) b.push(0xff); this.node.send(PGN.processData, b, this.tc, 5).catch(() => {}); }

  private process(m: J1939Message) {
    const d = m.data, p = parseProcessData(d), key = `${p.element}|${p.ddi}`, size = this.pool.length + 1;
    if (d[0] === 0xfe && m.dest === GLOBAL) {
      this.lastTc = this.ticks;
      if (this.tc !== undefined) return;
      this.tc = m.source;
      this.node.send(PGN.workingSetMaster, [1, 255, 255, 255, 255, 255, 255, 255]).catch(() => {});
      this.task();
      this.say(0x00);
      return;
    }
    if (m.source !== this.tc || m.dest !== this.node.address) return;
    if (d[0] === 0x00) this.say(0x10, this.version, 0xff, 0x11, 0, 1, SECTIONS, 0);
    else if (d[0] === 0x10) this.say(0x01);
    else if (d[0] === 0x11) this.say(0x41, size & 255, size >> 8 & 255, size >> 16 & 255, 0);
    else if (d[0] === 0x51 && !d[1]) this.say(0x61, ...this.pool);
    else if (d[0] === 0x71 && !d[1]) this.say(0x81, 0xff);
    else if (d[0] === 0x91) this.connected = !d[1];
    else if (p.cmd === CMD.request && this.value(key) !== undefined) this.say(...processData(CMD.value, p.element, p.ddi, this.value(key)));
    else if (p.cmd === CMD.value || p.cmd === CMD.setAck) {
      const error = this.set(key, p.value);
      if (p.cmd === CMD.setAck) this.say(CMD.ack | (p.element & 15) << 4, p.element >> 4, p.ddi & 255, p.ddi >> 8, error, 0xf0 | CMD.setAck);
    }
  }

  // ---- Virtual Terminal ----

  /** Adresse des Terminals; masks: seine Masken (Tests dürfen andere setzen) */
  vt?: number;
  vtReady = false;
  masks = sprayerMasks(SECTIONS);
  mask: number = ID.overview;
  alarm = false;
  nozzle = 0; beep = 1; field = 'Schlag 1';
  /** Meldungen des Terminals, für Tests */
  readonly heard: number[][] = [];
  private lastVt = 0;
  private acknowledged = false;
  private sentVt = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();

  private leaveVt() { this.vt = undefined; this.vtReady = false; this.sentVt.clear(); this.mask = ID.overview; this.alarm = false; }
  /** Befehle nacheinander, lange gehen über das Transportprotokoll */
  private tell(...b: number[]) {
    const to = this.vt; while (b.length < 8) b.push(0xff);
    this.queue = this.queue.then(() => to === undefined ? undefined : this.node.send(PGN.ecuToVt, b, to, 5)).catch(() => {});
  }
  private terminal(m: J1939Message) {
    const d = m.data, size = this.masks.length, label = [...'MPSPR1 '].map(c => c.charCodeAt(0));
    if (d[0] === 0xfe && m.dest === GLOBAL) {
      this.lastVt = this.ticks;
      if (this.vt !== undefined) return;
      this.leaveVt(); this.vt = m.source;
      this.node.send(PGN.workingSetMaster, [1, 255, 255, 255, 255, 255, 255, 255]).catch(() => {});
      this.tell(0xff, 1, 3);
      this.tell(0xc0, 0xff, size & 255, size >> 8 & 255, size >> 16 & 255, 0);
      return;
    }
    if (m.source !== this.vt || m.dest !== this.node.address) return;
    switch (d[0]) {
      case 0xc0: if (!d[2]) this.tell(0xc2); return;
      case 0xc2: this.tell(0xc3); return;
      case 0xc3: this.tell(0xc7); return;
      case 0xc7: this.tell(0xdf); return;
      case 0xe0: {
        const known = Array.from({ length: d[1] }, (_, i) => String.fromCharCode(...d.subarray(2 + 7 * i, 9 + 7 * i))).includes(String.fromCharCode(...label));
        if (known) this.tell(0xd1, ...label); else this.upload();
        return;
      }
      case 0xd1: if (d[5]) this.upload(); else this.ready(); return;
      case 0x12: if (!d[1] && !this.vtReady) { this.tell(0xd0, ...label); this.ready(); } return;
    }
    if (d[0] <= 8) { this.heard.push([...d]); this.operated(d); }
  }
  private upload() { this.tell(0x11, ...this.masks); this.tell(0x12); }
  private ready() { this.vtReady = true; this.refresh(); }

  /** Bedienung am Terminal */
  private operated(d: Uint8Array) {
    const id = d[0] <= 1 ? d[2] | d[3] << 8 : d[1] | d[2] << 8;
    if (d[0] <= 1 && d[1] === 1) {
      const step = (v: number) => this.set('1|1', Math.max(0, Math.min(5_000_000, this.values.get('1|1')! + v)));
      if (id === ID.keyMaster) this.master = !this.master;
      else if (id === ID.keyMore) step(100_000); else if (id === ID.keyLess) step(-100_000);
      else if (id === ID.keySections) this.mask = ID.sections; else if (id === ID.keyBack) this.mask = ID.overview;
      else if (id === ID.keyTest) this.alarm = true;
      else if (id === ID.keyAck) { this.alarm = false; this.acknowledged = true; }
      // Wer am Gerät selbst schaltet, nimmt es aus der Automatik
      else if (id >= ID.button && id < ID.button + SECTIONS) { this.auto = false; this.wanted[id - ID.button] = !this.wanted[id - ID.button]; }
    } else if (d[0] === 5) {
      const v = (d[4] | d[5] << 8 | d[6] << 16 | d[7] << 24) >>> 0;
      if (id === ID.rate) this.set('1|1', v); else if (id === ID.nozzle) this.nozzle = v; else if (id === ID.beep) this.beep = v;
    } else if (d[0] === 8 && id === ID.field) this.field = vtText(d.subarray(4, 4 + d[3])).trim();
    this.refresh();
  }
  /** Alles ans Terminal schicken, was sich geändert hat */
  private refresh() {
    if (!this.vtReady) return;
    const litres = Math.round(this.values.get('2|72')! / 1000);
    if (litres >= 150) this.acknowledged = false; else if (!this.acknowledged) this.alarm = true;
    const send = (key: string, b: number[]) => { const v = b.join(); if (this.sentVt.get(key) !== v) { this.sentVt.set(key, v); this.tell(...b); } };
    const number = (id: number, v: number) => send(`n${id}`, [0xa8, id & 255, id >> 8, 0xff, v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24]);
    const rate = this.values.get('1|2')!, on = this.wanted.map(w => w && this.master);
    number(ID.rate, this.values.get('1|1')!); number(ID.actual, on.some(Boolean) ? rate : 0); number(ID.dial, on.some(Boolean) ? Math.round(rate / 10_000) : 0);
    number(ID.level, litres); number(ID.master, Number(this.master)); number(ID.auto, Number(this.auto)); number(ID.nozzle, this.nozzle); number(ID.beep, this.beep);
    const text = vtBytes(this.field.padEnd(16)) ?? new Uint8Array(16);
    send('field', [0xb3, ID.field & 255, ID.field >> 8, text.length, 0, ...text]);
    on.forEach((x, i) => send(`l${i}`, [0xac, (ID.light + i) & 255, (ID.light + i) >> 8, 2, x ? COLOUR_ON : COLOUR_OFF, 0xff, 0xff]));
    send('hint', [0xa0, ID.hint & 255, ID.hint >> 8, Number(!this.master)]);
    const mask = this.alarm ? ID.alarm : this.mask;
    send('mask', [0xad, 0, 0, mask & 255, mask >> 8]);
  }
}
