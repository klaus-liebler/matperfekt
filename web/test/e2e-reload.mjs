// Änderungen von außen im echten Browser (project/watch.ts, external-bar.ts): Dateien im Projektordner ändern, wie es ein
// anderes Programm täte (direkt über das Dateisystem, nicht über MatPerfekt), und prüfen:
// - neue Dateien erscheinen in der Dateiliste, gelöschte verschwinden
// - Skript ohne ungespeicherte Änderungen: neu geladen (Hinweis), Rückgängig holt den alten Text in einem Schritt
// - mit ungespeicherten Änderungen: Leiste „Neu laden · Meine Fassung behalten · Vergleichen“, Vergleichen zeigt den Monaco-Diff
// - Meine Fassung behalten: Speichern überschreibt ohne Rückfrage; eigenes Speichern löst keine Leiste aus
// - Modell und Schaltplan: neu geladen als ein Schritt im Verlauf
// - Befehl „Neu laden“ (Reiter Start)
// Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4186;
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
const ex = f => readFileSync(fileURLToPath(new URL(`../../examples/${f}`, import.meta.url)), 'utf8');

/** Schreibt wie ein anderes Programm: direkt in den Ordner (OPFS), an MatPerfekt vorbei */
const external = files => page.evaluate(async fs => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Reload-Test');
  for (const [name, text] of fs) {
    if (text === null) { await root.removeEntry(name); continue; }
    const w = await (await root.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close();
  }
}, files);
const disk = name => page.evaluate(async n => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Reload-Test')).getFileHandle(n)).getFile()).text(), name);
const front = () => page.evaluate(() => { const d = window.mp.documents.front; return { file: d?.file, text: d?.text ?? d?.history?.state, dirty: d?.dirty }; });
const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms });
const bar = () => page.locator('external-bar .bar');

