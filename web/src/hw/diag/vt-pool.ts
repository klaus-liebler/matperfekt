// Maskensatz eines ISOBUS-Geräts für das Virtual Terminal (Object Pool, ISO 11783-6): lesen, prüfen, schreiben.
// Aufbau der Objekte, Attributnummern und Farbtafel nach AgIsoStack++ (MIT), eigener Code.

export const T = {
  workingSet: 0, dataMask: 1, alarmMask: 2, container: 3, softKeyMask: 4, key: 5, button: 6, inputBoolean: 7, inputString: 8, inputNumber: 9, inputList: 10,
  outputString: 11, outputNumber: 12, line: 13, rectangle: 14, ellipse: 15, polygon: 16, meter: 17, linearBar: 18, archedBar: 19, picture: 20,
  numberVariable: 21, stringVariable: 22, font: 23, lineAttributes: 24, fillAttributes: 25, inputAttributes: 26, pointer: 27, macro: 28,
  windowMask: 34, keyGroup: 35, graphicsContext: 36, outputList: 37, extendedInputAttributes: 38, colourMap: 39, labels: 40, graphicData: 46, specialControls: 47, scaledGraphic: 48,
} as const;
export const NO_OBJECT = 0xffff;

export interface VtChild { id: number; x: number; y: number }
export interface VtMacroRef { event: number; macro: number }
export interface VtObject {
  id: number; type: number;
  /** Zahlenfelder, Namen wie im Aufbau unten */
  f: Record<string, number>;
  children: VtChild[]; items: number[]; macros: VtMacroRef[]; points: [number, number][];
  /** Text (Zeichensatz aus der Schrift), Bilddaten, Farbtafel */
  bytes: Uint8Array;
  commands: Uint8Array[]; languages: string[];
}

type Kind = 'u8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32';
/**
 * Aufbau je Objektart. name:Art@Attribut (r = nur lesbar); #c #i #m #l #p #P sind die Anzahlen von Kindern, Verweisen, Makros,
 * Sprachen, Punkten und beschrifteten Objekten, *c … die Listen dazu. text8/text16/data32: Länge und Bytes;
 * length32: nur die Länge, *d die Bytes dazu.
 */
