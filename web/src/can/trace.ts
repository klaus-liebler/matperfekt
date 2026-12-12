// Trace der App „CAN-Analyse“ (docs/can-app-konzept.md, Abschnitt 4.3): nur Logik, gezeichnet wird in
// workspaces/can-app.ts. Zwei Modi wie gängige Analysatoren:
// - je Kennung: eine Zeile je Kanal und Kennung mit Anzahl, Abstand, letzten Daten, geänderten Bytes
// - fortlaufend: jede Botschaft eine Zeile, direkt über dem Ringpuffer des Hubs (virtuelle Liste)
// Dazu Filter (Kennung, Bereich, Maske, Name aus der DBC, Kanal, Richtung) und die Zeitdarstellung.
import { candumpLine, isFd, type CanFrame } from '../hw/can';
import type { CanRing } from '../hw/can-hub';
import { describe, parseDbcView, type ViewMessage } from '../hw/dbc-view';
import type { TraceFilterDef } from './measurement';

export type TimeMode = 'absolut' | 'relativ' | 'delta';

/** Ein Teil des Filtertexts: Kennung, Bereich, Maske oder Name */
type Term = { kind: 'id'; id: number; mask: number } | { kind: 'range'; from: number; to: number } | { kind: 'name'; text: string };

/**
 * Filtertext: durch Komma oder Leerzeichen getrennte Angaben, eine passende genügt.
 * „123“ Kennung (hex), „100-1FF“ Bereich, „18DA00F1/1FFF00FF“ Kennung/Maske, sonst Teil eines Botschaftsnamens aus
 * der DBC (Groß/klein egal; „=“ davor erzwingt den Namen, z. B. „=Dead“). „!“ davor schließt aus.
 */
export function parseFilterText(text: string): { include: Term[]; exclude: Term[]; error?: string } {
  const include: Term[] = [], exclude: Term[] = [];
  for (const raw of text.split(/[\s,;]+/).filter(Boolean)) {
    const neg = raw.startsWith('!'), s = neg ? raw.slice(1) : raw;
    if (!s) continue;
    let t: Term;
    let m: RegExpExecArray | null;
    if ((m = /^(?:0x)?([0-9A-Fa-f]{1,8})-(?:0x)?([0-9A-Fa-f]{1,8})$/.exec(s))) {
      const from = parseInt(m[1], 16), to = parseInt(m[2], 16);
      if (from > to) return { include, exclude, error: `Bereich ${s}: Anfang größer als Ende` };
      t = { kind: 'range', from, to };
    } else if ((m = /^(?:0x)?([0-9A-Fa-f]{1,8})\/(?:0x)?([0-9A-Fa-f]{1,8})$/.exec(s))) t = { kind: 'id', id: parseInt(m[1], 16), mask: parseInt(m[2], 16) };
    else if (/^(?:0x)?[0-9A-Fa-f]{1,8}$/.test(s)) t = { kind: 'id', id: parseInt(s.replace(/^0x/, ''), 16), mask: 0x1fffffff };
    else t = { kind: 'name', text: s.replace(/^=/, '').toLowerCase() };
    (neg ? exclude : include).push(t);
  }
  return { include, exclude };
}

const termMatches = (t: Term, f: CanFrame, name: string) =>
  t.kind === 'id' ? ((f.id ^ t.id) & t.mask) >>> 0 === 0 : t.kind === 'range' ? f.id >= t.from && f.id <= t.to : name.toLowerCase().includes(t.text);

export type FramePredicate = (f: CanFrame) => boolean;

/** Filter als Funktion; nameOf liefert den Namen der Botschaft aus der DBC (leer: unbekannt) */
export function traceFilter(def: TraceFilterDef, nameOf: (f: CanFrame) => string = () => ''): { test: FramePredicate; error?: string } {
  const { include, exclude, error } = parseFilterText(def.text);
  const needName = [...include, ...exclude].some(t => t.kind === 'name');
  return {
    error,
    test: f => {
      if (def.kanal && f.ch !== def.kanal) return false;
      if (def.richtung === 'rx' && f.tx) return false;
      if (def.richtung === 'tx' && !f.tx) return false;
      const name = needName ? nameOf(f) : '';
      if (exclude.some(t => termMatches(t, f, name))) return false;
      return !include.length || include.some(t => termMatches(t, f, name));
    },
  };
}

