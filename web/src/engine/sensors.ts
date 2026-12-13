// Sensoren an I2C und 1-Wire (STM32G431): Chips, Werte, Konfiguration fürs Protokoll und Prüfungen.
// Die Nummern der Chips sind Teil des Protokolls (firmware/common/mt_protocol.h, MT_CHIP_…; docs/protocol.md „Sensoren“).
import type { BlockInstance } from './model';
import { Cap, type IoCaps, type IoPin } from './io';

export interface SensorChip {
  id: number; name: string; addr: number; /** weitere mögliche Adressen */ alt?: number[];
  values: { name: string; unit: string }[]; /** Werte ohne Gerät */ test: number[]; note?: string;
}
const imu = [{ name: 'ax', unit: 'm/s²' }, { name: 'ay', unit: 'm/s²' }, { name: 'az', unit: 'm/s²' },
  { name: 'gx', unit: '°/s' }, { name: 'gy', unit: '°/s' }, { name: 'gz', unit: '°/s' }, { name: 'T', unit: '°C' }];
const th = [{ name: 'T', unit: '°C' }, { name: 'RH', unit: '%' }];
/** Chips am I2C-Bus, in der Reihenfolge der Auswahl im Block „I2C-Sensor“ */
export const I2C_CHIPS: SensorChip[] = [
  { id: 1, name: 'AHT10', addr: 0x38, values: th, test: [22, 45] },
  { id: 2, name: 'AHT20 / AHT21', addr: 0x38, values: th, test: [22, 45] },
  { id: 3, name: 'BH1750 (Licht)', addr: 0x23, alt: [0x5c], values: [{ name: 'E', unit: 'lx' }], test: [300] },
  { id: 4, name: 'BME280 / BMP280', addr: 0x76, alt: [0x77], values: [{ name: 'T', unit: '°C' }, { name: 'p', unit: 'hPa' }, { name: 'RH', unit: '%' }], test: [22, 1013.25, 45],
    note: 'BMP280 (ohne Feuchte): Feuchte 0' },
  { id: 5, name: 'BME680', addr: 0x77, alt: [0x76], values: [{ name: 'T', unit: '°C' }, { name: 'p', unit: 'hPa' }, { name: 'RH', unit: '%' }, { name: 'Gas', unit: 'kΩ' }],
    test: [22, 1013.25, 45, 50], note: 'Gaswiderstand: Heizplatte 320 °C, eine Messung je Sekunde' },
  { id: 6, name: 'CCS811 (Luftgüte)', addr: 0x5a, alt: [0x5b], values: [{ name: 'eCO2', unit: 'ppm' }, { name: 'TVOC', unit: 'ppb' }], test: [400, 0],
    note: 'WAKE an GND. Die ersten 20 Minuten sind die Werte unsicher' },
  { id: 7, name: 'HDC1080', addr: 0x40, values: th, test: [22, 45] },
  { id: 8, name: 'LSM6DS3 / LSM6DSL (IMU)', addr: 0x6a, alt: [0x6b], values: imu, test: [0, 0, 9.81, 0, 0, 0, 25], note: '±4 g, ±500 °/s, 104 Hz' },
  { id: 9, name: 'MPU6050 / MPU6500 (IMU)', addr: 0x68, alt: [0x69], values: imu, test: [0, 0, 9.81, 0, 0, 0, 25], note: '±4 g, ±500 °/s, 100 Hz' },
  { id: 10, name: 'MS4525DO (Differenzdruck)', addr: 0x28, values: [{ name: 'dp', unit: 'Pa' }, { name: 'T', unit: '°C' }], test: [0, 22] },
  { id: 11, name: 'VL53L0X (Abstand)', addr: 0x29, values: [{ name: 'd', unit: 'mm' }], test: [200], note: '8190 mm und mehr: kein Ziel' },
  { id: 12, name: 'ADS1115 (4 × ADC)', addr: 0x48, alt: [0x49, 0x4a, 0x4b], values: [0, 1, 2, 3].map(i => ({ name: `AIN${i}`, unit: 'V' })), test: [0, 0, 0, 0] },
  { id: 13, name: 'TCS34725 (Farbe)', addr: 0x29, values: ['C', 'R', 'G', 'B'].map(name => ({ name, unit: '' })), test: [1000, 400, 300, 300] },
  { id: 15, name: 'DS18B20 über DS2482', addr: 0x18, alt: [0x19, 0x1a, 0x1b], values: [{ name: 'T', unit: '°C' }], test: [21] },
];
export const CHIP_DS18B20 = 14, CHIP_DS2482 = 15, CHIP_MS4525 = 10;
const DS18B20: SensorChip = { id: CHIP_DS18B20, name: 'DS18B20', addr: 0, values: [{ name: 'T', unit: '°C' }], test: [21] };
export const chipById = (id: number) => (id === CHIP_DS18B20 ? DS18B20 : I2C_CHIPS.find(c => c.id === id));
/** Chip zur Auswahl im Block (Parameter Chip) */
export const i2cChip = (option: number) => I2C_CHIPS[Math.max(0, Math.min(I2C_CHIPS.length - 1, Math.round(option || 0)))];
/** Standard der Auswahl: BME280 */
export const DEFAULT_CHIP = I2C_CHIPS.findIndex(c => c.id === 4);
/** 1-Wire am HSOS MiniG431 (Pull-up 4,7 kΩ auf der Platine); am WeAct G431 derselbe Pin mit externem Pull-up */
export const ONE_WIRE_PIN = 26;   // PB10
export const I2C_BUSES = [
  { label: 'I2C1 (PA15 SCL, PB7 SDA)', pins: [15, 23] },
  { label: 'I2C2 Grove (PC4 SCL, PA8 SDA), nur HSOS MiniG431', pins: [36, 8] },
];
export const MAX_SENSORS = 6;

