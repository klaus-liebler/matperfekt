// .mat-Import (src/script/mat-file.ts) mit Dateien, die MATLAB R2025b selbst geschrieben hat
// (tests/matlab-vergleich/mat_fixtures.m): v6 unkomprimiert, v7 komprimiert, ein iddata-Objekt, v7.3.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { matVersion, readMat } from '../src/script/mat-file';
import { fromF64, parseWorkspace, previewOf, sizeOf, writeWorkspace, type WsVar } from '../src/script/workspace-file';
import { readsFiles } from '../src/script/data-files';

const file = (name: string) => new Uint8Array(readFileSync(resolve(import.meta.dirname, 'fixtures/mat', name)));
const arr = (a: unknown) => Array.from(a as ArrayLike<number>);

describe.each(['typen-v6.mat', 'typen-v7.mat'])('%s', name => {
  const load = async () => { const f = await readMat(file(name), name); return { ...f, get: (n: string) => f.vars.find(v => v.name === n) as WsVar & Record<string, unknown> }; };

  it('Zahlen: Skalar, Zeilen- und Spaltenvektor, Matrix zeilenweise, leer', async () => {
    const { get } = await load();
    expect(get('a')).toEqual({ name: 'a', type: 'double', value: 2.5 });
    expect(get('v').type).toBe('double[]'); expect(arr(get('v').value)).toEqual([1, 2, 3, 4]);
    expect(arr(get('c').value)).toEqual([1, -2, 3.5]);
    const M = get('M').value as { rows: number; cols: number; v: Float64Array };
    expect([M.rows, M.cols, ...M.v]).toEqual([2, 3, 1, 2, 3, 4, 5, 6]);
    expect(get('leer').type).toBe('double[]'); expect(arr(get('leer').value)).toEqual([]);
    expect(arr(get('nanv').value)).toEqual([NaN, Infinity, -Infinity, 0]);
    const big = arr(get('big').value);
    expect(big.length).toBe(10001); expect(big[5000]).toBeCloseTo(Math.sin(5), 14);
  });

  it('single und Ganzzahlen werden zu double', async () => {
    const { get } = await load();
    expect(arr(get('s32').value)).toEqual([0.5, 1.5]);
    expect(arr(get('i8').value)).toEqual([-3, 7]);
    expect(get('u16')).toMatchObject({ type: 'double', value: 65535 });
    expect(get('u64')).toMatchObject({ type: 'double', value: 12345678901 });
    const i32 = get('i32').value as { v: Float64Array };
    expect(arr(i32.v)).toEqual([1, 2, 3, 4]);
  });

  it('logical, komplex, Text mit Umlauten, Textmatrix', async () => {
    const { get } = await load();
    expect(get('b')).toMatchObject({ type: 'bool', value: true });
    expect(get('bv')).toMatchObject({ type: 'bool[]', value: [true, false, true] });
    expect(get('z')).toMatchObject({ type: 'Complex', re: 3, im: 4 });
    expect(get('zv')).toMatchObject({ type: 'Complex[]' }); expect(arr(get('zv').im)).toEqual([2, -1]);
    expect(get('txt')).toMatchObject({ type: 'string', value: 'Hallo Welt' });
    expect(get('umlaut')).toMatchObject({ type: 'string', value: 'Größe Ü' });
    expect(get('chm')).toMatchObject({ type: 'string[]', value: ['abc', 'xyz'] });
  });

  it('struct geschachtelt, struct-Array, cell, sparse', async () => {
    const { get } = await load();
    const st = get('st') as unknown as { type: string; fields: (WsVar & Record<string, unknown>)[] };
    expect(st.type).toBe('Struct');
    expect(st.fields.map(f => f.name)).toEqual(['name', 'k', 'daten']);
    expect(st.fields[0]).toMatchObject({ type: 'string', value: 'Messung' });
    const daten = st.fields[2] as unknown as { fields: (WsVar & { value: unknown })[] };
    expect(arr(daten.fields[1].value)).toEqual([0, 0.5, 0.9]);
    const sa = get('sa') as unknown as { type: string; items: { fields: WsVar[] }[] };
    expect(sa.type).toBe('Struct[]'); expect(sa.items.map(i => (i.fields[0] as { value: number }).value)).toEqual([1, 2]);
    const ce = get('ce') as unknown as { items: Record<string, unknown>[] };
    expect(ce.items.map(i => i.type)).toEqual(['double', 'string', 'double[]']);
    const sp = get('sp').value as { rows: number; cols: number; v: Float64Array };
    expect([sp.rows, sp.cols, ...sp.v]).toEqual([3, 2, 5, 0, 0, 0, 0, 6]);
  });

  it('Funktionshandle wird mit Grund übersprungen', async () => {
    const { skipped, get } = await load();
    expect(get('fh')).toBeUndefined();
    expect(skipped.find(s => s.name === 'fh')?.reason).toMatch(/Funktionshandle|Objekt/);
  });

  it('Rundreise über die Workspace-Datei (Base64 für lange Reihen)', async () => {
    const f = await load(), text = writeWorkspace(f), back = parseWorkspace(text);
    expect(text).toContain('"f64"');
    const big = back.vars.find(v => v.name === 'big') as unknown as { value: { f64: string } };
    expect(fromF64(big.value.f64)[5000]).toBeCloseTo(Math.sin(5), 14);
    const nanv = back.vars.find(v => v.name === 'nanv') as unknown as { value: unknown[] };
    expect(nanv.value).toEqual(['NaN', 'Infinity', '-Infinity', 0]);
    expect(sizeOf(back.vars.find(v => v.name === 'M')!)).toBe('2×3');
    expect(sizeOf(big as unknown as WsVar)).toBe('1×10001');
  });
});

