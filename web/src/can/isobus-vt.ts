// MatPerfekt als Virtual Terminal am ISOBUS (docs/can-isobus.md): nimmt die Masken der Geräte an, führt ihre Änderungen aus
// und meldet die Bedienung zurück. Gezeichnet wird in ui/vt-draw.ts. Ablauf und Zahlenwerte nach AgIsoStack++ (MIT), eigener Code.
import type { DiagPort, Timer } from '../hw/diag/port';
import { GLOBAL, J1939Node, PGN, type J1939Message } from '../hw/diag/j1939';
import { attribute, attributeRaw, attributeValue, checkPool, controls, isEnabled, isInput, isMask, NO_OBJECT, parsePool, PoolError, READABLE_TYPES, T, valueHolder, vtBytes, charsetOf, type VtObject } from '../hw/diag/vt-pool';
import { hex } from './diag-services';

/** Bildfläche der Masken (quadratisch) und einer Taste in Bildpunkten, Tasten am Rand */
export const VT_SIZE = 480, KEY_SIZE = 60, KEYS = 12;
/** Gemeldete Fassung des Terminals */
const VERSION = 3;
/** Größter angenommener Maskensatz, so viel nimmt das Transportprotokoll an */
const MAX_POOL = (1 << 20) - 1;
/** So lange darf ein Gerät schweigen */
const TIMEOUT = 3000;

export interface WorkingSet {
  address: number; name: bigint;
  state: 'meldet sich' | 'lädt Masken' | 'aktiv' | 'abgemeldet';
  objects: Map<number, VtObject>; upload: Uint8Array[]; lastSeen: number;
  /** Gewähltes Eingabefeld */ focus: number;
  colourMap?: Uint8Array;
  /** Auffälligkeiten des Maskensatzes */ warnings: string[];
  /** Zählt jede Änderung, damit die Ansicht nur dann zeichnet */ revision: number;
  held: Map<number, unknown>;
}
export interface VtHost {
  port(): DiagPort; timer: Timer; now(): number;
  /** Gespeicherte Maskensätze je NAME und Kennung; sie überdauern Aus- und Einschalten */
  versions: Map<string, Uint8Array>;
  log(text: string, level?: 'info' | 'warn' | 'error'): void; changed(): void;
}

const CODE = { released: 0, pressed: 1, held: 2, aborted: 3 } as const;
/** Ereignisse für Makros */
const EV = { activate: 1, deactivate: 2, show: 3, hide: 4, enable: 5, disable: 6, activeMask: 7, softKeyMask: 8, attribute: 9, background: 10, font: 11, line: 12, fill: 13, childLocation: 14, size: 15, value: 16, priority: 17, endpoint: 18, select: 19, deselect: 20, esc: 21, entry: 22, newValue: 23, press: 24, release: 25, childPosition: 26 } as const;
const TEXTS: number[] = [T.inputString, T.outputString, T.stringVariable];
const u16 = (d: ArrayLike<number>, i: number) => d[i] | d[i + 1] << 8;
const i16 = (d: ArrayLike<number>, i: number) => u16(d, i) << 16 >> 16;
const u32 = (d: ArrayLike<number>, i: number) => (u16(d, i) | u16(d, i + 2) << 16) >>> 0;
const lo = (v: number) => v & 255, hi = (v: number) => v >> 8 & 255;
const four = (v: number) => [lo(v), hi(v), v >>> 16 & 255, v >>> 24 & 255];
const pad = (b: number[]) => { while (b.length < 8) b.push(0xff); return b; };

export class VirtualTerminal {
  readonly node: J1939Node;
  readonly sets = new Map<number, WorkingSet>();
  /** Adresse des gezeigten Geräts, −1: keins */
  active = -1;
  private h?: unknown;

