// Factory in a Box (FiaB): Sensoren und Aktuatoren der Factory Control Unit (FCU) als Blöcke. Die Blöcke arbeiten auf dem
// Registermodell der FCU (Modbus-Tabellen Input und Holding), übertragen mit REG_CONFIG/REG_WRITE/REG_VALUES (docs/protocol.md).
// Registeradressen und Bits: factory_in_a_box/firmware_factory_control_unit/schema/register_map. Beschreibung: docs/fiab.md
import type { BlockInstance } from './model';

/** Tabellen der FCU: Input (nur lesen), Holding (lesen und schreiben) */
export const Table = { Input: 0, Holding: 1 } as const;
type Kind = 'u16' | 'i16' | 'i32' | 'u32' | 'bit';

/** Ein Wert eines Sensors: Register, Art und Umrechnung (Rohwert · scale) */
export interface FiabValue {
  name: string; unit?: string; reg: number; kind: Kind; table?: number; bit?: number; scale?: number;
  /** Vorzeichen steht als Bit in einem anderen Register (Wägetransmitter) */
  sign?: { reg: number; bit: number };
}
export interface FiabSensor { type: string; label: string; values: FiabValue[]; note?: string }

/** Ein Schreibvorgang am Registermodell. safe: Wert bei Stopp, Verbindungsabbruch oder Stille; fehlt: bleibt stehen.
 *  command: Auftrag, wird nur geschrieben, wenn sich der Wert auf etwas anderes als 0 ändert */
export interface FiabOutput { reg: number; count: 1 | 2; safe?: number[]; command?: boolean }
export interface FiabActuator {
  type: string; label: string; inputs: string[]; outputs: FiabOutput[];
  /** Registerwerte in der Reihenfolge von outputs, aus dem aufgezeichneten Wert des Blocks */
  encode: (v: number) => number[];
  range: string;
  /** Weitere Register, die dem Aktuator gehören, ohne dass der Block sie schreibt (für „Ausgang nur einmal je Modell“) */
  claims?: number[];
}

const u16 = (name: string, reg: number, unit?: string, scale?: number): FiabValue => ({ name, reg, unit, scale, kind: 'u16' });
const i16 = (name: string, reg: number, unit?: string, scale?: number): FiabValue => ({ name, reg, unit, scale, kind: 'i16' });
const bit = (name: string, reg: number, n: number): FiabValue => ({ name, reg, bit: n, kind: 'bit' });
const result = (reg: number): FiabValue => ({ name: 'Auftrag', reg, table: Table.Holding, kind: 'i16' });

const stepper = (n: number, reg: number): FiabSensor => ({ type: `FiabStepper${n}Ist`, label: `FiaB Stepper ${n} Istwerte`,
  values: [{ name: 'Position', unit: 'Schritte', reg, kind: 'i32' }, bit('fährt', reg + 2, 1), bit('am Ziel', reg + 2, 3), bit('referenziert', reg + 2, 5), bit('Fehler', reg + 2, 2)],
  note: 'Fehler: Referenzfahrt fehlgeschlagen. Eine nicht referenzierte Achse fährt nicht' });
const drive = (type: string, label: string, reg: number): FiabSensor => ({ type, label,
  values: [i16('Frequenz', reg + 8, 'Hz', 0.01), i16('Drehzahl', reg + 9, '1/min'), u16('Strom', reg + 12, 'A', 0.01), i16('Moment', reg + 13, 'Nm', 0.01), u16('Störung', reg + 3), u16('Warnung', reg + 4)],
  note: 'Werte des simulierten Umrichters FU-20 in der FCU; Störung und Warnung: Nummer, 0 ist keine' });

