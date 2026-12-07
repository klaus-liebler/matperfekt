// Hardware-Test am Arduino Mega 2560: npm run test:hw:mega (nur Windows). Ohne Mega wird er übersprungen.
// Wie test/hw-board.mjs: Vite-Server, test/hw/mega.html in Edge mit frischem Profil, in dem die Web-Serial-Freigabe für
// den Mega schon steht (Instanz-ID aus der Geräteliste, Arduino-Kennungen 2341/2A03). Ausgänge nur kurz und klein.
//   node test/hw-mega.mjs                 alle Prüfungen außer flash
//   node test/hw-mega.mjs flash info      zuerst die mitgelieferte Firmware schreiben (überschreibt den Mega!)
//   node test/hw-mega.mjs blink=15        LED „L“ je 15 s mit 1 Hz und 5 Hz blinken lassen (HW_HEADLESS=0: Fenster zeigen)
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

if (process.platform !== 'win32') { console.log('test:hw:mega geht nur unter Windows (Geräteliste)'); process.exit(0); }
const web = resolve(import.meta.dirname, '..'), port = 4181;
const id = execFileSync('powershell', ['-NoProfile', '-Command',
  "Get-PnpDevice -PresentOnly -Class Ports | Where-Object InstanceId -match 'VID_(2341|2A03)' | ForEach-Object { $_.InstanceId }"]).toString().split(/\r?\n/).find(Boolean);
if (!id) { console.log('Hardware-Test übersprungen: kein Arduino Mega angeschlossen'); process.exit(0); }

const profile = mkdtempSync(join(tmpdir(), 'mp-mega-'));
mkdirSync(join(profile, 'Default'));
writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ profile: { content_settings: { exceptions: {
  serial_chooser_data: { [`http://localhost:${port},*`]: { last_modified: '13370000000000000', setting: { 'chosen-objects': [{ name: 'Arduino Mega 2560', device_instance_id: id }] } } } } } } }));

const server = await createServer({ root: web, logLevel: 'error', server: { port, strictPort: true } });
await server.listen();
const context = await chromium.launchPersistentContext(profile, { channel: process.env.PW_CHANNEL ?? 'msedge', headless: process.env.HW_HEADLESS !== '0' });
let failed = 0;
const show = (test, r) => { console.log(`${r.skipped ? '–' : r.ok ? '✓' : '✗'} ${test}: ${r.msg}`); if (!r.ok && !r.skipped) { failed++; if (r.detail) console.log(JSON.stringify(r.detail).slice(0, 600)); } };
try {
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', e => console.log('Fehler auf der Seite:', e.message));
  await page.goto(`http://localhost:${port}/test/hw/mega.html`);
  await page.waitForSelector('#connect:not([disabled])', { timeout: 60000 });
  const args = process.argv.slice(2).map(a => { const [n, v] = a.split('='); return { n, v: v === undefined ? undefined : +v }; });
  const results = [];
  if (args.some(a => a.n === 'flash')) { const r = await page.evaluate(() => window.hw.flash()); show('flash', r); results.push({ test: 'flash', ...r }); }
  const raw = args.find(a => a.n === 'raw');
  if (args.some(a => a.n === 'listen')) console.log('Nachrichten:', await page.evaluate(() => window.hw.listen()));
  else if (raw) { console.log('roh:', await page.evaluate(v => window.hw.raw(3000, 500000, v ?? 0), raw.v)); process.exitCode = 0; }
  else if (!failed) {
    const name = await page.evaluate(() => window.hw.connect()).catch(e => ({ error: e.message }));
    if (typeof name !== 'string') { console.log(`✗ Verbinden: ${name.error}`); failed++; }
    else {
      console.log(`Mega: ${name} (${id})`);
      if (process.env.HW_LOG) console.log(await page.evaluate(() => window.hw.logs()));
      const wanted = args.filter(a => a.n !== 'flash');
      for (const test of await page.evaluate(() => window.hw.names())) {
        const a = wanted.find(w => w.n === test);
        if (wanted.length && !a) continue;
        const t0 = Date.now(), r = await page.evaluate(([n, v]) => window.hw.run(n, v), [test, a?.v]);
        results.push({ test, ...r, ms: Date.now() - t0 });
        show(test, r);
      }
      await page.evaluate(() => window.hw.close());
    }
  }
  writeFileSync(resolve(web, 'test/hw/ergebnis-mega.json'), JSON.stringify({ device: id, date: new Date().toISOString(), results }, null, 2));
  console.log(failed ? `${failed} Prüfung(en) fehlgeschlagen` : 'Alle Prüfungen bestanden');
} finally {
  await context.close();
  await server.close();
  rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
