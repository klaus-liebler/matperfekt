// Modell im Takt der Uhr rechnen und dabei mit einem Gerät verbinden (Blöcke der Gruppe Hardware).
import { ioPins, toOutput, type IoPin } from './io';
import { sensorKeys } from './sensors';
import { fiabKeys, fiabOutputs } from './fiab';
import { byType } from './library';
import { SimulationError, trimResult, type SimResult } from './simulator';
import { applyTriggers, type TriggerState } from './trigger';
import { coreModel, request, unpack } from './sim-core';
import { BUFFER_S, keptSteps, type Model } from './model';
import { packFrames, unpackFrames, type CanFrame } from '../hw/can';
import { hub } from '../hw/can-hub';
import { powerMeter } from '../hw/power-meter';

/** Verbundenes Gerät. Die Pins sind schon eingerichtet. */
export interface Hardware {
  readonly connected: boolean;
  /** Neuester Messwert eines Pins */
  read(pin: number): number | undefined;
  /** Werte der Ausgänge in der Reihenfolge beim Einrichten (Pins bzw. Register der Factory in a Box) */
  write(values: number[]): void;
  /** Gibt die Pins frei. Ausgänge gehen aus. */
  release(): void;
}

/** Alles, was sich nicht im laufenden Betrieb ändern lässt. */
export const structure = (m: Model) => JSON.stringify([m.stopTime, m.step, m.solver ?? 'rk4', m.relTol, m.maxStep, m.lines.map(l => [l.from, l.to]), m.blocks.map(b => {
  const tunable = b.type.startsWith('cs:') ? [] : (byType.get(b.type)?.params ?? []).filter(p => p.tunable).map(p => p.name);
  return [b.id, b.type, b.ports ?? [], Object.entries(b.params).filter(([k]) => !tunable.includes(k))];
})]);

/** Für die Statuszeile: Trigger wartet oder hat ausgelöst */
export const triggerText = (s: TriggerState) => (s.armed ? ', Trigger Start wartet auf die Flanke' : s.started !== undefined ? `, Trigger bei ${+s.started.toFixed(4)} s` : '');

/** Für die Statuszeile bei Stoppzeit inf: Wie weit der Ringpuffer reicht */
export function kept(m: Model, r: SimResult) {
  if (m.stopTime !== Infinity || !r.t.length) return '';
  const span = r.t.at(-1)! - r.t[0], full = (m.buffer ?? BUFFER_S);
  return `, Speicher ${span.toFixed(0)} von ${full} s`;
}

/** Blöcke am CAN-Bus des Laufs (CanBlocks.cs, CanopenBlocks.cs, ObdBlocks.cs) */
export const CAN_BLOCKS = new Set(['CanReceive', 'CanSend', 'CanopenPdoReceive', 'CanopenPdoSend', 'CanopenSdoRead', 'ObdPidRead']);

/** Kanäle der CAN-Blöcke (Parameter Kanal) für den Kern: Eintrag 0 ist der leere Name = erster Kanal des Hubs */
export function canChannels(m: Model): string[] {
  const names = m.blocks.filter(b => CAN_BLOCKS.has(b.type)).map(b => String(b.params.Kanal ?? '').trim()).filter(Boolean);
  return ['', ...new Set(names)];
}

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

/** Lauf im Takt der Uhr: Der Kern rechnet im Worker; tick() holt die Schritte bis jetzt stückweise ab. */
export class Realtime implements LiveRun {
  result: SimResult = { t: [], scopes: new Map(), recorded: new Map() };
  done = false;
  /** Zeit, die der Browser nicht zum Rechnen kam (in Sekunden) */
  lost = 0;
  private key: string;
  private start: number;
  private next = 0;
  private pending = false;
  private error?: Error;
  private outputs: IoPin[];
  private actuators: ReturnType<typeof fiabOutputs>;
  private inputs: number[];
  private started: Promise<void>;
  private last: number;
  /** CAN (Blöcke CAN empfangen/senden): Botschaften vom Adapter seit dem letzten Schritt */
  private canIn: CanFrame[] = [];
  private canOff?: () => void;
  /** Kanalnamen zu den Kanalnummern im Kern (canChannels) */
  private canNames: string[];
  /** Block „USB-Leistungsmesser“ im Modell; beim Start kamen Messwerte: Dann darf der Lauf nicht still auf Testwerte wechseln */
  private metered: boolean;
  trigger: TriggerState = { armed: false };
  /** Fertig, wenn die letzte Anfrage beantwortet ist (für die Tests) */
  settled: Promise<void> = Promise.resolve();

