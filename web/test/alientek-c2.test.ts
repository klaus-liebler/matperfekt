// USB-Leistungsmesser ALIENTEK C2: Rahmen, Prüfsumme, Messpaket und Messung mit nachgebildetem Gerät.
// HW-TEST AUSSTEHEND: Die Pakete sind nach der Beschreibung auf techtest.org gebaut, nicht am echten Gerät mitgeschnitten.
import { describe, expect, it, vi } from 'vitest';
import { buildFrame, C2Device, C2_MEASURE_BYTES, C2_PACKET, hexText, infoFrame, infoTexts, parseFrame, parseMeasurement, startFrame } from '../src/hw/alientek-c2';
import { MAX_RAW, PowerMeter, powerKey } from '../src/hw/power-meter';

const bytes = (h: string) => Uint8Array.from(h.trim().split(/\s+/), x => parseInt(x, 16));
const le = (v: number, n: number) => Array.from({ length: n }, (_, k) => Math.floor((v < 0 ? v + 2 ** (8 * n) : v) / 256 ** k) & 0xff);
/** Messpaket: U, I in 10 µV bzw. 10 µA; mv: Datenbyte → Wert in mV */
function packet(u: number, i: number, mv: Record<number, number> = {}) {
  const d = new Uint8Array(C2_MEASURE_BYTES);
  d.set(le(u, 3), 0); d.set(le(i, 3), 12);
  for (const [at, v] of Object.entries(mv)) d.set(le(v, 2), +at);
  return buildFrame(0x04, d);
}

describe('Rahmen', () => {
  it('Befehle mit Prüfsumme wie dokumentiert, auf 63 Byte aufgefüllt', () => {
    const start = (b: Uint8Array, n: number) => hexText(b.subarray(0, n));
    expect(start(infoFrame(), 7)).toBe('EE 01 02 00 00 0F FF');
    expect(start(startFrame(), 7)).toBe('EE 04 02 01 00 0B FF');
    expect(start(buildFrame(0x06, [1, 0, 0, 0]), 9)).toBe('EE 06 04 01 00 00 00 07 FF');
    expect(start(buildFrame(0x0c, [1, 0]), 7)).toBe('EE 0C 02 01 00 03 FF');
    expect(infoFrame().length).toBe(63);
    expect(infoFrame().subarray(7).every(b => b === 0)).toBe(true);
    expect(() => buildFrame(1, new Uint8Array(59))).toThrow('höchstens 58');
  });
  it('zerlegt Rahmen und begründet, was nicht passt', () => {
    expect(parseFrame(startFrame())).toEqual({ cmd: 4, data: bytes('01 00') });
    // Summe geht schon ohne Prüfsumme auf: Prüfsumme 00
    const zero = buildFrame(0x10, [0, 0]);
    expect(zero[5]).toBe(0);
    expect(parseFrame(zero).cmd).toBe(0x10);
    const bad = startFrame(); bad[3] = 2;
    expect(() => parseFrame(bad)).toThrow('Prüfsumme 0B falsch, erwartet 0A');
    expect(() => parseFrame(bytes('00 04 02 01 00 0B FF'))).toThrow('beginnt mit 00');
    expect(() => parseFrame(bytes('EE 04 39 01 00'))).toThrow('Länge 57 passt nicht');
    expect(() => parseFrame(bytes('EE 04'))).toThrow('zu kurz');
    expect(() => parseFrame(new Uint8Array())).toThrow('zu kurz');
  });
  it('Rohdaten der CC-Leitung: 64 Byte, letztes Byte 00 statt FF', () => {
    const b = new Uint8Array(C2_PACKET); b.set([0xee, 0x0d, 0x3b]);
    b[62] = (0x100 - ((0xee + 0x0d + 0x3b) & 0xff)) & 0xff;
    expect(parseFrame(b).data.length).toBe(59);
  });
});