const script = n => Array.from({ length: 8 }, (_, i) => `Disp(${i === 5 ? n : i});`).join('\n') + '\n';

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Reload-Test', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');

  // Neue Dateien von außen erscheinen in der Dateiliste
  await external([['skript.cs', script('A')], ['regelkreis.mpm.json', ex('modelle/pid-regelkreis.mpm.json')], ['teiler.mpsch', ex('schaltungen/01-spannungsteiler.mpsch')], ['bild.png', 'x']]);
  await page.waitForSelector('project-explorer [data-file="skript.cs"]', { timeout: 8000 });
  check(await page.locator('project-explorer [data-file="bild.png"]').count() === 1, 'neue Dateien von außen erscheinen in der Dateiliste');
  await external([['bild.png', null]]);
  await page.waitForSelector('project-explorer [data-file="bild.png"]', { state: 'detached', timeout: 8000 });
  check(true, 'gelöschte Datei verschwindet aus der Dateiliste');

  // Hochladen in den Baum: Datei auf einen Ordner ziehen
  await page.evaluate(async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Reload-Test'); const d = await root.getDirectoryHandle('bilder', { create: true }); const w = await (await d.getFileHandle('alt.png', { create: true })).createWritable(); await w.write('x'); await w.close(); });
  await page.waitForSelector('project-explorer details[data-folder="bilder/"]', { timeout: 8000 });
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['png'], 'hochgeladen.png', { type: 'image/png' }));
    const s = document.querySelector('project-explorer details[data-folder="bilder/"] > summary');
    s.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    s.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await page.waitForSelector('project-explorer [data-file="bilder/hochgeladen.png"]', { state: 'attached', timeout: 8000 });
  check(true, 'Datei auf den Ordner „bilder“ gezogen: liegt in bilder/');

  // Skript ohne ungespeicherte Änderungen: neu laden
  await page.dblclick('project-explorer [data-file="skript.cs"]');
  await page.waitForSelector('script-app .monaco-editor');
  await page.waitForTimeout(2500); // Wächter kennt die Datei
  await external([['skript.cs', script('B')]]);
  await until(() => window.mp.documents.front?.text?.includes('Disp(B)'));
  let f = await front();
  check(!f.dirty && f.text === script('B'), 'Skript von außen geändert: neu geladen, gilt als gespeichert');
  check((await page.locator('external-bar .note').textContent().catch(() => '')).includes('neu geladen'), 'Hinweis „Von außen geändert – neu geladen“');
  check(await page.evaluate(() => { const m = window.mp.documents.front.loadedModel; m.undo(); const t = m.getValue(); m.redo(); return t; }) === script('A'), 'Rückgängig holt den alten Text in einem Schritt');

  // Mit ungespeicherten Änderungen: Leiste, Vergleichen, Neu laden
  await page.evaluate(() => { const m = window.mp.documents.front.loadedModel; m.pushEditOperations([], [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text: '// meins\n' }], () => null); });
  await external([['skript.cs', script('C')]]);
  await bar().waitFor({ timeout: 8000 });
  check((await bar().textContent()).includes('skript.cs') && (await front()).text.startsWith('// meins'), 'ungespeicherte Änderungen: Leiste statt Neuladen, eigener Text bleibt');
  await page.click('external-bar button:text-is("Vergleichen")');
  await page.waitForSelector('dialog.mp-diff-dialog .monaco-diff-editor');
  await page.waitForTimeout(300);
  const diffText = await page.locator('dialog.mp-diff-dialog').textContent();
  check(diffText.includes('Disp(C)') && diffText.includes('meins'), 'Vergleichen zeigt Datei und eigene Fassung im Diff');
  await page.click('dialog.mp-diff-dialog button[data-a="reload"]');
  await until(() => window.mp.documents.front?.text?.includes('Disp(C)'));
  f = await front();
  check(!f.dirty && !f.text.includes('meins') && await bar().count() === 0, 'Neu laden aus dem Vergleich: Datei übernommen, Leiste weg');

  // Meine Fassung behalten: Speichern überschreibt ohne Rückfrage
  await page.evaluate(() => { const m = window.mp.documents.front.loadedModel; m.pushEditOperations([], [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text: '// meins 2\n' }], () => null); });
  await external([['skript.cs', script('D')]]);
  await bar().waitFor({ timeout: 8000 });
  await page.click('external-bar button:text-is("Meine Fassung behalten")');
  check(await bar().count() === 0 && (await front()).text.startsWith('// meins 2'), 'Meine Fassung behalten: Leiste weg, eigener Text bleibt');
  await page.locator('external-bar .note').waitFor({ state: 'detached', timeout: 8000 }); // Hinweis vom Neuladen davor
  await page.click('script-app .monaco-editor');
  await page.keyboard.press('Control+s');
  await until(() => !window.mp.documents.front.dirty);
  check(await page.locator('dialog[open]').count() === 0 && (await disk('skript.cs')).startsWith('// meins 2'), 'Speichern überschreibt ohne Rückfrage');
  await page.waitForTimeout(3000);
  const after = [await bar().count(), await page.locator('external-bar .note').textContent().catch(() => '')];
  check(after[0] === 0 && !after[1], `eigenes Speichern löst nichts aus ${after[1] ?? ''}`);

  // Befehl „Neu laden“ mit ungespeicherten Änderungen: fragt, liest neu
  await page.evaluate(() => { window.mp.documents.front.loadedModel.setValue('weg'); });
  await tab('Start').click();
  await cmd('Neu laden').click();
  await page.click('dialog[open] button:text-is("Neu laden")');
  await until(() => window.mp.documents.front?.text?.startsWith('// meins 2'));
  check(!(await front()).dirty, 'Befehl „Neu laden“ (Reiter Start) liest die Datei neu');

  // Modell: neu laden als ein Schritt im Verlauf, Diagramm zeigt den neuen Stand
  await page.dblclick('project-explorer [data-file="regelkreis.mpm.json"]');
  await until(() => window.mp.model.blocks.some(b => b.id === 'Regler'));
  await page.waitForTimeout(2500);
  const m = JSON.parse(ex('modelle/pid-regelkreis.mpm.json'));
  m.model.blocks.find(b => b.id === 'Regler').x += 100;
  await external([['regelkreis.mpm.json', JSON.stringify(m, null, 2)]]);
  await until(() => window.mp.model.blocks.find(b => b.id === 'Regler')?.x === 400);
  check(!(await front()).dirty, 'Modell von außen geändert: Diagramm neu geladen, gilt als gespeichert');
  await page.evaluate(() => { window.mp.documents.front.history.undo(); });
  check(JSON.parse(await page.evaluate(() => window.mp.documents.front.history.state)).blocks.find(b => b.id === 'Regler').x === 300, 'Rückgängig: ein Schritt zurück zum alten Modell');

  // Schaltplan
  await page.dblclick('project-explorer [data-file="teiler.mpsch"]');
  await until(() => window.mp.documents.front?.kind === 'schematic');
  await page.waitForTimeout(2500);
  await external([['teiler.mpsch', ex('schaltungen/01-spannungsteiler.mpsch').replace('"value":"2k"', '"value":"3k3"')]]);
  await until(() => window.mp.documents.front?.history?.state?.includes('3k3'));
  check(await page.evaluate(() => window.mp.documents.front.history.canUndo && !window.mp.documents.front.dirty), 'Schaltplan von außen geändert: neu geladen, Rückgängig möglich');
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
