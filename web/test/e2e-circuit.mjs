// Schaltung (*.cir, SPICE-Netzliste) im echten Browser: öffnen, Hervorhebung, Simulieren mit Diagrammen (Zeitverlauf,
// Betrag, Phase), Ergebnis als Variable „schaltung“, Fehlerzeile als Marker, .include relativ zur Netzliste, „Neu ▸ Schaltung“.
// Voraussetzung: npm run build:dotnet && npm run build. Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4191, shots = process.env.CIRCUIT_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const open = async file => { await page.dblclick(`.pe-file[data-file="${file}"] .pe-name`); await page.waitForSelector('circuit-app:not([hidden]) .monaco-editor'); };
const simulate = async () => {
  const before = await page.evaluate(() => window.mp.output().lines.length);
  await page.waitForFunction(() => !window.mp.busy());
  await cmd('Simulieren').click();
  await page.waitForFunction(n => !window.mp.busy() && window.mp.output().lines.length > n + 1, before, { timeout: 180_000 });
};
const out = () => page.evaluate(() => window.mp.output().lines.join('\n'));

const RC = `* RC-Tiefpass
V1 in 0 PULSE(0 1 0 1n 1n 10m 20m) AC 1
R1 in out 1k
C1 out 0 1u
.tran 10u 5m
.ac dec 20 1 100k
.meas tran vend FIND V(out) AT=5m
.end
`;

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Schaltung', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async files => {
    const root = await window.showDirectoryPicker();
    for (const [path, text] of Object.entries(files)) {
      let d = root;
      const parts = path.split('/');
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await w.write(text); await w.close();
    }
  }, {
    'rc.cir': RC,
    'fehler.cir': 'Fehler\nV1 1 0 1\nR1 1 0 1k\n.op\nQ7 1 2\n.end\n',
    'teiler/teiler.cir': 'Teiler\n.include last.inc\nV1 a 0 10\nR1 a b 1k\nX1 b LAST\n.op\n.end\n',
    'teiler/last.inc': '.subckt LAST p\nR1 p 0 4k\n.ends LAST\n',
  });
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-file[data-file="rc.cir"]');

  await open('rc.cir');
  check(await page.locator('.rb-tab', { hasText: 'Schaltung' }).count() === 1, 'Reiter „Schaltung“');
  check(await page.locator('circuit-app .mtk1, circuit-app [class*="mtk"]').count() > 3 && await page.evaluate(() => document.querySelector('circuit-app .view-lines')?.textContent?.replace(/\s+/g, ' ').includes('.tran')), 'Netzliste im Editor');
  await simulate();
  const figs = await page.waitForFunction(() => document.querySelectorAll('circuit-app script-figures .sa-fig').length > 0, null, { timeout: 60_000 }).then(() => true, () => false);
  check(figs, 'Diagramm nach „Simulieren“');
  const axes = await page.evaluate(() => window.mp.figures()[0]?.axes.length ?? 0);
  check(axes >= 3, `Zeitverlauf, Betrag und Phase (${axes} Achsen)`);
  const text = await out();
  check(/vend = 0\.993/.test(text), '.meas im Command Window');
  check(await page.evaluate(() => window.mp.output().vars.includes('schaltung')), 'Variable „schaltung“ im Workspace');
  if (shots) await page.screenshot({ path: `${shots}/schaltung.png` });

  await open('fehler.cir');
  await simulate();
  const marker = await page.waitForFunction(() => document.querySelector('circuit-app .squiggly-error'), null, { timeout: 10_000 }).then(() => true, () => false);
  check(marker, 'Fehler der Netzliste rot an der Zeile');
  check((await out()).includes('Zeile 5'), 'Fehlermeldung mit Zeile im Command Window');

  await open('teiler/teiler.cir');
  await simulate();
  check((await out()).includes('V(b) = 8'), '.include relativ zur Netzliste');

  await page.locator('.rb-tab', { hasText: 'Start' }).click();
  await cmd('Schaltung').click();
  await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', 'neu.cir');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('.pe-file[data-file="neu.cir"]');
  const fresh = await page.waitForFunction(() => document.querySelector('circuit-app:not([hidden]) .view-lines')?.textContent?.replace(/\s+/g, ' ').includes('Neue Schaltung'), null, { timeout: 10_000 }).then(() => true, () => false);
  check(fresh, '„Neu ▸ Schaltung“ öffnet eine Netzliste');
} catch (e) {
  check(false, `Abbruch: ${e.message}`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
