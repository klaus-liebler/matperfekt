// Modelleditor im echten Browser: Leitungen, Signalnamen, Scopes, Simulationseinstellungen, Workspace-Variablen, C#-Funktion.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4177, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
/** Befehl im Ribbon; steht er in einem anderen Tab (z. B. „Hardware“), wird erst dorthin gewechselt */
const cmd = name => {
  const l = page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
  return { click: async o => {
    if (!(await l.isVisible())) for (const t of await page.locator('.rb-tab').all()) { await t.click(); if (await l.isVisible()) break; }
    return l.click(o);
  } };
};
const lines = () => page.evaluate(() => structuredClone(window.mp.model.lines));
const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 60000 });
/** Bedingung wird bald wahr (mit dem C#-Kern kommen Ergebnisse aus dem Worker) */
const soon = (f, arg) => page.waitForFunction(f, arg, { timeout: 10000 }).then(() => true, () => false);
/** Mitte eines Elements, in einem Schritt im Browser gesucht und gemessen: Das Diagramm wird nach jedem Simulationsergebnis
 *  neu aufgebaut, ein vorher gefundenes Element ist dann schon entfernt und läge bei (0, 0). */
const center = sel => page.waitForFunction(sel => {
  const b = document.querySelector(sel)?.getBoundingClientRect();
  return b && (b.width || b.height) ? [b.x + b.width / 2, b.y + b.height / 2] : null;
}, sel).then(h => h.jsonValue());
/** Rechteck eines Elements, wie center in einem Schritt gemessen (ein vorher gefundenes Element kann schon ersetzt sein) */
const rect = sel => page.waitForFunction(sel => {
  const b = document.querySelector(sel)?.getBoundingClientRect();
  return b && (b.width || b.height) ? b.toJSON() : null;
}, sel).then(h => h.jsonValue());
// Die modale Ladeanzeige (.NET wird beim ersten Simulieren nachgeladen) fängt Mausereignisse ab
const idle = () => page.waitForFunction(() => !document.querySelector('dialog.mp-loading[open]'), null, { timeout: 60000 });
const drag = async ([x, y], [x2, y2]) => { await idle(); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + x2) / 2, (y + y2) / 2); await page.mouse.move(x2, y2); await page.mouse.up(); };

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Modelle', { create: true }); });
  await page.goto('http://localhost:4177/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await cmd('Modell').click();
  await page.fill('dialog[open] input', 'Test');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await until(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation');
  await page.evaluate(() => {
    const e = window.mp.editor;
    for (const [t, x, y] of [['Step', 40, 40], ['Gain', 200, 100], ['ToWorkspace', 400, 200]]) e.addBlock(t, x, y);
    e.fit();
  });
  // Der erste Lauf lädt die C#-Laufzeit nach (modale Ladeanzeige); danach ist die Oberfläche frei
  await page.evaluate(() => window.mp.run());
  await idle();

  // Erster Hardware-Block: mit „Endzeit unbestimmt“ (Vorgabe) bleibt die Stoppzeit, die Hardware-Läufe enden ja mit Stopp
  await page.evaluate(() => window.mp.editor.addBlock('DigitalOut', 400, 40));
  const keep = await page.evaluate(() => window.mp.model.stopTime);
  await page.evaluate(() => window.mp.undo());
  // Ohne „Endzeit unbestimmt“: Stoppzeit 10 s wird 30 s, im selben Rückgängig-Schritt
  await page.evaluate(() => { window.mp.model.untilStop = false; window.mp.editor.addBlock('DigitalOut', 400, 40); });
  const hwStop = await page.evaluate(() => window.mp.model.stopTime);
  await page.evaluate(() => window.mp.undo());
  const undone = await page.evaluate(() => [window.mp.model.stopTime, window.mp.model.blocks.some(b => b.type === 'DigitalOut')]);
  await page.evaluate(() => { delete window.mp.model.untilStop; });
  check(keep === 10 && hwStop === 30 && undone[0] === 10 && !undone[1], `Hardware-Block: Stoppzeit bleibt bei „Endzeit unbestimmt“, sonst 30 s, Rückgängig nimmt beides zurück (${keep}, ${hwStop}, ${undone})`);

  // Bibliothek: suchen, per Doppelklick einfügen, Namen zählen hoch
  await page.fill('.ma-palette input', 'scope');
  check(await page.$$eval('.ma-item', e => e.length) === 1, 'Suche in der Bibliothek');
  await page.dblclick('.ma-item[data-type="Scope"]');
  await page.dblclick('.ma-item[data-type="Scope"]');
  await page.fill('.ma-palette input', '');
  // Bibliothek scrollt nie quer, auch nicht bei schmaler Leiste
  const across = () => page.$eval('.ma-palette', p => [p.scrollWidth, p.clientWidth, [...p.querySelectorAll('.ma-item, summary, input')].filter(e => e.getBoundingClientRect().right > p.getBoundingClientRect().right + 0.5).length]);
  for (const width of [null, 140, 100]) {
    await page.evaluate(w => { document.querySelector('model-app').style.gridTemplateColumns = w ? `${w}px minmax(0, 1fr) auto` : ''; }, width);
    const [sw, cw, out] = await across();
    check(sw <= cw && out === 0, `Bibliothek ohne Querscrollen bei ${width ? `${width} px` : 'Standardbreite'} (${sw}/${cw}, ${out} Elemente ragen hinaus)`);
  }
  await page.evaluate(() => { document.querySelector('model-app').style.gridTemplateColumns = ''; });
  const scopes = await page.evaluate(() => window.mp.model.blocks.filter(b => b.type === 'Scope').map(b => b.id).join());
  check(scopes === 'Scope,Scope1' && (await page.$$('[data-block="Scope"] [data-in]')).length === 4, `Mehrere Scopes mit vier Eingängen (${scopes})`);
  await page.evaluate(() => { const b = id => window.mp.model.blocks.find(b => b.id === id); Object.assign(b('Scope'), { x: 400, y: 40 }); Object.assign(b('Scope1'), { x: 560, y: 40 }); window.mp.editor.fit(); });

  // Verbinden: vom Ausgang zum Eingang und umgekehrt
  const connect = async (from, to) => {
    const n = (await lines()).length;
    await drag(await center(from), await center(to));
    await soon(n => window.mp.model.lines.length > n, n);
  };
  await connect('[data-out="Sprung:0"]', '[data-in="Verstärkung:0"]');
  await connect('[data-in="Scope:0"]', '[data-out="Verstärkung:0"]');
  await connect('[data-out="Verstärkung:0"]', '[data-in="Scope1:1"]');
  await connect('[data-out="Verstärkung:0"]', '[data-in="ToWorkspace:0"]');
  const nLines = (await lines()).length, nDots = (await page.$$('.dot')).length;
  check(nLines === 4 && nDots >= 1, `Vier Leitungen mit Abzweigpunkt (${nLines} Leitungen, ${nDots} Punkte)`);
  check(await page.$$eval('.line > path', p => p.every(e => { const q = e.getAttribute('d').slice(1).split(' L').map(s => s.split(',')); return q.slice(1).every((b, i) => b[0] === q[i][0] || b[1] === q[i][1]); })), 'Alle Leitungen sind rechtwinklig');

  // Leitung verschieben: bleibt gespeichert, "Automatisch verlegen" nimmt es zurück
  const seg = '.line[data-line="0"] .hit.v', [x, y] = await center(seg);
  await drag([x, y], [x - 20, y]);
  const route = (await lines())[0].route;
  check(route?.length === 1 && await page.isVisible('.line.sel') && await page.isVisible('.more'), `Leitung markiert und verschoben (${route})`);
  await page.click('.more');
  await page.click('.ma-menu button:text-is("Automatisch verlegen")');
  check(!(await lines())[0].route, 'Automatisch verlegen');
  await page.evaluate(() => window.mp.undo());
  check((await lines())[0].route?.length === 1, 'Rückgängig stellt den Verlauf wieder her');

  // Mehrfachauswahl: Rahmen aufziehen, gemeinsam ziehen, Strg+Klick, Entf, Strg+A/C/V, Esc; jeweils ein Rückgängig-Schritt
  const ids = () => page.evaluate(() => [...window.mp.editor.sel.blocks].sort().join());
  const pos = () => page.evaluate(() => window.mp.model.blocks.map(b => `${b.id}:${b.x},${b.y}`).join(' '));
  const r1 = await rect('[data-block="Sprung"]'), r2 = await rect('[data-block="Verstärkung"]');
  await drag([r1.left - 12, r1.top - 12], [r2.right + 12, r2.bottom + 25]);
  const sel1 = await page.evaluate(() => ({ n: window.mp.editor.count, lines: [...window.mp.editor.sel.lines].join(), text: document.querySelector('.ma-multi')?.textContent }));
  check(await ids() === 'Sprung,Verstärkung' && sel1.lines === '0' && sel1.text === '2 Blöcke, 1 Leitung', `Rahmen markiert zwei Blöcke und die Leitung dazwischen (${await ids()}, ${JSON.stringify(sel1)})`);
  const p0 = await pos(), m0 = await page.evaluate(() => window.mp.model.blocks.filter(b => b.id === 'Sprung' || b.id === 'Verstärkung').map(b => [b.x, b.y]));
  const k = await page.evaluate(() => window.mp.editor.scale), c0 = await center('[data-block="Verstärkung"] .body');
  await drag(c0, [c0[0] + 40 * k, c0[1] + 20 * k]);
  const m1 = await page.evaluate(() => window.mp.model.blocks.filter(b => b.id === 'Sprung' || b.id === 'Verstärkung').map(b => [b.x, b.y]));
  check(m1.every((p, i) => p[0] - m0[i][0] === 40 && p[1] - m0[i][1] === 20), `Ziehen an einem markierten Block verschiebt beide (${JSON.stringify(m0)} → ${JSON.stringify(m1)})`);
  await page.evaluate(() => window.mp.undo());
  check(await pos() === p0, 'Ein Rückgängig nimmt das gemeinsame Verschieben zurück');
  // Rückgängig lädt das Modell neu und hebt die Auswahl auf
  const reselect = () => page.evaluate(() => window.mp.editor.setSelection({ blocks: new Set(['Sprung', 'Verstärkung']), lines: new Set(), shapes: new Set() }));
  await reselect();
  await page.keyboard.press('ArrowRight');
  check(await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Sprung').x) === m0[0][0] + 10, 'Pfeiltaste verschiebt die Auswahl um ein Raster');
  await page.evaluate(() => window.mp.undo());
  await reselect();
  await page.click('[data-block="ToWorkspace"] .body', { modifiers: ['Control'] });
  check(await ids() === 'Sprung,ToWorkspace,Verstärkung', `Strg+Klick nimmt einen Block hinzu (${await ids()})`);
  const nb = await page.evaluate(() => window.mp.model.blocks.length);
  await page.keyboard.press('Delete');
  const after = await page.evaluate(() => [window.mp.model.blocks.map(b => b.id).join(), window.mp.model.lines.length]);
  check(after[0] === 'Scope,Scope1' && after[1] === 0, `Entf löscht alle markierten Blöcke mit ihren Leitungen (${after})`);
  await page.evaluate(() => window.mp.undo());
  check(await page.evaluate(() => window.mp.model.blocks.length) === nb && (await lines()).length === 4, 'Ein Rückgängig holt alles wieder');
  await page.evaluate(() => window.mp.editor.select(null));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const dup = await page.evaluate(() => [window.mp.model.blocks.length, window.mp.model.lines.length, window.mp.editor.count]);
  check(dup[0] === 2 * nb && dup[1] === 8 && dup[2] === nb + 4, `Strg+A, Strg+C, Strg+V: alles verdoppelt, mit Leitungen (${dup})`);
  await page.evaluate(() => window.mp.undo());
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => window.mp.model.blocks.length) === nb && await page.evaluate(() => window.mp.editor.count) === 0, 'Rückgängig nimmt das Einfügen zurück, Esc hebt die Auswahl auf');

  // Signalname über das Menü der Leitung, gilt für alle Abzweige
  // (ein waagrechtes Trefferstück ist 0 px hoch und gilt für Playwright als unsichtbar: per Koordinaten klicken)
  const [lx, ly] = await center('.line[data-line="1"] .hit');
  await page.mouse.click(lx, ly, { button: 'right' });
  await page.click('.ma-menu button:text-is("Signalname …")');
  await page.fill('dialog[open] input', 'y');
  await page.click('dialog[open] button:text-is("Übernehmen")');
  await until(() => document.querySelector('.signal')?.textContent === 'y' && window.mp.scope().n.join() === 'y');   // Scope erst nach dem neuen Lauf
  check((await lines()).filter(l => l.name === 'y').length === 3 && await page.evaluate(() => window.mp.scope().n.join()) === 'y', 'Signalname an der Leitung und im Scope');
  check(await page.evaluate(() => document.querySelector('#diagram').clientHeight === document.querySelector('.ma-center').clientHeight && !document.querySelector('model-app canvas')), 'Das Diagramm nutzt die volle Höhe');

  // Block umbenennen: Doppelklick auf die Beschriftung, oder Feld "Name"
  const box = await page.evaluate(() => { const r = document.querySelector('[data-block="Verstärkung"] .body').getBBox(); return [r.width, r.height]; });
  check(box[0] === box[1], `Das Dreieck der Verstärkung ist so breit wie hoch (${box})`);
  await page.dblclick('[data-block="Verstärkung"] .lbl');
  await page.fill('.ma-rename', 'Scope'); await page.press('.ma-rename', 'Enter');
  check(await page.$eval('.ma-rename', e => e.validationMessage.includes('gibt es schon')), 'Doppelter Blockname wird abgelehnt');
  await page.fill('.ma-rename', 'Kp'); await page.press('.ma-rename', 'Enter');
  check(!(await page.$('.ma-rename')) && (await page.textContent('[data-block="Kp"] .lbl')) === 'Kp' && (await lines()).filter(l => l.from.block === 'Kp').length === 3, 'Beschriftung per Doppelklick geändert, Leitungen bleiben');
  await page.evaluate(() => window.mp.undo());
  check(!!(await page.$('[data-block="Verstärkung"]')), 'Umbenennen lässt sich rückgängig machen');
  await page.click('[data-block="Verstärkung"] .body');
  await page.fill('.ma-name', 'K2'); await page.press('.ma-name', 'Tab');
  check(!!(await page.$('[data-block="K2"]')), 'Umbenennen im Feld "Name"');
  await page.evaluate(() => window.mp.undo());
  // Name ist keine Pflicht (Klaus, 9.12.2026): leer → keine Beschriftung, intern bleibt die Kennung für die Leitungen
  await page.click('[data-block="Verstärkung"] .body');
  await page.fill('.ma-name', ''); await page.press('.ma-name', 'Tab');
  const noName = await page.evaluate(() => ({ text: document.querySelector('[data-block="Verstärkung"] .lbl')?.textContent, hide: window.mp.model.blocks.find(b => b.id === 'Verstärkung')?.hideName, ph: document.querySelector('.ma-head .ma-name')?.placeholder }));
  check(noName.text === '' && noName.hide === true && noName.ph.includes('Verstärkung') && (await lines()).filter(l => l.from.block === 'Verstärkung').length === 3, `Leerer Name erlaubt: keine Beschriftung, Leitungen bleiben (${JSON.stringify(noName)})`);
  const ranNoName = await page.evaluate(() => window.mp.run());
  check(!/Fehler/i.test(String(ranNoName?.error ?? '')), 'Modell mit unbenanntem Block rechnet');
  await page.fill('.ma-name', 'Verstärkung'); await page.press('.ma-name', 'Tab');
  // Je nach Schrift bricht „Verstärkung“ in zwei Zeilen um („Verstär-“ „kung“, so auf dem CI-Runner): Zeilen ohne Trennstrich zusammensetzen
  const again = await page.$$eval('[data-block="Verstärkung"] .lbl tspan', t => t.map(e => e.textContent.replace(/-$/, '')).join(''));
  check(again === 'Verstärkung' && !(await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Verstärkung')?.hideName)), `Name wieder eingetragen: Beschriftung wieder da (${again})`);
  // Langer Name: mehrzeilig, aber nie in den Block hinein (unter dem Block nach unten, über ihm nach oben)
  await page.fill('.ma-name', 'Sehr_langer_Verstaerkungsname_mit_vielen_Silben_fuer_mindestens_drei_Zeilen_unter_dem_Block'); await page.press('.ma-name', 'Tab');
  const long = await page.evaluate(() => { const g = document.querySelector('[data-block="Sehr_langer_Verstaerkungsname_mit_vielen_Silben_fuer_mindestens_drei_Zeilen_unter_dem_Block"]'), b = g.querySelector('.hitbox').getBoundingClientRect(), t = g.querySelector('.lbl').getBoundingClientRect();
    return { lines: g.querySelectorAll('.lbl tspan').length, txt: [...g.querySelectorAll('.lbl tspan')].map(t => t.textContent).join('|'), overlap: !(t.top >= b.bottom || t.bottom <= b.top || t.left >= b.right || t.right <= b.left) }; });
  check(long.lines >= 3 && !long.overlap, `Langer Name ${long.lines}-zeilig, ragt nicht in den Block (${long.txt})`);
  await page.evaluate(() => window.mp.undo());
  // Runder Summierer (− unten): Name steht über dem Block und wächst nach oben
  const over = await page.evaluate(() => {
    const ed = window.mp.editor; ed.addBlock('SumRound', 400, 380); const b = window.mp.model.blocks.at(-1);
    ed.renameBlock(b, 'Summierer_mit_sehr_langem_Namen_ueber_drei_Zeilen_hinweg');
    const g = document.querySelector(`[data-block="${b.id}"]`), r = g.querySelector('.hitbox').getBoundingClientRect(), t = g.querySelector('.lbl').getBoundingClientRect();
    return { lines: g.querySelectorAll('.lbl tspan').length, above: t.bottom <= r.top, gap: Math.round(r.top - t.bottom) };
  });
  check(over.lines >= 3 && over.above, `Name über dem Block ${over.lines}-zeilig, endet ${over.gap} px über der Oberkante`);
  await page.evaluate(() => { window.mp.undo(); window.mp.undo(); });

  // Einstellungen im Ribbon
  const field = i => page.locator('.ma-settings input').nth(i);
  await field(0).fill('5'); await field(0).press('Tab');
  // Erst das Ergebnis des Laufs abwarten: Danach zeichnet das Menü neu und würde ein halb eingegebenes Feld zurücksetzen
  await soon(() => window.mp.model.stopTime === 5 && window.mp.scope().t.length === 501);
  await field(1).fill('0,05'); await field(1).press('Tab');
  await page.selectOption('.ma-settings select', 'euler');
  check(await soon(() => { const m = window.mp.model; return m.stopTime === 5 && m.step === 0.05 && m.solver === 'euler' && window.mp.scope().t.length === 101; }), `Stoppzeit, Schrittweite und Solver im Menü Simulation (${await page.evaluate(() => { const m = window.mp.model; return [m.stopTime, m.step, m.solver, window.mp.scope().t.length, document.querySelectorAll('.ma-settings input').length].join(); })})`);
  await cmd('Schritt vor').click(); await cmd('Schritt vor').click();
  // Mit dem C#-Kern kommt das Ergebnis aus dem Worker: kurz warten
  check(await soon(() => document.querySelector('.shell-status')?.textContent.includes('Schritt 1: t = 0.05 s') && document.querySelectorAll('.val').length > 0), 'Schrittweise simulieren zeigt Signalwerte');
  await cmd('Stopp').click();
  // ode45: Feld Toleranz erscheint, Statuszeile nennt die Rechenschritte
  await page.selectOption('.ma-settings select', 'ode45');
  // Lauf abwarten, sonst setzt das neu gezeichnete Menü das Feld zurück
  await soon(() => document.querySelectorAll('.ma-settings input').length >= 4 && document.querySelector('.shell-status')?.textContent.includes('ode45), variabel'));
  await page.evaluate(() => window.mp.lastRun);
  await field(2).fill('1e-6'); await field(2).press('Tab');
  check(await soon(() => window.mp.model.relTol === 1e-6 && document.querySelector('.shell-status')?.textContent.includes('Toleranz 0.000001')),
    `ode45 mit Toleranz im Menü Simulation (${await page.evaluate(() => window.mp.model.relTol + ' ' + [...document.querySelectorAll('.ma-settings input')].map(i => i.value + '/' + i.className) + ' ' + document.querySelector('.shell-status')?.textContent.replace(/\s+/g, ' '))})`);
  await page.selectOption('.ma-settings select', 'euler');
  await soon(() => document.querySelectorAll('.ma-settings input').length === 2);
  await page.evaluate(() => window.mp.lastRun);

  // Zwei Reiter: „Simulation“ (nur Software, Felder unter „Vorbereiten“) und „Hardware“ (Felder unter „Zeit und Solver“)
  const tab = name => page.click(`.rb-tab:text-is("${name}")`);
  const groupOf = sel => page.evaluate(s => document.querySelector(s)?.closest('.rb-group')?.querySelector('.rb-group-caption')?.textContent.trim(), sel);
  const statusText = async () => (await page.textContent('.shell-status')).replace(/\s+/g, ' ').slice(0, 120);
  check((await groupOf('.ma-settings')).startsWith('Vorbereiten') && !(await page.$('.ma-board')) && !(await page.isVisible('.rb-cmd:has(.rb-label:text-is("Echtzeit"))')),
    'Ribbon „Simulation“: Vorbereiten mit Zeit und Solver, keine Hardware-Läufe');

  // Stoppzeit inf: kein Lauf vorab, Feld Speicher (im Ribbon „Hardware“), Echtzeit läuft bis Stopp
  await field(0).fill('inf'); await field(0).press('Tab');
  check(await soon(() => window.mp.model.stopTime === Infinity && document.querySelector('.shell-status')?.textContent.includes('Stoppzeit inf')), 'Stoppzeit inf: Hinweis statt Lauf');
  await tab('Hardware');
  const buffer = page.locator('.ma-board input:not([type=checkbox])');
  check(await soon(() => document.querySelectorAll('.ma-board input:not([type=checkbox])').length === 1), 'Feld Speicher bei Läufen ohne Ende');
  await buffer.fill('2'); await buffer.press('Tab');
  await soon(() => window.mp.model.buffer === 2);
  await cmd('Echtzeit').click();
  check(await soon(() => /Echtzeit: t = [3-9]\.\d s, Speicher 2 von 2 s/.test(document.querySelector('.shell-status')?.textContent)), `Stoppzeit inf: Echtzeit hält die letzten 2 s (${await statusText()})`);
  await cmd('Stopp').click();

  // „Endzeit unbestimmt“ (Vorgabe): Echtzeit läuft über die Stoppzeit hinaus bis Stopp; die Stoppzeit ist hier gesperrt
  await tab('Simulation');
  await field(0).fill('1'); await field(0).press('Tab');
  await soon(() => window.mp.model.stopTime === 1);
  await page.evaluate(() => window.mp.lastRun);
  await tab('Hardware');
  await page.waitForSelector('.ma-settings-hw input');
  check((await groupOf('.ma-board')).startsWith('Zielhardware') && (await groupOf('.ma-settings-hw')).startsWith('Zeit und Solver') && await page.isChecked('.ma-check input')
    && await page.isDisabled('.ma-settings-hw input >> nth=0') && (await page.inputValue('.ma-settings-hw input >> nth=0')) === '1',
    'Ribbon „Hardware“: Zielhardware, „Endzeit unbestimmt“ an, Stoppzeit gesperrt, dieselben Werte');
  await cmd('Echtzeit').click();
  check(await soon(() => /Echtzeit: t = (1\.[5-9]|[2-9]\.\d) s/.test(document.querySelector('.shell-status')?.textContent)), `Endzeit unbestimmt: Echtzeit läuft über die Stoppzeit 1 s hinaus (${await statusText()})`);
  await cmd('Stopp').click();
  await page.uncheck('.ma-check input');
  check(await soon(() => window.mp.model.untilStop === false && !document.querySelector('.ma-board input:not([type=checkbox])') && !document.querySelector('.ma-settings-hw input').disabled),
    'Häkchen aus: im Modell gespeichert, Stoppzeit frei, kein Feld Speicher');
  await cmd('Echtzeit').click();
  await soon(() => /Echtzeit: t =/.test(document.querySelector('.shell-status')?.textContent));
  check(await page.waitForFunction(() => /Echtzeit beendet/.test(document.querySelector('.shell-status')?.textContent), null, { timeout: 8000 }).then(() => true, () => false),
    `ohne „Endzeit unbestimmt“ endet Echtzeit nach der Stoppzeit (${await statusText()})`);
  await page.check('.ma-check input');
  await soon(() => window.mp.model.untilStop === undefined);
  await tab('Simulation');
  await field(0).fill('5'); await field(0).press('Tab');
  await soon(() => window.mp.model.stopTime === 5 && document.querySelectorAll('.ma-settings input').length === 2);
  await page.evaluate(() => window.mp.lastRun);

  // Scope-Fenster: mehrere, verschiebbar, Lage im Modell
  await page.dblclick('[data-block="Scope"] .body');
  await page.evaluate(() => { const w = document.querySelector('scope-window'); w.change({ x: 10, y: 160, w: 360, h: 260 }); });
  // Doppelklick öffnet den Plot und schließt das Eigenschaftenfenster, das der erste Klick geöffnet hat (Klaus, 8.12.)
  check(await soon(() => getComputedStyle(document.querySelector('.ma-props')).visibility === 'hidden' && window.mp.editor.selected?.id === 'Scope'),
    'Doppelklick auf Scope: Plot offen, Eigenschaftenfenster zu, Scope bleibt markiert');
  await page.dblclick('[data-block="Scope1"] .body');
  check((await page.$$('scope-window')).length === 2, 'Zwei Scope-Fenster gleichzeitig');
  // Klick direkt auf den Block (ein Scope-Fenster kann über ihm liegen)
  await page.evaluate(() => { const b = document.querySelector('[data-block="Scope"] .body'); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1 })); window.dispatchEvent(new MouseEvent('mouseup', { button: 0 })); });
  check(await soon(() => getComputedStyle(document.querySelector('.ma-props')).visibility !== 'hidden'), 'Einfacher Klick auf Scope öffnet die Eigenschaften wieder');
  await page.evaluate(() => window.mp.editor.select(null));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ma-props')).visibility === 'hidden');
  await page.locator('scope-window').first().locator('.sw-span select').selectOption('1');
  check(await soon(() => { const w = document.querySelector('scope-window'); return w.span === 1 && window.mp.model.blocks.find(b => b.id === 'Scope').window?.span === 1; }),
    'Scope-Fenster: Zeitfenster „letzte 1 s“ gewählt und im Modell gemerkt');
  await page.locator('scope-window').first().locator('.sw-span select').selectOption('0');
  const [hx, hy] = await center('scope-window:last-of-type header b');
  await drag([hx, hy], [hx + 30, hy + 20]);
  const win = await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Scope1').window);
  check(win?.x === 90 && win.y === 80, `Lage des Fensters steht im Modell (${JSON.stringify(win)})`);
  await page.evaluate(() => { window.mp.run(); window.mp.undo(); window.mp.redo(); });
  check((await page.$$('scope-window')).length === 2, 'Fenster bleiben beim Simulieren und Rückgängig offen');
  await page.evaluate(() => { const d = window.mp.documents, m = d.active('model'); d.setCurrent('model', undefined); d.setCurrent('model', m); });
  check((await page.$$('scope-window')).length === 2, 'Modell erneut gezeigt: die Scope-Fenster sind wieder offen');
  await page.evaluate(() => document.querySelector('scope-window').front()); // die Fenster überlappen sich
  const popup = page.waitForEvent('popup');
  await page.locator('scope-window').first().locator('button:text-is("Abdocken")').click();
  const p = await popup;
  await p.waitForSelector('scope-window canvas');
  check((await page.$$('scope-window')).length === 1, 'Abgedockt in ein eigenes Browserfenster');
  await p.locator('button:text-is("Andocken")').click().catch(() => {}); // das Fenster schließt sich dabei
  await until(() => document.querySelectorAll('scope-window').length === 2);
  // Messen: Min, Max und Mittel nur zwischen den beiden Messlinien (hier rückwärts gesetzt: 3 s und 1 s)
  await page.locator('scope-window').first().locator('button:text-is("Messen")').click();
  const measured = await page.evaluate(async () => {
    const w = document.querySelector('scope-window');
    w.cursors = [3, 1];
    await w.updateComplete;
    const { t, s } = w.data, y = s[0], inside = y.filter((_, i) => t[i] >= 1 - 1e-9 && t[i] <= 3 + 1e-9);
    const cells = [...w.querySelectorAll('.sw-measure tbody tr:first-child td')].slice(4, 7).map(c => +c.textContent);
    return { range: w.querySelector('.sw-range')?.textContent.trim(), cells, expected: [Math.min(...inside), Math.max(...inside)], whole: [Math.min(...y), Math.max(...y)] };
  });
  const near = (a, b) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));
  check(measured.range === 'Bereich 1 … 3 s' && near(measured.cells[0], measured.expected[0]) && near(measured.cells[1], measured.expected[1])
    && (measured.expected[0] !== measured.whole[0] || measured.expected[1] !== measured.whole[1]),
    `Statistik nur zwischen den Messlinien (${JSON.stringify(measured)})`);
  for (let i = 0; i < 2; i++) await page.locator('scope-window').first().locator('button[title="Schließen"]').click();
  check(!(await page.$('scope-window')), 'Andocken und schließen');

  // To Workspace und Variablen in Blockparametern
  await until(() => document.querySelector('.ma-settings'));
  await page.click('.op-bar [data-tab=out]');
  await page.waitForSelector('.ws tr[data-var="simout"]', { timeout: 60000 });
  check(true, 'To Workspace legt das Signal als Variable ab');
  // Klick in den Blockrahmen trifft den Block, auch neben schmalen Formen (Dreieck der Verstärkung); unabhängig von Schriften
  const misses = () => page.evaluate(() => [...document.querySelectorAll('#diagram .blk')].flatMap(g => {
    const r = (g.querySelector('.hitbox') ?? g.querySelector('.body')).getBoundingClientRect(), id = g.dataset.block;
    return [[0.5, 0.5], [0.15, 0.15], [0.85, 0.85], [0.15, 0.85], [0.5, 0.9]].filter(([fx, fy]) => {
      const e = document.elementFromPoint(r.x + fx * r.width, r.y + fy * r.height);
      // verdeckt von anderen Bedienelementen (Ausgabeleiste) zählt nicht, nur ein Treffer auf das Diagramm daneben
      return !!e?.closest('#diagram') && e.closest('.blk')?.dataset.block !== id;
    }).map(p => { const e = document.elementFromPoint(r.x + p[0] * r.width, r.y + p[1] * r.height); return `${id}@${p}→${e?.tagName}.${e?.getAttribute("class") ?? e?.id}`; });
  }));
  let miss = await misses();
  check(!miss.length, `Klick in den Blockrahmen wählt den Block (alle Blöcke, Mitte und Ecken)${miss.length ? ': ' + miss.join(', ') : ''}`);
  await page.click('[data-block="Verstärkung"]');
  await page.keyboard.press('Control+r');
  miss = (await misses()).filter(m => m.startsWith('Verstärkung'));
  const rotated = await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Verstärkung').rot);
  await page.keyboard.press('Control+z');
  await page.click('[data-block="Verstärkung"]');
  const sizeHandle = (await page.$$('[data-block="Verstärkung"] .handle.size.nwse')).at(-1); // Ecke unten rechts
  let grown = false;
  if (sizeHandle) {
    const hb = await sizeHandle.boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
    await page.mouse.move(hb.x + 40, hb.y + 30, { steps: 4 }); await page.mouse.up();
    grown = !!(await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Verstärkung').size));
    miss.push(...(await misses()).filter(m => m.startsWith('Verstärkung')));
    await page.keyboard.press('Control+z');
  }
  if (!grown) console.log("Griff:", !!sizeHandle, await page.evaluate(() => document.querySelectorAll(".handle.size").length));
  check(rotated === 90 && grown && !miss.length, `Gedrehter und vergrößerter Block: Klick in den Rahmen trifft (rot ${rotated}, Größe ${grown})${miss.length ? ': ' + miss.join(', ') : ''}`);
  await page.click('[data-block="Verstärkung"]');
  await page.fill('.ma-param', '2*c1'); await page.press('.ma-param', 'Tab');
  await page.waitForSelector('.blk.bad', { timeout: 60000 });
  check((await page.textContent('.blk.bad title')) === 'Variable c1 ist nicht definiert' && (await page.textContent('.shell-status')).includes('c1 ist nicht definiert'), 'Undefinierte Variable: roter Rahmen und Meldung');
  await page.evaluate(() => window.mp.command('c1 = 1.5;'));
  await until(() => !document.querySelector('.blk.bad'));
  check(await soon(() => Math.abs(window.mp.scope().s[0].at(-1) - 3) < 1e-9), 'Variable definiert: Modell rechnet damit');
  await page.evaluate(() => window.mp.command('var r = Simulate(CurrentModel());\nPrint($"{r.Out["simout"].Y.Last()} {simout.Y.Last()}");\nc1 = 2.0;\nPrint(Simulate(CurrentModel()).Out["simout"].Y.Last());'));
  const printed = await page.$$eval('.sa-out > div', e => e.slice(-2).map(x => x.textContent).join('|'));
  check(printed === '3 3|4', `Simulate() im Skript kennt die Variablen und liefert To Workspace (${printed})`);
  await until(() => Math.abs(window.mp.scope().s[0].at(-1) - 4) < 1e-9);
  // Daten-Inspektor: die Läufe mit c1 = 1,5 und 2 überlagern und vergleichen
  await page.click('.op-bar [data-tab=data]');
  await page.waitForSelector('data-inspector .di-run');
  const di = await page.evaluate(() => {
    const runs = [...document.querySelectorAll('data-inspector .di-run')];
    return { n: runs.length, checked: runs.filter(r => r.querySelector('input').checked).length, changes: runs[0].title, signals: document.querySelectorAll('data-inspector [data-signal]').length };
  });
  check(di.n >= 2 && di.checked === 2 && /Verstärkung\.K \d+(\.\d+)? → 4/.test(di.changes) && di.signals > 0, `Daten-Inspektor: Läufe mit geänderten Parametern (${JSON.stringify(di)})`);
  await page.click('data-inspector input[name=di-mode] >> nth=1');
  await page.waitForSelector('data-inspector [data-result]');
  const verdict = (await page.textContent('data-inspector [data-result]')).replace(/\s+/g, ' ');
  check(/außerhalb der Toleranz: größte Abweichung \d/.test(verdict) && (await page.$$('data-inspector canvas.di-plot')).length === 2, `Vergleich zweier Läufe mit Differenz (${verdict.trim()})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/daten-inspektor.png` });
  // Eingabezeile im Command Window ganz sichtbar, auch nach vielen Ausgaben, bei 125 % Skalierung und im kleinen Fenster
  const zoom = await browser.newContext({ deviceScaleFactor: 1.25, viewport: { width: 1200, height: 500 } }), z = await zoom.newPage();
  await z.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Befehle', { create: true }); });
  await z.goto('http://localhost:4177/');
  await z.click('start-page .sp-main');
  await z.waitForSelector('.pe-root');
  if (!(await z.$('.op-cmd'))) await z.click('.op-bar [data-tab=out]');
  for (let i = 0; i < 12; i++) { await z.evaluate(i => window.mp.command(`${i}+1`), i); }
  await z.waitForFunction(() => document.querySelector('.sa-out').textContent.includes('ans = 12'), null, { timeout: 60000 });
  await z.fill('.op-cmd textarea', '4');
  const seen = await z.evaluate(() => {
    const t = document.querySelector('.op-cmd textarea'), r = t.getBoundingClientRect(), p = document.querySelector('output-panel').getBoundingClientRect(), o = document.querySelector('.sa-out');
    return { ok: t.clientHeight >= t.scrollHeight && r.height >= 17 && r.bottom <= p.bottom && o.scrollTop + o.clientHeight >= o.scrollHeight - 1, height: r.height, need: t.scrollHeight };
  });
  check(seen.ok, `Eingabezeile im Command Window ganz sichtbar (${seen.height} von ${seen.need} px)`);
  if (process.env.SHOTS) await z.screenshot({ path: `${process.env.SHOTS}/befehl.png` });
  // Matrizen ohne String, alle Zeilen auf einmal eingefügt; gerechnet mit Math.NET
  await z.evaluate(() => window.mp.command(`A=[[-2, 0], [-1, -1]]
V=[[1, 0], [1, 1]]
V_inv=inv(V)
A_snake=(V_inv*A)*V
w = Abs(Fft([1, 2, 3, 4]))[0] + Eig(A)[0].Real`));
  await z.waitForFunction(() => /w = |Fehler|error/i.test(document.querySelector('.sa-out').textContent), null, { timeout: 60000 });
  const calc = (await z.textContent('.sa-out')).replace(/\s+/g, ' ');
  check(/A_snake = -2 0 0 -1 ?w = 8/.test(calc), 'Matrizen im Command Window: ' + calc.slice(-60));
  await zoom.close();
  await page.evaluate(() => window.mp.command('clear'));
  await page.waitForSelector('.blk.bad', { timeout: 30000 });
  check(true, 'clear: der Rahmen wird wieder rot');
  // Ansicht: Tasten, 100 % und Raster
  const zoomText = async () => (await page.textContent('.shell-status')).match(/(\d+) %/)?.[1];
  await page.click('#diagram', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+0');
  const z100 = await zoomText();
  await page.keyboard.press('Control+Equal');
  const z125 = await zoomText();
  await page.keyboard.press('Control+Minus');
  const gridBefore = await page.evaluate(() => document.querySelector('#diagram').classList.contains('grid'));
  await cmd('Raster').click();
  const gridAfter = await page.evaluate(() => [document.querySelector('#diagram').classList.contains('grid'), localStorage.getItem('matperfekt.grid')]);
  await cmd('Raster').click();
  check(z100 === '100' && z125 === '125' && (await zoomText()) === '100' && gridBefore && gridAfter[0] === false && gridAfter[1] === '0',
    `Strg+0/Plus/Minus und Raster (${z100}, ${z125}, ${gridBefore}, ${gridAfter})`);
  // Grafik: Rechteck, Linie und Text aus der Bibliothek, Eigenschaften im Panel
  const shapes = () => page.evaluate(() => JSON.stringify(window.mp.model.shapes ?? []));
  await page.dblclick('.ma-item[data-shape=rect]');
  await page.locator('.ma-props label', { hasText: 'Konturstrichart' }).locator('select').selectOption('dotted');
  await page.locator('.ma-props label', { hasText: 'Konturdicke' }).locator('input').fill('3');
  await page.locator('.ma-props label', { hasText: 'Konturdicke' }).locator('input').press('Enter');
  await page.dblclick('.ma-item[data-shape=line]');
  await page.locator('.ma-props label', { hasText: 'Pfeil' }).locator('input').check();
  await page.dblclick('.ma-item[data-shape=text]');
  await page.locator('.ma-props textarea').fill('Regelstrecke');
  await page.locator('.ma-props textarea').blur();
  await page.locator('.ma-props label', { hasText: 'Fett' }).locator('input').check();
  const drawn = JSON.parse(await shapes());
  check(drawn.length === 3 && drawn[0].dash === 'dotted' && drawn[0].width === 3 && drawn[1].arrow && drawn[2].text === 'Regelstrecke' && drawn[2].bold
    && await page.$$eval('#diagram .shape', g => g.length) === 3, 'Grafik: Rechteck, Linie und Text mit ihren Eigenschaften');
  const tb = await page.locator('#diagram .shape[data-shape="2"] .grab').boundingBox();
  await page.mouse.move(tb.x + 5, tb.y + 5); await page.mouse.down(); await page.mouse.move(tb.x + 65, tb.y + 45, { steps: 4 }); await page.mouse.up();
  const moved = JSON.parse(await shapes())[2];
  check(moved.x !== drawn[2].x && moved.y !== drawn[2].y, 'Text lässt sich verschieben');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/grafik.png` });
  await page.keyboard.press('Delete');
  await page.evaluate(() => window.mp.undo());
  check(JSON.parse(await shapes()).length === 3 && await page.evaluate(() => { window.mp.undo(); window.mp.undo(); return true; }), 'Entf löscht, Rückgängig holt die Grafik zurück');
  // Eigenschaftenfenster: nur mit markiertem Block, rechts angedockt (die Zeichenfläche wird schmaler, Klaus 9.12.); Esc und ein Klick ins Leere schließen es
  const settle = () => page.waitForTimeout(700); // erst nach der Doppelklickzeit (400 ms), Einblenden 180 ms
  await page.evaluate(() => window.mp.editor.select(null));
  await settle();
  const dw = () => page.$eval('#diagram', d => Math.round(d.getBoundingClientRect().width));
  const closed0 = !(await page.isVisible('.ma-props')), dw0 = await dw();
  await page.click('[data-block="Verstärkung"] .body');
  await settle();
  const head = await page.evaluate(() => ({ name: document.querySelector('.ma-head .ma-name')?.value, type: document.querySelector('.ma-head .ma-type')?.textContent,
    icon: !!document.querySelector('.ma-head svg.ma-icon'), secs: [...document.querySelectorAll('.ma-sec h4')].map(h => h.textContent.trim()).join('/') }));
  const pw = await page.$eval('.ma-props', p => Math.round(p.getBoundingClientRect().width)), dw1 = await dw();
  check(closed0 && await page.isVisible('.ma-props') && Math.abs(dw0 - pw - dw1) <= 2 && head.name === 'Verstärkung' && head.icon && head.type === 'Verstärkung'
    && head.secs === 'Im Betrieb einstellbar', `Eigenschaften erst nach Klick auf den Block, angedockt (Zeichenfläche ${dw0} → ${dw1} px, Fenster ${pw} px), Kopf mit Symbol, Name und Typ, Abschnitte: ${head.secs}`);
  await page.keyboard.press('Escape');
  await settle();
  const escClosed = !(await page.isVisible('.ma-props'));
  await page.click('[data-block="Verstärkung"] .body');
  await settle();
  const dbox = await page.locator('#diagram').boundingBox();
  await page.mouse.click(dbox.x + 8, dbox.y + dbox.height - 24); // unten liegt jetzt die waagerechte Scrollleiste
  // Ausblenden: unter Last mehr als die 180 ms der Animation
  const clickClosed = await page.waitForSelector('.ma-props', { state: 'hidden', timeout: 2000 }).then(() => true, () => false);
  check(escClosed && clickClosed, `Esc (${escClosed}) und Klick ins Leere (${clickClosed}) schließen die Eigenschaften`);
  // Scope ganz am rechten Rand (Klaus, 9.12.): Der erste Klick eines Doppelklicks öffnet die Eigenschaften nicht mehr sofort,
  // der zweite trifft also den Block und öffnet den Plot. Ein einfacher Klick dockt die Eigenschaften an, der Block bleibt sichtbar
  const toRight = () => page.evaluate(() => {
    const d = document.querySelector('#diagram').getBoundingClientRect(), b = document.querySelector('[data-block="Scope"]').getBoundingClientRect();
    const e = window.mp.editor; e.view = { ...e.view, x: e.view.x - (b.right - d.right + 6) }; e.place(); // Scope 6 px vor dem rechten Rand
    const r = document.querySelector('[data-block="Scope"] .body').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, right: d.right - r.right };
  });
  const scopeInside = () => page.evaluate(() => { const d = document.querySelector('#diagram').getBoundingClientRect(), b = document.querySelector('[data-block="Scope"]').getBoundingClientRect();
    return b.left >= d.left && b.right <= d.right + 0.5 && b.top >= d.top && b.bottom <= d.bottom; });
  const nWin = (await page.$$('scope-window')).length;
  let at = await toRight();
  await page.mouse.dblclick(at.x, at.y);
  await settle();
  check((await page.$$('scope-window')).length > nWin && !(await page.isVisible('.ma-props')),
    `Scope am rechten Rand (${Math.round(at.right)} px): Doppelklick öffnet den Plot, Eigenschaftenfenster bleibt zu`);
  await page.evaluate(n => [...document.querySelectorAll('scope-window')].slice(n).forEach(w => w.close()), nWin); // Zustand wie vorher
  await page.evaluate(() => window.mp.editor.select(null));
  await settle();
  at = await toRight();
  await page.mouse.click(at.x, at.y);
  await settle();
  check(await page.isVisible(".ma-props") && await scopeInside(), 'Einfacher Klick auf Scope am rechten Rand: Eigenschaften angedockt, Scope verschoben und ganz zu sehen');
  await page.evaluate(() => window.mp.editor.select(null));
  await settle();
  // Breite ziehen; die Tune-Markierung steht immer da (kein Schalter mehr)
  await page.evaluate(() => window.mp.editor.select({ kind: 'block', id: 'Verstärkung' }));
  await settle();
  const sp = await page.locator('.ma-split').boundingBox(), w0 = (await page.locator('.ma-props').boundingBox()).width;
  await page.mouse.move(sp.x + 2, sp.y + 100); await page.mouse.down(); await page.mouse.move(sp.x - 98, sp.y + 100, { steps: 5 }); await page.mouse.up();
  const w1 = (await page.locator('.ma-props').boundingBox()).width, tunes = await page.$$eval('.ma-tune', t => t.length);
  check(Math.abs(w1 - w0 - 100) <= 2 && await page.evaluate(() => localStorage.getItem('matperfekt.propsWidth')) === String(Math.round(w1)) && tunes > 0
    && !(await page.$('.ma-props h3 button')) && await page.$eval('.ma-row', r => getComputedStyle(r).display === 'grid'), `Eigenschaften: Breite ${w0} → ${w1}, Tune-Markierung immer sichtbar, einzeilig`);
  await page.dblclick('.ma-split');

  // Parameter als Eingang: Schalter am Feld K führt ihn heraus (Konstante mit dem Wert davor), Feld gesperrt; zurück holt den Wert der Konstante
  const k0 = await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Verstärkung').params.K ?? 1);
  await page.click('.ma-port[data-port="K"]');
  await settle();
  const px = await page.evaluate(() => { const m = window.mp.model, c = m.blocks.find(b => b.id === 'Verstärkung K');
    return { ports: m.blocks.find(b => b.id === 'Verstärkung').ports?.join(), wert: c?.params.Wert, port: m.lines.find(l => l.from.block === 'Verstärkung K')?.to.port,
      label: document.querySelector('[data-block="Verstärkung"] .port-param')?.textContent, disabled: document.querySelector('.ma-port[data-port="K"]').previousElementSibling.disabled }; });
  check(px.ports === 'K' && px.wert === k0 && px.port === 1 && px.label === 'K' && px.disabled, `K als Eingang: Konstante mit ${k0} an Eingang 2, beschriftet, Feld gesperrt (${JSON.stringify(px)})`);
  const errors = () => page.evaluate(() => window.mp.log().filter(e => e.level === 'error').map(e => e.text));
  const e0 = (await errors()).length;
  await page.evaluate(() => { window.mp.model.blocks.find(b => b.id === 'Verstärkung K').params.Wert = 2.5; window.mp.run(); });
  await idle();
  const perr = (await errors()).slice(e0).join(' / ');
  await page.click('.ma-port[data-port="K"]');
  await settle();
  const back = await page.evaluate(() => { const m = window.mp.model, v = m.blocks.find(b => b.id === 'Verstärkung'); return { ports: v.ports, k: v.params.K, c: m.blocks.some(b => b.id === 'Verstärkung K') }; });
  check(!perr && back.ports === undefined && back.k === 2.5 && !back.c, `Zurückgenommen: Wert der Konstante wird K, Konstante weg (${JSON.stringify(back)}${perr ? ', ' + perr : ''})`);
  await page.evaluate(k => { window.mp.model.blocks.find(b => b.id === 'Verstärkung').params.K = k; }, k0);

  // Offene Eingänge: orange markiert, Warnung in den Meldungen; Block auf eine Leitung ziehen fügt ihn ein
  const ins = await page.evaluate(() => {
    const e = window.mp.editor, add = (type, x, y) => { e.addBlock(type, x, y); return e.selected.id; };
    window.mp.model.blocks.find(b => b.id === 'Verstärkung').params.K = 1; // c1 ist seit clear weg
    const r = { c: add('Constant', 60, 820), sum: add('Sum', 200, 820), s: add('Scope', 400, 820), k: add('Gain', 200, 960) };
    e.model.lines.push({ from: { block: r.c, port: 0 }, to: { block: r.sum, port: 0 } }, { from: { block: r.sum, port: 0 }, to: { block: r.s, port: 0 } });
    e.onChange(); e.render(); e.fit(); window.mp.run();
    return r;
  });
  await page.waitForTimeout(300);
  const warnArrows = await page.$$eval(`[data-block="${ins.sum}"] .open.warn`, l => l.length), scopeWarn = await page.$$eval(`[data-block="${ins.s}"] .open.warn`, l => l.length);
  const warned = await page.evaluate(id => window.mp.log().some(e => e.level === 'warn' && e.text.startsWith(`${id}: Eingang 2 ist nicht verbunden`)), ins.sum);
  const status = await page.textContent('.shell-status');
  // Verstärkung mit der Maus auf das waagerechte Stück zwischen Summe und Scope ziehen
  const mid = await page.evaluate(({ sum }) => {
    const i = window.mp.editor.model.lines.findIndex(l => l.from.block === sum);
    const r = document.querySelector(`[data-line="${i}"] path`).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, ins);
  const kb = await page.locator(`[data-block="${ins.k}"] .art, [data-block="${ins.k}"] path`).first().boundingBox();
  await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2); await page.mouse.down();
  await page.mouse.move(mid.x, mid.y, { steps: 8 }); await page.mouse.up();
  const wired = await page.evaluate(({ sum, s, k }) => window.mp.editor.model.lines.filter(l => (l.from.block === sum && l.to.block === k) || (l.from.block === k && l.to.block === s)).length, ins);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/einfuegen.png` });
  check(warnArrows === 1 && scopeWarn === 0 && warned && /Eingang offen|Eingänge offen/.test(status) && wired === 2,
    `Offener Eingang orange (${warnArrows}), Warnung ${warned}, Status „${status.match(/\d+ Eing\S+ offen/)?.[0]}“; Block in Leitung eingefügt (${wired} Leitungen)`);
  await page.evaluate(d => { const e = window.mp.editor; for (const id of Object.values(d)) { e.select({ kind: 'block', id }); e.deleteSelected(); } }, ins);

  // FFT-Senke: Doppelklick öffnet das Spektrum mit Frequenzachse
  const ff = await page.evaluate(() => {
    const e = window.mp.editor, add = (type, x, y, params = {}) => { e.addBlock(type, x, y); const id = e.selected.id; Object.assign(e.model.blocks.find(b => b.id === id).params, params); return id; };
    window.mp.model.blocks.find(b => b.id === 'Verstärkung').params.K = 1; // c1 ist seit clear weg
    const r = { sin: add('Sine', 60, 1100, { Amplitude: 2, Frequenz_Hz: 3 }), fft: add('Spectrum', 220, 1100) };
    e.model.lines.push({ from: { block: r.sin, port: 0 }, to: { block: r.fft, port: 0 } });
    e.onChange(); e.render(); e.fit(); window.mp.run();
    return r;
  });
  await page.waitForTimeout(300);
  await page.dblclick(`[data-block="${ff.fft}"]`, { position: { x: 8, y: 8 } });
  await page.waitForFunction(id => [...document.querySelectorAll('scope-window')].some(w => w.name === id && w.data.t.length > 0), ff.fft, { timeout: 10000 }).catch(() => {});
  const spec = await page.evaluate(id => { const w = [...document.querySelectorAll('scope-window')].find(w => w.name === id); if (!w) return null;
    const a = w.data.s[0], k = a.indexOf(Math.max(...a)); return { f: w.data.t[k], a: a[k], unit: w.xUnit, fmax: w.data.t.at(-1) }; }, ff.fft);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fft.png` });
  check(!!spec && Math.abs(spec.f - 3) < 0.2 && spec.a > 1.6 && spec.a < 2.05 && spec.unit === ' Hz' && Math.abs(spec.fmax - 10) < 0.1,
    `FFT-Senke: Spitze bei ${spec?.f?.toFixed(3)} Hz mit ${spec?.a?.toFixed(3)} (Sinus 3 Hz, Amplitude 2), bis ${spec?.fmax} Hz`);
  await page.evaluate(d => { document.querySelectorAll('scope-window').forEach(w => { if (w.name === d.fft) w.onClose(); }); const e = window.mp.editor; for (const id of Object.values(d)) { e.select({ kind: 'block', id }); e.deleteSelected(); } }, ff);

  // XY-Graph: Doppelklick öffnet y über x; Sinus und Kosinus ergeben den Einheitskreis, Achsen nach den Leitungen benannt
  const xg = await page.evaluate(() => {
    const e = window.mp.editor, add = (type, x, y, params = {}) => { e.addBlock(type, x, y); const id = e.selected.id; Object.assign(e.model.blocks.find(b => b.id === id).params, params); return id; };
    const r = { sx: add('Sine', 60, 1100), sy: add('Sine', 60, 1180, { Phase_rad: Math.PI / 2 }), xy: add('XYGraph', 220, 1140, { Gleich_skaliert: 1 }) };
    e.model.lines.push({ from: { block: r.sx, port: 0 }, to: { block: r.xy, port: 0 } }, { from: { block: r.sy, port: 0 }, to: { block: r.xy, port: 1 } });
    e.onChange(); e.render(); e.fit(); window.mp.run();
    return r;
  });
  await page.waitForTimeout(300);
  await page.dblclick(`[data-block="${xg.xy}"]`, { position: { x: 8, y: 8 } });
  await page.waitForFunction(id => [...document.querySelectorAll('scope-window')].some(w => w.name === id && w.data.t.length > 0), xg.xy, { timeout: 10000 }).catch(() => {});
  const circ = await page.evaluate(d => { const w = [...document.querySelectorAll('scope-window')].find(w => w.name === d.xy); if (!w) return null;
    const x = w.data.t, y = w.data.s[0], dev = Math.max(...x.map((v, i) => Math.abs(Math.hypot(v, y[i]) - 1)));
    return { n: x.length, dev, unit: w.xUnit, xl: w.xy?.xlabel, yl: w.xy?.ylabel, eq: w.xy?.equal, sx: d.sx, sy: d.sy }; }, xg);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/xy-graph.png` });
  check(!!circ && circ.n > 10 && circ.dev < 1e-6 && circ.unit === '' && circ.xl === circ.sx && circ.yl === circ.sy && circ.eq === true,
    `XY-Graph: ${circ?.n} Punkte auf dem Einheitskreis (Abweichung ${circ?.dev?.toExponential(1)}), Achsen ${circ?.xl}/${circ?.yl}, gleich skaliert ${circ?.eq}`);
  await page.evaluate(d => { document.querySelectorAll('scope-window').forEach(w => { if (w.name === d.xy) w.onClose(); }); const e = window.mp.editor; for (const id of Object.values(d)) { e.select({ kind: 'block', id }); e.deleteSelected(); } }, xg);

  // Anzeigen: Zahl, Balken und Lampe zeigen den Endwert, beim schrittweisen Simulieren den Wert des Schritts
  const disp = await page.evaluate(() => {
    const e = window.mp.editor, add = (type, x, y, params = {}) => { e.addBlock(type, x, y); const id = e.selected.id; Object.assign(e.model.blocks.find(b => b.id === id).params, params); return id; };
    const r = { ramp: add('Ramp', 60, 700, { Steigung: 0.2 }), num: add('Display', 220, 680, { Einheit: 'V', Stellen: 2 }), bar: add('Bargraph', 220, 740), lamp: add('Lamp', 300, 740, { Schwelle: 0.5 }) };
    for (const id of [r.num, r.bar, r.lamp]) e.model.lines.push({ from: { block: r.ramp, port: 0 }, to: { block: id, port: 0 } });
    window.mp.model.blocks.find(b => b.id === 'Verstärkung').params.K = 1; // c1 ist seit clear weg
    e.onChange(); e.render(); e.fit(); window.mp.run();
    return r;
  });
  const shownDisp = () => page.evaluate(d => ({ text: document.querySelector(`[data-block="${d.num}"] .disp-text`)?.textContent,
    bar: +document.querySelector(`[data-block="${d.bar}"] .disp-bar`)?.getAttribute('height'), on: document.querySelector(`[data-block="${d.lamp}"] .disp-lamp`)?.classList.contains('on') }), disp);
  await page.waitForFunction(d => document.querySelector(`[data-block="${d.num}"] .disp-text`)?.textContent !== '—', disp, { timeout: 10000 }).catch(() => {});
  const atEnd = await shownDisp(), stop = await page.evaluate(() => window.mp.model.stopTime);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/anzeigen.png` });
  await cmd('Schritt vor').click(); await cmd('Schritt vor').click();
  await page.waitForFunction(() => document.querySelector('.shell-status')?.textContent.includes('Schritt 1'), null, { timeout: 10000 }).catch(() => {});
  const atStep = await shownDisp();
  await cmd('Stopp').click();
  check(atEnd.text === `${(0.2 * stop).toFixed(2)} V` && Math.abs(atEnd.bar - 28 * Math.min(1, 0.2 * stop)) < 0.01 && atEnd.on === (0.2 * stop >= 0.5) && atStep.on === false && atStep.text !== atEnd.text,
    `Anzeigen: am Ende ${JSON.stringify(atEnd)}, im Schritt 1 ${JSON.stringify(atStep)}`);
  await page.evaluate(d => { const e = window.mp.editor; for (const id of Object.values(d)) { e.select({ kind: 'block', id }); e.deleteSelected(); } }, disp);

  // PTn: berechnete Ordnung, Zeitkonstante und Totzeit, übernehmen als n und T
  const pt = await page.evaluate(() => { const e = window.mp.editor; e.addBlock('PTn', 700, 640); const id = e.selected.id; e.select({ kind: 'block', id }); return id; });
  await page.waitForSelector('.ma-ptn');
  const shown = await page.$$eval('.ma-ptn output', o => o.map(x => x.textContent).join('|'));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ptn.png` });
  await page.click('.ma-ptn button');
  const taken = await page.evaluate(id => window.mp.model.blocks.find(b => b.id === id).params, pt);
  check(shown === '2|1.839 s|0.4818 s' && taken.Eingabe === 1 && taken.n === 2 && taken.T === 1.839 && await page.isVisible('.ma-props input[value="2"], .ma-props .ma-row:has-text("n")'),
    `PTn: Strejc aus T_E = 1 s und T_B = 5 s ergibt ${shown}, als n und T übernommen`);
  await page.evaluate(id => { window.mp.editor.select({ kind: 'block', id }); window.mp.editor.deleteSelected(); }, pt);

  // Kennlinie: Tabelle aus der Zwischenablage, Zelle ändern, nicht steigende x rot
  const kl = await page.evaluate(() => { const e = window.mp.editor; e.addBlock('Lookup', 700, 560); const id = e.selected.id; e.select({ kind: 'block', id }); return id; });
  await page.waitForSelector('.ma-table');
  await page.$eval('.ma-table', (t, text) => { const d = new DataTransfer(); d.setData('text/plain', text); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); },
    ['Spannung;Durchfluss', '0;0', '1,5;3', '3;4,5'].join(String.fromCharCode(10)));
  await page.waitForFunction(() => document.querySelectorAll('.ma-table tbody tr').length === 3);
  const pasted = await page.evaluate(id => JSON.stringify(window.mp.model.blocks.find(b => b.id === id).params), kl);
  await page.fill('.ma-table tbody tr:nth-child(3) td:first-child input', '1');
  await page.press('.ma-table tbody tr:nth-child(3) td:first-child input', 'Enter');
  const red = await page.$$eval('.ma-table input.bad', l => l.length), err = await page.textContent('.ma-curve .ma-error').catch(() => '');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/kennlinie.png` });
  await page.click('.ma-curve button[title="Stützpunkt hinten anfügen"]');
  const rows = await page.$$eval('.ma-table tbody tr', l => l.length), sym = await page.$eval(`[data-block="${kl}"] path`, p => !!p.getAttribute('d'));
  check(pasted.startsWith('{"X":[0,1.5,3],"Y":[0,3,4.5]') && red === 1 && /steigen/.test(err) && rows === 4 && sym, `Kennlinie: Einfügen mit Dezimalkomma ${pasted}, rote Zelle, Zeile anfügen`);
  await page.evaluate(id => { window.mp.editor.select({ kind: 'block', id }); window.mp.editor.deleteSelected(); }, kl);

  // Submodell: anlegen, öffnen, innen ändern, außen verbinden und rechnen
  const sm = await page.evaluate(() => {
    window.mp.model.shapes = [];
    const e = window.mp.editor, add = (type, x, y) => { e.addBlock(type, x, y); return e.selected.id; };
    const r = { sub: add('Submodel', 300, 560), c: add('Constant', 120, 560), s: add('Scope', 520, 560) };
    e.fit();
    return r;
  });
  await page.dblclick(`[data-block="${sm.sub}"]`, { position: { x: 10, y: 10 } });
  await page.waitForSelector('.ma-path');
  const inside = await page.evaluate(() => window.mp.editor.model.blocks.map(b => b.type).join());
  const palette = await page.$$eval('.ma-item', l => l.map(x => x.dataset.type));
  await page.evaluate(() => {
    const e = window.mp.editor; e.addBlock('Gain', 140, 60); const k = e.selected.id;
    e.addBlock('SubOut', 240, 160);
    e.model.lines = [{ from: { block: 'Eingang', port: 0 }, to: { block: k, port: 0 } }, { from: { block: k, port: 0 }, to: { block: 'Ausgang', port: 0 } }];
    e.onChange(); e.render();
  });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/submodell-innen.png` });
  await page.click('.ma-path button');
  await page.waitForSelector('.ma-path', { state: 'detached' });
  const ports = await page.$$eval(`[data-block="${sm.sub}"] .port`, p => p.length);
  await page.evaluate(({ sub, c, s }) => {
    const m = window.mp.model;
    m.blocks.find(b => b.id === c).params.Wert = 3;
    m.blocks.find(b => b.id === 'Verstärkung').params.K = 1; // c1 ist seit clear weg
    m.lines.push({ from: { block: c, port: 0 }, to: { block: sub, port: 0 } }, { from: { block: sub, port: 0 }, to: { block: s, port: 0 } });
    window.mp.editor.onChange(); window.mp.editor.select({ kind: 'block', id: s }); window.mp.run();
  }, sm);
  await page.waitForFunction(() => window.mp.scope().s[0]?.at(-1) === 6, null, { timeout: 10000 }).catch(() => {});
  const sy = await page.evaluate(() => window.mp.scope().s[0]?.at(-1));
  check(inside === 'SubIn,SubOut' && palette.includes('SubIn') && palette.includes('SubOut') && ports === 3 && sy === 6,
    `Submodell: Doppelklick öffnet, innen Eingang/Ausgang, außen 1 Ein- und 2 Ausgänge, rechnet 3·2 = ${sy} (${inside}, ${ports} Ports)`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/submodell.png` });

  // Maske: anlegen, Parameter V hinzufügen und setzen; innen benutzt die Verstärkung V; der Block zeigt den Text mit dem Wert
  await page.evaluate(id => window.mp.editor.select({ kind: 'block', id }), sm.sub);
  await page.click('.ma-mask-new');
  await page.fill('.ma-mask-add input[name="name"]', 'V');
  await page.fill('.ma-mask-add input[name="label"]', 'Verstärkung');
  await page.click('.ma-mask-add button');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/maske-panel.png` });
  await page.fill('.ma-param[data-mask="V"]', '4'); await page.press('.ma-param[data-mask="V"]', 'Tab');
  await page.fill('.ma-mask-text', 'Verstärker\nV = {V}'); await page.press('.ma-mask-text', 'Tab');
  await page.evaluate(({ sub: id, s }) => {
    const sub = window.mp.model.blocks.find(b => b.id === id);
    sub.sub.blocks.find(b => b.type === 'Gain').params.K = 'V';
    window.mp.editor.onChange(); window.mp.editor.render(); window.mp.editor.select({ kind: 'block', id: s }); window.mp.run();
  }, sm);
  await page.waitForFunction(() => window.mp.scope().s[0]?.at(-1) === 12, null, { timeout: 10000 }).catch(() => {});
  const mk = await page.evaluate(id => ({ y: window.mp.scope().s[0]?.at(-1), mask: JSON.stringify(window.mp.model.blocks.find(b => b.id === id).mask),
    text: document.querySelector(`[data-block="${id}"]`)?.textContent }), sm.sub);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/maske.png` });
  check(mk.y === 12 && /"name":"V","label":"Verstärkung"/.test(mk.mask) && mk.text?.includes('V = 4'),
    `Maske: Parameter V = 4 wirkt innen (3·4 = ${mk.y}), Block zeigt „${mk.text}“`);

  // Abtastzeit-Farben: Halteglied (0,1 s) und Rate Transition (0,5 s), Konstante, Submodell; Legende; ausschalten
  const rt = await page.evaluate(() => {
    const e = window.mp.editor, add = (type, x, y) => { e.addBlock(type, x, y); return e.selected.id; };
    const z = add('ZOH', 120, 700), r = add('RateTransition', 300, 700);
    e.model.blocks.find(b => b.id === r).params.Abtastzeit = 0.5;
    e.model.lines.push({ from: { block: z, port: 0 }, to: { block: r, port: 0 } });
    e.onChange(); e.select(null); e.render();
    return { z, r };
  });
  await cmd('Abtastzeiten').click();
  const colored = await page.evaluate(({ z, r, c, sub }) => {
    const has = (id, cls) => document.querySelector(`[data-block="${id}"]`).classList.contains(cls);
    const line = [...document.querySelectorAll('#diagram .line')].find(g => window.mp.model.lines[+g.dataset.line].from.block === z);
    return has(z, 'st-d1') && has(r, 'st-d2') && has(c, 'st-constant') && has(sub, 'st-constant') && line?.classList.contains('st-d1')
      && getComputedStyle(document.querySelector(`[data-block="${z}"] .body`)).stroke === 'rgb(220, 38, 38)'
      && [...document.querySelectorAll('.ma-rates li')].map(li => li.textContent).join('|');
  }, { ...rt, ...sm });
  check(/kontinuierlich\|D1: 0\.1 s\|D2: 0\.5 s\|konstant/.test(colored), `Abtastzeiten: D1 rot (Halteglied), D2 (Rate Transition), Konstante und Submodell magenta, Legende (${colored})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/abtastzeiten.png` });
  await cmd('Abtastzeiten').click();
  check(await soon(() => !document.querySelector('#diagram.rates, .ma-rates')), 'Abtastzeiten ausschalten');

  // Scope mit einer Achse je Eingang: zwei Diagramme untereinander im Fenster
  const axes = await page.evaluate(async () => {
    const e = window.mp.editor; e.addBlock('Scope', 700, 700); const id = e.selected.id, b = e.model.blocks.find(x => x.id === id);
    Object.assign(b.params, { Eingaenge: 2, Achsen: 1 });
    const src = e.model.blocks.find(x => x.type === 'Constant').id, rt = e.model.blocks.find(x => x.type === 'RateTransition').id;
    e.model.lines.push({ from: { block: src, port: 0 }, to: { block: id, port: 0 } }, { from: { block: rt, port: 0 }, to: { block: id, port: 1 } });
    e.onChange(); e.render(); window.mp.run();
    await new Promise(r => setTimeout(r, 1500));
    e.onOpen(b);
    await new Promise(r => setTimeout(r, 300));
    const w = [...document.querySelectorAll('scope-window')].find(x => x.name === id);
    return w?.axesCount;
  });
  check(axes === 2, `Scope „je Eingang“: ${axes} Achsen untereinander`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/scope-achsen.png` });

  // Systemzustand: Endzustand in eine Workspace-Variable, dann mit doppelter Stoppzeit ab dort weiterrechnen
  await idle();
  const stateField = async (cls, v) => { if (!(await page.locator(`input.${cls}`).isVisible())) await page.locator('.rb-tab', { hasText: /^\s*Simulation\s*$/ }).first().click(); await page.fill(`input.${cls}`, v); await page.locator(`input.${cls}`).dispatchEvent('change'); };
  await stateField('ma-finalStateVar', 'xEnde');
  await page.evaluate(() => window.mp.run());
  const saved = await soon(() => window.mp.output().vars.includes('xEnde'));
  const st0 = await page.evaluate(() => window.mp.model.stopTime), savedText = await page.evaluate(() => window.mp.status());
  check(saved && /Endzustand bei t = /.test(savedText), `Endzustand: Variable xEnde im Workspace (${savedText})`);
  await stateField('ma-finalStateVar', '');
  await page.evaluate(st => { window.mp.model.stopTime = 2 * st; }, st0);
  await stateField('ma-initialStateVar', 'xEnde');
  await page.evaluate(() => window.mp.run());
  const cont = await page.evaluate(() => ({ t0: window.mp.scope().t[0], t1: window.mp.scope().t.at(-1), status: window.mp.status() }));
  check(Math.abs(cont.t0 - st0) < 1e-9 && Math.abs(cont.t1 - 2 * st0) < 1e-9 && /ab dem Zustand xEnde/.test(cont.status),
    `Anfangszustand: Lauf von ${cont.t0} s bis ${cont.t1} s (${cont.status})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/systemzustand.png` });
  await stateField('ma-initialStateVar', '');
  await page.evaluate(st => { window.mp.model.stopTime = st; }, st0);

  // C#-Funktion: Code im mehrzeiligen Feld, der Kern übersetzt ihn im Worker (Roslyn wird dort nachgeladen)
  const fnIds = await page.evaluate(() => {
    const e = window.mp.editor; e.addBlock('CsFunction', 700, 900); const f = e.selected.id; e.addBlock('ToWorkspace', 900, 900); const w = e.selected.id;
    const src = e.model.blocks.find(x => x.type === 'Constant').id;
    e.model.lines.push({ from: { block: src, port: 0 }, to: { block: f, port: 0 } }, { from: { block: f, port: 0 }, to: { block: w, port: 0 } });
    e.onChange(); e.render(); e.select({ kind: 'block', id: f });
    return { f, w, c: e.model.blocks.find(x => x.id === src).params.Wert ?? 1 };
  });
  await page.waitForSelector('.ma-props textarea.ma-code');
  await page.fill('.ma-props textarea.ma-code', 'double k = 3;\ny = k * u + 1;');
  await page.locator('.ma-props textarea.ma-code').dispatchEvent('change');
  const fnOut = await page.evaluate(async ({ w }) => (await window.mp.simulate()).recorded[w]?.at(-1), fnIds);
  check(fnOut === 3 * Number(fnIds.c) + 1, `C#-Funktion rechnet y = 3·u + 1 (${fnOut})`);
  await page.fill('.ma-props textarea.ma-code', 'y = k * u;');
  await page.locator('.ma-props textarea.ma-code').dispatchEvent('change');
  const fnErr = await page.evaluate(async () => { try { await window.mp.simulate(); return 'kein Fehler'; } catch (e) { return e.message; } });
  check(/Zeile 1/.test(fnErr) && /'k'/.test(fnErr), `C#-Funktion: Fehler mit Zeile (${fnErr})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/csharp-funktion.png` });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/modell.png` });
} catch (e) {
  check(false, 'Ausnahme: ' + e.stack);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fehler.png` });
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
