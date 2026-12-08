// Übersicht bei großen Modellen im echten Browser: Dateiliste und Blockbibliothek ein- und ausblenden (◂ im Kopf,
// schmale Leiste zum Wiedereinblenden, Ribbon, Strg+B / Strg+Umschalt+B, gemerkt nach Neuladen), keine waagerechte
// Bildlaufleiste über der ganzen Oberfläche (das eingeklappte Eigenschaftenfenster lag rechts außerhalb) und
// das DFRS-Beispiel passt bei 1920 × 1080 mit mindestens 70 % auf den Schirm.
// Voraussetzung: npm run build
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4187, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const dfrs = readFileSync(resolve(import.meta.dirname, '../../examples/modelle/praktikum-dfrs-strecke.mpm.json'), 'utf8');
/** Elemente, die waagerecht scrollen (außer der Bibliothek, die senkrecht scrollt) */
const sideways = () => page.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX))
  .map(e => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`));
const zoom = () => page.evaluate(() => parseInt([...document.querySelectorAll('.sb-chip')].find(c => /%$/.test(c.textContent))?.textContent ?? '0'));
const shown = sel => page.evaluate(s => { const e = document.querySelector(s); return !!e && e.getBoundingClientRect().width > 40; }, sel);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Panels', { create: true }); });
  await page.goto('http://localhost:4187/');
  await page.evaluate(async text => {
    const d = await window.showDirectoryPicker(), w = await (await d.getFileHandle('dfrs.mpm.json', { create: true })).createWritable();
    await w.write(text); await w.close();
  }, dfrs);
  await page.click('start-page .sp-main');
  await page.dblclick('.pe-file[data-file="dfrs.mpm.json"] .pe-name');
  await page.waitForSelector('#diagram .blk');
  await page.waitForTimeout(500);

  check((await zoom()) >= 70, `DFRS-Beispiel eingepasst bei 1920 × 1080: ${await zoom()} % (mindestens 70 %)`);
  check((await sideways()).length === 0, `keine waagerechte Bildlaufleiste: ${JSON.stringify(await sideways())}`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  check((await sideways()).length === 0, `auch bei 1280 × 800 nicht: ${JSON.stringify(await sideways())}`);
  await page.setViewportSize({ width: 1920, height: 1080 });

  // Bibliothek: ◂ im Kopf, schmale Leiste, Strg+Umschalt+B, Ribbon-Knopf zeigt den Zustand
  check(await shown('.ma-palette'), 'Bibliothek beim ersten Start eingeblendet');
  await page.click('.ma-palette-head button');
  check(!(await shown('.ma-palette')) && await page.isVisible('.ma-palette-strip'), 'Bibliothek mit ◂ ausgeblendet, schmale Leiste „▸ Bibliothek“ bleibt');
  await page.click('.ma-palette-strip');
  check(await shown('.ma-palette'), 'Klick auf die Leiste blendet sie wieder ein');
  await page.click('#diagram', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+Shift+B');
  check(!(await shown('.ma-palette')), 'Strg+Umschalt+B blendet die Bibliothek aus');

  // Dateiliste: Strg+B, Ribbon-Knopf „Dateiliste“
  await page.keyboard.press('Control+B');
  check(!(await shown('project-explorer')) && await page.isVisible('.pe-strip'), 'Strg+B blendet die Dateiliste aus, Leiste „▸ Projekt“ bleibt');
  const width = () => page.evaluate(() => Math.round(document.querySelector('#diagram').getBoundingClientRect().width));
  check(await width() > 1920 - 2 * 26 - 20, `Zeichenfläche fast so breit wie das Fenster: ${await width()} px`);
  await page.click('.rb-tab:text-is("Start")'); // Start › Datei › Dateiliste
  await page.click('.rb-cmd:has-text("Dateiliste"), button:has-text("Dateiliste")');
  check(await shown('project-explorer'), 'Ribbon „Dateiliste“ blendet sie wieder ein');
  await page.click('.rb-cmd:has-text("Dateiliste"), button:has-text("Dateiliste")');

  // Gemerkt nach Neuladen: Bibliothek und Dateiliste aus
  await page.reload();
  await page.waitForSelector('.pe-strip');
  check(!(await shown('project-explorer')), 'Dateiliste bleibt nach Neuladen ausgeblendet');
  await page.click('.pe-strip');
  await page.dblclick('.pe-file[data-file="dfrs.mpm.json"] .pe-name');
  await page.waitForSelector('#diagram .blk');
  check(!(await shown('.ma-palette')) && await page.isVisible('.ma-palette-strip'), 'Bibliothek bleibt nach Neuladen ausgeblendet');
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
