// Firmware-Installation am echten Board (npm run test:hw:flash, nur Windows): flasht die mitgelieferte Firmware wie der
// Dialog „Firmware installieren“ über Web Serial und prüft danach über WebUSB die Fassung. Zweimal: Beim ersten Mal
// muss das Board im Bootloader sein (oder schon MatPerfekt-Firmware mit Bootloader-Befehl haben), beim zweiten Mal
// schaltet die App es selbst um, ganz ohne Tasten. Überschreibt die Firmware auf dem Board!
// Freigaben für WebUSB und Web Serial stehen vorab im frischen Edge-Profil (wie test/hw-board.mjs).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

if (process.platform !== 'win32') { console.log('test:hw:flash geht nur unter Windows (Geräteliste)'); process.exit(0); }
const web = resolve(import.meta.dirname, '..'), port = 4180;
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Instanz-IDs der Espressif-Geräte (present: nur angeschlossene) */
const pnp = present => execFileSync('powershell', ['-NoProfile', '-Command',
  `Get-PnpDevice ${present ? '-PresentOnly' : ''} | Where-Object InstanceId -match 'VID_303A' | ForEach-Object { $_.InstanceId }`]).toString().split(/\r?\n/).filter(Boolean);
const state = () => { const p = pnp(true); return p.some(i => /PID_8150/i.test(i)) ? 'app' : p.some(i => /PID_1001/i.test(i)) ? 'boot' : 'none'; };
async function until(want, ms = 15000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) if (state() === want) return true; return false; }

const all = pnp(false);
const appSerial = all.map(i => /PID_8150\\([^\\&]+)$/i.exec(i)?.[1]).find(Boolean);
const bootPort = all.find(i => /PID_1001&MI_00/i.test(i));
if (state() === 'none' || !bootPort) { console.log('übersprungen: kein ESP32-S3 (oder sein Bootloader war an diesem Rechner noch nie zu sehen)'); process.exit(0); }

const profile = mkdtempSync(join(tmpdir(), 'mp-flash-'));
mkdirSync(join(profile, 'Default'));
const origin = `http://localhost:${port},*`;
writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ profile: { content_settings: { exceptions: {
  usb_chooser_data: appSerial ? { [origin]: { last_modified: '13370000000000000', setting: { 'chosen-objects': [{ name: 'MatPerfekt ESP32-S3', 'vendor-id': 0x303a, 'product-id': 0x8150, 'serial-number': appSerial }] } } } : {},
  serial_chooser_data: { [origin]: { last_modified: '13370000000000000', setting: { 'chosen-objects': [{ name: 'USB JTAG/serial debug unit', device_instance_id: bootPort }] } } },
} } } }));

const server = await createServer({ root: web, logLevel: 'error', server: { port, strictPort: true } });
await server.listen();
const context = await chromium.launchPersistentContext(profile, { channel: process.env.PW_CHANNEL ?? 'msedge', headless: process.env.HW_HEADLESS !== '0' });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; return ok; };
try {
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', e => console.log('Fehler auf der Seite:', e.message));
  await page.goto(`http://localhost:${port}/test/hw/board.html`);
  await page.waitForSelector('#connect:not([disabled])', { timeout: 60000 });
  for (const round of [1, 2]) {
    if (state() === 'app') {
      await page.evaluate(() => window.hw.connect());
      const fw = await page.evaluate(() => window.hw.firmware());
      if (!fw.device) { console.log(`Auf dem Board läuft MatPerfekt-Firmware ohne Bootloader-Befehl: bitte einmal BOOT halten, RESET drücken, BOOT loslassen und neu starten`); failed = true; break; }
      await page.evaluate(() => window.hw.bootloader());
      check(await until('boot'), `Runde ${round}: Gerät ist über WebUSB in den Bootloader gewechselt (ohne Tasten)`);
    } else console.log(`Runde ${round}: Board ist schon im Bootloader`);
    const r = await page.evaluate(() => window.hw.flash()).catch(e => ({ error: e.message }));
    if (!check(!r.error, `Runde ${round}: ${r.error ?? `${r.chip} geflasht in ${r.ms} ms (${r.log.join('; ')})`}`)) break;
    if (!check(await until('app'), `Runde ${round}: neue Firmware startet nach dem Watchdog-Neustart`)) break;
    await sleep(500);
    await page.evaluate(() => window.hw.connect());
    const fw = await page.evaluate(() => window.hw.firmware());
    check(fw.device === fw.shipped, `Runde ${round}: Fassung auf dem Gerät ${fw.device} = mitgeliefert ${fw.shipped}`);
    await page.evaluate(() => window.hw.close());
  }
} finally {
  await context.close();
  await server.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(failed ? 'Firmware-Test fehlgeschlagen' : 'Firmware-Test bestanden');
process.exit(failed ? 1 : 0);
