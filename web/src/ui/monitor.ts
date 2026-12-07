// Monitor & Tune: Live-Signale vom Gerät anzeigen und Parameter im Betrieb verstellen.
import { MtDevice } from '../hw/webusb';
import { MtSerial } from '../hw/webserial';
import type { MtLink, Transport } from '../hw/link';
import { boardOf, type Board } from '../engine/boards';
import { encode, type DeviceMessage, type Info, type ParamDesc, type SignalDesc } from '../hw/protocol';
import { Recording, type IoCaps, type IoPin } from '../engine/io';
import type { DeviceLink, ModelEvents } from '../engine/device-run';
import type { Hardware } from '../engine/realtime';
import { drawScope } from './scope';
import { firmwareState } from '../hw/esp-flasher';
import { FIRMWARES } from '../hw/firmware-dir';

const WINDOW_S = 10;
const TARGET_RATE_HZ = 200;
const OLD_FIRMWARE = 'Die Firmware des Geräts kennt noch keine Ein- und Ausgänge. Bitte unter Gerät ▸ Firmware installieren aktualisieren.';
const NO_IO_ANSWER = 'Das Gerät hat seine Ein- und Ausgänge nicht gemeldet. Bitte Gerät trennen und neu verbinden.';

/** Steht in der Geräteauswahl nichts: meist die falsche Buchse */
const SERIAL_HINT = 'Kein Gerät gewählt. Zeigt die Auswahl nichts an: Arduino per USB anschließen; Nachbauten mit CH340 brauchen unter Windows evtl. den CH340-Treiber. Die MatPerfekt-Firmware kommt über Gerät ▸ Firmware installieren aufs Board.';
const USB_HINT = 'Kein Gerät gewählt. Zeigt die Auswahl nichts an: Das Board muss an der nativen USB-Buchse hängen („USB“ bzw. „OTG“, GPIO 19/20), nicht an „COM“/„UART“, und die MatPerfekt-Firmware haben (firmware/README.md).';
const NO_MODELS = 'Die Firmware des Geräts kann noch keine Modelle rechnen. Bitte unter Gerät ▸ Firmware installieren aktualisieren.';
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
  private sent = { key: '', at: 0, busy: false };
  private onCapture?: (m: DeviceMessage) => void;
  private ready?: { type: DeviceMessage['type']; done: () => void; fail: (e: Error) => void };
  private model?: ModelEvents;
  private settled: Promise<void> = Promise.resolve();
  lost = 0;
  private raf = 0;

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
  /** Weg der Verbindung (usb: ESP32-S3, serial: Arduino) */
  get transport(): Transport | undefined { return this.dev?.transport; }
  /** Fassung der Firmware („2026.12.6 1a2b3c4d“), fehlt bei älterer Firmware */
  get firmware() { return this.info?.firmware; }
  get rateHz() { return this.info ? this.info.baseRateHz / this.decimation : 0; }

  /**
   * Wartet auf die Pins des Geräts. Direkt nach dem Verbinden ist die Antwort auf IO_LIST noch unterwegs (Start mit
   * Verbinden in einem Klick): früher kam dann fälschlich „Firmware kennt keine Ein- und Ausgänge“.
   */
  private async ioCaps(ms = 3000) {
    for (const end = performance.now() + ms; !this.io && this.dev && performance.now() < end;) {
      if (this.info && this.info.version < 2) break; // alte Firmware ohne IO_LIST
      await new Promise(r => setTimeout(r, 20));
    }
    if (this.io) return this.io;
    throw new Error(this.info && this.info.version < 2 ? OLD_FIRMWARE : NO_IO_ANSWER);
  }

  // ---- für Modelle in Echtzeit ----
  /** Richtet die Pins ein und wartet auf die ersten Messwerte. */
  async configure(pins: IoPin[]) {
    await this.ioCaps();
    this.pins = pins;
    this.inputs.clear();
    this.sent = { key: '', at: 0, busy: false };
    await this.settled;
    const base = this.info?.baseRateHz ?? 1000;
    await this.ask('ioValues', [encode.ioConfig(pins, Math.max(1, Math.round(base / TARGET_RATE_HZ)), 500)]);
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
    if ((this.info?.version ?? 0) < 3) throw new Error(NO_MODELS);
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
    const key = values.join(), now = performance.now(), s = this.sent;
    // Auch unveränderte Werte ab und zu senden: sonst schaltet das Gerät die Ausgänge nach 0,5 s ab
    if (!this.dev || s.busy || (key === s.key && now - s.at < 100) || now - s.at < this.dev.writeGapMs) return;
    Object.assign(s, { key, at: now, busy: true });
    this.dev.send(encode.ioWrite(values)).catch(e => this.log((e as Error).message, 'error')).finally(() => (s.busy = false));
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
    if (this.pins.length) this.dev?.send(encode.ioConfig([], 1, 0)).catch(() => {}); // weg: dann schaltet das Gerät selbst ab
    this.pins = [];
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
      await dev.stop();   // falls vom letzten Mal noch gestreamt wird
      await dev.hello();
      // Erst zurück, wenn das Gerät sich gemeldet hat (Fassung, Pins): wer gleich danach startet, braucht beides.
      // Ein Arduino startet beim Öffnen neu: HELLO wiederholen, bis die Firmware nach dem Bootloader antwortet
      let again = performance.now() + 400;
      for (const end = performance.now() + (dev.resetsOnOpen ? 5000 : 3000); this.dev === dev && performance.now() < end && !(this.info && (this.io || this.info.version < 2));) {
        await new Promise(r => setTimeout(r, 20));
        if (dev.resetsOnOpen && !this.info && performance.now() > again) { again += 400; await dev.hello().catch(() => {}); }
      }
      if (this.dev === dev && !this.info && dev.resetsOnOpen) {
        this.log('Das Gerät an der seriellen Schnittstelle antwortet nicht. Ist die MatPerfekt-Firmware drauf? Gerät ▸ Firmware installieren', 'error');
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
    cancelAnimationFrame(this.raf);
    if (!this.streaming) return;
    if (mask) void this.dev?.start(this.decimation, mask);
    this.loop();
  }
  /** Gerätemonitor sichtbar oder nicht: Signale des Geräts streamen oder anhalten (ein Modell aus dem Browser streamt immer) */
  visibilityChanged() {
    const on = !!this.model || this.isVisible();
    if (!this.dev || on === this.streaming || this.pins.length || this.capturing) return;
    this.streaming = on;
    if (on) this.stream(); else { cancelAnimationFrame(this.raf); void this.dev.stop().catch(() => {}); }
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
    this.info = undefined;
    this.model = undefined;
    this.ready?.fail(new Error('Verbindung zum Gerät verloren'));
    this.io = undefined; this.pins = [];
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
        const shipped = FIRMWARES[boardOf(m.info.board).id].firmware;
        if (shipped && ['missing', 'older'].includes(firmwareState(m.info.firmware, shipped)))
          this.log(`Für das Gerät gibt es neuere Firmware (${shipped}, auf dem Gerät: ${m.info.firmware || 'ältere Fassung'}). Gerät ▸ Firmware installieren`, 'warn');
        if (m.info.version >= 2) void this.dev?.send(encode.ioList());
        if (m.info.version >= 3) this.stopModel(); else void this.dev?.list(); // ein altes Modell ist vielleicht noch geladen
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
      case 'ioPins': this.io = m.caps; this.onChange(); break;
      case 'ioValues': {
        if (this.ready && m.tick !== 0) break; // noch von der vorigen Einrichtung
        this.pins.filter(p => !p.output).forEach((p, i) => this.inputs.set(p.pin, m.values[i]));
        this.answered('ioValues');
        break;
      }
      case 'capture': this.onCapture?.(m); break;
      case 'modelState':
        this.answered('modelState');
        this.model?.onState(m.running, m.tick, m.us, m.message);
        if (m.running && this.model) void this.dev?.send(encode.modelRun(MODEL_TIMEOUT_MS)).catch(() => {}); // Lebenszeichen
        break;
      case 'error': this.onCapture?.(m); this.ready?.fail(new Error(m.message)); this.log(`Gerätefehler ${m.code}: ${m.message}`, 'error'); break;
      default: this.log(`Unbekannte Nachricht 0x${m.msgType.toString(16)}`, 'warn');
    }
  }

  private loop = () => {
    if (!this.dev) return;
    if (this.isVisible() && this.t.length) {
      const tMax = this.t[this.t.length - 1];
      let i0 = 0;
      while (i0 < this.t.length && this.t[i0] < tMax - WINDOW_S) i0++;
      drawScope(this.canvas, this.t.slice(i0), this.y.map(s => s.slice(i0)), this.signals.map(s => s.name));
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private renderParams(params: ParamDesc[]) {
    this.panel.innerHTML = '<h3>Parameter</h3>';
    if (!params.length) { this.panel.insertAdjacentHTML('beforeend', '<p class="hint">Nicht verbunden. ESP32-S3 an der nativen USB-Buchse („USB“/„OTG“, nicht „COM“/„UART“) anschließen und im Ribbon „Verbinden“ wählen.</p>'); return; }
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
}
