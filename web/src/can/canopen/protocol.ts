// CANopen (CiA 301) – Grundlagen: Kennungen der vorbelegten Zuordnung, NMT, Heartbeat, EMCY, Datentypen.
// Quellen (nur öffentlich, in eigenen Worten): Wikipedia „CANopen“; Quelltext und Doku von CANopenNode (Apache-2.0,
// github.com/CANopenNode/CANopenNode: CO_NMT_Heartbeat.h, CO_Emergency.h, CO_ODinterface.h). Keine CiA-Texte kopiert.
import type { CanFrame } from '../../hw/can';

/** NMT-Befehle (Byte 0 der Botschaft 000h, Byte 1 Knoten, 0 = alle) */
export const NMT = { start: 0x01, stop: 0x02, preOperational: 0x80, resetNode: 0x81, resetCommunication: 0x82 } as const;
export type NmtCommand = keyof typeof NMT;
export const NMT_LABEL: Record<NmtCommand, string> = {
  start: 'Start (Operational)', stop: 'Stopp (Stopped)', preOperational: 'Pre-Operational', resetNode: 'Reset Knoten', resetCommunication: 'Reset Kommunikation',
};

/** Zustand im Heartbeat bzw. in der Antwort auf Node Guarding (ohne Toggle-Bit) */
export const NMT_STATE: Record<number, string> = { 0x00: 'Boot-up', 0x04: 'Stopped', 0x05: 'Operational', 0x7f: 'Pre-Operational' };
export type NmtState = 'Boot-up' | 'Stopped' | 'Operational' | 'Pre-Operational' | 'unbekannt';
export const stateName = (b: number): NmtState => (NMT_STATE[b & 0x7f] as NmtState | undefined) ?? 'unbekannt';
export const STATE_BYTE: Record<Exclude<NmtState, 'unbekannt'>, number> = { 'Boot-up': 0, Stopped: 4, Operational: 5, 'Pre-Operational': 0x7f };

export type Service =
  | { kind: 'nmt' } | { kind: 'sync' } | { kind: 'time' } | { kind: 'emcy'; node: number }
  | { kind: 'tpdo'; node: number; pdo: number } | { kind: 'rpdo'; node: number; pdo: number }
  | { kind: 'sdo-tx'; node: number } | { kind: 'sdo-rx'; node: number } | { kind: 'heartbeat'; node: number }
  | { kind: 'lss' } | { kind: 'other' };

/**
 * Dienst einer 11-Bit-Kennung nach der vorbelegten Zuordnung: Funktionscode (Bits 7…10) und Knoten (Bits 0…6).
 * sdo-tx: Antwort des Knotens (580h + n), sdo-rx: Anfrage an den Knoten (600h + n).
 */
export function classify(id: number, ext = false): Service {
  if (ext) return { kind: 'other' };
  if (id === 0x000) return { kind: 'nmt' };
  if (id === 0x080) return { kind: 'sync' };
  if (id === 0x100) return { kind: 'time' };
  if (id === 0x7e4 || id === 0x7e5) return { kind: 'lss' };
  const fc = id >> 7, node = id & 0x7f;
  if (!node) return { kind: 'other' };
  switch (fc) {
    case 0x1: return { kind: 'emcy', node };
    case 0x3: case 0x5: case 0x7: case 0x9: return { kind: 'tpdo', node, pdo: (fc - 1) / 2 };
    case 0x4: case 0x6: case 0x8: case 0xa: return { kind: 'rpdo', node, pdo: (fc - 2) / 2 };
    case 0xb: return { kind: 'sdo-tx', node };
    case 0xc: return { kind: 'sdo-rx', node };
    case 0xe: return { kind: 'heartbeat', node };
    default: return { kind: 'other' };
  }
}

