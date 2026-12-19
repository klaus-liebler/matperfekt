// Zoom im LaTeX-Editor (src/paper/zoom.ts): „Bearbeiten“ (Umbruch bleibt, Kommentare bleiben an ihrer Marke, Klick trifft die
// richtige Stelle) und PDF-Vorschau (scharf neu gezeichnet, Stelle unter der Maus bleibt, Doppelklick findet die Zeile).
// node test/e2e-paper-zoom.mjs [--dev]; SHOTS=<Ordner> legt Bildschirmfotos ab. Ohne TeX-Laufzeit (npm run fetch:tex) nur „Bearbeiten“.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const para = n => `Absatz ${n}: Der Regler hält die Höhe der Kugel im Rohr, auch wenn sich der Sollwert sprunghaft ändert und der Ventilator nur träge folgt. Die Messung läuft dabei mit fester Abtastzeit weiter.`;
const TEX = `\\documentclass{article}\n\\usepackage{todonotes}\n\\begin{document}\n\\section{Anfang}\n${Array.from({ length: 40 }, (_, i) => para(i + 1) + (i === 11 ? ' \\todo{Quelle fehlt}' : '')).join('\n\n')}\n\\end{document}\n`;
const dev = process.argv.includes('--dev'), port = 4194, shots = process.env.SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 } })).newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const label = () => page.locator('.la-zoom-value').textContent();
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const sheet = () => page.evaluate(() => {
  const q = s => document.querySelector(s), z = q('.la-sheet').currentCSSZoom, p = [...document.querySelectorAll('.pp-doc > p')];
  const r = q('.la-sheet').getBoundingClientRect(), b = q('.pp-bubble')?.getBoundingClientRect(), m = q('.pp-todo')?.getBoundingClientRect();
  return { z, width: r.width, lines: Math.round(p[4].getBoundingClientRect().height / z), dy: Math.abs(b.top - m.top) / z, gap: (b.left - r.right) / z };
});

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Zoom-Test', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async t => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Zoom-Test', { create: true });
    const w = await (await root.getFileHandle('test.tex', { create: true })).createWritable(); await w.write(t); await w.close();
  }, TEX);
  await page.click('start-page .sp-main');
  await page.waitForSelector('project-explorer [data-file="test.tex"]', { timeout: 15_000 });
  await page.dblclick('project-explorer [data-file="test.tex"]');
  await page.waitForSelector('latex-app:not([hidden]) .pp-bubble', { timeout: 60_000 });
  await page.waitForTimeout(500);

  // Bearbeiten
  const a = await sheet();
  check((await label()).trim() === '100 %', `Start bei ${(await label()).trim()}`);
  await page.locator('.pp-doc > p').nth(4).click();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control++');
  await page.waitForTimeout(200);
  const b = await sheet();
  check((await label()).trim() === '150 %' && Math.abs(b.width / a.width - 1.5) < 0.01, `Strg+Plus: ${(await label()).trim()}, Blatt ${a.width} → ${b.width} px`);
  check(Math.abs(b.lines - a.lines) <= 2, `Umbruch unverändert (Absatzhöhe ${a.lines} → ${b.lines})`);
  await page.locator('.pp-todo').scrollIntoViewIfNeeded();
  // Neu zeichnen lassen: Text tippen, dann muss die Blase weiter an der Marke stehen
  const p12 = page.locator('.pp-doc > p').nth(11), box = await p12.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 12 * 1.5);
  const hit = await page.evaluate(([x, y]) => { const s = getSelection(), r = s.getRangeAt(0).getBoundingClientRect(); return { x: r.left - x, y: r.top + r.height / 2 - y, text: s.anchorNode.textContent.slice(0, 10) }; }, [box.x + box.width / 2, box.y + 18]);
  check(Math.abs(hit.x) < 15 && Math.abs(hit.y) < 20 && hit.text.startsWith('Absatz 12'), `Klick setzt die Schreibmarke dort (${hit.x.toFixed(1)}/${hit.y.toFixed(1)} px, ${hit.text})`);
  await page.keyboard.type('xyz');
  await page.waitForTimeout(300);
  const c = await sheet();
  check(c.dy < 12 && Math.abs(c.gap - a.gap) < 2, `Kommentar bleibt an der Marke (Abstand ${c.dy.toFixed(1)}, Rand ${a.gap.toFixed(1)} → ${c.gap.toFixed(1)})`);
  await shot('zoom-bearbeiten-150');
  const pos = await page.evaluate(() => { const r = [...document.querySelectorAll('.pp-doc > p')][11].getBoundingClientRect(); return { x: r.left + 100, y: r.top + 5 }; });
  await page.mouse.move(pos.x, pos.y);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, 150); await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const d = await sheet(), after = await page.evaluate(() => [...document.querySelectorAll('.pp-doc > p')][11].getBoundingClientRect().top);
  check(d.z < 1.2 && Math.abs(after + 5 * d.z / 1.5 - pos.y) < 6, `Strg+Mausrad: ${(await label()).trim()}, Absatz bleibt unter der Maus (${(after + 5 * d.z / 1.5 - pos.y).toFixed(1)} px)`);
  await page.locator('.la-zoom button[aria-label="Seitenbreite"]').click();
  const f = await page.evaluate(() => { const w = document.querySelector('.la-wysiwyg'); return { over: w.scrollWidth - w.clientWidth, z: document.querySelector('.la-sheet').currentCSSZoom }; });
  check(f.over <= 1, `Seitenbreite: ${(f.z * 100).toFixed(0)} %, waagerecht ${f.over} px über`);
  const wys = (await label()).trim();

  // PDF-Vorschau
  if (!existsSync(fileURLToPath(new URL('../public/tex', import.meta.url)))) console.log('– PDF-Vorschau übersprungen: TeX-Laufzeit fehlt (npm run fetch:tex)');
  else {
    await page.locator('.rb-tab', { hasText: 'Dokument' }).click();
    await cmd('PDF-Vorschau').click();
    await page.waitForFunction(() => { const x = document.querySelectorAll('.la-pdf-page'); return x.length > 1 && [...x].every(y => y.dataset.px); }, null, { timeout: 40_000 }).catch(async e => { console.log(await page.evaluate(() => { const x = document.querySelector('latex-app'); return JSON.stringify({ mode: x.mode, busy: x.busy, progress: x.progress, tex: x.tex, pdf: x.doc?.pdf?.length, pages: x.doc?.pages, problems: x.doc?.problems, log: (x.doc?.log ?? '').slice(-1800), shown: [...document.querySelectorAll('.la-pdf-page')].map(y => y.dataset.px) }); })); throw e; });
    const pdf = () => page.evaluate(() => [...document.querySelectorAll('.la-pdf-page')].map(x => ({ w: x.getBoundingClientRect().width, px: x.width, top: x.getBoundingClientRect().top })));
    const p0 = await pdf();
    check((await label()).trim() === '100 %', `PDF-Vorschau hat ihren eigenen Zoom: ${(await label()).trim()}`);
    const v = await page.locator('.la-pdf').boundingBox(), at = { x: v.x + v.width / 2, y: v.y + 300 };
    const frac = await page.evaluate(y => { const r = document.querySelector('.la-pdf-page').getBoundingClientRect(); return (y - r.top) / r.height; }, at.y);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -350); await page.keyboard.up('Control');
    await page.waitForFunction(w => document.querySelector('.la-pdf-page').width > w * 1.8, p0[0].px, { timeout: 20_000 });
    const p1 = await pdf(), frac1 = await page.evaluate(y => { const r = document.querySelector('.la-pdf-page').getBoundingClientRect(); return (y - r.top) / r.height; }, at.y);
    check(Math.abs(p1[0].px / p1[0].w - p0[0].px / p0[0].w) < 0.02, `scharf gezeichnet: ${p0[0].px} → ${p1[0].px} Pixel bei ${(await label()).trim()}`);
    check(Math.abs(frac - frac1) < 0.005, `Stelle unter der Maus bleibt (${frac.toFixed(3)} → ${frac1.toFixed(3)})`);
    await shot('zoom-pdf-200');
    await page.evaluate(() => { const s = document.querySelector('.la-pdf'); s.scrollTop = s.scrollHeight; });
    await page.waitForFunction(w => { const x = [...document.querySelectorAll('.la-pdf-page')]; return x.at(-1).width > w * 1.8 && x[0].width <= w + 1; }, p0[0].px, { timeout: 20_000 }).then(() => check(true, 'beim Blättern: sichtbare Seite scharf, entfernte wieder klein'), () => check(false, 'Seiten beim Blättern nicht nachgezeichnet'));
    await page.locator('.la-pdf').click({ position: { x: 300, y: 200 } });
    await page.keyboard.press('Control+0');
    check((await label()).trim() === '100 %', 'Strg+0: 100 %');
    await page.keyboard.press('Control++'); await page.keyboard.press('Control++');
    check((await label()).trim() === '125 %', `Strg+Plus: ${(await label()).trim()}`);
    await page.evaluate(() => { document.querySelector('.la-pdf').scrollTop = 0; });
    const q = await page.locator('.la-pdf-page').first().boundingBox();
    await page.mouse.dblclick(q.x + q.width / 2, q.y + q.height * 0.3);
    await page.waitForFunction(() => document.querySelector('latex-app').mode === 'source', null, { timeout: 10_000 });
    await page.waitForFunction(() => (document.querySelector('latex-app').monaco?.getPosition()?.lineNumber ?? 1) > 1, null, { timeout: 20_000 });
    const ln = await page.evaluate(() => { const m = document.querySelector('latex-app').monaco, n = m.getPosition().lineNumber; return { n, text: m.getModel().getLineContent(n).slice(0, 12) }; });
    check(ln.n > 8 && ln.n < 60, `Doppelklick bei 125 % → Zeile ${ln.n} (${ln.text})`);
    check(await page.locator('.la-zoom').count() === 0, 'im Quelltext kein Zoom-Feld');
    await cmd('Bearbeiten').click();
    check((await label()).trim() === wys, `„Bearbeiten“ behält ${wys}`);
  }
} catch (e) { check(false, e.message); }
finally { await browser.close(); await (dev ? server.close() : new Promise(r => server.httpServer.close(r))); }
process.exit(failed ? 1 : 0);
