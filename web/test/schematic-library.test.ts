// Schaltplan: eingebaute Modellbibliothek, .model lesen/schreiben, Quellenangaben, neue Symbole (Elko, Z-Diode, LED,
// OPV mit Versorgung) und das Rechnen mit den Bibliotheksmodellen über Spice(...).
import { describe, expect, it } from 'vitest';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { circuitScript } from '../src/circuit/script';
import { emptySchematic, type Schematic } from '../src/schematic/model';
import { netlist, pinsOf } from '../src/schematic/netlist';
import { formatModel, LIBRARY, libModel, MODEL_TYPE, parseModel, planModels } from '../src/schematic/library';
import { formatSource, parseSource } from '../src/schematic/sources';
import { nameProblem, SYMBOLS } from '../src/schematic/symbols';
import { pickEntries } from '../src/workspaces/schematic-dialogs';
import './core';

async function simulate(text: string) {
  const printed: string[] = [];
  const io: HostIO = {
    simulate: () => { throw new Error('nicht gebraucht'); }, linearize: () => { throw new Error('nicht gebraucht'); },
    print: s => printed.push(s), show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, ui: () => {},
    files: {}, writeFile: () => {}, models: {},
  };
  const { host } = createScriptHost(io);
  const r = await runCSharpScript(circuitScript(text, undefined) + '\nPrint(schaltung.Meas);', host);
  return { r, out: printed.join('\n') };
}

describe('Schaltplan: Modellbibliothek', () => {
  it('.model lesen und schreiben (mit und ohne Klammern)', () => {
    expect(parseModel('.model BC547B NPN(IS=2.39E-14 BF=294.3 VAF=63.2)')).toEqual({ name: 'BC547B', type: 'NPN', params: { IS: '2.39E-14', BF: '294.3', VAF: '63.2' } });
    expect(parseModel('.MODEL d1 d is=1n rs = 2')).toEqual({ name: 'd1', type: 'D', params: { IS: '1n', RS: '2' } });
    expect(formatModel('X', 'D', { IS: '1n', RS: '', N: '2' })).toBe('.model X D(IS=1n N=2)');
    expect(planModels([{ text: '.tran 1m\n.model A D(IS=1n)' }, { text: '.model B NPN', comment: true }, { text: '.subckt OP a b c\n.ends' }]))
      .toEqual([{ name: 'A', type: 'D', params: { IS: '1n' }, note: 0, line: 1 }, { name: 'OP', type: 'SUBCKT', params: {}, note: 2, line: 0, pins: ['a', 'b', 'c'] }]);
  });

  it('jedes Bibliotheksmodell passt zu seinen Symbolen; jedes Modellsymbol hat ein Vorgabemodell in der Bibliothek', () => {
    for (const m of LIBRARY) for (const k of m.kinds) expect(MODEL_TYPE[k], m.name).toBe(m.type);
    for (const [k] of Object.entries(MODEL_TYPE)) if (k !== 'IC') expect(libModel(SYMBOLS[k as keyof typeof SYMBOLS].value), k).toBeDefined();
  });

  it('Auswahlfenster: Symbole, Bibliothek und Modelle des Plans', () => {
    const s = { ...emptySchematic(), notes: [{ x: 0, y: 0, text: '.model BC547B NPN(BF=300)' }] };
    const e = pickEntries(s);
    expect(e.filter(x => x.group !== 'Bibliothek' && x.group !== 'Modelle im Plan')).toHaveLength(Object.values(SYMBOLS).filter(x => !x.hidden).length);
    expect(e.find(x => x.value === 'BC547B')).toMatchObject({ kind: 'NPN', group: 'Modelle im Plan' });
    expect(e.find(x => x.value === 'LEDROT' && x.group === 'Bibliothek')).toMatchObject({ kind: 'LED', group: 'Bibliothek' });
    expect(e.some(x => x.value === 'NPN' && x.group === 'Bibliothek')).toBe(false);
  });
});