/** Schlüssel für „gleiche Botschaft“: Kanal, 11/29 Bit, Kennung */
export const frameKey = (f: CanFrame) => `${f.ch ?? ''}|${f.ext ? 'x' : 's'}${f.id}`;

/** Zeit in s als Text: absolut (Uhrzeit des Adapters seit Start), relativ zum Start der Messung, Abstand zur vorigen gleichen Kennung */
export function timeText(mode: TimeMode, t: number, start: number, prev?: number) {
  if (mode === 'delta') return prev === undefined ? '–' : `${((t - prev) * 1000).toFixed(1)} ms`;
  return (mode === 'relativ' ? t - start : t).toFixed(6);
}

/** Daten als Hex mit Leerzeichen; mit FD/BRS-Kennzeichen */
export function dataText(f: CanFrame) {
  if (f.rtr) return 'Anfrage (RTR)';
  const hex = [...f.data].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  return isFd(f) ? `${hex} (FD${f.brs ? ', BRS' : ''})` : hex;
}

/** Welche Bytes sich gegenüber der vorigen Botschaft geändert haben (alle, wenn es keine gab oder die Länge anders ist) */
export function changedBytes(now: Uint8Array, prev?: Uint8Array): boolean[] {
  if (!prev || prev.length !== now.length) return Array.from(now, () => true);
  return Array.from(now, (b, i) => b !== prev[i]);
}

export const idText = (f: Pick<CanFrame, 'id' | 'ext'>) => f.id.toString(16).toUpperCase().padStart(f.ext ? 8 : 3, '0');

export interface AggregatedRow {
  key: string; ch: string; id: number; ext: boolean; count: number; last: CanFrame;
  /** Daten der vorletzten Botschaft (geänderte Bytes) */ prev?: Uint8Array;
  /** Zeit der vorletzten (Abstand) */ prevT?: number;
  /** gleitender Mittelwert des Abstands in ms, 0: noch keiner */ period: number;
  tx: boolean;
}

/** DBCs je Kanal (leerer Kanalname: für alle) für Namen und Klartext im Trace */
export class TraceDbc {
  private byCh = new Map<string, ViewMessage[]>();
  private sources = new Map<string, string[]>();
  set(ch: string, text: string) { const v = parseDbcView(text); this.sources.set(ch, [...this.texts(ch), text]); if (v.length) this.byCh.set(ch, [...(this.byCh.get(ch) ?? []), ...v]); return v.length; }
  clear() { this.byCh.clear(); this.sources.clear(); }
  /** Dateiinhalte eines Kanals (für Skripte) */
  texts(ch: string) { return this.sources.get(ch) ?? []; }
  get empty() { return !this.byCh.size; }
  /** Botschaften eines Kanals */
  messages(ch: string) { return this.byCh.get(ch) ?? []; }
  private dbcs(f: CanFrame) { return [...(this.byCh.get(f.ch ?? '') ?? []), ...(f.ch ? this.byCh.get('') ?? [] : [])]; }
  message(f: CanFrame) { return this.dbcs(f).find(m => m.id === f.id && m.ext === f.ext); }
  name(f: CanFrame) { return this.message(f)?.name ?? ''; }
  meaning(f: CanFrame) { const d = this.dbcs(f); return d.length ? describe(d, f) ?? '' : ''; }
}

