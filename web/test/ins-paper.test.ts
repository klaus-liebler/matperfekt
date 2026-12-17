// Workspace ▸ „Ins Paper…“ (paper/ins-paper.ts): welche Arten, Makroname, Befehl fürs Command Window
import { describe, expect, it } from 'vitest';
import { insCommand, insKinds, insProblem, macroName } from '../src/paper/ins-paper';

describe('Ins Paper', () => {
  it('Arten je Typ, Naheliegendes zuerst', () => {
    expect(insKinds({ type: 'double' })).toEqual(['number']);
    expect(insKinds({ type: 'Matrix' })).toEqual(['table', 'formula']);
    expect(insKinds({ type: 'Tf' })).toEqual(['formula']);
    expect(insKinds({ type: 'DataTable' })).toEqual(['table']);
    expect(insKinds({ type: 'double[]' })).toEqual(['formula', 'table']);
    expect(insKinds({ type: 'string' })).toEqual([]);
  });
  it('Makroname nur aus Buchstaben', () => {
    expect(macroName('K_p')).toBe('Kp');
    expect(macroName('T2')).toBe('Tzwei');
    expect(macroName('_1')).toBe('eins');
    expect(insProblem({ kind: 'number', name: 'K1' })).toMatch(/Buchstaben/);
    expect(insProblem({ kind: 'number', name: 'Kp' })).toBeNull();
    expect(insProblem({ kind: 'table', name: 'pole:1' })).toBeNull();
  });
  it('Befehl und Text fürs Paper', () => {
    expect(insCommand('kp', { kind: 'number', name: 'Kp' })).toEqual({ command: 'Paper.Value("Kp", kp);', tex: '\\Kp{}' });
    expect(insCommand('tn', { kind: 'number', name: 'Tn', unit: 's' }).command).toBe('Paper.Value("Tn", tn, null, "s");');
    expect(insCommand('tn', { kind: 'number', name: 'Tn', format: '%.1f', unit: 's' }).command).toBe('Paper.Value("Tn", tn, "%.1f", "s");');
    expect(insCommand('G', { kind: 'formula', name: 'Gs' })).toEqual({ command: 'Paper.Value("Gs", Latex(G));', tex: '$\\Gs$' });
    expect(insCommand('M', { kind: 'table', name: 'pole', caption: 'Pole "neu"' })).toEqual({ command: 'Paper.Table("pole", M, caption: "Pole \\"neu\\"");', tex: '\\input{tabellen/pole}' });
  });
});