const FONT_BOX = 'width:u16@1 height:u16@2 bg:u8@3 font:u16@4';
const LAYOUT: Record<number, string> = {
  [T.workingSet]: 'bg:u8@1 selectable:u8@2 activeMask:u16@3 #c #m #l *c *m *l',
  [T.dataMask]: 'bg:u8@1 softKeys:u16@2 #c #m *c *m',
  [T.alarmMask]: 'bg:u8@1 softKeys:u16@2 priority:u8@3 signal:u8@4 #c #m *c *m',
  [T.container]: 'width:u16@1 height:u16@2 hidden:u8@3 #c #m *c *m',
  [T.softKeyMask]: 'bg:u8@1 #i #m *i *m',
  [T.key]: 'bg:u8@1 key:u8@2 #c #m *c *m',
  [T.button]: 'width:u16@1 height:u16@2 bg:u8@3 border:u8@4 key:u8@5 options:u8@6 #c #m *c *m',
  [T.inputBoolean]: 'bg:u8@1 width:u16@2 font:u16@3 variable:u16@4 value:u8@5r enabled:u8@6 #m *m',
  [T.inputString]: `${FONT_BOX} input:u16@5 options:u8@6 variable:u16@7 justify:u8@8 text8 enabled:u8@9 #m *m`,
  [T.inputNumber]: `${FONT_BOX} options:u8@5 variable:u16@6 value:u32@14r min:u32@7 max:u32@8 offset:i32@9 scale:f32@10 decimals:u8@11 format:u8@12 justify:u8@13 enabled:u8@15 #m *m`,
  [T.inputList]: 'width:u16@1 height:u16@2 variable:u16@3 value:u8@4r #i enabled:u8@5 #m *i *m',
  [T.outputString]: `${FONT_BOX} options:u8@5 variable:u16@6 justify:u8@7 text16 #m *m`,
  [T.outputNumber]: `${FONT_BOX} options:u8@5 variable:u16@6 value:u32@12r offset:i32@7 scale:f32@8 decimals:u8@9 format:u8@10 justify:u8@11 #m *m`,
  [T.line]: 'line:u16@1 width:u16@2 height:u16@3 direction:u8@4 #m *m',
  [T.rectangle]: 'line:u16@1 width:u16@2 height:u16@3 suppress:u8@4 fill:u16@5 #m *m',
  [T.ellipse]: 'line:u16@1 width:u16@2 height:u16@3 kind:u8@4 start:u8@5 end:u8@6 fill:u16@7 #m *m',
  [T.polygon]: 'width:u16@1 height:u16@2 line:u16@3 fill:u16@4 kind:u8@5 #p #m *p *m',
  [T.meter]: 'width:u16@1 needle:u8@2 border:u8@3 arc:u8@4 options:u8@5 ticks:u8@6 start:u8@7 end:u8@8 min:u16@9 max:u16@10 variable:u16@11 value:u16@12r #m *m',
  [T.linearBar]: 'width:u16@1 height:u16@2 colour:u8@3 targetColour:u8@4 options:u8@5 ticks:u8@6 min:u16@7 max:u16@8 variable:u16@9 value:u16@12r targetVariable:u16@10 target:u16@11 #m *m',
  [T.archedBar]: 'width:u16@1 height:u16@2 colour:u8@3 targetColour:u8@4 options:u8@5 start:u8@6 end:u8@7 barWidth:u16@8 min:u16@9 max:u16@10 variable:u16@11 value:u16@14r targetVariable:u16@12 target:u16@13 #m *m',
  [T.picture]: 'width:u16@1 actualWidth:u16@4r actualHeight:u16@5r format:u8@6r options:u8@2 transparent:u8@3 length32 #m *d *m',
  [T.numberVariable]: 'value:u32@1r',
  [T.stringVariable]: 'text16',
  [T.font]: 'colour:u8@1 size:u8@2 type:u8@3 style:u8@4 #m *m',
  [T.lineAttributes]: 'colour:u8@1 width:u8@2 art:u16@3 #m *m',
  [T.fillAttributes]: 'kind:u8@1 colour:u8@2 pattern:u16@3 #m *m',
  [T.inputAttributes]: 'validation:u8@1 text8 #m *m',
  [T.pointer]: 'value:u16@1r',
  [T.macro]: 'commands',
  29: 'bg:u8 kind:u8 #c *c', 30: 'bg:u8 kind:u8 input:u8 #c *c', 31: 'bg:u8@1 kind:u8@2 #c *c', 32: 'bg:u8@1 kind:u8@2 #c *c', 33: 'kind:u8@1 value:u16@2',
  [T.windowMask]: 'columns:u8 rows:u8 window:u8 bg:u8@1 options:u8@2 name:u16@3 title:u16 icon:u16 #i #c #m *i *c *m',
  [T.keyGroup]: 'options:u8@1 name:u16@2 icon:u16 #i #m *i *m',
  [T.graphicsContext]: 'width:u16@1 height:u16@2 viewX:i16@3 viewY:i16@4 canvasWidth:u16@5 canvasHeight:u16@6 zoom:f32@7 cursorX:i16@8 cursorY:i16@9 colour:u8@10 bg:u8@11 font:u16@12 line:u16@13 fill:u16@14 format:u8@15 options:u8@16 transparent:u8@17',
  [T.outputList]: 'width:u16@1 height:u16@2 variable:u16@3 value:u8@4r #i #m *i *m',
  [T.extendedInputAttributes]: 'validation:u8@1 planes',
  [T.colourMap]: 'colours',
  [T.labels]: 'labels',
  [T.graphicData]: 'format:u8@1 data32',
  [T.specialControls]: 'text16',
  [T.scaledGraphic]: 'width:u16@1 height:u16@2 scaling:u8@3 options:u8@4 value:u16@5r #m *m',
};
interface Token { what: string; kind?: Kind; aid?: number; readOnly?: boolean }
const TOKENS = new Map(Object.entries(LAYOUT).map(([t, s]) => [Number(t), s.split(' ').map((w): Token => {
  const m = /^(\w+):(\w+?)(?:@(\d+)(r)?)?$/.exec(w);
  return m ? { what: m[1], kind: m[2] as Kind, aid: m[3] ? Number(m[3]) : undefined, readOnly: !!m[4] } : { what: w };
})]));
/** Objektarten, die sich lesen lassen */
export const READABLE_TYPES = [...TOKENS.keys()];
const SIZE: Record<Kind, number> = { u8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4 };
const get = (v: DataView, k: Kind, p: number) => k === 'u8' ? v.getUint8(p) : k === 'u16' ? v.getUint16(p, true) : k === 'i16' ? v.getInt16(p, true) : k === 'u32' ? v.getUint32(p, true) : k === 'i32' ? v.getInt32(p, true) : Number(v.getFloat32(p, true).toPrecision(7));
const put = (v: DataView, k: Kind, x: number) => { if (k === 'u8') v.setUint8(0, x); else if (k === 'u16') v.setUint16(0, x, true); else if (k === 'i16') v.setInt16(0, x, true); else if (k === 'u32') v.setUint32(0, x, true); else if (k === 'i32') v.setInt32(0, x, true); else v.setFloat32(0, x, true); };

