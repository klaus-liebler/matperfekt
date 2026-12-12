// DBC lesen fürs Trace-Fenster: Botschaften und Signale entschlüsseln, ohne den C#-Kern zu fragen (der rechnet im
// Worker; das Trace-Fenster soll jede Botschaft sofort zeigen). Dieselben Regeln wie Shared/DbcCore.cs (encodeSignal braucht die Sendeliste):
// Intel/Motorola, Vorzeichen, Faktor/Offset, Multiplexer, Wertetabellen, IEEE-Float. test/can.test.ts prüft beide mit
// denselben Vektoren wie DbcTests.cs.
import type { CanFrame } from './can';

export interface ViewSignal { name: string; start: number; length: number; intel: boolean; signed: boolean; factor: number; offset: number;
  /** Bereich aus der DBC; fehlt bei [0|0] (keine Angabe) */ min?: number; max?: number;
  unit: string; mux?: 'M' | number; float?: 1 | 2; values: Map<number, string> }
export interface ViewMessage { id: number; ext: boolean; name: string; /** Datenlänge in Byte */ length: number; signals: ViewSignal[] }

const BO = /^\s*BO_\s+(\d+)\s+([A-Za-z_]\w*)\s*:\s*(\d+)?/;
const SG = /^\s*SG_\s+([A-Za-z_]\w*)\s*(M|m\d+M?)?\s*:\s*(\d+)\|(\d+)@([01])([+-])\s*\(\s*([^,]+),\s*([^)]+)\)\s*\[\s*([^|\]]*)\|?([^\]]*)\]\s*"((?:[^"\\]|\\.)*)"/;

export function parseDbcView(text: string): ViewMessage[] {
  const msgs: ViewMessage[] = [];
  let cur: ViewMessage | undefined;
  for (const line of text.split('\n')) {
    const bo = BO.exec(line);
    if (bo) {
      const raw = Number(bo[1]), ext = raw >= 0x80000000;
      cur = { id: ext ? raw - 0x80000000 : raw, ext, name: bo[2], length: Math.min(64, Number(bo[3] ?? 8)), signals: [] };
      msgs.push(cur);
      continue;
    }
    const sg = cur && SG.exec(line);
    if (sg && cur) {
      const m = sg[2];
      cur.signals.push({ name: sg[1], start: +sg[3], length: +sg[4], intel: sg[5] === '1', signed: sg[6] === '-', factor: Number(sg[7]), offset: Number(sg[8]),
        ...(Number(sg[10]) > Number(sg[9]) ? { min: Number(sg[9]), max: Number(sg[10]) } : {}),
        unit: sg[11], mux: m === 'M' ? 'M' : m ? parseInt(m.slice(1), 10) : undefined, values: new Map() });
      continue;
    }
    if (!/^\s*(BO_|SG_)/.test(line)) cur = undefined;
    const val = /^\s*VAL_\s+(\d+)\s+(\w+)\s+(.*);/.exec(line);
    if (val) {
      const s = find(msgs, Number(val[1]))?.signals.find(x => x.name === val[2]);
      for (const p of val[3].matchAll(/(-?\d+)\s+"((?:[^"\\]|\\.)*)"/g)) s?.values.set(Number(p[1]), p[2]);
    }
    const vt = /^\s*SIG_VALTYPE_\s+(\d+)\s+(\w+)\s*:\s*([12])/.exec(line);
    if (vt) { const s = find(msgs, Number(vt[1]))?.signals.find(x => x.name === vt[2]); if (s) s.float = +vt[3] as 1 | 2; }
  }
  return msgs;
}
const find = (msgs: ViewMessage[], raw: number) => msgs.find(m => (m.ext ? m.id + 0x80000000 : m.id) === raw);

/** Bit (Byte·8 + Bit im Byte) des i-ten Bits: Intel ab dem niedrigsten, Motorola ab dem höchsten (wie DbcSignal.BitAt) */
function bitAt(s: ViewSignal, i: number) {
  if (s.intel) return s.start + i;
  const linear = (s.start >> 3) * 8 + (7 - (s.start & 7)) + i;
  return (linear >> 3) * 8 + (7 - (linear & 7));
}