  constructor(private host: VtHost, identity = 1) {
    const n = this.node = new J1939Node(host.port(), { name: { identity, function: 29, industryGroup: 2, arbitrary: true }, address: 0x26, timer: host.timer });
    n.onMessage = m => this.receive(m);
    n.onRequest = pgn => pgn === PGN.softwareId ? Uint8Array.of(1, ...new TextEncoder().encode('MatPerfekt*')) : pgn === PGN.language ? this.language() : undefined;
    n.onState = s => {
      if (s === 'aktiv') { host.log(`Virtual Terminal an, Adresse ${hex(n.address)}h`); n.send(PGN.language, this.language()).catch(() => {}); if (this.h === undefined) this.cycle(); }
      else if (s === 'ohne Adresse') host.log('Virtual Terminal: keine freie Adresse', 'error');
      host.changed();
    };
  }
  start() { this.node.start(); }
  stop() {
    this.host.timer.clear(this.h);
    for (const w of this.sets.values()) this.drop(w);
    this.sets.clear(); this.active = -1;
    this.node.stop();
    this.host.log('Virtual Terminal aus');
  }
  /** Deutsch, 24 Stunden, Dezimalkomma, TT.MM.JJJJ, metrisch */
  private language() { return Uint8Array.of(0x64, 0x65, 0, 0, 0, 0, 0x44, 0x45); }

  get shown() { return this.sets.get(this.active); }
  maskOf(w: WorkingSet) { return [...w.objects.values()].find(o => o.type === T.workingSet)?.f.activeMask ?? NO_OBJECT; }

  // ---- Takt ----

  private cycle() {
    this.h = this.host.timer.set(() => this.cycle(), 1000);
    this.status();
    for (const w of this.sets.values()) if (w.state !== 'abgemeldet' && this.host.now() - w.lastSeen > TIMEOUT) {
      this.drop(w);
      this.host.log(`Gerät ${hex(w.address)}h meldet sich nicht mehr am Terminal`, 'warn');
      this.host.changed();
    }
  }
  private status() {
    const w = this.shown, mask = w ? this.maskOf(w) : NO_OBJECT, keys = w?.objects.get(mask)?.f.softKeys ?? NO_OBJECT;
    this.node.send(PGN.vtToEcu, [0xfe, w ? w.address : 0xff, lo(mask), hi(mask), lo(keys), hi(keys), 0, 0xff], GLOBAL, 3).catch(() => {});
  }
  private drop(w: WorkingSet) {
    for (const h of w.held.values()) this.host.timer.clear(h);
    w.held.clear(); w.state = 'abgemeldet'; w.upload = [];
    if (this.active === w.address) { this.active = -1; const next = [...this.sets.values()].find(x => x.state === 'aktiv'); if (next) this.select(next.address); }
  }
  /** Gerät auf den Schirm holen */
  select(address: number) {
    const w = this.sets.get(address), old = this.shown;
    if (w?.state !== 'aktiv' || old === w) return;
    const set = (x: WorkingSet) => [...x.objects.values()].find(o => o.type === T.workingSet)!;
    if (old) { this.releaseAll(old); this.fire(old, set(old), EV.deactivate); }
    this.active = address;
    this.fire(w, set(w), EV.activate);
    this.fire(w, w.objects.get(this.maskOf(w)), EV.show);
    this.status(); this.host.changed();
  }

  // ---- Empfang ----

  private reply(to: number, ...b: number[]) { this.node.send(PGN.vtToEcu, pad(b), to, 5).catch(() => {}); }

