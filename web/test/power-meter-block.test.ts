// Block „USB-Leistungsmesser“ in Echtzeit: Messwerte vom (nachgebildeten) C2, Testwerte ohne ihn, Abbruch, wenn sie ausbleiben.
import { afterEach, describe, expect, it, vi } from 'vitest';
import './core';
import { Realtime } from '../src/engine/realtime';
import { deviceModel } from '../src/engine/device-model';
import { buildFrame } from '../src/hw/alientek-c2';
import { powerMeter } from '../src/hw/power-meter';
import type { BlockInstance, Model } from '../src/engine/model';

const B = (id: string, type: string, params: BlockInstance['params'] = {}) => ({ id, type, x: 0, y: 0, params });
const model: Model = { stopTime: 10, step: 0.01, blocks: [B('C2', 'PowerMeter', { Testspannung: 9, Teststrom: 2 }), ...[0, 1, 2].map(k => B(`w${k}`, 'ToWorkspace', { Variable: `w${k}` }))],
  lines: [0, 1, 2].map(k => ({ from: { block: 'C2', port: k }, to: { block: `w${k}`, port: 0 } })) };
const last = (r: Realtime) => [0, 1, 2].map(k => r.result.recorded.get(`w${k}`)!.at(-1));
/** 5 V, −0,5 A */
const packet = () => { const d = new Uint8Array(57); d.set([0x20, 0xa1, 0x07], 0); d.set([0xb0, 0x3c, 0xff], 12); return buildFrame(4, d); };

afterEach(() => { vi.restoreAllMocks(); powerMeter.reset(); powerMeter.last = undefined; });

describe('USB-Leistungsmesser im Modell', () => {
  it('ohne C2: Testwerte, und die Statuszeile sagt es', async () => {
    let t = 0;
    const r = new Realtime(model, undefined, () => t);
    t = 50; r.tick(); await r.settled;
    expect(last(r)).toEqual([9, 2, 18]);
    expect(r.status).toContain('USB-Leistungsmesser nicht verbunden (Testwerte)');
    r.stop();
  });
  it('mit C2, ohne Board: neueste Messwerte; bleiben sie aus, endet der Lauf', async () => {
    const conn = vi.spyOn(powerMeter, 'connected', 'get').mockReturnValue(true);
    powerMeter.packet(packet());
    let t = 0;
    const r = new Realtime(model, undefined, () => t);
    t = 50; r.tick(); await r.settled;
    expect(last(r)).toEqual([5, -0.5, -2.5]);
    expect(r.status).not.toContain('Testwerte');
    conn.mockReturnValue(false);
    expect(() => r.tick()).toThrow('keine Messwerte mehr');
    r.stop();
  });
  it('läuft nicht auf dem Gerät', () => { expect(() => deviceModel(model)).toThrow('läuft nicht auf dem Gerät'); });
});
