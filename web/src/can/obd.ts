// Modus OBD-2 einer CAN-Messung (Abschnitt „obd“ im Dokument, docs/can-obd.md): Steuergeräte finden, Fehlerspeicher,
// Live-Daten, Fahrzeugscan, Einstellungen. Gehört zur CanSession; die Ansicht obd-view fragt nach und zeichnet.
import { channelPort, realTimer, type Timer } from '../hw/diag/port';
import type { CanHub } from '../hw/can-hub';
import type { Measurement } from './measurement';
import { asciiText, DiagClient, hex, dtcCode, dtcText, hexBytes, NegativeResponse, NoResponse, ObdTester, parseMonitorTests, parseObdDtcs, parseUdsDtcs, PIDS, pidValue, supportedPids, type Dtc, type MonitorTest } from './diag-services';
import { BUILTIN_VEHICLES, parseVehicle, settingBlocked, type Vehicle, type VehicleSetting } from './diag-vehicle';

export interface ObdHost { hub: CanHub; running: boolean; onValue?: (key: string, unit: string, value: number) => void; onLog?: (text: string, level?: 'info' | 'warn' | 'error') => void }

/** Momentaufnahme zu einem Fehler; value fehlt, wenn die Formel der PID nicht belegt ist (dann nur raw) */
export interface FreezeFrame { nr: number; code: string; text: string; values: { pid: number; name: string; unit: string; value?: number; raw: string }[] }
/** freeze null: keine Aufnahme gespeichert */
export interface ObdEcuInfo { rx: number; tx: number; name: string; vin: string; calibration: string[]; pids: number[]; dtcs?: Dtc[]; freeze?: FreezeFrame | null; monitors?: MonitorTest[] }
export interface LiveValue { value: number; min: number; max: number; count: number }
export interface ScanRow { adresse: string; name: string; tx: number; rx: number; status: 'antwortet' | 'keine Antwort'; gefunden: boolean; gesperrt?: string; werte: { did: number; name: string; text: string }[]; dtcs?: Dtc[] }
/** Vorbereitete Änderung: erst lesen, dann nachfragen und sichern, dann schreiben */
export interface SettingChange { setting: VehicleSetting; tx: number; rx: number; alt: Uint8Array; neu: Uint8Array }

/** Vorbereiteter Schreibvorgang auf eine Kennung (Skripte), mit dem Wert von vorher */
export interface DidChange { name: string; tx: number; rx: number; did: number; alt: Uint8Array; neu: Uint8Array }

export function obdChannel(m: Measurement) {
  const k = m.obd?.kanal;
  return k && m.kanaele.some(c => c.name === k) ? k : m.kanaele[0]?.name ?? '';
}

export class ObdDiag {
  channel = '';
  ecus: ObdEcuInfo[] = [];
  readonly live = new Map<number, LiveValue>();
  vehicle?: Vehicle;
  scan: ScanRow[] = [];
  /** Was gerade läuft (nur ein Vorgang zur Zeit), leer: nichts */
  busy = '';
  liveOn = false;
  private def: NonNullable<Measurement['obd']> = { kanal: '', vorlage: '', pids: [], zyklusMs: 500 };
  private vehicleText = '';
  private tester?: ObdTester;
  private clients = new Set<DiagClient>();
  private key = '';
  private vorlage?: string;
  private round = 0;
  private listeners = new Set<() => void>();

  constructor(private host: ObdHost, private timer: Timer = realTimer) {}
  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { this.listeners.forEach(l => l()); }
  get connected() { return !!this.tester; }

  async apply(m: Measurement, read: (path: string) => Promise<string>) {
    const channel = obdChannel(m), key = JSON.stringify(m.kanaele.find(c => c.name === channel));
    if (key !== this.key) { this.disconnect(); this.key = key; }
    this.channel = channel;
    this.def = m.obd ?? { kanal: '', vorlage: '', pids: [], zyklusMs: 500 };
    if (this.def.vorlage === this.vorlage) return;
    const v = this.vorlage = this.def.vorlage;
    this.vehicle = undefined; this.vehicleText = ''; this.scan = [];
    if (!v) return;
    try {
      const text = Object.hasOwn(BUILTIN_VEHICLES, v) ? BUILTIN_VEHICLES[v].text : await read(v);
      if (this.vorlage !== v) return;
      this.vehicle = parseVehicle(text); this.vehicleText = text;
    } catch (e) { this.host.onLog?.(`OBD-2: Fahrzeugvorlage ${v}: ${(e as Error).message}`, 'error'); }
  }

