// Höhere Protokolle im Trace (docs/can-diagnose.md): eine Botschaft deuten und lange Botschaften zusammensetzen.
// Hört nur mit; Transport und Teilnehmer stehen in hw/diag.
import type { CanFrame } from '../hw/can';
import { describeService } from './diag-services';
import { describeIsoTp, IsoTpMonitor, parseIsoTp } from '../hw/diag/isotp';
import { describeJ1939, J1939Monitor, pgnText } from '../hw/diag/j1939';

export type TraceProtocol = 'ohne' | 'isotp' | 'j1939';
export const PROTOCOL_LABEL: Record<TraceProtocol, string> = { ohne: 'ohne', isotp: 'ISO-TP', j1939: 'J1939' };

export interface LongMessage { t: number; ch: string; tx: boolean; from: string; title: string; data: Uint8Array }

/** Kennungen, auf denen Diagnose über ISO-TP üblich ist: 11 Bit ab 700h, 29 Bit 18DAxxxx, 18DBxxxx und 17Fxxxxx (VW) */
export const isDiagId = (f: Pick<CanFrame, 'id' | 'ext'>) =>
  f.ext ? [0x18da, 0x18db].includes(f.id >>> 16) || f.id >>> 20 === 0x17f : f.id >= 0x700;

const MAX = 500;

export class DiagTrace {
  mode: TraceProtocol = 'ohne';
  /** Zusammengesetzte Botschaften mit mehr als einem CAN-Rahmen, neueste zuletzt */
  readonly long: LongMessage[] = [];
  private iso = new IsoTpMonitor();
  private j1939 = new J1939Monitor();

  setMode(mode: TraceProtocol) { if (mode !== this.mode) { this.mode = mode; this.clear(); } }
  clear() { this.long.length = 0; this.iso.clear(); this.j1939.clear(); }

  add(f: CanFrame) {
    if (this.mode === 'isotp' && isDiagId(f)) {
      const d = this.iso.feed(f);
      if (d && d.length > 7) this.push(f, f.id.toString(16).toUpperCase() + 'h', describeService(d) || 'ISO-TP', d);
    } else if (this.mode === 'j1939') {
      const m = this.j1939.feed(f);
      if (m?.long) this.push(f, m.source.toString(16).toUpperCase().padStart(2, '0') + 'h', pgnText(m.pgn), m.data);
    }
  }
  private push(f: CanFrame, from: string, title: string, data: Uint8Array) {
    this.long.push({ t: f.t, ch: f.ch ?? '', tx: !!f.tx, from, title, data });
    if (this.long.length > MAX) this.long.shift();
  }

  describe(f: CanFrame): string {
    if (this.mode === 'j1939') return describeJ1939(f);
    if (this.mode !== 'isotp' || !isDiagId(f) || f.rtr || f.err) return '';
    const p = parseIsoTp(f.data), service = p?.kind === 'single' && describeService(p.data);
    return service || describeIsoTp(f.data);
  }
}
