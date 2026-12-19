// Startfenster (ui/start-window.ts): Erststart zeigt es, ohne Häkchen nach Reload nicht mehr, Esc = Oberfläche,
// „Beispielordner öffnen“ schreibgeschützt, „Beispiele zum Bearbeiten“ kopiert in einen Ordner (Picker nachgebildet).
// Voraussetzung: npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';
import { readdirSync } from 'node:fs';

const server = await preview({ preview: { port: 4190, strictPort: true } });
const browser = await launch();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const count = d => readdirSync(d, { withFileTypes: true }).reduce((n, e) => e.name === 'html' ? n : n + (e.isDirectory() ? count(`${d}/${e.name}`) : /\.(json|cs|md|eds|dcf|mpsch|asc)$/.test(e.name) ? 1 : 0), 0);
const examples = count('../examples');

try {
  const page = await browser.newPage({ startWindow: true, viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
  // Arbeitsordner im Browser-Speicher statt des Ordnerdialogs; darin liegt schon eine eigene Fassung eines Beispiels
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('arbeit', { create: true }); });
  await page.goto('http://localhost:4190/');
  const win = page.locator('dialog.start-window[open]');
  await win.waitFor();
  const tiles = await win.locator('.sw-title').allTextContents();
  check(tiles.join('|') === 'RT-Labor öffnen|AT-Labor öffnen|Lernprogramme|Direkt zur Oberfläche|Beispielordner öffnen|Beispiele zum Bearbeiten', `Erststart: Startfenster mit sechs Knöpfen (${tiles.join(', ')})`);
  check(await win.locator('.sw-show').isChecked(), 'Häkchen „Beim nächsten Start wieder anzeigen“ ist gesetzt');
  // Tastatur: erster Knopf hat den Fokus, Pfeil rechts → zweiter, Esc schließt (= Direkt zur Oberfläche)
  await page.keyboard.press('ArrowRight');
  check(await page.evaluate(() => document.activeElement?.dataset.action) === 'atLabor', 'Pfeiltaste wechselt zum nächsten Knopf');
  await win.locator('.sw-show').uncheck();
  await page.keyboard.press('Escape');
  check(!(await win.count()), 'Esc schließt das Fenster: direkt zur Oberfläche');

  await page.reload();
  await page.waitForSelector('.rb-tab');
  await page.waitForTimeout(500);
  check(!(await page.locator('dialog.start-window').count()), 'Häkchen weg → nach Reload kein Startfenster');

  // Start ▸ Ansicht ▸ Startseite öffnet es wieder, dort lässt sich das Häkchen wieder setzen
  const start = page.locator('.rb-cmd', { has: page.locator('.rb-label:text-is("Startseite")') });
  await page.click('.rb-tab:text-is("Ansicht")');
  check(await start.isVisible() && (await page.locator('.rb-group-caption').allTextContents()).some(t => t.includes('Seiten')), 'Ansicht ▸ Seiten ▸ Startseite im Ribbon');
  await page.click('.rb-tab:text-is("Start")');
  check(!(await page.locator('.rb-group-caption', { hasText: 'Beispiele' }).count()), 'Gruppe „Beispiele“ im Reiter Start gibt es nicht mehr');
  await page.click('.rb-tab:text-is("Ansicht")');
  await start.click();
  await win.waitFor();
  check(!(await win.locator('.sw-show').isChecked()), 'Wieder geöffnet: Häkchen zeigt die gespeicherte Wahl');
  await win.locator('.sw-show').check();
  check(await page.evaluate(() => localStorage.getItem('mp.startWindow')) === null, 'Häkchen wieder gesetzt: beim nächsten Start wieder da');

  // 4) Beispielordner, schreibgeschützt
  await win.locator('.sw-tile[data-action="examples"]').click();
  await page.waitForSelector('.pe-readonly');
  const files = await page.$$eval('.pe-file', e => e.length);
  check(files === examples, `Beispielordner zeigt alle ${examples} Beispieldateien (${files})`);
  const err = await page.evaluate(() => window.mp.project.write('neu.cs', 'x').then(() => '', e => e.message));
  check(/schreibgeschützt/.test(err), `Schreiben im Beispielordner wird abgelehnt (${err.slice(0, 50)}…)`);

  // 5) Beispiele in einen Arbeitsordner kopieren: vorhandene Datei → Rückfrage, „Vorhandene behalten“
  const first = await page.evaluate(() => window.mp.project.files[0]);
  await page.evaluate(async f => {
    const root = await window.showDirectoryPicker(), parts = f.split('/'), name = parts.pop();
    let d = root;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write('meine Fassung'); await w.close();
  }, first);
  await start.click();
  await win.locator('.sw-tile[data-action="copyExamples"]').click();
  const ask = page.locator('dialog[open]', { hasText: 'Dateien gibt es schon' });
  await ask.waitFor();
  check((await ask.textContent()).includes(first), `Vorhandene Datei: Rückfrage nennt „${first}“`);
  await ask.locator('button', { hasText: 'Vorhandene behalten' }).click();
  await page.waitForFunction(() => window.mp.project.kind === 'folder');
  const state = await page.evaluate(async f => ({ name: window.mp.project.name, n: window.mp.project.files.length, mine: await window.mp.project.read(f) }), first);
  check(state.name === 'arbeit' && state.n === examples, `Arbeitsordner „${state.name}“ geöffnet, ${state.n} Dateien`);
  check(state.mine === 'meine Fassung', 'Eigene Fassung blieb erhalten (nicht überschrieben)');
  check(!(await page.locator('.pe-readonly').count()), 'Arbeitsordner ist beschreibbar');
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