  /** Verbindungen lösen; gelesene Ergebnisse bleiben stehen */
  disconnect() {
    this.round++; this.liveOn = false;
    this.tester?.close(); this.tester = undefined;
    for (const c of this.clients) c.close();
    this.clients.clear();
    this.changed();
  }

  private async run<T>(label: string, job: () => Promise<T>): Promise<T> {
    if (!this.host.running) throw new Error('Erst die Messung starten (CAN ▸ Start)');
    if (this.busy) throw new Error(`Es läuft noch: ${this.busy}`);
    this.busy = label; this.changed();
    try { return await job(); } finally { this.busy = ''; this.changed(); }
  }
  private need() { if (!this.tester) throw new Error('Erst „Steuergeräte suchen“'); return this.tester; }

  /** Steuergeräte suchen (11 Bit, dann 29 Bit) und ihre Fahrzeugdaten lesen */
  connect() {
    return this.run('Steuergeräte suchen', async () => {
      this.disconnect();
      this.ecus = []; this.live.clear();
      for (const ext of [false, true]) {
        const t = new ObdTester(channelPort(this.host.hub, this.channel), ext, this.timer);
        // Schon beim Suchen eintragen: disconnect beendet dann auch eine laufende Suche
        this.tester = t;
        let answers: Map<number, Uint8Array>;
        try { answers = await t.requestAll([1, 0]); } catch (e) { if (this.tester === t) this.disconnect(); throw e; }
        if (this.tester !== t) throw new Error('Suche abgebrochen');
        if (!answers.size) { t.close(); this.tester = undefined; continue; }
        for (const rx of [...answers.keys()].sort((a, b) => a - b)) this.ecus.push(await this.identify(t.ecus.get(rx)!));
        this.host.onLog?.(`OBD-2: ${this.ecus.length} Steuergerät(e) an ${this.channel}, ${ext ? '29' : '11'} Bit`);
        return this.ecus.length;
      }
      throw new Error(`Kein Steuergerät antwortet an ${this.channel}. Zündung an? Bitrate 500 oder 250 kbit/s?`);
    });
  }

  private async identify(c: DiagClient): Promise<ObdEcuInfo> {
    const opt = async <T>(f: () => Promise<T>, none: T) => { try { return await f(); } catch (e) { if (e instanceof NoResponse || e instanceof NegativeResponse) return none; throw e; } };
    const pids = await opt(() => supportedPids(c), []);
    const info = await opt(() => c.request([9, 0]), undefined);
    const has = (t: number) => !!info && !!(info[2 + (t - 1 >> 3)] & 0x80 >> (t - 1 & 7));
    const item = async (t: number) => has(t) ? (await opt(() => c.request([9, t]), undefined))?.slice(3) : undefined;
    const vin = await item(2), cal = await item(4), name = await item(0x0a);
    const calibration: string[] = [];
    for (let i = 0; cal && i < cal.length; i += 16) calibration.push(asciiText(cal.subarray(i, i + 16)));
    return { rx: c.rx, tx: c.tx, name: name ? asciiText(name) : '', vin: vin ? asciiText(vin) : '', calibration, pids };
  }

  /** Gespeicherte, anstehende und permanente Fehler aller gefundenen Steuergeräte */
  readDtcs() {
    return this.run('Fehlerspeicher lesen', async () => {
      const t = this.need();
      for (const e of this.ecus) {
        const all: Dtc[] = [];
        for (const [sid, art] of [[3, 'gespeichert'], [7, 'anstehend'], [0x0a, 'permanent']] as const) {
          try { all.push(...parseObdDtcs(await t.ecus.get(e.rx)!.request([sid]), art)); }
          catch (err) { if (!(err instanceof NoResponse || err instanceof NegativeResponse)) throw err; if (sid === 3) this.host.onLog?.(`OBD-2: ${hex(e.rx, 3)}h: ${err.message}`, 'warn'); }
        }
        e.dtcs = all;
      }
      return this.ecus.reduce((a, e) => a + (e.dtcs?.length ?? 0), 0);
    });
  }

