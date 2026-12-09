// Nachladen im echten Browser: Startseite ohne Monaco und .NET; der Code-Editor lädt Monaco, das erste Skript die
// C#-Laufzeit, jeweils mit modaler Ladeanzeige (gedrosseltes Netz). Ein Ladefehler zeigt „Erneut versuchen“.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4182, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1380, height: 820 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const requested = [];
page.on('request', r => requested.push(new URL(r.url()).pathname));
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const overlay = () => page.evaluate(() => {
  const d = document.querySelector('dialog.mp-loading');
  return d && { open: d.open, modal: d.matches(':modal'), busy: d.getAttribute('aria-busy'), label: d.querySelector('.ml-label')?.textContent ?? '',
    progress: d.querySelector('.ml-progress')?.textContent ?? '', retry: !!d.querySelector('.ml-retry') };
});

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Laden', { create: true }); });
  await page.goto('http://localhost:4182/');
  await page.waitForLoadState('networkidle');
  check(!requested.some(p => /monaco-setup|editor\.worker/.test(p)) && !requested.some(p => p.includes('/_framework/')),
    `Startseite ohne Monaco und .NET (${requested.length} Anfragen)`);

  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');

  // Monaco schlägt fehl: Meldung mit „Erneut versuchen“, danach klappt es
  await page.route(/monaco-setup-.*\.js$/, r => r.abort());
  await page.evaluate(() => void window.mp.example('Simulation'));
  await page.fill('dialog[open] input', 'Laden');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('dialog.mp-loading[open] .ml-retry', { timeout: 30000 });
  const err = await overlay();
  check(err.modal && err.label.includes('Laden fehlgeschlagen') && err.retry, `Ladefehler mit „Erneut versuchen“ (${err.label})`);
  await page.unroute(/monaco-setup-.*\.js$/);
  await page.click('dialog.mp-loading .ml-retry');
  await page.waitForSelector('script-app .monaco-editor', { timeout: 30000 });
  check(!(await overlay()).open, 'Nach „Erneut versuchen“ ist der Editor da und die Anzeige weg');

  // Langsames Netz: die erste Ausführung lädt die C#-Laufzeit, die Oberfläche ist so lange gesperrt
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 4 * 1024 * 1024, uploadThroughput: 1024 * 1024 });
  const run = page.evaluate(() => window.mp.runScript('Print(6 * 7);'));
  await page.waitForSelector('dialog.mp-loading[open]', { timeout: 10000 });
  const busy = await overlay();
  check(busy.modal && busy.busy === 'true' && busy.label === 'C#-Laufzeit wird geladen …', `Modale Ladeanzeige: ${busy.label}`);
  await page.waitForFunction(() => /\d+ von \d+ Dateien/.test(document.querySelector('dialog.mp-loading .ml-progress')?.textContent ?? ''), null, { timeout: 30000 });
  check(true, `Fortschritt: ${(await overlay()).progress}`);
  // Der Klick auf ein Menü kommt nicht durch (showModal macht den Rest der Seite inert)
  const blocked = await page.click('.rb-tab', { trial: true, timeout: 1000 }).then(() => false, () => true);
  check(blocked, 'Hintergrund ist gesperrt, solange geladen wird');
  check(await run, 'Skript läuft nach dem Laden');
  check(!(await overlay()).open && (await page.textContent('.sa-out')).includes('42'), 'Anzeige geschlossen, Ausgabe 42');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
} catch (e) {
  check(false, 'Ausnahme: ' + e.stack);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
