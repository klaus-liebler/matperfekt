// CAN in C#-Skripten, Seite der App (docs/can-skripte.md). Das Skript läuft in einem Worker und kann dort nicht auf
// Botschaften warten. Es schickt Aufträge (ops), hier werden sie an Messung, CANopen, OBD-2 und ISOBUS ausgeführt, und
// Antworten, Botschaften und Takte gehen gebündelt zurück (Api/CanLink.cs). Höchstens ein Bündel ist unterwegs.
import { FD_LENGTHS, type CanFrame } from '../hw/can';
import { matches, type CanFilter } from '../hw/can-hub';
import { startTicker, type StopTicker } from '../engine/ticker';
import { ascText } from './asc';
import { parseEds, valueText, type ObjectDictionary } from './canopen/eds';
import { fcuDictionary } from './canopen/fcu';
import { CanopenMaster, hubPort } from './canopen/master';
import { decodeValue, NMT_LABEL, parseEmcy, stateName, type NmtCommand } from './canopen/protocol';
import { hexBytes, hex } from './diag-services';
import { DDIS, display, nameText } from './isobus';
import { DDI_AUTO, SECTION_STATES } from './isobus-sections';
import { caption, controls, enteredNumber, isEnabled, numberOf, T } from '../hw/diag/vt-pool';
import type { CanSession } from './session';
import { candumpText } from './trace';

/** Auftrag des Skripts; mit id kommt eine Antwort oder es ist ein Abo */
export interface ScriptOp { op: string; id?: number; [key: string]: unknown }
/** [Zeit, Kennung, Merker, Kanal, Daten als Hex]; Merker: 1 erweitert, 2 RTR, 4 gesendet, 8 FD, 16 BRS, 32 Fehler */
export type WireFrame = [number, number, number, string, string];
export interface CanState { open: boolean; running: boolean; channels: { name: string; bitrate: number; dataBitrate: number; listenOnly: boolean; txLocked: boolean; connected: boolean; dbc?: string[] }[] }

export interface ScriptLinkHost {
  /** Bündel an das Skript; danach answered() aufrufen. false: gerade nicht möglich */
  post(json: string): boolean;
  /** Rückfrage vor jeder Änderung an einem Gerät */
  confirm(q: { title: string; message: string; confirm: string }): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  onLog?(text: string, level?: 'info' | 'warn' | 'error'): void;
  /** Das Skript hat nichts mehr zu tun oder wurde beendet */
  onChange?(): void;
}

/** So viele Botschaften warten höchstens auf das Skript */
const MAX_WAITING = 20_000;
const bytes = (h: unknown) => Uint8Array.from(String(h ?? '').match(/../g) ?? [], x => parseInt(x, 16));
const plain = (d: ArrayLike<number>) => Array.from(d, b => hex(b)).join('');
export const toWire = (f: CanFrame): WireFrame => [f.t, f.id, (f.ext ? 1 : 0) | (f.rtr ? 2 : 0) | (f.tx ? 4 : 0) | (f.fd ? 8 : 0) | (f.brs ? 16 : 0) | (f.err ? 32 : 0), f.ch ?? '', plain(f.data)];
const value = (v: number | bigint | string | Uint8Array) => typeof v === 'bigint' ? Number(v) : v instanceof Uint8Array ? null : v;

type Event = { id: number; ok?: unknown } | { id: number; error: string; stopped?: boolean };

const CONTROL_KINDS: Record<number, string> = { [T.key]: 'Taste', [T.button]: 'Knopf', [T.inputNumber]: 'Zahl', [T.inputString]: 'Text', [T.inputBoolean]: 'Schalter', [T.inputList]: 'Liste' };

