// Laufende CAN-Messung: bringt die Kanäle einer CAN-Messung (measurement.ts) in den CAN-Hub, startet und stoppt sie und
// hält Trace und DBCs. Die App (workspaces/can-app.ts) zeichnet nur; alles hier läuft auch im Test ohne Browser.
import type { CanAdapter, CanFrame } from '../hw/can';
import { hub as appHub, VirtualCanAdapter, VirtualCanBus, type CanHub } from '../hw/can-hub';
import type { Measurement, MeasurementChannel } from './measurement';
import { AggregatedTrace, RollingTrace, TraceDbc, traceFilter, type FramePredicate } from './trace';
import { CanopenNetwork } from './canopen/network';
import { createEcu, type EcuKind, type VirtualEcu } from './diag-virtual';
import { DiagTrace } from './diag-trace';
import { ObdDiag } from './obd';
import { IsobusNet } from './isobus';
import { SignalStore } from './signals';
import { TxList } from './txlist';
import { runs } from '../engine/runs';

export type ChannelState = 'verbunden' | 'nicht verbunden' | 'läuft';

export class CanSession {
  m?: Measurement;
  readonly trace = new AggregatedTrace();
  readonly dbc = new TraceDbc();
  /** Deutung höherer Protokolle (trace.protokoll) */
  readonly diag = new DiagTrace();
  /** Laufende virtuelle Steuergeräte, Schlüssel „art|bus“ */
  readonly ecus = new Map<string, VirtualEcu>();
  rolling: RollingTrace;
  running = false;
  /** Anzeige angehalten, die Messung läuft weiter */
  paused = false;
  /** Zeit der ersten Botschaft (relative Zeit im Trace) */
  start?: number;
  filter: FramePredicate = () => true;
  filterError?: string;
  /** Meldungen für das Protokoll der App */
  onLog?: (text: string, level?: 'info' | 'warn' | 'error') => void;
  /** Ansicht der App: Trace (CAN-Analyse) oder Netz (CANopen) */
  view: 'trace' | 'canopen' | 'obd' | 'isobus' | 'senden' | 'signale' = 'trace';
  /** CANopen-Netz der Messung (Abschnitt canopen) */
  readonly canopen: CanopenNetwork;
  /** Fahrzeugdiagnose der Messung (Abschnitt obd) */
  readonly obd: ObdDiag;
  /** Teilnahme am ISOBUS (Abschnitt isobus) */
  readonly isobus: IsobusNet;
  /** Verläufe der Signale (Abschnitt signale) */
  readonly signals: SignalStore;
  /** Sendeliste (Abschnitt sendeliste) */
  readonly tx: TxList;
  /** Name der Messung im Daten-Inspektor */
  title = 'CAN-Messung';
  private loadH?: ReturnType<typeof setInterval>;
  private buses = new Map<string, VirtualCanBus>();
  private off?: () => void;
  private listeners = new Set<() => void>();

  constructor(readonly hub: CanHub = appHub, private now: () => number = () => performance.now()) {
    this.rolling = new RollingTrace(hub.ring);
    this.canopen = new CanopenNetwork(this);
    this.canopen.onChange(() => this.changed());
    this.obd = new ObdDiag(this);
    this.obd.onChange(() => this.changed());
    this.isobus = new IsobusNet(this);
    this.isobus.onChange(() => this.changed());
    this.signals = new SignalStore(this.dbc, () => this.now() / 1000);
    this.tx = new TxList(this, () => this.now() / 1000);
    this.tx.onChange(() => this.changed());
  }

  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { this.listeners.forEach(l => l()); }

