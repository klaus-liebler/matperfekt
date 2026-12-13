// Zeichnen in Diagrammen im echten Browser: Scope-Fenster und Skript-Bild mit derselben Werkzeugleiste. Wendetangente,
// Glättungsfenster an den Griffen, Waagerechte (Klick und Umschalt-Ziehen), Schnittpunkte (Δ = T_B im SVG), Entf, Strg+Z,
// Speichern im Modell, PNG- und SVG-Export.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4179, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const idle = () => page.waitForFunction(() => !document.querySelector('dialog.mp-loading[open]'), null, { timeout: 60000 });
/** Inhalt einer Datei, die ein Klick herunterlädt */
const download = async (click, binary = false) => {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  const buf = Buffer.concat(chunks);
  return { name: d.suggestedFilename(), text: binary ? '' : buf.toString('utf8'), buf };
};

// PT2 mit T1 = T2 = 1 s und K = 2, Sprung bei 1 s: T_E = 0,28 s, T_B = 2,72 s
const model = {
  format: 'matperfekt-model', version: 1, name: 'pt2',
  model: { stopTime: 12, step: 0.01, solver: 'rk4', blocks: [
    { id: 'Step', type: 'Step', x: 40, y: 40, params: { Zeit: 1, Endwert: 1, Anfangswert: 0 } },
    { id: 'PT2', type: 'TransferFcn', x: 180, y: 40, params: { Zaehler: [2], Nenner: [1, 2, 1] } },
    { id: 'Scope', type: 'Scope', x: 340, y: 40, params: { Eingaenge: 1 }, window: { open: true, x: 20, y: 120, w: 760, h: 440 } },
  ], lines: [{ from: { block: 'Step', port: 0 }, to: { block: 'PT2', port: 0 } }, { from: { block: 'PT2', port: 0 }, to: { block: 'Scope', port: 0 }, name: 'y' }] },
  csharp: '',
};