  /** Keine Antwort oder abgelehnt: Der Dienst fehlt diesem Steuergerät, weiter mit dem nächsten */
  private async optional<T>(f: () => Promise<T>): Promise<T | undefined> {
    try { return await f(); } catch (e) { if (e instanceof NoResponse || e instanceof NegativeResponse) return undefined; throw e; }
  }

  /** Momentaufnahme je Steuergerät (Dienst 02). Aufnahme 0, sonst 1: Die Quellen zählen verschieden. Liefert die Zahl der Aufnahmen */
  readFreeze() {
    return this.run('Momentaufnahme lesen', async () => {
      const t = this.need();
      for (const e of this.ecus) {
        const c = t.ecus.get(e.rx)!;
        let found: FreezeFrame | null = null;
        for (const nr of [0, 1]) {
          const d = await this.optional(() => c.request([2, 2, nr]));
          if (!d || d.length < 5 || !(d[3] || d[4])) continue;
          const code = dtcCode(d[3], d[4]), f: FreezeFrame = { nr, code, text: dtcText(code), values: [] };
          for (const pid of await this.optional(() => supportedPids(c, 2, nr)) ?? []) {
            if (pid === 2) continue;
            const b = (await this.optional(() => c.request([2, pid, nr])))?.subarray(3), p = PIDS.get(pid);
            if (b) f.values.push({ pid, name: p?.name ?? `PID ${hex(pid)}`, unit: p?.einheit ?? '', value: p && b.length >= p.bytes ? pidValue(p, b) : undefined, raw: hexBytes(b) });
          }
          found = f;
          break;
        }
        e.freeze = found;
        this.changed();
      }
      return this.ecus.filter(e => e.freeze).length;
    });
  }

  /** Ergebnisse der Überwachung aller Steuergeräte (Dienst 06) */
  readMonitors() {
    return this.run('Überwachungswerte lesen', async () => {
      const t = this.need();
      for (const e of this.ecus) {
        const c = t.ecus.get(e.rx)!, all: MonitorTest[] = [];
        for (const mid of await this.optional(() => supportedPids(c, 6)) ?? []) {
          const d = await this.optional(() => c.request([6, mid]));
          try { if (d) all.push(...parseMonitorTests(d)); } catch (err) { this.host.onLog?.(`OBD-2: ${hex(e.rx, 3)}h: ${(err as Error).message}`, 'warn'); }
        }
        e.monitors = all;
        this.changed();
      }
      return this.ecus.reduce((a, e) => a + e.monitors!.length, 0);
    });
  }

  /** Fehlerspeicher löschen; die Ansicht hat vorher nachgefragt */
  async clearDtcs() {
    await this.run('Fehlerspeicher löschen', async () => {
      const t = this.need();
      for (const e of this.ecus) {
        try { await t.ecus.get(e.rx)!.request([4], { write: true, timeout: 3000 }); e.freeze = e.monitors = undefined; this.host.onLog?.(`OBD-2: Fehlerspeicher von ${hex(e.rx, 3)}h gelöscht`); }
        catch (err) { this.host.onLog?.(`OBD-2: ${hex(e.rx, 3)}h nicht gelöscht: ${(err as Error).message}`, 'error'); }
      }
    });
    return this.readDtcs();
  }

  /** Einen Messwert lesen (Skripte): PID oder Bezeichnung aus der Tabelle */
  async readPid(pid: number | string) {
    const t = this.need(), p = typeof pid === 'number' ? PIDS.get(pid) : [...PIDS.values()].find(x => x.name.toLowerCase() === pid.toLowerCase());
    if (!p) throw new Error(`OBD-2: Messwert ${typeof pid === 'number' ? `${hex(pid)}h` : `„${pid}“`} steht nicht in der Tabelle`);
    const e = this.ecus.find(x => x.pids.includes(p.pid));
    if (!e) throw new Error(`OBD-2: Kein Steuergerät liefert ${p.name}`);
    const d = await t.ecus.get(e.rx)!.request([1, p.pid]);
    if (d.length < 2 + p.bytes) throw new Error(`OBD-2: ${p.name}: Antwort zu kurz`);
    const value = pidValue(p, d.subarray(2));
    this.host.onValue?.(`OBD/${p.name}`, p.einheit, value);
    return { pid: p.pid, name: p.name, unit: p.einheit, value };
  }