/** Attribut mit seiner Nummer; undefined: gibt es an dieser Objektart nicht */
export const attribute = (type: number, aid: number) => TOKENS.get(type)?.find(t => t.kind && t.aid === aid);
/** 32-Bit-Feld einer Botschaft ↔ Zahl des Attributs */
export function attributeValue(t: Token, raw: number) { const v = new DataView(new ArrayBuffer(4)); v.setUint32(0, raw, true); return get(v, t.kind!, 0); }
export function attributeRaw(t: Token, x: number) { const v = new DataView(new ArrayBuffer(4)); put(v, t.kind!, x); return v.getUint32(0, true); }

/** Fehler im Maskensatz mit Verursacher, für die Antwort an das Gerät */
export class PoolError extends Error { constructor(m: string, public object = NO_OBJECT, public parent = NO_OBJECT, public unsupported = false) { super(`Maskensatz: ${m}`); } }

const empty = (id: number, type: number): VtObject => ({ id, type, f: {}, children: [], items: [], macros: [], points: [], bytes: new Uint8Array(0), commands: [], languages: [] });
export const vtObject = (id: number, type: number, f: Record<string, number> = {}, rest: Partial<Omit<VtObject, 'id' | 'type' | 'f'>> = {}): VtObject => ({ ...empty(id, type), ...rest, f });

/** Länge eines Befehls in einem Makro */
function commandLength(d: Uint8Array, p: number) {
  if (d[p] === 0xb4) return 9;
  if (d[p] === 0xb3) return Math.max(8, 5 + (d[p + 3] | d[p + 4] << 8));
  if (d[p] === 0xb8) return d[p + 3] === 0x0c ? Math.max(8, 5 + 4 * d[p + 4]) : d[p + 3] === 0x0d ? Math.max(8, 6 + d[p + 5]) : d[p + 3] === 0x10 ? 12 : 8;
  return 8;
}

