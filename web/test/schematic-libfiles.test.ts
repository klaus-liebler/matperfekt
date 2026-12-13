// Schaltplan: Bibliotheksdateien (Herstellermodelle) durchsuchen, Symbol zuordnen, .include-Pfade und Netzliste mit
// eingebundenen Unterschaltungen. Die Beispieldateien sind nach Klaus' Sammlung spice-libs nachgebaut (Aufbau wie
// Nexperia, National, OSRAM, MODPEX), die Originale liegen nicht im Repo.
import { describe, expect, it } from 'vitest';
import { includedFiles, indexLibrary, LIB_EXT, logicalLines, paramList, relPath, resolvePath } from '../src/schematic/libfiles';
import { emptySchematic, type Schematic } from '../src/schematic/model';
import { netlist } from '../src/schematic/netlist';
import { pickEntries } from '../src/workspaces/schematic-dialogs';
import { icSymbol } from '../src/schematic/symbols';

const BJT = `**********************************
*
* BC999X
*
* General purpose NPN transistor
*
.SUBCKT BC999X 1 2 3
Q1 1 2 3 MAIN 0.96
D1 2 1 DIODE
.MODEL MAIN NPN
+ IS = 1.3E-14
+ BF = 272
.MODEL DIODE D
+ IS = 2.7E-15
.ENDS
`;
const OPV = `* (C) Hersteller
* Legal Notice: may be copied
.SUBCKT OPX       1   2  99  50  28
R1 1 2 1MEG
E1 28 0 1 2 1E5
.ENDS
`;
const MOS = `.SUBCKT MOSX D G S
M1 3 GX S S NMOS W=1 L=1
M2 S GX S D PMOS W=1 L=1
.MODEL NMOS NMOS ( LEVEL = 3 TOX = 7e-8 )
.MODEL PMOS PMOS ( LEVEL = 3 )
.ENDS
`;
const LEDS = `* LED: DURIS 2835
* (c) 2020, Hersteller. All rights reserved.
.MODEL LEDX_typ D
+ IS=1.36e-11
+ N=4.83
+ mfg=OSRAM_OS
.MODEL BZX84C5V1 D(IS=1n BV=5.1 IBV=5m)
`;
const SCHOTTKY = `* Schottky barrier rectifier
.MODEL DI_X D  ( IS=390n RS=0.115
+ CJO=203p )
`;
const OWN = `* SPICE-Level-1-Modell
.SUBCKT MOSY D G S
M1 D G S S MOSY_MOD
.MODEL MOSY_MOD NMOS (
+ VTO=2.5
)
.ENDS MOSY
`;

