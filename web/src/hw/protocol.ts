// MatPerfekt Monitor & Tune – Binärprotokoll, Hostseite. Spezifikation: docs/protocol.md
import type { IoCaps, IoPin } from '../engine/io';
import type { SensorConfig } from '../engine/sensors';
import type { FiabOutput, RegRange } from '../engine/fiab';

export const SYNC = 0xa5;
export const MAX_PAYLOAD = 1024;
export const Msg = {
  Hello: 0x01, List: 0x02, Start: 0x03, Stop: 0x04, SetParam: 0x05, IoList: 0x06, IoConfig: 0x07, IoWrite: 0x08, Capture: 0x09, ModelLoad: 0x0a, ModelRun: 0x0b, CaptureEnd: 0x0c, Bootloader: 0x0d,
  DaqConfig: 0x0e, DaqStart: 0x10, DaqStop: 0x11, SensorConfig: 0x12, RegConfig: 0x13, RegWrite: 0x14,
  Info: 0x81, Signals: 0x82, Params: 0x83, Data: 0x85, ParamValue: 0x86, IoPins: 0x87, IoValues: 0x88, CaptureData: 0x89, ModelState: 0x8a, DaqState: 0x8b, SensorValues: 0x8c, RegValues: 0x8d, Error: 0xee,
} as const;

/** firmware: Fassung der Firmware mit Kennung des App-Bilds ("2026.12.6 1a2b3c4d"), fehlt bei älterer Firmware */
/** board: Kennung des Boards ("esp32s3", "mega2560", "stm32g431-mini", "stm32g431-weact", "fcu"), fehlt bei älterer Firmware (dann ESP32-S3) */
export interface Info { version: number; baseRateHz: number; nSignals: number; nParams: number; name: string; firmware?: string; board?: string }
export interface SignalDesc { id: number; name: string }
export interface ParamDesc { id: number; value: number; min: number; max: number; name: string }
/** Messkarte: Art der Messung (firmware/common/mt_protocol.h, MT_DAQ_…) */
export const DaqMode = { Stream: 0, Block: 1, Test: 2 } as const;
export const DaqRun = { Off: 0, Ready: 1, Running: 2, Overflow: 3 } as const;
/** rateHz 0 beim Testmuster: so schnell wie möglich; pairs 0: bis daqStop */
export interface DaqConfig { rateHz: number; inputs: number; outputs: number; mode: number; pairs: number; oversampling: number; sampleTime: number }
/** clockPpm: Abweichung des Gerätetakts gegen den Rechner; fillPermille: höchster Füllstand des Sendepuffers seit der letzten Meldung */
export interface DaqState { state: number; rateHz: number; clockPpm: number; pairs: number; fillPermille: number }
/** Ein Sensor in SENSOR_VALUES: status 0 gut, 1 wartet, 2 antwortet nicht, 3 anderer Chip, 4 Busfehler, 5 Prüfsumme */
export interface SensorReading { status: number; values: number[] }
export interface DataFrame { seq: number; tick: number; nSignals: number; nSamples: number; values: Float32Array }

export type DeviceMessage =
  | { type: 'info'; info: Info }
  | { type: 'signals'; signals: SignalDesc[] }
  | { type: 'params'; params: ParamDesc[] }
  | { type: 'data'; data: DataFrame }
  | { type: 'paramValue'; id: number; value: number }
  | { type: 'ioPins'; caps: IoCaps }
  | { type: 'ioValues'; tick: number; values: number[] }
  | { type: 'capture'; total: number; offset: number; values: number[] }
  /** us: längste Rechenzeit eines Schritts seit der letzten Meldung */
  | { type: 'modelState'; running: boolean; tick: number; us: number; message: string }
  | { type: 'daqState'; daq: DaqState }
  | { type: 'sensorValues'; tick: number; sensors: SensorReading[] }
  /** Register der Factory Control Unit in der Reihenfolge der Bereiche von regConfig */
  | { type: 'regValues'; tick: number; registers: number[] }
  | { type: 'error'; code: number; message: string }
  | { type: 'unknown'; msgType: number; payload: Uint8Array };

