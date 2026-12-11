// Modus CANopen im echten Browser: Messung anlegen (Start ▸ Neu ▸ CAN-Messung, Modus CANopen), virtuelle Factory Control Unit dazu, Start,
// Knoten meldet sich, NMT Start an alle (mit Nachfrage), SDO lesen aus dem Objektverzeichnis, Trace-Spalte CANopen.
// Voraussetzung: npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4184, shots = process.env.CAN_SHOTS;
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

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Co', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await tab('Start').click();
  check(await cmd('CAN-Messung').isEnabled(), 'Start ▸ Neu ▸ CAN-Messung bereit');
  await cmd('CAN-Messung').click();
  await page.waitForSelector('dialog[open] input');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('can-app');
  check(await page.locator('.rb-tab-ctx').allTextContents().then(t => t.join() === 'Trace'), 'Kontextreiter Trace ganz rechts');
  await tab('CAN').click();
  await cmd('CANopen').click();
  await page.waitForSelector('canopen-view');
  const ctx = await page.$$eval('.rb-tab', ts => ts.map(t => t.textContent.trim()));
  check(ctx.at(-1) === 'CANopen' && !ctx.includes('Trace'), `Kontextreiter CANopen statt Trace (${ctx.join(', ')})`);
  check((await page.textContent('canopen-view')).includes('kein CANopen-Netz'), 'neue Messung ohne Netz');

  await tab('CANopen').click();
  await cmd('Virtuelle FCU').click();
  await page.waitForFunction(() => document.querySelector('canopen-view .co-nodes')?.textContent.includes('32 (20h)'));
  check(true, 'virtuelle FCU als Knoten 32 eingetragen');
  await tab('CAN').click();
  await cmd('Start').click();
  await page.waitForFunction(() => document.querySelector('canopen-view .co-nodes')?.textContent.includes('Pre-Operational'));
  check(true, 'Boot-up: Knoten Pre-Operational');
  if (shots) await page.screenshot({ path: `${shots}/can-reiter.png`, clip: { x: 0, y: 0, width: 1440, height: 320 } });

  await tab('CANopen').click();
  await cmd('Start').click();
  await confirm('Senden');
  await page.waitForFunction(() => document.querySelector('canopen-view .co-nodes')?.textContent.includes('Operational') && !document.querySelector('canopen-view .co-nodes')?.textContent.includes('Pre-Operational'), null, { timeout: 5000 });
  check(true, 'NMT Start an alle: Operational');

  // Objektverzeichnis: 1018h aufklappen, Produktcode lesen
  const row1018 = page.locator('canopen-view .co-obj', { hasText: '1018h' });
  await row1018.locator('.co-twist').click();
  const product = page.locator('canopen-view tr', { hasText: '1018h:02h' });
  await product.locator('button:text-is("lesen")').click();
  await page.waitForFunction(() => [...document.querySelectorAll('canopen-view tr')].some(tr => tr.textContent.includes('1018h:02h') && tr.textContent.includes('4604757')));
  check(true, 'SDO lesen 1018h:02 = 00464355h (4604757)');
  check(await product.locator('button:text-is("schreiben")').isDisabled(), 'nur lesbares Objekt: schreiben gesperrt');
  const name = page.locator('canopen-view .co-obj', { hasText: '1008h' });
  await name.locator('button:text-is("lesen")').click();
  await page.waitForFunction(() => [...document.querySelectorAll('canopen-view .co-obj')].some(tr => tr.textContent.includes('1008h') && tr.textContent.includes('Factory Control Unit')));
  check(true, 'SDO segmentiert: 1008h Gerätename');
  await page.waitForFunction(() => document.querySelector('canopen-view .co-pdo')?.textContent.includes('TIMER_TICK'));
  check(true, 'PDO-Werte der FCU (TIMER_TICK)');
  if (shots) await page.screenshot({ path: `${shots}/canopen-app.png` });

  // Trace mit Spalte CANopen
  await tab('CAN').click();
  await cmd('Trace').click();
  check(await tab('Trace').isVisible(), 'Modus Trace: Kontextreiter Trace');
  await page.waitForSelector('can-app .ca-trace th:text-is("CANopen")');
  await page.waitForFunction(() => [...document.querySelectorAll('can-app .ca-trace tbody tr')].some(tr => tr.textContent.includes('Heartbeat Knoten 32: Operational')));
  const texts = await page.$$eval('can-app .ca-trace tbody tr', trs => trs.map(tr => tr.textContent));
  check(texts.some(t => t.includes('TPDO3 Knoten 32: CAN_TX_COUNT=')), 'Trace: TPDO mit Werten aus der EDS');
  check(texts.some(t => t.includes('SDO-Antwort von Knoten 32')) && texts.some(t => t.includes('Boot-up') || t.includes('NMT Start')), 'Trace: SDO und NMT benannt');
} catch (e) {
  check(false, e.stack ?? String(e));
} finally {
  await browser.close();
  await (dev ? server.close() : server.close?.());
  if (dev) process.exit(failed ? 1 : 0);
  else { server.httpServer?.close(); process.exit(failed ? 1 : 0); }
}
