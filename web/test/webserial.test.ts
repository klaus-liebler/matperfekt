// Arduino über Web Serial: Rahmen mit CRC-16 (gleicher Wert wie mt_crc16 der Firmware, dort in protocol.test.ts
// gegen den echten C-Code geprüft), Wiederaufsetzen nach Müll, Byte-Verlust und gekippten Bits, und der Transport
// MtSerial an einer nachgebildeten seriellen Schnittstelle (500000 Baud, Nachrichten wie über WebUSB).
import { describe, expect, it } from 'vitest';
import { crc16, encode, FrameDecoder, Msg, withCrc, type DeviceMessage } from '../src/hw/protocol';
import { BAUD, MtSerial, SERIAL_FILTERS } from '../src/hw/webserial';
import type { SerialPortLike } from '../src/hw/esp-flasher';

/** INFO-Rahmen eines Arduino Mega */
const info = (name = 'Arduino Mega 2560 MatPerfekt') => {
  const s = new TextEncoder().encode(name), fw = new TextEncoder().encode('2026.12.7 0badc0de'), board = new TextEncoder().encode('mega2560');
  const p = new Uint8Array([3, 0xe8, 3, 0, 0, 0, 0, s.length, ...s, fw.length, ...fw, board.length, ...board]);
  return new Uint8Array([0xa5, Msg.Info, p.length & 0xff, p.length >> 8, ...p]);
};
const decode = (bytes: Uint8Array, chunk = 5) => {
  const d = new FrameDecoder(true), got: DeviceMessage[] = [];
  for (let i = 0; i < bytes.length; i += chunk) d.push(bytes.subarray(i, i + chunk), m => got.push(m));
  return { got, bad: d.bad };
};

describe('Serielle Rahmen mit CRC-16', () => {
  it('CRC-16/CCITT-FALSE: Prüfwert „123456789“ = 0x29B1', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
    const f = withCrc(encode.hello());
    expect([...f]).toEqual([0xa5, 1, 0, 0, crc16(encode.hello()) & 0xff, crc16(encode.hello()) >> 8]);
  });

  it('nimmt gute Rahmen in beliebigen Stücken, überspringt Müll davor', () => {
    const bytes = new Uint8Array([0x00, 0xff, 0xa5, 0x13, ...withCrc(info()), ...withCrc(info('B'))]);
    for (const chunk of [1, 3, 64]) {
      const { got } = decode(bytes, chunk);
      expect(got.map(m => m.type === 'info' && m.info.name)).toEqual(['Arduino Mega 2560 MatPerfekt', 'B']);
      expect(got[0]).toMatchObject({ info: { board: 'mega2560', firmware: '2026.12.7 0badc0de' } });
    }
  });

  it('verwirft Rahmen mit gekipptem Bit oder fehlendem Byte; der Rahmen danach kommt trotzdem an', () => {
    const a = withCrc(info('A')), b = withCrc(info('B'));
    const flipped = a.slice(); flipped[9] ^= 0x04;
    const lost = new Uint8Array([...a.subarray(0, 7), ...a.subarray(8)]);
    for (const broken of [flipped, lost]) {
      const { got, bad } = decode(new Uint8Array([...broken, ...b]));
      expect(got.map(m => m.type === 'info' && m.info.name)).toEqual(['B']);
      expect(bad).toBeLessThanOrEqual(1);
    }
    // Länge verstümmelt (größer als erlaubt): sofort neu suchen
    const huge = a.slice(); huge[3] = 0xff;
    expect(decode(new Uint8Array([...huge, ...b])).got.map(m => m.type === 'info' && m.info.name)).toEqual(['B']);
  });

  it('ohne CRC (WebUSB) bleibt alles wie bisher', () => {
    const d = new FrameDecoder(), got: DeviceMessage[] = [];
    d.push(info(), m => got.push(m));
    expect(got).toHaveLength(1);
  });
});

/** Serielle Schnittstelle zum Testen: was MatPerfekt schickt, landet in sent; answer() schickt Bytes des Geräts */
function fakePort() {
  let push!: (b: Uint8Array) => void, end!: () => void;
  const sent: Uint8Array[] = [];
  const port: SerialPortLike & { opened?: number; closed: boolean } = {
    closed: false,
    readable: new ReadableStream<Uint8Array>({ start(c) { push = b => c.enqueue(b); end = () => c.close(); } }),
    writable: new WritableStream<Uint8Array>({ write(b) { sent.push(b); } }),
    async open(o) { port.opened = o.baudRate; },
    async close() { port.closed = true; },
    async setSignals() {},
    getInfo: () => ({ usbVendorId: 0x2341, usbProductId: 0x0042 }),
  };
  return { port, sent, answer: (b: Uint8Array) => push(b), unplug: () => end() };
}

