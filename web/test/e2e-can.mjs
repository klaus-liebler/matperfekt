// App „CAN-Analyse“ im echten Browser: Messung anlegen (Start ▸ Neu ▸ CAN-Messung), virtueller Kanal dazu, Start, Senden auf
// einem Kanal und Empfang am anderen, Trace je Kennung und fortlaufend, Filter, Mitschnitt als candump-Log im Projekt.
// Voraussetzung: npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4183, shots = process.env.CAN_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.locator('.rb-tab', { hasText: name });
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const rows = () => page.$$eval('can-app .ca-trace tbody tr', trs => trs.map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim()).join(' | ')));

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Can', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await tab('Start').click();
  check(await cmd('CAN-Messung').isEnabled(), 'Start ▸ Neu ▸ CAN-Messung bereit');
  await cmd('CAN-Messung').click();
  // ohne Messung im Projekt: gleich „Neu“ mit Dateinamen
  await page.waitForSelector('dialog[open] input');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('can-app .ca-channels');
  check((await page.textContent('can-app .ca-channels')).includes('virtuell0'), 'neue Messung mit virtuell0');

  await tab('CAN').click();
  await cmd('virtuell').click();
  await page.waitForFunction(() => document.querySelector('can-app .ca-channels')?.textContent.includes('virtuell1'));
  check(true, 'zweiter virtueller Kanal angelegt');
  await cmd('Start').click();
  await page.waitForFunction(() => document.querySelector('can-app .ca-channels')?.textContent.includes('läuft'));
  check(true, 'Messung läuft');

  // Senden auf virtuell0: Echo dort, Empfang auf virtuell1
  await page.fill('can-app .ca-send .can-send', '123#DEADBEEF');
  await page.click('can-app .ca-send button:text-is("Senden")');
  await page.selectOption('can-app .ca-send select', 'virtuell1');
  await page.fill('can-app .ca-send .can-send', '18DAF110#0102');
  await page.press('can-app .ca-send .can-send', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('can-app .ca-trace tbody tr').length === 4);
  const agg = await rows();
  check(agg.some(r => r.includes('virtuell0 | ↑ | 123') && r.includes('DE AD BE EF')), 'je Kennung: gesendet auf virtuell0');
  check(agg.some(r => r.includes('virtuell1 | ↓ | 123')), 'je Kennung: empfangen auf virtuell1');
  check(agg.some(r => r.includes('virtuell1 | ↑ | 18DAF110')), '29-Bit-Kennung');

  // Filter: nur 29 Bit per Maske
  await page.fill('can-app .ca-filter-text', '18DAF100/1FFFFF00');
  await page.press('can-app .ca-filter-text', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('can-app .ca-trace tbody tr').length === 2);
  check(true, 'Filter Kennung/Maske');
  await page.fill('can-app .ca-filter-text', '');
  await page.press('can-app .ca-filter-text', 'Enter');

  await tab('Trace').click();
  await cmd('Fortlaufend').click();
  await page.waitForFunction(() => document.querySelector('can-app .ca-rolling') && document.querySelectorAll('can-app .ca-trace tbody tr').length === 4);
  const roll = await rows();
  check(roll[0].startsWith('1 |') && roll[3].startsWith('4 |'), 'fortlaufend: jede Botschaft eine Zeile');
  if (shots) await page.screenshot({ path: `${shots}/can-app.png` });

  // Mitschnitt: Datei im Projekt
  check(await cmd('Fortlaufend').getAttribute('aria-pressed') === 'true' && await cmd('Je Kennung').getAttribute('aria-pressed') === 'false', 'Ribbon zeigt die Ansicht Fortlaufend');
  await cmd('Mitschnitt speichern').click();
  await page.waitForTimeout(1000);
  const logs = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Can');
    const out = [];
    for await (const [name, h] of dir.entries()) if (/\.log$/.test(name)) out.push(await (await h.getFile()).text());
    return out;
  });
  check(logs.length === 1 && logs[0].split('\n').length === 5 && logs[0].includes('virtuell1 18DAF110#0102'), `Mitschnitt als .log im Projekt ${JSON.stringify(logs)}`);
  // Diagnoseschicht: virtuelles OBD-2-Steuergerät nennt die Fahrgestellnummer über mehrere Rahmen, der Trace setzt sie zusammen
  await cmd('ISO-TP').click();
  await cmd('Virtuelles Fahrzeug').click();
  await page.waitForFunction(() => document.querySelector('can-app .ca-long'));
  await page.selectOption('can-app .ca-send select', 'virtuell0');
  // Die Flusssteuerung kommt hier von Hand: erst die Anfrage, dann „weiter“
  for (const [text, want] of [['7DF#0209025555555555', 'Anfang einer langen Botschaft'], ['7E0#3000005555555555', 'Fortsetzung']]) {
    await page.fill('can-app .ca-send .can-send', text);
    await page.press('can-app .ca-send .can-send', 'Enter');
    await page.waitForFunction(w => document.querySelector('can-app .ca-trace')?.textContent.includes(w), want);
  }
  await page.waitForFunction(() => document.querySelector('can-app .ca-long')?.textContent.includes('MATPERFEKT0000001'));
  check(true, 'ISO-TP im Trace: Fahrgestellnummer des virtuellen Steuergeräts zusammengesetzt');
  if (shots) await page.screenshot({ path: `${shots}/can-diagnose.png` });
  // Dokument gespeichert? Strg+S
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(300);
  const saved = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Can');
    const f = await (await dir.getFileHandle('Neu.mpcan.json')).getFile();
    return JSON.parse(await f.text());
  });
  check(saved.kanaele.length === 2 && saved.trace.modus === 'fortlaufend', 'Messung gespeichert (2 Kanäle, fortlaufend)');
  check(saved.trace.protokoll === 'isotp' && saved.steuergeraete?.[0]?.art === 'obd', 'Protokoll und virtuelles Steuergerät gespeichert');
  // Wie ein Modell: schließen, per Doppelklick im Projekt-Explorer wieder öffnen
  await page.click('.dt:has-text("Neu.mpcan.json") button[title="Schließen"]');
  await page.waitForFunction(() => !document.querySelector('.dt')?.textContent.includes('Neu.mpcan.json'));
  await page.dblclick('.pe-file[data-file="Neu.mpcan.json"] .pe-name');
  await page.waitForFunction(() => document.querySelectorAll('can-app .ca-channels tbody tr').length === 2);
  check(true, 'Doppelklick im Projekt-Explorer öffnet die CAN-Messung wieder');
} catch (e) {
  check(false, e.stack ?? String(e));
} finally {
  await browser.close();
  await (dev ? server.close() : server.close?.());
  if (dev) process.exit(failed ? 1 : 0);
  else { server.httpServer?.close(); process.exit(failed ? 1 : 0); }
}
