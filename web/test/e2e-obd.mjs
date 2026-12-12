// Modus OBD-2 im echten Browser am virtuellen Fahrzeug: suchen, Fehler lesen und löschen, Live-Daten, Scan, Einstellung schreiben.
// Voraussetzung: npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4185, shots = process.env.CAN_SHOTS;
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
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Obd', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await tab('Start').click();
  check(await cmd('CAN-Messung').isEnabled(), 'Start ▸ Neu ▸ CAN-Messung bereit');
  await cmd('CAN-Messung').click();
  await page.waitForSelector('dialog[open] input');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('can-app');
  const has = (sel, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, text]);
  await tab('CAN').click();
  await cmd('OBD-2').click();
  await page.waitForSelector('obd-view');
  await tab('OBD-2').click();
  check(await cmd('Steuergeräte suchen').isDisabled(), 'ohne Messung keine Suche');
  await cmd('Virtuelles Fahrzeug').click();
  await tab('CAN').click();
  await cmd('Start').click();
  await tab('OBD-2').click();
  await cmd('Steuergeräte suchen').click();
  await has('obd-view .ob-ecus', 'MATPERFEKT0000001');
  check(true, 'Steuergerät gefunden, Fahrgestellnummer gelesen');
  await cmd('Fehler lesen').click();
  await has('obd-view .ob-dtcs', 'P0301');
  check(true, 'Fehler P0301 gelesen');
  await cmd('Momentaufnahme').click();
  await has('obd-view .ob-freeze', '2.400');
  check(true, 'Momentaufnahme: Drehzahl 2400 1/min');
  await cmd('Überwachung').click();
  await has('obd-view .ob-monitors', 'außerhalb');
  check((await page.textContent('obd-view .ob-monitors')).includes('Fehlzündungen Zylinder 1'), 'Überwachung: Zylinder 1 außerhalb der Grenzen');
  await cmd('Live-Daten').click();
  await has('obd-view .ob-live', '850');
  check(true, 'Live-Daten: Drehzahl 850 1/min');
  await page.selectOption('obd-view .ob-vehicle', 'VIRTUELL');
  await page.waitForSelector('obd-view .ob-settings');
  await cmd('Fahrzeugscan').click();
  await confirm('Scannen');
  await has('obd-view .ob-scan', 'AIRBAG VIRTUELL');
  await page.waitForFunction(() => !document.querySelector('obd-view .ob-busy').textContent.includes('…'), null, { timeout: 60000 });
  check(true, 'Fahrzeugscan: drei Steuergeräte');
  if (shots) await page.screenshot({ path: `${shots}/can-obd.png` });
  await page.click('obd-view .ob-settings button:text-is("aus")');
  await page.waitForSelector('dialog[open]');
  check((await page.textContent('dialog[open]')).includes('Alt: 12 08 40, neu: 12 00 40'), 'Nachfrage nennt alten und neuen Wert');
  await confirm('Schreiben');
  await page.waitForTimeout(800);
  const files = await page.evaluate(async () => {
    const out = {};
    for await (const [name, h] of (await (await navigator.storage.getDirectory()).getDirectoryHandle('Obd')).entries()) if (h.kind === 'file') out[name] = await (await h.getFile()).text();
    return out;
  });
  const backup = Object.keys(files).find(n => n.startsWith('sicherung-710-0600'));
  check(backup && JSON.parse(files[backup]).alt === '12 08 40', 'alter Wert im Projekt gesichert');
  await page.click('obd-view .ob-settings button:text-is("ein")');
  await page.waitForSelector('dialog[open]');
  check((await page.textContent('dialog[open]')).includes('Alt: 12 00 40'), 'Wert steht im Steuergerät');
  await page.click('dialog[open] button:text-is("Abbrechen")');
  await cmd('Fehler löschen').click();
  await confirm('Löschen');
  await page.waitForFunction(() => { const t = document.querySelector('obd-view .ob-dtcs')?.textContent; return t?.includes('P0420') && !t.includes('P0301'); });
  check(true, 'Fehler gelöscht, der permanente bleibt');
} catch (e) {
  check(false, e.stack ?? String(e));
} finally {
  await browser.close();
  await (dev ? server.close() : server.close?.());
  if (dev) process.exit(failed ? 1 : 0);
  else { server.httpServer?.close(); process.exit(failed ? 1 : 0); }
}
