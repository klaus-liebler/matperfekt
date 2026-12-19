// USB-Leistungsmesser ALIENTEK C2 im echten Browser mit nachgebildetem Gerät (docs/alientek-c2.md).
// Voraussetzung: npm run build. SHOTS=<Ordner> speichert Bilder.
import { launch } from './browser.mjs';
import { preview } from 'vite';

const port = 4197, shots = process.env.SHOTS;
const server = await preview({ preview: { port, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.getByRole('tab', { name, exact: true });
const cmd = name => page.locator('.rb-cmd:visible', { has: page.locator(`.rb-label:text-is("${name}")`) });
const has = text => page.waitForFunction(t => document.querySelector('power-view')?.textContent.replace(/\s+/g, ' ').includes(t), text, { timeout: 10000 });
const logged = text => page.waitForFunction(t => window.mp.log().some(e => e.text.includes(t)), text, { timeout: 10000 });

/** 50 Messpakete je Sekunde mit 5 V und c2.load (0,5 A) ± 8 mA, davor Geräteinfo, dazwischen ein unbekanntes Paket */
function fakeC2() {
  const queue = []; let wake, timer;
  const c = window.c2 = { requests: 0, cancel: true, gone: false, load: 0.5 };
  const frame = (cmd, d) => { const b = new Uint8Array(63); b.set([0xee, cmd, d.length, ...d]); b[3 + d.length] = -b.reduce((a, x) => a + x, 0) & 255; b[4 + d.length] = 255; return b; };
  const push = b => { queue.push(b); wake?.(); };
  const measure = k => { const d = new Array(57).fill(0), i = Math.round(c.load * 1e5 + 800 * (k % 5 < 3 ? -1 : 1) + 100 * Math.random()); d[0] = 0x20; d[1] = 0xa1; d[2] = 7; d[12] = i & 255; d[13] = i >> 8 & 255; d[14] = i >> 16; d[48] = 0x92; d[49] = 1; return frame(4, d); };
  const endpoints = [{ type: 'bulk', direction: 'out', endpointNumber: 1 }, { type: 'bulk', direction: 'in', endpointNumber: 2 }];
  const usb = {
    vendorId: 0x2e88, productId: 0xc2c2, configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 255, endpoints }] }] },
    open: async () => { c.gone = false; queue.length = 0; }, claimInterface: async () => {}, releaseInterface: async () => {}, close: async () => { c.gone = true; clearInterval(timer); wake?.(); },
    transferOut: async (_, b) => {
      if (b[1] === 1) push(frame(1, [1, 2, 3, ...new TextEncoder().encode('TEST0001'), 0, ...new TextEncoder().encode('ATK-C2 Pro'), 0]));
      if (b[1] === 4) { push(frame(0x2a, [1, 2, 3])); let k = 0; timer = setInterval(() => push(measure(k++)), 20); }
      return { status: 'ok', bytesWritten: b.length };
    },
    transferIn: async () => { while (!queue.length && !c.gone) await new Promise(r => { wake = r; }); if (c.gone) throw new Error('The device was disconnected.'); return { status: 'ok', data: new DataView(queue.shift().buffer) }; },
  };
  Object.defineProperty(navigator, 'usb', { value: { getDevices: async () => [], addEventListener() {}, requestDevice: async () => { c.requests++; if (c.cancel) throw new DOMException('Abbruch', 'NotFoundError'); return usb; } } });
  c.unplug = () => { c.gone = true; clearInterval(timer); wake?.(); };
}

