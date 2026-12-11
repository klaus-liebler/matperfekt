// PDOs (Prozessdaten, CiA 301): Kommunikationsparameter 1400h/1800h und Abbildung 1600h/1A00h aus dem Objektverzeichnis,
// Botschaften in Werte zerlegen und aus Werten bauen. Bits werden ab Bit 0 von Byte 0 gezählt (little-endian).
import { decodeValue, type DataType } from './protocol';
import { odNumber, odVar, valueText, type ObjectDictionary, type OdVar } from './eds';

export interface PdoMapEntry { index: number; sub: number; bits: number; /** Eintrag im Verzeichnis; fehlt bei Platzhaltern (Dummy) */ v?: OdVar; name: string }

export interface PdoConfig {
  dir: 'tx' | 'rx';
  /** 1 … 512 */
  num: number;
  /** 1400h/1800h + num − 1 */
  commIndex: number;
  cobId: number;
  /** Bit 31 der COB-ID nicht gesetzt */
  valid: boolean;
  /** Übertragungsart: 0 azyklisch synchron, 1–240 jede n-te SYNC, 252/253 nur auf Anfrage (RTR), 254/255 ereignisgesteuert */
  transmission: number;
  /** Sperrzeit in ms (Objekt in 100 µs) */
  inhibitMs: number;
  /** Ereignis-Timer in ms (TPDO: spätestens dann senden; RPDO: Überwachung) */
  eventMs: number;
  map: PdoMapEntry[];
  /** Länge in Bytes (aufgerundet) */
  bytes: number;
}

/** Die PDOs eines Verzeichnisses (gültige und ungültige), TPDOs zuerst */
export function pdoConfigs(od: ObjectDictionary): PdoConfig[] {
  const res: PdoConfig[] = [];
  for (const [dir, comm, mapBase] of [['tx', 0x1800, 0x1a00], ['rx', 0x1400, 0x1600]] as const) {
    for (let i = 0; i < 512; i++) {
      if (!od.objects.has(comm + i)) continue;
      const cob = odNumber(od, comm + i, 1) >>> 0, n = od.objects.has(mapBase + i) ? odNumber(od, mapBase + i, 0) : 0;
      const map: PdoMapEntry[] = [];
      for (let k = 1; k <= n; k++) {
        const m = odNumber(od, mapBase + i, k) >>> 0, index = m >>> 16, sub = (m >> 8) & 0xff, bits = m & 0xff;
        const v = odVar(od, index, sub);
        map.push({ index, sub, bits, v, name: v ? entryName(od, index, sub) : `Platzhalter ${bits} Bit` });
      }
      const bitsTotal = map.reduce((a, e) => a + e.bits, 0);
      res.push({
        dir, num: i + 1, commIndex: comm + i, cobId: cob & 0x1fffffff, valid: !(cob & 0x80000000),
        transmission: odNumber(od, comm + i, 2), inhibitMs: odNumber(od, comm + i, 3) / 10, eventMs: odNumber(od, comm + i, 5),
        map, bytes: Math.ceil(bitsTotal / 8),
      });
    }
  }
  return res;
}

/** Name für die Anzeige: Objekt und Untereintrag, bei VAR nur das Objekt */
export function entryName(od: ObjectDictionary, index: number, sub: number) {
  const o = od.objects.get(index), v = o?.subs.get(sub);
  if (!o || !v) return `${index.toString(16).toUpperCase()}h:${sub}`;
  return o.objectType === 7 || o.subs.size === 1 ? o.name : v.name;
}

/** Bits ab Bitposition aus den Daten holen */
export function getBits(d: Uint8Array, pos: number, bits: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits / 8));
  for (let i = 0; i < bits; i++) {
    const p = pos + i;
    if (d[p >> 3] & (1 << (p & 7))) out[i >> 3] |= 1 << (i & 7);
  }
  return out;
}
export function setBits(d: Uint8Array, pos: number, bits: number, v: Uint8Array) {
  for (let i = 0; i < bits; i++) {
    const p = pos + i, bit = (v[i >> 3] ?? 0) & (1 << (i & 7));
    if (bit) d[p >> 3] |= 1 << (p & 7); else d[p >> 3] &= ~(1 << (p & 7));
  }
}

/** Vorzeichen auffüllen, wenn ein Ganzzahltyp mit weniger Bits abgebildet ist */
function widen(type: DataType, b: Uint8Array, bits: number) {
  const n = type.bits ? type.bits / 8 : b.length;
  if (b.length >= n) return b;
  const out = new Uint8Array(n);
  out.set(b);
  if (type.kind === 'int' && bits && b[(bits - 1) >> 3] & (1 << ((bits - 1) & 7))) {
    for (let i = bits; i < n * 8; i++) out[i >> 3] |= 1 << (i & 7);
  }
  return out;
}

export interface PdoValue { index: number; sub: number; name: string; value: number | bigint | string | Uint8Array; text: string }

/** Botschaft in Werte zerlegen; kürzere Botschaft: fehlende Einträge entfallen */
export function decodePdo(cfg: PdoConfig, data: Uint8Array): PdoValue[] {
  const out: PdoValue[] = [];
  let pos = 0;
  for (const e of cfg.map) {
    if (pos + e.bits > data.length * 8) break;
    if (e.v) {
      const raw = widen(e.v.type, getBits(data, pos, e.bits), e.bits), value = decodeValue(e.v.type, raw);
      out.push({ index: e.index, sub: e.sub, name: e.name, value, text: valueText(e.v, raw) });
    }
    pos += e.bits;
  }
  return out;
}

/** Botschaft aus den aktuellen Werten des Verzeichnisses bauen */
export function encodePdo(cfg: PdoConfig): Uint8Array {
  const d = new Uint8Array(cfg.bytes);
  let pos = 0;
  for (const e of cfg.map) { if (e.v) setBits(d, pos, e.bits, e.v.value); pos += e.bits; }
  return d;
}

/** Empfangene Daten in die abgebildeten Einträge schreiben (RPDO); gibt die geänderten Einträge zurück */
export function applyPdo(cfg: PdoConfig, data: Uint8Array): OdVar[] {
  const changed: OdVar[] = [];
  let pos = 0;
  for (const e of cfg.map) {
    if (pos + e.bits > data.length * 8) break;
    if (e.v) {
      const raw = widen(e.v.type, getBits(data, pos, e.bits), e.bits);
      if (raw.some((b, i) => b !== e.v!.value[i]) || raw.length !== e.v.value.length) { e.v.value = raw; changed.push(e.v); }
    }
    pos += e.bits;
  }
  return changed;
}

/** Gültige PDOs nach COB-ID (für die Anzeige im Trace) */
export function pdoByCobId(od: ObjectDictionary) {
  return new Map(pdoConfigs(od).filter(p => p.valid).map(p => [p.cobId, p]));
}