export class ScriptLink {
  private filters: CanFilter[] = [];
  private timers = new Map<number, { ms: number; due: number; once: boolean }>();
  private asks = new Set<number>();
  private watches = new Map<number, () => void>();
  private masters = new Map<string, CanopenMaster>();
  /** SDO-Schreiben: Rückfrage je Kanal, Knoten und Objekt nur einmal, bis das Skript zu Ende ist (Klaus, 12.12.2026) */
  private approved = new Map<string, Promise<void>>();
  private events: Event[] = [];
  private frames: WireFrame[] = [];
  private lost = 0;
  private inFlight = false;
  private scheduled = false;
  private stopTicker?: StopTicker;
  private off: () => void;
  private offSession: () => void;
  private wasRunning: boolean;
  private lastM: CanSession['m'];
  private lastState: string;
  private stateDue = false;
  private closed = false;
  private sending: Promise<unknown> = Promise.resolve();

  constructor(readonly s: CanSession, private host: ScriptLinkHost, private now: () => number = () => performance.now()) {
    this.wasRunning = s.running;
    this.lastM = s.m;
    this.lastState = JSON.stringify(this.state());
    this.off = s.hub.subscribe(f => this.receive(f));
    this.offSession = s.onChange(() => this.sessionChanged());
  }

  /** Läuft noch etwas: Abo, Takt oder ein Auftrag ohne Antwort */
  get active() { return !this.closed && (this.filters.length > 0 || this.timers.size > 0 || this.asks.size > 0 || this.watches.size > 0 || this.events.length > 0 || this.inFlight); }

  state(withDbc = false): CanState {
    const s = this.s;
    return { open: !!s.m, running: s.running, channels: (s.m?.kanaele ?? []).map(c => ({ name: c.name, bitrate: c.bitrate, dataBitrate: c.datenbitrate, listenOnly: c.nurMithoeren, txLocked: c.sendenGesperrt, connected: !!s.hub.channel(c.name)?.adapter.open, ...(withDbc && { dbc: s.dbc.texts(c.name) }) })) };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clear();
    this.asks.clear(); this.events = []; this.frames = [];
    this.off(); this.offSession();
  }
  private clear() {
    this.filters = []; this.timers.clear(); this.tick();
    for (const f of this.watches.values()) f();
    this.watches.clear();
    for (const m of this.masters.values()) m.dispose();
    this.masters.clear();
    this.approved.clear();
  }

  /** Die Messung steht: Abos und Takte enden, offene Aufträge scheitern mit „Messung gestoppt“ */
  private sessionChanged() {
    const running = this.s.running, was = this.wasRunning;
    if (running === was && this.s.m === this.lastM) return;
    this.wasRunning = running; this.lastM = this.s.m;
    // Das Skript prüft vor dem Senden selbst, ob der Kanal senden darf
    this.stateDue = true; this.schedule();
    if (running || !was) return;
    const had = this.active;
    this.clear();
    for (const id of this.asks) if (id !== this.stopping) this.events.push({ id, error: 'Messung gestoppt', stopped: true });
    const own = this.stopping; this.asks.clear(); if (own) this.asks.add(own);
    this.schedule();
    if (had) this.host.onChange?.();
  }
  private stopping = 0;

  // ---- Zum Skript ----

  private receive(f: CanFrame) {
    if (this.closed || f.tx || f.err || !this.filters.some(x => matches(f, x))) return;
    if (this.frames.length >= MAX_WAITING) { this.lost++; return; }
    this.frames.push(toWire(f));
    this.schedule();
  }
  private event(id: number, ok: unknown) { if (this.watches.has(id)) { this.events.push({ id, ok }); this.schedule(); } }

  private schedule() {
    if (this.scheduled || this.closed) return;
    this.scheduled = true;
    queueMicrotask(() => { this.scheduled = false; this.flush(); });
  }
  private flush() {
    if (this.closed || this.inFlight || !(this.events.length || this.frames.length || this.stateDue)) return;
    const st = this.state(), text = JSON.stringify(st);
    if (!this.events.length && !this.frames.length && text === this.lastState) { this.stateDue = false; return; }
    const msg: Record<string, unknown> = { events: this.events, frames: this.frames };
    if (text !== this.lastState) msg.state = st;
    if (!this.host.post(JSON.stringify(msg))) { setTimeout(() => this.schedule(), 20); return; }
    this.lastState = text; this.stateDue = false;
    this.inFlight = true; this.events = []; this.frames = [];
    if (this.lost) { this.host.onLog?.(`Das Skript kommt nicht nach: ${this.lost} Botschaften übersprungen`, 'warn'); this.lost = 0; }
  }
  /** Das Skript hat das letzte Bündel verarbeitet */
  answered() {
    this.inFlight = false;
    this.flush();
    if (!this.active) { this.approved.clear(); this.host.onChange?.(); }
  }

