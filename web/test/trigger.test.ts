// Trigger Start und Trigger Stop: Zuschneiden im Browser, Ende des Laufs im Kern, in Echtzeit und offline.
import { describe, expect, it } from 'vitest';
import { Realtime } from '../src/engine/realtime';
import { applyTriggers } from '../src/engine/trigger';
import type { BlockInstance, Line, Model } from '../src/engine/model';
import { simulate } from './core';

const blk = (id: string, type: string, params: BlockInstance['params'] = {}): BlockInstance => ({ id, type, x: 0, y: 0, params });
const ln = (a: string, b: string): Line => ({ from: { block: a, port: 0 }, to: { block: b, port: 0 } });
/** Puls ab 1 s für 2 s: Start bei der steigenden Flanke mit 0,5 s Vorlauf, Ende 1 s nach der fallenden */
const model = (stopTime = Infinity): Model => ({ stopTime, step: 0.01, blocks: [blk('p', 'Pulse', { Periode: 4, Breite_Prozent: 50, Verzoegerung: 1 }),
  blk('a', 'TriggerStart', { Flanke: 0, Vorlauf: 0.5 }), blk('e', 'TriggerStop', { Flanke: 1, Nachlauf: 1 }), blk('s', 'Scope', { Eingaenge: 1 })],
  lines: [ln('p', 'a'), ln('p', 'e'), ln('p', 's')] });

describe('Trigger', () => {
  it('offline: Stoppzeit inf endet mit Trigger Stop, zugeschnitten auf den Vorlauf', () => {
    const r = simulate(model());
    expect(r.t.at(-1)).toBeCloseTo(4, 6);
    const s = applyTriggers(model(), r);
    expect(s).toEqual({ armed: false, started: expect.closeTo(1, 6), stopped: expect.closeTo(4, 6) });
    expect(r.t[0]).toBeCloseTo(0.5, 6);
    expect(r.scopes.get('s')![0].length).toBe(r.t.length);
    expect(r.recorded.get('a')!.length).toBe(r.t.length);
  });

  it('ohne Flanke bleibt nur der Vorlauf am Ende', () => {
    const m = { ...model(0.8) }, r = simulate(m);
    expect(applyTriggers(m, r).armed).toBe(true);
    expect(r.t[0]).toBeCloseTo(0.3, 6);
    expect(r.t.at(-1)).toBeCloseTo(0.8, 6);
  });

  it('Echtzeit: wartet scharf, schneidet zu, endet mit Trigger Stop', async () => {
    let t = 0;
    const r = new Realtime(model(), undefined, () => t);
    t = 900; r.tick(); await r.settled;
    expect(r.trigger.armed).toBe(true);
    expect(r.status).toContain('wartet auf die Flanke');
    expect(r.result.t.at(-1)! - r.result.t[0]).toBeLessThanOrEqual(0.5 + 1e-9);
    for (t = 1000; t <= 6000 && !r.done; t += 100) { r.tick(); await r.settled; }
    expect(r.done).toBe(true);
    expect(r.result.t[0]).toBeCloseTo(0.5, 6);
    expect(r.result.t.at(-1)).toBeCloseTo(4, 6);
  });
});