  private receive(m: J1939Message) {
    const d = m.data, a = m.source;
    if (m.pgn !== PGN.ecuToVt || m.dest !== this.node.address || d.length < 8) return;
    let w = this.sets.get(a);
    if (!w || w.state === 'abgemeldet') {
      const name = this.node.members.get(a);
      if (name === undefined) return;
      this.sets.set(a, w = { address: a, name, state: 'meldet sich', objects: new Map(), upload: [], lastSeen: 0, focus: NO_OBJECT, warnings: [], revision: 0, held: new Map() });
      this.host.changed();
    }
    w.lastSeen = this.host.now();
    switch (d[0]) {
      case 0xff:
        // Das Gerät fängt neu an
        if (d[1] & 1 && d[1] !== 0xff && w.state !== 'meldet sich') { this.drop(w); this.sets.delete(a); this.receive(m); }
        return;
      case 0xc0: { const size = u32(d, 2), full = size !== 0xffffffff && size > MAX_POOL; this.reply(a, 0xc0, VERSION, Number(full)); if (full) this.host.log(`Gerät ${hex(a)}h braucht ${size} Byte für seine Masken, mehr als ${MAX_POOL}`, 'error'); return; }
      case 0xc2: this.reply(a, 0xc2, 0, 0xff, 0xff, KEY_SIZE, KEY_SIZE, 64, KEYS); return;
      case 0xc3: this.reply(a, 0xc3, 0xff, 0xff, 0xff, 0xff, 0x7f, 0x7f, 0xff); return;
      case 0xc5: this.reply(a, 0xc5, READABLE_TYPES.length, ...READABLE_TYPES); return;
      // 256 Farben, Bedienung mit Zeiger
      case 0xc7: this.reply(a, 0xc7, 0xff, 2, 0x03, lo(VT_SIZE), hi(VT_SIZE), lo(VT_SIZE), hi(VT_SIZE)); return;
      case 0xdf: { const l = this.labels(w); this.reply(a, 0xe0, l.length, ...l.flatMap(s => [...s].map(c => c.charCodeAt(0)))); return; }
      case 0xd0: this.store(w, d); return;
      case 0xd1: this.load(w, d); return;
      case 0xd2: { const key = this.key(w, this.label(d)); this.reply(a, 0xd2, 0xff, 0xff, 0xff, 0xff, this.host.versions.delete(key) ? 0 : 2); return; }
      case 0x11: if (w.state !== 'aktiv') w.state = 'lädt Masken'; w.upload.push(d.slice(1)); if (w.upload.reduce((n, u) => n + u.length, 0) > MAX_POOL) { w.upload = []; this.host.log(`Gerät ${hex(a)}h schickt zu große Masken`, 'error'); } this.host.changed(); return;
      case 0x12: this.endOfPool(w); return;
      case 0xb2: this.drop(w); this.sets.delete(a); this.reply(a, 0xb2, 0); this.host.changed(); return;
    }
    // Bestätigungen der eigenen Meldungen
    if (d[0] < 0x10 || w.state !== 'aktiv') return;
    this.reply(a, ...this.execute(w, d));
    this.touch(w);
  }
  private touch(w: WorkingSet) { w.revision++; this.host.changed(); }

  // ---- Masken laden und speichern ----

  private label(d: Uint8Array) { return String.fromCharCode(...d.subarray(1, 8)); }
  private key(w: WorkingSet, label: string) { return `${w.name.toString(16)}|${label}`; }
  private labels(w: WorkingSet) { const p = this.key(w, ''); return [...this.host.versions.keys()].filter(k => k.startsWith(p)).map(k => k.slice(p.length)); }
  private pools = new WeakMap<WorkingSet, Uint8Array>();

  private store(w: WorkingSet, d: Uint8Array) {
    const pool = this.pools.get(w);
    if (pool) this.host.versions.set(this.key(w, this.label(d)), pool);
    this.reply(w.address, 0xd0, 0xff, 0xff, 0xff, 0xff, pool ? 0 : 8);
  }
  private load(w: WorkingSet, d: Uint8Array) {
    const label = this.label(d), all = this.labels(w), pool = this.host.versions.get(this.key(w, label.trim() ? label : all[all.length - 1] ?? ''));
    let error = pool ? 0 : 2;
    if (pool) try { this.activate(w, pool, new Map()); } catch { error = 1; }
    this.reply(w.address, 0xd1, 0xff, 0xff, 0xff, 0xff, error);
  }
  private endOfPool(w: WorkingSet) {
    const a = w.address, n = w.upload.reduce((x, u) => x + u.length, 0), data = new Uint8Array(n);
    let p = 0; for (const u of w.upload) { data.set(u, p); p += u.length; }
    w.upload = [];
    // Ein aktives Gerät darf Objekte nachladen; bei einem Fehler bleibt der alte Stand
    const copy = new Map([...w.objects].map(([k, o]) => [k, structuredClone(o)]));
    try {
      const update = w.state === 'aktiv';
      this.activate(w, data, update ? copy : new Map());
      this.reply(a, 0x12, 0, 0xff, 0xff, 0xff, 0xff, 0);
    } catch (e) {
      const x = e instanceof PoolError ? e : undefined, parent = x?.parent ?? NO_OBJECT, object = x?.object ?? NO_OBJECT;
      this.host.log(`Gerät ${hex(a)}h: ${(e as Error).message}`, 'error');
      if (w.state !== 'aktiv') w.state = 'meldet sich';
      this.reply(a, 0x12, 1, lo(parent), hi(parent), lo(object), hi(object), x?.unsupported ? 1 : x && x.parent !== NO_OBJECT ? 2 : 4);
      this.host.changed();
    }
  }
  private activate(w: WorkingSet, data: Uint8Array, into: Map<number, VtObject>) {
    const first = w.state !== 'aktiv', objects = parsePool(data, into), old = first ? undefined : this.pools.get(w);
    w.warnings = checkPool(objects);
    w.objects = objects; w.state = 'aktiv';
    this.pools.set(w, old ? Uint8Array.of(...old, ...data) : data);
    if (first) this.host.log(`Masken von ${hex(w.address)}h geladen: ${objects.size} Objekte, ${data.length} Byte${w.warnings.length ? `, ${w.warnings.length} Verweise ins Leere` : ''}`);
    if (!this.shown) this.select(w.address); else this.touch(w);
  }