  private tick() {
    if (!this.timers.size) { this.stopTicker?.(); this.stopTicker = undefined; return; }
    this.stopTicker ??= startTicker(() => this.due(), 5);
  }
  private due() {
    const now = this.now();
    for (const [id, t] of this.timers) {
      if (now < t.due - 0.5) continue;
      if (t.once) { this.timers.delete(id); this.answer(id, null); continue; }
      // Verpasste Takte fallen aus, statt sich zu stauen
      t.due = Math.max(t.due + t.ms, now);
      if (!this.events.some(e => e.id === id)) this.events.push({ id, ok: null });
    }
    this.tick(); this.schedule();
  }

  private answer(id: number, ok: unknown) { if (this.asks.delete(id)) { this.events.push({ id, ok: ok ?? null }); this.schedule(); } }
  private fail(id: number, e: unknown) { if (this.asks.delete(id)) { this.events.push({ id, error: (e as Error).message }); this.schedule(); } }

  // ---- Vom Skript ----

  handle(ops: ScriptOp[]) {
    if (this.closed) return;
    for (const o of ops) {
      const id = o.id ?? 0;
      switch (o.op) {
        case 'filter': this.filters = o.list as CanFilter[]; break;
        case 'every': this.timers.set(id, { ms: o.ms as number, due: this.now() + (o.ms as number), once: false }); this.tick(); break;
        case 'wait': this.asks.add(id); this.timers.set(id, { ms: o.ms as number, due: this.now() + (o.ms as number), once: true }); this.tick(); break;
        case 'off': this.timers.delete(id); this.watches.get(id)?.(); this.watches.delete(id); this.tick(); break;
        // Nacheinander, damit die Reihenfolge auf dem Bus die des Skripts ist
        case 'send': { const f = o.frame as [number, number, string, string]; this.sending = this.sending.then(() => this.send(f)).catch(e => this.host.onLog?.(`Senden: ${(e as Error).message}`, 'error')); break; }
        case 'co-on': case 'iso-on':
          try { this.watches.set(id, o.op === 'co-on' ? this.watchCanopen(id, o) : this.watchIsobus(id)); }
          catch (e) { this.events.push({ id, error: (e as Error).message }); this.schedule(); }
          break;
        default:
          this.asks.add(id);
          if (o.op === 'stop') this.stopping = id;
          // Nach den Botschaften, die das Skript vorher gesendet hat
          this.sending.then(() => this.run(o)).then(v => this.answer(id, v), e => this.fail(id, e)).finally(() => { if (this.stopping === id) this.stopping = 0; });
      }
    }
    this.host.onChange?.();
  }

