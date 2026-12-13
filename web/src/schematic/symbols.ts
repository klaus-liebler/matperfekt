// Schaltzeichen: Formen nach DIN EN 60617 (Teile 2, 4, 5, 13), Maße und Anschlusslagen wie die KiCad-Grundsymbole
// (Klaus, 12.12.2026: „KiCad-Maße, IEC-Formen“). KiCads Anschlussraster 100 mil entspricht hier 2M = 16 Einheiten
// (LTspice-Raster), so bleibt der Anschlussabstand ein Vielfaches von 2M wie in der Norm verlangt. Die Maße sind aus
// den KiCad-Symbolen abgelesen und selbst gezeichnet, nicht kopiert. Koordinaten lokal, unverdreht; LTspice-Pläne
// bekommt asc.ts über kurze Leitungsstücke angeschlossen.
import type { Part, PartKind, Pt } from './model';

export interface Symbol {
  kind: PartKind;
  label: string;
  /** Gruppe im Auswahlfenster „Bauteil…“ */
  category: 'Passive Bauteile' | 'Halbleiter' | 'Quellen' | 'Verstärker' | 'Unterschaltungen';
  /** Nicht im Auswahlfenster als eigenes Symbol (IC entsteht aus einer Unterschaltung) */
  hidden?: boolean;
  /** Weitere Suchbegriffe im Auswahlfenster */
  keywords?: string;
  /** Erster Buchstabe des SPICE-Namens */
  prefix: string;
  /** Vorgabewert beim Platzieren */
  value: string;
  /** Anschlüsse in der Reihenfolge der SPICE-Zeile */
  pins: { at: Pt; name: string }[];
  /** SVG-Pfade (Strich), lokal */
  paths: string[];
  /** Gefüllte Pfade (Pfeilspitzen) */
  filled?: string[];
  circles?: { c: Pt; r: number }[];
  /** Anschlussnamen im Kasten (IC); side l: Text läuft nach rechts, r: nach links */
  pinText?: { at: Pt; text: string; side: 'l' | 'r' }[];
  /** Kleine Beschriftungen am Symbol (+ an der Quelle) */
  marks?: { at: Pt; text: string }[];
  /** Wo Name und Wert stehen (lokal, Text bleibt beim Drehen aufrecht) */
  text: Pt;
  /** Umriss zum Anklicken [x0, y0, x1, y1] */
  box: [number, number, number, number];
  /** Taste zum Platzieren */
  hotkey?: string;
  /** SPICE-Zeile aus Name, Knoten (in Pin-Reihenfolge) und Wert */
  line?: (name: string, nodes: string[], value: string) => string;
  help: string;
}

/** Modul M der Norm in Blatteinheiten: das LTspice-Raster (16) ist 2M = 5 mm, alle Anschlüsse liegen darauf */
export const M = 8;
/** KiCad-Millimeter in Blatteinheiten: 2,54 mm (100 mil) = 16 */
const K = 16 / 2.54;
const lead = (x: number, y0: number, y1: number) => `M${x} ${y0}V${y1}`;
/** Offene Pfeilspitze (zwei Striche) mit Spitze bei tip, aus Richtung (dx, dy), Länge 0,6M, Öffnung ±0,45M */
const arrowHead = ([tx, ty]: Pt, dx: number, dy: number) => {
  const l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l, a = 0.6 * M, b = 0.45 * M;
  const p = (s: number) => `${(tx - ux * a + -uy * s).toFixed(2)} ${(ty - uy * a + ux * s).toFixed(2)}`;
  return `M${p(b)}L${tx} ${ty}L${p(-b)}`;
};

