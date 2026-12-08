// CAN-Trace im Tab „Gerät“ (wie der Trace von CANalyzer/PCAN-View in der festen Ansicht): je Kennung eine Zeile mit
// Anzahl, Abstand, letzten Daten und, mit einer DBC, den Signalen im Klartext. Dazu ein Mitschnitt im Format von
// candump -l, den CanLog.Load im Skript liest. Nur Logik; gezeichnet wird in workspaces/monitor-app.ts.
import { candumpLine, FD_LENGTHS, frameText, isFd, type CanFrame } from '../hw/can';
import { describe, parseDbcView, type ViewMessage } from '../hw/dbc-view';

export interface TraceRow { id: number; ext: boolean; count: number; last: CanFrame; /** mittlerer Abstand in ms, 0: noch keiner */ period: number; tx: boolean }

/** Gesendete Botschaft aus einer Eingabe wie candump: „123#DEADBEEF“, „1ABCDEF0#01“ (mehr als 3 Ziffern: 29 Bit), „123#R“,
 *  CAN FD „123##1“ + bis 64 Byte (Ziffer nach ##: 1 = mit Umschaltung auf die Datenbitrate, 0 = ohne) */
export function parseFrameText(s: string): Omit<CanFrame, 't'> {
  const m = /^\s*([0-9A-Fa-f]{1,8})#(R|[0-9A-Fa-f]*|#[0-9A-Fa-f][0-9A-Fa-f]*)\s*$/.exec(s);
  if (!m) throw new Error('Format: Kennung#Daten in Hex, z. B. 123#DEADBEEF (29 Bit: 8 Ziffern), 123#R für eine Anfrage, 123##1DEADBEEF für CAN FD');
  const ext = m[1].length > 3, id = parseInt(m[1], 16);
  if (id > (ext ? 0x1fffffff : 0x7ff)) throw new Error(`Kennung ${m[1]} ist zu groß`);
  if (m[2] === 'R') return { id, ext, rtr: true, data: new Uint8Array() };
  const fd = m[2].startsWith('#'), text = fd ? m[2].slice(2) : m[2];
  if (text.length % 2 || text.length > (fd ? 128 : 16)) throw new Error(`Daten: ganze Bytes, höchstens ${fd ? 64 : 8}`);
  const data = Uint8Array.from(text.match(/../g) ?? [], x => parseInt(x, 16));
  if (!fd) return { id, ext, data };
  if (!FD_LENGTHS.includes(data.length)) throw new Error(`CAN FD: ${data.length} Byte geht nicht. Möglich: ${FD_LENGTHS.join(', ')}`);
  return { id, ext, data, fd: true, brs: (parseInt(m[2][1], 16) & 1) === 1 };
}

export class CanTrace {
  static readonly MaxLog = 50000;
  private rowMap = new Map<string, TraceRow>();
  /** Mitschnitt, älteste zuerst (höchstens MaxLog) */
  log: CanFrame[] = [];
  private dbc: ViewMessage[] = [];
  dbcName = '';
  /** Seit dem letzten Zeichnen geändert */
  dirty = false;

  setDbc(text: string, name: string) { this.dbc = text ? parseDbcView(text) : []; this.dbcName = text ? name : ''; this.dirty = true; return this.dbc.length; }

  add(f: CanFrame) {
    const key = `${f.ext ? 'x' : 's'}${f.id}`, r = this.rowMap.get(key);
    if (!r) this.rowMap.set(key, { id: f.id, ext: f.ext, count: 1, last: f, period: 0, tx: !!f.tx });
    else {
      const dt = (f.t - r.last.t) * 1000;
      r.period = r.period ? r.period * 0.8 + dt * 0.2 : dt;
      r.count++; r.last = f; r.tx ||= !!f.tx;
    }
    if (this.log.length >= CanTrace.MaxLog) this.log.splice(0, CanTrace.MaxLog / 10);
    this.log.push(f);
    this.dirty = true;
  }

  /** Zeilen nach Kennung, 11 Bit vor 29 Bit */
  rows(): TraceRow[] { return [...this.rowMap.values()].sort((a, b) => Number(a.ext) - Number(b.ext) || a.id - b.id); }

  /** Daten als Hex mit Leerzeichen und die Bedeutung (mit DBC) */
  static data(f: CanFrame) {
    if (f.rtr) return 'Anfrage (RTR)';
    const hex = [...f.data].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    return isFd(f) ? `${hex} (FD${f.brs ? ', BRS' : ''})` : hex;
  }
  meaning(f: CanFrame) { return this.dbc.length ? describe(this.dbc, f) ?? '(nicht in der DBC)' : ''; }

  /** Mitschnitt als Text für eine .log-Datei (candump -l); Zeiten ab der ersten Botschaft */
  candump() { return this.log.map(f => candumpLine(f)).join('\n') + (this.log.length ? '\n' : ''); }

  clear() { this.rowMap.clear(); this.log = []; this.dirty = true; }
  get count() { return this.log.length; }
  static text = frameText;
}
