// Virtual Terminal (can/isobus-vt.ts, hw/diag/vt-pool.ts, ui/vt-draw.ts) an der virtuellen Feldspritze
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanHub } from '../src/hw/can-hub';
import { busPort } from '../src/hw/diag/port';
import { J1939Node, PGN, type J1939Message } from '../src/hw/diag/j1939';
import { caption, checkPool, controls, encodePool, enteredNumber, formatNumber, NO_OBJECT, parsePool, picturePixels, T, textOf, vtObject, vtText, type VtObject } from '../src/hw/diag/vt-pool';
import { ID, sprayerMasks } from '../src/can/isobus-virtual-mask';
import { VirtualSprayer } from '../src/can/isobus-virtual';
import { drawMask, type VtRegion } from '../src/ui/vt-draw';
import { CanSession } from '../src/can/session';
import { NEW_MEASUREMENT } from '../src/can/measurement';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);
async function done<T>(p: Promise<T>, ms = 20_000): Promise<T> {
  let open = true;
  const q = p.finally(() => { open = false; }); q.catch(() => {});
  for (let t = 0; open && t < ms; t += 10) await run(10);
  return q;
}
async function setup(sprayer = true) {
  const s = new CanSession(new CanHub(20000)), m = structuredClone(NEW_MEASUREMENT), logs: string[] = [];
  s.onLog = t => logs.push(t);
  if (sprayer) m.steuergeraete = [{ art: 'j1939', kanal: 'virtuell0' }];
  await s.apply(m, async () => ''); await s.startMeasurement();
  s.isobus.join(); await run(300);
  return { s, logs, net: s.isobus, dev: [...s.ecus.values()][0] as unknown as VirtualSprayer, bus: s.virtualBus() };
}
async function withVt() { const x = await setup(); await done(x.net.startVt()); await run(4000); return { ...x, vt: x.net.vt!, w: x.net.vt!.sets.get(0x80)! }; }

/** Gerät am Bus, das nur sendet und mitschreibt */
async function device(bus: Awaited<ReturnType<typeof setup>>['bus'], address = 0x90) {
  const n = new J1939Node(busPort(bus), { name: { identity: address, function: 128, deviceClass: 6, industryGroup: 2 }, address }), got: J1939Message[] = [];
  n.onMessage = m => { if (m.pgn === PGN.vtToEcu && m.dest === address) got.push(m); };
  n.start(); await run(300);
  const tell = async (...b: number[]) => { while (b.length < 8) b.push(0xff); got.length = 0; await done(n.send(PGN.ecuToVt, b, 0x26)); await run(20); return got.map(m => [...m.data]); };
  return { n, got, tell };
}
const ws = (mask = 1) => vtObject(0, T.workingSet, { bg: 1, selectable: 1, activeMask: mask });
const mask = (children: VtObject['children'] = [], id = 1) => vtObject(id, T.dataMask, { bg: 1, softKeys: NO_OBJECT }, { children });

