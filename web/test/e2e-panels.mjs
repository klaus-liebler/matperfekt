// Übersicht bei großen Modellen im echten Browser: Dateiliste und Blockbibliothek ein- und ausblenden (◂ im Kopf,
// schmale Leiste zum Wiedereinblenden, Ribbon, Strg+B / Strg+Umschalt+B, gemerkt nach Neuladen), keine waagerechte
// Bildlaufleiste über der ganzen Oberfläche (das eingeklappte Eigenschaftenfenster lag rechts außerhalb) und
// das DFRS-Beispiel passt bei 1920 × 1080 mit mindestens 70 % auf den Schirm. Scrollleisten der Zeichenfläche am Beispiel
// schwebekoerper-mega: erscheinen, wenn das Modell nicht ganz zu sehen ist, Mausrad scrollt, Strg+Mausrad zoomt, Schieber
// ziehen, Einpassen blendet sie aus, ein Block am Rand scrollt die Ansicht mit.
// Voraussetzung: npm run build
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4187, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const dfrs = readFileSync(resolve(import.meta.dirname, '../../examples/schwebekörper/praktikum-dfrs-strecke.mpm.json'), 'utf8');
const schwebe = readFileSync(resolve(import.meta.dirname, '../../examples/schwebekörper/schwebekoerper-mega.mpm.json'), 'utf8');
/** Elemente, die waagerecht scrollen (außer der Bibliothek, die senkrecht scrollt) */
const sideways = () => page.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX))
  .map(e => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`));
const zoom = () => page.evaluate(() => parseInt([...document.querySelectorAll('.sb-chip')].find(c => /%$/.test(c.textContent))?.textContent ?? '0'));
const shown = sel => page.evaluate(s => { const e = document.querySelector(s); return !!e && e.getBoundingClientRect().width > 40; }, sel);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Panels', { create: true }); });
  await page.goto('http://localhost:4187/');
  await page.evaluate(async text => {
    const d = await window.showDirectoryPicker(), w = await (await d.getFileHandle('dfrs.mpm.json', { create: true })).createWritable();
    await w.write(text[0]); await w.close();
    const v = await (await d.getFileHandle('schwebe.mpm.json', { create: true })).createWritable();
    await v.write(text[1]); await v.close();
  }, [dfrs, schwebe]);
  await page.click('start-page .sp-main');
  await page.dblclick('.pe-file[data-file="dfrs.mpm.json"] .pe-name');
  await page.waitForSelector('#diagram .blk');
  await page.waitForTimeout(500);

  check((await zoom()) >= 70, `DFRS-Beispiel eingepasst bei 1920 × 1080: ${await zoom()} % (mindestens 70 %)`);
  check((await sideways()).length === 0, `keine waagerechte Bildlaufleiste: ${JSON.stringify(await sideways())}`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  check((await sideways()).length === 0, `auch bei 1280 × 800 nicht: ${JSON.stringify(await sideways())}`);
  await page.setViewportSize({ width: 1920, height: 1080 });

  // Bibliothek: ◂ im Kopf, schmale Leiste, Strg+Umschalt+B, Ribbon-Knopf zeigt den Zustand
  check(await shown('.ma-palette'), 'Bibliothek beim ersten Start eingeblendet');
  await page.click('.ma-palette-head button');
  check(!(await shown('.ma-palette')) && await page.isVisible('.ma-palette-strip'), 'Bibliothek mit ◂ ausgeblendet, schmale Leiste „▸ Bibliothek“ bleibt');
  await page.click('.ma-palette-strip');
  check(await shown('.ma-palette'), 'Klick auf die Leiste blendet sie wieder ein');
  await page.click('#diagram', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+Shift+B');
  check(!(await shown('.ma-palette')), 'Strg+Umschalt+B blendet die Bibliothek aus');

  // Dateiliste: Strg+B, Ribbon-Knopf „Dateiliste“
  await page.keyboard.press('Control+B');
  check(!(await shown('project-explorer')) && await page.isVisible('.pe-strip'), 'Strg+B blendet die Dateiliste aus, Leiste „▸ Projekt“ bleibt');
  const width = () => page.evaluate(() => Math.round(document.querySelector('#diagram').getBoundingClientRect().width));
  check(await width() > 1920 - 2 * 26 - 20, `Zeichenfläche fast so breit wie das Fenster: ${await width()} px`);
  await page.click('.rb-tab:text-is("Ansicht")'); // Ansicht › Seiten › Dateiliste
  await page.click('.rb-cmd:has-text("Dateiliste"), button:has-text("Dateiliste")');
  check(await shown('project-explorer'), 'Ribbon „Dateiliste“ blendet sie wieder ein');
  await page.click('.rb-cmd:has-text("Dateiliste"), button:has-text("Dateiliste")');

  // Gemerkt nach Neuladen: Bibliothek und Dateiliste aus
  await page.reload();
  await page.waitForSelector('.pe-strip');
  check(!(await shown('project-explorer')), 'Dateiliste bleibt nach Neuladen ausgeblendet');
  await page.click('.pe-strip');
  await page.dblclick('.pe-file[data-file="dfrs.mpm.json"] .pe-name');
  await page.waitForSelector('#diagram .blk');
  check(!(await shown('.ma-palette')) && await page.isVisible('.ma-palette-strip'), 'Bibliothek bleibt nach Neuladen ausgeblendet');

  // Scrollleisten (Klaus' Fall: schwebekoerper-mega ragt rechts und unten über die Zeichenfläche)
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.dblclick('.pe-file[data-file="schwebe.mpm.json"] .pe-name');
  await page.waitForFunction(() => document.querySelector('.dt.active')?.textContent.includes('schwebe'));
  await page.waitForTimeout(300);
  const view = () => page.evaluate(() => ({ ...window.mp.editor.view }));
  const bars = () => page.evaluate(() => ['h', 'v'].map(a => { const b = document.querySelector(`.dg-bar.${a}`); return !!b && !b.hidden && b.getBoundingClientRect().width > 0; }));
  await page.evaluate(() => window.mp.editor.fit());
  check((await bars()).every(b => !b), `eingepasst: keine Scrollleisten (${await bars()})`);
  await page.evaluate(() => { window.mp.editor.actualSize(); window.mp.editor.zoom(1.5); });
  check((await bars()).every(Boolean), 'bei 150 % ragt das Modell hinaus: waagerechte und senkrechte Scrollleiste');
  // der Block, der am weitesten rechts unten liegt, ist nicht zu sehen
  // der Block ganz rechts, der nicht ganz zu sehen ist
  const far = await page.evaluate(() => { const s = document.querySelector('#diagram').getBoundingClientRect();
    return [...window.mp.model.blocks].sort((a, b) => b.x - a.x).find(b => { const r = document.querySelector(`#diagram [data-block="${CSS.escape(b.id)}"]`).getBoundingClientRect(); return r.right > s.right || r.bottom > s.bottom; })?.id ?? ''; });
  const visible = id => page.evaluate(id => {
    const b = document.querySelector(`#diagram [data-block="${CSS.escape(id)}"]`).getBoundingClientRect(), s = document.querySelector('#diagram').getBoundingClientRect();
    return b.left >= s.left && b.right <= s.right && b.top >= s.top && b.bottom <= s.bottom;
  }, id);
  check(!!far && !(await visible(far)), `Block „${far}“ liegt außerhalb`);
  // Mausrad senkrecht, Umschalt+Mausrad waagerecht
  const box = await page.locator('#diagram').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const v0 = await view();
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(100);
  const v1 = await view();
  check(v1.y < v0.y && v1.x === v0.x && v1.k === v0.k, `Mausrad scrollt senkrecht (y ${v0.y} → ${v1.y}), ohne Zoom`);
  await page.keyboard.down('Shift'); await page.mouse.wheel(0, 300); await page.keyboard.up('Shift');
  await page.waitForTimeout(100);
  const v2 = await view();
  check(v2.x < v1.x && v2.y === v1.y, `Umschalt+Mausrad scrollt waagerecht (x ${v1.x} → ${v2.x})`);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(600, 600);
  await page.waitForTimeout(200);
  // Rechte und untere Kante des Modells: Blöcke und Grafik (lange Texte reichen oft weiter als die Blöcke)
  const ends = await page.evaluate(() => {
    const s = document.querySelector('#diagram').getBoundingClientRect();
    const els = [...document.querySelectorAll('#diagram [data-block], #diagram [data-shape]')].map(e => ({ id: e.dataset.block ?? `Grafik ${e.dataset.shape}`, r: e.getBoundingClientRect() }));
    const right = [...els].sort((a, b) => b.r.right - a.r.right)[0], low = [...els].sort((a, b) => b.r.bottom - a.r.bottom)[0];
    return { right: right.id, low: low.id, ok: right.r.right <= s.right + 1 && low.r.bottom <= s.bottom + 1 };
  });
  check(ends.ok, `ganz nach rechts unten gescrollt: rechte Kante („${ends.right}“) und untere Kante („${ends.low}“) des Modells zu sehen`);
  const v3 = await view();
  await page.mouse.wheel(0, 2000);
  check((await view()).y === v3.y, 'am Ende des Modells scrollt das Mausrad nicht weiter ins Leere');
  // Schieber der waagerechten Leiste ganz nach links ziehen: der Anfang ist wieder zu sehen
  const near = await page.evaluate(() => [...window.mp.model.blocks].sort((a, b) => a.x - b.x)[0].id);
  const t = await page.locator('.dg-bar.h .dg-thumb').boundingBox();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2); await page.mouse.down(); await page.mouse.move(t.x - 2000, t.y + t.height / 2, { steps: 4 }); await page.mouse.up();
  const v4 = await view(), tl = await page.locator('.dg-bar.h .dg-thumb').boundingBox(), bl = await page.locator('.dg-bar.h').boundingBox();
  check(v4.x > v3.x && Math.abs(tl.x - bl.x) < 3 && await page.evaluate(id => { const b = document.querySelector(`#diagram [data-block="${CSS.escape(id)}"]`).getBoundingClientRect(), s = document.querySelector('#diagram').getBoundingClientRect(); return b.left >= s.left; }, near),
    `Schieber ganz nach links: x ${v3.x} → ${v4.x}, linker Block „${near}“ wieder zu sehen`);
  // Strg+Mausrad zoomt, die Leisten folgen
  const thumbW = (await page.locator('.dg-bar.h .dg-thumb').boundingBox()).width;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -300); await page.keyboard.up('Control');
  await page.waitForTimeout(100);
  const v5 = await view(), thumbW2 = (await page.locator('.dg-bar.h .dg-thumb').boundingBox()).width;
  check(v5.k > v4.k && thumbW2 < thumbW, `Strg+Mausrad zoomt (${(v4.k * 100).toFixed(0)} → ${(v5.k * 100).toFixed(0)} %), der Schieber wird kürzer (${thumbW.toFixed(0)} → ${thumbW2.toFixed(0)} px)`);
  // Klick in die Leiste blättert eine Seite
  const bv = await page.locator('.dg-bar.v').boundingBox(), tv = await page.locator('.dg-bar.v .dg-thumb').boundingBox();
  if (tv.y + tv.height < bv.y + bv.height - 10) {
    await page.mouse.click(bv.x + bv.width / 2, bv.y + bv.height - 4);
    check((await view()).y < v5.y, 'Klick unter den Schieber blättert nach unten');
  }
  // Block an den rechten Rand ziehen und halten: die Ansicht scrollt mit, der Block wandert weiter
  await page.evaluate(() => { window.mp.editor.actualSize(); });
  const blk = await page.locator(`#diagram [data-block="${near}"] .body`).boundingBox();
  const s = await page.locator('#diagram').boundingBox(), x0 = await page.evaluate(id => window.mp.model.blocks.find(b => b.id === id).x, near), vx = (await view()).x;
  await page.mouse.move(blk.x + 5, blk.y + 5); await page.mouse.down();
  await page.mouse.move(s.x + s.width - 8, blk.y + 5, { steps: 5 });
  await page.waitForTimeout(700);
  await page.mouse.up();
  const x1 = await page.evaluate(id => window.mp.model.blocks.find(b => b.id === id).x, near), vx1 = (await view()).x;
  check(vx1 < vx - 50 && x1 - x0 > (s.x + s.width - 8 - blk.x - 5) + 40, `am Rand gehalten: Ansicht scrollt mit (x ${vx} → ${vx1}), Block wandert über den Rand (${x0} → ${x1})`);
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.mp.editor.fit());
  check((await bars()).every(b => !b), 'Einpassen: Scrollleisten wieder weg');
  if (process.env.SHOTS) { await page.evaluate(() => window.mp.editor.zoom(2)); await page.screenshot({ path: `${process.env.SHOTS}/scrollleisten.png` }); }
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
