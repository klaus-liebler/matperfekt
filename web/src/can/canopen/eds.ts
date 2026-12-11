// EDS und DCF (Gerätebeschreibung im INI-Format nach CiA 306) lesen und schreiben, Objektverzeichnis mit Werten.
// Quellen (öffentlich, in eigenen Worten): Wikipedia „CANopen“ (Abschnitt Electronic Data Sheet); Format der EDS-Dateien
// von CANopenNode und python-canopen (Apache-2.0/MIT) zum Vergleich. Keine Texte aus CiA 306 kopiert.
import { dataType, decodeValue, encodeValue, type DataType } from './protocol';

export type Access = 'ro' | 'wo' | 'rw' | 'rwr' | 'rww' | 'const';

export interface OdVar {
  sub: number;
  name: string;
  type: DataType;
  access: Access;
  /** Vorgabe als Text, wie in der Datei (mit $NODEID, falls dort so) */
  defaultText: string;
  /** auf PDOs abbildbar */
  pdo: boolean;
  low?: string;
  high?: string;
  /** aktueller Wert (Bytes, little-endian); ParameterValue aus einer DCF oder geschrieben */
  value: Uint8Array;
  /** in einer DCF als ParameterValue gesetzt oder seit dem Laden geändert */
  changed: boolean;
}

export interface OdObject {
  index: number;
  name: string;
  /** 7 VAR, 8 ARRAY, 9 RECORD (2 DOMAIN, 5 DEFTYPE … werden wie VAR geführt) */
  objectType: number;
  subs: Map<number, OdVar>;
}

export interface DeviceInfo {
  vendorName: string; vendorNumber: number; productName: string; productNumber: number; revisionNumber: number;
  /** unterstützte Bitraten in kbit/s */
  bitrates: number[];
  nrOfRxPdo: number; nrOfTxPdo: number;
}

export interface ObjectDictionary {
  fileName: string;
  info: DeviceInfo;
  /** Node-ID, mit der $NODEID eingesetzt ist (aus [DeviceComissioning] oder beim Laden angegeben) */
  nodeId: number;
  /** Bitrate aus [DeviceComissioning] in kbit/s, sonst 0 */
  bitrate: number;
  objects: Map<number, OdObject>;
  /** Abschnitte, die MatPerfekt nicht auswertet: beim Speichern unverändert zurückgeschrieben */
  extra: Map<string, Map<string, string>>;
  /** Kommentarzeilen am Dateianfang */
  comments: string[];
}

export class EdsError extends Error {}

const hex = (n: number, w = 4) => (n >>> 0).toString(16).toUpperCase().padStart(w, '0');

/** INI lesen: Abschnitte (Groß/klein egal) mit Schlüsseln (Groß/klein egal, Original bleibt für das Schreiben) */
export function parseIni(text: string) {
  const sections = new Map<string, { name: string; keys: Map<string, [string, string]> }>();
  const comments: string[] = [];
  let cur: { name: string; keys: Map<string, [string, string]> } | undefined;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (line.startsWith(';') || line.startsWith('#')) { if (!cur) comments.push(line.slice(1).trim()); return; }
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec) {
      const name = sec[1].trim();
      cur = sections.get(name.toLowerCase()) ?? { name, keys: new Map() };
      sections.set(name.toLowerCase(), cur);
      return;
    }
    const eq = line.indexOf('=');
    if (eq < 0 || !cur) throw new EdsError(`Zeile ${i + 1}: „${line}“ ist weder Abschnitt noch Schlüssel=Wert`);
    const k = line.slice(0, eq).trim();
    cur.keys.set(k.toLowerCase(), [k, line.slice(eq + 1).trim()]);
  });
  return { sections, comments };
}

/** Zahl aus einer EDS: dezimal, 0x…, 0… (oktal), mit $NODEID-Ausdruck (z. B. $NODEID+0x180) */
export function parseNumber(text: string, nodeId = 0): number {
  const t = text.trim().replace(/\s+/g, '');
  if (!t) return 0;
  return t.split('+').reduce((sum, part) => {
    if (/^\$nodeid$/i.test(part)) return sum + nodeId;
    const neg = part.startsWith('-'), p = neg ? part.slice(1) : part;
    const n = /^0x/i.test(p) ? parseInt(p.slice(2), 16) : /^0[0-7]+$/.test(p) ? parseInt(p, 8) : Number(p);
    if (!Number.isFinite(n)) throw new EdsError(`„${text}“ ist keine Zahl`);
    return sum + (neg ? -n : n);
  }, 0);
}

