import { describe, expect, it } from 'vitest';
import { openInputText, openInputs } from '../src/engine/checks';

const b = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 0, params });
describe('offene Eingänge', () => {
  it('meldet die vergessene Rückführung, aber keine freien Scope-Eingänge', () => {
    const d = { blocks: [b('w', 'Step'), b('e', 'Sum'), b('r', 'PID'), b('g', 'PT1'), b('s', 'Scope', { Eingaenge: 4 })],
      lines: [{ from: { block: 'w', port: 0 }, to: { block: 'e', port: 0 } }, { from: { block: 'e', port: 0 }, to: { block: 'r', port: 0 } },
        { from: { block: 'r', port: 0 }, to: { block: 'g', port: 0 } }, { from: { block: 'g', port: 0 }, to: { block: 's', port: 0 } }] };
    expect(openInputs(d)).toEqual([{ block: 'e', port: 1 }]);
    expect(openInputText(openInputs(d)[0])).toBe('e: Eingang 2 ist nicht verbunden und rechnet mit 0');
    d.lines.push({ from: { block: 'g', port: 0 }, to: { block: 'e', port: 1 } });
    expect(openInputs(d)).toEqual([]);
  });
});