  /** csharp: Quelltext der C#-Blöcke, wenn das Modell welche benutzt */
  constructor(private model: Model, private hw: Hardware | undefined, private now: () => number, private where = '', csharp = '') {
    const pins = ioPins(model.blocks);
    this.outputs = pins.filter(p => p.output);
    // dazu die Werte der Sensoren an I2C und 1-Wire, unter ihren Schlüsseln (engine/sensors.ts)
    this.inputs = [...pins.filter(p => !p.output).map(p => p.pin), ...sensorKeys(model.blocks), ...fiabKeys(model.blocks)];
    this.actuators = fiabOutputs(model.blocks);
    this.key = structure(model);
    const hasMeter = model.blocks.some(b => b.type === 'PowerMeter');
    this.metered = hasMeter && powerMeter.live;
    if (hasMeter && !this.metered) this.where += ', USB-Leistungsmesser nicht verbunden (Testwerte)';
    this.last = Math.round(model.stopTime / model.step);
    this.start = now();
    this.canNames = canChannels(model);
    this.started = request({ type: 'start', model: coreModel(model), csharp, canChannels: this.canNames.slice(1) }).then(r => {
      if (r.type === 'failed') this.error = new SimulationError(r.message);
      else if (r.header.error !== undefined) this.error = new SimulationError(r.header.error, r.header.blockId ?? undefined);
    });
    this.settled = this.started;
    if (model.blocks.some(b => CAN_BLOCKS.has(b.type)))
      // Alle Kanäle des Hubs; welche Botschaft zu welchem Block gehört, entscheidet die Kanalnummer im Kern
      this.canOff = hub.subscribe(f => { if (!f.tx && this.canIn.length < 10000) this.canIn.push(f); });
  }

  tune(m: Model) {
    if (structure(m) !== this.key) return false;
    void request({ type: 'tune', model: coreModel(m) });
    return true;
  }

  /** Rechnet bis zur aktuellen Zeit. Regelmäßig aufrufen; die Antwort des Kerns kommt beim nächsten Mal zum Zug. */
  tick() {
    if (this.error) throw this.error;
    if (this.hw && !this.hw.connected) throw new SimulationError('Verbindung zum Gerät verloren');
    if (this.metered && !this.done && !powerMeter.live) throw new SimulationError('Der USB-Leistungsmesser liefert keine Messwerte mehr');
    if (this.pending || this.done) return;
    const h = this.model.step, late = (this.now() - this.start) / 1000 - this.next * h;
    // Nach einer Pause nicht mit veralteten Messwerten nachrechnen, sondern weiterlaufen
    if (late > 0.25 + h) { this.lost += late - h; this.start += (late - h) * 1000; }
    const until = (this.now() - this.start) / 1000 + 1e-9;
    let steps = 0;
    while (this.next + steps <= this.last && (this.next + steps) * h <= until) steps++;
    if (!steps) return;
    const pins = this.hw ? this.inputs.flatMap(p => { const v = this.hw!.read(p); return v === undefined ? [] : [p, v]; }) : [];
    if (this.metered) pins.push(...powerMeter.read());
    const can = packFrames(this.routed(this.canIn), f => Number(f.ch));
    this.canIn = [];
    this.pending = true;
    this.settled = this.started.then(() => (this.error ? undefined : request({ type: 'advance', steps, pins, can }))).then(r => {
      this.pending = false;
      if (!r || this.done) return;
      try {
        if (r.type === 'failed') throw new SimulationError(r.message);
        unpack(r.header, r.data, this.result);
        this.trigger = applyTriggers(this.model, this.result);
        trimResult(this.result, keptSteps(this.model));
        this.next += r.header.n;
        // Fertig: Stoppzeit erreicht oder Trigger Stop
        if (this.next > this.last || r.header.done) this.done = true;
        this.write();
        if (r.can) this.send(unpackFrames(r.can, this.canNames));
      } catch (e) { this.error = e as Error; }
    });
  }

  /** Je Botschaft vom Hub eine Kopie für jede passende Kanalnummer im Kern (ch enthält dann die Nummer) */
  private routed(frames: CanFrame[]): CanFrame[] {
    const first = hub.channel()?.name, r: CanFrame[] = [];
    for (const f of frames)
      this.canNames.forEach((n, i) => { if (n === f.ch || (n === '' && f.ch === first)) r.push({ ...f, ch: String(i) }); });
    return r;
  }

  /** Was die Blöcke CAN senden geschickt haben, auf den Bus; ohne Adapter am Kanal bleibt es in der Simulation */
  private send(frames: CanFrame[]) {
    for (const f of frames) {
      if (!hub.channel(f.ch ?? '')?.adapter.open) continue;
      hub.send(f).catch(e => { this.error = new SimulationError(`CAN senden: ${(e as Error).message}`); });
    }
  }

  private write() {
    if (!this.hw || !(this.outputs.length || this.actuators.length)) return;
    const last = (block: string) => {
      const y = this.result.recorded.get(block)!, v = y[y.length - 1];
      if (!Number.isFinite(v)) throw new SimulationError(`${block}: ${v} lässt sich nicht ausgeben`, block);
      return v;
    };
    this.hw.write([...this.outputs.map(o => toOutput(o.mode, last(o.block))), ...this.actuators.flatMap(o => o.actuator.encode(last(o.block)))]);
  }

  get status() {
    return `Echtzeit: t = ${(this.result.t.at(-1) ?? 0).toFixed(1)} s${triggerText(this.trigger)}${kept(this.model, this.result)}${this.where}${this.lost > 0.05 ? `, ${this.lost.toFixed(1)} s ausgesetzt` : ''}`;
  }

  stop() {
    if (!this.done) void request({ type: 'stop' });
    this.done = true;
    this.canOff?.();
    this.hw?.release();
  }
}
