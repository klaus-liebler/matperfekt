// Macht aus einem Modell das Binärbild für den Interpreter auf dem Gerät (firmware/common/mp_model.c, Format: docs/protocol.md).
import { ESP32S3, ioPins, ioProblems, type IoCaps } from './io';
import { knobOf, limit } from './knob';
import { byType, tfCoeffs, zpkTf } from './library';
import { sumSigns } from './sum-round';
import { loggedOutports, outportName } from './submodel';
import { ptnOf } from './ptn';
import { DISPLAYS } from './displays';
import { TRIGGERS } from './trigger';
import { splineM } from './lookup';
import { expandSignal } from './signal-editor';
import type { Model } from './model';
import { Graph, SimulationError, type Node } from './simulator';
import { chipById, isSensor, sensorList, sensorOf, sensorSlot } from './sensors';

/** Höchstgrenzen des Protokolls (firmware/common/mt_protocol.h) */
const MAX_SIGNALS = 32, MAX_PAYLOAD = 1024, MAX_NAME = 29, MAX_IMAGE = 65535;
const NONE = 0xffff;

interface Code {
  id: number; params?: string[]; /** Variante je nach Parametern */ pick?(n: Node): Code; /** Zahl der Quellen, falls fest (sonst die Eingänge des Blocks) */ inputs?: number; values?(n: Node, pin: number): number[]; vector?(n: Node): number[];
  /** Eigene C#-Blöcke: immer drei Quellen, vor den Parametern ihre Zahl, statt Zahlen Bytecode */
  csharp?: number[];
}
const CS_TYPE = 39;
/** Sensor an I2C oder 1-Wire: je Wert ein Block dieses Typs (Parameter: Sensor, Wert) */
const SENSOR_TYPE = 61;
/** Eigener C#-Block: Bytecode aus dotnet/MatPerfekt.Compiler/DeviceCode.cs für firmware/common/mp_vm.c */
function csharpCode(n: Node): Code {
  const d = n.bt.device;
  if (!d?.program) throw new Error(d?.error ?? 'Kein Code für das Gerät. Bitte die C#-Blöcke neu kompilieren');
  return { id: CS_TYPE, params: n.bt.params.map(p => p.name), csharp: d.program };
}
const PID_PARAMS = ['Kp', 'Ki', 'Kd', 'N', 'Struktur', 'Tn', 'Tv', 'I_aktiv', 'D_aktiv', 'AntiWindup', 'I_min', 'I_max', 'u_min', 'u_max', 'T1'];
/** −1: Diesen Parameter gibt es nur beim anderen Regler. */
const PID_CODE: Code = { id: 22, params: PID_PARAMS, values: n => PID_PARAMS.map(k => n.p[k] ?? -1) };
/** 2-DOF: Sollwert und Istwert, dazu Eingang und die Gewichte b, c */
const PID2_PARAMS = [...PID_PARAMS, 'Eingang', 'b', 'c'];
const PID2_CODE: Code = { id: 44, params: PID2_PARAMS, values: n => PID2_PARAMS.map(k => n.p[k] ?? -1) };
/** Übertragungsfunktion für mp_model.c (Typ 21): b0, bj − aj·b0, aj */
function tfVector(num: number[], den: number[]) { const { a, b } = tfCoeffs(num, den); return [b[0], ...a.slice(1).map((aj, j) => b[j + 1] - aj * b[0]), ...a.slice(1)]; }
/** Zustandsraum: A (zeilenweise) B C D x0; die Größen prüft der Simulationskern */
function ssVector(n: Node) { const k = n.v.B.length, x0 = n.v.Anfangszustand.length ? n.v.Anfangszustand : new Array(k).fill(0); return [...n.v.A, ...n.v.B, ...n.v.C, n.v.D[0] ?? 0, ...x0]; }
/** Nummer und Parameter jedes Blocks wie in mp_model.c */
const CODE: Record<string, Code> = {
  Sine: { id: 0, params: ['Amplitude', 'Frequenz_Hz', 'Phase_rad', 'Offset'] },
  Step: { id: 1, params: ['Zeit', 'Endwert', 'Anfangswert'] },
  Ramp: { id: 2, params: ['Steigung', 'Startzeit', 'Anfangswert'] },
  Pulse: { id: 3, params: ['Amplitude', 'Periode', 'Breite_Prozent', 'Verzoegerung'] },
  Constant: { id: 4, params: ['Wert'] },
  VariableValue: { id: 4, params: ['Startwert'], values: n => [limit(knobOf(n.p), n.p.Startwert)] },
  // Schalter: eine Konstante, die zwischen Aus und Ein wechselt (Parameter „Startwert“ trägt den Ausgang)
  Toggle: { id: 4, params: ['Startwert'], values: n => [n.p.Startwert ? n.p.Ein : n.p.Aus] },
  Clock: { id: 5 },
  Noise: { id: 6, params: ['Standardabweichung', 'Mittelwert', 'Abtastzeit', 'Startwert_Zufall'] },
  FromWorkspace: { id: 7, vector: n => n.v.Daten },
  Gain: { id: 8, params: ['K'] },
  SubIn: { id: 8, values: () => [1] }, SubOut: { id: 8, values: () => [1] },
  Sum: { id: 9, params: ['Vorzeichen2'], pick: n => { if (n.p.Vorzeichen3) throw new Error('Summe mit drei Eingängen läuft noch nicht auf dem Gerät (zwei Summen hintereinander verwenden)'); return { id: 9, params: ['Vorzeichen2'] }; } },
  // Runder Summierer: auf dem Gerät wie die Summe mit zwei Eingängen (erster mit +)
  SumRound: { id: 9, pick: n => {
    const signs = sumSigns(n.s?.Operatoren ?? '+ -');
    if (signs.length !== 2 || signs[0] !== 1) throw new Error('Runde Summe läuft auf dem Gerät nur mit zwei Eingängen und + am ersten („+ -“ oder „+ +“)');
    return { id: 9, values: () => [signs[1]] };
  } },
  Product: { id: 10 }, Abs: { id: 11 }, Sqrt: { id: 12 },
  Switch: { id: 13, params: ['Schwelle'] },
  Saturation: { id: 14, params: ['Min', 'Max'] },
  DeadZone: { id: 15, params: ['Start', 'Ende'] },
  Relay: { id: 16, params: ['Ein_ab', 'Aus_ab', 'Wert_Ein', 'Wert_Aus'] },
  RateLimiter: { id: 17, params: ['Steigend', 'Fallend'] },
  PT1: { id: 19, params: ['K', 'T'] },
  DT1: { id: 20, params: ['K', 'T'] },
  TransferFcn: { id: 21, vector: n => tfVector(n.v.Zaehler, n.v.Nenner) },
  ZeroPole: { id: 21, vector: n => { const { num, den } = zpkTf(n); return tfVector(num, den); } },
  StateSpace: { id: 56, vector: ssVector },
  Integrator: { id: 18, params: ['Startwert'], pick: n => (n.p.Reset > 0 ? { id: 57, params: ['Startwert', 'Reset'] } : { id: 18, params: ['Startwert'] }) },
  DiscreteTransferFcn: { id: 58, params: ['Abtastzeit'], vector: n => { const { a, b } = tfCoeffs(n.v.Zaehler, n.v.Nenner); return [...b, ...a.slice(1)]; } },
  DiscreteStateSpace: { id: 59, params: ['Abtastzeit'], vector: ssVector },
  PID: { ...PID_CODE, pick: n => (n.p.Eingang === 1 ? PID2_CODE : PID_CODE) }, PIDT1: { ...PID_CODE, pick: n => (n.p.Eingang === 1 ? PID2_CODE : PID_CODE) },
  TransportDelay: { id: 23, params: ['Totzeit', 'Anfangswert'] },
  UnitDelay: { id: 24, params: ['Abtastzeit', 'Anfangswert'] },
  ZOH: { id: 25, params: ['Abtastzeit'] },
  RateTransition: { id: 25, params: ['Abtastzeit'] }, // auf dem Raster der Schrittweite dasselbe wie das Halteglied
  DiscreteIntegrator: { id: 26, params: ['K', 'Abtastzeit', 'Anfangswert'] },
  // Mit einem Eingang bleibt die zweite Quelle offen (0)
  StopSimulation: { id: 41, values: () => [3, 0, 0, 0] },   // Trigger Stop mit Flanke 3: jeder Wert ungleich 0
  MinMax: { id: 45, inputs: 8, params: ['Funktion', 'Eingaenge'] },
  Divide: { id: 46 },
  RelationalOperator: { id: 47, params: ['Operator'], values: n => [n.p.Operator, 0] },
  CompareToConstant: { id: 47, inputs: 2, params: ['Operator', 'Konstante'] },
  LogicalOperator: { id: 48, inputs: 8, params: ['Operator', 'Eingaenge'] },
  Quantizer: { id: 49, params: ['Intervall'] },
  Backlash: { id: 50, params: ['Totgang', 'Anfangswert'] },
  ManualSwitch: { id: 51, params: ['Stellung'] },
  MultiportSwitch: { id: 52, inputs: 8, params: ['Eingaenge', 'Zaehlung'] },
  Derivative: { id: 53 },
  PwmGenerator: { id: 54, params: ['Frequenz_Hz', 'Amplitude', 'Eingang'] },
  RepeatingSequence: { id: 55, vector: n => n.v.Zeiten.flatMap((t, i) => [t, n.v.Werte[i] ?? 0]) },
  // Signalverlauf rechnet das Gerät als Wiederholte Folge (ohne eigenen Blocktyp in der Firmware)
  SignalEditor: { id: 55, vector: n => { const s = expandSignal(n.v.Zeiten, n.v.Werte, n.p.Interpolation === 1, n.p.Ende); return s.t.flatMap((t, i) => [t, s.y[i]]); } },
  DiscretePID: { id: 43, inputs: 2, params: ['Eingang', 'Kp', 'Ki', 'Kd', 'N', 'b', 'c', 'Abtastzeit', 'Methode', 'Begrenzung', 'u_min', 'u_max', 'AntiWindup', 'Kb'] },
  DigitalIn: { id: 27, values: (n, pin) => [pin, n.p.Invertiert ? 1 : 0] },
  Lookup: { id: 30, params: ['Interpolation', 'Extrapolation'], vector: n => [...n.v.X, ...n.v.Y, ...(n.p.Interpolation === 2 ? splineM(n.v.X, n.v.Y) : n.v.X.map(() => 0))] },
  PTn: { id: 31, params: ['K'], values: n => { const q = ptnOf(n.p); return [n.p.K, q.n, q.T, q.Tt]; } },
  IntegratorLimited: { id: 32, params: ['Startwert', 'Min', 'Max'] },
  PT1T2: { id: 33, params: ['K', 'T1', 'T2'] },
  PT2: { id: 34, params: ['K', 'D', 'w0'] },
  ThreePoint: { id: 35, params: ['Ansprechwert', 'Hysterese', 'Wert'] },
  Preload: { id: 36, params: ['Vorlast'] },
  ActuatorRate: { id: 37, params: ['Stellzeit', 'Min', 'Max', 'Startwert'] },
  ActuatorMotor: { id: 38, params: ['Stellzeit', 'Min', 'Max', 'Startwert'] },
  Comparator: { id: 9, values: () => [-1] },   // wie Summe mit Vorzeichen −1
  AdcSampling: { id: 29, params: ['Min', 'Max', 'Bits', 'Abtastintervall'] },
  // Ausgang: 0, bis die Flanke kommt (Trigger Stop: nach dem Nachlauf), dann 1. Geht als Signal an den Browser (engine/trigger.ts).
  TriggerStart: { id: 40, params: ['Flanke', 'Schwelle', 'Hysterese', 'Vorlauf'] },
  TriggerStop: { id: 41, params: ['Flanke', 'Schwelle', 'Hysterese', 'Nachlauf'] },
  MathFcn: { id: 42, params: ['Funktion'], pick: n => { if (n.p.Funktion > 11) throw new Error('floor, ceil und round laufen noch nicht auf dem Gerät'); return { id: 42, params: ['Funktion'] }; } },
  EncoderIn: { id: 60, params: ['', 'Faktor'], values: (n, pin) => [pin, n.p.Faktor] },
  AnalogIn: { id: 28, params: ['', 'Min', 'Max'], values: (n, pin) => [pin, n.p.Min, n.p.Max] },
};
/** Anzeigen und FFT-Senke: bekommen ihr Signal wie „To Workspace“ */
const SHOWN = new Set([...DISPLAYS, 'Spectrum'].filter(t => t !== 'RgbLed'));
/** Die RGB-LED leuchtet auf dem Gerät selbst und schickt kein Signal */
const SINKS = new Set(['Scope', 'XYGraph', 'ToWorkspace', 'DigitalOut', 'PwmOut', 'Servo', 'RgbLed', 'Terminator', ...SHOWN]);