describe('Schaltplan: Quellenangabe', () => {
  it('zerlegen und wieder zusammensetzen', () => {
    expect(parseSource('5')).toEqual({ kind: 'dc', args: ['5'], text: '5', ac: '' });
    expect(parseSource('PULSE(0 1 0 1u 1u 10m 20m) AC 1')).toMatchObject({ kind: 'pulse', args: ['0', '1', '0', '1u', '1u', '10m', '20m'], ac: '1' });
    expect(parseSource('SINE(0 0.5 1k)')).toMatchObject({ kind: 'sine', args: ['0', '0.5', '1k'] });
    expect(parseSource('AC 1')).toMatchObject({ kind: 'dc', args: ['0'], ac: '1' });
    expect(parseSource('PWL(0 0 1m 5)')).toMatchObject({ kind: 'free', text: 'PWL(0 0 1m 5)' });
    expect(formatSource({ kind: 'sine', args: ['0', '1', '50', '', '', ''], text: '', ac: '' })).toBe('SINE(0 1 50)');
    expect(formatSource({ kind: 'pulse', args: ['0', '5', '', '1u', '1u', '1m', '2m'], text: '', ac: '1' })).toBe('PULSE(0 5 0 1u 1u 1m 2m) AC 1');
    for (const v of ['12', 'SINE(0 10 50)', 'PULSE(0 5 0 10u 10u 0.5m 1m)', 'PWL(0 0 1m 5) AC 1']) expect(formatSource(parseSource(v))).toBe(v);
  });
});