/** Text eines Werts in der Datei → Bytes für den Datentyp */
export function valueFromText(type: DataType, text: string, nodeId: number): Uint8Array {
  if (type.kind === 'string') return new TextEncoder().encode(text);
  if (type.kind === 'octets' || type.kind === 'domain') return encodeValue(type, text);
  if (type.kind === 'real') return encodeValue(type, Number(text || 0));
  const t = text.trim();
  if (!t) return new Uint8Array(type.bits / 8);
  if (/\$nodeid/i.test(t)) return encodeValue(type, parseNumber(t, nodeId));
  const big = /^0x/i.test(t) ? BigInt(t) : /^-?\d+$/.test(t) ? BigInt(t) : BigInt(parseNumber(t, nodeId));
  return encodeValue(type, big);
}

/** Bytes → Text für die Anzeige oder die DCF */
export function valueText(v: OdVar, b: Uint8Array = v.value, hexInts = false): string {
  const x = decodeValue(v.type, b);
  if (typeof x === 'string') return x;
  if (x instanceof Uint8Array) return Array.from(x, n => hex(n, 2)).join(' ');
  if (hexInts && v.type.kind === 'uint') return '0x' + (typeof x === 'bigint' ? x.toString(16) : x.toString(16)).toUpperCase().padStart(v.type.bits / 4, '0');
  return String(x);
}

function accessOf(t: string): Access {
  const a = t.toLowerCase();
  if (a === 'ro' || a === 'wo' || a === 'rw' || a === 'rwr' || a === 'rww' || a === 'const') return a;
  throw new EdsError(`Zugriff „${t}“ unbekannt`);
}

/**
 * EDS oder DCF lesen. nodeId setzt $NODEID ein; ohne Angabe gilt [DeviceComissioning] NodeID, sonst 0.
 * Fehler im Aufbau (fehlende Pflichtschlüssel, unbekannter Datentyp) werfen EdsError mit dem Abschnitt.
 */