  // ---- Befehle des Geräts ----

  /** Makros eines Objekts zu einem Ereignis ausführen */
  private fire(w: WorkingSet, o: VtObject | undefined, event: number, depth = 0) {
    if (o && depth < 8) for (const m of o.macros) if (m.event === event) this.macro(w, m.macro, depth + 1);
  }
  private macro(w: WorkingSet, id: number, depth: number) { for (const c of w.objects.get(id)?.commands ?? []) this.execute(w, c, depth); }

  /** Einen Befehl ausführen; Rückgabe ist die Antwort mit den Fehlerbits */
  private execute(w: WorkingSet, d: Uint8Array, depth = 0): number[] {
    const id = u16(d, 1), o = w.objects.get(id), head = [d[0], d[1], d[2]], bad = (ok: unknown, bit = 1) => ok ? 0 : bit;
    const fire = (event: number, x = o) => this.fire(w, x, event, depth);
    switch (d[0]) {
      case 0xa0: {
        const ok = o?.type === T.container && d[3] <= 1;
        if (ok && o.f.hidden !== 1 - d[3]) { o.f.hidden = 1 - d[3]; fire(d[3] ? EV.show : EV.hide); }
        return [...head, d[3], o?.type !== T.container ? 2 : d[3] > 1 ? 4 : 0];
      }
      case 0xa1: {
        const ok = o && (isInput(o) || o.type === T.button);
        if (ok && d[3] <= 1) {
          if (o.type === T.button) o.f.options = o.f.options & ~16 | (d[3] ? 0 : 16); else o.f.enabled = o.f.enabled & ~1 | d[3];
          fire(d[3] ? EV.enable : EV.disable);
        }
        return [...head, d[3], !ok ? 2 : d[3] > 1 ? 4 : 0];
      }
      case 0xa2: {
        if (id === NO_OBJECT) { w.focus = id; return [...head, 0, 0]; }
        const ok = o && (isInput(o) || o.type === T.button || o.type === T.key), on = ok && isEnabled(o);
        if (on) w.focus = id;
        return [...head, Number(!!on), !ok ? 2 : on ? 0 : 1];
      }
      // Töne spielt MatPerfekt nicht ab
      case 0xa3: return [0xa3, 16];
      case 0xa4: return [0xa4, 16];
      case 0xa5: case 0xb4: {
        const child = u16(d, 3), places = o?.children.filter(c => c.id === child) ?? [];
        for (const c of places) if (d[0] === 0xa5) { c.x += d[5] - 127; c.y += d[6] - 127; } else { c.x = i16(d, 5); c.y = i16(d, 7); }
        if (places.length) fire(d[0] === 0xa5 ? EV.childLocation : EV.childPosition);
        return [...head, d[3], d[4], places.length ? 0 : w.objects.has(child) ? 1 : 2];
      }
      case 0xa6: {
        const ok = o && 'width' in o.f;
        if (ok) { o.f.width = u16(d, 3); if ('height' in o.f) o.f.height = u16(d, 5); fire(EV.size); }
        return [...head, bad(ok)];
      }
      case 0xa7: { const ok = o && 'bg' in o.f; if (ok) { o.f.bg = d[3]; fire(EV.background); } return [...head, d[3], bad(ok)]; }
      case 0xa8: {
        const ok = o && 'value' in o.f && o.type < 29, v = u32(d, 4), range = ok && this.fits(w, o, v);
        if (ok && range) { o.f.value = v; fire(EV.value); }
        return [...head, !ok ? 1 : range ? 0 : 2, ...four(v)];
      }
      case 0xa9: { const ok = o?.type === T.line; if (ok && d[7] <= 1) { Object.assign(o.f, { width: u16(d, 3), height: u16(d, 5), direction: d[7] }); fire(EV.endpoint); } return [...head, !ok ? 1 : d[7] > 1 ? 2 : 0]; }
      case 0xaa: { const ok = o?.type === T.font; if (ok) { Object.assign(o.f, { colour: d[3], size: d[4], type: d[5], style: d[6] }); fire(EV.font); } return [...head, bad(ok)]; }
      case 0xab: { const ok = o?.type === T.lineAttributes; if (ok) { Object.assign(o.f, { colour: d[3], width: d[4], art: u16(d, 5) }); fire(EV.line); } return [...head, bad(ok)]; }
      case 0xac: { const ok = o?.type === T.fillAttributes; if (ok && d[3] <= 3) { Object.assign(o.f, { kind: d[3], colour: d[4], pattern: u16(d, 5) }); fire(EV.fill); } return [...head, !ok ? 1 : d[3] > 3 ? 2 : 0]; }
      case 0xad: {
        const mask = u16(d, 3), next = w.objects.get(mask), ok = o?.type === T.workingSet && isMask(next);
        if (ok && o.f.activeMask !== mask) {
          const before = w.objects.get(o.f.activeMask);
          this.releaseAll(w); w.focus = NO_OBJECT;
          o.f.activeMask = mask;
          this.fire(w, before, EV.hide, depth); fire(EV.activeMask); this.fire(w, next, EV.show, depth);
          if (next!.type === T.alarmMask) {
            this.host.log(`Gerät ${hex(w.address)}h meldet einen Alarm`, next!.f.priority === 2 ? 'warn' : 'error');
            // Ein Alarm kommt nach vorn, wenn dort nicht schon ein ebenso wichtiger steht
            const s = this.shown, front = s?.objects.get(this.maskOf(s));
            if (!(s !== w && front?.type === T.alarmMask && front.f.priority <= next!.f.priority)) this.select(w.address);
          }
          if (this.shown === w) this.status();
        }
        return [0xad, d[3], d[4], (o?.type === T.workingSet ? 0 : 1) | (isMask(next) ? 0 : 2)];
      }
      case 0xae: {
        const mask = w.objects.get(u16(d, 2)), keys = u16(d, 4), okMask = isMask(mask), okKeys = keys === NO_OBJECT || w.objects.get(keys)?.type === T.softKeyMask;
        if (okMask && okKeys) { mask!.f.softKeys = keys; fire(EV.softKeyMask, mask); if (this.shown === w) this.status(); }
        return [0xae, d[2], d[3], d[4], d[5], (okMask ? 0 : 1) | (okKeys ? 0 : 2)];
      }
      case 0xaf: {
        const t = o && attribute(o.type, d[3]), ok = t && !t.readOnly;
        if (ok) { o!.f[t.what] = attributeValue(t, u32(d, 4)); fire(EV.attribute); }
        return [...head, d[3], !o ? 1 : ok ? 0 : 2];
      }
      case 0xb0: { const ok = o?.type === T.alarmMask; if (ok && d[3] <= 2) { o.f.priority = d[3]; fire(EV.priority); } return [...head, d[3], !ok ? 1 : d[3] > 2 ? 2 : 0]; }
      case 0xb1: {
        const item = u16(d, 4), list = o && (o.type === T.inputList || o.type === T.outputList), inside = list && d[3] < o.items.length, known = item === NO_OBJECT || w.objects.has(item);
        if (inside && known) o.items[d[3]] = item;
        return [...head, d[3], d[4], d[5], !list ? 1 : !inside ? 2 : known ? 0 : 4];
      }
      case 0xb3: {
        const n = u16(d, 3), ok = o && TEXTS.includes(o.type), size = ok ? o.f.length ??= o.bytes.length : 0, fits = n <= size && 5 + n <= d.length;
        // Ein kürzerer Text wird mit Leerzeichen aufgefüllt
        if (ok && fits) { const b = new Uint8Array(size).fill(32); b.set(d.subarray(5, 5 + n)); o.bytes = b[0] === 0xff && b[1] === 0xfe ? d.slice(5, 5 + n) : b; fire(EV.value); }
        return [0xb3, 0xff, 0xff, d[1], d[2], !ok ? 2 : fits ? 0 : 4];
      }
      case 0xb5: return [0xb5, 32];
      case 0xb6: { const ok = o?.type === T.polygon, p = ok && d[3] < o.points.length; if (p) o.points[d[3]] = [u16(d, 4), u16(d, 6)]; return [...head, !ok ? 1 : p ? 0 : 2]; }
      case 0xb7: {
        const ok = o?.type === T.polygon && !!o.f.width && !!o.f.height, x = u16(d, 3), y = u16(d, 5);
        if (ok) { o.points = o.points.map(([a, b]) => [Math.round(a * x / o.f.width), Math.round(b * y / o.f.height)]); o.f.width = x; o.f.height = y; }
        return [...head, d[3], d[4], d[5], d[6], bad(ok)];
      }
      case 0xb8: return [...head, d[3], o?.type === T.graphicsContext ? 2 : 1];
      case 0xb9: {
        const t = o && attribute(o.type, d[3]);
        if (o && d[3] === 0) return [...head, 0, ...four(o.type)];
        return t ? [...head, d[3], ...four(attributeRaw(t, o!.f[t.what]))] : [0xb9, 0xff, 0xff, d[3], d[1], d[2], o ? 2 : 1];
      }
      case 0xba: {
        const ok = id === NO_OBJECT || o?.type === T.colourMap;
        if (ok) w.colourMap = o?.bytes;
        return [...head, bad(ok)];
      }
      case 0xbb: this.host.log(`Gerät ${hex(w.address)}h fragt nach dem Terminal`); return [0xbb];
      // Die Ansicht zeichnet nach jedem Befehl fertig, eine Sperre braucht sie nicht
      case 0xbd: return [0xbd, d[1], 0];
      case 0xbe: case 0xbc: {
        const n = d[0] === 0xbe ? d[1] : id, m = w.objects.get(n);
        if (m?.type === T.macro && depth < 8) this.macro(w, n, depth + 1);
        return [d[0], d[1], ...(d[0] === 0xbc ? [d[2]] : []), !m ? 1 : m.type !== T.macro ? 2 : 0];
      }
      case 0x92: { const open = w.focus; w.focus = NO_OBJECT; return [0x92, lo(open), hi(open), open === NO_OBJECT ? 1 : 0]; }
    }
    return [0xfd, d[0]];
  }
  private fits(w: WorkingSet, o: VtObject, v: number) {
    if (o.type === T.pointer) return v === NO_OBJECT || w.objects.has(v);
    if (o.type === T.inputList || o.type === T.outputList || o.type === T.inputBoolean) return v <= 255;
    if (o.type === T.meter || o.type === T.linearBar || o.type === T.archedBar) return v <= 0xffff;
    return true;
  }