describe('Maskensatz', () => {
  it('liest und schreibt die Masken der Spritze ohne Verlust, ohne Verweise ins Leere', () => {
    const d = sprayerMasks(6), p = parsePool(d);
    expect(encodePool(p.values())).toEqual(d);
    expect(checkPool(p)).toEqual([]);
    expect(controls(p, ID.overview).map(o => o.type)).toEqual([T.inputNumber, ...Array(4).fill(T.key)]);
    expect(controls(p, ID.sections).filter(o => o.type === T.button).map(o => caption(p, o))).toEqual(['1', '2', '3', '4', '5', '6']);
  });
  it('liest ein Objekt nach Bytes: Ausgabezahl mit Makro, auch mit langer Makronummer', () => {
    const bytes = [5, 0, 12, 100, 0, 20, 0, 1, 7, 0, 1, 0xff, 0xff, 10, 0, 0, 0, 0xf6, 0xff, 0xff, 0xff, 0, 0, 0, 0x3f, 2, 0, 2, 3, 16, 9, 255, 0x34, 3, 0x12];
    const o = parsePool(Uint8Array.from(bytes)).get(5)!;
    expect(o.f).toMatchObject({ width: 100, height: 20, bg: 1, font: 7, variable: NO_OBJECT, value: 10, offset: -10, scale: 0.5, decimals: 2, justify: 2 });
    expect(o.macros).toEqual([{ event: 16, macro: 9 }, { event: 3, macro: 0x1234 }]);
    expect([...encodePool([o])]).toEqual(bytes);
  });
  it('meldet Fehler mit Verursacher', () => {
    const err = (objects: VtObject[]) => { try { checkPool(parsePool(encodePool(objects))); return undefined; } catch (e) { return e as Error & { object: number; parent: number }; } };
    expect(err([ws(), mask([{ id: 77, x: 0, y: 0 }])])).toMatchObject({ object: 77, parent: 1 });
    expect(err([mask()])!.message).toContain('ohne Working Set');
    expect(err([ws(9)])!.message).toContain('aktive Maske 9 fehlt');
    const box = (id: number, child: number) => vtObject(id, T.container, { width: 9, height: 9, hidden: 0 }, { children: [{ id: child, x: 0, y: 0 }] });
    expect(err([ws(), mask([{ id: 2, x: 0, y: 0 }]), box(2, 3), box(3, 2)])!.message).toContain('enthält sich selbst');
    expect(checkPool(parsePool(encodePool([ws(), mask(), mask([{ id: 77, x: 0, y: 0 }], 5)])))).toEqual(['Objekt 5 verweist auf das fehlende Objekt 77']);
    expect(() => parsePool(encodePool([ws()]).subarray(0, 7))).toThrow('endet mitten in Objekt 0');
    expect(() => parsePool(Uint8Array.of(1, 0, 44, 0))).toThrow('Art 44');
  });
  it('Zahlen, Texte, Bilder', () => {
    const n = vtObject(1, T.inputNumber, { offset: -100, scale: 0.1, decimals: 1, options: 0, format: 0, min: 0, max: 1000 });
    expect([formatNumber(n, 250), formatNumber(n, 0), enteredNumber(n, 15)]).toEqual(['15,0', '-10,0', 250]);
    expect(() => enteredNumber(n, 90.1)).toThrow('Erlaubt sind -10,0 bis 90,0');
    expect(formatNumber({ ...n, f: { ...n.f, options: 4 } }, 100)).toBe('');
    expect([vtText(Uint8Array.of(0x42, 0xe4, 0)), vtText(Uint8Array.of(0xa4), 1), vtText(Uint8Array.of(0xff, 0xfe, 0x20, 0x26))]).toEqual(['Bä', '€', '☠']);
    const pic = (format: number, options: number, actualWidth: number, bytes: number[]) => [...picturePixels(vtObject(1, T.picture, { format, options, actualWidth, actualHeight: 2 }, { bytes: Uint8Array.from(bytes) }))];
    expect(pic(0, 0, 3, [0b10100000, 0b01000000])).toEqual([1, 0, 1, 0, 1, 0]);
    expect(pic(1, 0, 3, [0x12, 0x30, 0x45, 0x60])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pic(2, 4, 3, [4, 9, 2, 7])).toEqual([9, 9, 9, 9, 7, 7]);
  });
});