// Bipolartransistor 05-05-01/02 mit Gehäusekreis (Klaus, 12.12.2026), Maße wie KiCad Q_NPN: Basisstrich 3,81 mm lang
// bei x = 36, Kollektor/Emitter schräg von ±0,635 mm am Strich zu (48, 32 ∓ 16), Kreis Radius 2,82 mm um (40, 32).
// Anschlüsse B (0, 32), C (48, 0), E (48, 64). Pfeil offen wie in der Norm (KiCad füllt ihn).
const BJT = (pnp: boolean): Symbol => {
  const bx = 36, by = 32, ex = 48, h = 0.635 * K;
  const dx = ex - bx, dy = 16 - h;
  const arrow = pnp ? arrowHead([bx + 0.15 * dx, by + h + 0.15 * dy], -dx, -dy) : arrowHead([bx + 0.8 * dx, by + h + 0.8 * dy], dx, dy);
  return {
    kind: pnp ? 'PNP' : 'NPN', category: 'Halbleiter', keywords: 'Bipolartransistor BJT Q', label: pnp ? 'PNP-Transistor' : 'NPN-Transistor', prefix: 'Q', value: pnp ? 'PNPKS' : 'NPNKS',
    pins: [{ at: [48, 0], name: 'C' }, { at: [0, 32], name: 'B' }, { at: [48, 64], name: 'E' }],
    paths: [`M0 ${by}H${bx}`, `M${bx} ${by - 1.905 * K}V${by + 1.905 * K}`, `M${bx} ${by - h}L${ex} ${by - 16}V0`, `M${bx} ${by + h}L${ex} ${by + 16}V64`, arrow],
    circles: [{ c: [40, by], r: 2.8194 * K }],
    text: [62, 24], box: [0, 0, 58, 64], help: pnp ? 'Bipolartransistor PNP (Modellname, ohne .model: Standardwerte)' : 'Bipolartransistor NPN (Modellname, ohne .model: Standardwerte)',
    line: (n, [c, b, e], v) => `${n} ${c} ${b} ${e} ${v}`,
  };
};

// IGFET Anreicherungstyp, Substrat intern mit Source verbunden (05-05-14), Maße wie KiCad Q_NMOS (Kanalstücke 1,016 mm,
// Zeilenabstand 1,778 mm, Gehäusekreis Radius 2,79 mm). Form nach Norm: Gate in einer Linie mit Source, deshalb liegt
// die Source-Zeile auf dem Raster (y = 48). Anschlüsse D (48, 0), G (0, 48), S (48, 64).
const MOS = (p: boolean): Symbol => {
  const cx = 36.8, gx = 33.6, s = 48, b = s - 1.778 * K, d = s - 2 * 1.778 * K, seg = 0.508 * K;
  return {
    kind: p ? 'PMOS' : 'NMOS', category: 'Halbleiter', keywords: 'FET Feldeffekttransistor IGFET', label: p ? 'P-Kanal-MOSFET' : 'N-Kanal-MOSFET', prefix: 'M', value: p ? 'PMOSKS' : 'NMOSKS',
    pins: [{ at: [48, 0], name: 'D' }, { at: [0, 48], name: 'G' }, { at: [48, 64], name: 'S' }],
    paths: [`M${cx} ${d - seg}V${d + seg}`, `M${cx} ${b - seg}V${b + seg}`, `M${cx} ${s - seg}V${s + seg}`,
      `M${gx} ${b - 1.905 * K}V${s}H0`, `M${cx} ${d}H48V0`, `M${cx} ${s}H48V64`, `M${cx} ${b}H48V${s}`,
      // Pfeil am Substrat: N-Kanal zum Kanal hin, P-Kanal vom Kanal weg
      p ? arrowHead([cx + 1.4 * M, b], 1, 0) : arrowHead([cx + 0.2 * M, b], -1, 0)],
    circles: [{ c: [cx - 0.762 * K + 1.651 * K, b], r: 2.794 * K }],
    text: [62, 24], box: [0, 0, 58, 64], help: p ? 'MOSFET P-Kanal, Substrat an Source (Modellname)' : 'MOSFET N-Kanal, Substrat an Source (Modellname)',
    line: (n, [dd, g, ss], v) => `${n} ${dd} ${g} ${ss} ${ss} ${v}`,
  };
};

// Zweipole wie KiCad: Anschlüsse 3 Raster (6M) auseinander, außer den Quellen (4 Raster). Nummern der Schaltzeichen
// nach DIN EN 60617 jeweils am Eintrag.
/** + und − der OPV-Eingänge als Striche (1M breit), nicht als Schrift: gleich groß in jeder Lage und jedem Browser */
const PLUS_MINUS = [`M${16 + 0.5 * M} 0h${M}`, `M${16 + 0.5 * M} 32h${M}M${16 + M} ${32 - 0.5 * M}v${M}`];