  // ---- Bedienung ----

  private operable(address: number, id: number, ...types: number[]) {
    const w = this.sets.get(address);
    if (w?.state !== 'aktiv') throw new Error('Gerät ist nicht am Terminal angemeldet');
    const mask = this.maskOf(w), o = controls(w.objects, mask).find(x => x.id === id);
    if (!o || !types.includes(o.type)) throw new Error(`Objekt ${id} ist auf der Maske von ${hex(address)}h nicht zu bedienen`);
    if (!isEnabled(o)) throw new Error('Das Feld ist gesperrt');
    if (this.shown !== w) this.select(address);
    return { w, o, mask };
  }
  private say(w: WorkingSet, ...b: number[]) { return this.node.send(PGN.vtToEcu, pad(b), w.address, 5); }
  private keyMessage(w: WorkingSet, o: VtObject, code: number, mask: number) { return this.say(w, o.type === T.key ? 0 : 1, code, lo(o.id), hi(o.id), lo(mask), hi(mask), o.f.key); }

  /** Taste oder Knopf drücken; solange er gehalten wird, erfährt das Gerät es alle 200 ms */
  async press(address: number, id: number) {
    const { w, o, mask } = this.operable(address, id, T.key, T.button);
    if (w.held.has(id)) return;
    if (o.type === T.button && o.f.options & 1) {
      // Rastender Knopf: jeder Druck wechselt
      o.f.options ^= 2;
      const on = !!(o.f.options & 2);
      this.fire(w, o, on ? EV.press : EV.release); this.touch(w);
      return this.keyMessage(w, o, on ? CODE.pressed : CODE.released, mask);
    }
    const hold = () => { w.held.set(id, this.host.timer.set(() => { hold(); this.keyMessage(w, o, CODE.held, mask).catch(() => {}); }, 200)); };
    hold();
    this.fire(w, o, EV.press); this.touch(w);
    await this.keyMessage(w, o, CODE.pressed, mask);
  }
  async release(address: number, id: number, aborted = false) {
    const w = this.sets.get(address), o = w?.objects.get(id);
    if (!w || !o || !w.held.has(id)) return;
    this.host.timer.clear(w.held.get(id)); w.held.delete(id);
    this.fire(w, o, EV.release); this.touch(w);
    await this.keyMessage(w, o, aborted ? CODE.aborted : CODE.released, this.maskOf(w));
  }
  async click(address: number, id: number) { await this.press(address, id); await this.release(address, id); }
  /** Beim Wechsel der Maske gilt eine gehaltene Taste als abgebrochen */
  private releaseAll(w: WorkingSet) { for (const id of [...w.held.keys()]) void this.release(w.address, id, true).catch(() => {}); }