/** Wie SENSOR_CONFIG: bus I2C 1/2, beim DS18B20 der Pin; addr 7 Bit; index Fühler am 1-Wire-Bus bzw. MS4525DO-Bereich in psi */
export interface SensorConfig { chip: number; bus: number; addr: number; index: number }

export const isSensor = (type: string) => type === 'I2cSensor' || type === 'Ds18b20';
const num = (b: BlockInstance, n: string, d: number) => { const v = Number(b.params[n] ?? d); return Number.isFinite(v) ? Math.round(v) : d; };

/** Konfiguration eines Blocks (Parameter als Zahlen) */
export function sensorOf(b: BlockInstance): SensorConfig | undefined {
  if (b.type === 'Ds18b20') return { chip: CHIP_DS18B20, bus: num(b, 'Pin', ONE_WIRE_PIN), addr: 0, index: num(b, 'Nummer', 0) };
  if (b.type !== 'I2cSensor') return undefined;
  const c = i2cChip(num(b, 'Chip', DEFAULT_CHIP));
  const index = c.id === CHIP_DS2482 ? num(b, 'Nummer', 0) : c.id === CHIP_MS4525 ? num(b, 'Messbereich_psi', 1) : 0;
  return { chip: c.id, bus: num(b, 'Bus', 0) + 1, addr: num(b, 'Adresse', 0) || c.addr, index };
}
const same = (a: SensorConfig, b: SensorConfig) => a.chip === b.chip && a.bus === b.bus && a.addr === b.addr && a.index === b.index;

/** Die Sensoren des Modells ohne Doppelte (zwei Blöcke für denselben Sensor teilen sich einen Eintrag) */
export function sensorList(blocks: BlockInstance[]): SensorConfig[] {
  const out: SensorConfig[] = [];
  for (const b of blocks) { const c = sensorOf(b); if (c && !out.some(o => same(o, c))) out.push(c); }
  return out;
}
/** Stelle in sensorList */
export const sensorSlot = (list: SensorConfig[], c: SensorConfig) => list.findIndex(o => same(o, c));

/** Schlüssel eines Werts für Hardware.read und den Simulationskern (IHardware.Read): weit weg von allen Pinnummern.
 *  Gleich gebaut in dotnet/MatPerfekt.Compiler/Simulation/Library.cs (SensorBlock.Key) */
