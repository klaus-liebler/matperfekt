// Dialog „Firmware installieren“ im gebauten Programm: Gerät mit alter Firmware (Hinweis beim Verbinden), Flashen über
// einen nachgebildeten seriellen Port mit ROM-Bootloader des ESP32-S3, danach verbindet die App wieder über WebUSB und
// das Gerät meldet die neue Fassung. Dazu: anderer Chip (ESP32-C6) gibt eine klare Meldung.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4181, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const until = (f, arg, timeout = 20000) => page.waitForFunction(f, arg, { timeout });

/** WebUSB-Gerät (meldet window.fake.firmware in INFO) und serieller Port mit ROM-Bootloader (Flash im Speicher) */
function fakes() {
  const fake = window.fake = { firmware: '', flash: new Uint8Array(4 << 20).fill(0xff), chipId: 9, booted: 0, regs: {}, inBootloader: false };
  // ---- WebUSB ----
  const queue = []; let wake;
  const u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255], str = s => [s.length, ...new TextEncoder().encode(s)];
  const send = (type, bytes) => { queue.push(new Uint8Array([0xa5, type, bytes.length & 255, bytes.length >> 8, ...bytes])); wake?.(); };
  const usb = { vendorId: 0x303a, productId: 0x8150, gone: false,
    configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xff, endpoints: [{ direction: 'in', endpointNumber: 1 }, { direction: 'out', endpointNumber: 1 }] }] }] },
    open: async () => { usb.gone = false; }, claimInterface: async () => {}, releaseInterface: async () => {}, close: async () => { usb.gone = true; wake?.(); },
    async transferIn() { while (!queue.length && !usb.gone) await new Promise(r => (wake = r)); if (usb.gone) throw new Error('getrennt'); return { data: new DataView(queue.shift().buffer) }; },
    async transferOut(_, f) {
      if (f[1] === 1) send(0x81, [3, ...u32(1000), 0, 0, ...str('ESP32-S3 MatPerfekt'), ...(fake.firmware ? str(fake.firmware) : [])]);
      if (f[1] === 2) { send(0x82, [0]); send(0x83, [0]); }
      if (f[1] === 6) send(0x87, [4, 8, ...u32(20), ...u32(19531), 0]);
      if (f[1] === 10) send(0x8a, [0, ...u32(0), ...u32(0), 0]);
      if (f[1] === 13) { fake.inBootloader = true; usb.gone = true; wake?.(); }
    } };
  Object.defineProperty(navigator, 'usb', { value: { requestDevice: async () => usb, getDevices: async () => (fake.inBootloader ? [] : [usb]), addEventListener() {} } });

  // ---- Web Serial mit ROM-Bootloader ----
  let out;
  const slip = p => { const o = [0xc0]; for (const b of p) b === 0xc0 ? o.push(0xdb, 0xdc) : b === 0xdb ? o.push(0xdb, 0xdd) : o.push(b); o.push(0xc0); return new Uint8Array(o); };
  const reply = (op, value = 0, data = [], status = 0) => out.enqueue(slip([1, op, (data.length + 4) & 255, (data.length + 4) >> 8, ...u32(value), ...data, status, status ? 5 : 0, 0, 0]));
  let buf = [], esc = false, inFrame = false, defl;
  // MD5 wie in src/hw/esp-flasher.ts (der ROM rechnet ihn selbst)
  const md5hex = data => {
    const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    const n = ((data.length + 8) >> 6) + 1, W = new Uint32Array(n * 16);
    for (let i = 0; i < data.length; i++) W[i >> 2] |= data[i] << ((i % 4) * 8);
    W[data.length >> 2] |= 0x80 << ((data.length % 4) * 8); W[n * 16 - 2] = (data.length * 8) >>> 0; W[n * 16 - 1] = Math.floor(data.length / 0x20000000);
    const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    for (let o = 0; o < W.length; o += 16) {
      let [a, b, c, d] = h;
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; } else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const t = d; d = c; c = b; const x = (a + f + K[i] + W[o + g]) >>> 0, r = S[(i >> 4) * 4 + (i % 4)];
        b = (b + ((x << r) | (x >>> (32 - r)))) >>> 0; a = t;
      }
      h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    }
    return h.map(v => [0, 8, 16, 24].map(k => ((v >>> k) & 255).toString(16).padStart(2, '0')).join('')).join('');
  };
  async function handle(f) {
    const v = new DataView(f.buffer), op = f[1], len = v.getUint16(2, true), chk = v.getUint32(4, true), d = f.subarray(8, 8 + len), w = i => new DataView(d.buffer, d.byteOffset).getUint32(4 * i, true);
    if (op === 0x08) { for (let i = 0; i < 3; i++) reply(op); return; }
    if (op === 0x14) { const b = new Uint8Array(20); new DataView(b.buffer).setUint32(12, fake.chipId, true); reply(op, 0, [...b]); return; }
    if (op === 0x0a) { reply(op, fake.regs[w(0)] ?? 0); return; }
    if (op === 0x09) { fake.regs[w(0)] = w(1); if (w(0) === 0x60008098 && w(1) >>> 31) setTimeout(() => { fake.booted++; fake.inBootloader = false; fake.firmware = window.shipped; }, 100); reply(op); return; }
    if (op === 0x0d || op === 0x0b) { reply(op); return; }
    if (op === 0x10) { defl = { offset: w(3), chunks: [] }; reply(op); return; }
    if (op === 0x11) {
      const data = d.subarray(16, 16 + w(0)); if (data.reduce((c, b) => c ^ b, 0xef) !== chk) { reply(op, 0, [], 1); return; }
      defl.chunks.push(data.slice());
      try { const plain = new Uint8Array(await new Response(new Blob(defl.chunks).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); fake.flash.set(plain, defl.offset); } catch { /* unvollständig */ }
      reply(op); return;
    }
    if (op === 0x13) { reply(op, 0, [...new TextEncoder().encode(await md5hex(fake.flash.subarray(w(0), w(0) + w(1))))]); return; }
    reply(op, 0, [], 1);
  }
  const port = {
    readable: null, writable: null, getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 }),
    async open() {
      port.readable = new ReadableStream({ start(c) { out = c; } });
      port.writable = new WritableStream({ async write(chunk) {
        for (const b of chunk) {
          if (b === 0xc0) { if (inFrame && buf.length) { const f = new Uint8Array(buf); buf = []; await handle(f); } inFrame = true; esc = false; continue; }
          if (!inFrame) continue;
          if (esc) { buf.push(b === 0xdc ? 0xc0 : 0xdb); esc = false; } else if (b === 0xdb) esc = true; else buf.push(b);
        }
      } });
    },
    async close() {}, async setSignals() {},
  };
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => port, getPorts: async () => [port] } });
}

