// Nordic PPK2 im echten Browser mit nachgebildetem Gerät, 100 000 Messwerte/s (docs/ppk2.md).
// Voraussetzung: npm run build. SHOTS=<Ordner> speichert Bilder.
import { launch } from './browser.mjs';
import { preview } from 'vite';
import { readFileSync } from 'node:fs';

const port = 4198, shots = process.env.SHOTS;
const server = await preview({ preview: { port, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.getByRole('tab', { name, exact: true });
const cmd = name => page.locator('.rb-cmd:visible', { has: page.locator(`.rb-label:text-is("${name}")`) });
const logged = text => page.waitForFunction(t => window.mp.log().some(e => e.text.includes(t)), text, { timeout: 10000 });

/** Ruhestrom 10 µA; alle 50 ms 5 ms lang 20 mA, dabei D0 high. Ohne Ausgang kein Strom. */
function fakePpk2() {
  const p = window.ppk = { sent: [], cancel: true, on: false }; let out, timer, n = 0, t0;
  const R = [1000, 100, 10, 1, 0.05], meta = 'Calibrated: 1\n' + R.map((r, k) => `R${k}: ${r}\nGS${k}: 0\nGI${k}: 1\nO${k}: 0\n`).join('') + 'HW: 1\nEND\n';
  const word = k => { const hot = p.on && k % 5000 >= 4500, i = p.on ? hot ? 0.02 : 1e-5 : 0, r = hot ? 2 : 0; return ((hot ? 1 : 0) << 24 | (k & 63) << 18 | r << 14 | Math.round(i * R[r] * 163840 / 1.8 / 4)) >>> 0; };
  const port = {
    getInfo: () => ({ usbVendorId: 0x1915, usbProductId: 0xc00a }), setSignals: async () => {}, close: async () => { clearInterval(timer); },
    open: async o => { p.buffer = o.bufferSize; port.readable = new ReadableStream({ start(c) { out = c; } }); port.writable = new WritableStream({ write(b) {
      p.sent.push([...b]);
      if (b[0] === 0x19) out.enqueue(new TextEncoder().encode(meta));
      if (b[0] === 0x0c) p.on = !!b[1];
      if (b[0] === 7) clearInterval(timer);
      if (b[0] === 6) { n = 0; t0 = performance.now(); timer = setInterval(() => { const to = Math.floor((performance.now() - t0) * 100), v = new DataView(new ArrayBuffer((to - n) * 4)); for (let k = 0; n < to; k += 4) v.setUint32(k, word(n++), true); out.enqueue(new Uint8Array(v.buffer)); }, 10); }
    } }); },
  };
  p.unplug = () => { clearInterval(timer); out.error(new Error('The device has been lost.')); };
  let granted = false;
  Object.defineProperty(navigator, 'serial', { value: { addEventListener() {}, getPorts: async () => granted ? [port] : [], requestPort: async o => { p.filters = o.filters; if (p.cancel) throw new DOMException('Abbruch', 'NotFoundError'); granted = true; return port; } } });
}

try {
  await page.addInitScript(fakePpk2);
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('.rb-tab');
  await tab('Apps').click();
  await cmd('Power Profiler (PPK2)').click();
  await logged('Kein PPK2 ausgewählt');
  check(await page.isVisible('ppk2-view'), 'Auswahl abgebrochen: Ansicht offen, Hinweis');
  await page.evaluate(() => { window.ppk.cancel = false; });
  await tab('Hardware').click();
  await cmd('Nordic PPK2').click();
  await logged('PPK2 verbunden, Ausgang aus');
  check(await page.evaluate(() => !window.ppk.on && window.ppk.buffer >= 1 << 20), 'verbunden, Ausgang aus, großer Puffer');
  await page.click('.ppk-run'); await page.click('.ppk-power');
  check(await page.isDisabled('.ppk-volt') && await page.isDisabled('.ppk-mode'), 'Spannung und Betriebsart gesperrt');
  await page.waitForTimeout(4000);
  if (shots) await page.screenshot({ path: `${shots}/ppk2.png` });
  const row = await page.textContent('.ppk-stats tbody tr');
  check(/330 µJ|33\d µJ|32\d µJ/.test(row), `Energie je Ereignis um 330 µJ: ${row.replace(/\s+/g, ' ')}`);
  const head = await page.textContent('ppk2-view .can-bar');
  check(/(9[5-9]|10[0-5]) 000 Werte\/s/.test(head) && !/aufgefüllt/.test(head), `Rate und keine Lücken: ${/\d+ 000 Werte\/s/.exec(head)}`);
  await page.click('.ppk-stats tbody tr');
  await page.waitForSelector('.ppk-list');
  await page.click('.ppk-run');
  await page.click('.ppk-list tbody tr');
  await page.waitForFunction(() => /Auswahl\s*5 ms/.test(document.querySelector('.ppk-part').textContent));
  check(/Energie\s*3[23]\d(,\d)? µJ/.test(await page.textContent('.ppk-part')), 'Klick auf ein Ereignis wählt es aus, Kennzahlen stimmen');
  if (shots) await page.screenshot({ path: `${shots}/ppk2-ereignis.png` });
  const canvas = await page.locator('ppk2-view canvas').boundingBox(), mid = canvas.y + canvas.height / 3;
  await page.mouse.move(canvas.x + 300, mid); await page.mouse.down(); await page.mouse.move(canvas.x + 600, mid, { steps: 4 }); await page.mouse.up();
  check(!/Auswahl\s*5 ms/.test(await page.textContent('.ppk-part')) && /Auswahl/.test(await page.textContent('.ppk-part')), 'Ziehen wählt einen Ausschnitt');
  await page.mouse.wheel(0, 300);
  // Messlinien bei angehaltener Messung
  await page.click('ppk2-view button:text-is("Messen"):has(svg)');
  check(/Messlinien.*t₁.*Strom/s.test(await page.textContent('ppk2-view .pw-measure')), 'zwei Messlinien mit Werten, Ladung, Energie');
  await page.click('ppk2-view button:text-is("Messen"):has(svg)');
  // Linien: 5 mA liegt zwischen Ruhestrom und Ereignis
  await page.click('.ppk-run');
  await page.waitForTimeout(500);
  for (const [name, y] of [['Grenzlinie', 0.3], ['Alarmlinie', 0.5]]) {
    const box = await page.locator('ppk2-view canvas').boundingBox();
    await page.click(`ppk2-view button:text-is("${name}")`);
    await page.mouse.click(box.x + 300, box.y + box.height * y);
    const input = page.locator('.pw-limits tbody tr').last().locator('input');
    await input.fill(name === 'Alarmlinie' ? '30' : '5'); await input.press('Enter');
  }
  await page.waitForTimeout(1500);
  const signal = () => page.getAttribute('ppk2-view .pw-plot', 'class');
  check(!/pw-alarm/.test(await signal()), 'Alarm über 30 mA: ruhig bei 20 mA');
  const alarm = page.locator('.pw-limits tbody tr').last().locator('input');
  await alarm.fill('15'); await alarm.press('Enter');
  await page.waitForSelector('ppk2-view .pw-plot.pw-alarm');
  await logged('Alarm: Strom 20 mA über 15 mA');
  check(true, 'Alarm über 15 mA: rot, Meldung');
  if (shots) await page.screenshot({ path: `${shots}/ppk2-alarm.png` });
  const limit = (await page.locator('.pw-limits tbody tr').first().textContent()).replace(/\s+/g, ' ');
  check(/\((9|10),\d %\)/.test(limit) && /5,0\d ms/.test(limit) && /20 mA/.test(limit), `Statistik 10 % darüber, längste 5 ms: ${limit.slice(-80)}`);
  for (const kind of ['step', 'envelope']) {
    await page.selectOption('ppk2-view .pw-filter', kind);
    await page.waitForTimeout(700);
    if (shots) await page.screenshot({ path: `${shots}/ppk2-${kind}.png` });
  }
  const speed = await page.textContent('ppk2-view .can-bar');
  check(/(9[5-9]|10[0-5]) 000 Werte\/s/.test(speed) && !/aufgefüllt/.test(speed), 'Filter und Linien halten 100 000 Werte/s mit');
  await page.selectOption('ppk2-view .pw-filter', 'none');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('mp.ppk2.lines'))[0].map(l => `${l.role} ${l.y}`).join()) === 'limit 5,alarm 15', 'Linien gemerkt, getrennt vom C2');
  await page.click('.ppk-run');
  await page.waitForSelector('ppk2-view .pw-ranges');
  const lim = await page.evaluate(() => { const v = document.querySelector('ppk2-view'); return [...v.board.axes[0].plotted.xlim, v.board.h.end()]; });
  check(lim[0] === 0 && lim[1] === lim[2] && !/pw-alarm/.test(await signal()), `gestoppt: ganze Aufzeichnung (${lim[2].toFixed(2)} s), Hintergrund neutral`);
  // ein Bereich aus der Auswahl, einer gezogen
  const area = await page.evaluate(() => { const v = document.querySelector('ppk2-view'), a = v.board.axes[0].plotted.area, b = v.querySelector('canvas').getBoundingClientRect(); return [b.x + a.x, b.y + a.y + a.h * 0.85, a.w]; });
  const pull = async (a, b) => { await page.mouse.move(area[0] + area[2] * a, area[1]); await page.mouse.down(); await page.mouse.move(area[0] + area[2] * b, area[1], { steps: 4 }); await page.mouse.up(); };
  await pull(0.2, 0.4); await page.click('ppk2-view .pw-range-add');
  await page.click('ppk2-view button:text-is("Alles zeigen")');
  await page.click('ppk2-view .pw-range-add'); await pull(0.5, 0.9);
  const ranges = (await page.locator('ppk2-view .pw-ranges tbody tr').allTextContents()).map(x => x.replace(/\s+/g, ' ').trim()), parts = await page.locator('ppk2-view tr.pw-part').allTextContents();
  check(ranges.length === 3 && parts.length === 4 && parts.every(x => /\((9|10|11),\d %\)/.test(x)), `zwei Statistikbereiche: ${ranges[2]}`);
  if (shots) await page.screenshot({ path: `${shots}/ppk2-bereiche.png` });
  await page.click('ppk2-view .pw-values-off');
  check(await page.locator('ppk2-view .pw-values').count() === 0, 'Momentanwerte geschlossen');
  await page.check('ppk2-view .pw-values-on');
  for (const [label, name, line] of [['Strom als CSV', /^ppk2-strom-.*csv$/, /^t_s;I_A;D0/], ['Ereignisse als CSV', /^ppk2-ereignisse-.*csv$/, /^Eingang;Name/]]) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(`ppk2-view button:text-is("${label}")`)]);
    const text = readFileSync(await file.path(), 'utf8');
    check(name.test(file.suggestedFilename()) && line.test(text) && text.split('\n').length > 10, `${file.suggestedFilename()}: ${text.split('\n').length - 2} Zeilen`);
  }
  await page.click('.ppk-power');
  await page.fill('.ppk-volt', '5'); await page.press('.ppk-volt', 'Enter');
  await page.click('.ppk-power:text("5 V")');
  await page.getByText('5 V einschalten?').waitFor();
  check(await page.evaluate(() => !window.ppk.on), '5 V: erst Rückfrage');
  await page.keyboard.press('Escape');
  await page.click('.ppk-run');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.ppk.unplug());
  await logged('Verbindung zum PPK2 verloren');
  check(true, 'abgezogen: Meldung');
  await cmd('Nordic PPK2').click();
  await page.waitForFunction(() => /PPK2\s+verbunden/.test(document.querySelector('ppk2-view').textContent));
  await page.click('ppk2-view button:text-is("Schließen")');
  await page.waitForSelector('ppk2-view', { state: 'detached' });
  check(await page.evaluate(() => JSON.stringify(window.ppk.sent.slice(-2)) === '[[7],[12,0]]'), 'neu verbunden ohne Auswahl, beim Schließen Ausgang aus');
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  if (shots) await page.screenshot({ path: `${shots}/fehler.png` });
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