/** Liest Objekte; wirft PoolError mit Stelle und Grund. Gleiche Nummer ersetzt (das Gerät darf Objekte nachladen) */
export function parsePool(d: Uint8Array, into = new Map<number, VtObject>()) {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let p = 0, id = NO_OBJECT;
  const take = (n: number) => { if (p + n > d.length) throw new PoolError(`endet mitten in Objekt ${id}`, id); p += n; return p - n; };
  const num = (k: Kind) => get(v, k, take(SIZE[k])), bytes = (n: number) => { const a = take(n); return d.slice(a, a + n); };
  while (p < d.length) {
    const at = p;
    id = num('u16');
    const o = empty(id, num('u8')), tokens = TOKENS.get(o.type);
    if (!tokens) throw new PoolError(`Objekt ${id} hat die Art ${o.type}, die MatPerfekt nicht kennt (Byte ${at})`, id, NO_OBJECT, true);
    const n: Record<string, number> = {};
    const list = <X>(k: string, f: () => X) => Array.from({ length: n[k] ?? 0 }, f);
    for (const t of tokens) {
      if (t.kind) o.f[t.what] = num(t.kind);
      else if (t.what[0] === '#') n[t.what[1]] = num('u8');
      else switch (t.what) {
        case '*c': o.children = list('c', () => ({ id: num('u16'), x: num('i16'), y: num('i16') })); break;
        case '*i': o.items = list('i', () => num('u16')); break;
        case '*l': o.languages = list('l', () => String.fromCharCode(...bytes(2))); break;
        case '*p': o.points = list('p', () => [num('u16'), num('u16')]); break;
        case '*m':
          for (let i = 0; i < (n.m ?? 0); i++) {
            const event = num('u8'), low = num('u8');
            // Ereignis 255: Makronummer mit 16 Bit, sie belegt zwei Plätze
            if (event === 255) { const e = num('u8'); o.macros.push({ event: e, macro: low | num('u8') << 8 }); i++; } else o.macros.push({ event, macro: low });
          }
          break;
        case 'text8': o.bytes = bytes(num('u8')); break;
        case 'text16': o.bytes = bytes(num('u16')); break;
        case 'data32': o.bytes = bytes(num('u32')); break;
        case 'length32': n.d = num('u32'); break;
        case '*d': o.bytes = bytes(n.d); break;
        case 'colours': o.bytes = bytes(num('u16')); break;
        case 'labels': o.bytes = bytes(7 * num('u16')); break;
        case 'planes': { const from = p + 1; for (let k = num('u8'); k > 0; k--) { take(1); take(4 * num('u8')); } o.bytes = d.slice(from, p); o.f.planes = d[from - 1]; break; }
        case 'commands': {
          const c = bytes(num('u16'));
          for (let q = 0; q < c.length;) { const len = commandLength(c, q); if (q + len > c.length) throw new PoolError(`Makro ${id} endet mitten in einem Befehl`, id); o.commands.push(c.slice(q, q + len)); q += len; }
          break;
        }
        default: throw new Error(t.what);
      }
    }
    into.set(id, o);
  }
  return into;
}

export function encodePool(objects: Iterable<VtObject>): Uint8Array {
  const out: number[] = [];
  const num = (k: Kind, x: number) => { const v = new DataView(new ArrayBuffer(SIZE[k])); put(v, k, x); out.push(...new Uint8Array(v.buffer)); };
  const raw = (b: ArrayLike<number>) => { for (let i = 0; i < b.length; i++) out.push(b[i]); };
  for (const o of objects) {
    const wide = o.macros.filter(m => m.macro > 255).length;
    const count: Record<string, number> = { c: o.children.length, i: o.items.length, m: o.macros.length + wide, l: o.languages.length, p: o.points.length };
    num('u16', o.id); num('u8', o.type);
    for (const t of TOKENS.get(o.type)!) {
      if (t.kind) num(t.kind, o.f[t.what] ?? 0);
      else if (t.what[0] === '#') num('u8', count[t.what[1]]);
      else switch (t.what) {
        case '*c': for (const c of o.children) { num('u16', c.id); num('i16', c.x); num('i16', c.y); } break;
        case '*i': for (const i of o.items) num('u16', i); break;
        case '*l': for (const l of o.languages) raw([l.charCodeAt(0), l.charCodeAt(1)]); break;
        case '*p': for (const [x, y] of o.points) { num('u16', x); num('u16', y); } break;
        case '*m': for (const m of o.macros) raw(m.macro > 255 ? [255, m.macro & 255, m.event, m.macro >> 8] : [m.event, m.macro]); break;
        case 'text8': num('u8', o.bytes.length); raw(o.bytes); break;
        case 'text16': case 'colours': num('u16', o.bytes.length); raw(o.bytes); break;
        case 'data32': num('u32', o.bytes.length); raw(o.bytes); break;
        case 'length32': num('u32', o.bytes.length); break;
        case '*d': raw(o.bytes); break;
        case 'labels': num('u16', o.bytes.length / 7); raw(o.bytes); break;
        case 'planes': num('u8', o.f.planes); raw(o.bytes); break;
        case 'commands': num('u16', o.commands.reduce((a, c) => a + c.length, 0)); o.commands.forEach(raw); break;
      }
    }
  }
  return Uint8Array.from(out);
}

