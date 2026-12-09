import { describe, expect, it } from 'vitest';
import { wrapText } from '../src/ui/wrap-text';

// Jedes Zeichen 1 breit: Breiten lassen sich abzählen
const m = (t: string) => t.length;

describe('Beschriftungen umbrechen', () => {
  it('bricht an Leerzeichen und an \n', () => {
    expect(wrapText('Spannung 0 bis 10 V', 10, m)).toEqual(['Spannung 0', 'bis 10 V']);
    expect(wrapText('Ventil\nantrieb', 50, m)).toEqual(['Ventil', 'antrieb']);
  });
  it('trennt zu lange Wörter an weichen Trennstellen', () => {
    expect(wrapText('Frequenz\u00ADumrichter', 12, m)).toEqual(['Frequenz-', 'umrichter']);
    expect(wrapText('Frequenz\u00ADumrichter', 30, m)).toEqual(['Frequenzumrichter']);
  });
  it('trennt an _ und Binnenmajuskeln', () => {
    expect(wrapText('lin_Arbeitspunkt', 12, m)).toEqual(['lin_', 'Arbeitspunkt']);
    expect(wrapText('SollWertGeber', 9, m)).toEqual(['SollWert', 'Geber']);
  });
  it('trennt sonst nach Silben, ch und qu bleiben zusammen', () => {
    const lines = wrapText('Frequenzumrichter', 11, m);
    expect(lines.every(l => l.length <= 11)).toBe(true);
    expect(lines.join('').replaceAll('-', '')).toBe('Frequenzumrichter');
    expect(lines.some(l => /c-$|q-$/.test(l))).toBe(false);
  });
  it('langes Teilwort zwischen _ wird zusätzlich nach Silben getrennt (Blocknamen)', () => {
    expect(wrapText('Sehr_langer_Verstaerkungsname', 12, m)).toEqual(['Sehr_langer_', 'Verstaer-', 'kungsname']);
  });

  it('lässt ein untrennbares Wort stehen', () => {
    expect(wrapText('xyz', 2, m)).toEqual(['xyz']);
  });
});