/** Je Kennung: eine Zeile je Kanal und Kennung. Hört am Hub mit (add) und ist schnell auch bei vielen Botschaften. */
export class AggregatedTrace {
  private map = new Map<string, AggregatedRow>();
  dirty = false;
  add(f: CanFrame) {
    const key = frameKey(f), r = this.map.get(key);
    if (!r) this.map.set(key, { key, ch: f.ch ?? '', id: f.id, ext: f.ext, count: 1, last: f, period: 0, tx: !!f.tx });
    else {
      const dt = (f.t - r.last.t) * 1000;
      r.period = r.period ? r.period * 0.8 + dt * 0.2 : dt;
      r.prev = r.last.data; r.prevT = r.last.t;
      r.count++; r.last = f; r.tx ||= !!f.tx;
    }
    this.dirty = true;
  }
  /** Nach Kanal, dann 11 vor 29 Bit, dann Kennung; nur Zeilen, deren letzte Botschaft den Filter erfüllt */
  rows(filter: FramePredicate = () => true): AggregatedRow[] {
    return [...this.map.values()].filter(r => filter(r.last))
      .sort((a, b) => a.ch.localeCompare(b.ch) || Number(a.ext) - Number(b.ext) || a.id - b.id);
  }
  clear() { this.map.clear(); this.dirty = true; }
}

/**
 * Fortlaufend: Liste der Botschaften im Ringpuffer, die den Filter erfüllen, als absolute Nummern (seit dem Leeren
 * des Puffers). update() nimmt neue Botschaften dazu und wirft herausgefallene weg; ein neuer Filter baut neu auf.
 */
export class RollingTrace {
  private abs: number[] = [];
  /** Zeit der vorigen gleichen Botschaft (für delta), parallel zu abs */
  private prevT: (number | undefined)[] = [];
  private lastT = new Map<string, number>();
  private seen = 0;
  constructor(private ring: CanRing, private filter: FramePredicate = () => true) {}
  setFilter(f: FramePredicate) { this.filter = f; this.abs = []; this.prevT = []; this.lastT.clear(); this.seen = this.ring.total - this.ring.size; this.update(); }
  /** Neue Botschaften aus dem Ringpuffer übernehmen; Rückgabe: ob sich etwas geändert hat */
  update() {
    const r = this.ring, first = r.total - r.size;
    if (this.seen > r.total) { this.abs = []; this.prevT = []; this.lastT.clear(); this.seen = first; } // Puffer geleert
    let changed = false;
    // herausgefallene vorn entfernen
    let drop = 0;
    while (drop < this.abs.length && this.abs[drop] < first) drop++;
    if (drop) { this.abs.splice(0, drop); this.prevT.splice(0, drop); changed = true; }
    for (let a = Math.max(this.seen, first); a < r.total; a++) {
      const f = r.get(a - first), key = frameKey(f), p = this.lastT.get(key);
      this.lastT.set(key, f.t);
      if (!this.filter(f)) continue;
      this.abs.push(a); this.prevT.push(p); changed = true;
    }
    this.seen = r.total;
    return changed;
  }
  get length() { return this.abs.length; }
  /** k-te passende Botschaft (0 die älteste) und die Zeit der vorigen gleicher Kennung */
  at(k: number): { f: CanFrame; prevT?: number } {
    const r = this.ring;
    return { f: r.get(this.abs[k] - (r.total - r.size)), prevT: this.prevT[k] };
  }
  /** Ausschnitt für die virtuelle Liste */
  slice(from: number, count: number) {
    const out: { f: CanFrame; prevT?: number; index: number }[] = [];
    for (let k = Math.max(0, from); k < Math.min(this.length, from + count); k++) out.push({ ...this.at(k), index: k });
    return out;
  }
}

/** Alle Botschaften des Puffers als candump-Log (CanLog.Load im Skript); Kanalname wie in der Messung */
export function candumpText(ring: CanRing, filter: FramePredicate = () => true) {
  const lines: string[] = [];
  for (let k = 0; k < ring.size; k++) { const f = ring.get(k); if (filter(f)) lines.push(candumpLine(f, f.ch || 'can0')); }
  return lines.join('\n') + (lines.length ? '\n' : '');
}