class Writer {
  bytes: number[] = [];
  private put(size: number, f: (v: DataView) => void) { const v = new DataView(new ArrayBuffer(size)); f(v); this.bytes.push(...new Uint8Array(v.buffer)); }
  u8(x: number) { this.bytes.push(x & 255); }
  u16(x: number) { this.put(2, v => v.setUint16(0, x, true)); }
  u32(x: number) { this.put(4, v => v.setUint32(0, x, true)); }
  f32(x: number) { this.put(4, v => v.setFloat32(0, finite(x), true)); }
  f64(x: number) { this.put(8, v => v.setFloat64(0, finite(x), true)); }
  text(s: string) { const b = new TextEncoder().encode(s); this.u8(b.length); this.bytes.push(...b); }
}

function finite(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(Math.fround(v))) throw new Error('Parameter ist keine Zahl oder zu groß');
  return v;
}
/** Kürzt auf höchstens MAX_NAME Byte, ohne ein Zeichen zu zerschneiden. */
function short(s: string) { while (new TextEncoder().encode(s).length > MAX_NAME) s = [...s].slice(0, -1).join(''); return s; }

export interface DeviceParam { name: string; value: number; min: number; max: number }
export interface DeviceModel {
  image: Uint8Array;
  /** Blöcke "To Workspace" in der Reihenfolge der Signale */
  recorders: string[];
  /** Im Betrieb verstellbar, in der Reihenfolge ihrer Nummern */
  params: DeviceParam[];
  /** Für diese reicht der Platz im Protokoll nicht: Sie behalten ihren Wert. */
  fixed: DeviceParam[];
}

