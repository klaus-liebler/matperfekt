import { describe, expect, it } from 'vitest';
import { sectionAt, sectionText, sectionsOf } from '../src/script/sections';

describe('Code-Abschnitte', () => {
  const lines = ['var a = 1;', '//%% Zwei', 'var b = 2;', '', '  // %% Drei', 'Print(a + b);'];
  it('trennt an //%%', () => {
    expect(sectionsOf(lines)).toEqual([{ start: 1, end: 1 }, { start: 2, end: 4 }, { start: 5, end: 6 }]);
    expect(sectionsOf(['//%% Eins', 'x'])).toEqual([{ start: 1, end: 2 }]);
    expect(sectionsOf([''])).toEqual([{ start: 1, end: 1 }]);
  });
  it('behält die Zeilennummern', () => {
    const s = sectionAt(sectionsOf(lines), 6);
    expect(sectionText(lines, s).split('\n')[5]).toBe('Print(a + b);');
    expect(sectionText(lines, s)).not.toContain('var');
  });
});