describe('Virtual Terminal an der virtuellen Feldspritze', () => {
  it('Gerät lädt seine Masken, Werte laufen mit', async () => {
    const { net, vt, w, dev, logs } = await withVt();
    expect([w.state, vt.active, dev.vtReady, w.warnings]).toEqual(['aktiv', 0x80, true, []]);
    expect(logs.join()).toMatch(/Masken von 80h geladen/);
    // Das eigene Terminal steht neben dem Task Controller in der Teilnehmerliste
    expect(net.members.get(0x26)).toMatchObject({ self: true, name: { function: 29 } });
    expect(net.members.get(0xf7)!.self).toBe(true);
    const text = () => caption(w.objects, w.objects.get(vt.maskOf(w))!);
    expect(text()).toContain('Sollmenge 200,0 l/ha Istmenge 200,0 l/ha');
    expect(text()).toContain('Hauptschalter an Teilbreiten Hand 1800 Liter');
    dev.values.set('2|72', 1_500_000); await run(1200);
    expect(text()).toContain('1500 Liter');
  });
  it('Tasten, Knöpfe, Eingaben: Meldungen und Wirkung', async () => {
    const { vt, w, dev } = await withVt();
    await done(vt.click(0x80, ID.keyMore)); await run(50);
    expect(dev.heard.slice(-2)).toEqual([[0, 1, 0x89, 0x13, 0xe8, 3, 2, 255], [0, 0, 0x89, 0x13, 0xe8, 3, 2, 255]]);
    expect(dev.values.get('1|1')).toBe(2_100_000);
    expect(w.objects.get(ID.rate)!.f.value).toBe(2_100_000);
    const rate = controls(w.objects, ID.overview).find(o => o.type === T.inputNumber)!;
    await done(vt.enterNumber(0x80, rate.id, enteredNumber(rate, 150)));
    expect(dev.values.get('1|1')).toBe(1_500_000);
    await expect(vt.enterNumber(0x80, rate.id, 6_000_000)).rejects.toThrow('liegt nicht in');
    // Gehaltene Taste meldet sich alle 200 ms
    await done(vt.press(0x80, ID.keySections));
    expect(vt.maskOf(w)).toBe(ID.sections);
    // Mit dem Wechsel der Maske endet der Druck
    expect(dev.heard.slice(-2).map(h => h.slice(0, 2))).toEqual([[0, 1], [0, 3]]);
    await expect(vt.press(0x80, ID.keyMore)).rejects.toThrow('nicht zu bedienen');
    await done(vt.press(0x80, ID.button + 2)); await run(450); await done(vt.release(0x80, ID.button + 2));
    expect(dev.heard.slice(-4).map(h => h.slice(0, 2))).toEqual([[1, 1], [1, 2], [1, 2], [1, 0]]);
    expect(dev.wanted).toEqual([true, true, false, true, true, true]);
    const field = controls(w.objects, ID.sections).find(o => o.type === T.inputString)!, list = controls(w.objects, ID.sections).find(o => o.type === T.inputList)!, beep = controls(w.objects, ID.sections).find(o => o.type === T.inputBoolean)!;
    await done(vt.enterText(0x80, field.id, 'Große Wiese')); await done(vt.enterNumber(0x80, list.id, 2)); await done(vt.enterNumber(0x80, beep.id, 0));
    expect([dev.field, dev.nozzle, dev.beep, textOf(w.objects, field).trim()]).toEqual(['Große Wiese', 2, 0, 'Große Wiese']);
    await expect(vt.enterText(0x80, field.id, 'x'.repeat(17))).rejects.toThrow('Höchstens 16');
    await expect(vt.enterNumber(0x80, list.id, 3)).rejects.toThrow('liegt nicht in 0 … 2');
    await done(vt.click(0x80, ID.keyBack)); expect(vt.maskOf(w)).toBe(ID.overview);
  });
  it('Alarm kommt nach vorn, Makro läuft, Quittieren führt zurück', async () => {
    const { vt, w, dev, logs } = await withVt();
    dev.values.set('2|72', 100_000); await run(1200);
    expect(vt.maskOf(w)).toBe(ID.alarm);
    expect(logs.join()).toContain('meldet einen Alarm');
    const macro = w.objects.get(200)!.commands[0];
    expect(w.objects.get(macro[1] | macro[2] << 8)!.f.size).toBe(5);
    await done(vt.click(0x80, ID.keyAck)); await run(1200);
    expect(vt.maskOf(w)).toBe(ID.overview);
  });
  it('beim zweiten Mal kommen die Masken aus dem Speicher; ohne Gerät wird das Terminal leer', async () => {
    const { net, dev, s } = await withVt();
    const uploads = () => Array.from({ length: s.hub.ring.size }, (_, i) => s.hub.ring.get(i)).filter(f => (f.id >>> 16 & 255) === 0xec && (f.id & 255) === 0x80).length;
    net.stopVt(); await run(4500);
    expect([dev.vt, net.members.has(0x26)]).toEqual([undefined, false]);
    const before = uploads();
    await done(net.startVt()); await run(4000);
    expect(net.vt!.sets.get(0x80)!.state).toBe('aktiv');
    expect(uploads() - before).toBeLessThan(40);
    dev.stop(); await run(5000);
    expect([net.vt!.active, net.vt!.sets.get(0x80)!.state]).toEqual([-1, 'abgemeldet']);
  });
  it('nur ein Terminal am Bus: horcht vorher, weicht später', async () => {
    const { net, bus, logs } = await setup(false), other = new J1939Node(busPort(bus), { name: { identity: 9, function: 29, industryGroup: 2 }, address: 0x27 });
    const status = () => other.send(PGN.vtToEcu, [0xfe, 255, 255, 255, 255, 255, 0, 255], 255, 3);
    other.start(); await run(2000); await status();
    const q = expect(net.startVt()).rejects.toThrow('schon ein Virtual Terminal (27h)');
    await run(1500); await status(); await run(3000); await q;
    expect(net.vt).toBeUndefined();
    await run(4000); await done(net.startVt()); await run(500);
    expect(net.vt!.node.state).toBe('aktiv');
    await status();
    expect(net.vt).toBeUndefined();
    expect(logs.join()).toContain('das eigene ist aus');
    other.stop();
  });
  it('Task Controller und Terminal zugleich; beides endet mit der Teilnahme', async () => {
    const { net, dev, vt } = await withVt();
    await done(net.startTc()); await run(1500);
    expect(net.booms(0x80)[0].sections).toHaveLength(6);
    await done(net.writeValue(net.prepareValue(0x80, 1, 160, 1))); await done(net.writeSections(net.prepareSections(0x80, 1, [1], false)));
    const w = vt.sets.get(0x80)!;
    expect(caption(w.objects, w.objects.get(ID.overview)!)).toContain('Automatik');
    // Wer am Terminal schaltet, nimmt das Gestänge aus der Automatik
    await done(vt.click(0x80, ID.keySections)); await done(vt.click(0x80, ID.button)); await run(1500);
    expect([dev.auto, net.booms(0x80)[0].auto, dev.wanted[0]]).toEqual([false, false, true]);
    net.leave(); await run(100);
    expect([net.vt, net.tcOn, vt.node.state]).toEqual([undefined, false, 'aus']);
  });
});

