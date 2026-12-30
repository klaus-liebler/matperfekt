// Unterschiede übernehmen (project/compare-text.ts): von links, von rechts, beides; auch Lücken auf einer Seite.
import { describe, expect, it } from 'vitest';
import { takeChange, type LineChange } from '../src/project/compare-text';

const c = (os: number, oe: number, ms: number, me: number): LineChange => ({ originalStartLineNumber: os, originalEndLineNumber: oe, modifiedStartLineNumber: ms, modifiedEndLineNumber: me });

describe('takeChange', () => {
  const left = ['a', 'L1', 'L2', 'z'], right = ['a', 'R', 'z'], change = c(2, 3, 2, 2);
  it('von links: rechts steht die linke Fassung', () => expect(takeChange(left, right, change, 'left')).toEqual({ left, right: left, at: 1, n: 2 }));
  it('von rechts: links steht die rechte Fassung', () => expect(takeChange(left, right, change, 'right')).toEqual({ left: right, right, at: 1, n: 1 }));
  it('beides: auf beiden Seiten erst links, dann rechts', () => {
    const both = ['a', 'L1', 'L2', 'R', 'z'];
    expect(takeChange(left, right, change, 'both')).toEqual({ left: both, right: both, at: 1, n: 3 });
  });
  it('Zeilen nur links (rechts Lücke nach Zeile 1)', () => {
    expect(takeChange(['a', 'neu', 'z'], ['a', 'z'], c(2, 2, 1, 0), 'left').right).toEqual(['a', 'neu', 'z']);
    expect(takeChange(['a', 'neu', 'z'], ['a', 'z'], c(2, 2, 1, 0), 'right').left).toEqual(['a', 'z']);
  });
  it('Zeilen nur rechts am Anfang (links Lücke vor Zeile 1)', () => {
    expect(takeChange(['a'], ['neu', 'a'], c(0, 0, 1, 1), 'right').left).toEqual(['neu', 'a']);
    expect(takeChange(['a'], ['neu', 'a'], c(0, 0, 1, 1), 'left').right).toEqual(['a']);
  });
});