describe('Grenzen', () => {
  it('iddata (MCOS-Objekt) wird übersprungen, die Zahlen daneben kommen', async () => {
    const f = await readMat(file('objekt-v7.mat'), 'objekt-v7.mat');
    expect(f.vars.map(v => v.name).sort()).toEqual(['u2', 'y2']);
    expect(f.skipped).toEqual([expect.objectContaining({ name: 'dat', reason: expect.stringMatching(/MATLAB-Objekt/) })]);
  });

  it('v7.3 (HDF5) mit klarer Meldung', async () => {
    expect(matVersion(file('hdf5-v73.mat'))).toBe('v7.3');
    await expect(readMat(file('hdf5-v73.mat'), 'hdf5-v73.mat')).rejects.toThrow(/v7\.3.*-v7/);
  });

  it('keine MAT-Datei', async () => {
    await expect(readMat(new TextEncoder().encode('a,b\n1,2\n'.repeat(20)), 'x.mat')).rejects.toThrow(/keine MAT-Datei/);
  });
});

describe('Workspace-Datei: Vorschau und Erkennung', () => {
  it('Vorschau wie im Dialog beim Laden', () => {
    expect(previewOf({ type: 'Matrix', value: { rows: 2, cols: 2, v: [1, 2, 3, 4] } })).toBe('[1 2; 3 4]');
    expect(previewOf({ type: 'Matrix', value: { rows: 10, cols: 10, v: new Array(100).fill(0) } })).toBe('10×10');
    expect(previewOf({ type: 'double[]', value: [1, 2, 3, 4, 5, 6, 7] })).toBe('[1 2 3 4 5 6 …]');
    expect(previewOf({ type: 'Complex', re: 1, im: -2 })).toBe('1 − 2i');
    expect(sizeOf({ type: 'Struct', fields: [{ name: 'a', type: 'double', value: 1 }] })).toBe('1 Feld');
  });
  it('Skripte mit Save und Load bekommen die Projektdateien', () => {
    for (const s of ['Load("dryer.mat");', 'Save("versuch", "u");', 'load dryer', 'save versuch u y']) expect(readsFiles(s), s).toBe(true);
    expect(readsFiles('var x = 1; // nichts laden')).toBe(false);
  });
});
