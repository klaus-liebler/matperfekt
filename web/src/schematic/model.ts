// Schaltplan (Datei *.mpsch): Bauteile, Leitungen, Netznamen und SPICE-Anweisungen auf einem Raster.
// Koordinaten in Rastereinheiten wie LTspice (16 je Rasterschritt), damit .asc-Dateien ohne Umrechnung passen.
// Ohne DOM: Netzliste (netlist.ts) und Import (asc.ts) sind so in Vitest prüfbar.

export const SCHEMATIC_FORMAT = 'matperfekt-schematic';
export const SCHEMATIC_VERSION = 1;
/** Rasterschritt; Bauteile, Leitungsenden und Netznamen liegen darauf */
export const GRID = 16;

export type Pt = readonly [number, number];
export type Rot = 0 | 90 | 180 | 270;
export type PartKind = 'R' | 'C' | 'CP' | 'L' | 'D' | 'ZD' | 'LED' | 'V' | 'I' | 'NPN' | 'PNP' | 'NMOS' | 'PMOS' | 'OPAMP' | 'OPAMP5' | 'IC';

export interface Part {
  kind: PartKind;
  /** SPICE-Name, z. B. R1; der erste Buchstabe ist die Art (R, C, L, D, V, I, Q, M, E, X) */
  name: string;
  /** Wert (1k, 10u), Quellenangabe (SINE(0 1 1k) AC 1) oder Modellname (D, NPN, 2N3904) */
  value: string;
  x: number;
  y: number;
  rot?: Rot;
  /** Gespiegelt (vor dem Drehen, wie LTspice M0/M90/…) */
  mirror?: boolean;
  /** Nur IC (Unterschaltung als Kasten): Anschlussnamen in der Reihenfolge der .subckt-Zeile */
  pins?: string[];
}

/** Gerades Leitungsstück */
export interface Wire { a: Pt; b: Pt }

/** Netzname an einem Punkt. Name "0" ist Masse und wird als Massesymbol gezeichnet. */
export interface Flag { x: number; y: number; name: string }

/** Text auf dem Blatt: SPICE-Anweisung (.tran, .ac, .model, .param …) oder Kommentar */
export interface Note { x: number; y: number; text: string; comment?: boolean }

export interface Schematic {
  format: typeof SCHEMATIC_FORMAT;
  version: number;
  parts: Part[];
  wires: Wire[];
  flags: Flag[];
  notes: Note[];
}

export const emptySchematic = (): Schematic => ({ format: SCHEMATIC_FORMAT, version: SCHEMATIC_VERSION, parts: [], wires: [], flags: [], notes: [] });

/** Datei lesen; wirft mit verständlicher Meldung bei fremden oder kaputten Dateien. */
export function parseSchematic(text: string): Schematic {
  let o: Partial<Schematic>;
  try { o = JSON.parse(text); } catch (e) { throw new Error(`Kein Schaltplan (JSON fehlerhaft: ${(e as Error).message})`); }
  if (!o || o.format !== SCHEMATIC_FORMAT) throw new Error('Kein MatPerfekt-Schaltplan (format fehlt)');
  if ((o.version ?? 0) > SCHEMATIC_VERSION) throw new Error(`Schaltplan aus einer neueren MatPerfekt-Fassung (Version ${o.version})`);
  return { format: SCHEMATIC_FORMAT, version: SCHEMATIC_VERSION, parts: o.parts ?? [], wires: o.wires ?? [], flags: o.flags ?? [], notes: o.notes ?? [] };
}

/** Dateiinhalt: eine Zeile je Element, damit Unterschiede in git lesbar bleiben */
export function schematicText(s: Schematic): string {
  const list = (key: string, items: unknown[]) => `  "${key}": [${items.length ? '\n' + items.map(i => '    ' + JSON.stringify(i)).join(',\n') + '\n  ' : ''}]`;
  return `{\n  "format": "${SCHEMATIC_FORMAT}",\n  "version": ${SCHEMATIC_VERSION},\n${[
    list('parts', s.parts), list('wires', s.wires), list('flags', s.flags), list('notes', s.notes)].join(',\n')}\n}\n`;
}

/** Punkt eines Bauteils (lokal, unverdreht) auf dem Blatt: erst drehen (90° im Uhrzeigersinn, y nach unten), dann an der
 *  senkrechten Achse spiegeln, wie LTspice (R90, M90 …; mit LTspice 26 für alle Grundsymbole geprüft) */
export function place(p: Pick<Part, 'x' | 'y' | 'rot' | 'mirror'>, [lx, ly]: Pt): Pt {
  let x = lx, y = ly;
  for (let r = p.rot ?? 0; r > 0; r -= 90) [x, y] = [-y, x];
  return [p.x + (p.mirror ? -x : x), p.y + y];
}

export const key = ([x, y]: Pt) => `${x},${y}`;
export const samePt = (a: Pt, b: Pt) => a[0] === b[0] && a[1] === b[1];

/** p liegt auf der Strecke a–b, aber nicht auf einem Ende */
export function inside(p: Pt, a: Pt, b: Pt): boolean {
  if (samePt(p, a) || samePt(p, b)) return false;
  const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  if (cross !== 0) return false;
  return Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
}