  // ---- Live-Daten ----

  /** PIDs, die ein Steuergerät liefert und deren Formel belegt ist */
  get available() { return [...new Set(this.ecus.flatMap(e => e.pids))].filter(p => PIDS.has(p)).sort((a, b) => a - b); }
  get selected() { const a = new Set(this.available); return this.def.pids.filter(p => a.has(p)); }

  startLive() {
    if (!this.host.running) throw new Error('Erst die Messung starten (CAN ▸ Start)');
    this.need();
    if (!this.selected.length) throw new Error('Keine Messwerte ausgewählt');
    if (this.liveOn) return;
    this.liveOn = true;
    void this.poll(++this.round);
    this.changed();
  }
  stopLive() { this.round++; this.liveOn = false; this.changed(); }

  private async poll(round: number) {
    let misses = 0;
    while (round === this.round) {
      const due = new Promise<void>(r => { this.timer.set(r, this.def.zyklusMs); });
      const pids = this.selected;
      if (!pids.length) { this.stopLive(); return; }
      for (const pid of pids) {
        const c = this.tester?.ecus.get(this.ecus.find(e => e.pids.includes(pid))!.rx), p = PIDS.get(pid)!;
        if (round !== this.round || !c) return;
        try {
          const d = await c.request([1, pid]);
          if (round !== this.round) return;
          if (d.length < 2 + p.bytes) continue;
          const v = pidValue(p, d.subarray(2)), o = this.live.get(pid);
          this.live.set(pid, { value: v, min: Math.min(v, o?.min ?? v), max: Math.max(v, o?.max ?? v), count: (o?.count ?? 0) + 1 });
          this.host.onValue?.(`OBD/${p.name}`, p.einheit, v);
          misses = 0;
        } catch (e) {
          if (round !== this.round) return;
          if (!(e instanceof NoResponse || e instanceof NegativeResponse) || ++misses >= 3) { this.host.onLog?.(`OBD-2: Live-Daten beendet: ${(e as Error).message}`, 'error'); this.stopLive(); return; }
        }
      }
      await due;
    }
  }

  // ---- UDS: Fahrzeugscan und Einstellungen ----

  private async client<T>(tx: number, rx: number, job: (c: DiagClient) => Promise<T>) {
    const c = new DiagClient(channelPort(this.host.hub, this.channel), tx, rx, tx > 0x7ff, this.timer);
    this.clients.add(c);
    try { return await job(c); } finally { c.close(); this.clients.delete(c); }
  }
  private needVehicle() { if (!this.vehicle) throw new Error('Erst eine Fahrzeugvorlage wählen'); return this.vehicle; }

  /** Nur lesend: Steuergeräte der Vorlage, danach Suche auf 700h … (Anfrage + Versatz); je Gerät Kennungen und Fehler */
  scanVehicle() {
    return this.run('Fahrzeugscan', async () => {
      const v = this.needVehicle(), rows: ScanRow[] = this.scan = [];
      const round = this.round;
      const known = v.ecus.filter(e => e.tx !== undefined && e.rx !== undefined);
      for (const e of known) { await this.scanEcu(rows, { adresse: e.adresse, name: e.name, tx: e.tx!, rx: e.rx!, gesperrt: e.gesperrt }, false); if (round !== this.round) throw new Error('Scan abgebrochen'); }
      const used = new Set(known.flatMap(e => [e.tx!, e.rx!]));
      // Nur Anfragekennungen unterhalb der Antwortkennungen, damit nie auf der Kennung eines anderen Geräts gesendet wird
      for (let tx = 0x700; v.versatz && tx < 0x700 + v.versatz; tx++) {
        const rx = tx + v.versatz;
        if (used.has(tx) || used.has(rx) || rx > 0x7ff) continue;
        if (round !== this.round) throw new Error('Scan abgebrochen');
        const there = await this.client(tx, rx, async c => { try { await c.request([0x3e, 0], { timeout: 60 }); return true; } catch (e) { if (e instanceof NegativeResponse) return true; if (e instanceof NoResponse) return false; throw e; } });
        if (there) await this.scanEcu(rows, { adresse: '', name: '', tx, rx, gesperrt: 'gesperrt (unbekanntes Steuergerät)' }, true);
      }
      return rows.filter(r => r.status === 'antwortet').length;
    });
  }