export const isMask = (o?: VtObject) => o?.type === T.dataMask || o?.type === T.alarmMask;
/** Felder, die auf andere Objekte zeigen */
const REFERENCES = ['softKeys', 'font', 'input', 'variable', 'targetVariable', 'line', 'fill', 'pattern'];

/**
 * Prüft den Satz: genau ein Working Set, seine Maske mit allem Sichtbaren vorhanden, kein Objekt in sich selbst.
 * Verweise ins Leere an anderer Stelle kommen bei echten Geräten vor; sie stehen in der Rückgabe.
 */
export function checkPool(objects: ReadonlyMap<number, VtObject>): string[] {
  const sets = [...objects.values()].filter(o => o.type === T.workingSet), warnings: string[] = [];
  if (sets.length !== 1) throw new PoolError(sets.length ? 'mehr als ein Working Set' : 'ohne Working Set', sets[1]?.id);
  const start = objects.get(sets[0].f.activeMask);
  if (!start || !isMask(start)) throw new PoolError(`aktive Maske ${sets[0].f.activeMask} fehlt`, sets[0].f.activeMask, sets[0].id);
  const done = new Set<number>(), open = new Set<number>();
  const visit = (o: VtObject, strict: boolean) => {
    if (open.has(o.id)) throw new PoolError(`Objekt ${o.id} enthält sich selbst`, o.id);
    if (done.has(o.id)) return;
    open.add(o.id);
    const parts = [...o.children.map(c => c.id), ...o.items, ...(isMask(o) ? [o.f.softKeys] : [])].filter(id => id !== NO_OBJECT);
    for (const id of parts) {
      const x = objects.get(id), text = `Objekt ${o.id} verweist auf das fehlende Objekt ${id}`;
      if (x) visit(x, strict); else if (strict) throw new PoolError(text, id, o.id); else warnings.push(text);
    }
    for (const id of [...REFERENCES.filter(k => k in o.f && !(k === 'softKeys')).map(k => o.f[k]), ...o.macros.map(m => m.macro)]) if (id !== NO_OBJECT && !objects.has(id)) warnings.push(`Objekt ${o.id} verweist auf das fehlende Objekt ${id}`);
    open.delete(o.id); done.add(o.id);
  };
  visit(start, true);
  for (const o of objects.values()) visit(o, false);
  return warnings;
}

