// Block „Signalverlauf“ (Signal Editor) im echten Browser: Punkte mit der Maus setzen, ziehen und löschen,
// jeweils ein Rückgängig-Schritt, und die Simulation folgt dem gezeichneten Verlauf.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4188, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const params = () => page.evaluate(() => { const b = window.mp.model.blocks.find(b => b.type === 'SignalEditor'); return { t: b.params.Zeiten, y: b.params.Werte }; });
const idle = () => page.waitForFunction(() => !document.querySelector('dialog.mp-loading[open]'), null, { timeout: 60000 });
/** Bildschirmpunkt zu (Zeit, Wert) im Zeichenfeld, über die Achsen des SVG gerechnet */
const point = (t, y) => page.evaluate(([t, y]) => {
  const s = document.querySelector('.ma-signal'), b = window.mp.model.blocks.find(b => b.type === 'SignalEditor').params;
  const T = b.Zeiten, Y = b.Werte, t1 = Math.max(...T, 0), lo = Math.min(...Y, 0), hi = Math.max(...Y, lo + 1e-9), pad = (hi - lo || 1) * 0.15;
  const r = { t1: t1 + Math.max(t1 * 0.2, 0.5), y0: lo - pad, y1: hi + pad };
  const p = new DOMPoint(34 + t / r.t1 * (260 - 42), 150 - 20 - (y - r.y0) / (r.y1 - r.y0) * (150 - 28)).matrixTransform(s.getScreenCTM());
  return [p.x, p.y];
}, [t, y]);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Signal', { create: true }); });
  await page.goto('http://localhost:4188/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await page.locator('.rb-cmd', { has: page.locator('.rb-label:text-is("Modell")') }).click();
  await page.fill('dialog[open] input', 'Signal');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForFunction(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation', null, { timeout: 60000 });
  // Der erste Lauf lädt die C#-Laufzeit nach (modale Ladeanzeige)
  await page.evaluate(() => window.mp.run());
  await idle();
  await page.evaluate(() => {
    const e = window.mp.editor;
    e.addBlock('SignalEditor', 40, 40); const id = e.selected.id;
    e.addBlock('ToWorkspace', 260, 40);
    window.mp.model.lines.push({ from: { block: id, port: 0 }, to: { block: e.selected.id, port: 0 } });
    window.mp.model.stopTime = 6; window.mp.model.step = 0.5;
    e.render(); e.select({ kind: 'block', id });
  });
  await page.waitForSelector('.ma-signal circle', { state: 'attached' });
  await page.waitForTimeout(400);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  check(await page.locator('.ma-signal circle').count() === 5, 'Vorgabe: fünf Punkte im Zeichenfeld');

  // Klick auf freie Fläche setzt einen Punkt (auf das Raster gerundet)
  let [x, y] = await point(3, 0.5);
  await page.mouse.click(x, y);
  let p = await params();
  check(p.t.length === 6 && p.t[3] === 3 && p.y[3] === 0.5, `Klick setzt Punkt (3 s, 0,5): ${JSON.stringify(p)}`);
  // Ziehen verschiebt ihn, die Zeit bleibt zwischen den Nachbarn
  [x, y] = await point(3, 0.5);
  const [x2, y2] = await point(10, 1);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + x2) / 2, (y + y2) / 2); await page.mouse.move(x2, y2); await page.mouse.up();
  p = await params();
  check(p.t[3] === 4 && p.y[3] === 1, `Ziehen verschiebt, höchstens bis zum Nachbarn bei 4 s: ${JSON.stringify(p)}`);
  await page.evaluate(() => window.mp.undo());
  p = await params();
  check(p.t[3] === 3 && p.y[3] === 0.5, 'Ein Rückgängig-Schritt nimmt das ganze Ziehen zurück');
  // Doppelklick löscht (Rückgängig hebt die Auswahl auf: Block wieder anwählen)
  await page.evaluate(() => window.mp.editor.select({ kind: 'block', id: window.mp.model.blocks.find(b => b.type === 'SignalEditor').id }));
  await page.waitForSelector('.ma-signal circle', { state: 'attached' });
  [x, y] = await point(3, 0.5);
  await page.mouse.dblclick(x, y);
  p = await params();
  check(p.t.length === 5 && !p.t.includes(3), `Doppelklick löscht den Punkt: ${JSON.stringify(p)}`);

  // Simulation folgt dem Verlauf (Vorgabe 0 0 1 1 0 bei 0 1 2 4 5, danach gehalten)
  await page.evaluate(() => window.mp.run());
  await idle();
  await page.waitForFunction(() => window.mp.scope().t.length > 0, null, { timeout: 60000 });
  const r = await page.evaluate(async () => { const r = await window.mp.simulate(5); return Object.values(r.recorded)[0]; });
  check(JSON.stringify(r) === JSON.stringify([0, 0, 0, 0.5, 1, 1, 1, 1, 1, 0.5, 0, 0, 0]), `Simulation: ${JSON.stringify(r)}`);
} catch (e) {
  check(false, `Ausnahme: ${e.message}`);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
