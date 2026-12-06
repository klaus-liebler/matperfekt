// Standard-Stoppzeit für Modelle mit Hardware-Blöcken (30 s statt 10 s); erkannt auch in Submodellen.
import { describe, expect, it } from 'vitest';
import { DEFAULT_STOP, HW_STOP, hasIo } from '../src/engine/hw-defaults';

const blk = (id: string, type: string) => ({ id, type, x: 0, y: 0, params: {} });
describe('Stoppzeit mit Hardware-Blöcken', () => {
  it('erkennt Hardware-Blöcke, auch im Submodell', () => {
    expect([DEFAULT_STOP, HW_STOP]).toEqual([10, 30]);
    expect(hasIo({ blocks: [blk('a', 'Step'), blk('b', 'Scope')], lines: [] })).toBe(false);
    expect(hasIo({ blocks: [blk('a', 'PwmOut')], lines: [] })).toBe(true);
    expect(hasIo({ blocks: [{ ...blk('s', 'Submodel'), sub: { blocks: [blk('e', 'EncoderIn')], lines: [] } }], lines: [] })).toBe(true);
  });
});