export function rawValue(s: ViewSignal, data: Uint8Array): bigint {
  let u = 0n;
  for (let i = 0; i < s.length; i++) {
    const bit = bitAt(s, i), b = bit >> 3 < data.length && ((data[bit >> 3] >> (bit & 7)) & 1) !== 0;
    if (s.intel) { if (b) u |= 1n << BigInt(i); } else u = (u << 1n) | (b ? 1n : 0n);
  }
  if (s.signed && s.length < 64 && ((u >> BigInt(s.length - 1)) & 1n)) u -= 1n << BigInt(s.length);
  return u;
}

export function decodeSignal(s: ViewSignal, data: Uint8Array): number {
  const raw = rawValue(s, data);
  let v: number;
  if (s.float) {
    const b = new DataView(new ArrayBuffer(8));
    if (s.float === 1) { b.setUint32(0, Number(BigInt.asUintN(32, raw))); v = b.getFloat32(0); }
    else { b.setBigUint64(0, BigInt.asUintN(64, raw)); v = b.getFloat64(0); }
  } else v = Number(raw);
  return v * s.factor + s.offset;
}

/** Physikalischen Wert eintragen, gerundet und auf den Bereich begrenzt (wie DbcSignal.Encode) */
export function encodeSignal(s: ViewSignal, data: Uint8Array, value: number) {
  const x = (value - s.offset) / s.factor;
  let u: bigint;
  if (s.float) {
    const b = new DataView(new ArrayBuffer(8));
    if (s.float === 1) { b.setFloat32(0, x); u = BigInt(b.getUint32(0)); } else { b.setFloat64(0, x); u = b.getBigUint64(0); }
  } else {
    const n = BigInt(s.length), lo = s.signed ? -(1n << n - 1n) : 0n, hi = s.signed ? (1n << n - 1n) - 1n : (1n << n) - 1n;
    // Math.Round in C# rundet die Hälfte zur geraden Zahl
    const r = Math.floor(x), half = x - r, even = half > 0.5 || (half === 0.5 && r % 2 !== 0) ? r + 1 : r;
    const v = Number.isNaN(x) ? 0n : even <= Number(lo) ? lo : even >= Number(hi) ? hi : BigInt(even);
    u = BigInt.asUintN(s.length, v);
  }
  for (let i = 0; i < s.length; i++) {
    const bit = bitAt(s, i), at = bit >> 3, m = 1 << (bit & 7);
    if (at >= data.length) throw new Error(`Signal ${s.name} reicht über die ${data.length} Datenbytes hinaus`);
    if (u >> BigInt(s.intel ? i : s.length - 1 - i) & 1n) data[at] |= m; else data[at] &= ~m;
  }
}

const num = (v: number) => String(+v.toPrecision(10));

/** Wie Dbc.Describe im Skript: „Motor: Drehzahl = 1000 1/min, Gang = 3 (Dritter)“; undefined: Botschaft nicht in der DBC */
export function describe(msgs: ViewMessage[], f: Omit<CanFrame, 't'>): string | undefined {
  const m = msgs.find(x => x.id === f.id && x.ext === f.ext) ?? msgs.find(x => x.id === f.id);
  if (!m) return undefined;
  const mux = m.signals.find(s => s.mux === 'M'), page = mux ? Number(rawValue(mux, f.data)) : undefined;
  return `${m.name}: ` + m.signals.filter(s => typeof s.mux !== 'number' || s.mux === page).map(s => {
    const v = decodeSignal(s, f.data), text = s.values.get(Math.round((v - s.offset) / s.factor));
    return `${s.name} = ${num(v)}${s.unit ? ' ' + s.unit : ''}${text !== undefined ? ` (${text})` : ''}`;
  }).join(', ');
}