function frame(type: number, payload: Uint8Array = new Uint8Array()): Uint8Array<ArrayBuffer> {
  const f = new Uint8Array(4 + payload.length);
  const v = new DataView(f.buffer);
  v.setUint8(0, SYNC); v.setUint8(1, type); v.setUint16(2, payload.length, true);
  f.set(payload, 4);
  return f;
}

export const encode = {
  hello: () => frame(Msg.Hello),
  list: () => frame(Msg.List),
  stop: () => frame(Msg.Stop),
  start(decimation: number, mask: number) {
    const p = new DataView(new ArrayBuffer(6));
    p.setUint16(0, decimation, true); p.setUint32(2, mask >>> 0, true);
    return frame(Msg.Start, new Uint8Array(p.buffer));
  },
  setParam(id: number, value: number) {
    const p = new DataView(new ArrayBuffer(5));
    p.setUint8(0, id); p.setFloat32(1, value, true);
    return frame(Msg.SetParam, new Uint8Array(p.buffer));
  },
  ioList: () => frame(Msg.IoList),
  /** period: alle so viele Takte kommen die Eingänge; timeoutMs: so lange ohne ioWrite, dann Ausgänge auf 0 */
  ioConfig(pins: Pick<IoPin, 'pin' | 'mode' | 'freq'>[], period: number, timeoutMs: number) {
    const p = new DataView(new ArrayBuffer(5 + 6 * pins.length));
    p.setUint16(0, period, true); p.setUint16(2, timeoutMs, true); p.setUint8(4, pins.length);
    pins.forEach((q, i) => { p.setUint8(5 + 6 * i, q.pin); p.setUint8(6 + 6 * i, q.mode); p.setUint32(7 + 6 * i, q.freq, true); });
    return frame(Msg.IoConfig, new Uint8Array(p.buffer));
  },
  /** samples Werte je Pin mit rate Hz in den Speicher des Geräts messen; ohne Pins abbrechen.
   *  ring: weiter messen und die ältesten Werte überschreiben, bis captureEnd */
  capture(pins: number[], rate: number, samples: number, ring = false) {
    const p = new DataView(new ArrayBuffer(9 + pins.length + (ring ? 1 : 0)));
    p.setUint32(0, rate, true); p.setUint32(4, samples, true); p.setUint8(8, pins.length);
    pins.forEach((q, i) => p.setUint8(9 + i, q));
    if (ring) p.setUint8(9 + pins.length, 1);
    return frame(Msg.Capture, new Uint8Array(p.buffer));
  },
  /** Aufzeichnung jetzt beenden: Das Gerät schickt, was es hat (im Ringpuffer die neuesten Werte) */
  captureEnd: () => frame(Msg.CaptureEnd),
  /** Neustart in den ROM-Bootloader zum Flashen; das Gerät meldet sich danach als serielle Schnittstelle */
  bootloader: () => frame(Msg.Bootloader),
  /** Modell in Stücken laden (engine/device-model.ts). Ein leeres Bild entfernt das Modell. */
  modelLoad(image: Uint8Array) {
    const size = MAX_PAYLOAD - 8;
    return Array.from({ length: Math.max(1, Math.ceil(image.length / size)) }, (_, i) => {
      const part = image.subarray(i * size, (i + 1) * size), p = new Uint8Array(8 + part.length), v = new DataView(p.buffer);
      v.setUint32(0, image.length, true); v.setUint32(4, i * size, true);
      p.set(part, 8);
      return frame(Msg.ModelLoad, p);
    });
  },
  /** Startet das geladene Modell. Danach Lebenszeichen: bleibt es timeoutMs lang aus, hält das Gerät an. */
  modelRun(timeoutMs: number) { return frame(Msg.ModelRun, new Uint8Array([timeoutMs & 255, timeoutMs >> 8])); },
  /** Messkarte einrichten (noch nicht starten); Antwort daqState oder error */
  daqConfig(c: DaqConfig) {
    const p = new DataView(new ArrayBuffer(13));
    p.setUint32(0, c.rateHz, true); p.setUint8(4, c.inputs); p.setUint8(5, c.outputs); p.setUint8(6, c.mode);
    p.setUint32(7, c.pairs, true); p.setUint8(11, c.oversampling); p.setUint8(12, c.sampleTime);
    return frame(Msg.DaqConfig, new Uint8Array(p.buffer));
  },
  /** outputFromTable: Ausgänge aus der Kurventabelle */
  daqStart(outputFromTable = false) { return frame(Msg.DaqStart, new Uint8Array([outputFromTable ? 1 : 0])); },
  daqStop: () => frame(Msg.DaqStop),
  /** Sensoren an I2C und 1-Wire einrichten (leer: aus); Antwort sensorValues oder error */
  sensorConfig(list: SensorConfig[]) {
    return frame(Msg.SensorConfig, new Uint8Array([list.length, ...list.flatMap(c => [c.chip, c.bus, c.addr, c.index])]));
  },
  /** Registermodell der Factory Control Unit einrichten: Bereiche, die alle periodMs kommen, und Ausgänge mit ihrem sicheren
   *  Wert, der nach timeoutMs ohne regWrite gilt; Antwort regValues oder error. stop() beendet es */
  regConfig(ranges: RegRange[], outputs: FiabOutput[], periodMs: number, timeoutMs: number) {
    const w = (v: number) => [v & 255, (v >> 8) & 255];
    return frame(Msg.RegConfig, new Uint8Array([...w(periodMs), ...w(timeoutMs), ranges.length, ...ranges.flatMap(r => [r.table, ...w(r.start), r.count]),
      outputs.length, ...outputs.flatMap(o => [...w(o.reg), o.count, (o.safe ? 1 : 0) | (o.command ? 2 : 0), ...Array.from({ length: o.count }, (_, k) => w(o.safe?.[k] ?? 0)).flat()])]));
  },
  /** Registerwerte der Ausgänge in der Reihenfolge von regConfig */
  regWrite(registers: number[]) { return frame(Msg.RegWrite, new Uint8Array(registers.flatMap(v => [v & 255, (v >> 8) & 255]))); },
  ioWrite(values: number[]) {
    const p = new DataView(new ArrayBuffer(1 + 2 * values.length));
    p.setUint8(0, values.length);
    values.forEach((v, i) => p.setUint16(1 + 2 * i, v, true));
    return frame(Msg.IoWrite, new Uint8Array(p.buffer));
  },
};

