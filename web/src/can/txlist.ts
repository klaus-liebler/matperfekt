// Sendeliste einer CAN-Messung (Modus „Senden“, docs/can-signale.md): Botschaften von Hand, per Taste oder zyklisch senden,
// als Bytes oder mit Signalwerten aus der DBC. Zyklisch gesendet wird erst nach dem Befehl „Zyklisch senden“, nie von selbst.
import { frameText, type CanFrame } from '../hw/can';
import type { CanHub } from '../hw/can-hub';
import { encodeSignal, type ViewMessage, type ViewSignal } from '../hw/dbc-view';
import { startTicker, type StopTicker } from '../engine/ticker';
import { parseFrameText } from '../ui/can-trace';
import type { Measurement, TxRow } from './measurement';
import type { TraceDbc } from './trace';

export interface TxHost { hub: CanHub; running: boolean; dbc: TraceDbc; onLog?: (text: string, level?: 'info' | 'warn' | 'error') => void }
export interface TxState { count: number; error?: string }
/** Takt des Senders in ms, zugleich der kürzeste Zyklus */
export const TX_TICK = 5;

/** Signale, die bei diesen Werten in der Botschaft stehen (ohne die anderer Multiplexer-Seiten) */
export function activeSignals(msg: ViewMessage, values: Record<string, number> = {}): ViewSignal[] {
  const mux = msg.signals.find(s => s.mux === 'M'), page = mux ? values[mux.name] ?? 0 : undefined;
  return msg.signals.filter(s => typeof s.mux !== 'number' || s.mux === page);
}

/** Botschaft einer Zeile; n: wie oft sie schon gesendet wurde (Zähler-Byte) */
export function txFrame(row: TxRow, dbc: TraceDbc, n: number, random: (d: Uint8Array) => void = d => { crypto.getRandomValues(d); }): Omit<CanFrame, 't'> {
  let f: Omit<CanFrame, 't'>;
  if (row.botschaft.includes('#')) {
    f = parseFrameText(row.botschaft);
    if (row.zufall) random(f.data);
  } else {
    const msg = dbc.messages(row.kanal).find(m => m.name === row.botschaft);
    if (!msg) throw new Error(`„${row.botschaft}“ steht nicht in der DBC von ${row.kanal}`);
    f = { id: msg.id, ext: msg.ext, data: new Uint8Array(msg.length), ...(msg.length > 8 && { fd: true, brs: true }) };
    if (row.zufall) random(f.data);
    const known = activeSignals(msg, row.signale);
    for (const s of known) {
      const v = row.signale?.[s.name];
      // Ohne Angabe Rohwert 0, bei Zufallsdaten bleibt der Zufall (nicht beim Multiplexer, er bestimmt die Seite)
      if (v !== undefined) encodeSignal(s, f.data, v); else if (s.mux === 'M') encodeSignal(s, f.data, s.offset);
    }
  }
  if (row.zaehlerByte !== undefined && row.zaehlerByte < f.data.length) f.data[row.zaehlerByte] = n & 255;
  return { ...f, ch: row.kanal };
}

/** Was die Zeile senden würde, oder der Fehler */
export function txPreview(row: TxRow, dbc: TraceDbc, n: number): { text: string; error?: string } {
  try { return { text: frameText(txFrame(row, dbc, n, d => d.fill(0))) }; } catch (e) { return { text: '', error: (e as Error).message }; }
}

export class TxList {
  rows: TxRow[] = [];
  state: TxState[] = [];
  cyclic = false;
  private due: number[] = [];
  private stopTicker?: StopTicker;
  private listeners = new Set<() => void>();
  constructor(private host: TxHost, private now: () => number) {}
  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { this.listeners.forEach(l => l()); }

  apply(m: Measurement) {
    const rows = m.sendeliste ?? [], old = this.rows;
    // Zähler und Takt laufen weiter, wenn nur Werte geändert wurden; bei anderer Zeilenzahl neu zuordnen
    const same = (a: TxRow, b?: TxRow) => !!b && a.kanal === b.kanal && a.botschaft === b.botschaft;
    const from = rows.map((r, i) => same(r, old[i]) ? i : old.findIndex(o => same(r, o)));
    const used = new Set<number>(), state = this.state, due = this.due;
    this.state = []; this.due = [];
    rows.forEach((r, i) => {
      const k = used.has(from[i]) ? -1 : from[i];
      used.add(k);
      this.state.push({ count: k >= 0 ? state[k].count : 0 });
      this.due.push(k >= 0 && old[k].zyklusMs === r.zyklusMs && old[k].aktiv === r.aktiv ? due[k] : 0);
    });
    this.rows = rows;
  }

  async sendRow(i: number) {
    const row = this.rows[i], st = this.state[i];
    if (!row) return;
    if (!this.host.running) throw new Error('Erst die Messung starten (CAN ▸ Start)');
    try {
      const f = txFrame(row, this.host.dbc, st.count);
      st.count++;
      await this.host.hub.send(f);
      st.error = undefined;
    } catch (e) { st.error = (e as Error).message; this.changed(); throw e; }
  }

  /** Zeilen mit dieser Taste senden; Rückgabe: ob es eine gab */
  key(k: string) {
    const hit = this.rows.map((r, i) => r.taste && r.taste.toLowerCase() === k.toLowerCase() ? i : -1).filter(i => i >= 0);
    for (const i of hit) this.sendRow(i).catch(e => this.host.onLog?.(`Senden: ${(e as Error).message}`, 'error'));
    return hit.length > 0;
  }

  start() {
    if (this.cyclic) return;
    if (!this.host.running) throw new Error('Erst die Messung starten (CAN ▸ Start)');
    if (!this.rows.some(r => r.aktiv && r.zyklusMs > 0)) throw new Error('Keine Zeile ist zyklisch (Haken „aktiv“ und Zyklus in ms setzen)');
    this.cyclic = true;
    this.due = this.rows.map(() => 0);
    for (const s of this.state) s.error = undefined;
    this.stopTicker = startTicker(() => this.tick(), TX_TICK);
    this.tick();
    this.changed();
  }
  stop() {
    if (!this.cyclic) return;
    this.cyclic = false;
    this.stopTicker?.(); this.stopTicker = undefined;
    this.changed();
  }
  private tick() {
    if (!this.cyclic) return;
    const t = this.now() * 1000;
    this.rows.forEach((r, i) => {
      if (!r.aktiv || !(r.zyklusMs > 0) || this.state[i].error || t < this.due[i]) return;
      // Im Raster bleiben; nach einer Pause des Browsers nichts nachholen
      const next = this.due[i] + r.zyklusMs;
      this.due[i] = this.due[i] && next > t ? next : t + r.zyklusMs;
      this.sendRow(i).catch(e => this.host.onLog?.(`Sendeliste, Zeile ${i + 1}: ${(e as Error).message}; nicht mehr zyklisch`, 'error'));
    });
  }
}

/** Wertebereich eines Signals für die Eingabe */
export function signalRange(s: ViewSignal) {
  if (s.float) return undefined;
  const lo = s.signed ? -(2 ** (s.length - 1)) : 0, hi = s.signed ? 2 ** (s.length - 1) - 1 : 2 ** s.length - 1;
  const a = lo * s.factor + s.offset, b = hi * s.factor + s.offset;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}
