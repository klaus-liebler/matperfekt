// Browser ohne Ordnerzugriff (Firefox, Safari; Klaus, 9.12.2026), nachgebildet in Chromium: showDirectoryPicker, WebUSB und
// Web Serial entfernt. Arbeitsordner im Browser-Speicher: Startfenster-Kachel 5, Hinweis, Speichern, Import (Dateien, Ordner),
// Download einer Datei und des Ordners als ZIP, Wiederöffnen nach Reload, neuer Arbeitsordner, alter Ordner „projekt“,
// Hardware-Knöpfe mit Hinweis statt Fehler. Kein echtes Firefox (dafür bräuchte es „playwright install firefox“).
// Voraussetzung: npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';

const server = await preview({ preview: { port: 4191, strictPort: true } });
const browser = await launch();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const count = d => readdirSync(d, { withFileTypes: true }).reduce((n, e) => e.name === 'html' ? n : n + (e.isDirectory() ? count(`${d}/${e.name}`) : /\.(json|cs|md|eds|dcf|mpsch|asc)$/.test(e.name) ? 1 : 0), 0);
const examples = count('../examples');
/** Einträge eines ZIP (ohne Kompression): Name, Daten, CRC stimmt */
const unzip = buf => {
  const end = buf.length - 22, n = buf.readUInt16LE(end + 10), out = [];
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < n; i++) {
    const crc = buf.readUInt32LE(at + 16), size = buf.readUInt32LE(at + 24), nl = buf.readUInt16LE(at + 28), off = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nl).toString('utf8'), start = off + 30 + buf.readUInt16LE(off + 26), data = buf.subarray(start, start + size);
    out.push({ name, data, ok: crc32(data) === crc && buf.readUInt32LE(off) === 0x04034b50 });
    at += 46 + nl;
  }
  return out;
};
const download = async (page, click) => {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  return { name: d.suggestedFilename(), buf: Buffer.concat(chunks) };
};