/** Standardfarben 0 … 255 als #rrggbb; 232 … 255 darf jedes Terminal selbst belegen, hier Grautöne */
export const COLOURS: readonly string[] = (() => {
  const h = (...c: number[]) => '#' + c.map(x => x.toString(16).padStart(2, '0')).join('');
  const base = [[0, 0, 0], [255, 255, 255], [0, 153, 0], [0, 153, 153], [153, 0, 0], [153, 0, 153], [153, 153, 0], [204, 204, 204], [153, 153, 153], [0, 0, 255], [0, 255, 0], [0, 255, 255], [255, 0, 0], [255, 0, 255], [255, 255, 0], [0, 0, 153]];
  return [...base.map(c => h(...c)), ...Array.from({ length: 216 }, (_, i) => h(51 * Math.floor(i / 36), 51 * (Math.floor(i / 6) % 6), 51 * (i % 6))), ...Array.from({ length: 24 }, (_, i) => h(...Array(3).fill(Math.round(10 * (i + 1) + i * 0.2))))];
})();

/** Breite und Höhe der Schriftgrößen 0 … 14 in Bildpunkten */
export const FONT_SIZES: readonly [number, number][] = [[6, 8], [8, 8], [8, 12], [12, 16], [16, 16], [16, 24], [24, 32], [32, 32], [32, 48], [48, 64], [64, 64], [64, 96], [96, 128], [128, 128], [128, 192]];
export const STYLE = { bold: 1, crossed: 2, underlined: 4, italic: 8, inverted: 16, flashing: 32, hiddenFlashing: 64, proportional: 128 } as const;

