// Oszilloskop im echten Browser: nachgebildete Signale, Bedienung, 3D-Spektrum (docs/oszilloskop.md).
// Voraussetzung: npm run build. SHOTS=<Ordner> speichert Bilder (SCALE=2 für doppelte Auflösung).
import { launch } from './browser.mjs';
import { preview } from 'vite';

const port = 4198, shots = process.env.SHOTS;
const server = await preview({ preview: { port, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: Number(process.env.SCALE) || 1 });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const shot = async (name, what) => { if (shots) await (what ? page.locator(what) : page).screenshot({ path: `${shots}/${name}.png` }); };
/** Farbige (nicht graue) Bildpunkte im 3D-Bild: Anteil der Fläche, die das Spektrum zeigt */
const colored = () => page.evaluate(() => {
  const c = document.querySelector('.osc-3d canvas'), o = document.createElement('canvas'); o.width = 200; o.height = 120;
  const g = o.getContext('2d'); g.drawImage(c, 0, 0, 200, 120);
  const d = g.getImageData(0, 0, 200, 120).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 60) n++;
  return n / 24000;
});

try {
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('.rb-tab');
  check(await page.evaluate(() => !performance.getEntriesByType('resource').some(r => /spectrum3d/.test(r.name))), 'three.js wird nicht beim Start geladen');
  await page.getByRole('tab', { name: 'Apps', exact: true }).click();
  await page.locator('.rb-cmd:visible', { has: page.locator('.rb-label:text-is("Oszilloskop")') }).click();
  await page.waitForSelector('osc-view .osc-3d canvas');
  await page.click('.osc-start');
  await page.waitForFunction(() => window.mp.osc.frame?.triggered && window.mp.osc.peak);
  check(true, `Motorhochlauf: ${(await page.textContent('.osc-ch')).replace(/\s+/g, ' ').trim().slice(-90)}`);
  // Verlauf 5 s und warten, bis er gefüllt ist: Die farbige Fläche hängt davon ab, wie viele Zeilen da sind (von oben sind die
  // Grate schmal), und auf langsamen Rechnern kommen die Zeilen seltener. Für die Bilder 10 s und der Hochlauf am oberen Ende.
  await page.evaluate(short => {
    const o = window.mp.osc, f = o.onRow;
    if (short) { o.spec = { ...o.spec, seconds: 5 }; o.changed(); }
    window.rows = 0; o.onRow = r => { window.rows++; f(r); };
  }, !shots);
  await page.waitForFunction(() => window.rows >= 160, null, { timeout: 60_000 });
  if (shots) await page.waitForFunction(() => { const c = performance.now() / 1000 % 14; return c > 9.7 && c < 10; }, null, { timeout: 20000, polling: 50 });
  const share = await colored();
  check(share > 0.05, `3D-Spektrum gezeichnet (${(100 * share).toFixed(0)} % der Fläche farbig)`);
  await page.click('.osc-run');
  await page.waitForFunction(() => !window.mp.osc.running);
  await shot('oszilloskop-hochlauf');
  await page.click('.osc-layout button:text-is("3D-Spektrum")');
  await page.waitForTimeout(400);
  await shot('oszilloskop-3d', '.osc-3d');
  for (const v of ['Vorn', 'Oben', 'Schräg']) { await page.click(`.osc-spec button:text-is("${v}")`); await page.waitForTimeout(200); await shot(`oszilloskop-${v.toLowerCase()}`); const c = await colored(); check(c > 0.03, `Ansicht ${v} (${(100 * c).toFixed(1)} % farbig)`); }
  await page.click('.osc-layout button:text-is("Beide")');
  await page.click('.osc-run');
  // Bedienung in der Zeitdarstellung
  const box = await page.locator('.osc-time canvas').boundingBox(), o = f => page.evaluate(f);
  const tdiv = await o(() => window.mp.osc.tdiv);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel(0, 100);
  await page.waitForFunction(t => window.mp.osc.tdiv > t, tdiv);
  const drag = async (x, y, dx, dy) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 4 }); await page.mouse.up(); };
  await drag(box.x + box.width / 2, box.y + 100, box.width / 5, 0);
  check(Math.abs(await o(() => window.mp.osc.hpos) - 2) < 0.1, 'Mausrad: Zeit/div; Ziehen: Trigger zwei Teilungen verschoben');
  const level = await o(() => window.mp.osc.trigger.level);
  await drag(box.x + box.width - 8, box.y + 200, 0, -box.height / 16);
  check(Math.abs(await o(() => window.mp.osc.trigger.level) - level - 1) < 0.1, 'Triggerpegel am rechten Rand gezogen');
  for (const [k, name] of [[1, 'pwm'], [2, 'fm'], [3, 'rechteck']]) {
    await page.evaluate(k => { const s = document.querySelector('.osc-demo'); s.selectedIndex = k; s.dispatchEvent(new Event('change')); }, k);
    await page.waitForFunction(() => window.mp.osc.frame?.triggered && window.mp.osc.peak);
    // Nach dem Wechsel ist der Verlauf leer und füllt sich Zeile für Zeile
    let share = 0;
    for (const end = Date.now() + 8000; share <= 0.01 && Date.now() < end; await page.waitForTimeout(100)) share = await colored();
    check(share > 0.01, `Demo ${name}: Spitze ${(await page.textContent('.osc-peak')).trim()}`);
    await shot(`oszilloskop-${name}`);
  }
  await page.selectOption('.osc-mode', { label: 'Einzeln' });
  await page.waitForFunction(() => !window.mp.osc.running);
  check(true, 'Einzelaufnahme hält an');
  await page.click('button:text-is("In den Workspace")');
  await page.waitForFunction(() => window.mp.log().some(e => /osz_CH1, osz_CH2/.test(e.text)));
  await page.click('osc-view button:text-is("Schließen")');
  await page.waitForSelector('osc-view', { state: 'detached' });
  check(await page.evaluate(() => !window.mp.osc.running && window.mp.log().every(e => e.level !== 'error')), 'geschlossen, keine Fehler');
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  await shot('fehler');
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