/** model: mit ausgerechneten Parametern */
export function deviceModel(model: Model, caps: IoCaps = ESP32S3): DeviceModel {
  const ms = Math.round(model.step * 1000);
  if (model.solver === 'ode45') throw new SimulationError('Auf dem Gerät rechnet nur ein Solver mit fester Schrittweite (Runge-Kutta, Heun oder Euler), nicht ode45');
  if (!(ms >= 1) || Math.abs(model.step * 1000 - ms) > 1e-9 || 1000 % ms) throw new SimulationError('Auf dem Gerät muss die Schrittweite 1, 2, 4, 5, 8, 10, 20, 25, 40, 50, 100 … Millisekunden sein');
  const foreign = model.blocks.find(b => !SINKS.has(b.type) && !Object.hasOwn(CODE, b.type) && !b.type.startsWith('cs:') && !isSensor(b.type));
  if (foreign) throw new SimulationError(foreign.type === 'Mux' || foreign.type === 'Demux'
    ? `${foreign.id}: Vektorsignale (Mux, Demux) laufen noch nicht auf dem Gerät`
    : foreign.type === 'CharacteristicSweep' ? `${foreign.id}: Kennlinie messen geht nur in Echtzeit (Doppelklick auf den Block, Start)` : `${foreign.id}: Dieser Block läuft nicht auf dem Gerät`, foreign.id);
  const unknown = model.blocks.find(b => b.type.startsWith('cs:') && !byType.has(b.type));
  if (unknown) throw new SimulationError(`${unknown.id}: Eigene C#-Blöcke erst kompilieren (Tab mit den .blocks.cs)`, unknown.id);
  const [problem] = ioProblems(model.blocks, caps);
  if (problem) throw new SimulationError(`${problem[0]}: ${problem[1]}`, problem[0]);

  // Die Werte der Parameter prüft der Simulationskern (validate in sim-core.ts), bevor das Modell aufs Gerät geht
  const { nodes, order } = new Graph(model), pins = ioPins(model.blocks), w = new Writer(), sensors = sensorList(model.blocks);
  // Ein Sensor-Block hat mehrere Ausgänge, ein Block auf dem Gerät einen: je Wert ein Block (Typ 61), hintereinander
  const blocks = order.filter(n => !SINKS.has(n.bt.type)), index = new Map<Node, number>();
  let count = 0;
  for (const n of blocks) { index.set(n, count); count += isSensor(n.bt.type) ? n.no : 1; }
  const source = (n: Node, port: number) => { const s = n.src[port]; return s ? index.get(s.node)! + (isSensor(s.node.bt.type) ? s.port : 0) : NONE; };
  if (count >= NONE) throw new SimulationError('Zu viele Blöcke für das Gerät');
  if (pins.length > 32) throw new SimulationError('Höchstens 32 Hardware-Kanäle (eine RGB-LED zählt drei)');

  w.u8(1);
  w.u8({ rk4: 0, heun: 1, euler: 2 }[model.solver ?? 'rk4']);
  w.u16(ms); w.u16(count); w.u8(pins.length);
  for (const q of pins) { w.u8(q.pin); w.u8(q.mode); w.u32(q.freq); w.u16(q.output ? source(nodes.find(n => n.id === q.block)!, q.port ?? 0) : NONE); }

  const tunable: (DeviceParam & { block: number; param: number; knob: boolean })[] = [];
  const links: { block: number; param: number; source: number }[] = [];
  for (const n of blocks) {
    const i = index.get(n)!;
    if (isSensor(n.bt.type)) {
      const slot = sensorSlot(sensors, sensorOf(model.blocks.find(b => b.id === n.id)!)!), k = chipById(sensors[slot].chip)?.values.length ?? 0;
      if (k !== n.no) throw new SimulationError(`${n.id}: Zahl der Ausgänge passt nicht zum Chip`, n.id);
      for (let j = 0; j < k; j++) { w.u8(SENSOR_TYPE); w.f64(slot); w.f64(j); }
      continue;
    }
    try {
      const base = CODE[n.bt.type] ?? csharpCode(n), code = base.pick?.(n) ?? base, names = code.params ?? [];
      const values = code.values?.(n, pins.findIndex(p => p.block === n.id)) ?? names.map(k => n.p[k]);
      w.u8(code.id);
      for (let k = 0; k < (code.csharp ? 3 : code.inputs ?? n.ni - (n.ports?.length ?? 0)); k++) w.u16(source(n, k));
      // Herausgeführte Parameter: Signal statt Einstellwert, nicht verstellbar (Abschnitt links am Ende)
      for (const [j, name] of (n.ports ?? []).entries()) {
        const param = names.indexOf(name);
        if (param < 0) throw new Error(`Parameter ${name} lässt sich auf dem Gerät nicht als Eingang herausführen`);
        links.push({ block: i, param, source: source(n, n.ni - n.ports!.length + j) });
      }
      if (code.csharp) {
        if (values.length > 255) throw new Error('Höchstens 255 Parameter');
        w.u8(values.length);
      }
      values.forEach(v => w.f64(v));
      if (code.csharp) { w.u16(code.csharp.length); w.bytes.push(...code.csharp); }
      if (code.vector) {
        const v = code.vector(n);
        if (v.length >= 8192) throw new Error('Zu viele Werte für das Gerät: höchstens 4095 Zeitpunkte');
        if (!v.length) throw new Error('Keine Daten');
        w.u16(v.length);
        v.forEach(x => w.f32(x));
      }
      for (const d of n.bt.params) {
        const param = names.indexOf(d.name);
        if (!d.tunable || param < 0 || d.when?.(n.p) === false || n.ports?.includes(d.name)) continue;
        const v = values[param], reach = Math.abs(v) * 10 || 10, knob = n.bt.type === 'VariableValue' || n.bt.type === 'Toggle';
        // Zeitkonstanten dürfen nicht 0 werden
        const [min, max] = n.bt.type === 'Toggle' ? [Math.min(n.p.Ein, n.p.Aus), Math.max(n.p.Ein, n.p.Aus)] : knob ? [n.p.Min, n.p.Max] : d.check ? [0, 1] : [['T', 'Tn', 'T1', 'T2', 'w0'].includes(d.name) ? v / 100 : v > 0 ? 0 : -reach, v < 0 ? 0 : reach];
        tunable.push({ name: knob ? n.id : `${n.id}.${d.name}`, value: v, min, max, block: i, param, knob });
      }
    } catch (e) { throw new SimulationError(`${n.id}: ${(e as Error).message}`, n.id); }
  }

  // Anzeigen bekommen ihren Wert wie die Blöcke „To Workspace“ als Signal vom Gerät
  const outports = loggedOutports(model);
  const recorders = nodes.filter(n => n.bt.type === 'ToWorkspace' || outports.has(n.id) || SHOWN.has(n.bt.type) || TRIGGERS.has(n.bt.type));
  if (recorders.length > MAX_SIGNALS) throw new SimulationError(`Höchstens ${MAX_SIGNALS} Blöcke „To Workspace“ und Anzeigen auf dem Gerät`);
  w.u8(recorders.length);
  for (const n of recorders) {
    const name = n.bt.type === 'ToWorkspace' ? model.blocks.find(b => b.id === n.id)!.params.Variable : n.bt.type === 'SubOut' ? outportName(n.id) : n.id;
    w.u16(TRIGGERS.has(n.bt.type) ? index.get(n)! : source(n, 0)); w.text(short(typeof name === 'string' && name ? name : 'simout'));
  }

  // Erst die Blöcke "Variable Value", dann so viele andere Parameter, wie in eine Nachricht passen
  let size = 1;
  const params: typeof tunable = [], fixed: typeof tunable = [];
  for (const q of [...tunable.filter(q => q.knob), ...tunable.filter(q => !q.knob)]) {
    const bytes = 14 + new TextEncoder().encode(short(q.name)).length;
    if (size + bytes > MAX_PAYLOAD || params.length === 255) fixed.push(q); else { size += bytes; params.push(q); }
  }
  w.u8(params.length);
  for (const q of params) { w.u16(q.block); w.u8(q.param); w.f32(q.min); w.f32(q.max); w.text(short(q.name)); }
  // Optional: herausgeführte Parameter (Block, Parameter, Quelle); ältere Bilder enden vorher. Mit Sensoren immer (dann ggf. 0)
  if (links.length || sensors.length) {
    if (links.length > 255) throw new SimulationError('Höchstens 255 Parameter als Eingang auf dem Gerät');
    w.u8(links.length);
    for (const q of links) { w.u16(q.block); w.u8(q.param); w.u16(q.source); }
  }
  // Optional, nach den Verknüpfungen: Sensoren an I2C und 1-Wire (wie SENSOR_CONFIG)
  if (sensors.length) {
    w.u8(sensors.length);
    for (const c of sensors) { w.u8(c.chip); w.u8(c.bus); w.u8(c.addr); w.u8(c.index); }
  }
  if (w.bytes.length > MAX_IMAGE) throw new SimulationError('Das Modell ist zu groß für das Gerät');
  return { image: new Uint8Array(w.bytes), recorders: recorders.map(n => n.id), params, fixed };
}