export const cob = {
  nmt: 0x000, sync: 0x080, time: 0x100,
  emcy: (n: number) => 0x080 + n,
  tpdo: (n: number, pdo: number) => 0x080 + 0x100 * pdo + n,
  rpdo: (n: number, pdo: number) => 0x100 + 0x100 * pdo + n,
  sdoTx: (n: number) => 0x580 + n,
  sdoRx: (n: number) => 0x600 + n,
  heartbeat: (n: number) => 0x700 + n,
};

export const nmtFrame = (cmd: NmtCommand, node = 0): Omit<CanFrame, 't'> => ({ id: 0, ext: false, data: Uint8Array.of(NMT[cmd], node) });
export const syncFrame = (counter?: number): Omit<CanFrame, 't'> => ({ id: cob.sync, ext: false, data: counter === undefined ? new Uint8Array() : Uint8Array.of(counter) });

// ---- EMCY ----

/** Gruppen der Fehlercodes (oberes Byte bzw. obere Ziffern); genauere Einträge zuerst. Quelle: Wikipedia „CANopen“, CO_Emergency.h (CANopenNode). */
const EMCY_CODES: [number, number, string][] = [
  [0x0000, 0xff00, 'Fehler behoben / kein Fehler'],
  [0x8110, 0xffff, 'CAN-Überlauf (Botschaften verloren)'],
  [0x8120, 0xffff, 'CAN im Fehlerzustand „error passive“'],
  [0x8130, 0xffff, 'Life Guard oder Heartbeat ausgefallen'],
  [0x8140, 0xffff, 'Nach Bus-off wieder am Bus'],
  [0x8150, 0xffff, 'CAN-Kennung doppelt belegt'],
  [0x8210, 0xffff, 'PDO wegen falscher Länge nicht verarbeitet'],
  [0x8220, 0xffff, 'PDO-Länge überschritten'],
  [0x8100, 0xff00, 'Kommunikation'],
  [0x8200, 0xff00, 'Protokollfehler'],
  [0x2100, 0xff00, 'Strom, Eingangsseite'],
  [0x2200, 0xff00, 'Strom im Gerät'],
  [0x2300, 0xff00, 'Strom, Ausgangsseite'],
  [0x3100, 0xff00, 'Netzspannung'],
  [0x3200, 0xff00, 'Spannung im Gerät'],
  [0x3300, 0xff00, 'Ausgangsspannung'],
  [0x4100, 0xff00, 'Umgebungstemperatur'],
  [0x4200, 0xff00, 'Gerätetemperatur'],
  [0x6100, 0xff00, 'interne Software'],
  [0x6200, 0xff00, 'Anwender-Software'],
  [0x6300, 0xff00, 'Datensatz'],
  [0x1000, 0xf000, 'allgemeiner Fehler'],
  [0x2000, 0xf000, 'Strom'],
  [0x3000, 0xf000, 'Spannung'],
  [0x4000, 0xf000, 'Temperatur'],
  [0x5000, 0xf000, 'Hardware des Geräts'],
  [0x6000, 0xf000, 'Software des Geräts'],
  [0x7000, 0xf000, 'Zusatzmodule'],
  [0x8000, 0xf000, 'Überwachung'],
  [0x9000, 0xf000, 'externer Fehler'],
  [0xf000, 0xff00, 'Zusatzfunktionen'],
  [0xff00, 0xff00, 'gerätespezifisch'],
];
export function emcyText(code: number) {
  const hit = EMCY_CODES.find(([c, m]) => (code & m) === c);
  return hit ? hit[2] : 'unbekannte Fehlergruppe';
}

/** Bits des Fehlerregisters (Objekt 1001h) */
const ERROR_REGISTER = ['allgemein', 'Strom', 'Spannung', 'Temperatur', 'Kommunikation', 'Geräteprofil', 'reserviert', 'herstellerspezifisch'];
export const errorRegisterText = (r: number) => ERROR_REGISTER.filter((_, i) => r & (1 << i)).join(', ') || 'kein Fehler';