  private async send([id, flags, ch, data]: [number, number, string, string]) {
    this.need();
    const d = bytes(data), fd = !!(flags & 8) || d.length > 8;
    if (fd && !FD_LENGTHS.includes(d.length)) throw new Error(`${d.length} Byte gibt es bei CAN FD nicht`);
    await this.s.send({ id, ext: !!(flags & 1), data: d, ch, ...(flags & 2 && { rtr: true }), ...(fd && { fd: true }), ...(flags & 16 && { brs: true }) });
  }
  private need() { if (!this.s.running) throw new Error('Erst die Messung starten (CAN ▸ Start oder await Can.Start())'); }
  private real(ch: string) { return this.s.m?.kanaele.find(c => c.name === ch)?.adapter !== 'virtuell'; }
  private async ask(title: string, message: string, confirm: string) {
    if (!(await this.host.confirm({ title, message: `${message} (aus dem Skript)`, confirm }))) throw new Error(`${title.replace(/\?$/, '')}: abgelehnt, nichts gesendet`);
    this.need();
  }
  /** Wie ask, aber eine Zustimmung gilt für key bis zum Ende des Skripts. Eine Ablehnung merkt sich nichts */
  private askOnce(key: string, title: string, message: string, confirm: string) {
    let p = this.approved.get(key);
    if (!p) {
      const mine = p = this.ask(title, message, confirm);
      this.approved.set(key, mine);
      mine.catch(() => { if (this.approved.get(key) === mine) this.approved.delete(key); });
    }
    return p;
  }
  private allow(o: ScriptOp) { if (!o.allowWrite) throw new Error('Änderungen am Gerät brauchen allowWrite: true beim Verbinden'); }
  private same(wanted: unknown, channel: string, mode: string) {
    if (wanted && wanted !== channel) throw new Error(`${mode} arbeitet in dieser Messung an ${channel} (in der Ansicht ${mode} wählbar), nicht an ${String(wanted)}`);
  }