try {
  await page.addInitScript(fakes);
  await page.goto('http://localhost:4181/');
  // MD5 und die mitgelieferte Fassung aus dem Programm selbst
  const manifestPath = await page.evaluate(async () => {
    const res = await fetch('sw.js').then(r => r.text()).catch(() => '');
    return (/"(firmware\/esp32s3\/[0-9a-f]{8}\/manifest\.json)"/.exec(res) ?? [])[1];
  });
  check(!!manifestPath, 'Die Firmware gehört zu den Dateien, die der Service Worker offline bereithält');
  const manifest = await page.evaluate(p => fetch(p).then(r => r.json()), manifestPath);
  await page.evaluate(shipped => { window.shipped = shipped; }, manifest.firmware);
  await page.click('.rb-tab:text-is("Hardware")'); // Reiter Hardware: ohne Modell „WebUSB verbinden“ und „USB CDC verbinden“
  await cmd('WebUSB verbinden').waitFor();

  // Gerät mit alter Firmware verbinden: gleich der Dialog „Firmware aktualisieren“ (hw/firmware-check.ts, alle Boards gleich)
  await cmd('WebUSB verbinden').click();
  await page.waitForSelector('dialog.fw-dialog[open] .fw-reason');
  const text = await page.textContent('dialog.fw-dialog');
  check(/^Firmware aktualisieren/.test(text.trim()) && /nicht die aktuelle/.test(text) && text.includes(manifest.firmware) && /BOOT.*RESET/.test(text),
    `Beim Verbinden mit alter Firmware öffnet sich „Firmware aktualisieren“ mit der Fassung ${manifest.firmware} und BOOT/RESET (alte Firmware kann nicht selbst umschalten)`);
  // Ohne aktuelle Firmware geht nichts außer Flashen
  const refused = await page.evaluate(() => window.mp.hw().configure([]).then(() => '', e => e.message));
  check(/nicht die aktuelle/.test(refused), `Echtzeit mit alter Firmware abgelehnt (${refused.slice(0, 60)}…)`);
  await page.click('dialog.fw-dialog button:text-is("Firmware aktualisieren")');
  // Ergebnis abwarten (der Hinweis während des Flashens nennt „installiert“ auch schon)
  await until(() => !!document.querySelector('dialog.fw-dialog .ok, dialog.fw-dialog .bad'), undefined, 60000);
  const flashed = await page.evaluate(() => window.fake.booted === 1);
  check(flashed, 'Geflasht und per Watchdog neu gestartet');
  const ok = await page.evaluate(async m => {
    const parts = await Promise.all(m.files.map(async f => ({ f, data: new Uint8Array(await (await fetch(new URL(f.name, new URL(m.dir, document.baseURI)))).arrayBuffer()) })));
    return parts.every(({ f, data }) => data.every((b, i) => window.fake.flash[f.offset + i] === b));
  }, { ...manifest, dir: manifestPath.replace('manifest.json', '') });
  check(ok, 'Bootloader, Partitionstabelle und App stehen Byte für Byte im Flash');
  check(/wieder verbunden/.test(await page.textContent('dialog.fw-dialog')), 'Danach verbindet die App wieder über WebUSB');
  await page.click('dialog.fw-dialog button:text-is("Schließen")');

  // Jetzt mit neuer Firmware: Umschalten ohne Tasten, und ein ESP32-C6 wird abgelehnt
  await page.evaluate(() => { window.fake.chipId = 13; });
  await cmd('Firmware installieren').click();
  await page.waitForSelector('dialog.fw-dialog[open]');
  check(/aktuell/.test(await page.textContent('dialog.fw-dialog')) && /selbst in den Bootloader/.test(await page.textContent('dialog.fw-dialog')), 'Mit aktueller Firmware: Fassung „aktuell“, das Gerät wechselt selbst in den Bootloader');
  await page.click('dialog.fw-dialog button:text-is("Installieren")');
  await until(() => /ESP32-C6.*nur für den ESP32-S3/.test(document.querySelector('dialog.fw-dialog')?.textContent ?? ''), undefined, 30000);
  check(await page.evaluate(() => window.fake.inBootloader), 'Befehl „Bootloader“ ging über WebUSB ans Gerät; anderer Chip (ESP32-C6) wird mit klarer Meldung abgelehnt');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/firmware.png` });
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
