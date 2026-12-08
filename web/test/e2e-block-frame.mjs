// Blöcke vergrößern, drehen und spiegeln im echten Browser (ui/block-frame.ts): Strg+R, Strg+Umschalt+R, Strg+I, Eckgriff
// ziehen, Rückgängig; Leitungen enden an den gedrehten Ports. Voraussetzung: npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4183, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 60000 });
// Die modale Ladeanzeige (.NET wird nach der ersten Änderung nachgeladen) fängt Tasten und Maus ab
const idle = () => page.waitForFunction(() => !document.querySelector('dialog.mp-loading[open]'), null, { timeout: 60000 });
const key = async k => { await idle(); await page.keyboard.press(k); };
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
/** Mitte eines Elements in Seitenpixeln */
const center = sel => page.evaluate(sel => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b && [b.x + b.width / 2, b.y + b.height / 2]; }, sel);
const block = id => page.evaluate(id => structuredClone(window.mp.model.blocks.find(b => b.id === id)), id);
/** Leitung zum Eingang von id: Endpunkt und die Richtung des letzten Stücks */
const lastLeg = id => page.evaluate(id => {
  const p = document.querySelector(`#diagram g.line[data-line="${window.mp.model.lines.findIndex(l => l.to.block === id)}"] path`).getAttribute('d');
  const pts = p.slice(1).split(' L').map(s => s.split(',').map(Number));
  return { end: pts.at(-1), prev: pts.at(-2) };
}, id);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Modelle', { create: true }); });
  await page.goto('http://localhost:4183/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await cmd('Modell').click();
  await page.fill('dialog[open] input', 'Drehen');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await until(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation');
  const ids = await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model;
    for (const [t, x, y] of [['Step', 40, 40], ['Gain', 200, 40], ['Sum', 200, 200]]) e.addBlock(t, x, y);
    const [s, g, u] = m.blocks.map(b => b.id);
    m.lines.push({ from: { block: s, port: 0 }, to: { block: g, port: 0 } }, { from: { block: g, port: 0 }, to: { block: u, port: 0 } });
    e.fit();
    return { s, g, u };
  });
  // Strg+R am markierten Verstärker: Eingang oben, Ausgang unten; die Seite lädt nicht neu
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.g);
  await page.locator('#diagram').hover();
  await page.evaluate(() => { window.__mark = 1; });
  await key('Control+r');
  let g = await block(ids.g);
  const [inP, outP, body] = [await center(`[data-in="${ids.g}:0"]`), await center(`[data-out="${ids.g}:0"]`), await center(`[data-block="${ids.g}"] .body`)];
  check(g.rot === 90 && inP[1] < body[1] - 10 && outP[1] > body[1] + 10 && Math.abs(inP[0] - outP[0]) < 2,
    `Strg+R: rot = ${g.rot}, Eingang oben (y ${inP[1].toFixed(0)}), Ausgang unten (y ${outP[1].toFixed(0)}), Mitte y ${body[1].toFixed(0)}`);
  check(await page.evaluate(() => window.__mark === 1), 'Strg+R lädt die Seite nicht neu');
  const leg = await lastLeg(ids.g);
  check(leg.prev[0] === leg.end[0] && leg.prev[1] < leg.end[1], `Leitung kommt von oben senkrecht an den Eingang (${leg.prev} → ${leg.end})`);
  // Strg+Umschalt+R dreht zurück, Strg+I spiegelt
  await key('Control+Shift+R');
  g = await block(ids.g);
  check(g.rot === undefined, `Strg+Umschalt+R: wieder ungedreht (rot ${g.rot})`);
  await key('Control+i');
  g = await block(ids.g);
  const [inF, outF] = [await center(`[data-in="${ids.g}:0"]`), await center(`[data-out="${ids.g}:0"]`)];
  check(g.flip === true && inF[0] > outF[0], `Strg+I: gespiegelt, Eingang rechts (x ${inF[0].toFixed(0)}), Ausgang links (x ${outF[0].toFixed(0)})`);
  await key('Control+z');
  g = await block(ids.g);
  check(g.flip === undefined, 'Strg+Z nimmt das Spiegeln zurück');
  // Summe vergrößern: Eckgriff unten rechts 40 px nach rechts, 60 px nach unten; die drei Eingänge verteilen sich
  await page.evaluate(() => { const v = window.mp.editor; v.actualSize?.(); });
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.u);
  const before = await page.evaluate(id => [...document.querySelectorAll(`[data-in^="${id}:"]`)].map(c => c.getBoundingClientRect().y), ids.u);
  const handles = await page.evaluate(id => [...document.querySelectorAll(`[data-block="${id}"] .handle.size`)].map(h => { const r = h.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }), ids.u);
  const k = await page.evaluate(() => { const g = document.querySelector('#diagram > g').transform.baseVal.consolidate()?.matrix; return g ? g.a : 1; });
  await idle();
  const [hx, hy] = handles[3];
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 20 * k, hy + 30 * k); await page.mouse.move(hx + 40 * k, hy + 60 * k); await page.mouse.up();
  const u = await block(ids.u);
  const after = await page.evaluate(id => [...document.querySelectorAll(`[data-in^="${id}:"]`)].map(c => c.getBoundingClientRect().y), ids.u);
  const spread = a => a.at(-1) - a[0];
  check(handles.length === 4 && Array.isArray(u.size) && u.size[1] > 60 && spread(after) > spread(before) + 10,
    `Eckgriff: Größe ${u.size?.join(' × ')}, Abstand erster bis letzter Eingang ${spread(before).toFixed(0)} → ${spread(after).toFixed(0)} px`);
  const lg = await lastLeg(ids.u), inU = await page.evaluate(id => { const c = document.querySelector(`[data-in="${id}:0"]`); return [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]; }, ids.u);
  check(lg.end[1] === u.y + inU[1], `Leitung endet am verschobenen Eingang (y ${lg.end[1]})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bloecke-drehen.png` });
  await key('Control+z');
  check((await block(ids.u)).size === undefined, 'Strg+Z nimmt die Größe zurück');
  // Bild für die Hilfe: Verstärkung gedreht, Summe gespiegelt
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.g);
  await key('Control+r');
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.u);
  await key('Control+i');
  await idle();
  check((await block(ids.g)).rot === 90 && (await block(ids.u)).flip === true, 'Verstärkung gedreht und Summe gespiegelt, Leitungen neu verlegt');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bloecke-drehen2.png` });
} catch (e) {
  check(false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
