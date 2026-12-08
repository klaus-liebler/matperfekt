// Blöcke vergrößern, drehen und spiegeln im echten Browser (ui/block-frame.ts): Strg+R, Strg+Umschalt+R, Strg+I, Eck- und
// Seitengriffe ziehen (auch am gedrehten Block), Rückgängig; Leitungen enden an den gedrehten Ports. Voraussetzung: npm run build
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
/** Größengriffe eines Blocks: [x, y, Richtung (nwse, nesw, ew, ns)] in Seitenpixeln */
const grips = id => page.evaluate(id => [...document.querySelectorAll(`[data-block="${id}"] .handle.size`)].map(h => { const r = h.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, ['nwse', 'nesw', 'ew', 'ns'].find(c => h.classList.contains(c))]; }), id);
/** Rahmen des Blocks (Lage der Griffe) in Seitenpixeln */
const frameBox = async id => { const h = await grips(id), xs = h.map(p => p[0]), ys = h.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
/** Seitengriff (dir ew/ns, side left/right/top/bottom) um dx, dy ziehen */
const pull = async (id, dir, side, dx, dy) => {
  await idle();
  const h = (await grips(id)).filter(p => p[2] === dir).sort((a, b) => dir === 'ew' ? a[0] - b[0] : a[1] - b[1]);
  const [x, y] = side === 'left' || side === 'top' ? h[0] : h.at(-1);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2); await page.mouse.move(x + dx, y + dy); await page.mouse.up();
};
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
  const handles = await grips(ids.u);
  const k = await page.evaluate(() => { const g = document.querySelector('#diagram > g').transform.baseVal.consolidate()?.matrix; return g ? g.a : 1; });
  await idle();
  const [hx, hy] = handles.find(h => h[2] === 'nwse' && h[0] > handles[0][0]); // unten rechts
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 20 * k, hy + 30 * k); await page.mouse.move(hx + 40 * k, hy + 60 * k); await page.mouse.up();
  const u = await block(ids.u);
  const after = await page.evaluate(id => [...document.querySelectorAll(`[data-in^="${id}:"]`)].map(c => c.getBoundingClientRect().y), ids.u);
  const spread = a => a.at(-1) - a[0];
  check(handles.length === 8 && Array.isArray(u.size) && u.size[1] > 60 && spread(after) > spread(before) + 10,
    `Eckgriff: Größe ${u.size?.join(' × ')}, Abstand erster bis letzter Eingang ${spread(before).toFixed(0)} → ${spread(after).toFixed(0)} px`);
  const lg = await lastLeg(ids.u), inU = await page.evaluate(id => { const c = document.querySelector(`[data-in="${id}:0"]`); return [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]; }, ids.u);
  check(lg.end[1] === u.y + inU[1], `Leitung endet am verschobenen Eingang (y ${lg.end[1]})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bloecke-drehen.png` });
  await key('Control+z');
  check((await block(ids.u)).size === undefined, 'Strg+Z nimmt die Größe zurück');
  // Seitengriffe: rechts ändert nur die Breite, unten nur die Höhe; die gegenüberliegende Kante bleibt
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.u);
  const u0 = await block(ids.u), box0 = await frameBox(ids.u);
  await pull(ids.u, 'ew', 'right', 40 * k, 0);
  const u1 = await block(ids.u), box1 = await frameBox(ids.u);
  check(Math.abs(box1.w - box0.w - 40 * k) < 2 * k && Math.abs(box1.h - box0.h) < 1 && u1.x === u0.x && u1.y === u0.y,
    `rechter Seitengriff: Breite ${box0.w.toFixed(0)} → ${box1.w.toFixed(0)} px, Höhe bleibt ${box1.h.toFixed(0)} px, linke Kante bleibt (x ${u1.x})`);
  await pull(ids.u, 'ns', 'bottom', 0, 30 * k);
  const u2 = await block(ids.u), box2 = await frameBox(ids.u);
  check(Math.abs(box2.h - box1.h - 30 * k) < 2 * k && Math.abs(box2.w - box1.w) < 1 && u2.y === u0.y,
    `unterer Seitengriff: Höhe ${box1.h.toFixed(0)} → ${box2.h.toFixed(0)} px, Breite bleibt, obere Kante bleibt (y ${u2.y})`);
  const cursors = await page.evaluate(id => [...document.querySelectorAll(`[data-block="${id}"] .handle.size`)].map(h => getComputedStyle(h).cursor).sort().join(), ids.u);
  check(cursors === 'ew-resize,ew-resize,nesw-resize,nesw-resize,ns-resize,ns-resize,nwse-resize,nwse-resize', `Mauszeiger der Griffe: ${cursors}`);
  // Linke Seite: die rechte Kante bleibt stehen
  const right0 = box2.x + box2.w;
  await pull(ids.u, 'ew', 'left', -20 * k, 0);
  const box3 = await frameBox(ids.u);
  check(Math.abs(box3.x + box3.w - right0) < 1 && box3.w > box2.w + 10 * k, `linker Seitengriff: rechte Kante bleibt (${right0.toFixed(0)} → ${(box3.x + box3.w).toFixed(0)}), Breite ${box3.w.toFixed(0)} px`);
  await key('Control+z'); await key('Control+z'); await key('Control+z');
  check((await block(ids.u)).size === undefined, 'Strg+Z nimmt die drei Seitengriff-Änderungen zurück');
  // Bild für die Hilfe: Verstärkung gedreht, Summe gespiegelt
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.g);
  await key('Control+r');
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.u);
  await key('Control+i');
  await idle();
  check((await block(ids.g)).rot === 90 && (await block(ids.u)).flip === true, 'Verstärkung gedreht und Summe gespiegelt, Leitungen neu verlegt');
  // Gedrehter Block: der rechte Seitengriff macht ihn auf dem Schirm breiter; im Block ist das die Höhe (Achsen getauscht)
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), ids.g);
  const g0 = await block(ids.g), gb0 = await frameBox(ids.g);
  await pull(ids.g, 'ew', 'right', 40 * k, 0);
  const g1 = await block(ids.g), gb1 = await frameBox(ids.g);
  const legG = await lastLeg(ids.g), inG = await center(`[data-in="${ids.g}:0"]`);
  check(gb1.w > gb0.w + 30 * k && Math.abs(gb1.h - gb0.h) < 1 && g1.x === g0.x && Array.isArray(g1.size) && g1.size[1] > g1.size[0] - 1,
    `gedrehter Block, rechter Seitengriff: auf dem Schirm ${gb0.w.toFixed(0)} → ${gb1.w.toFixed(0)} px breit, Größe im Block ${g1.size?.join(' × ')}`);
  check(Math.abs(legG.prev[0] - legG.end[0]) < 0.5 && legG.prev[1] < legG.end[1] && Math.abs(inG[0] - (gb1.x + gb1.w / 2)) < 2,
    'Eingang des gedrehten Blocks bleibt oben in der Mitte, die Leitung kommt senkrecht an');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bloecke-drehen2.png` });
  // Runder Summierer: aus der Bibliothek, Operatoren „+ + -“ → drei Eingänge, im Uhrzeigersinn → zweiter Eingang oben
  const sr = await page.evaluate(() => { window.mp.editor.addBlock('SumRound', 120, 320); const b = window.mp.model.blocks.at(-1); window.mp.editor.select({ kind: 'block', id: b.id }); return b.id; });
  const ports = id => page.evaluate(id => {
    const c = document.querySelector(`[data-block="${id}"] .body`).getBoundingClientRect(), mid = [c.x + c.width / 2, c.y + c.height / 2];
    const at = e => { const r = e.getBoundingClientRect(); return [Math.round(r.x + r.width / 2 - mid[0]), Math.round(r.y + r.height / 2 - mid[1])]; };
    return { ins: [...document.querySelectorAll(`[data-in^="${id}:"]`)].map(at), outs: [...document.querySelectorAll(`[data-out^="${id}:"]`)].map(at), r: Math.round(c.width / 2) };
  }, id);
  let sp = await ports(sr);
  check(sp.ins.length === 2 && sp.ins[0][0] === -sp.r && sp.ins[0][1] === 0 && sp.ins[1][0] === 0 && sp.ins[1][1] === sp.r && sp.outs[0][0] === sp.r,
    `Summe (rund) mit Vorgaben: + links, − unten, Ausgang rechts (${JSON.stringify(sp)})`);
  const field = name => page.locator('.ma-props label.ma-row', { has: page.locator(`.ma-key:text-is("${name}")`) });
  await field('Operatoren').locator('input').fill('+ + -');
  await field('Operatoren').locator('input').press('Enter');
  await until(id => document.querySelectorAll(`[data-in^="${id}:"]`).length === 3, sr);
  await field('Drehrichtung').locator('select').selectOption({ label: 'im Uhrzeigersinn' });
  await idle();
  sp = await ports(sr);
  const bad = await page.evaluate(id => document.querySelector(`[data-block="${id}"]`).classList.contains('bad') && document.querySelector(`[data-block="${id}"] > title`)?.textContent, sr);
  check(sp.ins.length === 3 && sp.ins[1][0] === 0 && sp.ins[1][1] === -sp.r && String(bad).includes('liegt auf dem Ausgang'),
    `„+ + -“ im Uhrzeigersinn: drei Eingänge, zweiter oben, Hinweis auf den dritten am Ausgang (${JSON.stringify(sp.ins)}; ${bad})`);
  // Größe ziehen: bleibt ein Kreis
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), sr);
  await pull(sr, 'ew', 'right', 40 * k, 0);
  const sb = await block(sr);
  check(Array.isArray(sb.size) && sb.size[0] === sb.size[1], `Summe (rund) vergrößert: bleibt quadratisch (${sb.size?.join(' × ')})`);
  // Konstante gedreht und ungleich gestreckt: Schrift bleibt unverzerrt
  const glyph = await page.evaluate(() => {
    const e = window.mp.editor; e.addBlock('Constant', 600, 300); const b = window.mp.model.blocks.at(-1); b.params.Wert = 20; b.rot = 90; b.size = [60, 120]; e.render();
    const c = document.querySelector(`[data-block="${b.id}"] .art text`).getCTM();
    return Math.hypot(c.a, c.b) / Math.hypot(c.c, c.d);
  });
  check(Math.abs(glyph - 1) < 1e-6, `Konstante gedreht und gestreckt: Schrift nicht verzerrt (Verhältnis ${glyph.toFixed(3)})`);
} catch (e) {
  check(false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
