import { describe, expect, it } from 'vitest';
import { fixed, Readout } from '../src/osc/readout';

const plain = (s: string) => s.replace(/\u2007/g, '_');
describe('Messwerte ruhig anzeigen', () => {
  it('Einheit wechselt mit Hysterese', () => {
    const r = new Readout(), f = (v: number) => plain(r.show('f', v, 'Hz', { digits: 3 }));
    expect([999.98, 1000.02, 999.98, 801, 799, 999.9, 1000, 999.9996e3, 999e3, 0.79e6].map(f)).toEqual(
      ['999,980 Hz', '__1,000 kHz', '__1,000 kHz', '__0,801 kHz', '799,000 Hz', '999,900 Hz', '__1,000 kHz', '__1,000 MHz', '__0,999 MHz', '790,000 kHz']);
  });
  it('jede Anzeige hat ihre eigene Einheit; Null behält sie; Volt nicht unter mV', () => {
    const r = new Readout(), v = (key: string, x: number) => plain(r.show(key, x, 'V', { signed: true }));
    expect(v('a', 1.27)).toBe('___1,27 V'); expect(v('a', 0.9)).toBe('___0,90 V'); expect(v('b', 0.9)).toBe('_900,00 mV');
    expect(v('a', 0)).toBe('___0,00 V'); expect(v('a', -0.0952)).toBe('_−95,20 mV'); expect(v('a', 1e-6)).toBe('___0,00 mV'); expect(v('a', -1e-6)).toBe('___0,00 mV');
  });
  it('Komma immer an derselben Stelle', () => {
    const r = new Readout();
    for (let e = -9; e < 7; e += 0.01) for (const s of [1, -1]) { const t = r.show('t', s * 10 ** e, 's', { digits: 3, signed: true }); expect([t.indexOf(','), t.indexOf(' ')]).toEqual([4, 8]); }
    expect(plain(fixed(50, 1))).toBe('_50,0'); expect(plain(fixed(-0.91, 1, 3, true))).toBe('__−0,9');
  });
});
