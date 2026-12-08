// IO-Monitor im Tab „Gerät“: einzelne Pins des Boards ohne eigenes Modell beobachten und schalten.
// Analoge und digitale Eingänge laufen als Verlauf im Monitor, digitale Ausgänge per Schalter, PWM per Schieber.
// Läuft ein Modell in Echtzeit, zeigt der Monitor dessen Ein- und Ausgänge (dieselben IO_VALUES).
import { Cap, PWM_HZ, type IoCaps } from '../engine/io';

export type WatchMode = 'ai' | 'di' | 'do' | 'pwm';
/** raw: Wert unverändert anzeigen (Servo, Zähler, Encoder, RGB im Modell) */
export interface Watch { pin: number; mode: WatchMode; value: number; freq: number; raw?: boolean }

/** Modus im Protokoll (docs/protocol.md, IO_CONFIG) und Fähigkeit, die der Pin dafür braucht */
export const WATCH_MODES: Record<WatchMode, { label: string; mode: number; cap: number; output: boolean }> = {
  ai: { label: 'Analog ein', mode: 3, cap: Cap.AI, output: false },
  di: { label: 'Digital ein (Pull-up)', mode: 5, cap: Cap.DI, output: false },
  do: { label: 'Digital aus', mode: 2, cap: Cap.DO, output: true },
  pwm: { label: 'PWM aus', mode: 4, cap: Cap.PWM, output: true },
};
/** So lange Verlauf, in s */
export const WATCH_WINDOW_S = 10;

export class IoWatch {
  list: Watch[] = [];
  t: number[] = [];
  y: number[][] = [];

  /** Anzeige der Ein- und Ausgänge eines Modells in Echtzeit (Reihenfolge wie ioPins) */
  static ofModel(pins: { pin: number; mode: number; freq: number; output: boolean }[]): IoWatch {
    const v = new IoWatch();
    v.list = pins.map(p => {
      const mode: WatchMode = p.output ? (p.mode === 4 ? 'pwm' : 'do') : p.mode === 3 ? 'ai' : 'di';
      return { pin: p.pin, mode, value: 0, freq: p.freq, raw: ![1, 2, 3, 4, 5, 6].includes(p.mode) };
    });
    v.clear();
    return v;
  }

  /** Modi, die der Pin kann */
  static modes(caps: IoCaps, pin: number): WatchMode[] {
    const c = caps.pins.find(p => p.pin === pin)?.caps ?? 0;
    return (Object.keys(WATCH_MODES) as WatchMode[]).filter(m => c & WATCH_MODES[m].cap);
  }

  /** PWM-Frequenz neuer Einträge: 0 = Standard des Boards (Arduino Mega: wie analogWrite), sonst PWM_HZ */
  static pwmHz(caps: IoCaps) { return caps.std ? 0 : PWM_HZ; }
  /** Fehlertext oder undefined */
  add(caps: IoCaps, pin: number, mode: WatchMode, name: (pin: number) => string = String): string | undefined {
    if (this.list.some(w => w.pin === pin)) return `${name(pin)} ist schon in der Liste`;
    if (!IoWatch.modes(caps, pin).includes(mode)) return `${name(pin)} kann nicht „${WATCH_MODES[mode].label}“`;
    this.list.push({ pin, mode, value: 0, freq: mode === 'pwm' ? IoWatch.pwmHz(caps) : 0 });
    this.clear();
    return undefined;
  }
  remove(pin: number) { this.list = this.list.filter(w => w.pin !== pin); this.clear(); }
  clear() { this.t = []; this.y = this.inputs().map(() => []); }

  inputs() { return this.list.filter(w => !WATCH_MODES[w.mode].output); }
  outputs() { return this.list.filter(w => WATCH_MODES[w.mode].output); }
  /** Für IO_CONFIG; Eingänge und Ausgänge je in der Reihenfolge der Liste */
  config() { return this.list.map(w => ({ pin: w.pin, mode: WATCH_MODES[w.mode].mode, freq: w.freq })); }
  /** Für IO_WRITE: Werte der Ausgänge (digital 0/1, PWM 0…4095) */
  writeValues() { return this.outputs().map(w => (w.mode === 'do' ? (w.value ? 1 : 0) : Math.max(0, Math.min(4095, Math.round(w.value))))); }

  /** Werte aus IO_VALUES (Eingänge in Listenreihenfolge) zur Zeit t in s */
  onValues(t: number, values: number[]) {
    const ins = this.inputs();
    ins.forEach((w, i) => { if (values[i] !== undefined) w.value = values[i]; });
    if (this.y.length !== ins.length) this.clear();
    this.t.push(t);
    ins.forEach((w, i) => this.y[i].push(w.value));
    let cut = 0;
    while (cut < this.t.length && this.t[cut] < t - WATCH_WINDOW_S) cut++;
    if (cut > 200) { this.t.splice(0, cut); this.y.forEach(s => s.splice(0, cut)); }
  }

  /** Anzeige des Werts: analog Rohwert und Spannung, digital 0/1, PWM in Prozent */
  static text(w: Watch, vref: number) {
    if (w.raw) return String(w.value);
    switch (w.mode) {
      case 'ai': return `${w.value} (${(w.value / 4095 * vref).toFixed(3)} V)`;
      case 'di': case 'do': return w.value ? '1' : '0';
      case 'pwm': return `${(w.value / 4095 * 100).toFixed(1)} %`;
    }
  }
  /** Speichern je Board */
  save(): string { return JSON.stringify(this.list.map(({ pin, mode, freq }) => ({ pin, mode, freq }))); }
  load(text: string | null, caps: IoCaps) {
    this.list = [];
    try {
      for (const w of JSON.parse(text ?? '[]') as Watch[])
        if (IoWatch.modes(caps, w.pin).includes(w.mode)) this.list.push({ pin: w.pin, mode: w.mode, value: 0, freq: w.freq || (w.mode === 'pwm' ? IoWatch.pwmHz(caps) : 0) });
    } catch { /* kaputt: leer */ }
    this.clear();
  }
}
