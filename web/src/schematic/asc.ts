// LTspice-Schaltplan (.asc) einlesen: Leitungen (WIRE), Netznamen und Masse (FLAG), Grundbauteile (SYMBOL res, cap,
// ind, diode, voltage, current, npn, pnp, nmos, pmos …) und Texte (TEXT, „!“ = SPICE-Anweisung).
// Andere Symbole (Unterschaltungen, Bibliotheksbauteile) werden ausgelassen und als Warnung gemeldet.
import { emptySchematic, place, samePt, type Part, type PartKind, type Pt, type Rot, type Schematic, type Wire } from './model';
import { SYMBOLS } from './symbols';

/** Symbolname in LTspice (ohne Pfad, klein) → Bauteilart */
const KIND: Record<string, PartKind> = {
  res: 'R', res2: 'R', cap: 'C', polcap: 'CP', ind: 'L', ind2: 'L', diode: 'D', zener: 'ZD', schottky: 'D', led: 'LED', varactor: 'D',
  voltage: 'V', current: 'I', npn: 'NPN', npn2: 'NPN', pnp: 'PNP', pnp2: 'PNP', nmos: 'NMOS', pmos: 'PMOS',
};

/** Anschlüsse der LTspice-Grundsymbole (lokal, unverdreht) in der Pin-Reihenfolge von symbols.ts; mit LTspice 26
 *  (-netlist) für alle 8 Lagen geprüft: erst drehen, dann an der senkrechten Achse spiegeln */
const LT_PINS: Partial<Record<PartKind, Pt[]>> = {
  R: [[16, 16], [16, 96]], L: [[16, 16], [16, 96]], C: [[16, 0], [16, 64]], CP: [[16, 0], [16, 64]],
  D: [[16, 0], [16, 64]], ZD: [[16, 0], [16, 64]], LED: [[16, 0], [16, 64]],
  V: [[0, 16], [0, 96]], I: [[0, 0], [0, 80]],
  NPN: [[64, 0], [0, 48], [64, 96]], PNP: [[64, 0], [0, 48], [64, 96]],
  NMOS: [[48, 0], [0, 80], [48, 96]], PMOS: [[48, 0], [0, 80], [48, 96]],
};

/** Setzt ein Bauteil vom LTspice-Ursprung auf die eigenen Anschlusslagen um: Verschiebung im Raster, bei der die
 *  Anschlüsse am nächsten an den LTspice-Anschlüssen liegen; die Reststücke werden Leitungen (gerade oder L-förmig). */
function adapt(part: Part): Wire[] {
  const lt = LT_PINS[part.kind];
  if (!lt) return [];
  const own = SYMBOLS[part.kind].pins.map(p => p.at);
  let best: Pt = [0, 0], cost = Infinity;
  for (let dx = -64; dx <= 64; dx += 16) for (let dy = -64; dy <= 64; dy += 16) {
    const c = own.reduce((a, [x, y], i) => a + Math.abs(x + dx - lt[i][0]) + Math.abs(y + dy - lt[i][1]), 0);
    if (c < cost - 1e-9) { cost = c; best = [dx, dy]; }
  }
  const from = lt.map(q => place(part, q));
  const moved = place(part, best);
  part.x = moved[0]; part.y = moved[1];
  const wires: Wire[] = [];
  own.forEach((q, i) => {
    const a = place(part, q), b = from[i];
    if (samePt(a, b)) return;
    if (a[0] === b[0] || a[1] === b[1]) { wires.push({ a, b }); return; }
    // L-förmig: zuerst in Richtung des LTspice-Anschlusses vom Bauteil weg (senkrecht zur eigenen Anschlussseite)
    const corner: Pt = [a[0], b[1]];
    wires.push({ a, b: corner }, { a: corner, b });
  });
  return wires;
}

/** Text einer .asc-Datei: LTspice schreibt je nach Fassung ASCII/UTF-8 oder UTF-16 LE */
export function decodeAsc(bytes: Uint8Array): string {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0);
  return new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(bytes).replace(/^﻿/, '');
}

/** Zahlen in LTspice-Texten: µ als u (SpiceSharp kennt nur u) */
const spiceText = (s: string) => s.replace(/µ/g, 'u');

export function parseAsc(text: string): { schematic: Schematic; warnings: string[] } {
  const s = emptySchematic(), warnings: string[] = [];
  let part: Part | undefined, value2 = '', spiceLine = '';
  const finish = () => {
    if (!part) return;
    const extra = [value2, spiceLine].filter(Boolean).join(' ');
    if (extra) part.value = [part.value, extra].filter(Boolean).join(' ');
    part = undefined; value2 = spiceLine = '';
  };
  const skipped = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const [cmd, ...a] = line.split(/\s+/);
    switch (cmd) {
      case 'WIRE': finish(); s.wires.push({ a: [+a[0], +a[1]], b: [+a[2], +a[3]] }); break;
      case 'FLAG': finish(); s.flags.push({ x: +a[0], y: +a[1], name: a.slice(2).join(' ') }); break;
      case 'SYMBOL': {
        finish();
        const sym = a[0].replace(/^.*\\/, '').toLowerCase(), kind = KIND[sym];
        if (!kind) { skipped.add(a[0]); break; }
        const orient = a[3] ?? 'R0', rot = Number(orient.slice(1)) as Rot;
        part = { kind, name: '', value: '', x: +a[1], y: +a[2], ...(rot ? { rot } : {}), ...(orient[0] === 'M' ? { mirror: true } : {}) };
        s.parts.push(part);
        break;
      }
      case 'SYMATTR': {
        if (!part) break;
        const v = spiceText(line.replace(/^SYMATTR\s+\S+\s?/, ''));
        if (a[0] === 'InstName') part.name = v;
        else if (a[0] === 'Value') part.value = v;
        else if (a[0] === 'Value2') value2 = v;
        else if (a[0] === 'SpiceLine') spiceLine = v;
        break;
      }
      case 'TEXT': {
        finish();
        // TEXT x y Ausrichtung Größe ;Kommentar bzw. !Anweisung; Zeilenumbrüche als \n
        const m = /^TEXT\s+(-?\d+)\s+(-?\d+)\s+\S+\s+\S+\s+([!;])(.*)$/.exec(line);
        if (!m) break;
        const body = spiceText(m[4].replace(/\\n/g, '\n'));
        s.notes.push({ x: +m[1], y: +m[2], text: body, ...(m[3] === ';' ? { comment: true } : {}) });
        break;
      }
      default: if (cmd !== 'WINDOW' && cmd !== 'IOPIN') finish();
    }
  }
  finish();
  for (const p of s.parts) s.wires.push(...adapt(p));
  for (const sym of skipped) warnings.push(`Symbol „${sym}“ wird nicht übernommen (nur Grundbauteile)`);
  // Bauteile ohne Namen bekommen einen
  for (const p of s.parts) if (!p.name) {
    const prefix = SYMBOLS[p.kind].prefix;
    let n = 1;
    while (s.parts.some(o => o.name === `${prefix}${n}`)) n++;
    p.name = `${prefix}${n}`;
  }
  return { schematic: s, warnings };
}