describe('Virtual Terminal: Befehle und Antworten', () => {
  const pool = encodePool([ws(), mask([{ id: 2, x: 10, y: 20 }, { id: 3, x: 0, y: 0 }]), vtObject(2, T.container, { width: 50, height: 50, hidden: 0 }), vtObject(3, T.outputString, { width: 80, height: 16, bg: 1, font: 4, options: 0, variable: NO_OBJECT, justify: 0 }, { bytes: Uint8Array.of(65, 66, 67, 68) }),
    vtObject(4, T.font, { colour: 0, size: 2, type: 0, style: 0 }), vtObject(5, T.numberVariable, { value: 1 }), mask([], 6)]);
  async function loaded(data = pool) {
    const x = await setup(false);
    await done(x.net.startVt()); await run(1200);
    const d = await device(x.bus);
    await d.tell(0xff, 1, 3); await d.tell(0x11, ...data);
    const end = await d.tell(0x12);
    return { ...x, ...d, end, w: x.net.vt!.sets.get(0x90)! };
  }
  it('Auskünfte', async () => {
    const { tell } = await loaded();
    expect(await tell(0xc0, 255, 0, 0x10, 0, 0)).toEqual([[0xc0, 3, 0, 255, 255, 255, 255, 255]]);
    expect((await tell(0xc0, 255, 0, 0, 0x20, 0))[0][2]).toBe(1);
    expect(await tell(0xc2)).toEqual([[0xc2, 0, 255, 255, 60, 60, 64, 12]]);
    expect(await tell(0xc7)).toEqual([[0xc7, 255, 2, 3, 0xe0, 1, 0xe0, 1]]);
    expect(await tell(0x60)).toEqual([[0xfd, 0x60, 255, 255, 255, 255, 255, 255]]);
  });
  it('ändern mit Bestätigung, Fehler mit Grund', async () => {
    const { tell, w, end } = await loaded();
    expect(end).toEqual([[0x12, 0, 255, 255, 255, 255, 0, 255]]);
    expect(await tell(0xa0, 2, 0, 0)).toEqual([[0xa0, 2, 0, 0, 0, 255, 255, 255]]);
    expect(w.objects.get(2)!.f.hidden).toBe(1);
    expect((await tell(0xa0, 3, 0, 0))[0][4]).toBe(2);
    expect(await tell(0xa8, 5, 0, 255, 0x78, 0x56, 0x34, 0x12)).toEqual([[0xa8, 5, 0, 0, 0x78, 0x56, 0x34, 0x12]]);
    expect(w.objects.get(5)!.f.value).toBe(0x12345678);
    expect(await tell(0xb3, 3, 0, 2, 0, 90, 90)).toEqual([[0xb3, 255, 255, 3, 0, 0, 255, 255]]);
    expect(textOf(w.objects, w.objects.get(3)!)).toBe('ZZ  ');
    expect((await tell(0xb3, 3, 0, 5, 0, 1, 2, 3, 4, 5))[0][5]).toBe(4);
    expect(await tell(0xb4, 1, 0, 2, 0, 0xf6, 0xff, 5, 0)).toEqual([[0xb4, 1, 0, 2, 0, 0, 255, 255]]);
    expect(w.objects.get(1)!.children[0]).toEqual({ id: 2, x: -10, y: 5 });
    await tell(0xa5, 1, 0, 2, 0, 130, 127); expect(w.objects.get(1)!.children[0].x).toBe(-7);
    expect((await tell(0xb4, 1, 0, 99, 0, 0, 0, 0, 0))[0][5]).toBe(2);
    expect(await tell(0xaf, 4, 0, 2, 6, 0, 0, 0)).toEqual([[0xaf, 4, 0, 2, 0, 255, 255, 255]]);
    expect(w.objects.get(4)!.f.size).toBe(6);
    expect((await tell(0xaf, 4, 0, 9, 0, 0, 0, 0))[0][4]).toBe(2);
    expect(await tell(0xb9, 4, 0, 2)).toEqual([[0xb9, 4, 0, 2, 6, 0, 0, 0]]);
    expect(await tell(0xad, 0, 0, 6, 0)).toEqual([[0xad, 6, 0, 0, 255, 255, 255, 255]]);
    expect(await tell(0xad, 0, 0, 2, 0)).toEqual([[0xad, 2, 0, 2, 255, 255, 255, 255]]);
    expect(w.objects.get(0)!.f.activeMask).toBe(6);
  });
  it('nachgeladene Objekte ersetzen einzelne; ein kaputter Nachtrag lässt den Stand, ein kaputter Satz wird abgelehnt', async () => {
    const { tell, net } = await loaded(), vt = net.vt!;
    await tell(0x11, ...encodePool([vtObject(5, T.numberVariable, { value: 42 })]));
    expect((await tell(0x12))[0][1]).toBe(0);
    expect([vt.sets.get(0x90)!.objects.get(5)!.f.value, vt.sets.get(0x90)!.objects.size]).toEqual([42, 7]);
    await tell(0x11, ...encodePool([mask([{ id: 500, x: 0, y: 0 }])]));
    expect(await tell(0x12)).toEqual([[0x12, 1, 1, 0, 0xf4, 1, 2, 255]]);
    expect(vt.sets.get(0x90)!.state).toBe('aktiv');
    expect(vt.sets.get(0x90)!.objects.get(1)!.children).toHaveLength(2);
    await tell(0xb2); expect(vt.sets.has(0x90)).toBe(false);
    await tell(0xff, 1, 3); await tell(0x11, 1, 0, 44, 0, 0, 0, 0);
    expect((await tell(0x12))[0]).toEqual([0x12, 1, 255, 255, 1, 0, 1, 255]);
    expect(vt.sets.get(0x90)!.state).toBe('meldet sich');
  });
});