export interface Emcy { node: number; t: number; code: number; register: number; vendor: Uint8Array; text: string }
export function parseEmcy(f: CanFrame, node: number): Emcy {
  const d = f.data, code = (d[0] ?? 0) | ((d[1] ?? 0) << 8);
  return { node, t: f.t, code, register: d[2] ?? 0, vendor: d.slice(3, 8), text: emcyText(code) };
}
export const emcyFrame = (node: number, code: number, register: number, vendor: ArrayLike<number> = []): Omit<CanFrame, 't'> => {
  const data = new Uint8Array(8);
  data[0] = code & 0xff; data[1] = code >> 8; data[2] = register;
  data.set(Array.from(vendor).slice(0, 5), 3);
  return { id: cob.emcy(node), ext: false, data };
};

// ---- Datentypen (Objekt 0001h … 001Bh) ----

export interface DataType { code: number; name: string; bits: number; kind: 'bool' | 'int' | 'uint' | 'real' | 'string' | 'octets' | 'domain' }
const T = (code: number, name: string, bits: number, kind: DataType['kind']): DataType => ({ code, name, bits, kind });
export const DATA_TYPES: DataType[] = [
  T(0x01, 'BOOLEAN', 1, 'bool'), T(0x02, 'INTEGER8', 8, 'int'), T(0x03, 'INTEGER16', 16, 'int'), T(0x04, 'INTEGER32', 32, 'int'),
  T(0x05, 'UNSIGNED8', 8, 'uint'), T(0x06, 'UNSIGNED16', 16, 'uint'), T(0x07, 'UNSIGNED32', 32, 'uint'), T(0x08, 'REAL32', 32, 'real'),
  T(0x09, 'VISIBLE_STRING', 0, 'string'), T(0x0a, 'OCTET_STRING', 0, 'octets'), T(0x0b, 'UNICODE_STRING', 0, 'octets'),
  T(0x0f, 'DOMAIN', 0, 'domain'), T(0x10, 'INTEGER24', 24, 'int'), T(0x11, 'REAL64', 64, 'real'),
  T(0x12, 'INTEGER40', 40, 'int'), T(0x13, 'INTEGER48', 48, 'int'), T(0x14, 'INTEGER56', 56, 'int'), T(0x15, 'INTEGER64', 64, 'int'),
  T(0x16, 'UNSIGNED24', 24, 'uint'), T(0x18, 'UNSIGNED40', 40, 'uint'), T(0x19, 'UNSIGNED48', 48, 'uint'), T(0x1a, 'UNSIGNED56', 56, 'uint'), T(0x1b, 'UNSIGNED64', 64, 'uint'),
];
export const dataType = (code: number) => DATA_TYPES.find(t => t.code === code);

/** Wert aus Bytes (little-endian, wie CANopen); Ganzzahlen über 53 Bit als bigint */
export function decodeValue(type: DataType, b: Uint8Array): number | bigint | string | Uint8Array {
  switch (type.kind) {
    case 'bool': return b[0] ? 1 : 0;
    case 'string': return new TextDecoder().decode(b).replace(/\0+$/, '');
    case 'octets': case 'domain': return b;
    case 'real': {
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return type.bits === 32 ? (b.length >= 4 ? v.getFloat32(0, true) : NaN) : (b.length >= 8 ? v.getFloat64(0, true) : NaN);
    }
    default: {
      const n = type.bits / 8;
      let x = 0n;
      for (let i = n - 1; i >= 0; i--) x = (x << 8n) | BigInt(b[i] ?? 0);
      if (type.kind === 'int' && x & (1n << BigInt(type.bits - 1))) x -= 1n << BigInt(type.bits);
      return type.bits > 48 && (x > BigInt(Number.MAX_SAFE_INTEGER) || x < -BigInt(Number.MAX_SAFE_INTEGER)) ? x : Number(x);
    }
  }
}