export const FIAB_SENSORS: FiabSensor[] = [
  { type: 'FiabLichtschranke1', label: 'FiaB Lichtschranke 1', values: [u16('unterbrochen', 180)], note: '1: Lichtstrahl unterbrochen' },
  { type: 'FiabLichtschranke2', label: 'FiaB Lichtschranke 2', values: [u16('unterbrochen', 181)], note: '1: Lichtstrahl unterbrochen' },
  { type: 'FiabEingang1', label: 'FiaB Digitaleingang 1', values: [u16('Pegel', 185)], note: 'GPIO 1 (J30), high-aktiv mit Pull-down, nur Platine Revision 3' },
  { type: 'FiabEingang2', label: 'FiaB Digitaleingang 2', values: [u16('Pegel', 186)], note: 'GPIO 2 (J31), high-aktiv mit Pull-down, nur Platine Revision 3' },
  { type: 'FiabDruck', label: 'FiaB Drucksensor', values: [u16('Rohwert', 200)], note: 'Rohwert des AD-Wandlers, nicht in bar kalibriert' },
  { type: 'FiabWaage', label: 'FiaB Waage', values: [{ name: 'Gewicht', reg: 220, kind: 'i32' }, u16('Fehler', 222)], note: 'Fehler 0: gültige Messung' },
  stepper(1, 240), stepper(2, 243),
  { type: 'FiabVersorgung', label: 'FiaB Versorgung', values: [u16('U', 110, 'V', 0.001), i16('I', 112, 'A', 0.001), u16('P', 113, 'W', 0.001)], note: 'Leistungsmesser INA226 der FCU' },
  { type: 'FiabTemperatur', label: 'FiaB Prozessortemperatur', values: [i16('Temperatur', 12, '°C')] },
  { type: 'FiabBlock', label: 'FiaB Blockerkennung', values: [u16('Fach', 160), u16('Zähler', 161)], note: 'Fach 1, 2 oder 3 des zuletzt erkannten Blocks (0: noch keiner). Jede Erkennung erhöht den Zähler' },
  { type: 'FiabRoArmIst', label: 'FiaB RoArm Istwerte', values: [result(110), bit('fährt', 250, 1), bit('Fehler', 250, 2)],
    note: 'Auftrag: über 0 läuft diese Mission, 0 fertig, unter 0 Fehlercode' },
  { type: 'FiabRoArmGelenke', label: 'FiaB RoArm Gelenkwinkel', values: [1, 2, 3, 4, 5, 6].map(k => i16(`G${k}`, 251 + k, '°', 0.01)) },
  { type: 'FiabMalibottiIst', label: 'FiaB Malibotti Istwerte', values: [result(111), bit('verbunden', 260, 0), bit('fährt', 260, 1), bit('Fehler', 260, 2)],
    note: 'Auftrag: über 0 läuft diese Mission, 0 fertig, unter 0 Fehlercode (-1 Roboter antwortet nicht, -2 Mission unbekannt, -3 abgebrochen)' },
  drive('FiabFuBandIst', 'FiaB Umrichter Förderband Istwerte', 300),
  drive('FiabFuKompressorIst', 'FiaB Umrichter Kompressor Istwerte', 270),
  { type: 'FiabWaegetransmitter', label: 'FiaB Wägetransmitter', values: [{ name: 'Netto', reg: 409, kind: 'u32', sign: { reg: 406, bit: 8 } },
    { name: 'Brutto', reg: 407, kind: 'u32', sign: { reg: 406, bit: 7 } }, bit('stabil', 406, 11)], note: 'Gewicht ohne Komma, wie es der Transmitter liefert (Einheit und Ziffernschritt: seine Einstellung)' },
  { type: 'FiabIoLink', label: 'FiaB IO-Link-Lichtschranke', values: [bit('Q1', 500, 0), bit('Q2', 500, 1), u16('Pegel', 501, 'Digits'), u16('Zustand', 503)],
    note: 'Simuliertes Gerät in der FCU. Zustand: 0 gut, 1 Wartung, 2 außerhalb der Spezifikation, 3 Funktionsprüfung, 4 Fehler' },
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
const words = (v: number) => [(v >>> 16) & 0xffff, v & 0xffff];   // das hohe Wort steht im ersten Register
const on = (v: number) => [v >= 0.5 ? 1 : 0];
const digital = (type: string, label: string, reg: number): FiabActuator => ({ type, label, inputs: [''], outputs: [{ reg, count: 1, safe: [0] }], encode: on,
  range: 'Eingang ab 0,5: an, darunter aus. Aus bei Stopp und ohne Verbindung' });
const pwm = (type: string, label: string, reg: number): FiabActuator => ({ type, label, inputs: ['%'], outputs: [{ reg, count: 1, safe: [0] }], encode: v => [clamp(v * 10, 0, 1000)],
  range: 'Eingang 0 … 100 % Tastgrad in Schritten von 0,1 %, außerhalb begrenzt. 0 bei Stopp und ohne Verbindung' });
const target = (n: number, reg: number): FiabActuator => ({ type: `FiabStepper${n}Ziel`, label: `FiaB Stepper ${n} Zielposition`, inputs: ['Schritte'], outputs: [{ reg, count: 2 }],
  encode: v => words(clamp(v, -(2 ** 31), 2 ** 31 - 1)),
  range: 'Eingang Zielposition in Schritten, gerundet. Braucht „FiaB Stepper Freigabe“ und eine referenzierte Achse. Bei Stopp und ohne Verbindung fährt sie die letzte Position noch an' });
const homing = (n: number, reg: number): FiabActuator => ({ type: `FiabStepper${n}Referenz`, label: `FiaB Stepper ${n} Referenzfahrt`, inputs: ['Start'], outputs: [{ reg, count: 1, command: true }], encode: on,
  range: 'Wechsel des Eingangs auf 1 (ab 0,5) startet die Referenzfahrt. Danach steht das Ziel der Achse auf 0: Sie fährt wieder, sobald sich ihr Sollwert ändert' });
const mission = (type: string, label: string, reg: number): FiabActuator => ({ type, label, inputs: ['Mission'], outputs: [{ reg, count: 1, command: true }], encode: v => [clamp(v, 0, 32767)],
  range: 'Eingang Nummer der Mission, 0: kein Auftrag. Jeder Wechsel auf eine andere Nummer startet sie, dieselbe noch einmal erst nach 0. Eine laufende Mission läuft bei Stopp zu Ende' });
/** Der Umrichterblock zeichnet Sollwert (-100 … 100) auf, eingeschaltet um so viel verschoben (FiabDrive in Library.cs) */
export const DRIVE_ON = 1000;
/** Umrichter: enable 1 (er stellt den Motor), Hauptsollwert, dann das Steuerwort (Ruhe 047E hex, Betrieb 047F hex) */
const inverter = (type: string, label: string, reg: number, pwmReg: number): FiabActuator => ({ type, label, inputs: ['Ein', '%'], claims: [pwmReg],
  outputs: [{ reg, count: 1 }, { reg: reg + 2, count: 1, safe: [0] }, { reg: reg + 1, count: 1, safe: [0x047e] }],
  encode: v => { const run = v > DRIVE_ON / 2, percent = run ? v - DRIVE_ON : v; return [1, clamp(percent / 100 * 16384, -16384, 16384) & 0xffff, run ? 0x047f : 0x047e]; },
  range: 'Eingang 1 ab 0,5: EIN. Eingang 2: Sollwert -100 … 100 % der Bezugsfrequenz P2000. Wirkt, wenn der Umrichter über Feldbus gesteuert wird (P0700 = 5, P1000 = 5: Verschaltungsmakro 11). AUS bei Stopp und ohne Verbindung' });

export const FIAB_ACTUATORS: FiabActuator[] = [
  digital('FiabVentil1', 'FiaB Ventil 1', 20), digital('FiabVentil2', 'FiaB Ventil 2', 21), digital('FiabVentil3', 'FiaB Ventil 3', 22),
  digital('FiabVakuumventil', 'FiaB Vakuumventil', 23), digital('FiabVakuumpumpe', 'FiaB Vakuumpumpe', 24),
  pwm('FiabBand', 'FiaB Förderband', 40), pwm('FiabKompressor', 'FiaB Kompressor', 41),
  digital('FiabStepperFreigabe', 'FiaB Stepper Freigabe', 60),
  target(1, 61), target(2, 65), homing(1, 69), homing(2, 70),
  { type: 'FiabLichtstreifen', label: 'FiaB Lichtstreifen', inputs: ['Muster'], outputs: [{ reg: 100, count: 1, safe: [0] }], encode: v => [clamp(v, 0, 4)],
    range: 'Eingang Muster: 0 aus, 1 rot, 2 gelb, 3 grün, 4 blau/weiß. Aus bei Stopp und ohne Verbindung' },
  { type: 'FiabEinzelLed', label: 'FiaB Einzel-LED', inputs: ['Farbe'], outputs: [{ reg: 101, count: 1, safe: [0] }], encode: v => [clamp(v, 0, 7)],
    range: 'Eingang Farbe: 0 schwarz, 1 rot, 2 grün, 3 blau, 4 weiß, 5 gelb, 6 cyan, 7 magenta. Aus bei Stopp und ohne Verbindung' },
  mission('FiabRoArm', 'FiaB RoArm Mission', 110), mission('FiabMalibotti', 'FiaB Malibotti Mission', 111),
  inverter('FiabFuBand', 'FiaB Umrichter Förderband', 300, 40), inverter('FiabFuKompressor', 'FiaB Umrichter Kompressor', 200, 41),
];

const sensors = new Map(FIAB_SENSORS.map(s => [s.type, s])), actuators = new Map(FIAB_ACTUATORS.map(a => [a.type, a]));
export const fiabSensor = (type: string) => sensors.get(type);
export const fiabActuator = (type: string) => actuators.get(type);
export const isFiab = (type: string) => sensors.has(type) || actuators.has(type);

/** Schlüssel eines Werts für Hardware.read und den Simulationskern (FiabInput.Key in Library.cs): Nummer des Sensors in
 *  FIAB_SENSORS, Ausgang k; Chip 30 gibt es bei den Sensoren am Pin nicht */
export const fiabKey = (type: string, k: number) => 2 ** 30 + 30 * 2 ** 22 + FIAB_SENSORS.findIndex(s => s.type === type) * 16 + k;

/** Register, die ein Block schreibt oder die seinem Aktuator gehören */
export const fiabRegisters = (type: string): number[] => {
  const a = actuators.get(type);
  return a ? [...a.outputs.flatMap(o => (o.count === 2 ? [o.reg, o.reg + 1] : [o.reg])), ...(a.claims ?? [])] : [];
};

export interface RegRange { table: number; start: number; count: number }
/** Was ein Modell von der FCU braucht: Bereiche zum Lesen, Ausgänge zum Schreiben (REG_CONFIG) */
export interface FiabSetup { ranges: RegRange[]; outputs: FiabOutput[]; keys: { key: number; value: FiabValue }[] }

const registersOf = (v: FiabValue) => [v.reg, ...(v.kind === 'i32' || v.kind === 'u32' ? [v.reg + 1] : [])].map(reg => ({ table: v.table ?? Table.Input, reg }))
  .concat(v.sign ? [{ table: v.table ?? Table.Input, reg: v.sign.reg }] : []);

/** Einrichtung für die FiaB-Blöcke des Modells; undefined: es hat keine */
export function fiabSetup(blocks: BlockInstance[]): FiabSetup | undefined {
  const used = blocks.filter(b => isFiab(b.type));
  if (!used.length) return undefined;
  const types = [...new Set(used.map(b => b.type))].filter(t => sensors.has(t));
  const keys = types.flatMap(t => sensors.get(t)!.values.map((value, k) => ({ key: fiabKey(t, k), value })));
  const ranges: RegRange[] = [];
  for (const table of [Table.Input, Table.Holding]) {
    const regs = [...new Set(keys.flatMap(k => registersOf(k.value)).filter(r => r.table === table).map(r => r.reg))].sort((a, b) => a - b);
    // Lücken bis 2 Register mitlesen: kürzer als ein eigener Bereich
    for (const reg of regs) {
      const last = ranges.at(-1);
      if (last && last.table === table && reg - (last.start + last.count) <= 2) last.count = reg - last.start + 1;
      else ranges.push({ table, start: reg, count: 1 });
    }
  }
  return { ranges, outputs: fiabOutputs(blocks).flatMap(o => o.actuator.outputs), keys };
}
/** Aktuatoren des Modells in der Reihenfolge, in der ihre Register in REG_WRITE stehen */
export const fiabOutputs = (blocks: BlockInstance[]) => blocks.flatMap(b => { const actuator = actuators.get(b.type); return actuator ? [{ block: b.id, actuator }] : []; });
/** Alle Schlüssel der FiaB-Sensoren des Modells */
export const fiabKeys = (blocks: BlockInstance[]) => fiabSetup(blocks)?.keys.map(k => k.key) ?? [];

/** Physikalische Werte aus den Registern von REG_VALUES (in der Reihenfolge der Bereiche); undefined: passt nicht zur Einrichtung */
export function fiabValues(setup: FiabSetup, registers: number[]): Map<number, number> | undefined {
  if (registers.length !== setup.ranges.reduce((n, r) => n + r.count, 0)) return undefined;
  const at = new Map<number, number>();
  let i = 0;
  for (const r of setup.ranges) for (let k = 0; k < r.count; k++) at.set(r.table * 65536 + r.start + k, registers[i++]);
  return new Map(setup.keys.map(({ key, value: v }) => {
    const reg = (n: number) => at.get((v.table ?? Table.Input) * 65536 + n)!;
    const raw = v.kind === 'bit' ? (reg(v.reg) >> v.bit!) & 1 : v.kind === 'u16' ? reg(v.reg) : v.kind === 'i16' ? (reg(v.reg) << 16) >> 16
      : v.kind === 'u32' ? reg(v.reg) * 65536 + reg(v.reg + 1) : (reg(v.reg) << 16) | reg(v.reg + 1);
    const signed = v.sign && (reg(v.sign.reg) >> v.sign.bit) & 1 ? -raw : raw;
    // 1/scale statt · scale: 2346 · 0,01 gäbe 23,46 mit Rundungsfehler
    return [key, v.scale ? signed / Math.round(1 / v.scale) : signed];
  }));
}