try {
  await page.addInitScript(fakeC2);
  await page.addInitScript(() => { window.beeps = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (t) { window.beeps++; return start.call(this, t); }; });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('.rb-tab');
  await tab('Apps').click();
  await cmd('USB-Leistungsmesser').click();
  await logged('PC-USB In');
  check(await page.isVisible('power-view'), 'Auswahl abgebrochen: Ansicht offen, Hinweis auf die Buchse');
  await page.evaluate(() => { window.c2.cancel = false; });
  await tab('Hardware').click();
  await cmd('ALIENTEK C2').click();
  await has('5,0000 V');
  await has('ATK-C2 Pro');
  check(true, 'verbunden: Name und Spannung');
  await page.waitForTimeout(2500);
  const rate = await page.evaluate(() => +/(\d+) Werte\/s/.exec(document.querySelector('power-view').textContent)[1]);
  check(rate > 25 && rate < 65, `${rate} Werte/s`);
  check(await page.evaluate(() => { const c = document.querySelector('power-view canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4) s.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); return s.size > 5; }), 'Verläufe gezeichnet');
  if (shots) await page.screenshot({ path: `${shots}/c2.png` });
  // Filter: Strom springt um ±8 mA, der Sprungfilter (Vorgabe) hält ihn ruhig
  const range = () => page.evaluate(() => { const p = document.querySelector('power-view').board.axes[1].curves[0].y.slice(-60); return Math.max(...p) - Math.min(...p); });
  const calm = await range();
  await page.selectOption('.pw-filter', 'none'); await page.waitForTimeout(300);
  const rough = await range();
  check(calm < 0.005 && rough > 0.014, `Sprungfilter ${(calm * 1000).toFixed(1)} mA, Rohwerte ${(rough * 1000).toFixed(1)} mA Schwankung`);
  await page.selectOption('.pw-filter', 'envelope'); await page.waitForTimeout(400);
  if (shots) await page.screenshot({ path: `${shots}/c2-band.png` });
  await page.selectOption('.pw-filter', 'step');
  // Linien: Grenze und Alarm im Stromverlauf über dem Signal, Wert dann in der Tabelle
  const at = (dy) => page.evaluate(dy => { const v = document.querySelector('power-view'), a = v.board.axes[1].plotted.area, b = v.querySelector('canvas').getBoundingClientRect(); return [b.x + a.x + a.w / 2, b.y + a.y + a.h * dy]; }, dy);
  for (const [name, dy, value] of [['Grenzlinie', 0.15, '0.55'], ['Warnlinie', 0.1, '0.6'], ['Alarmlinie', 0.05, '0.7']]) {
    await page.click(`.pw-tools button:has-text("${name}")`);
    await page.mouse.click(...await at(dy));
    const input = page.locator('.pw-limits tbody tr').last().locator('input');
    await input.fill(value); await input.press('Enter');
  }
  const cls = () => page.getAttribute('.pw-plot', 'class');
  check(await page.locator('.pw-limits tbody tr').count() === 3 && !/pw-(warn|alarm)/.test(await cls()), 'drei Linien in der Tabelle, kein Alarm');
  await page.evaluate(() => { window.c2.load = 0.65; });
  await page.waitForSelector('.pw-plot.pw-warn', { timeout: 3000 });
  check(true, '0,65 A: gelber Hintergrund');
  await page.evaluate(() => { window.c2.load = 0.8; });
  await page.waitForSelector('.pw-plot.pw-alarm', { timeout: 3000 });
  await logged('Alarm: Strom');
  await page.waitForTimeout(900);
  if (shots) await page.screenshot({ path: `${shots}/c2-alarm.png` });
  check(await page.evaluate(() => window.beeps) >= 2, '0,8 A: roter Hintergrund, Meldung, Ton');
  await page.evaluate(() => { window.c2.load = 0.5; });
  await page.waitForFunction(() => !/pw-(warn|alarm)/.test(document.querySelector('.pw-plot').className), undefined, { timeout: 4000 });
  const rows = await page.locator('.pw-limits tbody tr').allTextContents();
  check(rows.every(x => /s \(\d+(,\d)? %\)/.test(x)) && rows[2].replace(/\s+/g, ' ').includes('1'), `wieder ruhig, Statistik: ${rows[2].replace(/\s+/g, ' ')}`);
  await page.click('.pw-tools button:has-text("Messen")');
  await page.waitForSelector('.pw-measure table');
  check(true, 'Messlinien mit Wertetabelle');
  await page.click('.pw-tools button:has-text("Messen")');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('mp.c2.lines'))[1].map(l => l.role).join()) === 'limit,warn,alarm', 'Linien gemerkt');
  await page.check('power-view .pw-raw-on');
  await page.waitForSelector('power-view .pw-bytes');
  check(await page.locator('power-view .pw-hit').count() === 14, 'Rohdaten: 14 ausgewertete Bytes markiert');
  check(/20 A1 07/.test(await page.textContent('power-view .pw-raw table')), 'Bytes der Spannung 20 A1 07');
  await page.check('power-view .pw-raw .can-bar input');
  await has('unbekannt: Befehl 2A, 3 Datenbytes');
  check(true, 'unbekanntes Paket steht bei den auffälligen');
  if (shots) await page.screenshot({ path: `${shots}/c2-roh.png` });
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('power-view button:text-is("CSV speichern")')]);
  check(/^leistung-.*\.csv$/.test(file.suggestedFilename()), `CSV ohne Projekt als Download: ${file.suggestedFilename()}`);
  // Momentanwerte schließen und wieder öffnen
  await page.click('power-view .pw-values-off');
  check(await page.locator('power-view .pw-values').count() === 0 && await page.evaluate(() => localStorage.getItem('mp.c2.values')) === '0', 'Momentanwerte geschlossen, gemerkt');
  await page.uncheck('power-view .pw-raw-on');
  // Stoppen: ganzer Verlauf, Gesamtstatistik, kein Alarm mehr
  await page.evaluate(() => { window.c2.load = 0.8; });
  await page.waitForSelector('.pw-plot.pw-alarm', { timeout: 3000 });
  await page.waitForTimeout(1500);
  await page.click('power-view .pw-stop');
  await page.waitForSelector('.pw-ranges');
  const axis = () => page.evaluate(() => { const v = document.querySelector('power-view'); return { lim: v.board.axes[0].plotted.xlim, end: v.board.h.end(), n: v.board.axes[0].curves[0].x.length }; });
  const full = await axis();
  check(full.lim[0] < 0.1 && Math.abs(full.lim[1] - full.end) < 1e-6 && !/pw-alarm/.test(await cls()), `gestoppt: Verlauf von ${full.lim[0].toFixed(2)} bis ${full.end.toFixed(2)} s, Hintergrund neutral`);
  await page.waitForTimeout(500);
  check((await axis()).end === full.end && /Aufzeichnung gestoppt/.test(await page.textContent('power-view .can-bar')), 'es kommt nichts mehr dazu');
  // zwei Bereiche: ruhiger Anfang, Ende mit 0,8 A
  const span = async (from, to) => {
    const [x0, x1, y] = await page.evaluate(([from, to]) => { const v = document.querySelector('power-view'), p = v.board.axes[1].plotted, b = v.querySelector('canvas').getBoundingClientRect(); return [b.x + p.px(from), b.x + p.px(to), b.y + p.area.y + p.area.h * 0.93]; }, [from, to]);
    await page.click('.pw-range-add'); await page.mouse.move(x0, y); await page.mouse.down(); await page.mouse.move(x1, y, { steps: 5 }); await page.mouse.up();
  };
  await span(0.5, 2); await span(full.end - 1, full.end - 0.2);
  const part = (await page.locator('.pw-limits tr.pw-part').allTextContents()).map(x => x.replace(/\s+/g, ' ').trim());
  check(await page.locator('.pw-ranges tbody tr').count() === 3 && part.length === 6 && /Bereich 1.*\(0,0 %\)/.test(part[4]) && /Bereich 2.*\(100,0 %\)/.test(part[5]), `Bereiche getrennt: ${part[4]} | ${part[5]}`);
  await page.fill('.pw-ranges tbody tr:nth-child(2) .pw-name', 'Ruhe'); await page.press('.pw-ranges tbody tr:nth-child(2) .pw-name', 'Enter');
  const from = page.locator('.pw-ranges tbody tr').nth(1).locator('input[type=number]').first();
  await from.fill('1'); await from.press('Enter');
  check(/Ruhe/.test(await page.textContent('.pw-limits')) && await page.evaluate(() => document.querySelector('power-view').board.ranges[0].a === 1), 'Name und Beginn in der Tabelle geändert');
  check(!/ on\b/.test(await page.getAttribute('.pw-range-add', 'class')), 'Werkzeug nach dem Ziehen wieder aus');
  if (shots) await page.screenshot({ path: `${shots}/c2-bereiche.png` });
  const plot = await page.locator('power-view canvas').boundingBox();
  await page.mouse.move(plot.x + plot.width / 2, plot.y + 40); await page.mouse.wheel(0, -300); await page.mouse.wheel(0, -300); await page.waitForTimeout(300);
  const near = await axis();
  await page.click('power-view button:text-is("Alles zeigen")'); await page.waitForTimeout(300);
  check(near.lim[1] - near.lim[0] < full.end * 0.8 && Math.abs((await axis()).lim[1] - full.end) < 1e-6, 'Mausrad vergrößert, „Alles zeigen“ zurück');
  await page.locator('.pw-ranges tbody tr').nth(1).locator('button').click();
  check(await page.locator('.pw-ranges tbody tr').count() === 2, 'Bereich gelöscht');
  await page.click('power-view .pw-new');
  await page.waitForTimeout(500);
  check(await page.locator('.pw-ranges').count() === 0 && (await axis()).end < 3, 'neue Aufzeichnung ohne Bereiche');
  await page.check('power-view .pw-values-on');
  check(await page.isVisible('power-view .pw-values'), 'Momentanwerte wieder offen');
  await page.evaluate(() => window.c2.unplug());
  await logged('Verbindung zum C2 verloren');
  await has('nicht verbunden');
  check(true, 'abgezogen: Meldung, Messung bleibt stehen');
  await cmd('ALIENTEK C2').click();
  await has('Werte/s');
  await page.click('power-view button:text-is("Schließen")');
  await page.waitForSelector('power-view', { state: 'detached' });
  check(true, 'neu verbunden und geschlossen');
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  if (shots) await page.screenshot({ path: `${shots}/fehler.png` });
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