  private async run(o: ScriptOp): Promise<unknown> {
    const s = this.s, n = (k: string) => o[k] as number, t = (k: string) => String(o[k] ?? '');
    switch (o.op) {
      case 'start': await s.startMeasurement(); return null;
      case 'stop': s.stopMeasurement(); return null;
      case 'trace': return this.trace().map(toWire);
      case 'clear': s.clear(); return null;
      case 'save-trace': {
        const names = s.m?.kanaele.map(c => c.name) ?? [], own = new Set(names), file = t('file');
        if (!/\.(asc|log)$/i.test(file) || /(^|[\\/])\.\.([\\/]|$)/.test(file)) throw new Error('Can.SaveTrace: Dateiname mit .asc oder .log, im Projektordner');
        if (!s.hub.ring.size) throw new Error('Can.SaveTrace: Der Mitschnitt ist leer');
        await this.host.write(file, /\.asc$/i.test(file) ? ascText(this.trace(), names) : candumpText(s.hub.ring, f => own.has(f.ch ?? '')));
        return null;
      }
      case 'signal': return this.signal(t('name'));
      case 'eds': return this.edsList(await this.eds(t('file'), 1));
      case 'co-load': { const m = this.master(t('ch')), od = await this.eds(t('file'), n('node')); m.assign(n('node'), od); return null; }
      // Schreiben wie in der Ansicht CANopen: jedes Mal mit Rückfrage und im Protokoll
      case 'co-nmt': {
        this.allow(o); this.need();
        const m = this.master(t('ch')), text = `NMT ${NMT_LABEL[t('cmd') as NmtCommand]} an ${n('node') ? `Knoten ${n('node')}` : 'alle Knoten'} auf ${t('ch')}`;
        await this.ask('NMT senden?', `${text}.`, 'Senden');
        await m.nmt(t('cmd') as NmtCommand, n('node'));
        this.host.onLog?.(`CANopen: ${text}`); return null;
      }
      case 'co-sync': {
        this.allow(o); this.need();
        const m = this.master(t('ch'));
        await this.ask('SYNC senden?', `Eine SYNC (080h) auf ${t('ch')}; Knoten übernehmen damit Sollwerte.`, 'Senden');
        await m.sync(); return null;
      }
      case 'co-nodes': return this.master(t('ch')).list().map(x => ({ id: x.id, state: x.state, period: x.periodMs, bootups: x.bootups }));
      case 'co-read': {
        this.need();
        const m = this.master(t('ch')), b = await m.read(n('node'), n('index'), n('sub')), v = m.nodes.get(n('node'))?.od?.objects.get(n('index'))?.subs.get(n('sub'));
        if (v) v.value = b;
        const x = v ? decodeValue(v.type, b) : b;
        return { data: plain(b), value: value(x), text: v ? valueText(v) : hexBytes(b) };
      }
      case 'co-write': {
        this.allow(o); this.need();
        const m = this.master(t('ch')), v = m.nodes.get(n('node'))?.od?.objects.get(n('index')), name = v ? ` ${v.name}` : '';
        const text = `${hex(n('index'), 4)}h:${hex(n('sub'))}h${name} = ${o.data !== undefined ? hexBytes(bytes(o.data)) : String(o.value)} an Knoten ${n('node')} auf ${t('ch')}`;
        await this.askOnce(`${t('ch')}|${n('node')}|${n('index')}|${n('sub')}`, 'Per SDO schreiben?', `${text}. Das Skript darf dieses Objekt danach bis zu seinem Ende ohne weitere Rückfrage schreiben, auch mit anderen Werten.`, 'Schreiben');
        this.need();
        await m.write(n('node'), n('index'), n('sub'), o.data !== undefined ? bytes(o.data) : o.value as number | string);
        this.host.onLog?.(`CANopen: ${text} geschrieben`); return null;
      }
      case 'obd-connect': {
        this.same(o.ch, s.obd.channel, 'OBD-2');
        await s.obd.connect();
        return s.obd.ecus.map(e => ({ rx: e.rx, name: e.name, vin: e.vin, calibration: e.calibration, pids: e.pids }));
      }
      case 'obd-dtcs': await s.obd.readDtcs(); return s.obd.ecus.flatMap(e => (e.dtcs ?? []).map(d => ({ rx: e.rx, code: d.code, text: d.text, kind: d.art })));
      case 'obd-freeze': await s.obd.readFreeze(); return s.obd.ecus.flatMap(e => e.freeze ? [{ rx: e.rx, ...e.freeze }] : []);
      case 'obd-monitors': await s.obd.readMonitors(); return s.obd.ecus.flatMap(e => (e.monitors ?? []).map(m => ({ rx: e.rx, ...m })));
      case 'obd-clear': {
        this.allow(o); this.need();
        await this.ask('Fehlerspeicher löschen?', `Dienst 04 an ${s.obd.ecus.map(e => `${hex(e.rx, 3)}h`).join(', ')} auf ${s.obd.channel}. Gespeicherte Fehler, Momentaufnahmen und Prüfbereitschaft gehen verloren. Nur bei stehendem Fahrzeug und ausgeschaltetem Motor.`, 'Löschen');
        await s.obd.clearDtcs(); return null;
      }
      case 'obd-read': { const v = await s.obd.readPid(typeof o.pid === 'number' ? o.pid : t('pid')); return { ...v, t: s.signals.time() }; }
      case 'uds-read': this.same(o.ch, s.obd.channel, 'OBD-2'); return plain(await s.obd.readDid(n('tx'), n('rx'), n('did')));
      case 'uds-dtcs': this.same(o.ch, s.obd.channel, 'OBD-2'); return (await s.obd.readEcuDtcs(n('tx'), n('rx'))).map(d => ({ rx: n('rx'), code: d.code, text: d.text, kind: d.art }));
      case 'uds-write': {
        this.allow(o); this.same(o.ch, s.obd.channel, 'OBD-2');
        const c = await s.obd.prepareDid(n('tx'), n('rx'), n('did'), bytes(o.data));
        await this.ask('Wert ins Steuergerät schreiben?', `Dienst 2E, Kennung ${hex(c.did, 4)}, an ${c.name} (${hex(c.tx, 3)}h) auf ${s.obd.channel}. Alt: ${hexBytes(c.alt)}, neu: ${hexBytes(c.neu)}. Nur bei stehendem Fahrzeug.`, 'Schreiben');
        await s.obd.writeDid(c); return null;
      }
      case 'iso-join': {
        const ib = s.isobus;
        this.same(o.ch, ib.channel, 'ISOBUS'); this.need();
        if (!ib.node) {
          if (this.real(ib.channel)) await this.ask('Am Bus teilnehmen?', `MatPerfekt beansprucht eine Adresse an ${ib.channel} und sendet Anfragen. Nur bei stehender Maschine.`, 'Teilnehmen');
          if (!ib.node) ib.join();
        }
        await this.until(() => ib.node?.state === 'aktiv', 5000, 'ISOBUS: keine Adresse bekommen');
        // Antworten der Teilnehmer auf die Anfrage nach ihrem Namen abwarten
        await this.sleep(500);
        return ib.node!.address;
      }
      case 'iso-members': return [...s.isobus.members.values()].map(m => ({ address: m.address, text: nameText(m.name), manufacturer: m.name.manufacturer, identity: m.name.identity, function: m.name.function, group: m.name.industryGroup, software: m.software, product: m.product, self: m.self }));
      case 'iso-faults': { await s.isobus.readFaults(n('address')); const m = s.isobus.members.get(n('address')); return { active: m?.active ?? [], former: m?.former ?? [] }; }
      case 'iso-clear': {
        this.allow(o);
        const which = o.active ? 'aktive' as const : 'frühere' as const, m = s.isobus.members.get(n('address'));
        if (!m) throw new Error(`Teilnehmer ${hex(n('address'))}h gibt es nicht`);
        await this.ask(`${o.active ? 'Aktive' : 'Frühere'} Fehler löschen?`, `Anfrage ${o.active ? 'DM11' : 'DM3'} an ${hex(m.address)}h (${nameText(m.name)}) auf ${s.isobus.channel}.`, 'Löschen');
        await s.isobus.clearFaults(m.address, which); return null;
      }
      case 'iso-tc': {
        if (!s.isobus.tcOn && this.real(s.isobus.channel)) await this.ask('Task Controller starten?', `MatPerfekt meldet sich an ${s.isobus.channel} als Task Controller; Anbaugeräte laden ihre Beschreibung hoch. Es darf nur einen geben.`, 'Starten');
        await s.isobus.startTc(); return null;
      }
      case 'iso-vt': {
        if (!s.isobus.vt && this.real(s.isobus.channel)) await this.ask('Virtual Terminal starten?', `MatPerfekt meldet sich an ${s.isobus.channel} als Virtual Terminal; die Geräte laden ihre Bedienmasken hoch. Es darf nur eines geben.`, 'Starten');
        await s.isobus.startVt(); return null;
      }
      case 'iso-screens': return [...s.isobus.vt?.sets.values() ?? []].filter(w => w.state === 'aktiv').map(w => {
        const p = w.objects, mask = s.isobus.vt!.maskOf(w);
        return { address: w.address, mask, alarm: p.get(mask)!.type === T.alarmMask, text: caption(p, p.get(mask)!), controls: controls(p, mask).map(c => ({ id: c.id, kind: CONTROL_KINDS[c.type], text: caption(p, c), enabled: isEnabled(c),
          value: c.type === T.inputNumber ? (numberOf(p, c) + c.f.offset) * c.f.scale : c.type === T.inputBoolean || c.type === T.inputList ? numberOf(p, c) : null })) };
      });
      case 'iso-vt-do': {
        this.allow(o);
        const vt = s.isobus.vt, a = n('address'), id = n('object'), w = vt?.sets.get(a), c = w && controls(w.objects, vt!.maskOf(w)).find(x => x.id === id);
        if (!vt || w?.state !== 'aktiv') throw new Error(`Gerät ${hex(a)}h ist nicht am Virtual Terminal angemeldet`);
        if (!c) throw new Error(`Objekt ${id} ist auf der Maske von ${hex(a)}h nicht zu bedienen`);
        const press = c.type === T.key || c.type === T.button, name = `${CONTROL_KINDS[c.type]} ${id}${press && caption(w.objects, c) ? ` „${caption(w.objects, c)}“` : ''}`;
        if (press !== (o.value === undefined && o.text === undefined)) throw new Error(`${name}: ${press ? 'drücken, nicht einstellen' : 'einstellen, nicht drücken'}`);
        const raw = o.value === undefined ? 0 : c.type === T.inputNumber ? enteredNumber(c, n('value')) : n('value');
        await this.askOnce(`vt|${w.name}|${id}`, press ? 'Taste am Terminal drücken?' : 'Eingabe ans Gerät schicken?', `${name}${press ? '' : ` auf ${o.text !== undefined ? `„${String(o.text)}“` : String(o.value).replace('.', ',')}`} an ${hex(a)}h auf ${s.isobus.channel}. Das Gerät kann sich bewegen oder Stoffe ausbringen. Gilt für dieses Bedienelement bis zum Ende des Skripts.`, press ? 'Drücken' : 'Senden');
        if (s.isobus.vt !== vt || vt.sets.get(a) !== w) throw new Error('Das Gerät hat sich inzwischen neu angemeldet, nichts gesendet');
        if (press) await vt.click(a, id); else if (o.text !== undefined) await vt.enterText(a, id, String(o.text)); else await vt.enterNumber(a, id, raw);
        return null;
      }
      case 'iso-devices': return [...s.isobus.clients.values()].filter(c => c.state === 'aktiv' && c.ddop).map(c => ({ address: c.address, name: c.ddop!.device!.name, booms: s.isobus.booms(c.address).map(b => ({ element: b.element, name: b.name, auto: !!b.auto, sections: b.sections.map(x => ({ nr: x.nr, name: x.name, width: (x.width ?? 0) / 1000, state: x.state === undefined ? 'unbekannt' : SECTION_STATES[x.state] })) })),
        values: c.ddop!.elements.flatMap(e => c.ddop!.values(e).map(v => {
          const raw = v.kind === 'DPT' ? v.value : c.values.get(`${e.element}|${v.ddi}`), d = display(c.ddop!, v, raw ?? 0);
          return { element: e.element, part: e.name, ddi: v.ddi, name: v.name || DDIS.get(v.ddi)?.name || `DDI ${v.ddi}`, unit: d.unit, value: raw === undefined ? null : d.value, settable: v.kind === 'DPD' && !!(v.properties & 2) };
        })) }));
      case 'iso-set': {
        this.allow(o);
        const v = s.isobus.prepareValue(n('address'), n('element'), n('ddi'), n('value'));
        await this.ask('Sollwert senden?', `${v.text} an ${hex(v.address)}h, Element ${v.element}, DDI ${v.ddi}, auf ${s.isobus.channel}. Das Gerät kann sich bewegen oder Stoffe ausbringen.`, 'Senden');
        await s.isobus.writeValue(v); return null;
      }
      case 'iso-auto': {
        this.allow(o);
        const v = s.isobus.prepareValue(n('address'), n('element'), DDI_AUTO, o.on ? 1 : 0);
        await this.ask(o.on ? 'Abschnitte auf Automatik?' : 'Abschnitte auf Hand?', `${v.text} an ${hex(v.address)}h, Element ${v.element}, auf ${s.isobus.channel}.${o.on ? ' Das Gerät folgt dann MatPerfekt; seine Abschnitte können sich öffnen und Stoffe ausbringen.' : ''}`, o.on ? 'Automatik' : 'Hand');
        await s.isobus.writeValue(v); return null;
      }
      case 'iso-sections': {
        this.allow(o);
        const v = s.isobus.prepareSections(n('address'), n('element'), o.nrs as number[], !!o.on);
        await this.ask(`Abschnitte ${v.on ? 'ein' : 'aus'}schalten?`, `${v.text} an ${hex(v.address)}h, Element ${v.element}, auf ${s.isobus.channel}.${v.on ? ' Das Gerät kann Stoffe ausbringen.' : ''}`, v.on ? 'Einschalten' : 'Ausschalten');
        await s.isobus.writeSections(v); return null;
      }
      default: throw new Error(`Unbekannter CAN-Auftrag ${o.op}`);
    }
  }