describe('MtSerial: Transport über Web Serial', () => {
  it('öffnet mit 500000 Baud, schickt Rahmen mit CRC, liefert Nachrichten des Geräts, merkt das Abziehen', async () => {
    const f = fakePort(), dev = await MtSerial.open(f.port), got: DeviceMessage[] = [];
    let closed = false;
    dev.onMessage = m => got.push(m);
    dev.onClose = () => { closed = true; };
    expect(f.port.opened).toBe(BAUD);
    expect([dev.transport, dev.resetsOnOpen, dev.writeGapMs > 0]).toEqual(['serial', true, true]);
    await dev.hello();
    expect([...f.sent[0]]).toEqual([...withCrc(encode.hello())]);
    const frame = withCrc(info());
    f.answer(frame.subarray(0, 10)); f.answer(frame.subarray(10));
    await new Promise(r => setTimeout(r, 10));
    expect(got).toMatchObject([{ type: 'info', info: { board: 'mega2560' } }]);
    f.unplug();
    await new Promise(r => setTimeout(r, 10));
    expect(closed).toBe(true);
    expect(f.port.closed).toBe(true);
  });

  it('Auswahl zeigt nur Arduino-typische Wandler, nicht den ESP32-S3', async () => {
    expect(SERIAL_FILTERS.map(f => f.usbVendorId)).toContain(0x2341);
    expect(SERIAL_FILTERS.map(f => f.usbVendorId)).not.toContain(0x303a);
    const ports = [fakePort().port, { ...fakePort().port, getInfo: () => ({ usbVendorId: 0x303a }) }];
    expect(await MtSerial.known({ requestPort: async () => ports[0], getPorts: async () => ports })).toEqual([ports[0]]);
  });
});

/** Arduino Mega nach dem Öffnen, zeitlich verkleinert (am echten Board: Bootloader knapp 1 s, Meldung nach gut 0,9 s).
 *  Kommt während des Bootloaders ein Byte, bleibt er stehen und die Firmware startet nie. Danach beantwortet die Firmware
 *  HELLO mit INFO; announce: meldet sich nach dem Start selbst (ab Firmware 4cb58021). bootMs 0: Board ohne Reset beim Öffnen. */
function megaAfterReset({ bootMs = 300, announce = true, firmware = true } = {}) {
  const f = fakePort(), t0 = performance.now();
  let stuck = false;
  f.port.writable = new WritableStream<Uint8Array>({ write(b) {
    f.sent.push(b);
    if (performance.now() - t0 < bootMs) stuck = true;
    else if (!stuck && firmware) f.answer(withCrc(info()));
  } });
  if (announce && firmware && bootMs) setTimeout(() => { if (!stuck) f.answer(withCrc(info())); }, bootMs + 10);
  return { ...f, stuck: () => stuck };
}
async function greet(mega: ReturnType<typeof megaAfterReset>, ms = 2000, wait = 600) {
  const dev = await MtSerial.open(mega.port), t0 = performance.now();
  let name = '';
  dev.onMessage = m => { if (m.type === 'info') name = m.info.name; };
  const ok = await dev.greet(() => !!name, ms, wait), took = performance.now() - t0, sentBefore = mega.sent.length;
  await dev.close();
  return { ok, took, stuck: mega.stuck(), sentBefore };
}

describe('MtLink.greet: erstes Melden nach dem Öffnen', () => {
  it('Arduino mit neuer Firmware: schweigt, bis sich die Firmware nach dem Bootloader selbst meldet', async () => {
    const r = await greet(megaAfterReset());
    expect([r.ok, r.stuck, r.sentBefore]).toEqual([true, false, 0]);
    expect(r.took).toBeLessThan(500);   // gleich nach der Meldung, nicht erst nach der Wartezeit
  });

  it('ältere Firmware ohne Meldung: fragt nach der Wartezeit selbst (Bootloader dann sicher vorbei)', async () => {
    const r = await greet(megaAfterReset({ announce: false }));
    expect([r.ok, r.stuck]).toEqual([true, false]);
    expect(r.took).toBeGreaterThanOrEqual(600);
  });

  it('Board ohne Reset beim Öffnen: Firmware läuft schon, antwortet auf das HELLO nach der Wartezeit', async () => {
    const r = await greet(megaAfterReset({ bootMs: 0 }));
    expect([r.ok, r.stuck]).toEqual([true, false]);
  });

  it('keine MatPerfekt-Firmware: false nach ms (die App meldet „Firmware installieren“)', async () => {
    const r = await greet(megaAfterReset({ firmware: false }), 1200);
    expect([r.ok, r.stuck, r.sentBefore > 0]).toEqual([false, false, true]);
  });

  it('so ging es vorher schief: HELLO gleich nach dem Öffnen hält den Bootloader fest, keine Antwort', async () => {
    const r = await greet(megaAfterReset(), 1200, 0);
    expect([r.ok, r.stuck]).toEqual([false, true]);
  });
});
