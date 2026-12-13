// Schaltplan (schematic/*): LTspice-Import mit Anschlusslagen wie LTspice, Netze, Netzliste, .asc-Import, Datei und die Beispiele
// gerechnet über Spice(...) der Skript-API.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { circuitScript } from '../src/circuit/script';
import { emptySchematic, parseSchematic, place, schematicText, type Schematic } from '../src/schematic/model';
import { connectivity, junctions, netlist, pinsOf, tidyWires } from '../src/schematic/netlist';
import { decodeAsc, parseAsc } from '../src/schematic/asc';
import { RC_SCHEMATIC, RECTIFIER_SCHEMATIC, SCHEMATIC_EXAMPLES } from '../src/schematic/samples';
import { SYMBOLS } from '../src/schematic/symbols';
import { kindOf, stem } from '../src/project/files';
import './core';

async function simulate(text: string) {
  const printed: string[] = [];
  const io: HostIO = {
    simulate: () => { throw new Error('nicht gebraucht'); }, linearize: () => { throw new Error('nicht gebraucht'); },
    print: s => printed.push(s), show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, ui: () => {},
    files: {}, writeFile: () => {}, models: {},
  };
  const { host, figures } = createScriptHost(io);
  const r = await runCSharpScript(circuitScript(text, undefined) + '\nPrint(schaltung.Meas);', host);
  return { r, printed, figures };
}

const fixture = (n: string) => readFileSync(new URL(`./fixtures/schematic/${n}`, import.meta.url));

describe('Schaltplan: Anschlüsse wie LTspice', () => {
  it('Drehen, dann Spiegeln (R90 = (−y, x), M90 = (y, x))', () => {
    const at = { x: 100, y: 200 };
    expect(place({ ...at }, [16, 96])).toEqual([116, 296]);
    expect(place({ ...at, rot: 90 }, [16, 96])).toEqual([4, 216]);
    expect(place({ ...at, rot: 180 }, [16, 96])).toEqual([84, 104]);
    expect(place({ ...at, rot: 270 }, [16, 96])).toEqual([196, 184]);
    expect(place({ ...at, mirror: true }, [16, 96])).toEqual([84, 296]);
    expect(place({ ...at, rot: 90, mirror: true }, [16, 96])).toEqual([196, 216]);
    expect(place({ ...at, rot: 180, mirror: true }, [16, 96])).toEqual([116, 104]);
    expect(place({ ...at, rot: 270, mirror: true }, [16, 96])).toEqual([4, 184]);
  });

  // pins.asc: alle Grundsymbole in allen Lagen, jeder Anschluss an einem eigenen Netznamen. pins.net hat LTspice 26.2.1
  // daraus erzeugt (LTspice -netlist): jede Zeile muss dieselben Knoten haben wie unsere Netzliste.
  it('pins.asc ergibt dieselben Knoten wie die Netzliste von LTspice 26', () => {
    const { schematic, warnings } = parseAsc(decodeAsc(fixture('pins.asc')));
    expect(warnings).toEqual([]);
    expect(schematic.parts).toHaveLength(80);
    const ours = netlist(schematic).text.split('\n'), lt = decodeAsc(fixture('pins.net')).split(/\r?\n/);
    for (const p of schematic.parts) {
      const mine = ours.find(l => l.startsWith(p.name + ' '))!.split(' ').slice(1, 1 + SYMBOLS[p.kind].pins.length);
      const theirs = lt.find(l => l.startsWith(p.name + ' '))!.split(' ').slice(1, 1 + SYMBOLS[p.kind].pins.length);
      expect(mine, p.name).toEqual(theirs);
    }
  });
});