/** Knöpfe, die nicht ganz sichtbar sind (außerhalb des Fensters oder überdeckt: Mitte, oberer und unterer Rand), und ob alle Symbole ganz im Knopf liegen */
const covered = (p, sel) => p.evaluate(sel => {
  const all = [...document.querySelectorAll(sel)].filter(b => b.offsetParent);
  const bad = all.filter(b => {
    const r = b.getBoundingClientRect(), mine = (x, y) => b.contains(document.elementFromPoint(x, y));
    return r.width < 8 || r.height < 12 || r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight
      || !mine(r.left + r.width / 2, r.top + r.height / 2) || !mine(r.left + r.width / 2, r.top + 1) || !mine(r.left + r.width / 2, r.bottom - 1);
  }).map(b => b.textContent.trim() || b.title);
  const icons = all.every(b => [...b.querySelectorAll('.ti')].every(i => { const r = i.getBoundingClientRect(), q = b.getBoundingClientRect(); return r.height >= 10 && r.top >= q.top && r.bottom <= q.bottom; }));
  return [bad, icons && all.length > 0];
}, sel);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Zeichnen', { create: true }); });
  await page.goto('http://localhost:4179/');
  await page.evaluate(async text => {
    const d = await window.showDirectoryPicker(), w = await (await d.getFileHandle('pt2.mpm.json', { create: true })).createWritable();
    await w.write(text); await w.close();
    const c = await (await d.getFileHandle('messung.cs', { create: true })).createWritable();
    await c.write(['// Verrauschte Sprungantwort eines PT2 (T = 1 s, K = 2)', 'var rnd = new Random(1);', 'var t = Linspace(0, 15, 1501);',
      'var y = t.Select(x => 2 * (1 - (1 + x) * Math.Exp(-x)) + 0.06 * (2 * rnd.NextDouble() - 1)).ToArray();',
      'Title("Messung");', 'Plot(t, y, "gemessen");'].join('\n'));
    await c.close();
  }, JSON.stringify(model));
  await page.click('start-page .sp-main');
  await page.dblclick('.pe-file[data-file="pt2.mpm.json"] .pe-name');
  await page.waitForSelector('scope-window canvas');
  await page.evaluate(() => window.mp.run());
  await idle();
  await page.waitForFunction(() => document.querySelector('scope-window')?.data.t.length > 1000, null, { timeout: 60000 });
  const sw = page.locator('scope-window');
  const box = await sw.locator('canvas').boundingBox();
  /** Pixel (Seite) eines Datenpunkts im Scope */
  const at = (x, y) => page.evaluate(([x, y]) => { const a = document.querySelector('scope-window').drawAxes[0].plotted; return [a.px(x), a.py(y)]; }, [x, y]).then(([px, py]) => [box.x + px, box.y + py]);
  const drawings = () => page.evaluate(() => structuredClone(window.mp.model.blocks.find(b => b.id === 'Scope').window?.drawings ?? []));

  // Wendetangente auf Knopfdruck, im Modell gespeichert
  await sw.locator('button:text-is("Wendepunkt")').click();
  let d = await drawings();
  check(d[0]?.length === 1 && d[0][0].kind === 'tangent' && Math.abs(d[0][0].at - 2) < 0.15, `Wendepunkt: Tangente bei t = ${d[0]?.[0]?.at?.toFixed(2)} s (PT2: 2 s), im Modell gespeichert`);
  // Griffe links und rechts je 15 px nach außen ziehen: Fenster breiter, Mitte bleibt
  const handles = () => page.evaluate(() => { const w = document.querySelector('scope-window'); return w.tools.handlePixels(w.querySelector('canvas'), 0, 0); });
  const before = d[0][0];
  const pull = async ([x, y], dx) => { await page.mouse.move(box.x + x, box.y + y); await page.mouse.down(); await page.mouse.move(box.x + x + dx, box.y + y, { steps: 4 }); await page.mouse.up(); };
  await pull((await handles())[2], 15);
  d = await drawings();
  const right = d[0][0].to > before.to + 0.1 && d[0][0].from === before.from && d[0][0].at === before.at;
  await pull((await handles())[1], -15);
  d = await drawings();
  check(right && d[0][0].from < before.from - 0.1 && d[0][0].at === before.at, `Griffe rechts und links: Glättungsfenster ${(before.to - before.from).toFixed(2)} → ${(d[0][0].to - d[0][0].from).toFixed(2)} s, Mitte bleibt`);
  // Waagerechte bei 0 (nur klicken) und bei 2 (ziehen mit Umschalt, leicht schräg)
  await sw.locator('button:text-is("Gerade")').click();
  const [x0, y0] = await at(6, 0);
  await page.mouse.click(x0, y0);
  await sw.locator('button:text-is("Gerade")').click();
  const [xa, ya] = await at(5, 2), [xb, yb] = await at(9, 2.1);
  await page.keyboard.down('Shift');
  await page.mouse.move(xa, ya); await page.mouse.down(); await page.mouse.move(xb, yb, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Shift');
  d = await drawings();
  const [h0, h2] = [d[0][1], d[0][2]];
  check(d[0].length === 3 && h0?.a.y === h0?.b.y && Math.abs(h0.a.y) < 0.05 && h2?.a.y === h2?.b.y && Math.abs(h2.a.y - 2) < 0.05,
    `Waagerechte bei y = ${h0?.a.y.toFixed(3)} (Klick) und ${h2?.a.y.toFixed(3)} (Umschalt-Ziehen)`);
  // SVG mit Schnittpunkten: Δ auf der Tangente = T_B
  const svg = await download(() => sw.locator('button:text-is("SVG")').click());
  const delta = Number(/Δ = ([\d,]+) s/.exec(svg.text)?.[1].replace(',', '.'));
  const cross = [...svg.text.matchAll(/\(([\d,]+) s \| /g)].map(m => Number(m[1].replace(',', '.'))).sort((a, b) => a - b);
  check(svg.name === 'Scope.svg' && /^<svg/.test(svg.text) && !svg.text.includes('#11151c') && Math.abs(delta - Math.E) < 0.15 && Math.abs(cross[0] - 1 - 0.28) < 0.05,
    `SVG ${svg.name}: hell, Schnittpunkte bei ${cross.join(', ')} s → T_E = ${(cross[0] - 1).toFixed(2)} s, Δ = T_B = ${delta} s`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zeichnen-scope.png` });
  const png = await download(() => sw.locator('button:text-is("PNG")').click(), true);
  check(png.name === 'Scope.png' && png.buf.subarray(1, 4).toString() === 'PNG' && png.buf.length > 5000, `PNG ${png.name}, ${png.buf.length} Bytes`);
  // Waagerechte wählen (Griff), Entf löscht, Strg+Z holt sie zurück; das Diagramm im Editor bleibt
  const blocks = await page.evaluate(() => window.mp.model.blocks.length);
  const [ha] = await page.evaluate(() => { const w = document.querySelector('scope-window'); return w.tools.handlePixels(w.querySelector('canvas'), 0, 2); });
  await page.mouse.click(box.x + ha[0], box.y + ha[1]);
  await page.keyboard.press('Delete');
  const afterDelete = (await drawings())[0].length;
  await page.keyboard.press('Control+z');
  const afterUndo = (await drawings())[0].length;
  check(afterDelete === 2 && afterUndo === 3 && (await page.evaluate(() => window.mp.model.blocks.length)) === blocks, `Entf löscht die Gerade (${afterDelete}), Strg+Z holt sie zurück (${afterUndo}), Blöcke unberührt`);
  // Neuer Lauf: Zeichnungen bleiben
  await page.evaluate(() => window.mp.run());
  await page.waitForTimeout(500);
  check((await drawings())[0].length === 3, 'Zeichnungen bleiben über einen neuen Lauf');

  // Waagrechte bei 63 % des Endwerts (2 · 0,632 = 1,264): Schnitt mit der Kurve bei t ≈ 1 + 2,15 s; Senkrechte bei t = 5 s zeigt den Kurvenwert
  await sw.locator('button:text-is("Waagrechte")').click();
  const [wx, wy] = await at(8, 1.2642);
  await page.mouse.click(wx, wy);
  await sw.locator('button:text-is("Senkrechte")').click();
  const [vx, vy] = await at(5, 0.5);
  await page.mouse.click(vx, vy);
  d = await drawings();
  const hl = d[0].find(q => q.kind === 'hline'), vl = d[0].find(q => q.kind === 'vline');
  check(hl && Math.abs(hl.y - 1.2642) < 0.03 && vl && Math.abs(vl.x - 5) < 0.05, `Waagrechte bei y = ${hl?.y?.toFixed(3)}, Senkrechte bei t = ${vl?.x?.toFixed(3)} s, im Modell gespeichert`);
  const svgHV = await download(() => sw.locator('button:text-is("SVG")').click());
  const pts = [...svgHV.text.matchAll(/\((-?[\d,]+) s \| (-?[\d,]+)\)/g)].map(m => [Number(m[1].replace(',', '.')), Number(m[2].replace(',', '.'))]);
  const tau = pts.find(([x, y]) => Math.abs(y - hl.y) < 1e-3 && x > 2.5 && x < 3.8), at5 = pts.find(([x]) => Math.abs(x - vl.x) < 1e-3);
  check(/y = 1,2\d/.test(svgHV.text) && /t = [45],\d+ s/.test(svgHV.text) && tau && at5 && Math.abs(at5[1] - 2 * (1 - (1 + (vl.x - 1)) * Math.exp(-(vl.x - 1)))) < 0.01,
    `SVG: Waagrechte schneidet die Kurve bei t = ${tau?.[0]} s, Senkrechte zeigt y = ${at5?.[1]} (Kurve: ${(2 * (1 - (1 + (vl.x - 1)) * Math.exp(-(vl.x - 1)))).toFixed(4)})`);
  // Waagrechte am Griff mit Umschalt ziehen: rastet auf dem Kurvenwert ein
  const hIdx = d[0].indexOf(d[0].find(q => q.kind === 'hline'));
  const [hh] = await page.evaluate(i => { const w = document.querySelector('scope-window'); return w.tools.handlePixels(w.querySelector('canvas'), 0, i); }, hIdx);
  const [sx, sy] = await at(5, 1.6);
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + hh[0], box.y + hh[1]); await page.mouse.down(); await page.mouse.move(sx, sy, { steps: 4 }); await page.mouse.up();
  await page.keyboard.up('Shift');
  const snapped = (await drawings())[0][hIdx];
  check(Math.abs(snapped.y - 2 * (1 - 5 * Math.exp(-4))) < 0.01, `Umschalt-Ziehen: Waagrechte rastet auf dem Kurvenwert bei t = 5 s ein (y = ${snapped.y.toFixed(4)})`);
  // Wert per Tastatur (Klaus, 9.12.2026): Doppelklick auf „y = …“, „0,632“ eingeben, Enter. Esc bricht ab, Strg+Z nimmt zurück
  const labelAt = i => page.evaluate(i => { const w = document.querySelector('scope-window'); w.requestUpdate(); return w.tools.labelPixels(0, i); }, i);
  let lb = await labelAt(hIdx);
  await page.mouse.dblclick(box.x + lb.x + lb.w / 2, box.y + lb.y + lb.h / 2);
  const field = page.locator('input.draw-value');
  const shown = await field.inputValue();
  await field.fill('0,632'); await field.press('Enter');
  const typed = (await drawings())[0][hIdx];
  // Schnitt der Kurve 2 (1 − (1 + τ) e^−τ) mit 0,632, τ = t − 1 (Bisektion)
  let lo = 0, hi = 5;
  for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (2 * (1 - (1 + m) * Math.exp(-m)) < 0.632) lo = m; else hi = m; }
  const tCross = 1 + lo;
  const svgTyped = await download(() => sw.locator('button:text-is("SVG")').click());
  const crossTyped = [...svgTyped.text.matchAll(/\((-?[\d,]+) s \| (-?[\d,]+)\)/g)].map(m => [Number(m[1].replace(',', '.')), Number(m[2].replace(',', '.'))])
    .find(([x, y]) => Math.abs(y - 0.632) < 1e-3);
  check(shown === snapped.y.toPrecision(4).replace(/\.?0+$/, '').replace('.', ',') && typed.y === 0.632 && !(await field.count()) && /y = 0,632/.test(svgTyped.text) && crossTyped && Math.abs(crossTyped[0] - tCross) < 0.02,
    `Doppelklick auf „y = ${shown}“, Eingabe „0,632“ + Enter: Waagrechte bei ${typed.y}, Schnittpunkt t = ${crossTyped?.[0]} s (Kurve: ${tCross.toFixed(3)} s)`);
  lb = await labelAt(hIdx);
  await page.mouse.dblclick(box.x + lb.x + lb.w / 2, box.y + lb.y + lb.h / 2);
  await field.fill('9'); await field.press('Escape');
  const escaped = (await drawings())[0][hIdx].y;
  const vIdx = (await drawings())[0].findIndex(q => q.kind === 'vline');
  lb = await labelAt(vIdx);
  await page.mouse.dblclick(box.x + lb.x + lb.w / 2, box.y + lb.y + lb.h / 2);
  await field.fill('t = 4.5 s'); await field.press('Enter');
  const vTyped = (await drawings())[0][vIdx].x;
  await sw.locator('canvas').focus();
  await page.keyboard.press('Control+z');
  const vBack = (await drawings())[0][vIdx].x;
  check(escaped === 0.632 && vTyped === 4.5 && Math.abs(vBack - 5) < 0.05, `Esc bricht ab (y bleibt ${escaped}); Senkrechte „t = 4.5 s“ → ${vTyped} s, Strg+Z → ${vBack.toFixed(3)} s`);
  // Achsen eingeschränkt (Klaus, 9.12.2026): die Waagrechte reicht trotzdem vom linken bis zum rechten Rand des Zeichenbereichs
  const inkAlong = () => sw.evaluate((w, i) => {
    const a = w.drawAxes[0], p = a.plotted, c = w.querySelector('canvas'), g = c.getContext('2d'), k = c.width / c.clientWidth;
    const row = Math.round(p.py(w.tools.current()[0][i].y) * k), { x: L, w: W } = p.area;
    // Anteil der Abschnitte (je 12 px) über die Breite, in denen die gestrichelte Linie Farbe hat. Liegt die Linie nicht
    // mittig auf einer Pixelzeile, verteilt sie sich auf zwei Zeilen mit Deckkraft um 190 (so mit der Schrift des CI-Runners)
    let hit = 0, n = 0;
    for (let x = L + 30; x + 12 <= L + W - 2; x += 12, n++) {
      const d = g.getImageData(Math.round(x * k), row - 1, Math.round(12 * k), 3).data;
      for (let q = 0; q < d.length; q += 4) if (d[q + 3] > 100 && d[q] + d[q + 1] + d[q + 2] < 600) { hit++; break; }
    }
    return [hit / n, p.xlim];
  }, hIdx);
  const full = await inkAlong();
  await page.evaluate(() => document.querySelector('scope-window').change({ xlim: [9, 10], ylim: [0, 2.2] }));
  await page.waitForTimeout(300);
  const zoomed = await inkAlong();
  await page.evaluate(() => document.querySelector('scope-window').change({ xlim: [-50, 60], ylim: [0, 2.2] }));
  await page.waitForTimeout(300);
  const wider = await inkAlong();
  await page.evaluate(() => document.querySelector('scope-window').change({ xlim: undefined, ylim: undefined }));
  await page.waitForTimeout(300);
  check(full[0] > 0.4 && zoomed[0] > 0.4 && wider[0] > 0.4,
    `Waagrechte über die ganze Breite: ganz ${(full[0] * 100).toFixed(0)} %, t 9…10 s ${(zoomed[0] * 100).toFixed(0)} %, t −50…60 s ${(wider[0] * 100).toFixed(0)} % der Abschnitte mit Linie (xlim ${zoomed[1]} / ${wider[1]})`);
  // schmales Fenster: Knöpfe zeigen nur ihr Symbol, Name und Bedienung stehen im Tooltip
  const wide = await sw.locator('button:text-is("Waagrechte")').evaluate(b => [getComputedStyle(b).fontSize, !!b.querySelector('svg.ti')]);
  await page.evaluate(() => { const w = document.querySelector('scope-window'); w.change({ w: 520 }); });
  await page.waitForTimeout(200);
  const narrow = await sw.locator('button:text-is("Waagrechte")').evaluate(b => [getComputedStyle(b).fontSize, b.title, b.getBoundingClientRect().width]);
  const navH = await sw.locator('nav').evaluate(n => n.getBoundingClientRect().height);
  check(wide[0] !== '0px' && wide[1] && narrow[0] === '0px' && narrow[1].startsWith('Waagrechte:') && narrow[2] < 30,
    `Breites Fenster: Symbol + Text; schmal (520 px): nur Symbol (${narrow[2].toFixed(0)} px), Tooltip „${narrow[1].slice(0, 40)}…“, Leiste ${navH.toFixed(0)} px hoch`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zeichnen-schmal.png` });
  await page.evaluate(() => { const w = document.querySelector('scope-window'); w.change({ w: 760 }); });
  await page.waitForTimeout(200);
  // Hell ist die Vorgabe (wie die übrige Oberfläche); „Dunkel“ schaltet um und bleibt gemerkt, Export bleibt hell
  const look = () => sw.evaluate(w => [w.classList.contains('sw-dark'), getComputedStyle(w.querySelector('.sw-plot')).backgroundColor, localStorage.getItem('matperfekt.scopeDark')]);
  const light = await look();
  await sw.locator('button:text-is("Dunkel")').click();
  const darkNow = await look();
  const svgDark = await download(() => sw.locator('button:text-is("SVG")').click());
  await sw.locator('button:text-is("Dunkel")').click();
  check(!light[0] && light[1] === 'rgb(255, 255, 255)' && darkNow[0] && darkNow[1] !== 'rgb(255, 255, 255)' && darkNow[2] === '1' && !svgDark.text.includes('#11151c') && (await look())[2] === '0',
    `Scope hell als Vorgabe (${light[1]}), „Dunkel“ schaltet um (${darkNow[1]}) und wird gemerkt, SVG-Export bleibt hell`);

  // Scope abdocken: auch im eigenen Fenster ist die Leiste ganz sichtbar
  const [swPop] = await Promise.all([page.waitForEvent('popup'), sw.locator('button:text-is("Abdocken")').click()]);
  await swPop.waitForSelector('scope-window canvas');
  const [hiddenSw, iconsSw] = await covered(swPop, 'scope-window nav button');
  if (process.env.SHOTS) await swPop.screenshot({ path: `${process.env.SHOTS}/scope-abgedockt.png` });
  await Promise.all([swPop.waitForEvent('close'), swPop.locator('button:text-is("Andocken")').click()]);
  await page.waitForSelector('scope-window canvas');
  check(!hiddenSw.length && iconsSw, `Scope abgedockt: alle Knöpfe und Symbole ganz sichtbar${hiddenSw.length ? ` – verdeckt: ${hiddenSw.join(', ')}` : ''}, „Andocken“ holt es zurück`);

  // Skript-Bild: dieselbe Leiste, verrauschte Messung
  await page.dblclick('.pe-file[data-file="messung.cs"] .pe-name');
  await page.waitForFunction(() => document.querySelector('.dt.active > span')?.textContent === 'messung.cs');
  const ran = await page.evaluate(() => window.mp.runScript());
  check(ran, `Skript mit verrauschter Messung läuft${ran ? '' : ': ' + await page.evaluate(() => window.mp.log().filter(e => e.level === 'error').map(e => e.text).join(' / '))}`);
  await page.waitForSelector('script-figures .sa-fig canvas');
  const tools = page.locator('script-figures .sa-fig-tools').first();
  check(await tools.locator('button:text-is("Tangente")').count() === 1 && await tools.locator('button:text-is("SVG")').count() === 1, 'Skript-Bild: Gerade, Tangente, Wendepunkt, Löschen, PNG, SVG');
  await tools.locator('button:text-is("Wendepunkt")').click();
  const fig = () => page.evaluate(() => { const f = document.querySelector('script-figures'); return structuredClone([...f.drawings.values()][0]); });
  let s = await fig();
  check(s?.[0]?.[0]?.kind === 'tangent' && Math.abs(s[0][0].at - 1) < 0.4, `Wendetangente an die Messung bei t = ${s?.[0]?.[0]?.at?.toFixed(2)} s`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zeichnen-skript.png` });
  const svg2 = await download(() => tools.locator('button:text-is("SVG")').click());
  check(svg2.name === 'Messung.svg' && /Steigung -?[\d,]+.*\(Fenster [\d,]+/.test(svg2.text), `SVG ${svg2.name} mit Tangente und Fenster`);
  // Skript-Bild: Waagrechte setzen, Doppelklick auf ihren Wert, „1,5“ + Enter
  await tools.locator('button:text-is("Waagrechte")').click();
  const sc = page.locator('script-figures .sa-fig canvas[data-axis]').first(), sbox = await sc.boundingBox();
  await page.mouse.click(sbox.x + sbox.width * 0.6, sbox.y + sbox.height * 0.4);
  const sIdx = (await fig())[0].findIndex(q => q.kind === 'hline');
  const slb = await page.evaluate(i => { const f = document.querySelector('script-figures'); return f.toolsOf(window.mp.figures()[0]).labelPixels(0, i); }, sIdx);
  await page.mouse.dblclick(sbox.x + slb.x + slb.w / 2, sbox.y + slb.y + slb.h / 2);
  await page.locator('input.draw-value').fill('1,5'); await page.locator('input.draw-value').press('Enter');
  const sY = (await fig())[0][sIdx]?.y;
  check(sIdx >= 0 && sY === 1.5, `Skript-Bild: Waagrechte per Doppelklick auf den Wert auf y = ${sY} gesetzt`);
  await sc.focus(); await page.keyboard.press('Delete');   // wieder weg: später zählt der Test die Zeichnungen

  // Zwei Kurven: Wendepunkt wartet auf einen Klick auf die Kurve, Tab wechselt die Kurve der gewählten Tangente
  const ran2 = await page.evaluate(() => window.mp.runScript(['var t = Linspace(0, 15, 1501);',
    'Plot(t, t.Select(x => 1 - (1 + x / 0.5) * Math.Exp(-x / 0.5)).ToArray(), "schnell");',
    'Plot(t, t.Select(x => 1 - (1 + x / 2) * Math.Exp(-x / 2)).ToArray(), "langsam");', 'Title("Zwei");'].join('\n')));
  check(ran2, 'Skript mit zwei Kurven läuft');
  await page.waitForFunction(() => window.mp.figures()[0]?.axes[0]?.series?.length === 2);
  const tools2 = page.locator('script-figures .sa-fig-tools').first(), c2 = page.locator('script-figures .sa-fig canvas[data-axis]').first();
  await tools2.locator('button:text-is("Wendepunkt")').click();
  const waiting = await tools2.locator('button:text-is("Wendepunkt")').getAttribute('class');
  // Klick auf die langsame Kurve bei t = 6 s (y = 1 − 4·e^−3)
  const [cx, cy] = await page.evaluate(() => { const f = document.querySelector('script-figures'), p = f.plotted.get(window.mp.figures()[0].axes[0]), r = document.querySelector('script-figures .sa-fig canvas[data-axis]').getBoundingClientRect();
    return [r.x + p.px(6), r.y + p.py(1 - 4 * Math.exp(-3))]; });
  await page.mouse.click(cx, cy);
  const two = () => page.evaluate(() => { const f = document.querySelector('script-figures'); return structuredClone(f.drawings.get(f.key(window.mp.figures()[0]))?.[0] ?? []); });
  let t2 = (await two())[0];
  check((waiting ?? '').split(' ').includes('on') && t2?.series === 1 && Math.abs(t2.at - 2) < 0.05, `Wendepunkt bei zwei Kurven: Klick auf „langsam“ → Kurve ${t2?.series + 1}, Wendepunkt bei ${t2?.at?.toFixed(3)} s (2 s)`);
  await c2.focus();
  await page.keyboard.press('Tab');
  t2 = (await two())[0];
  check(t2?.series === 0 && Math.abs(t2.at - 2) < 0.05, `Tab: Tangente auf Kurve ${t2?.series + 1}, Berührstelle bleibt bei ${t2?.at?.toFixed(3)} s`);
  await tools2.locator('button:text-is("Wendepunkt")').click();
  t2 = (await two())[0];
  check(t2?.series === 0 && Math.abs(t2.at - 0.5) < 0.05, `Wendepunkt der gewählten Tangente auf „schnell“: ${t2?.at?.toFixed(3)} s (0,5 s)`);
  await tools2.locator('button:text-is("Kurve ⇄")').click();
  t2 = (await two())[0];
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zeichnen-zwei-kurven.png` });
  const svg3 = await download(() => tools2.locator('button:text-is("SVG")').click());
  check(t2?.series === 1 && /langsam: Steigung/.test(svg3.text), 'Knopf „Kurve ⇄“ wechselt zurück, Beschriftung nennt die Kurve („langsam: Steigung …“)');

  const [hiddenDocked, iconsDocked] = await covered(page, 'script-figures .sa-fig-tools button');
  check(!hiddenDocked.length && iconsDocked, `Skript-Diagramm neben dem Skript: alle Knöpfe und Symbole ganz sichtbar${hiddenDocked.length ? ` – verdeckt: ${hiddenDocked.join(', ')}` : ''}`);

  // Skript-Diagramm abdocken: eigenes Fenster mit denselben Werkzeugen, läuft beim nächsten Skriptlauf mit, Andocken bringt es zurück
  const [popup] = await Promise.all([page.waitForEvent('popup'), tools2.locator('button:text-is("Abdocken")').click()]);
  await popup.waitForSelector('script-figures canvas[data-axis]');
  const away = await page.locator('script-figures .sa-fig-away').count();
  const popTools = await popup.locator('.sa-fig-tools button').allTextContents();
  const [hidden, iconsOk] = await covered(popup, '.sa-fig-tools button');
  if (process.env.SHOTS) await popup.screenshot({ path: `${process.env.SHOTS}/zeichnen-abgedockt.png` });
  check(!hidden.length && iconsOk, `Abgedocktes Fenster: alle ${popTools.length} Knöpfe und Symbole ganz sichtbar${hidden.length ? ` – verdeckt: ${hidden.join(', ')}` : ''}${iconsOk ? '' : ' – Symbole abgeschnitten'}`);
  await page.evaluate(() => window.mp.runScript(['var t = Linspace(0, 15, 1501);', 'Plot(t, t.Select(x => 1 - Math.Exp(-x)).ToArray(), "PT1");', 'Title("Zwei");'].join('\n')));
  const live = await popup.waitForFunction(() => document.querySelector('script-figures').querySelectorAll('canvas[data-axis]').length === 1 && window.opener.mp.figures()[0].axes[0].series.length === 1, null, { timeout: 10000 }).then(() => true, () => false);
  await Promise.all([popup.waitForEvent('close'), popup.locator('button:text-is("Andocken")').click()]);
  await page.waitForFunction(() => !document.querySelector('script-figures .sa-fig-away') && document.querySelector('script-figures .sa-fig canvas[data-axis]'));
  check(away === 1 && popTools.includes('Tangente') && popTools.includes('Andocken') && live,
    `Skript-Diagramm abgedockt: eigenes Fenster mit Werkzeugen (${popTools.length} Knöpfe), neuer Lauf erscheint dort, „Andocken“ bringt es zurück`);

  // 3D-Bild: Ziehen mit der Maus dreht (Azimut waagrecht, Elevation senkrecht) und zeichnet neu
  const ran3 = await page.evaluate(() => window.mp.runScript(['var (X, Y) = Meshgrid(Linspace(-2, 2, 21));',
    'Surf(X, Y, Map2(X, Y, (x, y) => x * Math.Exp(-x * x - y * y)));', 'Title("Fläche");'].join('\n')));
  check(ran3, '3D-Skript mit Surf läuft');
  await page.waitForFunction(() => window.mp.figures()[0]?.axes[0]?.surfaces?.length === 1);
  const c3 = page.locator('script-figures .sa-fig canvas[data-axis]').first(), b3 = await c3.boundingBox();
  const pixels = () => c3.evaluate(c => c.toDataURL());
  const img0 = await pixels(), v0 = await page.evaluate(() => window.mp.figures()[0].axes[0].view ?? [-37.5, 30]);
  await page.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2); await page.mouse.down();
  await page.mouse.move(b3.x + b3.width / 2 + 60, b3.y + b3.height / 2 + 40, { steps: 6 }); await page.mouse.up();
  const v1 = await page.evaluate(() => window.mp.figures()[0].axes[0].view);
  const img1 = await pixels();
  check(v1 && Math.abs(v1[0] - (v0[0] - 30)) <= 1 && Math.abs(v1[1] - (v0[1] + 20)) <= 1 && img1 !== img0,
    `3D drehen: view [${v0}] → [${v1}] (60 px rechts, 40 px runter), Bild neu gezeichnet`);
  const d3 = await page.evaluate(() => { const f = document.querySelector('script-figures'); return [...f.drawings.values()].flat(2).length; });
  check(d3 === 2, `Ziehen im 3D-Bild legt keine Zeichnung an (Zeichnungen insgesamt ${d3}, die zwei Tangenten von vorher)`);
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
