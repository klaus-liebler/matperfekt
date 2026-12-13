// Modell, das auf dem Gerät rechnet. Der Browser zeigt nur die Signale aus "To Workspace" und verstellt Parameter.
import type { DataFrame } from '../hw/protocol';
import { deviceModel, type DeviceModel, type DeviceParam } from './device-model';
import type { IoCaps } from './io';
import { keptSteps, type Model } from './model';
import { kept, structure, triggerText, type LiveRun } from './realtime';
import { applyTriggers, type TriggerState } from './trigger';
import { SimulationError, trimResult, type SimResult } from './simulator';

export interface ModelEvents {
  onData(d: DataFrame): void;
  /** Meldung vom Gerät, etwa fünfmal je Sekunde */
  onState(running: boolean, tick: number, us: number, message: string): void;
}
export interface DeviceLink {
  readonly connected: boolean;
  readonly io?: IoCaps;
  /** Lädt das Modell und startet es. */
  runModel(image: Uint8Array, events: ModelEvents): Promise<void>;
  stopModel(): void;
  setParam(id: number, value: number): void;
}

export class DeviceRun implements LiveRun, ModelEvents {
  result: SimResult = { t: [], scopes: new Map(), recorded: new Map() };
  done = false;
  private key: string;
  private device: DeviceModel;
  private values = new Map<string, number>();
  /** Je Signal: die Reihen, in die es gehört */
  private series: number[][][];
  private lines: number[][] = [];
  private next = 0;
  private lost = 0;
  private time = 0;
  private us = 0;
  /** Größte Rechenzeit je Schritt im ganzen Lauf, µs */
  usMax = 0;
  private error?: string;

  constructor(private model: Model, private link: DeviceLink) {
    this.device = deviceModel(model, link.io);
    this.key = structure(model);
    for (const p of [...this.device.params, ...this.device.fixed]) this.values.set(p.name, p.value);
    const source = (id: string, port = 0) => { const l = model.lines.filter(l => l.to.block === id && l.to.port === port).at(-1); return l && `${l.from.port} ${l.from.block}`; };
    this.series = this.device.recorders.map(id => { const y: number[] = []; this.result.recorded.set(id, y); return [y]; });
    // Scopes zeigen, was auch in den Workspace geht. Alles andere kommt nicht vom Gerät.
    for (const b of model.blocks) if (b.type === 'Scope' || b.type === 'XYGraph') {
      const ports = model.lines.filter(l => l.to.block === b.id).map(l => l.to.port);
      this.result.scopes.set(b.id, Array.from({ length: Math.max(0, ...ports) + 1 }, (_, port) => {
        const y: number[] = [], from = source(b.id, port), k = from ? this.device.recorders.findIndex(id => source(id) === from) : -1;
        if (k >= 0) this.series[k].push(y); else this.lines.push(y);
        return y;
      }));
    }
  }

  trigger: TriggerState = { armed: false };
  /** Alles ab Schritt k weg */
  private cut(k: number) {
    const seen = new Set<number[]>();
    for (const y of [this.result.t, ...[...this.result.scopes.values()].flat(), ...this.result.recorded.values()]) if (!seen.has(y)) { seen.add(y); y.length = k; }
  }
  /** Zahl der Scope-Eingänge ohne Daten */
  get hidden() { return this.lines.length; }
  start() { return this.link.runModel(this.device.image, this); }

  onData(d: DataFrame) {
    if (this.done) return;
    this.lost += Math.max(0, d.tick - this.next);
    this.next = d.tick + d.nSamples;
    for (let j = 0; j < d.nSamples; j++) {
      const t = (d.tick + j) * this.model.step;
      if (t > this.model.stopTime + 1e-9) break;
      this.result.t.push(t);
      for (let k = 0; k < d.nSignals; k++) for (const y of this.series[k]) y.push(d.values[j * d.nSignals + k]);
      for (const y of this.lines) y.push(NaN);
    }
    this.trigger = applyTriggers(this.model, this.result);
    trimResult(this.result, keptSteps(this.model));
    // Trigger Stop: Das Gerät meldet 1, der Lauf ist zu Ende (Werte danach zählen nicht)
    if (this.trigger.stopped !== undefined) { const k = this.result.t.findIndex(t => t > this.trigger.stopped! + 1e-9); if (k > 0) this.cut(k); this.stop(); return; }
    this.reached(this.next);
  }
  onState(running: boolean, tick: number, us: number, message: string) {
    if (this.done) return;
    this.us = us;
    this.usMax = Math.max(this.usMax, us);
    if (!running && message) this.error = message;
    // Im Lauf: Hinweis des Geräts (Sensor antwortet nicht …) in der Statuszeile, bis er weg ist
    this.note = running ? message : '';
    if (!this.device.recorders.length) this.reached(tick);
  }
  private reached(tick: number) {
    this.time = Math.max(0, tick - 1) * this.model.step;
    if (this.time >= this.model.stopTime - 1e-9) this.stop();
  }

  /** Hinweis des Geräts im Lauf, z. B. „Sensor 2 antwortet nicht“ */
  private note = '';
  get status() {
    return `Auf dem Gerät: t = ${this.time.toFixed(1)} s${triggerText(this.trigger)}${kept(this.model, this.result)}, ${this.us} µs Rechenzeit je Schritt (${this.load})${this.lost ? `, ${this.lost} Werte verloren` : ''}${this.note ? `. ${this.note}` : ''}`;
  }
  /** Auslastung: größte Rechenzeit je Schritt im Verhältnis zur Schrittweite */
  get load() { return `höchstens ${this.usMax} µs, ${loadPercent(this.usMax, this.model.step)} % der Schrittweite`; }

  tick() {
    if (this.done) return;
    if (!this.link.connected) throw new SimulationError('Verbindung zum Gerät verloren');
    if (this.error) throw new SimulationError(`Gerät: ${this.error}`);
  }

  tune(m: Model) {
    if (structure(m) !== this.key) return false;
    const next = deviceModel(m, this.link.io), changed = (p: DeviceParam) => p.value !== this.values.get(p.name);
    if (next.fixed.some(changed)) return false;
    const list = next.params.map((p, id) => ({ ...p, id })).filter(changed);
    // Das Gerät kennt die Grenzen vom Start
    if (list.some(p => p.value < this.device.params[p.id].min || p.value > this.device.params[p.id].max)) return false;
    for (const p of list) { this.link.setParam(p.id, p.value); this.values.set(p.name, p.value); }
    return true;
  }

  stop() {
    if (this.done) return;
    this.done = true;
    this.link.stopModel();
  }
}

/** Anteil der Schrittweite in Prozent, den das Gerät zum Rechnen braucht (ab 90 % über 20 Schritte hält es an) */
export const loadPercent = (us: number, step: number) => { const p = us / (step * 1e6) * 100; return p < 10 ? +p.toFixed(1) : Math.round(p); };
