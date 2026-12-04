// MatPerfekt Monitor & Tune – Binärprotokoll, Hostseite. Spezifikation: docs/protocol.md
export const SYNC = 0xa5;
export const MAX_PAYLOAD = 1024;
export const Msg = {
  Hello: 0x01, List: 0x02, Start: 0x03, Stop: 0x04, SetParam: 0x05,
  Info: 0x81, Signals: 0x82, Params: 0x83, Data: 0x85, ParamValue: 0x86, Error: 0xee,
} as const;

export interface Info { version: number; baseRateHz: number; nSignals: number; nParams: number; name: string }
export interface SignalDesc { id: number; name: string }
export interface ParamDesc { id: number; value: number; min: number; max: number; name: string }
export interface DataFrame { seq: number; tick: number; nSignals: number; nSamples: number; values: Float32Array }

export type DeviceMessage =
  | { type: 'info'; info: Info }
  | { type: 'signals'; signals: SignalDesc[] }
  | { type: 'params'; params: ParamDesc[] }
  | { type: 'data'; data: DataFrame }
  | { type: 'paramValue'; id: number; value: number }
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
};

class Reader {
  private o = 0;
  private v: DataView;
  constructor(private b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { return this.v.getUint8(this.o++); }
  u16() { const x = this.v.getUint16(this.o, true); this.o += 2; return x; }
  u32() { const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  f32() { const x = this.v.getFloat32(this.o, true); this.o += 4; return x; }
  str() { const n = this.u8(); const s = new TextDecoder().decode(this.b.subarray(this.o, this.o + n)); this.o += n; return s; }
}

export function decodePayload(type: number, p: Uint8Array): DeviceMessage {
  const r = new Reader(p);
  switch (type) {
    case Msg.Info: return { type: 'info', info: { version: r.u8(), baseRateHz: r.u32(), nSignals: r.u8(), nParams: r.u8(), name: r.str() } };
    case Msg.Signals: { const n = r.u8(); return { type: 'signals', signals: Array.from({ length: n }, () => ({ id: r.u8(), name: r.str() })) }; }
    case Msg.Params: { const n = r.u8(); return { type: 'params', params: Array.from({ length: n }, () => ({ id: r.u8(), value: r.f32(), min: r.f32(), max: r.f32(), name: r.str() })) }; }
    case Msg.Data: {
      const seq = r.u16(), tick = r.u32(), nSignals = r.u8(), nSamples = r.u8();
      const values = new Float32Array(nSignals * nSamples);
      for (let i = 0; i < values.length; i++) values[i] = r.f32();
      return { type: 'data', data: { seq, tick, nSignals, nSamples, values } };
    }
    case Msg.ParamValue: return { type: 'paramValue', id: r.u8(), value: r.f32() };
    case Msg.Error: return { type: 'error', code: r.u8(), message: r.str() };
    default: return { type: 'unknown', msgType: type, payload: p };
  }
}

/** Setzt Rahmen aus beliebig zerstückelten USB-Transfers zusammen. */
export class FrameDecoder {
  private buf = new Uint8Array(4 + MAX_PAYLOAD);
  private len = 0;
  push(chunk: Uint8Array, out: (m: DeviceMessage) => void) {
    for (const b of chunk) {
      if (this.len === 0 && b !== SYNC) continue;
      this.buf[this.len++] = b;
      if (this.len < 4) continue;
      const n = this.buf[2] | (this.buf[3] << 8);
      if (n > MAX_PAYLOAD) { this.len = 0; continue; }
      if (this.len === 4 + n) {
        out(decodePayload(this.buf[1], this.buf.slice(4, 4 + n)));
        this.len = 0;
      }
    }
  }
}