  private scanEcu(rows: ScanRow[], e: Pick<ScanRow, 'adresse' | 'name' | 'tx' | 'rx' | 'gesperrt'>, gefunden: boolean) {
    const row: ScanRow = { ...e, gefunden, status: 'keine Antwort', werte: [] };
    rows.push(row);
    return this.client(e.tx, e.rx, async c => {
      for (const k of this.vehicle!.dids) {
        try {
          const d = (await c.request([0x22, k.did >> 8, k.did & 255])).subarray(3);
          row.status = 'antwortet';
          row.werte.push({ did: k.did, name: k.name, text: k.typ === 'ascii' ? asciiText(d) : hexBytes(d) });
        } catch (err) {
          if (err instanceof NegativeResponse) { row.status = 'antwortet'; continue; }
          if (err instanceof NoResponse && row.status === 'keine Antwort') return;
          if (!(err instanceof NoResponse)) throw err;
        }
      }
      try { row.dtcs = parseUdsDtcs(await c.request([0x19, 2, 0xff])); row.status = 'antwortet'; }
      catch (err) { if (!(err instanceof NegativeResponse || err instanceof NoResponse)) throw err; }
      if (!row.name) row.name = row.werte.find(w => w.did === 0xf197)?.text || 'unbekannt';
      this.changed();
    });
  }

  /** Kennung lesen (Dienst 22) */
  readDid(tx: number, rx: number, did: number) {
    return this.run('Kennung lesen', () => this.client(tx, rx, async c => (await c.request([0x22, did >> 8, did & 255])).slice(3)));
  }
  /** Fehlerspeicher eines Steuergeräts (Dienst 19) */
  readEcuDtcs(tx: number, rx: number) {
    return this.run('Fehlerspeicher lesen', () => this.client(tx, rx, async c => parseUdsDtcs(await c.request([0x19, 2, 0xff]))));
  }

  /** Steuergerät, an dem ein Skript schreiben darf: steht in der Fahrzeugvorlage und ist nicht gesperrt */
  private writable(tx: number, rx: number) {
    const v = this.vehicle, e = v?.ecus.find(x => x.tx === tx && x.rx === rx);
    if (!v) throw new Error('Schreiben geht nur mit einer Fahrzeugvorlage (Ansicht OBD-2), in der das Steuergerät steht');
    if (v.nurLesen) throw new Error(v.nurLesen);
    if (!e) throw new Error(`Steuergerät ${hex(tx, 3)}h/${hex(rx, 3)}h steht nicht in der Vorlage „${v.name}“: gesperrt`);
    if (e.gesperrt) throw new Error(`${e.name}: ${e.gesperrt}`);
    return e;
  }
  /** Schreiben einer Kennung vorbereiten: prüfen und den alten Wert lesen; geschrieben wird noch nichts */
  prepareDid(tx: number, rx: number, did: number, neu: Uint8Array): Promise<DidChange> {
    return this.run('Kennung lesen', async () => {
      const e = this.writable(tx, rx);
      const alt = await this.client(tx, rx, async c => (await c.request([0x22, did >> 8, did & 255])).slice(3));
      if (alt.length !== neu.length) throw new Error(`Kennung ${hex(did, 4)} hat ${alt.length} Byte, nicht ${neu.length}`);
      return { name: e.name, tx, rx, did, alt, neu };
    });
  }
  /** Vorbereitete und bestätigte Kennung schreiben und zurücklesen */
  writeDid(ch: DidChange) {
    return this.run('Kennung schreiben', async () => {
      this.writable(ch.tx, ch.rx);
      await this.writeChecked(ch.tx, ch.rx, ch.did, ch.alt, ch.neu, `Kennung ${hex(ch.did, 4)}`);
    });
  }
  private async writeChecked(tx: number, rx: number, did: number, alt: Uint8Array, neu: Uint8Array, name: string) {
    const id = [did >> 8, did & 255];
    await this.client(tx, rx, async c => {
      const read = async () => hexBytes((await c.request([0x22, ...id])).subarray(3));
      await c.request([0x10, 3], { write: true });
      try {
        if (await read() !== hexBytes(alt)) throw new Error(`${name}: Der Wert im Steuergerät hat sich inzwischen geändert, nichts geschrieben`);
        await c.request([0x2e, ...id, ...neu], { write: true, timeout: 3000 });
        const now = await read();
        if (now !== hexBytes(neu)) throw new Error(`${name}: zurückgelesen ${now} statt ${hexBytes(neu)}`);
      } finally { await c.request([0x10, 1]).catch(() => {}); }
    });
    this.host.onLog?.(`OBD-2: ${name} an ${hex(tx, 3)}h geschrieben: ${hexBytes(alt)} → ${hexBytes(neu)}`);
  }

