// Workspace übergeben im echten Browser: Tutorial-Versuch #pole, Knopf „Workspace konservieren und zurück zu MatPerfekt“,
// danach steht pole.cs im Projekt, ist im Editor offen, und t liegt im Workspace.
// Voraussetzung: npm run build:dotnet && npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4179;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Uebergabe', { create: true }); });
  // Erst ein Projekt öffnen: dahin kommt das Skript des Versuchs
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');

  await page.goto(`http://localhost:${port}/?openAndShow=tutorials/regelungstechnik.json#pole`);
  await page.waitForFunction(() => window.tutorial?.experiment && !window.tutorial.experiment.running && document.querySelectorAll('.tut .exp-control').length > 0, null, { timeout: 120_000 });
  check(!(await page.evaluate(() => window.tutorial.experiment.error)), 'Versuch pole läuft');
  await page.click('.tut-handover');
  await page.waitForURL(u => !u.search.includes('openAndShow'), { timeout: 30_000 });
  check(new URL(page.url()).hash === '', 'zurück in MatPerfekt (ohne openAndShow und Versuch)');
  // erst die Variablen, dann die Meldungen dazu
  await page.waitForFunction(() => window.mp?.output().vars.includes('t') && window.mp.output().lines.some(l => l.startsWith('Übernommen')), null, { timeout: 120_000 });
  const st = await page.evaluate(() => ({ files: window.mp.project.files, front: window.mp.documents.front?.file, vars: window.mp.output().vars, lines: window.mp.output().lines }));
  check(st.files.includes('pole.cs'), `pole.cs im Projekt (${st.files.join(', ')})`);
  check(st.front === 'pole.cs', 'pole.cs im Editor offen');
  check(st.vars.includes('t'), `Workspace: ${st.vars.join(', ')}`);
  check(st.lines.some(l => l.startsWith('Übernommen: t')), 'Meldung: übernommene Variablen');
  check(st.lines.some(l => l.includes('Nicht übertragbar') && l.includes('pol (Handle)')), 'Hinweis auf nicht übertragbare Variablen mit Typ');
  check(await page.isVisible('script-app'), 'Skript-Ansicht sichtbar');
  // Die Variable ist im Workspace benutzbar
  await page.evaluate(() => window.mp.command('n = t.Length'));
  await page.waitForFunction(() => window.mp.output().lines.some(l => l.trim() === 'n = 1000'), null, { timeout: 60_000 });
  check(true, 'Befehl mit t im Command Window');
  // Neu laden übernimmt nichts doppelt
  await page.reload();
  await page.waitForFunction(() => window.mp?.project.ready, null, { timeout: 60_000 });
  await page.waitForTimeout(1000);
  check(!(await page.evaluate(() => window.mp.project.files.includes('pole 2.cs'))), 'Neu laden legt keine zweite Datei an');
} catch (e) {
  check(false, (e).message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
