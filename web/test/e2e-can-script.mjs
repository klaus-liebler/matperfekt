// C#-Skript an der CAN-Messung im echten Browser: Autostart, Rückrufe, Befehl nebenbei, Rückfrage vor dem Schreiben, ASC.
// Voraussetzung: npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4188, shots = process.env.CAN_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.getByRole('tab', { name, exact: true });
const cmd = name => page.locator('.rb-cmd:visible', { has: page.locator(`.rb-label:text-is("${name}")`) });
const says = (text, ms = 120_000) => page.waitForFunction(t => document.querySelector('output-panel')?.textContent.includes(t), text, { timeout: ms });
const command = async text => { await page.fill('output-panel textarea', text); await page.press('output-panel textarea', 'Enter'); };
const FILES = {
  'takt.cs': 'var bus = Can.Bus();\nvar n = 0;\nbus.Every(50, () => { n++; bus.Send(0x200, (byte)n); if (n == 3) Print("dritter Takt"); });\nbus.OnReceive(0x321, f => Print($"Antwort {f}"));\nPrint("Skript bereit");\n',
  'schreiben.cs': 'var k = Uds.Connect("", 0x710, 0x77A, allowWrite: true);\nawait k.Write(0x0600, [0x12, 0x00, 0x40]);\nPrint("geschrieben: " + Convert.ToHexString(await k.Read(0x0600)));\nawait Can.SaveTrace("fahrt.asc");\nPrint($"{CanLog.ParseAsc("").Length} fertig");\n',
  'test.mpcan.json': JSON.stringify({ format: 'matperfekt-can/1', kanaele: [{ name: 'can0', adapter: 'virtuell' }, { name: 'can1', adapter: 'virtuell' }], steuergeraete: [{ art: 'obd', kanal: 'can0' }], obd: { vorlage: 'VIRTUELL' } }),
};

try {
  await page.addInitScript(files => {
    window.showDirectoryPicker = async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Skripte', { create: true });
      for (const [name, text] of Object.entries(files)) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); }
      return dir;
    };
  }, FILES);
  const open = name => page.dblclick(`.pe-file[data-file="${name}"] .pe-name`);
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await open('test.mpcan.json');
  await page.waitForSelector('can-app .ca-channels');
  await page.selectOption('can-app .ca-autostart select', 'takt.cs');
  await tab('CAN').click();
  if (shots) await page.screenshot({ path: `${shots}/can-autostart.png` });
  await cmd('Start').click();
  await page.waitForTimeout(500);
  if (!await page.locator('.op-cmd').count()) await page.click('.op-bar [data-tab=out]');
  await says('Skript bereit'); await says('dritter Takt');
  check(true, 'Skript beim Start läuft los, zyklischer Rückruf sendet');
  await command('Can.Bus("can1").Send(0x321, 0xAB)');
  await says('Antwort 321#AB');
  check(true, 'Befehl im Command Window sendet, der Rückruf des Skripts antwortet');
  await command('Print($"mehr als drei: {n > 3}")');
  await says('mehr als drei: True');
  check(true, 'Variablen der Rückrufe stehen im Workspace');

  await open('schreiben.cs');
  await page.waitForSelector('script-app .monaco-editor');
  await page.locator('script-app .monaco-editor').click();
  await page.keyboard.press('F5');
  await page.waitForSelector('dialog[open]', { timeout: 120_000 });
  const ask = await page.textContent('dialog[open]');
  check(/2E/.test(ask) && /Alt: 12 08 40, neu: 12 00 40/.test(ask) && /Komfortsystem/.test(ask), 'Rückfrage vor dem Schreiben nennt Gerät, Dienst, alten und neuen Wert');
  if (shots) await page.screenshot({ path: `${shots}/can-skript-frage.png` });
  await page.click('dialog[open] button:text-is("Schreiben")');
  await says('geschrieben: 120040'); await says('fahrt.asc geschrieben'); await says('0 fertig');
  const asc = await page.evaluate(async () => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Skripte')).getFileHandle('fahrt.asc')).getFile()).text());
  check(asc.startsWith('date ') && /\d\.\d{6} 1 +710 +Tx +d 8 /.test(asc), 'Mitschnitt als ASC im Projekt');

  await open('takt.cs');
  await page.waitForTimeout(300);
  await page.locator('script-app .monaco-editor').click();
  await page.keyboard.press('F5');
  await page.waitForFunction(() => document.querySelector('output-panel').textContent.split('Skript bereit').length > 2);
  await page.waitForTimeout(300);
  await page.keyboard.press('Shift+F5');
  await says('Skript an der CAN-Messung angehalten');
  await command('Print($"läuft noch: {Can.Running}")');
  await says('läuft noch: True');
  check(true, 'Stopp hält das Skript an, die Messung und der Workspace bleiben');
} catch (e) { check(false, e.message.split('\n')[0]); if (shots) await page.screenshot({ path: `${shots}/can-skript-fehler.png` }); console.log((await page.textContent('output-panel').catch(() => ''))?.slice(-1500)); }
await browser.close();
await server.close?.();
server.httpServer?.close();
process.exit(failed ? 1 : 0);