describe('Virtual Terminal: Zeichnung', () => {
  it('zeichnet jede Maske und nennt die bedienbaren Flächen', () => {
    const pool = parsePool(sprayerMasks(6)), texts: string[] = [], calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k] : k === 'measureText' ? (s: string) => ({ width: s.length * 7 }) : (...a: unknown[]) => { calls.push(k); if (k === 'fillText') texts.push(String(a[0])); return undefined; },
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const image = () => ({}) as CanvasImageSource;
    const draw = (m: number) => { texts.length = 0; return drawMask(ctx, pool, m, 480, 60, { image }); };
    const over = draw(ID.overview), inside = (r: VtRegion) => r.x >= 0 && r.y >= 0 && r.y + r.height <= 480 && r.x + r.width <= 480 + 68;
    expect(over.map(r => r.type)).toEqual([T.inputNumber, T.key, T.key, T.key, T.key]);
    // Die freie Stelle zwischen den Tasten bleibt frei
    expect(over.filter(r => r.type === T.key).map(r => r.y)).toEqual([0, 68, 136, 272]);
    expect(texts).toEqual(expect.arrayContaining(['Feldspritze 24 m (virtuell)', 'Sollmenge', 'aus', 'Hand']));
    expect(calls).toContain('drawImage');
    const parts = draw(ID.sections);
    expect(parts.filter(r => r.type === T.button).map(r => [r.x, r.width])).toEqual([0, 1, 2, 3, 4, 5].map(i => [12 + 76 * i, 68]));
    expect([...over, ...parts].every(inside)).toBe(true);
    expect(texts.join()).not.toContain('Hauptschalter ist aus');
    pool.get(ID.hint)!.f.hidden = 0;
    draw(ID.sections); expect(texts.join(' ')).toContain('Hauptschalter ist aus');
    pool.get(ID.button)!.f.options |= 16;
    expect(draw(ID.sections).some(r => r.id === ID.button)).toBe(false);
    draw(ID.alarm); expect(texts).toContain('Behälter fast leer');
    expect(calls.filter(c => c === 'save').length).toBe(calls.filter(c => c === 'restore').length);
  });
});
