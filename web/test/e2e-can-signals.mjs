// Modi Senden und Signale der CAN-Messung im echten Browser: Sendeliste mit DBC, zyklisch senden, Verläufe, Daten-Inspektor.
// Voraussetzung: npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4187, shots = process.env.CAN_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.getByRole('tab', { name, exact: true });
const cmd = name => page.locator('.rb-cmd:visible', { has: page.locator(`.rb-label:text-is("${name}")`) });
const has = (sel, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, text]);
const DBC = `BU_: Motor
BO_ 256 Motor: 8 Motor
 SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Motor
 SG_ Gang : 24|4@1+ (1,0) [0|15] "" Motor
VAL_ 256 Gang 0 "Leerlauf" 3 "Dritter" ;
`;

try {
  await page.addInitScript(dbc => {
    window.showDirectoryPicker = async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Signale', { create: true });
      const w = await (await dir.getFileHandle('motor.dbc', { create: true })).createWritable();
      await w.write(dbc); await w.close();
      return dir;
    };
  }, DBC);
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await tab('Start').click();
  await cmd('CAN-Messung').click();
  await page.waitForSelector('dialog[open] input');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('can-app');
  await page.selectOption('can-app .ca-channels select[title^="DBC"]', 'motor.dbc');
  await tab('CAN').click();
  await cmd('Senden').click();
  await page.waitForSelector('tx-view');
  await tab('Senden').click();
  await cmd('Neue Zeile').click();
  await page.waitForSelector('tx-view .tx-msg');
  await page.selectOption('tx-view .tx-msg', 'Motor');
  await page.fill('tx-view [data-signal=Drehzahl]', '1000');
  await page.press('tx-view [data-signal=Drehzahl]', 'Enter');
  await has('tx-view .tx-row', '100#A00F000000000000');
  await page.selectOption('tx-view .tx-signals select', '3');
  await has('tx-view .tx-row', '100#A00F000300000000');
  check(true, 'Botschaft aus Signalwerten: 100#A00F000300000000');
  check(await cmd('Zyklisch senden').isDisabled(), 'ohne Messung wird nicht gesendet');
  await tab('CAN').click();
  await cmd('Start').click();
  await tab('Senden').click();
  await page.waitForTimeout(400);
  check((await page.textContent('tx-view .tx-count')) === '0', 'Start allein sendet nichts');
  await cmd('Zyklisch senden').click();
  await page.waitForFunction(() => +document.querySelector('tx-view .tx-count').textContent >= 5);
  check(true, 'zyklisch gesendet');
  if (shots) await page.screenshot({ path: `${shots}/can-senden.png` });
  await tab('CAN').click();
  await cmd('Signale').click();
  await page.waitForSelector('signals-view');
  await page.fill('signals-view .sg-search', 'drehz');
  await page.click('signals-view .sg-list label:has-text("Motor.Drehzahl")');
  await page.fill('signals-view .sg-search', 'buslast');
  await page.click('signals-view .sg-list label:has-text("Buslast")');
  await page.fill('signals-view .sg-search', '');
  await page.waitForFunction(() => /Motor\.Drehzahl\s*1\.000 1\/min/.test(document.querySelector('signals-view .sg-values')?.textContent ?? ''));
  check(true, 'Verlauf mit Wert 1.000 1/min');
  await page.waitForTimeout(2500);
  const load = await page.evaluate(() => [...document.querySelectorAll('signals-view .sg-values tr')].find(r => r.textContent.includes('Buslast')).children[1].textContent);
  check(parseFloat(load.replace(',', '.')) > 0.1 && parseFloat(load.replace(',', '.')) < 1, `Buslast ${load.trim()}`);
  const at = () => page.evaluate(() => [...document.querySelectorAll('signals-view .sg-values tr')].find(r => r.textContent.includes('Drehzahl')).children[2].textContent);
  await page.click('signals-view canvas', { position: { x: 180, y: 100 } });
  await has('signals-view .sg-values', 'bei ');
  const inside = await at();
  await page.click('signals-view canvas', { position: { x: 800, y: 100 } });
  await page.waitForTimeout(300);
  check(inside === '1.000' && await at() === '–', `Messlinie: Wert ${inside}, hinter den Daten keiner`);
  if (shots) await page.screenshot({ path: `${shots}/can-signale.png` });
  await tab('Signale').click();
  const row = name => page.locator('signals-view .sg-values tbody tr', { hasText: name });
  await row('Drehzahl').locator('.sg-cell select').selectOption('rund');
  await row('Drehzahl').locator('[data-field=max]').fill('4000');
  await row('Drehzahl').locator('[data-field=max]').press('Enter');
  await row('Buslast').locator('.sg-cell select').selectOption('balken');
  await page.fill('signals-view .sg-search', 'gang');
  await page.click('signals-view .sg-list label:has-text("Motor.Gang")');
  await page.fill('signals-view .sg-search', '');
  await row('Gang').locator('.sg-cell select').first().selectOption('lampe');
  await page.waitForSelector('signals-view .gg-lampe.on');
  const texts = await page.$$eval('signals-view .sg-gauge', e => e.map(x => x.textContent.replace(/\s+/g, ' ')));
  check(texts.length === 3 && texts[0].includes('4.000') && texts[0].includes('1.000 1/min'), `Rundinstrument, Balken, Lampe (${texts[0].trim()})`);
  if (shots) await page.screenshot({ path: `${shots}/can-anzeigen.png` });
  const [pop] = await Promise.all([page.waitForEvent('popup'), cmd('Abdocken').click()]);
  await pop.waitForSelector('signals-view canvas');
  check(await pop.locator('.sg-gauge').count() === 3 && await page.locator('signals-view canvas').count() === 0, 'Anzeigen und Diagramm im eigenen Fenster');
  await tab('CAN').click();
  await cmd('Senden').click();
  await page.fill('tx-view [data-signal=Drehzahl]', '2500');
  await page.press('tx-view [data-signal=Drehzahl]', 'Enter');
  await pop.waitForFunction(() => document.querySelector('.gg-rund .gg-value')?.textContent.includes('2.500'));
  check(true, 'das Fenster läuft in einem anderen Modus weiter');
  if (shots) await pop.screenshot({ path: `${shots}/can-fenster.png` });
  await page.fill('tx-view [data-signal=Drehzahl]', '1000');
  await page.press('tx-view [data-signal=Drehzahl]', 'Enter');
  await pop.waitForFunction(() => document.querySelector('.gg-rund .gg-value')?.textContent.includes('1.000'));
  await tab('CAN').click();
  await cmd('Signale').click();
  await tab('Signale').click();
  await Promise.all([pop.waitForEvent('close'), cmd('Andocken').click()]);
  await page.waitForSelector('signals-view canvas');
  check(await cmd('Abdocken').count() === 1, 'angedockt: Diagramm wieder in der Ansicht');
  await cmd('In den Workspace').click();
  await tab('CAN').click();
  await cmd('Stopp').click();
  await page.click('.op-bar [data-tab=data]');
  await page.waitForFunction(() => document.querySelector('data-inspector')?.textContent.includes('Motor.Drehzahl'));
  check(true, 'nach dem Stopp im Daten-Inspektor');
  await page.click('.op-bar [data-tab=out]');
  await page.evaluate(() => window.mp.command('Print($"{Motor_Drehzahl.Y.Last()} {Motor_Drehzahl.T.Length > 5} {Buslast.Y.Max() > 0}");'));
  const out = await page.$$eval('.sa-out > div', e => e.at(-1).textContent);
  check(out === '1000 True True', `Signale im Workspace (${out})`);
} catch (e) {
  check(false, e.stack ?? String(e));
  if (shots) await page.screenshot({ path: `${shots}/fehler.png` });
} finally {
  await browser.close();
  await (dev ? server.close() : server.close?.());
  if (!dev) server.httpServer?.close();
  process.exit(failed ? 1 : 0);
}
