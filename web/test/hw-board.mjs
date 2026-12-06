// Hardware-Test am echten Board: npm run test:hw. Ohne Board (oder ohne Firmware) wird er übersprungen.
// Startet den Vite-Server und öffnet test/hw/board.html in Edge (PW_CHANNEL=chrome für Chrome) mit einem frischen
// Profil, in dem die WebUSB-Freigabe für das Board schon steht: so geht es ohne Klick in der Geräteauswahl (die lässt
// sich über das DevTools-Protokoll nicht bedienen). Dafür braucht es die Seriennummer des Boards: unter Windows aus der
// Geräteliste, sonst HW_SERIAL=… setzen. Ergebnisse auch in test/hw/ergebnis.json (nicht eingecheckt).
// Einzelne Prüfungen: node test/hw-board.mjs info model
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const web = resolve(import.meta.dirname, '..'), port = 4179, VID = 0x303a, PID = 0x8150;

/** Seriennummer des angeschlossenen Boards (Windows: Instanz-ID USB\VID_303A&PID_8150\<Seriennummer>) */
function serial() {
  if (process.env.HW_SERIAL) return process.env.HW_SERIAL;
  if (process.platform !== 'win32') return undefined;
  const out = execFileSync('powershell', ['-NoProfile', '-Command',
    "Get-PnpDevice -PresentOnly | Where-Object InstanceId -match 'VID_303A&PID_8150' | ForEach-Object { $_.InstanceId }"]).toString();
  return /PID_8150\\([^\s\\&]+)/i.exec(out)?.[1];
}
const sn = serial();
if (!sn) { console.log('Hardware-Test übersprungen: kein Board mit MatPerfekt-Firmware gefunden (oder HW_SERIAL setzen)'); process.exit(0); }

// Frisches Profil mit der Freigabe für dieses Board (Chromium: usb_chooser_data, Liste chosen-objects)
const profile = mkdtempSync(join(tmpdir(), 'mp-hw-'));
mkdirSync(join(profile, 'Default'));
writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ profile: { content_settings: { exceptions: { usb_chooser_data: {
  [`http://localhost:${port},*`]: { last_modified: '13370000000000000', setting: { 'chosen-objects': [{ name: 'MatPerfekt ESP32-S3', 'vendor-id': VID, 'product-id': PID, 'serial-number': sn }] } } } } } } }));

const server = await createServer({ root: web, logLevel: 'error', server: { port, strictPort: true } });
await server.listen();
const context = await chromium.launchPersistentContext(profile, { channel: process.env.PW_CHANNEL ?? 'msedge', headless: process.env.HW_HEADLESS !== '0' });
let failed = 0;
try {
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', e => console.log('Fehler auf der Seite:', e.message));
  await page.goto(`http://localhost:${port}/test/hw/board.html`);
  await page.waitForSelector('#connect:not([disabled])', { timeout: 60000 });
  const offered = [];
  const name = await page.evaluate(() => window.hw.connect()).catch(e => ({ error: e.message }));
  if (typeof name !== 'string') {
    console.log(`Hardware-Test übersprungen: kein Board gefunden (${name.error}; angeboten: ${offered.map(d => d.name).join(', ') || 'nichts'})`);
    process.exitCode = 0;
  } else {
    console.log(`Board: ${name}`);
    const wanted = process.argv.slice(2), results = [];
    for (const test of await page.evaluate(() => window.hw.names())) {
      // live-…: braucht jemanden am Board (z. B. Geber drehen), läuft nur, wenn ausdrücklich genannt
      if (wanted.length ? !wanted.includes(test) : test.startsWith('live-')) continue;
      const t0 = Date.now(), r = await page.evaluate(n => window.hw.run(n), test);
      results.push({ test, ...r, ms: Date.now() - t0 });
      console.log(`${r.skipped ? '–' : r.ok ? '✓' : '✗'} ${test}: ${r.msg}`);
      if (!r.ok && !r.skipped) { failed++; if (r.detail) console.log(JSON.stringify(r.detail).slice(0, 600)); }
    }
    await page.evaluate(() => window.hw.close());
    writeFileSync(resolve(web, 'test/hw/ergebnis.json'), JSON.stringify({ board: name, date: new Date().toISOString(), results }, null, 2));
    console.log(failed ? `${failed} Prüfung(en) fehlgeschlagen` : 'Alle Prüfungen bestanden');
  }
} finally {
  await context.close();
  await server.close();
  rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