  /** Feld wählen oder verlassen */
  focus(address: number, id: number, on: boolean) {
    const w = this.sets.get(address), o = w?.objects.get(id);
    if (!w || !o || w.state !== 'aktiv') return;
    w.focus = on ? id : NO_OBJECT;
    this.fire(w, o, on ? EV.select : EV.deselect); this.touch(w);
    this.say(w, 3, lo(id), hi(id), Number(on)).catch(() => {});
  }
  /** Eingabe abgebrochen */
  escape(address: number, id: number) {
    const w = this.sets.get(address);
    if (w?.state !== 'aktiv') return;
    this.fire(w, w.objects.get(id), EV.esc);
    this.say(w, 4, lo(id), hi(id), 0).catch(() => {});
    this.focus(address, id, false);
  }
  /** Eingegebener Rohwert: Zahl, Schalter (0/1) oder Nummer des Listeneintrags */
  async enterNumber(address: number, id: number, raw: number) {
    const { w, o } = this.operable(address, id, T.inputNumber, T.inputBoolean, T.inputList);
    const max = o.type === T.inputNumber ? o.f.max : o.type === T.inputList ? o.items.length - 1 : 1, min = o.type === T.inputNumber ? o.f.min : 0;
    if (!Number.isInteger(raw) || raw < min || raw > max) throw new Error(`Wert ${raw} liegt nicht in ${min} … ${max}`);
    const x = valueHolder(w.objects, o), changed = x.f.value !== raw;
    x.f.value = raw;
    this.fire(w, o, EV.entry); if (changed) this.fire(w, o, EV.newValue);
    this.touch(w);
    await this.say(w, 5, lo(x.id), hi(x.id), 0xff, ...four(raw));
  }
  async enterText(address: number, id: number, text: string) {
    const { w, o } = this.operable(address, id, T.inputString), x = valueHolder(w.objects, o), size = x.f.length ??= x.bytes.length, b = vtBytes(text, charsetOf(w.objects, o));
    if (!b) throw new Error('Der Text enthält Zeichen, die das Gerät nicht kennt');
    if (b.length > size) throw new Error(`Höchstens ${size} Zeichen`);
    const all = new Uint8Array(size).fill(32); all.set(b); x.bytes = all;
    this.fire(w, o, EV.entry); this.fire(w, o, EV.newValue);
    this.touch(w);
    await this.say(w, 8, lo(x.id), hi(x.id), b.length, ...b);
  }
}
