// Factory in a Box im echten Browser: Block einfügen (zweiter abgelehnt), über ein nachgebildetes WebUSB-Gerät verbinden, in Echtzeit
// Sensoren lesen und Aktuatoren stellen, Stopp setzt die sicheren Werte. Protokoll: docs/protocol.md, „Registermodell“.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4197, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 15000 }).then(() => true, () => false);
const cmd = async name => {
  const l = page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
  if (!(await l.isVisible())) for (const t of await page.locator('.rb-tab').all()) { await t.click(); if (await l.isVisible()) break; }
  await l.click();
};

/** Schnittstellen wie die FCU: 0/1 NCM, 2/3 ACM, 4 Vendor mit EP 5 */
function fakeFcu() {
  const dev = window.fcu = { input: Array(600).fill(0), holding: Array(600).fill(0), firmware: '0.2.0', configs: 0, stops: 0, writes: 0, types: [] };
  let queue = [], wake, timer, ranges = [], outputs = [], gone = false;
  const send = (type, p) => { queue.push(new Uint8Array([0xa5, type, p.length & 255, p.length >> 8, ...p])); wake?.(); };
  const str = s => [s.length, ...new TextEncoder().encode(s)];
  const values = () => { const r = ranges.flatMap(q => (q.table ? dev.holding : dev.input).slice(q.start, q.start + q.count)); send(0x8d, [0, 0, 0, 0, r.length, ...r.flatMap(x => [x & 255, x >> 8])]); };
  const put = (o, v) => v.forEach((x, k) => { dev.holding[o.start + k] = x; });
  const release = () => { clearInterval(timer); for (const o of outputs) if (o.last && o.flags & 1) put(o, o.safe); outputs = []; ranges = []; };
  const itf = (n, c, ep) => ({ interfaceNumber: n, alternates: [{ interfaceClass: c, endpoints: [{ direction: 'out', endpointNumber: ep }, { direction: 'in', endpointNumber: ep }] }] });
  const usb = {
    vendorId: 0x1209, productId: 1, configuration: { interfaces: [itf(0, 2, 1), itf(1, 10, 2), itf(2, 2, 3), itf(3, 10, 4), itf(4, 255, 5)] },
    open: async () => {}, claimInterface: async n => { dev.claimed = n; }, releaseInterface: async () => {}, close: async () => { gone = true; wake?.(); },
    async transferIn(ep) {
      if (ep !== 5) throw new Error('falscher Endpunkt');
      while (!queue.length && !gone) await new Promise(r => (wake = r));
      if (gone) throw new Error('getrennt');
      return { data: new DataView(queue.shift().buffer) };
    },
    async transferOut(ep, f) {
      if (ep !== 5) throw new Error('falscher Endpunkt');
      const v = new DataView(f.buffer); let o = 4;
      const u8 = () => f[o++], u16 = () => { o += 2; return v.getUint16(o - 2, true); };
      dev.types.push(f[1]);
      if (f[1] === 1) send(0x81, [3, 0xe8, 3, 0, 0, 0, 0, ...str('FactoryControl Unit'), ...str(dev.firmware), ...str('fcu')]);
      else if (f[1] === 4) { dev.stops++; release(); }
      else if (f[1] === 0x13) {
        release(); dev.configs++;
        const period = u16(); dev.timeout = u16();
        ranges = Array.from({ length: u8() }, () => ({ table: u8(), start: u16(), count: u8() }));
        outputs = Array.from({ length: u8() }, () => { const start = u16(), count = u8(), flags = u8(); return { start, count, flags, safe: Array.from({ length: count }, u16) }; });
        values(); timer = setInterval(values, period);
      } else if (f[1] === 0x14) { dev.writes++; for (const q of outputs) { const x = Array.from({ length: q.count }, u16); if (x.join() !== q.last) { q.last = x.join(); put(q, x); } } }
      else send(0xee, [1, ...str('unbekannt')]);
    },
  };
  Object.defineProperty(navigator, 'usb', { value: { requestDevice: async () => { gone = false; queue = []; return usb; }, getDevices: async () => [], addEventListener() {} } });
}