  /** Messung übernehmen: Puffergröße, DBCs (read liest Projektdateien), Filter; virtuelle Kanäle gleich anlegen */
  async apply(m: Measurement, read: (path: string) => Promise<string>) {
    this.m = m;
    if (this.hub.ring.capacity !== m.puffer) { this.hub.setCapacity(m.puffer); this.rolling = new RollingTrace(this.hub.ring); }
    this.dbc.clear();
    for (const c of m.kanaele) for (const path of c.dbc) {
      try { this.dbc.set(c.name, await read(path)); }
      catch (e) { this.onLog?.(`${c.name}: DBC ${path} nicht lesbar: ${(e as Error).message}`, 'warn'); }
    }
    for (const c of m.kanaele) if (c.adapter === 'virtuell') this.ensureVirtual(c);
    this.diag.setMode(m.trace.protokoll);
    if (this.running) this.syncEcus();
    this.setFilter();
    this.tx.apply(m);
    this.signals.configure(m, this.hub.ring, this.running);
    this.isobus.apply(m);
    await this.obd.apply(m, read);
    if (await this.canopen.apply(m, read) && this.running) this.canopen.start();
    this.changed();
  }

  /** Filter aus der Messung (nach Änderung von m.filter aufrufen) */
  setFilter() {
    const { test, error } = traceFilter(this.m?.filter ?? { text: '', kanal: '', richtung: 'alle' }, f => this.dbc.name(f));
    this.filter = test; this.filterError = error;
    this.rolling.setFilter(test);
    this.changed();
  }

  private ensureVirtual(c: MeasurementChannel) {
    const have = this.hub.channel(c.name);
    if (have?.adapter.kind === 'virtual' && have.adapter.open) return;
    const key = c.bus ?? 'virtuell';
    let bus = this.buses.get(key);
    if (!bus) this.buses.set(key, bus = new VirtualCanBus(this.now));
    this.hub.add(c.name, new VirtualCanAdapter(bus, `Virtueller Kanal (${key})`), this.opts(c));
  }

  /** Virtueller Bus eines Namens (für virtuelle Steuergeräte und Knoten in späteren Stufen) */
  virtualBus(name = 'virtuell') {
    let bus = this.buses.get(name);
    if (!bus) this.buses.set(name, bus = new VirtualCanBus(this.now));
    return bus;
  }

  /** Virtuelle Steuergeräte wie in der Messung: fehlende starten, entfernte stoppen, übrige laufen weiter */
  private syncEcus() {
    const want = new Map<string, () => VirtualEcu>();
    for (const g of this.m?.steuergeraete ?? []) {
      const c = this.m!.kanaele.find(k => k.name === g.kanal);
      if (c?.adapter !== 'virtuell') { this.onLog?.(`Virtuelles Steuergerät (${g.art}) läuft nur an einem virtuellen Kanal, nicht an „${g.kanal}“`, 'warn'); continue; }
      want.set(`${g.art}|${c.bus ?? 'virtuell'}`, () => createEcu(g.art as EcuKind, this.virtualBus(c.bus)));
    }
    for (const [k, e] of this.ecus) if (!want.has(k)) { e.stop(); this.ecus.delete(k); }
    for (const [k, make] of want) if (!this.ecus.has(k)) { const e = make(); this.ecus.set(k, e); e.start(); }
  }
  private stopEcus() { for (const e of this.ecus.values()) e.stop(); this.ecus.clear(); }

  private opts(c: MeasurementChannel) {
    return { bitrate: c.bitrate, dataBitrate: c.datenbitrate, listenOnly: c.nurMithoeren, txLocked: c.sendenGesperrt };
  }

  state(name: string): ChannelState {
    const ch = this.hub.channel(name);
    if (!ch?.adapter.open) return 'nicht verbunden';
    return this.running ? 'läuft' : 'verbunden';
  }

  /** Echten Adapter für einen Kanal verbinden; request öffnet die Auswahl des Browsers (aus einem Klick aufrufen) */
  async connect(name: string, request: () => Promise<CanAdapter>) {
    const c = this.need(name);
    const a = await request();
    await this.hub.channel(name)?.adapter.close().catch(() => {});
    a.onError = msg => { this.onLog?.(`${name}: ${msg}`, 'error'); this.changed(); };
    this.hub.add(name, a, this.opts(c));
    if (this.running) await this.hub.start(name, this.opts(c));
    this.onLog?.(`${name}: ${a.name} verbunden`);
    this.changed();
  }