/** Bytes zu einem Wert; wirft, wenn er nicht in den Typ passt */
export function encodeValue(type: DataType, v: number | bigint | string | Uint8Array): Uint8Array {
  switch (type.kind) {
    case 'string': return new TextEncoder().encode(String(v));
    case 'octets': case 'domain': return v instanceof Uint8Array ? v : Uint8Array.from(String(v).replace(/\s+/g, '').match(/../g) ?? [], h => parseInt(h, 16));
    case 'bool': return Uint8Array.of(Number(v) ? 1 : 0);
    case 'real': {
      const out = new Uint8Array(type.bits / 8), dv = new DataView(out.buffer);
      if (type.bits === 32) dv.setFloat32(0, Number(v), true); else dv.setFloat64(0, Number(v), true);
      return out;
    }
    default: {
      let x = typeof v === 'bigint' ? v : BigInt(Math.round(Number(v)));
      const bits = BigInt(type.bits), min = type.kind === 'int' ? -(1n << (bits - 1n)) : 0n, max = type.kind === 'int' ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
      if (x < min || x > max) throw new RangeError(`${v} passt nicht in ${type.name} (${min} … ${max})`);
      if (x < 0) x += 1n << bits;
      const out = new Uint8Array(type.bits / 8);
      for (let i = 0; i < out.length; i++) { out[i] = Number(x & 0xffn); x >>= 8n; }
      return out;
    }
  }
}

/** Kurzbeschreibung einer Botschaft für den Trace (Spalte „CANopen“) */
export function describeFrame(f: CanFrame): string {
  const s = classify(f.id, f.ext), d = f.data, hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');
  switch (s.kind) {
    case 'nmt': {
      const cmd = (Object.keys(NMT) as NmtCommand[]).find(k => NMT[k] === d[0]);
      return `NMT ${cmd ? NMT_LABEL[cmd] : `Befehl ${hex(d[0] ?? 0, 2)}h`} → ${d[1] ? `Knoten ${d[1]}` : 'alle'}`;
    }
    case 'sync': return d.length ? `SYNC ${d[0]}` : 'SYNC';
    case 'time': return 'TIME';
    case 'emcy': { const e = parseEmcy(f, s.node); return `EMCY Knoten ${s.node}: ${hex(e.code, 4)}h ${e.text}, Register ${errorRegisterText(e.register)}`; }
    case 'tpdo': return `TPDO${s.pdo} von Knoten ${s.node}`;
    case 'rpdo': return `RPDO${s.pdo} an Knoten ${s.node}`;
    case 'sdo-rx': return `SDO-Anfrage an Knoten ${s.node}${sdoText(d, true)}`;
    case 'sdo-tx': return `SDO-Antwort von Knoten ${s.node}${sdoText(d, false)}`;
    case 'heartbeat': return f.rtr ? `Node Guarding Knoten ${s.node}` : `${d[0] === 0 ? 'Boot-up' : 'Heartbeat'} Knoten ${s.node}${d[0] ? `: ${stateName(d[0])}` : ''}`;
    case 'lss': return 'LSS';
    default: return '';
  }
}

/** Objekt einer SDO-Botschaft bei Initiate-Rahmen (Index:Subindex) */
function sdoText(d: Uint8Array, client: boolean) {
  if (d.length < 4) return '';
  // Anfrage: Download (1), Upload (2), Abbruch (4), Block-Download (6), Block-Upload (5); Antwort: Upload (2), Download (3), Abbruch, Block
  const cs = d[0] >> 5, block = (cs === 6 && !(d[0] & 1)) || (cs === 5 && !(d[0] & 3));
  const initiate = cs === 4 || block || (client ? cs === 1 || cs === 2 : cs === 2 || cs === 3);
  if (!initiate) return '';
  return ` ${(d[1] | (d[2] << 8)).toString(16).toUpperCase().padStart(4, '0')}h:${d[3].toString(16).toUpperCase().padStart(2, '0')}h${cs === 4 ? ' Abbruch' : ''}`;
}