describe('Schaltplan: Netze', () => {
  const s = (): Schematic => ({
    ...emptySchematic(),
    parts: [{ kind: 'R', name: 'R1', value: '1k', x: 0, y: 0 }, { kind: 'R', name: 'R2', value: '2k', x: 64, y: 0 }],
    wires: [{ a: [0, 48], b: [64, 48] }, { a: [0, 0], b: [0, -16] }],
    flags: [{ x: 0, y: -16, name: 'in' }, { x: 64, y: 0, name: '0' }],
  });

  it('Leitungen verbinden Anschlüsse, Netznamen benennen, sonst N001 …', () => {
    const n = netlist(s(), 'Teiler');
    expect(n.text.split('\n').slice(0, 3)).toEqual(['* Teiler', 'R1 in N001 1k', 'R2 0 N001 2k']);
    expect(n.warnings).toContain('Keine Analyse: .tran, .ac, .dc oder .op als SPICE-Anweisung ergänzen');
  });

  it('Ende mitten auf einer Leitung verbindet, Kreuzung nicht', () => {
    const t = s();
    // waagerechte Leitung durch den unteren Knoten von R1 nach links, senkrechte kreuzt sie nur
    t.wires.push({ a: [-48, 48], b: [0, 48] }, { a: [-32, 16], b: [-32, 80] }, { a: [-16, 48], b: [-16, 112] });
    const { netOf } = connectivity(t);
    expect(netOf.get('-16,112')?.name).toBe('N001'); // T-Abzweig
    expect(netOf.get('-32,16')?.name).not.toBe('N001'); // nur gekreuzt
    expect(junctions(t)).toContainEqual([-16, 48]);
  });

  it('Gleicher Netzname verbindet ohne Leitung; offene Anschlüsse und fehlende Masse werden gemeldet', () => {
    const t = s();
    t.flags.push({ x: 0, y: 48, name: 'mitte' }, { x: 300, y: 300, name: 'mitte' });
    expect(netlist(t).text).toContain('R1 in mitte 1k');
    const open = { ...emptySchematic(), parts: [{ kind: 'C' as const, name: 'C1', value: '1u', x: 0, y: 0 }], notes: [{ x: 0, y: 0, text: '.op' }] };
    expect(netlist(open).warnings).toEqual(['C1: Anschluss A ist offen', 'C1: Anschluss B ist offen', 'Masse fehlt: ein Netz muss „0“ heißen (Massesymbol)']);
  });

  it('Bibliotheksmodelle (D, DSI …) werden ergänzt, eigene .model nicht überschrieben', () => {
    const t = { ...emptySchematic(), parts: [
      { kind: 'D' as const, name: 'D1', value: 'D', x: 0, y: 0 }, { kind: 'D' as const, name: 'D2', value: '', x: 200, y: 0 },
      { kind: 'NPN' as const, name: 'Q1', value: 'BC547', x: 100, y: 0 }],
      notes: [{ x: 0, y: 0, text: '.model BC547 NPN(BF=300)\n.op' }, { x: 0, y: 40, text: 'nur ein Kommentar', comment: true }] };
    const n = netlist(t);
    expect(n.text).toContain('.model D D()\n.model DSI D(IS=4n N=1.9 RS=0.5 CJO=4p TT=10n BV=100 IBV=100u)\n.model BC547 NPN(BF=300)\n.op\n.end');
    expect(n.text).not.toContain('Kommentar');
    const modelWarnings = () => netlist(t).warnings.filter(w => w.includes('Modell'));
    expect(modelWarnings()).toEqual([]);
    t.parts[2].value = 'BC999';
    expect(modelWarnings()).toEqual(['Q1: Modell „BC999“ ist weder im Plan (.model/.subckt) noch in der Bibliothek']);
    t.notes.push({ x: 0, y: 80, text: '.include meine.lib' });
    expect(modelWarnings()).toEqual([]);
  });

  it('pinsOf: Spannungsquelle + oben, − unten', () => {
    expect(pinsOf({ kind: 'V', name: 'V1', value: '1', x: 0, y: 0 })).toEqual([[0, 0], [0, 64]]);
  });
});

describe('Schaltplan: Datei', () => {
  it('*.mpsch hin und zurück, eine Zeile je Element', () => {
    const text = schematicText(RC_SCHEMATIC);
    expect(parseSchematic(text)).toEqual(RC_SCHEMATIC);
    expect(text.split('\n').filter(l => l.includes('"kind"'))).toHaveLength(3);
    expect(() => parseSchematic('{"format":"x"}')).toThrow('Kein MatPerfekt-Schaltplan');
    expect(kindOf('a/b.mpsch')).toBe('schematic');
    expect(stem('a/Tiefpass.mpsch')).toBe('Tiefpass');
  });
});

describe('Schaltplan: LTspice-Import', () => {
  it('UTF-16 und UTF-8, Lage, Werte, Value2/SpiceLine, Anweisungen und Kommentare', () => {
    const asc = 'Version 4\nSHEET 1 880 680\nWIRE 96 112 176 112\nFLAG 96 192 0\nSYMBOL voltage 96 96 R0\nWINDOW 123 0 0 Left 0\nSYMATTR InstName V1\nSYMATTR Value SINE(0 1 1k)\nSYMATTR Value2 AC 1\n' +
      'SYMBOL ind 272 96 M90\nSYMATTR InstName L1\nSYMATTR Value 10µ\nSYMATTR SpiceLine Rser=0.1\nSYMBOL OpAmps\\\\UniversalOpAmp2 400 0 R0\nSYMATTR InstName U1\n' +
      'TEXT 96 256 Left 2 !.tran 5m\\n.ac dec 10 1 1k\nTEXT 96 40 Left 2 ;Kommentar\n';
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...asc].flatMap(c => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])]);
    for (const bytes of [new TextEncoder().encode(asc), utf16]) {
      const { schematic: s, warnings } = parseAsc(decodeAsc(bytes));
      expect(s.parts).toEqual([
        { kind: 'V', name: 'V1', value: 'SINE(0 1 1k) AC 1', x: 96, y: 112 },
        { kind: 'L', name: 'L1', value: '10u Rser=0.1', x: 288, y: 112, rot: 90, mirror: true },
      ]);
      // Eigene Anschlüsse liegen näher beieinander als in LTspice: die Reststücke werden Leitungen
      expect(s.wires).toEqual([{ a: [96, 112], b: [176, 112] }, { a: [96, 176], b: [96, 192] }, { a: [336, 112], b: [368, 112] }]);
      expect(s.notes).toEqual([{ x: 96, y: 256, text: '.tran 5m\n.ac dec 10 1 1k' }, { x: 96, y: 40, text: 'Kommentar', comment: true }]);
      expect(s.flags).toEqual([{ x: 96, y: 192, name: '0' }]);
      expect(warnings).toEqual(['Symbol „OpAmps\\\\UniversalOpAmp2“ wird nicht übernommen (nur Grundbauteile)']);
    }
  });
});