  async disconnect(name: string) {
    await this.hub.channel(name)?.adapter.close().catch(() => {});
    this.hub.remove(name);
    this.changed();
  }

  private need(name: string) {
    const c = this.m?.kanaele.find(k => k.name === name);
    if (!c) throw new Error(`Kanal „${name}“ steht nicht in der Messung`);
    return c;
  }

  /** Start: alle verbundenen Kanäle mit ihren Einstellungen starten, Trace hört mit. Nicht verbundene meldet log. */
  async startMeasurement() {
    if (!this.m) throw new Error('Keine CAN-Messung offen');
    if (this.running) return;
    for (const c of this.m.kanaele) if (c.adapter === 'virtuell') this.ensureVirtual(c);
    const missing: string[] = [];
    for (const c of this.m.kanaele) {
      if (!this.hub.channel(c.name)?.adapter.open) { missing.push(c.name); continue; }
      try { await this.hub.start(c.name, this.opts(c)); }
      catch (e) { this.onLog?.(`${c.name}: ${(e as Error).message}`, 'error'); }
    }
    if (missing.length) this.onLog?.(`Nicht verbunden: ${missing.join(', ')} (Adapter verbinden)`, 'warn');
    this.signals.restart();
    this.signals.configure(this.m, this.hub.ring, false);
    this.signals.sampleLoad();
    this.loadH = setInterval(() => this.signals.sampleLoad(), 250);
    this.off = this.hub.subscribe(f => this.receive(f));
    this.running = true;
    this.canopen.start();
    this.syncEcus();
    this.changed();
  }

  /** Stopp: gewählte Signale kommen als Lauf in den Daten-Inspektor */
  stopMeasurement() {
    this.tx.stop();
    clearInterval(this.loadH);
    const signals = this.running ? this.signals.runSignals() : [];
    if (signals.length) runs.add(this.title, signals);
    this.canopen.stop();
    this.obd.disconnect();
    this.isobus.leave();
    this.stopEcus();
    this.off?.(); this.off = undefined;
    this.running = false;
    this.changed();
  }

  private receive(f: CanFrame) {
    if (!this.m?.kanaele.some(c => c.name === f.ch)) return;
    this.start ??= f.t;
    this.trace.add(f);
    this.diag.add(f);
    this.signals.frame(f);
    for (const v of this.canopen.signals(f)) this.signals.push(v.key, '', v.value);
  }

  /** Wert aus einem anderen Modus (OBD-2, ISOBUS) als Signal */
  onValue(key: string, unit: string, value: number) { if (this.running) this.signals.push(key, unit, value); }

  /** Trace und Puffer leeren */
  clear() { this.trace.clear(); this.diag.clear(); this.hub.ring.clear(); this.start = undefined; this.rolling.setFilter(this.filter); this.signals.restart(); if (this.m) this.signals.configure(this.m, this.hub.ring, false); this.changed(); }

  /** Botschaft senden (Senden-Zeile, Sendeliste); Kanal fehlt: der erste der Messung */
  async send(f: Omit<CanFrame, 't'>) {
    const ch = f.ch || this.m?.kanaele[0]?.name;
    await this.hub.send({ ...f, ch });
  }

  /** Messung schließen: Trace abmelden, virtuelle Kanäle der Messung entfernen (echte Adapter bleiben verbunden) */
  close() {
    this.stopMeasurement();
    this.canopen.close();
    for (const c of this.m?.kanaele ?? []) if (c.adapter === 'virtuell' && this.hub.channel(c.name)?.adapter.kind === 'virtual') this.hub.remove(c.name);
    this.m = undefined;
    this.changed();
  }
}

/** Die Messung der App (eine zur Zeit, wie das Gerät) */
export const canSession = new CanSession();
