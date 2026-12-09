// Service Worker im echten Browser: nach dem ersten Besuch kommt alles aus dem Cache (zweites Laden ohne Netz-
// anfragen), MatPerfekt startet und rechnet offline, eine neue Fassung meldet sich mit „Neue Version verfügbar“.
// Voraussetzung: npm run build:dotnet && npm run build
import { readFileSync, writeFileSync } from 'node:fs';
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4183, strictPort: true } });
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1380, height: 820 } });
const page = await context.newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const swFile = new URL('../dist/sw.js', import.meta.url), swText = readFileSync(swFile, 'utf8');
const url = 'http://localhost:4183/';
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
/** Projekt öffnen und ein Skript vorn haben (beim zweiten Mal stellt die Sitzung es wieder her) */
const openScript = async () => {
  // Die Sitzung öffnet das Projekt eventuell schon selbst
  await page.waitForSelector('start-page .sp-main:visible, .pe-root', { timeout: 30000 });
  if (!(await page.$('.pe-root'))) { await page.click('start-page .sp-main'); await page.waitForSelector('.pe-root'); }
  if (await page.$('script-app .monaco-editor')) return;
  if (await page.$('.pe-file[data-file="Offline.cs"]')) await page.dblclick('.pe-file[data-file="Offline.cs"] .pe-name');
  else { await page.evaluate(() => void window.mp.example('Simulation')); await page.fill('dialog[open] input', 'Offline'); await page.click('dialog[open] button:text-is("Anlegen")'); }
  await page.waitForSelector('script-app .monaco-editor', { timeout: 30000 });
};

try {
  // Automatisierte Browser registrieren den Worker nur auf ausdrücklichen Wunsch (sonst lädt jeder Test alles vorab)
  await page.addInitScript(() => {
    localStorage.setItem('matperfekt.sw', '1');
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Offline', { create: true });
  });
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated' && !!navigator.serviceWorker.controller, null, { timeout: 120000, polling: 500 });
  const cached = await page.evaluate(async () => { const k = (await caches.keys()).find(k => k.startsWith('matperfekt-')); return k ? (await (await caches.open(k)).keys()).length : 0; });
  check(cached > 150, `Erster Besuch: Worker aktiv, ${cached} Dateien im Cache (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

  // Zweites Laden: nichts geht mehr ans Netz (außer der Frage nach einer neuen sw.js, die der Browser selbst stellt)
  const net = [];
  page.on('response', r => { if (!r.fromServiceWorker() && !r.url().endsWith('/sw.js')) net.push(new URL(r.url()).pathname); });
  await page.reload();
  await openScript();
  check(await page.evaluate(() => window.mp.runScript('Print(6 * 7);')) && (await page.textContent('.sa-out')).includes('42'), 'Zweites Laden: Skript läuft');
  check(net.length === 0, `Zweites Laden ohne Anfragen ans Netz (${net.length}${net.length ? ': ' + net.slice(0, 5).join(', ') : ''})`);

  // Offline: neu laden, Projekt öffnen, Modell simulieren und Skript ausführen
  await context.setOffline(true);
  await page.reload();
  await openScript();
  const ok = await page.evaluate(() => window.mp.runScript('var m = new Model();\nm.Add("Step");\nPrint(Simulate(m).T.Length);'));
  const out = (await page.textContent('.sa-out')).replace(/\s+/g, ' ');
  check(ok && /\b\d{3,}\b/.test(out), `Offline: App startet, Skript simuliert (${out.slice(-60).trim()})`);
  check(await page.evaluate(() => 'usb' in navigator && typeof window.showDirectoryPicker === 'function'), 'WebUSB und Ordnerzugriff unberührt');
  await context.setOffline(false);

  // Neue Fassung: sw.js ändert sich, der Browser lädt sie im Hintergrund, die App bietet Neuladen an
  writeFileSync(swFile, swText.replace(/const VERSION = "([0-9a-f]+)"/, 'const VERSION = "$1-neu"'));
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForSelector('.mp-update', { timeout: 120000 });
  check((await page.textContent('.mp-update')).includes('Neue Version verfügbar'), 'Hinweis „Neue Version verfügbar“');
  const reloaded = page.waitForEvent('load', { timeout: 60000 });
  await page.click('.mp-update .mu-reload');
  await reloaded;
  const version = await page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('matperfekt-')));
  check(version.length === 1 && version[0].endsWith('-neu'), `Nach „Neu laden“ läuft die neue Fassung, alter Cache gelöscht (${version.join()})`);
} catch (e) {
  check(false, 'Ausnahme: ' + e.stack);
} finally {
  writeFileSync(swFile, swText);
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