try {
  await page.addInitScript(fakeFcu);
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Fiab', { create: true }); });
  await page.goto('http://localhost:4197/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await cmd('Modell');
  await page.fill('dialog[open] input', 'Anlage');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await until(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation');
  await page.evaluate(() => window.mp.run());
  await until(() => !document.querySelector('dialog.mp-loading[open]'));

  // Bibliothek: Gruppe, einfügen, zweites Mal abgelehnt
  await page.fill('.ma-palette input', 'FiaB Ventil 1');
  await page.dblclick('.ma-item[data-type="FiabVentil1"]');
  await page.dblclick('.ma-item[data-type="FiabVentil1"]');
  await page.waitForSelector('dialog[open]:not(.mp-loading)', { timeout: 5000 });
  check((await page.textContent('dialog[open]:not(.mp-loading)')).includes('Modell enthält bereits eine Instanz dieses Ausgangs!'), 'Zweites „FiaB Ventil 1“ abgelehnt');
  await page.click('dialog[open]:not(.mp-loading) button:last-of-type');
  await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model, id = t => m.blocks.find(b => b.type === t).id;
    for (const [t, x, y] of [['FiabLichtschranke1', 40, 40], ['FiabStepper1Ist', 40, 160], ['Gain', 200, 100], ['FiabBand', 340, 100], ['FiabFuKompressor', 340, 200], ['ToWorkspace', 340, 300]]) e.addBlock(t, x, y);
    m.blocks.find(b => b.type === 'Gain').params.K = 50;
    for (const [a, p, b, q] of [['FiabLichtschranke1', 0, 'FiabVentil1', 0], ['FiabLichtschranke1', 0, 'Gain', 0], ['Gain', 0, 'FiabBand', 0], ['FiabLichtschranke1', 0, 'FiabFuKompressor', 0], ['Gain', 0, 'FiabFuKompressor', 1], ['FiabStepper1Ist', 0, 'ToWorkspace', 0]])
      m.lines.push({ from: { block: id(a), port: p }, to: { block: id(b), port: q } });
    m.step = 0.01;
    e.fit(); e.select({ kind: 'block', id: id('FiabFuKompressor') });
  });
  await page.waitForSelector('.ma-range');
  check((await page.textContent('.ma-range')).includes('Verschaltungsmakro 11'), 'Eigenschaften nennen den Wertebereich des Umrichters');
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });

  await page.locator('.rb-tab', { hasText: 'Hardware' }).click();
  check(await until(() => [...document.querySelectorAll('.rb-cmd')].some(b => /Verbinden/.test(b.textContent) && b.title.startsWith('Factory in a Box'))), 'Zielhardware stellt sich auf die Factory in a Box');

  // Echtzeit verbindet, richtet das Registermodell ein und liest
  await page.evaluate(() => { window.fcu.input[240] = 0xffff; window.fcu.input[241] = 0xff00; });
  await cmd('Echtzeit');
  check(await until(() => /Echtzeit: t = .*verbunden mit FactoryControl Unit/.test(document.querySelector('.shell-status').textContent)), 'Echtzeit verbindet mit der FCU');
  check(await page.evaluate(() => window.fcu.claimed === 4 && !window.fcu.types.some(t => ![1, 4, 0x13, 0x14].includes(t))), 'Schnittstelle 4, nur Nachrichten, die die FCU kennt');
  check(await until(() => window.fcu.writes > 3 && window.fcu.holding[200] === 1 && window.fcu.holding[201] === 0x47e), 'Ausgänge werden geschrieben, Umrichter in Ruhe');
  await page.evaluate(() => { window.fcu.input[180] = 1; });
  check(await until(() => { const h = window.fcu.holding; return h[20] === 1 && h[40] === 500 && h[201] === 0x47f && h[202] === 8192; }), 'Lichtschranke unterbrochen: Ventil 1, Band 50 %, Umrichter EIN mit 50 %');
  const stops = await page.evaluate(() => window.fcu.stops);
  // Gerätemonitor zeigen und verstecken darf die Einrichtung nicht beenden
  await page.click('.shell-status .sb-ws');
  await page.waitForSelector('.mon-params .watch');
  check((await page.textContent('.mon-params')).includes('Factory in a Box'), 'Gerätemonitor erklärt die FiaB-Blöcke');
  await page.locator('.dt', { hasText: 'Anlage' }).first().click();
  await page.waitForTimeout(400);
  check(await page.evaluate(n => window.fcu.stops === n && window.fcu.holding[20] === 1, stops), 'Wechsel zum Gerätemonitor und zurück lässt die Anlage laufen');
  await cmd('Stopp');
  check(await until(() => { const h = window.fcu.holding; return h[20] === 0 && h[40] === 0 && h[201] === 0x47e && h[202] === 0; }), 'Stopp setzt die sicheren Werte');

  // Block für Pins passt nicht zur Anlage
  await page.evaluate(() => window.mp.editor.addBlock('DigitalIn', 40, 300));
  await cmd('Echtzeit');
  check(await until(() => document.querySelector('.shell-status').textContent.includes('keine frei belegbaren Pins')), 'Pin-Block mit der FiaB: verständliche Meldung statt Start');
} catch (e) { check(false, e.message); } finally {
  await browser.close();
  await new Promise(r => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);