describe('Schaltplan: Beispiele rechnen', () => {
  it('Beispiele ohne Warnungen', () => {
    for (const e of SCHEMATIC_EXAMPLES) expect(netlist(parseSchematic(e.text), e.name).warnings, e.name).toEqual([]);
  });

  it('RC-Tiefpass: Netzliste und τ = 1 ms', async () => {
    const n = netlist(RC_SCHEMATIC, 'RC-Tiefpass');
    expect(n.text).toBe('* RC-Tiefpass\nC1 out 0 1u\nR1 out N001 1k\nV1 N001 0 PULSE(0 1 0 1u 1u 10m 20m) AC 1\n.tran 5m\n.ac dec 20 1 100k\n.end\n');
    const { r, printed } = await simulate(n.text.replace('.end', '.meas tran t63 WHEN V(out)=0.632 RISE=1\n.end'));
    expect(r.error ?? '').toBe('');
    const t63 = Number(/t63\D*?([\d.]+(?:[eE][+-]?\d+)?)/.exec(printed.join('\n'))?.[1] ?? NaN);
    expect(t63).toBeCloseTo(1e-3, 4);
  }, 60_000);

  // examples/schaltungen: alle ohne Warnungen und rechenbar (Klaus probiert damit die Funktionen aus)
  const folder = new URL('../../examples/schaltungen/', import.meta.url);
  const files = readdirSync(folder).sort();
  it('examples/schaltungen: alle Beispiele ohne Warnungen und rechenbar', async () => {
    expect(files.length).toBeGreaterThanOrEqual(9);
    for (const f of files) {
      const text = readFileSync(new URL(f, folder), 'utf8');
      const s = f.endsWith('.asc') ? parseAsc(decodeAsc(readFileSync(new URL(f, folder)))).schematic : parseSchematic(text);
      const n = netlist(s, f);
      expect(n.warnings, f).toEqual([]);
      const { r, printed } = await simulate(n.text);
      expect(r.error ?? '', f).toBe('');
      if (f.startsWith('01-')) expect(printed.join('\n')).toMatch(/V\(out\) = 8\b/);
    }
  }, 180_000);

  it('Einweggleichrichter rechnet', async () => {
    const { r } = await simulate(netlist(RECTIFIER_SCHEMATIC, 'Gleichrichter').text);
    expect(r.error ?? '').toBe('');
  }, 60_000);

  it('Leitungen aufräumen: Stücke auf einer Linie werden eins, außer an Anschluss, Netzname oder Abzweig', () => {
    const s: Schematic = { ...emptySchematic(),
      parts: [{ kind: 'R', name: 'R1', value: '1k', x: 96, y: 96 }],
      wires: [{ a: [0, 0], b: [32, 0] }, { a: [32, 0], b: [64, 0] }, { a: [64, 0], b: [64, 0] },   // zwei Stücke, eine Nulllänge
        { a: [96, 96], b: [96, 64] }, { a: [96, 64], b: [96, 32] },                                // Ende am Anschluss von R1: bleibt dort
        { a: [160, 0], b: [192, 0] }, { a: [192, 0], b: [224, 0] }, { a: [192, 0], b: [192, 32] },  // Abzweig: bleibt
        { a: [256, 0], b: [288, 0] }, { a: [288, 0], b: [288, 32] },                               // Knick: bleibt
        { a: [320, 0], b: [352, 0] }, { a: [352, 0], b: [384, 0] }],                               // Netzname dazwischen: bleibt
      flags: [{ x: 352, y: 0, name: 'n' }] };
    tidyWires(s);
    const ws = s.wires.map(w => JSON.stringify([w.a, w.b].sort())).sort();
    expect(ws).toContain(JSON.stringify([[0, 0], [64, 0]].sort()));
    expect(ws).toContain(JSON.stringify([[96, 32], [96, 96]].sort()));
    expect(s.wires).toHaveLength(9);
  });

  it('Spiegeln oben/unten = links/rechts und 180° gedreht: Anschlüsse an der waagerechten Achse gespiegelt', () => {
    for (const kind of ['D', 'NPN', 'NMOS', 'OPAMP5', 'V'] as const) {
      const p = { kind, name: 'X', value: '', x: 0, y: 0 }, flipped = { ...p, mirror: true, rot: 180 as const };
      expect(pinsOf(flipped).map(([x, y]) => [x, -y + 0])).toEqual(pinsOf(p).map(([x, y]) => [x + 0, y + 0]));
    }
  });
});