export function parseEds(text: string, opts: { fileName?: string; nodeId?: number } = {}): ObjectDictionary {
  const { sections, comments } = parseIni(text);
  const get = (s: string, k: string) => sections.get(s.toLowerCase())?.keys.get(k.toLowerCase())?.[1];
  const com = sections.get('devicecomissioning') ?? sections.get('devicecommissioning');
  const nodeId = opts.nodeId ?? (com?.keys.get('nodeid') ? parseNumber(com.keys.get('nodeid')![1]) : 0);
  const bitrate = com?.keys.get('baudrate') ? parseNumber(com.keys.get('baudrate')![1]) : 0;
  const num = (s: string, k: string) => { const v = get(s, k); return v === undefined || v === '' ? 0 : parseNumber(v); };
  const info: DeviceInfo = {
    vendorName: get('DeviceInfo', 'VendorName') ?? '', vendorNumber: num('DeviceInfo', 'VendorNumber'),
    productName: get('DeviceInfo', 'ProductName') ?? '', productNumber: num('DeviceInfo', 'ProductNumber'), revisionNumber: num('DeviceInfo', 'RevisionNumber'),
    bitrates: [10, 20, 50, 125, 250, 500, 800, 1000].filter(b => get('DeviceInfo', `BaudRate_${b}`) === '1'),
    nrOfRxPdo: num('DeviceInfo', 'NrOfRXPDO'), nrOfTxPdo: num('DeviceInfo', 'NrOfTXPDO'),
  };

  const indices: number[] = [];
  for (const list of ['MandatoryObjects', 'OptionalObjects', 'ManufacturerObjects']) {
    const n = num(list, 'SupportedObjects');
    for (let i = 1; i <= n; i++) {
      const v = get(list, String(i));
      if (v === undefined) throw new EdsError(`[${list}] Eintrag ${i} fehlt`);
      indices.push(parseNumber(v));
    }
  }

  const makeVar = (secName: string, sub: number): OdVar => {
    const s = sections.get(secName.toLowerCase());
    if (!s) throw new EdsError(`Abschnitt [${secName}] fehlt`);
    const k = (key: string) => s.keys.get(key.toLowerCase())?.[1];
    const dt = k('DataType');
    if (dt === undefined) throw new EdsError(`[${secName}] DataType fehlt`);
    const type = dataType(parseNumber(dt));
    if (!type) throw new EdsError(`[${secName}] Datentyp ${dt} unbekannt`);
    const defRaw = k('DefaultValue') ?? '';
    const param = k('ParameterValue');
    let value: Uint8Array;
    try { value = valueFromText(type, param ?? defRaw, nodeId); } catch (e) { throw new EdsError(`[${secName}] Wert „${param ?? defRaw}“: ${(e as Error).message}`); }
    return {
      sub, name: k('ParameterName') ?? '', type, access: accessOf(k('AccessType') ?? 'ro'), defaultText: defRaw,
      pdo: k('PDOMapping') === '1', low: k('LowLimit'), high: k('HighLimit'), value, changed: param !== undefined,
    };
  };

  const objects = new Map<number, OdObject>();
  const used = new Set<string>();
  for (const index of indices) {
    const secName = hex(index);
    const s = sections.get(secName.toLowerCase());
    if (!s) throw new EdsError(`Abschnitt [${secName}] fehlt`);
    used.add(secName.toLowerCase());
    const objectType = parseNumber(s.keys.get('objecttype')?.[1] ?? '7');
    const obj: OdObject = { index, name: s.keys.get('parametername')?.[1] ?? '', objectType, subs: new Map() };
    if (objectType === 8 || objectType === 9) {
      for (const [key, sec] of sections) {
        const m = new RegExp(`^${secName}sub([0-9a-f]+)$`, 'i').exec(key);
        if (!m) continue;
        used.add(key);
        const sub = parseInt(m[1], 16);
        obj.subs.set(sub, makeVar(sec.name, sub));
      }
      obj.subs = new Map([...obj.subs].sort((a, b) => a[0] - b[0]));
    } else obj.subs.set(0, makeVar(secName, 0));
    objects.set(index, obj);
  }

  // FileInfo, DeviceInfo usw. und unbekannte Abschnitte unverändert mitnehmen; Objektlisten und Inbetriebnahme schreibt writeDcf neu
  const rebuilt = new Set(['mandatoryobjects', 'optionalobjects', 'manufacturerobjects', 'devicecomissioning', 'devicecommissioning']);
  const extra = new Map<string, Map<string, string>>();
  for (const [key, s] of sections) {
    if (rebuilt.has(key) || used.has(key) || /^[0-9a-f]{4}(sub[0-9a-f]+)?$/i.test(key)) continue;
    extra.set(s.name, new Map([...s.keys.values()]));
  }
  return { fileName: opts.fileName ?? (get('FileInfo', 'FileName') ?? ''), info, nodeId, bitrate, objects, extra, comments };
}

/** Eintrag holen; undefined, wenn Objekt oder Subindex fehlen */
export const odVar = (od: ObjectDictionary, index: number, sub: number) => od.objects.get(index)?.subs.get(sub);

/** Wert als Zahl (Ganzzahl- und Gleitkommatypen); 0, wenn es den Eintrag nicht gibt */
export function odNumber(od: ObjectDictionary, index: number, sub: number): number {
  const v = odVar(od, index, sub);
  if (!v) return 0;
  const x = decodeValue(v.type, v.value);
  return typeof x === 'number' ? x : typeof x === 'bigint' ? Number(x) : 0;
}

/** Wert setzen (Zahl, Text oder Bytes); prüft Typ und Grenzen, Zugriff prüft der Aufrufer */
export function setOdValue(od: ObjectDictionary, index: number, sub: number, v: number | bigint | string | Uint8Array) {
  const e = odVar(od, index, sub);
  if (!e) throw new EdsError(`Objekt ${hex(index)}h:${hex(sub, 2)}h gibt es nicht`);
  const b = v instanceof Uint8Array ? v : typeof v === 'string' && e.type.kind !== 'string' ? valueFromText(e.type, v, od.nodeId) : encodeValue(e.type, v);
  checkLimits(e, b);
  e.value = b; e.changed = true;
}

