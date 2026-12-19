// Monitor & Tune: Live-Signale vom Gerät anzeigen und Parameter im Betrieb verstellen.
import { MtDevice } from '../hw/webusb';
import { MtSerial } from '../hw/webserial';
import type { MtLink, Transport } from '../hw/link';
import { boardOf, pinChoices, type Board } from '../engine/boards';
import { Cap } from '../engine/io';
import { IoWatch, WATCH_MODES, type WatchMode } from './io-watch';
import { DaqMode, encode, type DaqState, type DeviceMessage, type Info, type ParamDesc, type SignalDesc } from '../hw/protocol';
import { DaqMeter, DaqStats, daqLosses, daqPairs, daqVolts } from '../hw/daq';
import { Recording, type IoCaps, type IoPin } from '../engine/io';
import type { DeviceLink, ModelEvents } from '../engine/device-run';
import type { Hardware } from '../engine/realtime';
import { drawScope } from './scope';
import { firmwareProblem } from '../hw/firmware-check';
import { fiabSetup, fiabValues, type FiabSetup } from '../engine/fiab';
import { chipById, sensorKey, sensorName, sensorStatus, type SensorConfig } from '../engine/sensors';

const WINDOW_S = 10;
const TARGET_RATE_HZ = 200;
/** Factory in a Box: Abstand der Registerwerte, und so lange ohne REG_WRITE, bis die FCU ihre Ausgänge auf die sicheren Werte setzt */
const REG_PERIOD_MS = 10, REG_TIMEOUT_MS = 500;
const NO_IO_ANSWER = 'Das Gerät hat seine Ein- und Ausgänge nicht gemeldet. Bitte Gerät trennen und neu verbinden.';

/** Steht in der Geräteauswahl nichts: meist die falsche Buchse */
const SERIAL_HINT = 'Kein Gerät gewählt. Zeigt die Auswahl nichts an: Arduino per USB anschließen; Nachbauten mit CH340 brauchen unter Windows evtl. den CH340-Treiber. Die MatPerfekt-Firmware kommt über Hardware ▸ Firmware installieren aufs Board.';
const USB_HINT = 'Kein Gerät gewählt. Zeigt die Auswahl nichts an: Das Board muss an der nativen USB-Buchse hängen („USB“ bzw. „OTG“, GPIO 19/20), nicht an „COM“/„UART“, und die MatPerfekt-Firmware haben (firmware/README.md).';
/** Text im leeren Gerätemonitor */
const NO_SIGNALS = ['Das Gerät sendet gerade keine Signale.',
  'Ein Modell mit Ein- und Ausgangsblöcken öffnen (z. B. Beispiel g431-blink) und dort in Echtzeit starten.'];
const NOT_CONNECTED = 'Nicht verbunden. Board per USB anschließen (ESP32-S3 an der nativen Buchse „USB“/„OTG“, STM32G431 und Factory in a Box an ihrer USB-C-Buchse) und im Ribbon „Verbinden“ wählen.';
const NO_PARAMS = 'Keine Parameter: Das Gerät rechnet gerade kein Modell. Parameter erscheinen hier, sobald ein Modell auf dem Gerät läuft.';
/** So lange rechnet das Gerät ohne Browser weiter. */
const MODEL_TIMEOUT_MS = 3000;

export class Monitor implements Hardware, DeviceLink {
  private dev?: MtLink;
  private info?: Info;
  private signals: SignalDesc[] = [];
  private decimation = 1;
  private t: number[] = [];
  private y: number[][] = [];
  private lastSeq = -1;
  /** Was das Gerät an Pins hat (ab Protokoll v2) */
  io?: IoCaps;
  private pins: IoPin[] = [];
  private inputs = new Map<number, number>();
  /** Sensoren an I2C und 1-Wire des laufenden Modells; status: zuletzt gemeldeter Zustand je Sensor (für das Log) */
  private sensors: SensorConfig[] = [];
  private sensorState: number[] = [];
  /** Registermodell der Factory in a Box, solange ein Modell in Echtzeit läuft */
  private regs?: FiabSetup;
  private sent = { key: '', at: 0, busy: false };
  private onCapture?: (m: DeviceMessage) => void;
  /** Messkarte: Zustandsmeldungen und Fehler während einer Messung */
  private onDaq?: (s: DaqState | Error) => void;
  private daqBusy = false;
  private ready?: { type: DeviceMessage['type']; done: () => void; fail: (e: Error) => void };
  private model?: ModelEvents;
  private settled: Promise<void> = Promise.resolve();
  lost = 0;
  private raf = 0;
  private looping = false;
  /** IO-Monitor: vom Benutzer gewählte Pins (ohne Modell) */
  readonly watch = new IoWatch();
  private watching = 0;   // Intervall für IO_WRITE, 0: aus
  /** Ein- und Ausgänge des Modells, das gerade in Echtzeit läuft (nur Anzeige) */
  private view?: IoWatch;