  /** Ergebnis als Fahrzeugvorlage, ergänzt um das Gelesene (enthält die VIN: gehört ins eigene Projekt) */
  scanText() {
    const r = JSON.parse(this.vehicleText), all: Record<string, unknown>[] = [...(r.steuergeraete ?? [])];
    for (const s of this.scan) if (s.status === 'antwortet') {
      const found = { kennungen_gelesen: Object.fromEntries(s.werte.map(w => [hex(w.did, 4), w.text])), fehler: s.dtcs?.map(d => d.code) };
      const i = all.findIndex(e => s.adresse && String(e.adresse).toUpperCase() === s.adresse);
      if (i >= 0) all[i] = { ...all[i], ...found, am_fahrzeug_geprueft: true };
      else all.push({ name: s.name, anfrage: `0x${hex(s.tx, 3)}`, antwort: `0x${hex(s.rx, 3)}`, quelle: 'Fahrzeugscan', am_fahrzeug_geprueft: true, schreiben: 'gesperrt (unbekanntes Steuergerät)', ...found });
    }
    return JSON.stringify({ ...r, scan: { zeit: new Date().toISOString() }, steuergeraete: all }, null, 2) + '\n';
  }

  /** Alten Wert lesen und den neuen ausrechnen; geschrieben wird noch nichts */
  prepareSetting(s: VehicleSetting, wert: 0 | 1): Promise<SettingChange> {
    return this.run('Einstellung lesen', async () => {
      const v = this.needVehicle(), no = settingBlocked(v, s);
      if (no) throw new Error(`${s.name}: ${no}`);
      const e = v.ecus.find(x => x.adresse === s.steuergeraet)!;
      const alt = await this.client(e.tx!, e.rx!, async c => (await c.request([0x22, s.did! >> 8, s.did! & 255])).slice(3));
      if (s.byte >= alt.length) throw new Error(`${s.name}: Codierung hat nur ${alt.length} Byte`);
      const neu = alt.slice();
      neu[s.byte] = neu[s.byte] & ~(1 << s.bit) | wert << s.bit;
      return { setting: s, tx: e.tx!, rx: e.rx!, alt, neu };
    });
  }

  /** Vorbereitete und bestätigte Änderung schreiben und durch Zurücklesen prüfen */
  writeSetting(ch: SettingChange) {
    return this.run('Einstellung schreiben', async () => {
      const v = this.needVehicle(), s = ch.setting, no = settingBlocked(v, s), e = v.ecus.find(x => x.adresse === s.steuergeraet);
      if (no || !v.settings.includes(s) || e?.tx !== ch.tx) throw new Error(`${s.name}: ${no ?? 'die Fahrzeugvorlage hat sich geändert'}`);
      await this.writeChecked(ch.tx, ch.rx, s.did!, ch.alt, ch.neu, s.name);
    });
  }
}