describe('Bibliotheksdateien', () => {
  it('Dateiendungen und logische Zeilen (Fortsetzung, „)“-Zeile, Kommentare)', () => {
    expect(['a.lib', 'b.MOD', 'c.sub', 'd.spice', 'e.inc', 'f.cir'].every(f => LIB_EXT.test(f))).toBe(true);
    expect(LIB_EXT.test('x.mpsch')).toBe(false);
    const l = logicalLines(OWN);
    expect(l.find(x => x.text.startsWith('.MODEL'))?.text).toBe('.MODEL MOSY_MOD NMOS ( VTO=2.5 )');
    expect(paramList('( IS=390n RS = 0.115 CJO=203p )')).toEqual({ IS: '390n', RS: '0.115', CJO: '203p' });
  });

  it('Unterschaltungen bekommen das Symbol nach Anschlusszahl und Innenleben', () => {
    const bjt = indexLibrary(BJT, 'libs/BC999X.spice');
    expect(bjt.netlist).toBe(false);
    expect(bjt.entries).toHaveLength(1);   // innere .model gehören zur Unterschaltung
    expect(bjt.entries[0]).toMatchObject({ name: 'BC999X', type: 'SUBCKT', pins: ['1', '2', '3'], kinds: ['NPN', 'IC'], comment: 'BC999X General purpose NPN transistor', line: 7 });
    expect(indexLibrary(OPV, 'o.lib').entries[0]).toMatchObject({ name: 'OPX', pins: ['1', '2', '99', '50', '28'], kinds: ['OPAMP5', 'IC'] });
    expect(indexLibrary(MOS, 'm.spice').entries[0].kinds).toEqual(['NMOS', 'IC']);
    expect(indexLibrary(OWN, 'own.spice').entries[0]).toMatchObject({ name: 'MOSY', kinds: ['NMOS', 'IC'] });
    const three = indexLibrary('.SUBCKT DUAL 1 2 3\nD1 1 3 DM\nD2 3 2 DM\n.MODEL DM D(IS=1n)\n.ENDS\n', 'd.spice').entries[0];
    // ohne eigenes Schaltzeichen: Kasten (IC) mit den Anschlussnamen der .subckt-Zeile
    expect(three.kinds).toEqual(['IC']);
    expect(three.note).toBeUndefined();
  });

  it('.model: Typ, Parameter und Diodenart (LED, Z-Diode) aus Name und Beschreibung', () => {
    const e = [...indexLibrary(LEDS, 'PowerLED.lib').entries, ...indexLibrary(SCHOTTKY, 'DI_X.spice').entries];
    expect(e.map(x => [x.name, x.kinds[0]])).toEqual([['LEDX_typ', 'LED'], ['BZX84C5V1', 'ZD'], ['DI_X', 'D']]);
    expect(e[0].params).toMatchObject({ IS: '1.36e-11', N: '4.83', MFG: 'OSRAM_OS' });
    expect(e[2].params).toEqual({ IS: '390n', RS: '0.115', CJO: '203p' });
    expect(indexLibrary('.model VX VDMOS(Rg=3)\n', 'v.lib').entries[0].note).toMatch(/VDMOS/);
  });

  it('Netzlisten mit Analyse sind keine Bibliothek', () => {
    expect(indexLibrary('* RC\nR1 a 0 1k\n.model DX D\n.tran 1m\n.end\n', 'rc.cir').netlist).toBe(true);
  });

  it('.include-Pfade relativ zum Schaltplan', () => {
    expect(relPath('plan.mpsch', 'bibliotheken/x.lib')).toBe('bibliotheken/x.lib');
    expect(relPath('schaltungen/a/plan.mpsch', 'bibliotheken/x.lib')).toBe('../../bibliotheken/x.lib');
    expect(relPath('schaltungen/plan.mpsch', 'schaltungen/libs/x.lib')).toBe('libs/x.lib');
    expect(resolvePath('schaltungen/a/plan.mpsch', '../../bibliotheken/x.lib')).toBe('bibliotheken/x.lib');
    expect(includedFiles(['.include ../libs/a.lib', '.lib "b c.lib"', '.tran 1m', '.inc x.sub'], 'p/plan.mpsch')).toEqual(['libs/a.lib', 'p/b c.lib', 'p/x.sub']);
  });

  it('Netzliste: Bauteil mit eingebundener Unterschaltung wird als X… aufgerufen, fehlende Einbindung gemeldet', () => {
    const s: Schematic = { ...emptySchematic(),
      parts: [{ kind: 'NPN', name: 'Q1', value: 'BC999X', x: 96, y: 96 }, { kind: 'D', name: 'D1', value: 'DI_X', x: 256, y: 96 }],
      flags: [{ x: 144, y: 96, name: 'c' }, { x: 96, y: 128, name: 'b' }, { x: 144, y: 160, name: '0' }, { x: 256, y: 96, name: 'c' }, { x: 256, y: 144, name: '0' }],
      notes: [{ x: 0, y: 300, text: '.include bibliotheken/BC999X.spice\n.op' }] };
    const bjt = indexLibrary(BJT, 'bibliotheken/BC999X.spice').entries, led = indexLibrary(SCHOTTKY, 'bibliotheken/DI_X.spice').entries;
    const n = netlist(s, 'T', { included: bjt, available: led });
    expect(n.text).toContain('XQ1 c b 0 BC999X');
    expect(n.text).toContain('D1 c 0 DI_X');
    expect(n.warnings).toEqual(['D1: Modell „DI_X“ steht in bibliotheken/DI_X.spice, das der Plan nicht einbindet (.include)']);
    // Ohne Kenntnis der Datei (nicht im Projekt): keine Warnung, der Simulator meldet es
    expect(netlist(s, 'T').warnings).toEqual([]);
  });

  it('Auswahlfenster zeigt Modelle aus Dateien in eigener Gruppe; Unterschaltungen ohne eigenes Symbol als IC', () => {
    const libs = [...indexLibrary(BJT, 'bibliotheken/BC999X.spice').entries,
      ...indexLibrary('.SUBCKT DUAL A1 K2 COM\nD1 A1 COM DM\n.ENDS\n', 'bibliotheken/d.spice').entries,
      ...indexLibrary('.model VX VDMOS(Rg=3)\n', 'bibliotheken/v.lib').entries];
    const e = pickEntries(emptySchematic(), libs);
    expect(e.find(x => x.value === 'BC999X')).toMatchObject({ kind: 'NPN', group: 'Projekt' });
    expect(e.find(x => x.value === 'DUAL')).toMatchObject({ kind: 'IC', pins: ['A1', 'K2', 'COM'] });
    expect(e.find(x => x.value === 'DUAL')?.disabled).toBeUndefined();
    expect(e.find(x => x.value === 'VX')?.disabled).toMatch(/VDMOS/);
    // generischer Kasten taucht nicht als eigenes Symbol auf
    expect(e.some(x => x.kind === 'IC' && !x.lib)).toBe(false);
  });

  it('IC-Symbol: Anschlüsse auf dem Raster, links die erste Hälfte, Netzliste als X-Aufruf in .subckt-Reihenfolge', () => {
    const sym = icSymbol(['IN+', 'IN-', 'VCC', 'GND', 'OUT']);
    expect(sym.pins.map(p => p.at)).toEqual([[0, 0], [0, 16], [0, 32], [80, 0], [80, 16]]);
    for (const p of sym.pins) expect(p.at.map(v => v % 16)).toEqual([0, 0]);
    expect(sym.pinText?.map(t => t.side)).toEqual(['l', 'l', 'l', 'r', 'r']);
    // lange Namen machen den Kasten breiter, bleibt auf dem Raster
    const wide = icSymbol(['VERY_LONG_INPUT', 'OUTPUT_NAME']);
    expect(wide.pins[1].at[0] % 16).toBe(0);
    expect(wide.pins[1].at[0]).toBeGreaterThan(80);
    const s: Schematic = { ...emptySchematic(), parts: [{ kind: 'IC', name: 'X1', value: 'DUAL', x: 0, y: 0, pins: ['A1', 'K2', 'COM'] }],
      flags: [{ x: 0, y: 0, name: 'a' }, { x: 0, y: 16, name: '0' }, { x: 80, y: 0, name: 'c' }] };
    expect(netlist(s).text).toContain('X1 a 0 c DUAL');
  });
});
