// Logikanalysator im echten Browser: Demo-Gerät, Decoder, Trigger, Cursor, Dateien und ein nachgebildeter FX2LP
// (docs/logikanalysator.md). Voraussetzung: npm run build. SHOTS=<Ordner> speichert Bilder.
import { launch } from './browser.mjs';
import { preview } from 'vite';

const port = 4199, shots = process.env.SHOTS;
const server = await preview({ preview: { port, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const logged = text => page.waitForFunction(t => window.mp.log().some(e => e.text.includes(t)), text, { timeout: 15000 });
const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png` });
const info = () => page.textContent('.la-info');

/** FX2LP nach dem Laden der Firmware: D0 wechselt alle 100 Werte; bleibt nach full Werten stehen (Puffer voll) */
function fakeFx2() {
  const f = window.fx2 = { cancel: true, code: 0, full: Infinity, sent: 0, running: false, opened: 0 };
  let wait = [];
  const alternates = [{ alternateSetting: 0, endpoints: [] }, { alternateSetting: 1, endpoints: [{ endpointNumber: 6, direction: 'in', type: 'bulk' }] }];
  const pump = () => { while (f.running && wait.length && f.sent < f.full) { const [n, done] = wait.shift(), b = new Uint8Array(n); for (let k = 0; k < n; k++) b[k] = Math.floor(f.sent++ / 100) & 1; done({ status: 'ok', data: new DataView(b.buffer) }); } };
  const dev = {
    vendorId: 0x0925, productId: 0x3881, opened: false, configuration: null,
    open: async () => { dev.opened = true; f.opened++; }, selectConfiguration: async () => { dev.configuration = { interfaces: [{ claimed: false, alternates }] }; }, claimInterface: async () => {}, selectAlternateInterface: async () => {},
    close: async () => { dev.opened = false; f.running = false; wait = []; },
    controlTransferOut: async (s, d) => { if (s.value === 0xe600) { f.running = d[0] === 0; if (f.running) { f.sent = 0; setTimeout(pump, 5); } } else f.code += d.length; return { status: 'ok' }; },
    controlTransferIn: async () => ({ status: 'ok', data: new DataView(Uint8Array.of(3, 0).buffer) }),
    transferIn: (_, n) => new Promise(r => { wait.push([n, r]); setTimeout(pump, 1); }),
  };
  Object.defineProperty(navigator, 'usb', { value: { addEventListener() {}, getDevices: async () => [], requestDevice: async () => { if (f.cancel) throw new DOMException('Abbruch', 'NotFoundError'); return dev; } } });
}

try {
  await page.addInitScript(fakeFx2);
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('.rb-tab');
  await page.getByRole('tab', { name: 'Apps', exact: true }).click();
  await page.locator('.rb-cmd:visible', { has: page.locator('.rb-label:text-is("Logikanalysator")') }).click();
  await page.waitForSelector('logic-view');
  await page.click('.la-demo');
  await page.waitForFunction(() => /1\.000\.000 Werte, 4 MHz/.test(document.querySelector('.la-info').textContent), null, { timeout: 15000 });
  check(true, `Demo aufgenommen: ${(await info()).trim()}`);
  for (const [id, want] of [['uart', '4D'], ['spi', '9F'], ['i2c', 'Adresse 0x48 schreiben'], ['can', 'ID 0x123'], ['pwm', '30 %']]) {
    await page.selectOption('.la-add', id);
    await page.waitForFunction(w => [...document.querySelectorAll('.la-list tbody tr')].some(r => r.lastElementChild.textContent === w), want, { timeout: 10000 });
    check(!(await page.$('.la-error')), `Decoder ${id}: „${want}“, keine Fehler`);
  }
  await page.locator('.la-dec', { hasText: 'I²C' }).click();
  await page.locator('.la-list tr', { hasText: 'Adresse 0x48 schreiben' }).first().click();
  await shot('logik-i2c');
  await page.click('button[title^="Verkleinern"]'); await page.click('button[title^="Verkleinern"]');
  await shot('logik-i2c-weit');
  await page.fill('.la-panel input[type=search]', 'lesen');
  await page.waitForFunction(() => [...document.querySelectorAll('.la-list tbody tr')].every(r => /lesen/i.test(r.textContent)));
  check(true, 'Liste filtern');
  await page.locator('.la-dec', { hasText: 'I²C' }).click(); // Liste zu, damit alle Kanäle ins Bild passen
  await page.evaluate(() => { document.querySelector('.la-main').scrollTop = 0; });
  const box = await page.locator('logic-view canvas').boundingBox(), y = k => box.y + 24 + 34 * k + 17;
  await page.click('button:text-is("Alles")');
  await page.mouse.move(box.x + 500, y(6));
  await page.mouse.wheel(0, -1200); for (let k = 0; k < 14; k++) await page.mouse.wheel(0, -100);
  await page.mouse.move(box.x + 501, y(6));
  await page.waitForFunction(() => /Periode 1 ms \(1 kHz\)/.test(document.querySelector('.la-info span').textContent));
  check(true, `Puls unter der Maus: ${await page.textContent('.la-info span')}`);
  await page.click('.la-cursors');
  await page.waitForFunction(() => /Abstand/.test(document.querySelector('.la-info').textContent));
  const drag = async (from, to) => { await page.mouse.move(from, y(6)); await page.mouse.down(); await page.mouse.move(to, y(6), { steps: 5 }); await page.mouse.up(); };
  const before = await info();
  await drag(box.x + box.width / 3, box.x + box.width / 3 + 80);
  check(before !== await info(), `Cursor gezogen: ${(await info()).replace(/\s+/g, ' ').trim()}`);
  await shot('logik-cursor');
  // Dateien: .sr speichern und wieder öffnen
  const [file] = await Promise.all([page.waitForEvent('download'), page.selectOption('.la-save', 'sr')]);
  await page.locator('logic-view input[type=file]').setInputFiles({ name: 'probe.sr', mimeType: 'application/octet-stream', buffer: (await import('node:fs')).readFileSync(await file.path()) });
  await logged('probe.sr: 1 Mio. Werte mit 4 MHz');
  check(await page.inputValue('.la-ch input') === 'UART TX', '.sr gespeichert und wieder geöffnet, Namen erhalten');
  // Trigger mit Vorlauf
  await page.selectOption('[aria-label="Trigger für Kanal 3"]', 'f');
  await page.selectOption('.la-pre', '0.5');
  await page.click('.la-run');
  await page.waitForSelector('button[title="Zum Trigger springen"]');
  await page.waitForFunction(() => /1\.000\.000 Werte/.test(document.querySelector('.la-info').textContent), null, { timeout: 15000 });
  await page.click('button[title="Zum Trigger springen"]');
  const centre = await page.evaluate(() => { const v = document.querySelector('logic-view'), { from, spp } = v.window(); return (from + spp * v.width / 2 - window.mp.logic.capture.trigger) / spp; });
  check(Math.abs(centre) < 1, 'Sprung zum Trigger: liegt in der Bildmitte');
  for (let k = 0; k < 4; k++) await page.click('button[title^="Vergrößern"]');
  await shot('logik-trigger');
  check(true, 'Trigger auf fallende Flanke an CS mit Vorlauf');
  await page.selectOption('[aria-label="Trigger für Kanal 3"]', '');
  // Nachgebildeter FX2LP
  await page.click('.la-off');
  await page.click('.la-connect');
  await logged('Kein Logikanalysator ausgewählt');
  await page.evaluate(() => { window.fx2.cancel = false; });
  await page.click('.la-connect');
  await logged('Verbunden');
  await page.selectOption('.la-rate', '24000000');
  await page.click('.la-run');
  await page.waitForFunction(() => /1\.000\.000 Werte, 24 MHz/.test(document.querySelector('.la-info').textContent), null, { timeout: 10000 });
  check(await page.evaluate(() => window.fx2.code > 500 && !window.fx2.running), 'FX2LP: Firmware geladen, 24 MHz aufgenommen, danach angehalten');
  await page.evaluate(() => { window.fx2.full = 480256; });
  await page.click('.la-run');
  await logged('USB kam nicht nach');
  check(/478\.208 Werte/.test(await info()), `Puffer voll: Meldung, 2048 Werte Rest verworfen, Aufnahme bis dahin bleibt (${(await info()).trim()})`);
  await page.click('logic-view button:text-is("Schließen")');
  await page.waitForSelector('logic-view', { state: 'detached' });
  check(await page.evaluate(() => window.mp.log().every(e => e.level !== 'error' || /USB kam nicht nach/.test(e.text))), 'keine unerwarteten Fehler');
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  await shot('fehler');
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
