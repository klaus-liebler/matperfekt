// CAN-Hub (hw/can-hub.ts): Kanäle, Ringpuffer, Filter, virtueller Bus, Sendesperren und die alte Schnittstelle
// (canAdapter/setCanAdapter/onCanFrame) für den ersten Kanal. Ohne .NET-Laufzeit.
import { afterEach, describe, expect, it } from 'vitest';
import { canAdapter, CanHub, CanRing, hub, matches, onCanFrame, setCanAdapter, VirtualCanAdapter, VirtualCanBus } from '../src/hw/can-hub';
import { frameText, type CanFrame } from '../src/hw/can';

const bytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16));

describe('Ringpuffer', () => {
  it('hält die neuesten Botschaften mit allen Merkern', () => {
    const r = new CanRing(3);
    for (let i = 0; i < 5; i++) r.push({ t: i, id: 0x100 + i, ext: i === 4, data: bytes('0102'), ch: i % 2 ? 'can1' : 'can0', tx: i === 3, fd: i === 4, brs: i === 4 });
    expect(r.size).toBe(3);
    expect(r.total).toBe(5);
    const a = r.toArray();
    expect(a.map(f => f.id)).toEqual([0x102, 0x103, 0x104]);
    expect(a.map(f => f.ch)).toEqual(['can0', 'can1', 'can0']);
    expect(a[1].tx).toBe(true);
    expect(a[2]).toMatchObject({ ext: true, fd: true, brs: true });
    expect([...a[0].data]).toEqual([1, 2]);
    expect(() => r.get(3)).toThrow();
    r.clear();
    expect(r.size).toBe(0);
  });
  it('CAN FD bis 64 Byte', () => {
    const r = new CanRing(2);
    r.push({ t: 0, id: 1, ext: false, data: new Uint8Array(64).fill(7), fd: true });
    expect(r.get(0).data.length).toBe(64);
  });
});

describe('Filter', () => {
  const f: CanFrame = { t: 0, id: 0x18DAF110, ext: true, data: new Uint8Array(), ch: 'can1' };
  it('Kennung, Maske, Kanal, 29 Bit, Echo', () => {
    expect(matches(f)).toBe(true);
    expect(matches(f, { ch: 'can0' })).toBe(false);
    expect(matches(f, { id: 0x18DAF110 })).toBe(true);
    expect(matches(f, { id: 0x18DAF100, mask: 0x1FFFFF00 })).toBe(true);
    expect(matches(f, { id: 0x18DAF100 })).toBe(false);
    expect(matches(f, { ext: false })).toBe(false);
    expect(matches({ ...f, tx: true }, { tx: false })).toBe(false);
  });
});

describe('Hub mit virtuellen Kanälen', () => {
  it('zwei Adapter am selben virtuellen Bus: jeder hört den anderen, der Absender sein Echo', async () => {
    let now = 0;
    const h = new CanHub(100), bus = new VirtualCanBus(() => now);
    h.add('virtuell0', new VirtualCanAdapter(bus));
    h.add('virtuell1', new VirtualCanAdapter(bus));
    const seen: CanFrame[] = [];
    h.subscribe(f => seen.push(f));
    now = 1500;
    await h.send({ id: 0x123, ext: false, data: bytes('DEAD'), ch: 'virtuell1' });
    expect(seen.map(f => `${f.ch} ${f.tx ? 'TX' : 'RX'} ${frameText(f)} ${f.t}`)).toEqual(['virtuell0 RX 123#DEAD 1.5', 'virtuell1 TX 123#DEAD 1.5']);
    expect(h.ring.size).toBe(2);
    // ohne Kanal: der erste
    await h.send({ id: 0x7, ext: false, data: new Uint8Array() });
    expect(seen.at(-1)).toMatchObject({ ch: 'virtuell1', id: 7 });
    expect(seen.at(-1)!.tx).toBeUndefined();
    expect(seen.at(-2)).toMatchObject({ ch: 'virtuell0', tx: true });
  });
  it('Abonnenten mit Filter', async () => {
    const h = new CanHub(10);
    h.add('virtuell0', new VirtualCanAdapter());
    const seen: number[] = [];
    const off = h.subscribe(f => seen.push(f.id), { id: 0x100, mask: 0x700 });
    for (const id of [0x100, 0x1FF, 0x200]) await h.send({ id, ext: false, data: new Uint8Array() });
    off();
    await h.send({ id: 0x101, ext: false, data: new Uint8Array() });
    expect(seen).toEqual([0x100, 0x1FF]);
  });
  it('nur mithören und Senden gesperrt', async () => {
    const h = new CanHub(10), a = new VirtualCanAdapter();
    h.add('virtuell0', a);
    await h.start('virtuell0', { listenOnly: true, bitrate: 250000 });
    expect(a.listenOnly).toBe(true);
    await expect(h.send({ id: 1, ext: false, data: new Uint8Array() })).rejects.toThrow(/hört nur mit/);
    await h.start('virtuell0', { listenOnly: false, txLocked: true });
    await expect(h.send({ id: 1, ext: false, data: new Uint8Array() })).rejects.toThrow(/Senden gesperrt/);
    await expect(h.send({ id: 1, ext: false, data: new Uint8Array(), ch: 'can9' })).rejects.toThrow(/Kein CAN-Kanal „can9“/);
    await a.close();
    await h.start('virtuell0', { txLocked: false });
    await expect(h.send({ id: 1, ext: false, data: new Uint8Array() })).rejects.toThrow(/nicht verbunden/);
  });
  it('Namen, Ersetzen und Entfernen', () => {
    const h = new CanHub(10), a = new VirtualCanAdapter(), b = new VirtualCanAdapter();
    expect(h.freeName()).toBe('can0');
    h.add('can0', a);
    expect(h.freeName()).toBe('can1');
    expect(() => h.add('0 kaputt', a)).toThrow(/Ungültiger Kanalname/);
    h.add('can1', b);
    h.add('can0', b);                       // ersetzt can0, bleibt an erster Stelle
    expect(h.channels.map(c => c.name)).toEqual(['can0', 'can1']);
    expect(a.onFrame).toBeUndefined();
    h.remove('can0');
    expect(h.channel()?.name).toBe('can1');
  });
});

describe('Alte Schnittstelle: erster Kanal', () => {
  afterEach(() => hub.reset());
  it('setCanAdapter legt can0 an, onCanFrame hört nur den ersten Kanal', async () => {
    const a = new VirtualCanAdapter(), other = new VirtualCanAdapter();
    setCanAdapter(a);
    hub.add('can1', other);
    expect(hub.channels.map(c => c.name)).toEqual(['can0', 'can1']);
    expect(canAdapter()).toBe(a);
    const seen: string[] = [];
    const off = onCanFrame(f => seen.push(f.ch!));
    await hub.send({ id: 1, ext: false, data: new Uint8Array(), ch: 'can1' });
    await hub.send({ id: 1, ext: false, data: new Uint8Array() });
    expect(seen).toEqual(['can0']);
    // neuer Adapter ersetzt den ersten Kanal an seiner Stelle
    const c = new VirtualCanAdapter();
    setCanAdapter(c);
    expect(hub.channels.map(x => x.adapter)).toEqual([c, other]);
    setCanAdapter(undefined);
    expect(canAdapter()).toBe(other);
    off();
  });
});