class Reader {
  private o = 0;
  private v: DataView;
  constructor(private b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { return this.v.getUint8(this.o++); }
  u16() { const x = this.v.getUint16(this.o, true); this.o += 2; return x; }
  u32() { const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  f32() { const x = this.v.getFloat32(this.o, true); this.o += 4; return x; }
  get left() { return this.b.length - this.o; }
  str() { const n = this.u8(); const s = new TextDecoder().decode(this.b.subarray(this.o, this.o + n)); this.o += n; return s; }
}

export function decodePayload(type: number, p: Uint8Array): DeviceMessage {
  const r = new Reader(p);
  switch (type) {
    case Msg.Info: {
      const info: Info = { version: r.u8(), baseRateHz: r.u32(), nSignals: r.u8(), nParams: r.u8(), name: r.str() };
      if (r.left > 0) info.firmware = r.str();
      if (r.left > 0) { const board = r.str(); if (board) info.board = board; }
      return { type: 'info', info };
    }
    case Msg.Signals: { const n = r.u8(); return { type: 'signals', signals: Array.from({ length: n }, () => ({ id: r.u8(), name: r.str() })) }; }
    case Msg.Params: { const n = r.u8(); return { type: 'params', params: Array.from({ length: n }, () => ({ id: r.u8(), value: r.f32(), min: r.f32(), max: r.f32(), name: r.str() })) }; }
    case Msg.Data: {
      const seq = r.u16(), tick = r.u32(), nSignals = r.u8(), nSamples = r.u8();
      const values = new Float32Array(nSignals * nSamples);
      for (let i = 0; i < values.length; i++) values[i] = r.f32();
      return { type: 'data', data: { seq, tick, nSignals, nSamples, values } };
    }
    case Msg.ParamValue: return { type: 'paramValue', id: r.u8(), value: r.f32() };
    case Msg.IoPins: {
      const caps = { timers: r.u8(), channels: r.u8(), minHz: r.u32(), maxHz: r.u32() }, n = r.u8();
      const io: IoCaps = { ...caps, pins: Array.from({ length: n }, () => ({ pin: r.u8(), caps: r.u8(), group: r.u8() })) };
      if (r.left > 0) { const g = r.u8(); if (g) io.servoGroup = g; }
      return { type: 'ioPins', caps: io };
    }
    case Msg.IoValues: { const tick = r.u32(), n = r.u8(); return { type: 'ioValues', tick, values: Array.from({ length: n }, () => r.u16()) }; }
    case Msg.CaptureData: return { type: 'capture', total: r.u32(), offset: r.u32(), values: Array.from({ length: (p.length - 8) / 2 }, () => r.u16()) };
    case Msg.ModelState: return { type: 'modelState', running: r.u8() !== 0, tick: r.u32(), us: r.u32(), message: r.str() };
    case Msg.DaqState: {
      const state = r.u8(), rateHz = r.f32(), clockPpm = r.u32() | 0, pairs = r.u32(), fillPermille = r.u16();
      return { type: 'daqState', daq: { state, rateHz, clockPpm, pairs, fillPermille } };
    }
    case Msg.SensorValues: {
      const tick = r.u32(), n = r.u8();
      return { type: 'sensorValues', tick, sensors: Array.from({ length: n }, () => { const status = r.u8(), k = r.u8(); return { status, values: Array.from({ length: k }, () => r.f32()) }; }) };
    }
    case Msg.RegValues: { const tick = r.u32(), n = r.u8(); return { type: 'regValues', tick, registers: Array.from({ length: n }, () => r.u16()) }; }
    case Msg.Error: return { type: 'error', code: r.u8(), message: r.str() };
    default: return { type: 'unknown', msgType: type, payload: p };
  }
}

/** CRC-16/CCITT-FALSE (Polynom 0x1021, Start 0xFFFF), wie mt_crc16 in der Firmware */
export function crc16(p: Uint8Array): number {
  let c = 0xffff;
  for (const b of p) {
    c ^= b << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}
/** Rahmen mit CRC-16 dahinter (little endian), für die serielle Leitung */
export function withCrc(frame: Uint8Array): Uint8Array<ArrayBuffer> {
  const f = new Uint8Array(frame.length + 2), c = crc16(frame);
  f.set(frame);
  f[frame.length] = c & 0xff; f[frame.length + 1] = c >> 8;
  return f;
}

/**
 * Setzt Rahmen aus beliebig zerstückelten Transfers zusammen. crc: Jeder Rahmen trägt CRC-16 (serielle Leitung, Arduino);
 * stimmt er nicht, wird ab dem Byte nach dem falschen SYNC neu gesucht, so geht kein Rahmen dahinter verloren.
 */
export class FrameDecoder {
  private buf = new Uint8Array(4 + MAX_PAYLOAD + 2);
  private len = 0;
  /** Rahmen mit falschem CRC (für die Statusanzeige und Tests) */
  bad = 0;
  constructor(private crc = false) {}
  push(chunk: Uint8Array, out: (m: DeviceMessage) => void) {
    const extra = this.crc ? 2 : 0;
    let pending: Uint8Array = chunk;
    while (pending.length) {
      const bytes = pending;
      pending = new Uint8Array();
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        if (this.len === 0 && b !== SYNC) continue;
        this.buf[this.len++] = b;
        if (this.len < 4) continue;
        const n = this.buf[2] | (this.buf[3] << 8);
        if (n > MAX_PAYLOAD) { pending = this.rescan(bytes.subarray(i + 1)); break; }
        if (this.len < 4 + n + extra) continue;
        if (this.crc && crc16(this.buf.subarray(0, 4 + n)) !== (this.buf[4 + n] | this.buf[5 + n] << 8)) {
          this.bad++;
          pending = this.rescan(bytes.subarray(i + 1));
          break;
        }
        this.len = 0;
        out(decodePayload(this.buf[1], this.buf.slice(4, 4 + n)));
      }
    }
  }
  /** Verworfen: alles nach dem SYNC des kaputten Rahmens noch einmal ansehen */
  private rescan(rest: Uint8Array): Uint8Array {
    const again = new Uint8Array(this.len - 1 + rest.length);
    again.set(this.buf.subarray(1, this.len));
    again.set(rest, this.len - 1);
    this.len = 0;
    return again;
  }
}