export const SYMBOLS: Record<PartKind, Symbol> = {
  // 04-01-01 (Rechteck); Maße KiCad R: 2,03 × 5,08 mm
  R: { kind: 'R', category: 'Passive Bauteile', label: 'Widerstand', prefix: 'R', value: '1k', hotkey: 'r',
    pins: [{ at: [0, 0], name: 'A' }, { at: [0, 48], name: 'B' }],
    paths: [lead(0, 0, 8), `M${-1.016 * K} 8H${1.016 * K}V40H${-1.016 * K}Z`, lead(0, 40, 48)], text: [12, 20], box: [-8, 0, 8, 48], help: 'Widerstand in Ω, z. B. 1k, 4.7k, 1Meg' },
  // 04-02-01 (zwei Platten); Maße KiCad C: Platten 4,06 mm breit, Abstand 1,52 mm
  C: { kind: 'C', category: 'Passive Bauteile', label: 'Kondensator', prefix: 'C', value: '1u', hotkey: 'c',
    pins: [{ at: [0, 0], name: 'A' }, { at: [0, 48], name: 'B' }],
    paths: [lead(0, 0, 24 - 0.762 * K), `M${-2.032 * K} ${24 - 0.762 * K}h${4.064 * K}`, `M${-2.032 * K} ${24 + 0.762 * K}h${4.064 * K}`, lead(0, 24 + 0.762 * K, 48)], text: [16, 20], box: [-13, 0, 13, 48], help: 'Kapazität in F, z. B. 100n, 10u' },
  // 04-02-05: Kondensator gepolt (Elko), positive Elektrode als offenes Rechteck, + an der Plusseite
  CP: { kind: 'CP', category: 'Passive Bauteile', label: 'Elko', keywords: 'Elektrolytkondensator gepolt Kondensator', prefix: 'C', value: '100u',
    pins: [{ at: [0, 0], name: '+' }, { at: [0, 48], name: '-' }],
    paths: [lead(0, 0, 24 - 0.762 * K - 0.4 * M), `M${-2.032 * K} ${24 - 0.762 * K - 0.4 * M}h${4.064 * K}v${0.4 * M}h${-4.064 * K}Z`, `M${-2.032 * K} ${24 + 0.762 * K}h${4.064 * K}`, lead(0, 24 + 0.762 * K, 48)],
    marks: [{ at: [-1.6 * M, 1.2 * M], text: '+' }],
    text: [16, 20], box: [-13, 0, 13, 48], help: 'Kapazität in F, z. B. 100u; + oben' },
  // 04-03-01: vier Halbkreise mit Durchmesser M (= KiCad L: Bögen 1,27 mm)
  L: { kind: 'L', category: 'Passive Bauteile', label: 'Spule', prefix: 'L', value: '1m', hotkey: 'l',
    pins: [{ at: [0, 0], name: 'A' }, { at: [0, 48], name: 'B' }],
    paths: [lead(0, 0, 8), 'M0 8' + `a${M / 2} ${M / 2} 0 0 1 0 ${M}`.repeat(4), lead(0, 40, 48)],
    text: [12, 20], box: [-6, 0, 8, 48], help: 'Induktivität in H, z. B. 10m; Zusätze wie Rser=0.1 dahinter' },
  // 05-03-01: Dreieck gleichseitig (Norm) mit der KiCad-Höhe 2,54 mm = 2M, Strich gleich breit, Linie durchgehend
  D: { kind: 'D', category: 'Halbleiter', label: 'Diode', keywords: 'Gleichrichter Schottky', prefix: 'D', value: 'DSI', hotkey: 'd',
    pins: [{ at: [0, 0], name: 'A' }, { at: [0, 48], name: 'K' }],
    paths: [lead(0, 0, 48), `M${-1.1547 * M} 16H${1.1547 * M}L0 32Z`, `M${-1.1547 * M} 32H${1.1547 * M}`],
    text: [14, 20], box: [-10, 0, 10, 48], help: 'Diode: Modellname (D = Standardwerte, eigenes Modell mit .model …)' },
  // 05-03-06: Durchbruchdiode (Z-Diode), Strich mit Haken an einem Ende; Maße wie die Diode
  ZD: { kind: 'ZD', category: 'Halbleiter', label: 'Z-Diode', keywords: 'Zener Durchbruchdiode Spannungsbegrenzung', prefix: 'D', value: 'Z5V1',
    pins: [{ at: [0, 0], name: 'A' }, { at: [0, 48], name: 'K' }],
    paths: [lead(0, 0, 48), `M${-1.1547 * M} 16H${1.1547 * M}L0 32Z`, `M${-1.1547 * M} 32H${1.1547 * M}V${32 - 0.5 * M}`],
    text: [14, 20], box: [-10, 0, 10, 48], help: 'Z-Diode, in Sperrrichtung betrieben: Modell mit BV = Z-Spannung (z. B. Z5V1)' },
  // 05-03-02: Leuchtdiode, Diode mit zwei Pfeilen nach außen
  LED: { kind: 'LED', category: 'Halbleiter', label: 'Leuchtdiode', keywords: 'LED Licht', prefix: 'D', value: 'LEDROT',
    pins: [{ at: [0, 0], name: 'A' }, { at: [0, 48], name: 'K' }],
    paths: [lead(0, 0, 48), `M${-1.1547 * M} 16H${1.1547 * M}L0 32Z`, `M${-1.1547 * M} 32H${1.1547 * M}`,
      `M${1.4 * M} ${2.2 * M}l${1.3 * M} ${-1.3 * M}`, arrowHead([2.7 * M, 0.9 * M], 1, -1), `M${1.4 * M} ${3.2 * M}l${1.3 * M} ${-1.3 * M}`, arrowHead([2.7 * M, 1.9 * M], 1, -1)],
    text: [-12, 20], box: [-10, 0, 24, 48], help: 'Leuchtdiode: Modell LEDROT, LEDGRUEN, LEDBLAU oder eigenes .model' },
  // 02-16-02: Kreis, Linie in Leitungsrichtung durch; Größe KiCad (Radius 2,54 mm); + nach IEC 375 (16.1)
  V: { kind: 'V', category: 'Quellen', label: 'Spannungsquelle', prefix: 'V', value: '1', hotkey: 'v',
    pins: [{ at: [0, 0], name: '+' }, { at: [0, 64], name: '-' }],
    paths: [lead(0, 0, 64)], circles: [{ c: [0, 32], r: 16 }], marks: [{ at: [1.4 * M, 12], text: '+' }],
    text: [-20, 24], box: [-16, 0, 16, 64], help: 'Gleichspannung (5) oder Quelle wie SINE(0 1 1k), PULSE(0 5 0 1u 1u 1m 2m), dazu AC 1 für .ac' },
  // 02-16-01: Kreis, Strich quer zur Leitung; Größe KiCad; Zählpfeil nach IEC 375 (zusätzliche Angabe, 16.1)
  I: { kind: 'I', category: 'Quellen', label: 'Stromquelle', prefix: 'I', value: '1m', hotkey: 'i',
    pins: [{ at: [0, 0], name: '+' }, { at: [0, 64], name: '-' }],
    paths: [lead(0, 0, 16), `M-16 32H16`, lead(0, 48, 64), `M${2.6 * M} ${32 - 1.5 * M}V${32 + 1.5 * M}`, arrowHead([2.6 * M, 32 + 1.5 * M], 0, 1)], circles: [{ c: [0, 32], r: 16 }],
    text: [-20, 24], box: [-16, 0, 24, 64], help: 'Strom in A, fließt durch die Quelle von + nach − (Pfeil); auch SINE(…), PULSE(…)' },
  NPN: BJT(false),
  PNP: BJT(true),
  NMOS: MOS(false),
  PMOS: MOS(true),
  // 13-09-01: Rechteck mit Kennzeichen ▷∞ oben in der Mitte (Abstand zum −-Eingang), Größe wie KiCad OPAMP (10,16 mm), Eingänge 2 Raster auseinander,
  // Ausgang in einer Linie mit + (Norm)
  OPAMP: { kind: 'OPAMP', category: 'Verstärker', keywords: 'ideal Opamp', label: 'Operationsverstärker', prefix: 'E', value: '100k',
    pins: [{ at: [96, 32], name: 'Out' }, { at: [0, 32], name: '+' }, { at: [0, 0], name: '−' }],
    paths: [`M16 -16H80V48H16Z`, `M0 0H16`, `M0 32H16`, `M80 32H96`, `M${48 - 0.2 * M} ${-16 + 0.6 * M}l${1.2 * M} ${0.6 * M}l${-1.2 * M} ${0.6 * M}Z`, ...PLUS_MINUS],
    marks: [{ at: [48 + 1.8 * M, -16 + 1.2 * M], text: '∞' }],
    text: [84, 60], box: [0, -16, 96, 48], help: 'Idealer Operationsverstärker (spannungsgesteuerte Quelle gegen Masse); Wert = Leerlaufverstärkung',
    line: (n, [o, pp, m], v) => `${n} ${o} 0 ${pp} ${m} ${v}` },
  // 13-09-01 mit Versorgungsanschlüssen oben (V+) und unten (V−): Unterschaltung (X), Anschlussreihenfolge
  // + − V+ V− Ausgang wie bei Herstellermodellen üblich; Vorgabe ist das generische Modell OPV aus library.ts
  OPAMP5: { kind: 'OPAMP5', category: 'Verstärker', label: 'OPV mit Versorgung', keywords: 'Operationsverstärker Opamp LM358 Unterschaltung subckt', prefix: 'X', value: 'OPV',
    pins: [{ at: [0, 32], name: '+' }, { at: [0, 0], name: '−' }, { at: [48, -32], name: 'V+' }, { at: [48, 64], name: 'V−' }, { at: [96, 32], name: 'Out' }],
    paths: [`M16 -16H80V48H16Z`, `M0 0H16`, `M0 32H16`, `M80 32H96`, `M48 -32V-16`, `M48 48V64`, `M${56 - 0.2 * M} ${-16 + 0.6 * M}l${1.2 * M} ${0.6 * M}l${-1.2 * M} ${0.6 * M}Z`, ...PLUS_MINUS],
    marks: [{ at: [56 + 1.8 * M, -16 + 1.2 * M], text: '∞' }],
    text: [84, 60], box: [0, -32, 96, 64], help: 'Operationsverstärker als Unterschaltung: Modellname (OPV oder .subckt aus einer .lib), Anschlüsse + − V+ V− Ausgang',
    line: (n, ns, v) => `${n} ${ns.join(' ')} ${v}` },
  get IC() { return icSymbol(['1', '2', '3', '4']); },
};