  private trace() {
    const r = this.s.hub.ring, own = new Set(this.s.m?.kanaele.map(c => c.name)), out: CanFrame[] = [];
    for (let k = 0; k < r.size; k++) { const f = r.get(k); if (own.has(f.ch ?? '')) out.push(f); }
    return out;
  }

  /** Letzter Wert: gewähltes Signal, sonst aus der letzten Botschaft im Puffer; Name mit oder ohne Kanal */
  private signal(name: string) {
    const all = this.s.signals.available().map(i => i.key), hits = all.filter(k => k === name || k.slice(k.indexOf('/') + 1) === name);
    if (!hits.length) throw new Error(`Signal „${name}“ gibt es nicht (Beispiel: ${all.slice(0, 3).join(', ') || 'noch keins'})`);
    if (hits.length > 1) throw new Error(`Signal „${name}“ ist nicht eindeutig: ${hits.join(', ')}`);
    return this.s.signals.lastValue(hits[0], this.s.hub.ring) ?? null;
  }

  private until(ok: () => boolean, ms: number, error: string) {
    return new Promise<void>((resolve, reject) => {
      const end = this.now() + ms, look = () => { if (ok()) resolve(); else if (!this.s.running || this.closed) reject(new Error('Messung gestoppt')); else if (this.now() > end) reject(new Error(error)); else setTimeout(look, 20); };
      look();
    });
  }
  private sleep(ms: number) { return new Promise<void>(r => setTimeout(r, ms)); }