describe('Schaltplan: neue Symbole', () => {
  const at = { x: 0, y: 0, name: '', value: '' };
  it('Anschlüsse im 2M-Raster, Namen und Netzlistenzeilen', () => {
    for (const sym of Object.values(SYMBOLS)) for (const p of sym.pins) { expect(Math.abs(p.at[0] % 16), sym.kind).toBe(0); expect(Math.abs(p.at[1] % 16), sym.kind).toBe(0); }
    expect(pinsOf({ ...at, kind: 'OPAMP5' })).toEqual([[0, 32], [0, 0], [48, -32], [48, 64], [96, 32]]);
    expect(nameProblem('OPAMP5', 'XU1')).toBeNull();
    expect(nameProblem('OPAMP5', 'U1')).toBe('Name muss mit X beginnen (SPICE-Art)');
    expect(nameProblem('ZD', 'D3')).toBeNull();
  });

  // Invertierender Verstärker mit dem Bibliotheks-OPV an ±12 V: Verstärkung −10, bei 2 V Eingang begrenzt der Ausgang
  const inverter = (vin: string): Schematic => ({ ...emptySchematic(),
    parts: [{ kind: 'OPAMP5', name: 'XU1', value: 'OPV', x: 320, y: 160 }, { kind: 'R', name: 'R1', value: '1k', x: 304, y: 160, rot: 90 },
      { kind: 'R', name: 'R2', value: '10k', x: 400, y: 96, rot: 90 }, { kind: 'V', name: 'V1', value: vin, x: 160, y: 160 }],
    wires: [{ a: [160, 160], b: [256, 160] }, { a: [304, 160], b: [320, 160] }, { a: [304, 160], b: [304, 96] }, { a: [304, 96], b: [352, 96] },
      { a: [400, 96], b: [448, 96] }, { a: [448, 96], b: [448, 192] }, { a: [416, 192], b: [480, 192] }, { a: [288, 192], b: [320, 192] }],
    flags: [{ x: 160, y: 224, name: '0' }, { x: 288, y: 192, name: '0' }, { x: 480, y: 192, name: 'out' }, { x: 368, y: 128, name: 'vp' }, { x: 368, y: 224, name: 'vn' }],
    notes: [{ x: 0, y: 300, text: '.op' }],
  });

  it('OPV mit Versorgung (Unterschaltung OPV): Verstärkung −10, Ausgang begrenzt auf die Versorgung', async () => {
    const supplies = '\nVP vp 0 12\nVN vn 0 -12\n';
    for (const [vin, want] of [['0.5', -5], ['2', -11.95]] as const) {
      const n = netlist(inverter(vin), 'OPV');
      expect(n.warnings.filter(w => !w.includes('offen'))).toEqual([]);
      expect(n.text).toContain('XU1 0 N001 vp vn out OPV');
      expect(n.text).toContain('.subckt OPV inp inn vcc vee out');
      const { r, out } = await simulate(n.text.replace('.op', supplies + '.op'));
      expect(r.error ?? '', vin).toBe('');
      const v = Number(/V\(out\) = (-?[\d.eE+-]+)/.exec(out)?.[1]);
      expect(v, vin).toBeCloseTo(want, 1);
    }
  }, 120_000);

  it('Z-Diode begrenzt auf ihre Durchbruchspannung, LED leitet bei ≈ 1,8 V', async () => {
    const s: Schematic = { ...emptySchematic(),
      parts: [{ kind: 'V', name: 'V1', value: '12', x: 96, y: 96 }, { kind: 'R', name: 'R1', value: '1k', x: 192, y: 96 },
        { kind: 'ZD', name: 'D1', value: 'Z5V1', x: 192, y: 192, rot: 180 },
        { kind: 'R', name: 'R2', value: '470', x: 288, y: 96 }, { kind: 'LED', name: 'D2', value: 'LEDROT', x: 288, y: 144 }],
      wires: [{ a: [96, 96], b: [288, 96] }, { a: [192, 144], b: [192, 144] }],
      flags: [{ x: 96, y: 160, name: '0' }, { x: 192, y: 192, name: '0' }, { x: 288, y: 192, name: '0' }, { x: 192, y: 144, name: 'z' }, { x: 288, y: 144, name: 'led' }],
      notes: [{ x: 0, y: 300, text: '.op' }] };
    // Z-Diode gedreht: Kathode oben am Widerstand (Sperrrichtung)
    expect(pinsOf(s.parts[2])).toEqual([[192, 192], [192, 144]]);
    const n = netlist(s, 'Z');
    expect(n.warnings).toEqual([]);
    const { r, out } = await simulate(n.text);
    expect(r.error ?? '').toBe('');
    expect(Number(/V\(z\) = ([\d.eE+-]+)/.exec(out)?.[1])).toBeGreaterThan(4.9);
    expect(Number(/V\(z\) = ([\d.eE+-]+)/.exec(out)?.[1])).toBeLessThan(5.6);
    const led = Number(/V\(led\) = ([\d.eE+-]+)/.exec(out)?.[1]);
    expect(led).toBeGreaterThan(1.6);
    expect(led).toBeLessThan(2.1);
  }, 120_000);

  it('Durchlassspannungen der Bibliotheksdioden passen zu ihrer Beschreibung', async () => {
    // [Modell, Strom, Spannung aus der Beschreibung]
    const cases: [string, string, number][] = [['DSI', '10m', 0.7], ['DSCH', '10m', 0.35], ['LEDROT', '20m', 1.8], ['LEDGRUEN', '20m', 2.2], ['LEDBLAU', '20m', 3]];
    const text = ['* Dioden', ...cases.flatMap(([m, i], k) => [`I${k} 0 a${k} ${i}`, `D${k} a${k} 0 ${m}`]),
      ...cases.map(([m]) => libModel(m)!).map(m => formatModel(m.name, m.type, m.params)), '.op', '.end'].join('\n');
    const { r, out } = await simulate(text);
    expect(r.error ?? '').toBe('');
    cases.forEach(([m, , u], k) => {
      const v = Number(new RegExp(`V\\(a${k}\\) = ([\\d.eE+-]+)`).exec(out)?.[1]);
      expect(Math.abs(v - u), `${m}: ${v} V`).toBeLessThan(0.08);
    });
  }, 120_000);
});