/** Allgemeines Schaltzeichen für Unterschaltungen (ICs) als Kasten, 02-01-01 bzw. Funktionsblock nach Teil 12/13
 *  (Rechteck, Kennzeichen innen): Anschlüsse in .subckt-Reihenfolge, erste Hälfte links von oben nach unten, der Rest rechts
 *  von oben nach unten, Abstand ein Raster (2M) wie bei KiCad, Anschlusslänge 2M. Die Breite richtet sich nach den
 *  längsten Anschlussnamen, damit sie innen lesbar bleiben. */
const icCache = new Map<string, Symbol>();
export function icSymbol(pins: string[]): Symbol {
  const k = pins.join('\u0001');
  const hit = icCache.get(k);
  if (hit) return hit;
  const n = Math.max(pins.length, 1), nl = Math.ceil(n / 2), rows = Math.max(nl, n - nl, 1);
  const len = (a: string[]) => Math.max(0, ...a.map(t => t.length));
  const W = Math.max(32, Math.ceil(((len(pins.slice(0, nl)) + len(pins.slice(nl))) * 5.5 + 14) / 16) * 16);
  const x0 = 16, x1 = 16 + W, xr = x1 + 16, h = (rows - 1) * 16;
  const at = (i: number): Pt => (i < nl ? [0, 16 * i] : [xr, 16 * (i - nl)]);
  const sym: Symbol = {
    kind: 'IC', category: 'Unterschaltungen', hidden: true, label: `IC (${pins.length} Anschlüsse)`, keywords: 'Unterschaltung subckt IC Baustein', prefix: 'X', value: '',
    pins: pins.map((name, i) => ({ at: at(i), name })),
    paths: [`M${x0} -8H${x1}V${h + 8}H${x0}Z`, ...pins.map((_, i) => (i < nl ? `M0 ${16 * i}H${x0}` : `M${x1} ${16 * (i - nl)}H${xr}`))],
    pinText: pins.map((text, i) => (i < nl ? { at: [x0 + 3, 16 * i] as Pt, text, side: 'l' as const } : { at: [x1 - 3, 16 * (i - nl)] as Pt, text, side: 'r' as const })),
    text: [(x0 + x1) / 2, -12], box: [0, -8, xr, h + 8],
    help: 'Unterschaltung (.subckt) als Kasten, Anschlüsse in der Reihenfolge der .subckt-Zeile',
    line: (nm, ns, v) => `${nm} ${ns.join(' ')} ${v}`,
  };
  icCache.set(k, sym);
  return sym;
}

/** Schaltzeichen eines Bauteils: IC aus seinen Anschlussnamen, sonst fest je Art */
export const symbolOf = (p: Pick<Part, 'kind' | 'pins'>): Symbol => (p.kind === 'IC' ? icSymbol(p.pins ?? ['1', '2', '3', '4']) : SYMBOLS[p.kind]);

export const PART_KINDS = Object.keys(SYMBOLS) as PartKind[];

/** Prüft, ob ein Name zur Bauteilart passt (erster Buchstabe), und liefert sonst den Grund. */
export function nameProblem(kind: PartKind, name: string): string | null {
  const p = SYMBOLS[kind].prefix;
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return 'Nur Buchstaben, Ziffern und _';
  return name[0].toUpperCase() === p ? null : `Name muss mit ${p} beginnen (SPICE-Art)`;
}