export const sensorKey = (c: SensorConfig, k: number) => 2 ** 30 + k * 2 ** 27 + c.chip * 2 ** 22 + c.bus * 2 ** 14 + c.addr * 2 ** 7 + c.index;
/** Alle Schlüssel der Sensoren des Modells */
export const sensorKeys = (blocks: BlockInstance[]) => sensorList(blocks).flatMap(c => Array.from({ length: chipById(c.chip)?.values.length ?? 0 }, (_, k) => sensorKey(c, k)));

const STATUS = ['', 'wartet auf die erste Messung', 'antwortet nicht', 'ist ein anderer Chip', 'Busfehler', 'Prüfsumme falsch'];
export const sensorStatus = (s: number) => STATUS[s] ?? `Zustand ${s}`;
const hex = (a: number) => `0x${a.toString(16).padStart(2, '0')}`;
/** Kurz, für Meldungen: „BME280 an I2C1 0x76“, „DS18B20 Nr. 0 an PB10“ */
export function sensorName(c: SensorConfig, pinName: (pin: number) => string = String) {
  const chip = chipById(c.chip)?.name.split(' (')[0] ?? `Chip ${c.chip}`;
  return c.chip === CHIP_DS18B20 ? `${chip} Nr. ${c.index} an ${pinName(c.bus)}` : `${chip} an I2C${c.bus} ${hex(c.addr)}${c.chip === CHIP_DS2482 ? ` Nr. ${c.index}` : ''}`;
}

/** Was an den Sensoren nicht geht, je Block. pins: Ein- und Ausgänge des Modells (ioPins) */
export function sensorProblems(blocks: BlockInstance[], caps: IoCaps, pins: IoPin[], pinName: (pin: number) => string = String): Map<string, string> {
  const out = new Map<string, string>(), list = sensorList(blocks);
  const used = new Set(list.filter(c => c.chip !== CHIP_DS18B20).map(c => c.bus));
  for (const b of blocks) {
    const c = sensorOf(b);
    if (!c) continue;
    let e: string | undefined;
    const other = list.find(o => !same(o, c) && o.chip !== CHIP_DS18B20 && c.chip !== CHIP_DS18B20 && o.bus === c.bus && o.addr === c.addr
      && !(o.chip === CHIP_DS2482 && c.chip === CHIP_DS2482));
    if (!caps.sensors) e = 'Sensoren an I2C und 1-Wire gibt es nur an den STM32G431-Boards (HSOS MiniG431, WeAct G431)';
    else if (sensorSlot(list, c) >= MAX_SENSORS) e = `Höchstens ${MAX_SENSORS} Sensoren an einem Gerät`;
    else if (c.chip === CHIP_DS18B20) {
      const info = caps.pins.find(p => p.pin === c.bus), io = pins.find(p => p.pin === c.bus);
      const bus = [...used].find(k => I2C_BUSES[k - 1]?.pins.includes(c.bus));
      if (!info || (info.caps & (Cap.DI | Cap.DO)) !== (Cap.DI | Cap.DO)) e = `${pinName(c.bus)} geht nicht für 1-Wire`;
      else if (io) e = `${pinName(c.bus)} benutzt auch ${io.block}`;
      else if (bus) e = `${pinName(c.bus)} gehört zu I2C${bus}, das ein Sensor benutzt`;
      else if (!(c.index >= 0 && c.index <= 127)) e = 'Nummer 0 bis 127';
    } else {
      const io = pins.find(p => I2C_BUSES[c.bus - 1]?.pins.includes(p.pin));
      if (!(c.bus >= 1 && c.bus <= 2)) e = 'Bus 1 oder 2';
      else if (c.bus > caps.sensors.buses) e = 'I2C2 (Grove) gibt es nur am HSOS MiniG431';
      else if (!(c.addr >= 0x08 && c.addr <= 0x77)) e = 'Adresse zwischen 0x08 und 0x77 (0: Standard des Chips)';
      else if (io) e = `${pinName(io.pin)} gehört zu I2C${c.bus} und ist schon ${io.block}`;
      else if (other) e = `${sensorName(other, pinName)} hat dieselbe Adresse: anderen Bus oder Adresse wählen`;
    }
    if (e) out.set(b.id, e);
  }
  return out;
}
