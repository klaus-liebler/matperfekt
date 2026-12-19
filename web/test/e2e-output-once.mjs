// Jeder Hardware-Ausgang nur einmal je Modell, im echten Browser: Einfügen, Duplizieren und Pinauswahl werden abgelehnt.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4196, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const outputs = () => page.evaluate(() => window.mp.model.blocks.filter(b => b.type === 'DigitalOut').map(b => `${b.id}:${b.params.Pin}`).join(' '));
/** Text des Meldungsfensters; schließt es */
const message = async () => {
  await page.waitForSelector('dialog[open]:not(.mp-loading)', { timeout: 5000 });
  const t = await page.textContent('dialog[open]:not(.mp-loading)');
  await page.click('dialog[open]:not(.mp-loading) button:last-of-type');
  await page.waitForFunction(() => !document.querySelector('dialog[open]:not(.mp-loading)'));
  return t;
};
const TOP = 'Modell enthält bereits eine Instanz dieses Ausgangs!';

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Ausgang', { create: true }); });
  await page.goto('http://localhost:4196/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await page.locator('.rb-cmd', { has: page.locator('.rb-label:text-is("Modell")') }).click();
  await page.fill('dialog[open] input', 'Ausgang');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForFunction(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation', null, { timeout: 60000 });
  await page.evaluate(() => window.mp.run());
  await page.waitForFunction(() => !document.querySelector('dialog.mp-loading[open]'), null, { timeout: 60000 });

  await page.fill('.ma-palette input', 'Digitaler Ausgang');
  const item = '.ma-item[data-type="DigitalOut"]';
  await page.dblclick(item);
  const first = await outputs();
  await page.dblclick(item);
  let t = await message();
  check(t.includes(TOP) && await outputs() === first, `Bibliothek: zweiter Ausgang am selben Pin abgelehnt (${await outputs()})`);

  const id = first.split(':')[0];
  await page.evaluate(id => { window.mp.editor.select({ kind: 'block', id }); window.mp.editor.duplicate(); }, id);
  t = await message();
  check(t.includes(TOP) && await outputs() === first, 'Duplizieren abgelehnt');

  // Anderer Pin am ersten Block: Dann passt ein zweiter hinein; seine Pinauswahl lässt den belegten Pin nicht zu
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), id);
  await page.selectOption('select.ma-pin', '5');
  await page.dblclick(item);
  const two = await outputs();
  check(/:5 .*:1$/.test(two), `Nach dem Wechsel auf Pin 5 geht ein zweiter Ausgang (${two})`);
  await page.selectOption('select.ma-pin', '5');
  t = await message();
  check(t.includes(TOP) && await outputs() === two, 'Pinauswahl: belegter Pin abgelehnt');
  check(await page.$eval('select.ma-pin', s => s.value) === '1', 'Die Auswahl zeigt wieder den alten Pin, der Block bleibt markiert');

  // Vorhandene Instanz im Submodell
  await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model, b = m.blocks.filter(b => b.type === 'DigitalOut')[1];
    e.addBlock('Submodel', 300, 300);
    const s = e.model.blocks.at(-1);
    e.model.blocks.splice(e.model.blocks.findIndex(x => x.id === b.id), 1);
    s.sub.blocks.push(b); s.id = 'Antrieb'; e.onChange();
  });
  await page.dblclick(item);
  t = await message();
  check(t.includes('Modell enthält bereits eine Instanz dieses Ausgangs im Submodell Antrieb!'), `Meldung nennt das Submodell: ${t.trim()}`);
} catch (e) {
  check(false, `Ausnahme: ${e.message}`);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
