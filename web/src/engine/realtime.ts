// Modell im Takt der Uhr rechnen und dabei mit einem Gerät verbinden (Blöcke der Gruppe Hardware).
import { ioPins, toOutput, type IoPin } from './io';
import { byType } from './library';
import { SimulationError, Simulator, type SimResult } from './simulator';
import type { Model } from './model';

/** Verbundenes Gerät. Die Pins sind schon eingerichtet. */
export interface Hardware {
  readonly connected: boolean;
  /** Neuester Messwert eines Pins */
  read(pin: number): number | undefined;
  /** Werte der Ausgänge in der Reihenfolge beim Einrichten */
  write(values: number[]): void;
  /** Gibt die Pins frei. Ausgänge gehen aus. */
  release(): void;
}

/** Alles, was sich nicht im laufenden Betrieb ändern lässt. */
export const structure = (m: Model) => JSON.stringify([m.stopTime, m.step, m.solver ?? 'rk4', m.lines.map(l => [l.from, l.to]), m.blocks.map(b => {
  const tunable = b.type.startsWith('cs:') ? [] : (byType.get(b.type)?.params ?? []).filter(p => p.tunable).map(p => p.name);
  return [b.id, b.type, Object.entries(b.params).filter(([k]) => !tunable.includes(k))];
})]);

/** Laufendes Modell, im Browser oder auf dem Gerät (device-run.ts) */
export interface LiveRun {
  readonly result: SimResult;
  readonly done: boolean;
  readonly status: string;
  tick(): void;
  /** Übernimmt einstellbare Parameter. false: dafür müsste das Modell neu starten. */
  tune(m: Model): boolean;
  stop(): void;
}

export class Realtime implements LiveRun {
  private sim: Simulator;
  private steps: Generator<SimResult, void>;
  private key: string;
  private start: number;
  private next = 0;
  private outputs: IoPin[];
  result!: SimResult;
  done = false;
  /** Zeit, die der Browser nicht zum Rechnen kam (in Sekunden) */
  lost = 0;

  constructor(private model: Model, private hw: Hardware | undefined, private now: () => number, private where = '') {
    this.outputs = ioPins(model.blocks).filter(p => p.output);
    this.sim = new Simulator(model);
    this.sim.hardware = hw;
    this.steps = this.sim.steps();
    this.key = structure(model);
    this.start = now();
  }

  tune(m: Model) {
    if (structure(m) !== this.key) return false;
    this.sim.tune(m);
    return true;
  }

  /** Rechnet bis zur aktuellen Zeit. Regelmäßig aufrufen. */
  tick() {
    if (this.hw && !this.hw.connected) throw new SimulationError('Verbindung zum Gerät verloren');
    const h = this.model.step, late = (this.now() - this.start) / 1000 - this.next * h;
    // Nach einer Pause nicht mit veralteten Messwerten nachrechnen, sondern weiterlaufen
    if (late > 0.25 + h) { this.lost += late - h; this.start += (late - h) * 1000; }
    const until = (this.now() - this.start) / 1000 + 1e-9;
    while (!this.done && this.next * h <= until) {
      const r = this.steps.next();
      if (r.done) this.done = true; else { this.result = r.value; this.next++; }
    }
    if (this.hw && this.result && this.outputs.length) this.hw.write(this.outputs.map(o => {
      const y = this.result.recorded.get(o.block)!, v = y[y.length - 1];
      if (!Number.isFinite(v)) throw new SimulationError(`${o.block}: ${v} lässt sich nicht ausgeben`, o.block);
      return toOutput(o.mode, v);
    }));
  }

  get status() { return `Echtzeit: t = ${this.result.t[this.result.t.length - 1].toFixed(1)} s${this.where}${this.lost > 0.05 ? `, ${this.lost.toFixed(1)} s ausgesetzt` : ''}`; }

  stop() { this.done = true; this.hw?.release(); }
}