  /** Wird bei Verbindungsaufbau, -abbau und neuen Gerätedaten aufgerufen (Ribbon, Statusleiste). */
  onChange: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private panel: HTMLElement,
    private log: (s: string, level?: 'info' | 'warn' | 'error') => void, private isVisible: () => boolean) {
    this.renderParams([]);
  }

  get connected() { return !!this.dev; }
  get deviceName() { return this.info?.name; }
  /** Board des verbundenen Geräts (aus INFO; ältere Firmware: ESP32-S3) */
  get board(): Board | undefined { return this.info ? boardOf(this.info.board) : undefined; }
  /** Weg der Verbindung (usb: ESP32-S3, STM32G431; serial: Arduino) */
  get transport(): Transport | undefined { return this.dev?.transport; }
  /** Fassung der Firmware („2026.12.6 1a2b3c4d“), fehlt bei älterer Firmware */
  get firmware() { return this.info?.firmware; }
  get rateHz() { return this.info ? this.info.baseRateHz / this.decimation : 0; }

  /**
   * Wartet auf die Pins des Geräts. Direkt nach dem Verbinden ist die Antwort auf IO_LIST noch unterwegs (Start mit
   * Verbinden in einem Klick): früher kam dann fälschlich „Firmware kennt keine Ein- und Ausgänge“.
   */
  private async ioCaps(ms = 3000) {
    this.requireCurrent();
    for (const end = performance.now() + ms; !this.io && this.dev && performance.now() < end;) await new Promise(r => setTimeout(r, 20));
    if (this.io) return this.io;
    throw new Error(NO_IO_ANSWER);
  }

  /** Meldung, wenn das verbundene Gerät nicht die aktuelle Firmware hat (hw/firmware-check.ts) */
  outdated?: string;
  /** Die App fordert zum Update auf (Dialog „Firmware aktualisieren“) */
  onOutdated?: (message: string) => void;
  /** Alles außer Flashen braucht die aktuelle Firmware */
  private requireCurrent() {
    if (!this.outdated) return;
    this.onOutdated?.(this.outdated);
    throw new Error(this.outdated);
  }

  // ---- für Modelle in Echtzeit ----
  /** Richtet die Pins und die Sensoren bzw. die FiaB-Blöcke ein und wartet auf die ersten Messwerte. */
  async configure(pins: IoPin[], sensors: SensorConfig[] = [], fiab?: ReturnType<typeof fiabSetup>) {
    await this.ioCaps();
    const fcu = this.board?.id === 'fcu';
    if (fcu && (pins.length || sensors.length)) throw new Error('Die Factory in a Box hat keine frei belegbaren Pins: Blöcke der Gruppe „Factory in a Box“ nehmen');
    if (!fcu && fiab) throw new Error(`Die FiaB-Blöcke brauchen die Factory in a Box, verbunden ist ${this.board?.name ?? 'ein anderes Gerät'}`);
    this.stopWatch(false);
    this.view = IoWatch.ofModel(pins);
    this.renderWatch();
    this.pins = pins;
    this.inputs.clear();
    this.sent = { key: '', at: 0, busy: false };
    await this.settled;
    if (fcu) {
      const setup = fiab ?? { ranges: [], outputs: [], keys: [] };
      this.regs = setup;
      try { await this.ask('regValues', [encode.regConfig(setup.ranges, setup.outputs, REG_PERIOD_MS, REG_TIMEOUT_MS)]); } catch (e) { this.release(); throw e; }
      return;
    }
    const base = this.info?.baseRateHz ?? 1000;
    await this.ask('ioValues', [encode.ioConfig(pins, Math.max(1, Math.round(base / TARGET_RATE_HZ)), 500)]);
    // erst nach IO_CONFIG: das hält die Sensoren an (docs/protocol.md, „Sensoren“)
    this.sensors = []; this.sensorState = [];
    if (sensors.length) {
      await this.ask('sensorValues', [encode.sensorConfig(sensors)]);
      this.sensors = sensors;
      // Bis zur ersten Messung 0, nicht die Testwerte der Blöcke
      for (const c of sensors) for (let k = 0; k < (chipById(c.chip)?.values.length ?? 0); k++) this.inputs.set(sensorKey(c, k), 0);
    }
  }
  /** Sendet und wartet auf die Antwort. */
  private async ask(type: DeviceMessage['type'], frames: Uint8Array<ArrayBuffer>[]) {
    let timer = 0;
    const answer = new Promise<void>((done, fail) => { this.ready = { type, done, fail }; timer = window.setTimeout(() => fail(new Error('Das Gerät antwortet nicht')), 2000); });
    answer.catch(() => {}); // falls schon das Senden scheitert
    try {
      for (const f of frames) { if (!this.dev) throw new Error('Verbindung zum Gerät verloren'); await this.dev.send(f); }
      await answer;
    } finally { clearTimeout(timer); this.ready = undefined; }
  }
  private answered(type: DeviceMessage['type']) { if (this.ready?.type === type) this.ready.done(); }

  // ---- für Modelle auf dem Gerät ----
  async runModel(image: Uint8Array, events: ModelEvents) {
    await this.settled;
    this.requireCurrent();
    try {
      await this.ask('modelState', encode.modelLoad(image));
      this.model = events; // ab jetzt gehören die Daten dem Modell
      await this.ask('params', [encode.hello(), encode.list()]);
      await this.ask('modelState', [encode.modelRun(MODEL_TIMEOUT_MS)]);
    } catch (e) { this.stopModel(); throw e; }
  }
  stopModel() { this.model = undefined; if (this.dev) this.settled = this.unload().catch(e => { if (this.dev) this.log((e as Error).message, 'error'); }); }
  private async unload() {
    await this.ask('modelState', encode.modelLoad(new Uint8Array()));
    await this.ask('params', [encode.hello(), encode.list()]);
  }
  setParam(id: number, value: number) { this.dev?.setParam(id, value).catch(e => this.log((e as Error).message, 'error')); }
  read(pin: number) { return this.inputs.get(pin); }
  write(values: number[]) {
    this.view?.outputs().forEach((w, i) => { if (values[i] !== undefined) w.value = values[i]; });
    const key = values.join(), now = performance.now(), s = this.sent;
    // Auch unveränderte Werte ab und zu senden: sonst schaltet das Gerät die Ausgänge nach 0,5 s ab
    if (!this.dev || s.busy || (key === s.key && now - s.at < 100) || now - s.at < this.dev.writeGapMs) return;
    Object.assign(s, { key, at: now, busy: true });
    this.dev.send(this.regs ? encode.regWrite(values) : encode.ioWrite(values)).catch(e => this.log((e as Error).message, 'error')).finally(() => (s.busy = false));
  }
  /** Misst analoge Pins in den Speicher des Geräts und holt die Werte ab. progress: 0 bis 1 beim Abholen.
   *  ring: misst weiter (die ältesten Werte fallen heraus), bis endCapture(). Auch sonst endet endCapture() vorzeitig. */
  async capture(pins: number[], rate: number, samples: number, progress: (f: number) => void, ring = false): Promise<Recording> {
    await this.ioCaps();
    let data = new Uint16Array(0), alive = ring ? Infinity : performance.now() + samples / rate * 1000, got = 0;
    this.capturing = () => { alive = performance.now(); };
    return new Promise((done, fail) => {
      const end = () => { clearInterval(timer); this.onCapture = undefined; this.capturing = undefined; };
      const timer = setInterval(() => {
        if (!this.dev) { end(); fail(new Error('Verbindung zum Gerät verloren')); }
        else if (performance.now() > alive + 3000) { end(); fail(new Error('Das Gerät antwortet nicht')); }
      }, 200);
      this.onCapture = m => {
        if (m.type === 'error') { end(); fail(new Error(m.message)); return; }
        if (m.type !== 'capture') return;
        if (m.offset === 0 && !got) data = new Uint16Array(m.total);
        if (m.total !== data.length) return;
        if (!m.total) { end(); fail(new Error('Noch keine Messwerte')); return; }
        data.set(m.values, m.offset);
        got += m.values.length; alive = performance.now();
        progress(got / data.length);
        if (got >= data.length) { end(); done(new Recording(pins, rate, data)); }
      };
      this.dev!.send(encode.capture(pins, rate, samples, ring)).catch(e => { end(); fail(e as Error); });
    });
  }
  /** Lässt eine RGB-LED (die drei Kanäle aus ioPins) ms lang weiß leuchten, um den Pin zu prüfen */
  async testLed(pins: IoPin[], ms = 1000) {
    await this.ioCaps();
    if (this.pins.length || this.model || this.capturing) throw new Error('Das Gerät ist gerade belegt. Erst die Simulation beenden');
    await this.configure(pins);
    try {
      for (const end = performance.now() + ms; performance.now() < end && this.dev;) {
        await this.dev.send(encode.ioWrite(pins.map(() => 255)));   // öfter als die Abschaltzeit von 0,5 s
        await new Promise(r => setTimeout(r, 200));
      }
    } finally { this.release(); }
  }
  /** Läuft eine Aufzeichnung: beenden, das Gerät schickt dann die Werte */
  private capturing?: () => void;
  endCapture() {
    if (!this.capturing || !this.dev) return false;
    this.capturing();
    this.dev.send(encode.captureEnd()).catch(e => this.log((e as Error).message, 'error'));
    return true;
  }
  release() {
    if (this.regs) this.dev?.stop().catch(() => {});   // die FCU setzt ihre Ausgänge auf die sicheren Werte
    this.regs = undefined;
    if (this.pins.length) this.dev?.send(encode.ioConfig([], 1, 0)).catch(() => {}); // weg: dann schaltet das Gerät selbst ab
    else if (this.sensors.length) this.dev?.send(encode.sensorConfig([])).catch(() => {});   // IO_CONFIG hält auch die Sensoren an
    this.pins = [];
    this.sensors = [];
    if (this.view) { this.view = undefined; this.renderWatch(); }
  }

  /** Neustart des Geräts in den ROM-Bootloader (Firmware installieren); die WebUSB-Verbindung endet dabei */
  async bootloader() {
    const dev = this.dev;
    if (!dev) throw new Error('Kein Gerät verbunden');
    if (!this.info?.firmware) throw new Error('Die Firmware auf dem Gerät kann noch nicht selbst in den Bootloader wechseln: bitte BOOT gedrückt halten, RESET kurz drücken, BOOT loslassen');
    this.release();
    await dev.send(encode.bootloader());
    this.closed();
    await dev.close().catch(() => {});
  }

  /** Weg ohne Angabe: der zuletzt benutzte */
  static lastTransport(): Transport { try { return localStorage.getItem('mp.transport') === 'serial' ? 'serial' : 'usb'; } catch { return 'usb'; } }

  /**
   * known: ein schon freigegebenes Gerät öffnen (ohne Auswahl), z. B. nach dem Flashen; false, wenn keins da ist.
   * transport: usb (ESP32-S3 über WebUSB) oder serial (Arduino Mega über Web Serial). Welches Board es ist, sagt das Gerät selbst (INFO).
   */
  async connect(known = false, transport: Transport = Monitor.lastTransport()): Promise<boolean> {
    const serial = transport === 'serial';
    if (serial ? !MtSerial.supported() : !MtDevice.supported()) { this.log(`${serial ? 'Web Serial' : 'WebUSB'} wird nicht unterstützt. Bitte Chrome oder Edge über https:// oder localhost verwenden.`, 'error'); return false; }
    try {
      let dev: MtLink;
      if (serial) {
        if (known) { const [p] = await MtSerial.known(); if (!p) return false; dev = await MtSerial.open(p); }
        else dev = await MtSerial.request();
      } else if (known) { const [d] = await MtDevice.known(); if (!d) return false; dev = await MtDevice.open(d); }
      else dev = await MtDevice.request();
      try { localStorage.setItem('mp.transport', transport); } catch { /* ohne Speicher */ }
      this.dev = dev;
      dev.onMessage = m => this.onMessage(m);
      dev.onClose = () => { if (this.dev === dev) this.closed(); }; // eine frühere Verbindung darf die neue nicht beenden
      // Erst zurück, wenn das Gerät sich gemeldet hat (Fassung, Pins): wer gleich danach startet, braucht beides.
      // Ein Arduino startet beim Öffnen neu: greet() wartet seinen Bootloader ab
      await dev.greet(() => this.dev !== dev || !!(this.info && (this.io || this.outdated)));
      if (this.dev === dev && !this.info && dev.resetsOnOpen) {
        this.log('Das Gerät an der seriellen Schnittstelle antwortet nicht. Ist die MatPerfekt-Firmware drauf? Hardware ▸ Firmware installieren', 'error');
        await this.disconnect();
        return false;
      }
      this.onChange();
      return true;
    } catch (e) {
      // Abbruch der Geräteauswahl ist kein Fehler
      if ((e as Error).name !== 'NotFoundError') this.log('Hardware: ' + (e as Error).message, 'error');
      else if (!known) this.log(serial ? SERIAL_HINT : USB_HINT);
      return false;
    }
  }

  private streaming = false;
  private stream() {
    const mask = this.signals.reduce((a, s) => a | (1 << s.id), 0) >>> 0;
    this.t = []; this.y = this.signals.map(() => []); this.lastSeq = -1; this.lost = 0;
    if (!this.streaming) return;
    if (mask) void this.dev?.start(this.decimation, mask);
    this.startLoop();
  }
  /** Gerätemonitor sichtbar oder nicht: Signale des Geräts streamen oder anhalten (ein Modell aus dem Browser streamt immer) */
  visibilityChanged() {
    const on = !!this.model || this.isVisible();
    if (!this.dev || on === this.streaming || this.pins.length || this.regs || this.capturing) return;
    this.streaming = on;
    if (on) this.stream(); else void this.dev.stop().catch(() => {});
  }

  async disconnect() {
    const dev = this.dev;
    this.release(); // ein laufendes Modell lässt keine Ausgänge an
    if (this.model) dev?.send(encode.modelLoad(new Uint8Array())[0]).catch(() => {});
    this.closed();
    await dev?.close();
  }

  private closed() {
    if (!this.dev) return;
    this.dev = undefined;
    cancelAnimationFrame(this.raf);
    this.looping = false;
    this.info = undefined; this.outdated = undefined;
    this.model = undefined;
    this.ready?.fail(new Error('Verbindung zum Gerät verloren'));
    this.io = undefined; this.pins = []; this.regs = undefined;
    if (this.watching) { clearInterval(this.watching); this.watching = 0; }
    this.view = undefined;
    this.looping = false;
    this.onDaq?.(new Error('Verbindung zum Gerät verloren'));
    this.panel.querySelector('.daq')?.remove();
    this.renderParams([]);
    this.log('Hardware getrennt.');
    this.onChange();
  }

  private onMessage(m: DeviceMessage) {
    switch (m.type) {
      case 'info': {
        const first = !this.info;
        this.info = m.info;
        this.onChange();
        if (!first) break;
        this.outdated = firmwareProblem(m.info);
        if (this.outdated) {
          // Nur noch Flashen: keine Pins, kein Modell, bis die aktuelle Firmware drauf ist
          this.log(this.outdated, 'error');
          this.onOutdated?.(this.outdated);
          break;
        }
        if (m.info.board === 'fcu') {
          // Register statt Pins, keine Signale, keine Modelle auf dem Gerät
          this.io = boardOf('fcu').caps;
          this.renderWatch(); this.renderPins(); this.onChange();
          this.log(`Verbunden mit „${m.info.name}“ (Firmware ${m.info.firmware ?? '?'}): Blöcke der Gruppe „Factory in a Box“ in Echtzeit`);
          break;
        }
        void this.dev?.send(encode.ioList());
        // Ein altes Modell ist vielleicht noch geladen. Geräte ohne Modelle (Arduino Mega) lehnen MODEL_LOAD als Fehler ab
        if (boardOf(m.info.board).models) this.stopModel(); else void this.dev?.list();
        this.log(`Verbunden mit „${m.info.name}“ (Protokoll v${m.info.version}, ${m.info.baseRateHz} Hz, ${m.info.nSignals} Signale, ${m.info.nParams} Parameter)`);
        break;
      }
      case 'signals':
        this.signals = m.signals;
        break;
      case 'params': {
        this.renderParams(m.params);
        // Alle Signale streamen, auf ca. 200 Hz dezimiert
        const base = this.info?.baseRateHz ?? 1000;
        this.decimation = this.model ? 1 : Math.max(1, Math.round(base / TARGET_RATE_HZ)); // Modelle vom Browser: jeder Wert
        // Das eingebaute Demo-Modell der Firmware nur streamen, wenn der Gerätemonitor zu sehen ist
        this.streaming = !!this.model || this.isVisible();
        this.stream();
        this.answered('params');
        break;
      }
      case 'data': {
        const d = m.data, base = this.info?.baseRateHz ?? 1000;
        if (this.lastSeq >= 0 && d.seq !== ((this.lastSeq + 1) & 0xffff)) this.lost += (d.seq - this.lastSeq - 1) & 0xffff;
        this.lastSeq = d.seq;
        this.model?.onData(d);
        for (let j = 0; j < d.nSamples; j++) {
          this.t.push((d.tick + j * this.decimation) / base);
          for (let k = 0; k < d.nSignals; k++) this.y[k]?.push(d.values[j * d.nSignals + k]);
        }
        const tMin = this.t[this.t.length - 1] - WINDOW_S;
        let cut = 0;
        while (cut < this.t.length && this.t[cut] < tMin) cut++;
        if (cut > 1000) { this.t.splice(0, cut); this.y.forEach(s => s.splice(0, cut)); }
        break;
      }
      case 'paramValue': {
        const inp = this.panel.querySelector<HTMLInputElement>(`input[type=number][data-id="${m.id}"]`);
        if (inp && document.activeElement !== inp) inp.value = String(+m.value.toPrecision(6));
        break;
      }
      case 'ioPins': {
        // Standardfrequenzen der Timer (Arduino Mega) meldet die Firmware nicht: vom Board
        // ebenso, ob es Sensoren an I2C und 1-Wire kann (STM32G431)
        const std = this.board?.caps.std, sensors = this.board?.caps.sensors;
        const io: IoCaps = { ...m.caps, ...(std ? { std } : {}), ...(sensors ? { sensors } : {}) };
        this.io = io;
        try { this.watch.load(localStorage.getItem(this.watchKey), io); } catch { this.watch.load(null, io); }
        this.renderWatch(); this.renderDaq(); this.renderPins(); this.startLoop(); this.onChange();
        break;
      }
      case 'ioValues': {
        if (this.ready && m.tick !== 0) break; // noch von der vorigen Einrichtung
        const shown = this.watching ? this.watch : this.view;
        if (shown && m.tick !== 0) { shown.onValues(performance.now() / 1000, m.values); this.showValues(); }
        this.pins.filter(p => !p.output).forEach((p, i) => this.inputs.set(p.pin, m.values[i]));
        this.answered('ioValues');
        break;
      }
      case 'regValues': {
        const values = this.regs && fiabValues(this.regs, m.registers);
        if (!values) break;   // noch von der vorigen Einrichtung
        for (const [key, v] of values) this.inputs.set(key, v);
        this.answered('regValues');
        break;
      }
      case 'sensorValues': {
        this.answered('sensorValues');
        const name = this.board?.pinName ?? String;
        m.sensors.forEach((r, i) => {
          const c = this.sensors[i];
          if (!c) return;
          if (r.status === 0 || r.status === 1) r.values.forEach((v, k) => this.inputs.set(sensorKey(c, k), v));
          // Fehler nur beim Wechsel ins Log, nicht alle 200 ms
          if (r.status !== this.sensorState[i] && r.status > 1) this.log(`Sensor ${sensorName(c, name)}: ${sensorStatus(r.status)}`, 'warn');
          else if (r.status === 0 && (this.sensorState[i] ?? 0) > 1) this.log(`Sensor ${sensorName(c, name)} misst wieder`);
          this.sensorState[i] = r.status;
        });
        break;
      }
      case 'capture': this.onCapture?.(m); break;
      case 'daqState': this.onDaq?.(m.daq); break;
      case 'modelState':
        this.answered('modelState');
        this.model?.onState(m.running, m.tick, m.us, m.message);
        if (m.running && this.model) void this.dev?.send(encode.modelRun(MODEL_TIMEOUT_MS)).catch(() => {}); // Lebenszeichen
        break;
      case 'error': this.onCapture?.(m); this.onDaq?.(new Error(m.message)); this.ready?.fail(new Error(m.message)); this.log(`Gerätefehler ${m.code}: ${m.message}`, 'error'); break;
      default: this.log(`Unbekannte Nachricht 0x${m.msgType.toString(16)}`, 'warn');
    }
  }

  /** Zeichenschleife läuft, solange ein Gerät verbunden ist */
  private startLoop() { if (!this.looping && this.dev) { this.looping = true; this.loop(); } }
  private loop = () => {
    if (!this.dev) { this.looping = false; return; }
    const io = this.watching ? this.watch : this.view;
    if (this.isVisible() && !this.t.length && io?.t.length) {
      const t0 = io.t[io.t.length - 1] - 10;
      let i0 = 0;
      while (i0 < io.t.length && io.t[i0] < t0) i0++;
      const name = this.board?.pinName ?? String;
      drawScope(this.canvas, io.t.slice(i0).map(t => t - io.t[0]), io.y.map(s => s.slice(i0)), io.inputs().map(w => `${name(w.pin)} ${WATCH_MODES[w.mode].label}`));
    } else if (this.isVisible() && this.t.length) {
      const tMax = this.t[this.t.length - 1];
      let i0 = 0;
      while (i0 < this.t.length && this.t[i0] < tMax - WINDOW_S) i0++;
      drawScope(this.canvas, this.t.slice(i0), this.y.map(s => s.slice(i0)), this.signals.map(s => s.name));
    } else if (this.isVisible()) {
      // Ohne eingebautes Demo-Modell (STM32G431, Arduino) kommen keine Signale: sagen, was zu tun ist, statt leer zu bleiben
      const g = this.canvas.getContext('2d');
      if (g && this.canvas.clientWidth) {
        this.canvas.width = this.canvas.clientWidth; this.canvas.height = this.canvas.clientHeight;
        g.clearRect(0, 0, this.canvas.width, this.canvas.height);
        g.fillStyle = '#64748b';
        g.font = '14px system-ui, sans-serif';
        g.textAlign = 'center';
        const x = this.canvas.width / 2, y = this.canvas.height / 2;
        g.fillText(NO_SIGNALS[0], x, y - 10);
        g.fillText(NO_SIGNALS[1], x, y + 12);
      }
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private renderParams(params: ParamDesc[]) {
    this.panel.innerHTML = '<h3>Parameter</h3>';
    if (!params.length) { this.panel.insertAdjacentHTML('beforeend', `<p class="hint">${this.dev ? NO_PARAMS : NOT_CONNECTED}</p>`); this.renderWatch(); this.renderDaq(); this.renderPins(); return; }
    for (const p of params) {
      const l = document.createElement('label');
      l.className = 'tune';
      l.append(p.name);
      const range = Object.assign(document.createElement('input'), { type: 'range', min: String(p.min), max: String(p.max), step: String((p.max - p.min) / 500), value: String(p.value) });
      const num = Object.assign(document.createElement('input'), { type: 'number', min: String(p.min), max: String(p.max), step: 'any', value: String(+p.value.toPrecision(6)) });
      num.dataset.id = String(p.id);
      range.oninput = () => { num.value = String(+(+range.value).toPrecision(6)); this.dev?.setParam(p.id, +range.value); };
      num.onchange = () => { range.value = num.value; this.dev?.setParam(p.id, +num.value); };
      l.append(range, num);
      this.panel.appendChild(l);
    }
  }

  private get watchKey() { return `mp.watch.${this.board?.id ?? 'esp32s3'}`; }
  private get vref() { return this.board?.id === 'mega2560' ? 5 : 3.3; }
  /** Darf der IO-Monitor das Gerät einrichten? Nicht, solange ein Modell oder eine Aufzeichnung es braucht */
  private get busy() { return !!(this.pins.length || this.sensors.length || this.regs || this.model || this.capturing); }

  /** IO-Monitor starten (oder mit geänderter Liste neu einrichten) */
  async startWatch() {
    if (!this.dev || !this.watch.list.length) return;
    if (this.outdated) { this.onOutdated?.(this.outdated); return; }
    if (this.busy) { this.log('Das Gerät ist gerade belegt (Modell oder Aufzeichnung). Erst beenden, dann den IO-Monitor starten.', 'warn'); return; }
    this.watch.clear();
    const base = this.info?.baseRateHz ?? 1000;
    try {
      await this.ask('ioValues', [encode.ioConfig(this.watch.config(), Math.max(1, Math.round(base / TARGET_RATE_HZ)), 500)]);
    } catch (e) { this.log('IO-Monitor: ' + (e as Error).message, 'error'); return; }
    if (!this.watching) this.watching = window.setInterval(() => {
      if (this.watching && this.dev && this.watch.outputs().length) this.dev.send(encode.ioWrite(this.watch.writeValues())).catch(() => {});
    }, 100);
    this.startLoop();
    this.renderWatch();
  }
  /** release: Pins am Gerät freigeben (sonst übernimmt gleich ein Modell) */
  stopWatch(release = true) {
    if (!this.watching) return;
    clearInterval(this.watching);
    this.watching = 0;
    if (release) this.dev?.send(encode.ioConfig([], 1, 0)).catch(() => {});
    this.renderWatch();
  }

  /** Bereich „Messkarte“ (nur Geräte mit Strom-Endpunkt, STM32G431). Schritt 1: USB-Durchsatz mit Testmuster messen. */
  private renderDaq() {
    this.panel.querySelector('.daq')?.remove();
    const dev = this.dev;
    if (!(dev instanceof MtDevice) || !dev.hasStream) return;
    const box = document.createElement('div');
    box.className = 'daq';
    const head = Object.assign(document.createElement('h3'), { textContent: 'Messkarte' });
    const hint = Object.assign(document.createElement('p'), {
      className: 'hint',
      textContent: 'USB-Durchsatz messen: Das Gerät sendet 5 s lang ein Testmuster (2 × 12 Bit) so schnell es kann. Die Pins bleiben dabei unbenutzt.',
    });
    const run = Object.assign(document.createElement('button'), { textContent: 'Durchsatz messen', className: 'daq-run' });
    const out = Object.assign(document.createElement('p'), { className: 'daq-result' });
    run.disabled = this.daqBusy;
    run.onclick = async () => {
      run.disabled = true;
      try { out.textContent = await this.measureThroughput(5000, t => { out.textContent = t; }); }
      catch (e) { out.textContent = `Fehler: ${(e as Error).message}`; }
      finally { run.disabled = false; }
    };
    // Messen: beide Eingänge gleichzeitig mit fester Rate, Ergebnis als Kennwerte je Eingang
    const hint2 = Object.assign(document.createElement('p'), {
      className: 'hint',
      textContent: 'Messen an PA1 und PB2 (0…3,3 V): Strom bis 250 kHz, Block bis 472 kHz und höchstens 2688 Wertepaare.',
    });
    const rate = Object.assign(document.createElement('input'), { type: 'number', min: '1', max: '472000', value: '10000', className: 'daq-rate', title: 'Abtastrate je Eingang in Hz' });
    const secs = Object.assign(document.createElement('input'), { type: 'number', min: '0.01', step: '0.1', value: '1', className: 'daq-secs', title: 'Dauer in s' });
    const mode = document.createElement('select');
    mode.className = 'daq-mode';
    for (const [label, v] of [['Strom', DaqMode.Stream], ['Block', DaqMode.Block]] as const) {
      mode.appendChild(Object.assign(document.createElement('option'), { value: String(v), textContent: label }));
    }
    const measure = Object.assign(document.createElement('button'), { textContent: 'Messen', className: 'daq-measure' });
    const out2 = Object.assign(document.createElement('p'), { className: 'daq-measure-result' });
    measure.disabled = this.daqBusy;
    measure.onclick = async () => {
      measure.disabled = run.disabled = true;
      try {
        out2.textContent = await this.measureInputs({ rateHz: Math.round(+rate.value), seconds: +secs.value, mode: +mode.value }, t => { out2.textContent = t; });
      } catch (e) { out2.textContent = `Fehler: ${(e as Error).message}`; }
      finally { measure.disabled = run.disabled = false; }
    };
    box.append(head, hint, run, out, hint2, rate, secs, mode, measure, out2);
    this.panel.appendChild(box);
  }

  /** Misst PA1 und PB2 mit der Messkarte (Strom oder Block) und gibt Rate, Verluste und Kennwerte je Eingang als Text. */
  async measureInputs(o: { rateHz: number; seconds: number; mode: number }, progress: (text: string) => void = () => {}) {
    const dev = this.dev;
    if (!(dev instanceof MtDevice) || !dev.hasStream) throw new Error('Das Gerät hat keine Messkarte');
    if (this.daqBusy) throw new Error('Es läuft schon eine Messung');
    if (!(o.rateHz >= 1) || !(o.seconds > 0)) throw new Error('Rate und Dauer angeben');
    this.stopWatch();
    this.daqBusy = true;
    const block = o.mode === DaqMode.Block;
    const want = daqPairs(block, o.rateHz, o.seconds);
    const meter = new DaqMeter(false), stats = new DaqStats(), sleep = (t: number) => new Promise(r => setTimeout(r, t));
    let failed: Error | undefined, state: DaqState | undefined;
    dev.onStreamBlock = b => { try { for (const blk of meter.feed(b, performance.now())) stats.add(blk); } catch { meter.errors++; } };
    this.onDaq = s => { if (s instanceof Error) failed = s; else state = s; };
    try {
      await dev.send(encode.daqConfig({ rateHz: o.rateHz, inputs: 3, outputs: 0, mode: o.mode, pairs: want, oversampling: 0, sampleTime: 0 }));
      await dev.send(encode.daqStart());
      const t0 = performance.now(), limit = o.seconds * 1000 + 2000;
      while (performance.now() - t0 < limit && !failed && !meter.last) {
        await sleep(100);
        progress(`läuft … ${meter.pairs} Wertepaare`);
      }
      await dev.send(encode.daqStop());
      await sleep(200);
      for (const blk of meter.flush()) stats.add(blk);
      if (failed) throw failed;
      const v = (k: 0 | 1) => {
        const c = stats.channel(k);
        return `${daqVolts(c.mean).toFixed(3)} V (${daqVolts(c.min).toFixed(3)} … ${daqVolts(c.max).toFixed(3)})`;
      };
      const rate = state ? `${state.rateHz.toFixed(1)} Hz` : `${o.rateHz} Hz`;
      const fill = state ? `, Ring höchstens ${(state.fillPermille / 10).toFixed(0)} %` : '';
      const short = meter.last ? '' : ` (unvollständig, erwartet ${want})`;
      return `${meter.pairs} Wertepaare${short} mit ${rate}, ${daqLosses(meter)}${fill}. PA1: ${v(0)}, PB2: ${v(1)}`;
    } finally {
      dev.onStreamBlock = () => {};
      this.onDaq = undefined;
      this.daqBusy = false;
    }
  }

  /** Testmuster über den Strom-Endpunkt: Durchsatz, Verluste und Fehler. Ergebnis als Text. */
  async measureThroughput(ms: number, progress: (text: string) => void = () => {}) {
    const dev = this.dev;
    if (!(dev instanceof MtDevice) || !dev.hasStream) throw new Error('Das Gerät hat keine Messkarte');
    if (this.daqBusy) throw new Error('Es läuft schon eine Messung');
    this.stopWatch();
    this.daqBusy = true;
    const meter = new DaqMeter(true), sleep = (t: number) => new Promise(r => setTimeout(r, t));
    let failed: Error | undefined, state: DaqState | undefined;
    dev.onStreamBlock = b => { try { meter.feed(b, performance.now()); } catch { meter.errors++; } };
    this.onDaq = s => { if (s instanceof Error) failed = s; else state = s; };
    try {
      await dev.send(encode.daqConfig({ rateHz: 0, inputs: 3, outputs: 0, mode: DaqMode.Test, pairs: 0, oversampling: 0, sampleTime: 0 }));
      await dev.send(encode.daqStart());
      const t0 = performance.now();
      while (performance.now() - t0 < ms && !failed) {
        await sleep(250);
        progress(`läuft … ${(meter.bytesPerSecond / 1000).toFixed(0)} kB/s`);
      }
      await dev.send(encode.daqStop());
      await sleep(300);   // letzte Blöcke
      meter.flush();
      if (failed) throw failed;
      const fill = state ? `, Sendepuffer höchstens ${(state.fillPermille / 10).toFixed(0)} %` : '';
      return `${(meter.bytesPerSecond / 1000).toFixed(0)} kB/s = ${(meter.pairsPerSecond / 1000).toFixed(1)} kHz je Kanal `
        + `(2 × 12 Bit), ${meter.blocks} Blöcke, ${daqLosses(meter)}, Fehler im Muster: ${meter.errors}${fill}`;
    } finally {
      dev.onStreamBlock = () => {};
      this.onDaq = undefined;
      this.daqBusy = false;
    }
  }

  /** Bereich „IO-Monitor“: Pin wählen, Liste mit Werten und Bedienelementen */
  private renderWatch() {
    this.panel.querySelector('.watch')?.remove();
    if (!this.dev || !this.io) return;
    const io = this.io, name = this.board?.pinName ?? ((p: number) => String(p));
    if (this.board?.id === 'fcu') {
      const p = Object.assign(document.createElement('div'), { className: 'watch' });
      p.innerHTML = '<h3>Factory in a Box</h3><p class="hint">Sensoren und Aktuatoren gibt es als Blöcke der Gruppe „Factory in a Box“ in einem Modell; „Echtzeit“ verbindet sie mit der Anlage.</p>';
      this.panel.appendChild(p);
      return;
    }
    const box = document.createElement('div');
    box.className = 'watch';
    const head = document.createElement('h3');
    box.appendChild(head);
    if (this.view) {
      head.textContent = 'Ein- und Ausgänge des Modells';
      for (const w of this.view.list) box.appendChild(this.watchRow(w, name, false));
      this.panel.appendChild(box);
      return;
    }
    head.textContent = 'IO-Monitor';
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Pins ohne Modell beobachten und schalten. Eingänge laufen links als Verlauf.';
    box.appendChild(hint);
    // Pin und Modus wählen
    const pinSel = document.createElement('select'), modeSel = document.createElement('select');
    pinSel.className = 'watch-pin'; modeSel.className = 'watch-mode';
    const long = this.board?.pinLabel ?? name;
    for (const p of io.pins) if (IoWatch.modes(io, p.pin).length) pinSel.append(Object.assign(document.createElement('option'), { value: String(p.pin), textContent: long(p.pin) }));
    const fillModes = () => {
      modeSel.innerHTML = '';
      for (const m of IoWatch.modes(io, +pinSel.value)) modeSel.append(Object.assign(document.createElement('option'), { value: m, textContent: WATCH_MODES[m].label }));
    };
    pinSel.onchange = fillModes;
    fillModes();
    const add = Object.assign(document.createElement('button'), { textContent: 'Hinzufügen', className: 'watch-add' });
    add.onclick = () => {
      const err = this.watch.add(io, +pinSel.value, modeSel.value as WatchMode, name);
      if (err) { this.log(err, 'warn'); return; }
      this.saveWatch();
      if (this.watching) void this.startWatch(); else this.renderWatch();
    };
    const pick = document.createElement('div');
    pick.className = 'watch-pick';
    pick.append(pinSel, modeSel, add);
    box.appendChild(pick);
    for (const w of this.watch.list) box.appendChild(this.watchRow(w, name, true));
    if (this.watch.list.length) {
      const run = Object.assign(document.createElement('button'), { textContent: this.watching ? 'Stopp' : 'Start', className: 'watch-run' });
      run.onclick = () => { if (this.watching) this.stopWatch(); else void this.startWatch(); };
      box.appendChild(run);
    }
    const pins = this.panel.querySelector('.pins');
    if (pins) this.panel.insertBefore(box, pins); else this.panel.appendChild(box);
  }

  private watchRow(w: { pin: number; mode: WatchMode; value: number; freq: number }, name: (p: number) => string, edit: boolean) {
    const row = document.createElement('div');
    row.className = 'watch-row';
    row.dataset.pin = String(w.pin);
    const label = document.createElement('span');
    label.className = 'watch-label';
    label.textContent = `${name(w.pin)} ${WATCH_MODES[w.mode].label}`;
    label.title = this.board?.pinLabel(w.pin) ?? '';
    const val = document.createElement('span');
    val.className = 'watch-value';
    val.textContent = IoWatch.text(w, this.vref);
    row.append(label, val);
    if (edit && w.mode === 'do') {
      const sw = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!w.value, title: 'Ausgang ein/aus' });
      sw.onchange = () => { w.value = sw.checked ? 1 : 0; val.textContent = IoWatch.text(w, this.vref); };
      row.append(sw);
    }
    if (edit && w.mode === 'pwm') {
      const range = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '4095', step: '1', value: String(w.value), title: 'Tastgrad' });
      range.oninput = () => { w.value = +range.value; val.textContent = IoWatch.text(w, this.vref); };
      const std = !!this.io?.std;   // Arduino Mega: 0 = Arduino-Standard des Timers
      const hz = Object.assign(document.createElement('input'), { type: 'number', min: std ? '0' : '1', max: String(this.io?.maxHz ?? 40000), value: String(w.freq),
        title: std ? 'Frequenz in Hz, 0: Arduino-Standard (490 Hz, an D4/D13 977 Hz)' : 'Frequenz in Hz' });
      hz.onchange = () => { w.freq = Math.max(std ? 0 : 1, Math.round(+hz.value) || (std ? 0 : 1)); this.saveWatch(); if (this.watching) void this.startWatch(); };
      row.append(range, hz);
    }
    if (edit) {
      const del = Object.assign(document.createElement('button'), { textContent: '×', title: 'Entfernen', className: 'watch-del' });
      del.onclick = () => { this.watch.remove(w.pin); this.saveWatch(); if (this.watching && this.watch.list.length) void this.startWatch(); else { this.stopWatch(); this.renderWatch(); } };
      row.append(del);
    }
    return row;
  }

  /** Nur die Zahlen auffrischen (nicht die Bedienelemente neu bauen) */
  private showValues() {
    const list = this.watching ? this.watch.list : this.view?.list ?? [];
    for (const w of list) {
      const el = this.panel.querySelector(`.watch-row[data-pin="${w.pin}"] .watch-value`) as { textContent: string } | null;
      if (el) el.textContent = IoWatch.text(w, this.vref);
    }
  }
  private saveWatch() { try { localStorage.setItem(this.watchKey, this.watch.save()); } catch { /* ohne Speicher */ } }

  /** Pins des verbundenen Boards nach Fähigkeiten (aus IO_LIST), damit man sieht, was das Gerät kann */
  private renderPins() {
    this.panel.querySelector('.pins')?.remove();
    if (!this.dev || !this.io?.pins.length) return;
    const name = this.board?.pinName ?? ((p: number) => String(p));
    // PWM je Timer: Pins eines Timers teilen sich die Frequenz
    const pwm = this.board ? pinChoices(this.board, Cap.PWM, this.io).filter(g => g.group.startsWith('Timer')) : [];
    const rows = ([['Analog ein', Cap.AI], ['PWM', Cap.PWM], ['Digital aus', Cap.DO], ['Digital ein', Cap.DI], ['Zähler', Cap.CNT], ['Encoder', Cap.ENC]] as const)
      .flatMap(([label, cap]): (readonly [string, string[]])[] => cap === Cap.PWM && pwm.length ? pwm.map(g => [`PWM ${g.group}`, g.pins.map(p => name(p.pin))] as const)
        : [[label, this.io!.pins.filter(p => p.caps & cap).map(p => name(p.pin))] as const])
      .filter(([, list]) => list.length);
    const box = document.createElement('div');
    box.className = 'pins';
    box.innerHTML = `<h3>Pins (${this.io.pins.length})</h3>`;
    for (const [label, list] of rows) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = `${label}: ${list.join(', ')}`;
      box.appendChild(p);
    }
    this.panel.appendChild(box);
  }
}