/** Grenzen aus LowLimit/HighLimit; wirft RangeError */
export function checkLimits(e: OdVar, b: Uint8Array) {
  if (e.type.kind !== 'int' && e.type.kind !== 'uint') return;
  const x = decodeValue(e.type, b) as number | bigint;
  if (e.low && BigInt(x) < BigInt(parseNumber(e.low))) throw new RangeError(`${x} liegt unter der Grenze ${e.low}`);
  if (e.high && BigInt(x) > BigInt(parseNumber(e.high))) throw new RangeError(`${x} liegt über der Grenze ${e.high}`);
}

/**
 * DCF schreiben: alle Objekte mit DefaultValue wie gelesen und ParameterValue = aktueller Wert, dazu [DeviceComissioning]
 * mit Node-ID und Bitrate. Nicht ausgewertete Abschnitte gehen unverändert mit.
 */
export function writeDcf(od: ObjectDictionary, opts: { nodeId?: number; bitrate?: number; nodeName?: string } = {}): string {
  const out: string[] = [];
  for (const c of od.comments) out.push(`; ${c}`);
  if (od.comments.length) out.push('');
  const block = (name: string, kv: [string, string | number][]) => { out.push(`[${name}]`, ...kv.map(([k, v]) => `${k}=${v}`), ''); };
  for (const [name, keys] of od.extra) block(name, [...keys]);
  block('DeviceComissioning', [['NodeID', opts.nodeId ?? od.nodeId], ['NodeName', opts.nodeName ?? od.info.productName], ['Baudrate', opts.bitrate ?? od.bitrate], ['NetNumber', 0], ['NetworkName', ''], ['CANopenManager', 0], ['LSS_SerialNumber', 0]]);
  const lists: Record<string, number[]> = { MandatoryObjects: [], OptionalObjects: [], ManufacturerObjects: [] };
  for (const i of od.objects.keys()) {
    if (i === 0x1000 || i === 0x1001 || i === 0x1018) lists.MandatoryObjects.push(i);
    else if (i >= 0x2000 && i < 0x6000) lists.ManufacturerObjects.push(i);
    else lists.OptionalObjects.push(i);
  }
  for (const [name, ids] of Object.entries(lists)) block(name, [['SupportedObjects', ids.length], ...ids.map((id, k) => [String(k + 1), `0x${hex(id)}`] as [string, string])]);
  const varKeys = (v: OdVar): [string, string | number][] => {
    const kv: [string, string | number][] = [['ParameterName', v.name], ['ObjectType', '0x7'], ['DataType', `0x${hex(v.type.code)}`], ['AccessType', v.access]];
    if (v.low) kv.push(['LowLimit', v.low]);
    if (v.high) kv.push(['HighLimit', v.high]);
    kv.push(['DefaultValue', v.defaultText], ['PDOMapping', v.pdo ? 1 : 0], ['ParameterValue', valueText(v, v.value, true)]);
    return kv;
  };
  for (const o of od.objects.values()) {
    if (o.objectType === 8 || o.objectType === 9) {
      block(hex(o.index), [['ParameterName', o.name], ['ObjectType', `0x${o.objectType.toString(16)}`], ['SubNumber', o.subs.size]]);
      for (const v of o.subs.values()) block(`${hex(o.index)}sub${v.sub.toString(16).toUpperCase()}`, varKeys(v));
    } else {
      const v = o.subs.get(0)!;
      block(hex(o.index), varKeys(v).map(kv => (kv[0] === 'ObjectType' ? ['ObjectType', `0x${o.objectType.toString(16)}`] : kv)));
    }
  }
  return out.join('\n');
}

/** Tiefe Kopie, z. B. ein Verzeichnis je Knoten aus derselben EDS: Vorgaben mit $NODEID gelten dann für nodeId */
export function cloneOd(od: ObjectDictionary, nodeId = od.nodeId): ObjectDictionary {
  const objects = new Map<number, OdObject>();
  for (const [i, o] of od.objects) {
    objects.set(i, { ...o, subs: new Map([...o.subs].map(([s, v]) => {
      const value = !v.changed && /\$nodeid/i.test(v.defaultText) ? valueFromText(v.type, v.defaultText, nodeId) : v.value.slice();
      return [s, { ...v, value }];
    })) });
  }
  return { ...od, objects, nodeId };
}
