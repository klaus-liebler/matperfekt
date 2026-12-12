// Modus ISOBUS im echten Browser an der virtuellen Feldspritze: teilnehmen, Fehler lesen und löschen, Task Controller, Sollwert.
// Voraussetzung: npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4186, shots = process.env.CAN_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.getByRole('tab', { name, exact: true });
const cmd = name => page.locator('.rb-cmd:visible', { has: page.locator(`.rb-label:text-is("${name}")`) });
const confirm = async label => { await page.waitForSelector('dialog[open]'); await page.click(`dialog[open] button:text-is("${label}")`); };
const has = (sel, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, text]);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Isobus', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await tab('Start').click();
  await cmd('CAN-Messung').click();
  await page.waitForSelector('dialog[open] input');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('can-app');
  await tab('CAN').click();
  await cmd('ISOBUS').click();
  await page.waitForSelector('isobus-view');
  await tab('ISOBUS').click();
  check(await cmd('Teilnehmen').isDisabled(), 'ohne Messung keine Teilnahme');
  await cmd('Virtuelle Feldspritze').click();
  await tab('CAN').click();
  await cmd('Start').click();
  await tab('ISOBUS').click();
  await cmd('Teilnehmen').click();
  await has('isobus-view .ib-members', 'Feldspritze 24 m');
  check((await page.textContent('isobus-view .ib-members')).includes('Pflanzenschutzspritze, Mengenregelung'), 'Teilnehmer mit Gerät und Produkt');
  await page.click('isobus-view .ib-members tr:has-text("80h")');
  await cmd('Fehler lesen').click();
  await has('isobus-view .ib-faults', '520194');
  check((await page.textContent('isobus-view .ib-faults')).includes('Spannung zu hoch'), 'aktive und frühere Fehler gelesen');
  await cmd('TC starten').click();
  await confirm('Starten');
  await has('isobus-view .ib-values', '200,0 l/ha');
  check(true, 'Task Controller: Spritze angemeldet, Sollmenge 200,0 l/ha');
  if (shots) await page.screenshot({ path: `${shots}/can-isobus.png` });
  await page.click('isobus-view .ib-values button:text-is("Einstellen")');
  await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', '150');
  await confirm('Weiter');
  await page.waitForFunction(() => document.querySelector('dialog[open]')?.textContent.includes('150,0 l/ha'));
  check((await page.textContent('dialog[open]')).includes('200,0 l/ha → 150,0 l/ha'), 'Nachfrage nennt alten und neuen Wert');
  await confirm('Senden');
  await has('isobus-view .ib-values', '150,0 l/ha');
  check(true, 'Sollwert gesetzt und zurückgelesen');
  const section = n => page.locator('isobus-view .ib-section').nth(n - 1);
  check(await section(2).isDisabled(), 'Teilbreiten: von Hand gestellt nicht schaltbar');
  await page.click('isobus-view .ib-boom button:text-is("Auf Automatik")');
  await confirm('Automatik');
  await has('isobus-view .ib-auto', 'Automatik');
  await page.waitForFunction(() => !document.querySelectorAll('isobus-view .ib-section')[1].disabled);
  await section(2).click();
  await page.waitForFunction(() => document.querySelector('dialog[open]')?.textContent.includes('Abschnitt 2: an → aus'));
  check((await section(2).textContent()).includes('an'), 'Teilbreiten: vor der Bestätigung ändert sich nichts');
  await confirm('Ausschalten');
  await page.waitForFunction(() => document.querySelectorAll('isobus-view .ib-section')[1].textContent.includes('aus'));
  check((await page.locator('isobus-view .ib-section.ib-s1').count()) === 5, 'Teilbreiten: Abschnitt 2 aus, die anderen fünf bleiben an');
  if (shots) await page.screenshot({ path: `${shots}/can-isobus-teilbreiten.png` });
  await cmd('Aktive löschen').click();
  await confirm('Löschen');
  await page.waitForFunction(() => { const t = document.querySelector('isobus-view .ib-faults')?.textContent; return t?.includes('520194') && !t.includes('520192'); });
  check(true, 'aktive Fehler gelöscht, frühere bleiben');
  await cmd('Verlassen').click();
  await has('isobus-view .ib-state', 'nimmt nicht teil');
  check(true, 'Teilnahme beendet');
} catch (e) {
  check(false, e.stack ?? String(e));
} finally {
  await browser.close();
  await (dev ? server.close() : server.close?.());
  if (!dev) server.httpServer?.close();
  process.exit(failed ? 1 : 0);
}
