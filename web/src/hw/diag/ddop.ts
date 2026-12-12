// Gerätebeschreibung eines ISOBUS-Anbaugeräts (DDOP, ISO 11783-10): lesen, prüfen, schreiben.
// Aufbau der Objekte nach AgIsoStack++ (MIT), eigener Code.

export type DdopObject =
  | { kind: 'DVC'; id: number; name: string; software: string; nameBytes: Uint8Array; serial: string; structure: Uint8Array; localization: Uint8Array }
  | { kind: 'DET'; id: number; type: number; name: string; element: number; parent: number; children: number[] }
  | { kind: 'DPD'; id: number; ddi: number; properties: number; trigger: number; name: string; presentation: number }
  | { kind: 'DPT'; id: number; ddi: number; value: number; name: string; presentation: number }
  | { kind: 'DVP'; id: number; offset: number; scale: number; decimals: number; unit: string };
type Of<K> = Extract<DdopObject, { kind: K }>;

export const NULL_OBJECT = 0xffff;
export const ELEMENT_TYPES = ['', 'Gerät', 'Funktion', 'Behälter', 'Abschnitt', 'Einheit', 'Kupplung', 'Ortsbezug'];
const KINDS = ['DVC', 'DET', 'DPD', 'DPT', 'DVP'];

export class Ddop {
  readonly objects = new Map<number, DdopObject>();
  get device() { return [...this.objects.values()].find((o): o is Of<'DVC'> => o.kind === 'DVC'); }
  get elements() { return [...this.objects.values()].filter((o): o is Of<'DET'> => o.kind === 'DET').sort((a, b) => a.element - b.element); }
  /** Prozessdaten und feste Werte eines Elements */
  values(e: Of<'DET'>) { return e.children.map(c => this.objects.get(c)).filter((o): o is Of<'DPD'> | Of<'DPT'> => o?.kind === 'DPD' || o?.kind === 'DPT'); }
  presentation(id: number) { const o = this.objects.get(id); return o?.kind === 'DVP' ? o : undefined; }
}

/** Liest einen Objektpool; wirft mit Stelle und Grund, wenn er nicht stimmt */
export function parseDdop(d: Uint8Array): Ddop {
  const pool = new Ddop(), v = new DataView(d.buffer, d.byteOffset, d.byteLength), td = new TextDecoder();
  let p = 0;
  const take = (n: number) => { if (p + n > d.length) throw new Error(`Gerätebeschreibung endet mitten in einem Objekt (Byte ${p})`); p += n; return p - n; };
  // f32: auf die 7 Stellen gerundet, die 32 Bit hergeben; sonst wird aus 0,0001 der Wert 0,0000999999975
  const u8 = () => d[take(1)], u16 = () => v.getUint16(take(2), true), i32 = () => v.getInt32(take(4), true), f32 = () => Number(v.getFloat32(take(4), true).toPrecision(7));
  const bytes = (n: number) => { const a = take(n); return d.slice(a, a + n); }, text = () => td.decode(bytes(u8()));
  const kindAt = (i: number) => String.fromCharCode(...d.subarray(i, i + 3));
  while (p < d.length) {
    const at = p, kind = kindAt(take(3)), id = u16();
    let o: DdopObject;
    if (kind === 'DVC') {
      o = { kind, id, name: text(), software: text(), nameBytes: bytes(8), serial: text(), structure: bytes(7), localization: bytes(7) };
      // Ab Version 4 kann eine erweiterte Strukturkennung folgen (Länge, dann Bytes)
      if (p < d.length && !KINDS.includes(kindAt(p))) bytes(u8());
    } else if (kind === 'DET') o = { kind, id, type: u8(), name: text(), element: u16(), parent: u16(), children: Array.from({ length: u16() }, u16) };
    else if (kind === 'DPD') o = { kind, id, ddi: u16(), properties: u8(), trigger: u8(), name: text(), presentation: u16() };
    else if (kind === 'DPT') o = { kind, id, ddi: u16(), value: i32(), name: text(), presentation: u16() };
    else if (kind === 'DVP') o = { kind, id, offset: i32(), scale: f32(), decimals: u8(), unit: text() };
    else throw new Error(`Gerätebeschreibung: unbekanntes Objekt an Byte ${at}`);
    if (pool.objects.has(id)) throw new Error(`Gerätebeschreibung: Objekt ${id} doppelt`);
    pool.objects.set(id, o);
  }
  if (!pool.device) throw new Error('Gerätebeschreibung ohne Gerät (DVC)');
  for (const e of pool.elements) for (const c of e.children) if (!pool.objects.has(c)) throw new Error(`Gerätebeschreibung: Element ${e.element} verweist auf fehlendes Objekt ${c}`);
  return pool;
}

export function encodeDdop(objects: DdopObject[]): Uint8Array {
  const out: number[] = [], te = new TextEncoder();
  const num = (n: number, set: (v: DataView) => void) => { const b = new DataView(new ArrayBuffer(n)); set(b); out.push(...new Uint8Array(b.buffer)); };
  const u16 = (x: number) => num(2, v => v.setUint16(0, x, true)), i32 = (x: number) => num(4, v => v.setInt32(0, x, true));
  const text = (s: string) => { const b = te.encode(s); if (b.length > 32) throw new RangeError(`„${s}“ ist länger als 32 Byte`); out.push(b.length, ...b); };
  for (const o of objects) {
    out.push(...te.encode(o.kind)); u16(o.id);
    if (o.kind === 'DVC') { text(o.name); text(o.software); out.push(...o.nameBytes); text(o.serial); out.push(...o.structure, ...o.localization); }
    else if (o.kind === 'DET') { out.push(o.type); text(o.name); u16(o.element); u16(o.parent); u16(o.children.length); o.children.forEach(u16); }
    else if (o.kind === 'DPD') { u16(o.ddi); out.push(o.properties, o.trigger); text(o.name); u16(o.presentation); }
    else if (o.kind === 'DPT') { u16(o.ddi); i32(o.value); text(o.name); u16(o.presentation); }
    else { i32(o.offset); num(4, v => v.setFloat32(0, o.scale, true)); out.push(o.decimals); text(o.unit); }
  }
  return Uint8Array.from(out);
}