try {
  const page = await browser.newPage({ startWindow: true, viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
  await page.addInitScript(() => {
    delete Window.prototype.showDirectoryPicker; delete window.showDirectoryPicker;
    delete Navigator.prototype.usb; delete Navigator.prototype.serial;
  });
  // alter Ordner „projekt“ aus der Zeit vor den Arbeitsordnern
  await page.goto('http://localhost:4191/');
  await page.evaluate(async () => {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('projekt', { create: true });
    const w = await (await d.getFileHandle('alt.cs', { create: true })).createWritable(); await w.write('// alt'); await w.close();
  });
  await page.reload();
  const win = page.locator('dialog.start-window[open]');
  await win.waitFor();
  check(!(await page.evaluate(() => 'showDirectoryPicker' in window || 'usb' in navigator)), 'nachgebildet: kein showDirectoryPicker, kein WebUSB');
  const tile5 = await win.locator('.sw-tile[data-action="copyExamples"] .sw-text').textContent();
  check(/Browser-Speicher/.test(tile5), `Kachel 5 nennt den Browser-Speicher („${tile5}“)`);
  const legacy = await page.evaluate(() => window.mp.project.workFolders);
  check(legacy.includes('Projekt'), `alter Ordner „projekt“ ist jetzt Arbeitsordner „Projekt“ (${legacy.join(', ')})`);

  // Kachel 5: Beispiele in den Arbeitsordner „Beispiele“
  await win.locator('.sw-tile[data-action="copyExamples"]').click();
  await page.waitForSelector('.pe-browser');
  await page.waitForFunction(n => document.querySelectorAll('.pe-file').length === n, examples);
  const note = await page.locator('.pe-browser').textContent();
  check(await page.evaluate(() => window.mp.project.kind + '|' + window.mp.project.workFolder) === 'browser|Beispiele' && /ZIP/.test(note),
    `Kachel 5 öffnet den Arbeitsordner „Beispiele“ mit allen ${examples} Dateien; Hinweis: „${note.trim().slice(0, 70)}…“`);
  const persisted = await page.evaluate(() => navigator.storage.persisted());
  check(typeof persisted === 'boolean', `Speicher dauerhaft angefragt (persisted: ${persisted})`);

  // Speichern im Arbeitsordner, dann ZIP des ganzen Ordners
  await page.evaluate(() => window.mp.project.write('eigen/mein.cs', '// ä ö ü'));
  const zip = await download(page, () => page.click('.pe-zip'));
  const entries = unzip(zip.buf), mine = entries.find(e => e.name === 'eigen/mein.cs');
  check(zip.name === 'Beispiele.zip' && entries.length === examples + 1 && entries.every(e => e.ok) && mine?.data.toString('utf8') === '// ä ö ü'
    && entries.some(e => e.name.startsWith('schwebekörper/')),
    `ZIP ${zip.name}: ${entries.length} Dateien, CRC in Ordnung, Umlaute in Namen und Inhalt`);
  // eine Datei herunterladen
  const row = page.locator('.pe-file[data-file="eigen/mein.cs"]');
  await row.hover();
  const one = await download(page, () => row.locator('.pe-dl').click());
  check(one.name === 'mein.cs' && one.buf.toString('utf8') === '// ä ö ü', `Datei herunterladen: ${one.name}`);

  // Dateien vom Rechner: Knopf (Dateiauswahl) und schon vorhandene → Rückfrage
  const dir = mkdtempSync(join(tmpdir(), 'mp-import-'));
  writeFileSync(join(dir, 'messung.csv'), 't;y\n0;1\n');
  writeFileSync(join(dir, 'mein.cs'), '// neu');
  await page.evaluate(() => { window.mp.project.folder = 'eigen/'; window.mp.project.changed(); });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.pe-upload')]);
  await chooser.setFiles([join(dir, 'messung.csv'), join(dir, 'mein.cs')]);
  const ask = page.locator('dialog.ui-dialog[open]');
  await ask.waitFor();
  const askText = await ask.textContent();
  await ask.locator('button', { hasText: 'Vorhandene behalten' }).click();
  await page.waitForFunction(() => window.mp.project.files.includes('eigen/messung.csv'));
  const kept = await page.evaluate(() => window.mp.project.read('eigen/mein.cs'));
  check(/1 von 2 Dateien/.test(askText) && kept === '// ä ö ü', `Import von Dateien in den gezeigten Ordner; vorhandene: Rückfrage, „behalten“ lässt mein.cs unverändert`);

  // ganzen Ordner importieren (input webkitdirectory, nur lesend) → eigener Arbeitsordner
  const src = join(dir, 'Versuch A'); mkdirSync(join(src, 'daten'), { recursive: true });
  writeFileSync(join(src, 'regler.cs'), '// regler'); writeFileSync(join(src, 'daten', 'm.csv'), '1;2');
  await page.click('.pe-close');
  await page.waitForSelector('.sp-import');
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('project-explorer .sp-import').click()]);
  await chooser2.setFiles(src);
  await page.waitForFunction(() => window.mp.project.workFolder === 'Versuch A');
  const imported = await page.evaluate(() => window.mp.project.files);
  check(imported.join('|') === 'daten/m.csv|regler.cs', `Ordner „Versuch A“ importiert als Arbeitsordner (${imported.join(', ')})`);

  // Reload: derselbe Arbeitsordner ist wieder offen
  await page.reload();
  await page.waitForFunction(() => window.mp.project.ready);
  check(await page.evaluate(() => window.mp.project.workFolder) === 'Versuch A', 'nach Reload ist „Versuch A“ wieder offen');
  if (await win.count()) await page.keyboard.press('Escape');   // Startfenster (Häkchen gesetzt): direkt zur Oberfläche
  await win.waitFor({ state: 'detached' });

  // Ordner öffnen (Ribbon): Liste der Arbeitsordner, „Neuer Arbeitsordner“
  await page.click('.pe-close');
  await page.click('.rb-tab:text-is("Start")');
  const openCmd = page.locator('.rb-cmd', { has: page.locator('.rb-label:text-is("Ordner öffnen")') });
  check(await openCmd.isEnabled(), 'Ribbon „Ordner öffnen“ ist auch ohne Ordnerzugriff bedienbar');
  await openCmd.click();
  const list = page.locator('dialog.ui-dialog[open]');
  await list.waitFor();
  const items = await list.locator('.ui-dialog-list-item').allTextContents();
  check(['Beispiele', 'Projekt', 'Versuch A'].every(n => items.some(t => t.includes(n))) && items.some(t => t.includes('Neuer Arbeitsordner')),
    `Auswahl der Arbeitsordner: ${items.map(t => t.trim()).join(' · ')}`);
  await list.locator('.ui-dialog-list-item', { hasText: 'Neuer Arbeitsordner' }).dblclick();
  const prompt = page.locator('dialog.ui-dialog[open] input');
  await prompt.waitFor();
  await prompt.fill('beispiele');
  const dup = await page.locator('dialog.ui-dialog[open] .ui-dialog-problem').textContent();
  await prompt.fill('Labor 3');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.mp.project.workFolder === 'Labor 3');
  check(/gibt es schon/.test(dup), `Neuer Arbeitsordner „Labor 3“ angelegt und offen; doppelter Name abgelehnt („${dup}“)`);

  // Drag & Drop einer Datei auf die Liste
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['x;y'], 'drop.csv'));
    document.querySelector('project-explorer').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => window.mp.project.files.includes('drop.csv'));
  check(true, 'Datei per Drag & Drop auf die Liste übernommen');

  // Hardware: Hinweis statt Fehler
  await page.click('.rb-tab:text-is("Hardware")');
  await page.locator('.rb-cmd', { has: page.locator('.rb-label:text-is("WebUSB verbinden")') }).click();
  const hw = page.locator('dialog.ui-dialog[open]');
  await hw.waitFor();
  const hwText = await hw.textContent();
  check(/nur mit Chrome oder Edge/.test(hwText) && /WebUSB/.test(hwText), `„WebUSB verbinden“: Hinweis „Hardware nur mit Chrome oder Edge“`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/firefox-hardware.png` });
  await hw.locator('button').last().click();
} catch (e) {
  check(false, `Abbruch: ${e.stack ?? e}`);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
