// Monitor & Tune: Live-Signale vom Gerät anzeigen und Parameter im Betrieb verstellen.
import { MtDevice } from '../hw/webusb';
import type { DeviceMessage, Info, ParamDesc, SignalDesc } from '../hw/protocol';
import { drawScope } from './scope';

const WINDOW_S = 10;
const TARGET_RATE_HZ = 200;

export class Monitor {
  private dev?: MtDevice;
  private info?: Info;
  private signals: SignalDesc[] = [];
  private decimation = 1;
  private t: number[] = [];
  private y: number[][] = [];
  private lastSeq = -1;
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
  get rateHz() { return this.info ? this.info.baseRateHz / this.decimation : 0; }

  async connect() {
    if (!MtDevice.supported()) { this.log('WebUSB wird nicht unterstützt. Bitte Chrome oder Edge über https:// oder localhost verwenden.', 'error'); return; }
    try {
      const dev = await MtDevice.request();
      this.dev = dev;
      dev.onMessage = m => this.onMessage(m);
      dev.onClose = () => this.closed();
      await dev.stop();   // falls vom letzten Mal noch gestreamt wird
      await dev.hello();
      await dev.list();
      this.onChange();
    } catch (e) {
      // Abbruch der Geräteauswahl ist kein Fehler
      if ((e as Error).name !== 'NotFoundError') this.log('Hardware: ' + (e as Error).message, 'error');
    }
  }

  async disconnect() { await this.dev?.close(); this.closed(); }

  private closed() {
    if (!this.dev) return;
    this.dev = undefined;
    cancelAnimationFrame(this.raf);
    this.info = undefined;
    this.renderParams([]);
    this.log('Hardware getrennt.');
    this.onChange();
  }

  private onMessage(m: DeviceMessage) {
    switch (m.type) {
      case 'info':
        this.info = m.info;
        this.onChange();
        this.log(`Verbunden mit „${m.info.name}“ (Protokoll v${m.info.version}, ${m.info.baseRateHz} Hz, ${m.info.nSignals} Signale, ${m.info.nParams} Parameter)`);
        break;
      case 'signals':
        this.signals = m.signals;
        break;
      case 'params': {
        this.renderParams(m.params);
        // Alle Signale streamen, auf ca. 200 Hz dezimiert
        const base = this.info?.baseRateHz ?? 1000;
        this.decimation = Math.max(1, Math.round(base / TARGET_RATE_HZ));
        const mask = this.signals.reduce((a, s) => a | (1 << s.id), 0) >>> 0;
        this.t = []; this.y = this.signals.map(() => []); this.lastSeq = -1; this.lost = 0;
        this.dev?.start(this.decimation, mask);
        this.loop();
        break;
      }
      case 'data': {
        const d = m.data, base = this.info?.baseRateHz ?? 1000;
        if (this.lastSeq >= 0 && d.seq !== ((this.lastSeq + 1) & 0xffff)) this.lost += (d.seq - this.lastSeq - 1) & 0xffff;
        this.lastSeq = d.seq;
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
      case 'error': this.log(`Gerätefehler ${m.code}: ${m.message}`, 'error'); break;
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
    if (!params.length) { this.panel.insertAdjacentHTML('beforeend', '<p class="hint">Nicht verbunden. ESP32-S3 per USB anschließen und im Ribbon „Verbinden“ wählen.</p>'); return; }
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