  // ---- CANopen ----

  /** Der Master der Messung, wenn er an diesem Kanal arbeitet, sonst ein eigener für das Skript */
  private master(ch: string) {
    const c = this.s.canopen;
    if (c.master && c.channel === ch) return c.master;
    if (!this.s.m?.kanaele.some(k => k.name === ch)) throw new Error(`Kanal „${ch}“ steht nicht in der Messung`);
    let m = this.masters.get(ch);
    if (!m) this.masters.set(ch, m = new CanopenMaster(hubPort(this.s.hub, ch)));
    return m;
  }
  private async eds(file: string, node: number): Promise<ObjectDictionary> {
    if (file === 'FCU') return fcuDictionary(node);
    const path = /\.(eds|dcf)$/i.test(file) ? file : `${file}.eds`;
    return parseEds(await this.host.read(path), { fileName: path, nodeId: node });
  }
  private edsList(od: ObjectDictionary) {
    return { vendor: od.info.vendorNumber, product: od.info.productNumber, objects: [...od.objects.entries()].flatMap(([index, x]) => [...x.subs.entries()].map(([sub, v]) => ({ index, sub, name: x.subs.size > 1 ? `${x.name}.${v.name}` : v.name, type: v.type.name, access: v.access, value: valueText(v) }))) };
  }
  private watchCanopen(id: number, o: ScriptOp) {
    const ch = String(o.ch), m = this.master(ch), what = o.what as 'pdo' | 'emcy' | 'heartbeat', last = new Map<number, string>();
    return this.s.hub.subscribe(f => {
      if (f.ext || f.rtr || f.err) return;
      if (what === 'pdo') {
        const p = m.pdoInfo(f.id);
        if (p) this.event(id, { node: p.node, cobId: f.id, t: f.t, values: Object.fromEntries(p.values(f.data).map(v => [v.name, value(v.value)]).filter(([, v]) => typeof v === 'number')) });
      } else if (what === 'emcy') {
        if (f.id > 0x80 && f.id <= 0xff && f.data.length === 8) { const e = parseEmcy(f, f.id - 0x80); this.event(id, { node: e.node, t: f.t, code: e.code, register: e.register, vendor: plain(e.vendor), text: e.text }); }
      } else if (f.id > 0x700 && f.id <= 0x77f && f.data.length === 1) {
        // Nur Wechsel und Boot-up, nicht jeder Heartbeat
        const node = f.id - 0x700, state = f.data[0] === 0 ? 'Boot-up' : stateName(f.data[0]);
        if (state !== 'Boot-up' && last.get(node) === state) return;
        last.set(node, state); this.event(id, { node, t: f.t, state });
      }
    }, { ch });
  }

  // ---- ISOBUS ----

  private watchIsobus(id: number) { return this.s.isobus.onProcessValue(v => this.event(id, v)); }
}
