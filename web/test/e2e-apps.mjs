// Ribbon-Reiter „Apps“ im echten Browser: Symbole, PID Tuner für eine Workspace-Variable, System-Analysator, Systemidentifikation mit IdData, MPC Designer,
// SISO-Tool für den PID-Block eines offenen Modells, Signal Editor (Block „Signalverlauf“ einfügen/wählen),
// .m-Import (Dateiauswahl, Skript entsteht im Projekt), Regelungstechnik-Labor in neuem Tab.
// Voraussetzung: npm run build:dotnet && npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4180, shots = process.env.APPS_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.locator('.rb-tab', { hasText: name });
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Apps', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await tab('Apps').click();
  for (const name of ['PID Tuner', 'SISO-Tool', 'System-Analysator', 'System­identifikation', 'MPC Designer', 'Signal Editor', 'Kennlinie erstellen']) check(await cmd(name).isEnabled(), `${name.replace('­', '')} bereit`);
  check(await cmd('.m-Import').count() === 0 && await cmd('Regelungstechnik-Labor').count() === 0 && await cmd('Lernen').isEnabled(), 'Apps: .m-Import steht unter Start, das Labor in der App „Lernen“');
  const icons = await page.$$eval('.rb-cmd[title^="PID Tuner:"], .rb-cmd[title^="SISO-Tool:"]', b => b.map(x => [getComputedStyle(x, '::before').backgroundImage.startsWith('url("data:image/svg+xml'), getComputedStyle(x.querySelector('svg')).display]));
  check(icons.length === 2 && icons.every(([bg, d]) => bg && d === 'none'), 'eigene SVG-Symbole statt Platzhalter');
  if (shots) await page.screenshot({ path: `${shots}/apps-ribbon.png`, clip: { x: 0, y: 0, width: 900, height: 130 } });

  // Ohne Strecke: Hinweis
  await cmd('PID Tuner').click();
  await page.waitForSelector('dialog[open]');
  check((await page.textContent('dialog[open]')).includes('noch keine Strecke'), 'ohne Strecke ein Hinweis');
  await page.click('dialog[open] button:text-is("OK")');

  // Signal Editor ohne Modell: Hinweis
  await cmd('Signal Editor').click();
  await page.waitForSelector('dialog[open]');
  check((await page.textContent('dialog[open]')).includes('kein Modell offen'), 'Signal Editor ohne Modell: Hinweis');
  await page.click('dialog[open] button:text-is("OK")');

  // PID Tuner für G aus dem Workspace
  await page.evaluate(() => window.mp.command('G = Tf(new[] { 1.0 }, new[] { 2.0, 3, 1 })'));
  await page.waitForFunction(() => window.mp.output().vars.includes('G'), null, { timeout: 120_000 });
  await cmd('PID Tuner').click();
  await page.waitForSelector('dialog[open] [role=listbox]');
  await page.click('dialog[open] [role=listbox] >> text=G');
  await page.click('dialog[open] button:text-is("PID Tuner starten")');
  await page.waitForFunction(() => window.mp.output().lines.some(l => l.includes('PidTuner(G);')) && document.querySelectorAll('.exp-control').length > 0, null, { timeout: 120_000 });
  check(true, 'PID Tuner läuft mit G (Bedienelemente im Versuchsbereich)');
  if (shots) await page.screenshot({ path: `${shots}/apps-pidtuner.png` });

  // Systemidentifikation: ohne Messdaten ein Hinweis, mit IdData das Fenster mit „Schätzen“
  await cmd('System­identifikation').click();
  await page.waitForSelector('dialog[open]');
  check((await page.textContent('dialog[open]')).includes('noch keine Messdaten'), 'Systemidentifikation ohne Messdaten: Hinweis');
  await page.click('dialog[open] button:text-is("OK")');
  // Der PID Tuner rechnet nach dem Erscheinen der Bedienelemente noch: der Befehl wartet in der Warteschlange und geht nicht verloren
  void page.evaluate(() => window.mp.command('var t = Linspace(0, 19.9, 200); d = new IdData(t.Select(x => 1 - Math.Exp(-x / 2)).ToArray(), t.Select(x => 1.0).ToArray(), 0.1)'));
  const hasD = await page.waitForFunction(() => window.mp.output().vars.includes('d'), null, { timeout: 120_000 }).then(() => true, () => false);
  check(hasD, `Messdaten d im Workspace (${(await page.evaluate(() => window.mp.output().lines)).slice(-3).join(' | ')})`);
  await cmd('System­identifikation').click();
  await page.waitForSelector('dialog[open] [role=listbox]');
  await page.click('dialog[open] [role=listbox] [role=option]:has-text("d")');
  await page.click('dialog[open] button:text-is("Systemidentifikation starten")');
  const identUp = () => [...document.querySelectorAll('.exp-control')].some(c => c.textContent.includes('Schätzen'));
  await page.waitForFunction(identUp, null, { timeout: 120_000 }).catch(() => {});
  check(await page.evaluate(identUp), 'Systemidentifikation läuft mit d (Knopf „Schätzen“)');
  if (shots) await page.screenshot({ path: `${shots}/apps-ident.png` });

  // MPC Designer für G aus dem Workspace
  await cmd('MPC Designer').click();
  await page.waitForSelector('dialog[open] [role=listbox]');
  await page.click('dialog[open] [role=listbox] >> text=G');
  await page.click('dialog[open] button:text-is("MPC Designer starten")');
  const mpcUp = () => [...document.querySelectorAll('.exp-control')].some(c => c.textContent.includes('Prädiktionshorizont'));
  await page.waitForFunction(mpcUp, null, { timeout: 120_000 }).catch(() => {});
  check(await page.evaluate(mpcUp), 'MPC Designer läuft mit G (Regler „Prädiktionshorizont“)');
  if (shots) await page.screenshot({ path: `${shots}/apps-mpc.png` });

  // System-Analysator: G und ein zweites System im Vergleich, Feld umstellen
  await page.evaluate(() => window.mp.command('G2 = Tf(new[] { 1.0 }, new[] { 1.0, 0.4, 1 })'));
  await page.waitForFunction(() => window.mp.output().vars.includes('G2'), null, { timeout: 120_000 });
  await cmd('System-Analysator').click();
  await page.waitForSelector('dialog[open] [role=listbox]');
  await page.click('dialog[open] [role=listbox] [role=option]:has-text("Alle")');
  await page.click('dialog[open] button:text-is("System-Analysator starten")');
  const lsaUp = () => [...document.querySelectorAll('.exp-control')].some(c => c.textContent.includes('Feld 4'))
    && [...document.querySelectorAll('.exp-control')].some(c => c.textContent.includes('G2'));
  await page.waitForFunction(lsaUp, null, { timeout: 120_000 }).catch(() => {});
  check(await page.evaluate(lsaUp), 'System-Analysator läuft mit G und G2 (Felder und Schalter je System)');
  if (shots) await page.screenshot({ path: `${shots}/apps-analyzer.png` });

  // SISO-Tool für den PID-Block eines offenen Modells (Regelkreis aus dem Beispielmodell)
  await page.evaluate(async () => {
    const b = (id, type, x, params = {}) => ({ id, type, x, y: 60, params });
    const l = (a, c, port = 0) => ({ from: { block: a, port: 0 }, to: { block: c, port } });
    await window.mp.learn.host.openFile('regelkreis.mpm.json', 'model', {
      blocks: [b('Step1', 'Step', 30, { Zeit: 1 }), b('Sum2', 'Sum', 190, { Vorzeichen2: -1 }), b('PID3', 'PID', 340, { Kp: 2, Ki: 1 }), b('PT14', 'PT1', 490, { K: 1, T: 0.5 })],
      lines: [l('Step1', 'Sum2'), l('Sum2', 'PID3'), l('PID3', 'PT14'), l('PT14', 'Sum2', 1)],
    });
  });
  await page.waitForFunction(() => window.mp.documents.front?.kind === 'model');
  await page.waitForTimeout(300); // das Ribbon wechselt zum Reiter des Modells
  await tab('Apps').click();
  await cmd('SISO-Tool').click();
  await page.waitForSelector('dialog[open] [role=listbox]');
  const items = await page.$$eval('dialog[open] [role=listbox] [role=option]', o => o.map(x => x.textContent));
  check(items.some(t => t.includes('PID3')) && items.some(t => t.includes('G')), `Auswahl: ${items.join(' | ')}`);
  await page.click('dialog[open] [role=listbox] >> text=PID3');
  await page.click('dialog[open] button:text-is("SISO-Tool starten")');
  await page.waitForFunction(() => window.mp.output().lines.some(l => l.includes('SisoTool("PID3");')), null, { timeout: 30_000 });
  await page.waitForFunction(() => window.mp.output().lines.some(l => l.startsWith('Strecke von PID3') || /Exception|Fehler/.test(l)), null, { timeout: 120_000 }).catch(() => {});
  const lines = (await page.evaluate(() => window.mp.output().lines)).slice(-8);
  check(lines.some(l => l.startsWith('Strecke von PID3')) && !lines.some(l => /Exception|Fehler/.test(l)), `SISO-Tool rechnet die Strecke des Blocks (${lines.slice(-3).join(' | ')})`);
  await page.waitForFunction(() => [...document.querySelectorAll('.exp-control')].some(c => c.textContent.includes('Verstärkung')), null, { timeout: 60_000 });
  check(!(await page.evaluate(() => [...document.querySelectorAll('.exp-control')].some(c => c.textContent.includes('Reglertyp')))), 'Bedienelemente des PID Tuners sind weg');
  await page.waitForTimeout(3000);
  if (shots) await page.screenshot({ path: `${shots}/apps-sisotool.png` });

  // Signal Editor im offenen Modell: erst neuer Block, beim zweiten Mal Auswahl
  await tab('Apps').click();
  await cmd('Signal Editor').click();
  await page.waitForFunction(() => document.querySelector('.ma-props.open svg.ma-signal'), null, { timeout: 10_000 });
  const added = await page.evaluate(() => document.querySelector('model-app').editor.model.blocks.filter(b => b.type === 'SignalEditor').map(b => b.id));
  check(added.length === 1, `Signal Editor fügt einen Block „Signalverlauf“ ein und zeigt die Zeichenfläche (${added.join(', ')})`);
  await page.evaluate(() => document.querySelector('model-app').editor.select(null));
  await tab('Apps').click();
  await cmd('Signal Editor').click();
  await page.waitForSelector('dialog[open] [role=listbox]');
  const choice = await page.$$eval('dialog[open] [role=listbox] [role=option]', o => o.map(x => x.textContent));
  check(choice.some(t => t.includes(added[0])) && choice.some(t => t.includes('Neuer Signalverlauf')), `Auswahl: ${choice.join(' | ')}`);
  await page.click(`dialog[open] [role=listbox] >> text=${added[0]}`);
  await page.click('dialog[open] button:text-is("Bearbeiten")');
  await page.waitForFunction(() => document.querySelector('.ma-props.open svg.ma-signal'), null, { timeout: 10_000 });
  const count = await page.evaluate(() => document.querySelector('model-app').editor.model.blocks.filter(b => b.type === 'SignalEditor').length);
  check(count === 1, 'vorhandenen Signalverlauf gewählt, kein zweiter Block');

  // .m-Import: Datei wählen, daneben entsteht pt1.cs mit #warning für die unsichere Stelle
  await tab('Start').click(); // Start › Importieren
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), cmd('.m-Import').click()]);
  await chooser.setFiles({ name: 'pt1.m', mimeType: 'text/plain', buffer: Buffer.from("G = tf(2, [0.5 1]);\nx = [1 2 3]';\nstep(G); grid on\n") });
  await page.waitForFunction(() => window.mp.documents.front?.file?.endsWith('pt1.cs'), null, { timeout: 120_000 });
  const code = await page.evaluate(() => window.mp.source());
  const out = await page.evaluate(() => window.mp.output().lines.filter(l => l.startsWith('.m-Import')));
  check(out.some(l => l.includes('pt1.m → pt1.cs') && l.includes('1 Hinweis')), `.m-Import legt pt1.cs an (${out.join(' | ')})`);
  check(code.includes('Tf G = Tf(') && code.includes('#warning MATLAB-Import, Zeile 2'), 'übersetztes Skript mit #warning');
  // Drag & Drop auf den Projekt-Explorer; der Name ist vergeben, also pt1 2.cs, und rand wird zu #error
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["x = rand(3);\ndisp(x)\n"], 'pt1.m', { type: 'text/plain' }));
    const pe = document.querySelector('project-explorer');
    pe.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    pe.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => window.mp.documents.front?.file?.endsWith('pt1 2.cs'), null, { timeout: 60_000 });
  const dropped = await page.evaluate(() => window.mp.source());
  check(dropped.includes('#error MATLAB-Import, Zeile 1') && dropped.includes('// MATLAB: x = rand(3);'), 'Drag & Drop: pt1 2.cs mit #error und Original');

  // Labor in neuem Tab
  await tab('Apps').click(); // Apps › Lernen › Regelungstechnik-Labor
  await cmd('Lernen').click();
  const [popup] = await Promise.all([context.waitForEvent('page'), page.locator('dialog.ui-dialog[open] .ui-dialog-list-item', { hasText: 'Regelungstechnik-Labor' }).dblclick()]);
  await popup.waitForLoadState();
  check(new URL(popup.url()).searchParams.get('openAndShow') === 'tutorials/regelungstechnik.json', `Labor öffnet ${popup.url()}`);
  await cmd('Lernen').click();
  const [at] = await Promise.all([context.waitForEvent('page'), page.locator('dialog.ui-dialog[open] .ui-dialog-list-item', { hasText: 'Automatisierungstechnik-Labor' }).dblclick()]);
  await at.waitForLoadState();
  check(new URL(at.url()).searchParams.get('openAndShow') === 'tutorials/automatisierungstechnik.json', `AT-Labor öffnet ${at.url()}`);
  // Die Übung „Förderband“ ruft Start(modell) erst in Live auf: Das Modell muss in den nächsten Takten gültig bleiben
  await at.goto(at.url().split('#')[0] + '#foerderband');
  await at.reload();
  await at.waitForFunction(() => document.querySelector('.tut-message.error') || /von 6/.test(document.querySelector('.tut-stage')?.textContent ?? ''), null, { timeout: 60000 });
  await at.waitForTimeout(500);
  check(await at.locator('.tut-message.error').count() === 0, 'Versuch „Förderband“ läuft ohne Fehler');
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