describe('Messpaket', () => {
  it('Beispiel der Quelle: 4,85358 V, 0,34274 A, D+ 539 mV, D− 541 mV, CC 402 mV', () => {
    const p = packet(485358, 34274, { 24: 539, 32: 541, 48: 402 });
    expect(hexText(p.subarray(0, 6))).toBe('EE 04 39 EE 67 07');
    expect(hexText(p.subarray(51, 53))).toBe('92 01');
    const v = parseMeasurement(parseFrame(p))!;
    expect(v).toMatchObject({ u: 4.85358, i: 0.34274, dp: 0.539, dm: 0.541, cc1: 0, cc2: 0.402 });
    expect(v.p).toBeCloseTo(1.66352, 5);
  });
  it('Strom mit Vorzeichen, Spannung ohne', () => {
    const v = parseMeasurement(parseFrame(packet(0xffffff, -150000)))!;
    expect(v.i).toBe(-1.5);
    expect(v.u).toBeCloseTo(167.77215, 5);
    expect(parseMeasurement(parseFrame(packet(0, -1)))!.i).toBe(-0.00001);
  });
  it('anderer Befehl oder andere Länge: kein Messpaket', () => {
    expect(parseMeasurement(parseFrame(startFrame()))).toBeUndefined();
    expect(parseMeasurement({ cmd: 5, data: new Uint8Array(57) })).toBeUndefined();
  });
  it('Geräteinfo: lesbare Texte', () => {
    const t = (s: string) => [...new TextEncoder().encode(s)];
    expect(infoTexts(Uint8Array.from([1, 2, 3, 0x41, 0, ...t('9501F84F'), 0, ...t('ATK-C2 Pro'), 0]))).toEqual(['9501F84F', 'ATK-C2 Pro']);
  });
});

/** Nachgebildeter C2: zeichnet Befehle auf, receive() liefert ein Paket */
function fakeC2(claim?: Error) {
  const sent: string[] = [], queue: USBInTransferResult[] = [];
  let wake: { ok: (r: USBInTransferResult) => void; fail: (e: Error) => void } | undefined;
  const push = (r: unknown) => { const w = wake; wake = undefined; if (w) w.ok(r as USBInTransferResult); else queue.push(r as USBInTransferResult); };
  const fail = (m: string) => { const w = wake; wake = undefined; w?.fail(new Error(m)); };
  const endpoints = [{ type: 'bulk', direction: 'out', endpointNumber: 1 }, { type: 'bulk', direction: 'in', endpointNumber: 2 }];
  const f = {
    sent, stalls: 0, closed: 0,
    receive: (b: Uint8Array) => push({ status: 'ok', data: new DataView(b.slice().buffer) }),
    status: (status: USBTransferStatus) => push({ status }),
    unplug: () => fail('The device was disconnected.'),
    usb: {
      vendorId: 0x2e88, productId: 0xc2c2, configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xff, endpoints }] }] },
      open: async () => {}, claimInterface: async () => { if (claim) throw claim; }, releaseInterface: async () => {}, clearHalt: async () => { f.stalls++; },
      close: async () => { f.closed++; fail('geschlossen'); },
      transferIn: (ep: number, n: number) => { expect([ep, n]).toEqual([2, 64]); return queue.length ? Promise.resolve(queue.shift()!) : new Promise((ok, no) => { wake = { ok, fail: no }; }); },
      transferOut: async (ep: number, b: Uint8Array) => { expect(ep).toBe(1); sent.push(hexText(b.subarray(0, b[2] + 5))); return { status: 'ok', bytesWritten: b.length }; },
    } as unknown as USBDevice,
  };
  return f;
}
const settle = async (n = 1) => { for (let k = 0; k < n; k++) await new Promise(r => setTimeout(r, 0)); };
async function connected() {
  const c = fakeC2(), clock = { t: 100 }, m = new PowerMeter(() => clock.t), logs: string[] = [];
  m.onLog = (s, level = 'info') => logs.push(`${level}: ${s}`);
  await m.connect(await C2Device.open(c.usb));
  return { c, m, clock, logs };
}