const CHARSETS: Record<number, string> = { 0: 'windows-1252', 1: 'iso-8859-15', 2: 'iso-8859-2', 4: 'iso-8859-4', 5: 'iso-8859-5', 7: 'iso-8859-7' };
/** Text mit dem Zeichensatz der Schrift; mit FF FE davor sind es 16-Bit-Zeichen */
export const vtText = (b: Uint8Array, charset = 0) => (b[0] === 0xff && b[1] === 0xfe ? new TextDecoder('utf-16le').decode(b.subarray(2)) : new TextDecoder(CHARSETS[charset] ?? 'windows-1252').decode(b)).replace(/\0+$/, '');
/** Umkehrung; undefined, wenn ein Zeichen im Zeichensatz fehlt */
export function vtBytes(s: string, charset = 0) {
  const all = new TextDecoder(CHARSETS[charset] ?? 'windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i)), r = [...s].map(c => all.indexOf(c));
  return r.includes(-1) ? undefined : Uint8Array.from(r);
}

/** Bildpunkte eines Bildes als Farbnummern, zeilenweise */
export function picturePixels(o: VtObject): Uint8Array {
  const { actualWidth: w, actualHeight: h, format, options } = o.f, out = new Uint8Array(w * h), per = format === 0 ? 8 : format === 1 ? 2 : 1;
  let k = 0;
  // Jede Zeile beginnt mit einem neuen Byte
  const byte = (b: number) => { for (let i = 0; i < per && k < out.length; i++) { out[k++] = per === 8 ? b >> 7 - i & 1 : per === 2 ? (i ? b & 15 : b >> 4) : b; if (k % w === 0) break; } };
  if (options & 4) for (let i = 0; i + 1 < o.bytes.length; i += 2) for (let n = o.bytes[i]; n > 0; n--) byte(o.bytes[i + 1]);
  else for (const b of o.bytes) byte(b);
  return out;
}

// ---- Werte und sichtbare Bedienelemente ----

export type Pool = ReadonlyMap<number, VtObject>;
/** Objektzeiger auflösen; undefined: zeigt auf nichts */
export function resolve(pool: Pool, id: number): VtObject | undefined {
  let o = pool.get(id);
  for (let k = 0; o?.type === T.pointer && k < 8; k++) o = pool.get(o.f.value);
  return o?.type === T.pointer ? undefined : o;
}
/** Wo der Wert eines Objekts steht: in der verwiesenen Variablen oder im Objekt selbst */
export const valueHolder = (pool: Pool, o: VtObject, field = 'variable') => pool.get(o.f[field] ?? NO_OBJECT) ?? o;
export const numberOf = (pool: Pool, o: VtObject) => valueHolder(pool, o).f.value;
export const charsetOf = (pool: Pool, o: VtObject) => pool.get(o.f.font)?.f.type ?? 0;
export const textOf = (pool: Pool, o: VtObject) => vtText(valueHolder(pool, o).bytes, charsetOf(pool, o));

/** Zahl, wie sie auf der Maske steht: (roh + offset) · scale mit den Nachkommastellen des Objekts */
export function formatNumber(o: VtObject, raw: number) {
  const { offset, scale, decimals, format, options } = o.f, v = (raw + offset) * scale;
  if (options & 4 && v === 0) return '';
  const k = 10 ** decimals, x = options & 8 ? Math.trunc(v * k) / k : v;
  return (format & 1 ? x.toExponential(decimals) : x.toFixed(Math.min(decimals, 20))).replace('.', ',');
}
/** Eingabe umrechnen; wirft, wenn sie nicht in die Grenzen des Objekts passt */
export function enteredNumber(o: VtObject, shown: number) {
  const raw = Math.round(shown / o.f.scale - o.f.offset);
  if (!Number.isFinite(raw) || raw < o.f.min || raw > o.f.max) throw new Error(`Erlaubt sind ${formatNumber({ ...o, f: { ...o.f, options: 0 } }, o.f.min)} bis ${formatNumber({ ...o, f: { ...o.f, options: 0 } }, o.f.max)}`);
  return raw;
}

const INPUTS: number[] = [T.inputBoolean, T.inputString, T.inputNumber, T.inputList];
export const isInput = (o: VtObject) => INPUTS.includes(o.type);
export const isEnabled = (o: VtObject) => o.type === T.button ? !(o.f.options & 16) : isInput(o) ? !!(o.f.enabled & 1) : o.type === T.key;

/** Tasten, Knöpfe und Eingabefelder, die auf der Maske zu sehen sind */
export function controls(pool: Pool, mask: number): VtObject[] {
  const out: VtObject[] = [];
  const walk = (id: number, depth: number) => {
    const o = resolve(pool, id);
    if (!o || depth > 16 || (o.type === T.container && o.f.hidden)) return;
    if (o.type === T.button || isInput(o)) { if (!out.includes(o)) out.push(o); if (o.type !== T.button) return; }
    for (const c of o.children) walk(c.id, depth + 1);
    if (o.type === T.outputList) walk(o.items[numberOf(pool, o)] ?? NO_OBJECT, depth + 1);
  };
  const m = pool.get(mask);
  if (!m) return out;
  walk(mask, 0);
  for (const k of softKeys(pool, mask)) if (k && !out.includes(k)) out.push(k);
  return out;
}
/** Tasten am Rand der Maske in ihrer Reihenfolge; undefined: freier Platz */
export const softKeys = (pool: Pool, mask: number) => (pool.get(pool.get(mask)?.f.softKeys ?? NO_OBJECT)?.items ?? []).map(id => { const k = resolve(pool, id); return k?.type === T.key ? k : undefined; });

/** Alle Texte und Zahlen unter einem Objekt in Reihenfolge, für Beschriftungen und Skripte */
export function caption(pool: Pool, o: VtObject): string {
  const out: string[] = [];
  const walk = (x: VtObject | undefined, depth: number) => {
    if (!x || depth > 16 || (x.type === T.container && x.f.hidden)) return;
    if (x.type === T.outputString || x.type === T.inputString) out.push(textOf(pool, x).trim());
    else if (x.type === T.outputNumber || x.type === T.inputNumber) out.push(formatNumber(x, numberOf(pool, x)));
    else if (x.type === T.inputList || x.type === T.outputList) walk(resolve(pool, x.items[numberOf(pool, x)] ?? NO_OBJECT), depth + 1);
    else if (x.type === T.inputBoolean) out.push(numberOf(pool, x) ? 'ein' : 'aus');
    for (const c of x.children) walk(resolve(pool, c.id), depth + 1);
  };
  walk(o, 0);
  return out.filter(Boolean).join(' ');
}