describe('Messung', () => {
  it('startet den Messstrom, sammelt Werte und rechnet Energie und Ladung', async () => {
    const { c, m, clock } = await connected();
    expect(c.sent).toEqual(['EE 01 02 00 00 0F FF', 'EE 04 02 01 00 0B FF']);
    expect(m.live).toBe(false);
    expect(m.read()).toEqual([]);
    for (let k = 0; k <= 50; k++) { clock.t = 100 + k * 0.02; c.receive(packet(500000, 200000)); await settle(); }   // 5 V, 2 A, 1 s
    expect(m.count).toBe(51);
    expect(m.energy).toBeCloseTo(10 / 3600, 9);
    expect(m.charge).toBeCloseTo(2 / 3600, 9);
    expect(m.rate).toBeCloseTo(50, 6);
    expect(m.read()).toEqual([powerKey(0), 5, powerKey(1), 2, powerKey(2), 10]);
    // Lücke: zählt nicht in die Energie
    clock.t += 5;
    expect(m.live).toBe(false);
    c.receive(packet(500000, 200000)); await settle();
    expect(m.energy).toBeCloseTo(10 / 3600, 9);
    const csv = m.csv().split('\n');
    expect(csv[0]).toBe('t_s;U_V;I_A;P_W;Dplus_V;Dminus_V;CC1_V;CC2_V');
    expect(csv[2]).toBe('0.020;5.00000;2.00000;10.000000;0.000;0.000;0.000;0.000');
    await m.disconnect();
    expect([m.connected, m.count, c.closed]).toEqual([false, 52, 1]);
  });
  it('unbekannte und kaputte Pakete: gezählt, im Rohdaten-Log, einmal gemeldet, Messung läuft weiter', async () => {
    const { c, m, logs } = await connected(), broken = packet(1, 1); broken[10] ^= 1;
    for (const b of [buildFrame(0x2a, [1, 2]), buildFrame(0x2a, [3, 4]), broken, bytes('00')]) c.receive(b);
    c.status('babble'); c.status('stall');
    c.receive(packet(500000, 100000));
    await settle(5);
    expect([m.unknown, m.errors, m.count, c.stalls]).toEqual([2, 2, 1, 1]);
    expect(logs.filter(l => /unbekannt: Befehl 2A, 2 Datenbytes/.test(l)).length).toBe(1);
    expect(logs.filter(l => /ungültig/.test(l)).length).toBe(1);
    expect(m.odd.map(p => p.out)).toEqual([true, true, false, false, false, false]);
    expect(m.rawText().split('\n')[0]).toMatch(/^\s+0\.000 > EE 01 02 00 00 0F FF 00.*; Befehl$/);
    expect(m.connected).toBe(true);
    for (let k = 0; k < MAX_RAW * 1.2; k++) m.packet(packet(1, 1));
    expect(m.raw.length).toBeLessThanOrEqual(MAX_RAW * 1.1);
    expect(m.odd.length).toBe(6);
    await m.disconnect();
  });
  it('abgezogen: Meldung, Messung bleibt, neu verbinden geht', async () => {
    const { c, m, logs } = await connected();
    c.receive(packet(500000, 1)); await settle();
    c.unplug(); await settle(3);
    expect(m.connected).toBe(false);
    expect(logs.at(-1)).toMatch(/^error: Verbindung zum C2 verloren/);
    expect(m.data.t.length).toBe(1);
    await m.connect(await C2Device.open(fakeC2().usb));
    expect([m.connected, m.count]).toEqual([true, 0]);
    await m.disconnect();
  });
  it('keine Messwerte: eine Warnung', async () => {
    vi.useFakeTimers();
    try {
      const { m, clock, logs } = await connected();
      for (let k = 0; k < 6; k++) { clock.t++; vi.advanceTimersByTime(1000); }
      expect(logs.filter(l => /schickt keine Messwerte/.test(l)).length).toBe(1);
      await m.disconnect();
    } finally { vi.useRealTimers(); }
  });
  it('belegte Schnittstelle: Hinweis auf WinUSB und ALIENTEK-Software', async () => {
    const c = fakeC2(new Error('Unable to claim interface.'));
    await expect(C2Device.open(c.usb)).rejects.toThrow(/Unable to claim.*ALIENTEK-Software.*WinUSB.*Zadig/);
    expect(c.closed).toBe(1);
  });
  it('schon freigegebenes Gerät ohne Auswahl', async () => {
    const c = fakeC2(), requestDevice = vi.fn(async () => c.usb);
    await C2Device.request({ getDevices: async () => [c.usb], requestDevice } as unknown as USB);
    expect(requestDevice).not.toHaveBeenCalled();
    await C2Device.request({ getDevices: async () => [], requestDevice } as unknown as USB);
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ vendorId: 0x2e88, productId: 0xc2c2 }] });
  });
});
