// Schaltplan (*.mpsch) im echten Browser: öffnen und zeichnen, Simulieren mit Diagrammen, Sonde auf ein Netz,
// Bauteil platzieren/drehen/rückgängig, Leitung ziehen, Wert ändern, Netzliste ansehen, LTspice-.asc übernehmen,
// „Bauteil…“-Auswahl (Taste A), Eigenschaften-Fenster mit Modellparametern, Modelle aus Bibliotheksdateien,
// ganze Verbindung markieren/löschen, Spiegeln X/Y, rechtwinkliges Ziehen, Duplizieren.
// Voraussetzung: npm run build:dotnet && npm run build. Mit --dev gegen den Vite-Entwicklungsserver.
// SCHEMATIC_SHOTS=<Ordner> legt Bildschirmfotos ab (Symbolübersicht für den Abgleich mit DIN EN 60617).
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dev = process.argv.includes('--dev'), port = 4192, shots = process.env.SCHEMATIC_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const open = async file => { await page.dblclick(`.pe-file[data-file="${file}"] .pe-name`); await page.waitForSelector('schematic-app:not([hidden]) .sch-part'); };
const simulate = async () => {
  const before = await page.evaluate(() => window.mp.output().lines.length);
  await page.waitForFunction(() => !window.mp.busy());
  await cmd('Simulieren').click();
  await page.waitForFunction(n => !window.mp.busy() && window.mp.output().lines.length > n + 1, before, { timeout: 180_000 });
};
const out = () => page.evaluate(() => window.mp.output().lines.map(l => l.text ?? l).join('\n'));
const sheet = () => page.evaluate(() => { const e = document.querySelector('schematic-app').editor; return { parts: e.s.parts.length, wires: e.s.wires.length, sel: e.sel.length }; });
/** Blattkoordinaten → Bildschirm */
const at = (x, y) => page.evaluate(([x, y]) => {
  const app = document.querySelector('schematic-app'), r = app.querySelector('.sch-canvas').getBoundingClientRect(), v = app.editor.view;
  return { x: r.left + v.x + x * v.k, y: r.top + v.y + y * v.k };
}, [x, y]);
const clickAt = async (x, y, opts) => { const p = await at(x, y); await page.mouse.click(p.x, p.y, opts); };

const RC = JSON.stringify({ format: 'matperfekt-schematic', version: 1,
  parts: [{ kind: 'V', name: 'V1', value: 'PULSE(0 1 0 1u 1u 10m 20m) AC 1', x: 96, y: 96 }, { kind: 'R', name: 'R1', value: '1k', x: 208, y: 96, rot: 90 }, { kind: 'C', name: 'C1', value: '1u', x: 256, y: 96 }],
  wires: [{ a: [96, 96], b: [160, 96] }, { a: [208, 96], b: [256, 96] }],
  flags: [{ x: 96, y: 160, name: '0' }, { x: 256, y: 144, name: '0' }, { x: 256, y: 96, name: 'out' }],
  notes: [{ x: 96, y: 208, text: '.tran 5m' }, { x: 96, y: 240, text: '.ac dec 20 1 100k' }, { x: 96, y: 272, text: '.meas tran vend FIND V(out) AT=5m' }] });
const ASC = `Version 4
SHEET 1 880 680
WIRE 96 112 176 112
WIRE 256 112 320 112
FLAG 96 192 0
FLAG 320 192 0
FLAG 320 112 out
SYMBOL voltage 96 96 R0
SYMATTR InstName V1
SYMATTR Value 10
SYMBOL res 272 96 R90
SYMATTR InstName R1
SYMATTR Value 1k
SYMBOL res 304 96 R0
SYMATTR InstName R2
SYMATTR Value 4k
TEXT 96 256 Left 2 !.op
`;

// Bibliotheksdatei im Projekt (Aufbau wie ein Herstellermodell): Unterschaltung C B E
const DUAL = `* DUALX Doppeldiode in Reihe
.SUBCKT DUALX A1 K2 COM
D1 A1 COM DX
D2 COM K2 DX
.MODEL DX D(IS=1n)
.ENDS
`;
const BCX = `* BCX99
* General purpose NPN transistor
.SUBCKT BCX99 1 2 3
Q1 1 2 3 MAIN
.MODEL MAIN NPN(IS=1E-14 BF=250)
.ENDS
`;

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Schaltplan', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async files => {
    const root = await window.showDirectoryPicker();
    for (const [path, text] of Object.entries(files)) {
      const parts = path.split('/'), name = parts.pop();
      let dir = root;
      for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text); await w.close();
    }
  }, { 'rc.mpsch': RC, 'teiler.asc': ASC, 'libs/bcx.spice': BCX, 'libs/dual.spice': DUAL });
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-file[data-file="rc.mpsch"]');

  await open('rc.mpsch');
  check(await page.locator('.rb-tab', { hasText: 'Schaltplan' }).count() === 1, 'Reiter „Schaltplan“');
  check(await page.locator('schematic-app .sch-part').count() === 3 && await page.locator('schematic-app .sch-flag').count() === 3, 'Bauteile, Masse und Netzname gezeichnet');
  check(await page.locator('schematic-app .sch-open').count() === 0, 'keine offenen Anschlüsse');
  if (shots) await page.screenshot({ path: `${shots}/schaltplan.png` });

  await simulate();
  const figs = await page.waitForFunction(() => document.querySelectorAll('schematic-app script-figures .sa-fig').length > 0, null, { timeout: 60_000 }).then(() => true, () => false);
  check(figs, 'Diagramm nach „Simulieren“');
  check(/vend = 0\.993/.test(await out()), '.meas aus der SPICE-Anweisung');
  check(await page.evaluate(() => window.mp.output().vars.includes('schaltung')), 'Variable „schaltung“ im Workspace');

  // Sonde auf das Netz „out“ (Leitung zwischen R1 und C1): nur diese Spannung
  await cmd('Sonde').click();
  await clickAt(232, 96);
  await page.waitForFunction(() => !window.mp.busy());
  const probe = await page.evaluate(() => window.mp.figures().map(f => f.axes.map(a => a.series.map(l => l.label ?? l.name).join(','))).flat());
  check(probe.length >= 1 && probe.every(l => l === 'V(out)'), `Sonde zeichnet nur V(out) (${probe.join(' | ')})`);
  check(await page.locator('schematic-app .sch-wire.probed').count() >= 1, 'Netz mit Sonde hervorgehoben');
  await page.keyboard.press('Escape');

  // Widerstand platzieren, drehen, rückgängig
  await page.locator('schematic-app .sch-main').focus();
  await cmd('Widerstand').click();
  await page.mouse.move((await at(176, 32)).x, (await at(176, 32)).y);
  await page.keyboard.press('Control+r');
  await clickAt(176, 32);
  await page.keyboard.press('Escape');
  const placed = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts.at(-1));
  check(placed?.name === 'R2' && placed.rot === 90, `Widerstand R2 platziert und gedreht (${JSON.stringify(placed)})`);
  await page.keyboard.press('Control+z');
  check((await sheet()).parts === 3, 'Strg+Z nimmt das Platzieren zurück');
  await page.keyboard.press('Control+y');
  check((await sheet()).parts === 4, 'Strg+Y stellt es wieder her');

  // Leitung vom linken Anschluss von R2 (128,32) senkrecht auf die Leitung V1–R1: endet dort von selbst (T-Abzweig)
  const wires = (await sheet()).wires;
  await page.keyboard.press('w');
  await clickAt(128, 32);
  await clickAt(128, 96);
  check(await page.evaluate(() => !document.querySelector('schematic-app').editor.mode.from), 'Leitung endet von selbst auf der Leitung');
  await page.keyboard.press('Escape');
  check((await sheet()).wires === wires + 1, 'Leitung gezogen, endet auf der Leitung');
  check(await page.locator('schematic-app .sch-junction').count() >= 1, 'Verbindungspunkt am Abzweig');

  // Wert ändern im Eigenschaftsfeld
  await page.keyboard.press('Escape');
  const r1 = await page.evaluate(() => { const e = document.querySelector('schematic-app').editor; return e.s.parts.findIndex(p => p.name === 'R1'); });
  await page.evaluate(i => { const app = document.querySelector('schematic-app'); app.editor.sel = [{ t: 'part', i }]; app.editor.render(); app.requestUpdate(); }, r1);
  await page.waitForSelector('schematic-app .sch-props .value');
  await page.fill('schematic-app .sch-props .value', '2k');
  await page.press('schematic-app .sch-props .value', 'Enter');
  await page.locator('schematic-app .sch-props .value').evaluate(e => e.dispatchEvent(new Event('change')));
  check(await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts.find(p => p.name === 'R1').value) === '2k', 'Wert im Eigenschaftsfeld geändert');
  check(await page.evaluate(() => document.querySelector('doc-tabs')?.textContent?.includes('*') ?? false), 'Tab als geändert markiert');

  // Netzliste ansehen
  await cmd('Netzliste').click();
  const net = await page.waitForFunction(() => document.querySelector('circuit-app:not([hidden]) .view-lines')?.textContent?.replace(/\s+/g, ' ').includes('R1 out N001 2k'), null, { timeout: 15_000 }).then(() => true, () => false);
  check(net, 'Netzliste im neuen Tab (R1 out N001 2k)');

  // LTspice-Schaltplan übernehmen und rechnen: Teiler 10 V über 1k/4k → 8 V
  await page.dblclick('.pe-file[data-file="teiler.asc"] .pe-name');
  await page.waitForFunction(() => document.querySelectorAll('schematic-app:not([hidden]) .sch-part').length === 3);
  check(true, 'teiler.asc als Schaltplan geöffnet');
  await simulate();
  check((await out()).includes('V(out) = 8'), 'übernommener Plan rechnet (V(out) = 8)');
  const op = await page.locator('schematic-app .sch-op', { hasText: '8 V' }).count();
  check(op >= 1, 'Arbeitspunkt am Netz angeschrieben');

  // Neu ▸ Schaltplan
  await page.locator('.rb-tab', { hasText: 'Start' }).click();
  await cmd('Schaltplan').click();
  await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', 'neu.mpsch');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('.pe-file[data-file="neu.mpsch"]');
  check(await page.waitForFunction(() => document.querySelector('schematic-app:not([hidden]) .sch-note')?.textContent === '.tran 10m', null, { timeout: 10_000 }).then(() => true, () => false), '„Neu ▸ Schaltplan“');

  // „Bauteil…“ (Taste A): suchen, Enter, platzieren
  await page.locator('schematic-app .sch-main').focus();
  await page.keyboard.press('a');
  await page.waitForSelector('dialog.sch-pick[open] .sch-pick-search');
  await page.keyboard.type('led rot');
  check(await page.locator('dialog.sch-pick[open] .sch-pick-list li.on').getAttribute('data-value') === 'LEDROT', 'Suche „led rot“ findet LEDROT');
  await page.keyboard.press('Enter');
  await page.waitForSelector('dialog.sch-pick', { state: 'detached' }).catch(() => {});
  // Mitte der Zeichenfläche, ins 16er-Raster gelegt
  const [mx, my] = await page.evaluate(() => {
    const app = document.querySelector('schematic-app'), r = app.querySelector('.sch-canvas').getBoundingClientRect(), v = app.editor.view;
    return [(r.width / 2 - v.x) / v.k, (r.height / 2 - v.y) / v.k].map(c => Math.round(c / 16) * 16);
  });
  await page.mouse.move((await at(mx, my)).x, (await at(mx, my)).y);
  await clickAt(mx, my);
  await page.keyboard.press('Escape');
  const led = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts.at(-1));
  check(led?.kind === 'LED' && led.value === 'LEDROT' && led.name === 'D1', `LED aus dem Auswahlfenster platziert (${JSON.stringify(led)})`);

  // Doppelklick: Eigenschaften-Fenster, Parameter N ändern → .model-Zeile im Plan
  await clickAt(mx, my + 16, { clickCount: 2 });
  await page.waitForSelector('dialog.sch-edit[open] .sch-params');
  await page.locator('dialog.sch-edit[open] .sch-params tr', { has: page.locator('td:text-is("N")') }).locator('input').fill('2.5');
  await page.click('dialog.sch-edit[open] button:text-is("Übernehmen")');
  const model = await page.waitForFunction(() => document.querySelector('schematic-app').editor.s.notes.some(n => /^\.model LEDROT D\(.*N=2\.5/m.test(n.text)), null, { timeout: 5000 }).then(() => true, () => false);
  check(model, '.model LEDROT D(… N=2.5 …) als SPICE-Anweisung im Plan');

  // Modell aus einer Bibliotheksdatei im Projekt: platzieren bindet die Datei ein, die Netzliste ruft X… auf
  await page.locator('schematic-app .sch-main').focus();
  await page.keyboard.press('a');
  await page.waitForSelector('dialog.sch-pick[open] .sch-pick-search');
  await page.waitForFunction(() => !document.querySelector('dialog.sch-pick[open]')?.textContent?.includes('werden gelesen'));
  await page.keyboard.type('bcx99');
  check(await page.locator('dialog.sch-pick[open] .sch-pick-list li.on').getAttribute('data-value') === 'BCX99', 'Suche findet BCX99 aus libs/bcx.spice');
  check(await page.locator('dialog.sch-pick[open] .sch-pick-groups li', { hasText: 'Projekt' }).count() === 1, 'Gruppe „Projekt“ für Bibliotheksdateien');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('schematic-app').editor.mode.m === 'place');
  await clickAt(mx + 128, my);
  await page.keyboard.press('Escape');
  const q = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts.at(-1));
  check(q?.kind === 'NPN' && q.value === 'BCX99', `NPN mit BCX99 platziert (${JSON.stringify(q)})`);
  check(await page.evaluate(() => document.querySelector('schematic-app').editor.s.notes.some(n => n.text === '.include libs/bcx.spice')), '.include libs/bcx.spice im Plan');
  await page.locator('.rb-tab', { hasText: 'Schaltplan' }).click();
  await cmd('Netzliste').click();
  const xq = await page.waitForFunction(() => /XQ1 \S+ \S+ \S+ BCX99/.test(document.querySelector('circuit-app:not([hidden]) .view-lines')?.textContent?.replace(/\s+/g, ' ') ?? ''), null, { timeout: 15_000 }).then(() => true, () => false);
  check(xq, 'Netzliste ruft die Unterschaltung auf (XQ1 … BCX99)');

  // Unterschaltung ohne eigenes Schaltzeichen: Kasten (IC) mit den Anschlussnamen; Liste mit Pfeiltasten; Ordner-Eintrag
  await page.locator('doc-tabs .dt[title$="/neu.mpsch"]').first().click();
  await page.waitForSelector('schematic-app:not([hidden]) .sch-part');
  await page.locator('schematic-app .sch-main').focus();
  await page.keyboard.press('a');
  await page.waitForSelector('dialog.sch-pick[open] .sch-pick-search');
  await page.waitForFunction(() => !document.querySelector('dialog.sch-pick[open]')?.textContent?.includes('werden gelesen'));
  check(await page.locator('dialog.sch-pick[open] .sch-pick-groups li.unset', { hasText: 'nicht festgelegt' }).count() === 1, 'Bibliotheksordner „nicht festgelegt“ in der Gruppenliste');
  check(await page.locator('dialog.sch-pick[open] button', { hasText: 'Bibliotheksordner festlegen' }).count() === 1, 'Knopf „Bibliotheksordner festlegen…“ ohne Ordner');
  const first = await page.locator('dialog.sch-pick[open] .sch-pick-list li.on').getAttribute('data-value');
  await page.locator('dialog.sch-pick[open] .sch-pick-list li').nth(2).click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const third = await page.locator('dialog.sch-pick[open] .sch-pick-list li').nth(4).getAttribute('data-value');
  check(await page.locator('dialog.sch-pick[open] .sch-pick-list li.on').getAttribute('data-value') === third && third !== first, 'Pfeiltasten bewegen die Auswahl in der Liste');
  await page.locator('dialog.sch-pick[open] .sch-pick-search').fill('dualx');
  check(await page.locator('dialog.sch-pick[open] .sch-pick-list li.on').getAttribute('data-value') === 'DUALX', 'Suche findet die Unterschaltung DUALX');
  check(await page.locator('dialog.sch-pick[open] .sch-pick-preview .sch-pintext').count() === 3, 'Vorschau zeigt den Kasten mit drei Anschlussnamen');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('schematic-app').editor.mode.m === 'place');
  await clickAt(mx + 64, my + 96);
  await page.keyboard.press('Escape');
  const ic = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts.at(-1));
  check(ic?.kind === 'IC' && ic.name === 'X1' && ic.value === 'DUALX' && ic.pins?.join(' ') === 'A1 K2 COM', `IC DUALX platziert (${JSON.stringify(ic)})`);
  check(await page.locator('schematic-app .sch-part .sch-pintext', { hasText: 'COM' }).count() >= 1, 'Anschlussnamen stehen im Kasten');

  // Bedienung: ganze Verbindung markieren und löschen, Spiegeln oben/unten, Ziehen bleibt rechtwinklig, Duplizieren
  await page.locator('doc-tabs .dt[title$="/neu.mpsch"]').first().click();
  await page.waitForSelector('schematic-app:not([hidden]) .sch-part');
  await page.evaluate(() => {
    const e = document.querySelector('schematic-app').editor;
    e.s.parts = [{ kind: 'R', name: 'R1', value: '1k', x: 96, y: 96 }, { kind: 'R', name: 'R2', value: '1k', x: 256, y: 96 }, { kind: 'NPN', name: 'Q1', value: '', x: 400, y: 96 }];
    e.s.wires = [{ a: [96, 144], b: [96, 192] }, { a: [96, 192], b: [256, 192] }, { a: [256, 192], b: [256, 144] }, { a: [96, 96], b: [96, 32] }];
    e.s.flags = []; e.s.notes = []; e.sel = [];
    e.fit();
  });
  await page.locator('schematic-app .sch-main').focus();
  await clickAt(176, 192, { clickCount: 2 });
  check((await sheet()).sel === 3, `Doppelklick auf eine Leitung markiert die ganze Verbindung (${(await sheet()).sel} Stücke)`);
  await page.keyboard.press('Delete');
  check((await sheet()).wires === 1, 'Entf löscht die ganze Verbindung, die andere Leitung bleibt');
  await page.evaluate(() => { const e = document.querySelector('schematic-app').editor; e.sel = [{ t: 'part', i: 2 }]; e.render(); });
  await page.keyboard.press('x');
  const q1 = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts[2]);
  check(q1.mirror === true && q1.rot === 180, `Taste X spiegelt oben/unten (${JSON.stringify(q1)})`);
  await page.keyboard.press('y');
  const q1b = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts[2]);
  check(!q1b.mirror && q1b.rot === 180, 'Taste Y spiegelt links/rechts');
  // R1 nach rechts ziehen: die Leitung am oberen Anschluss bekommt einen Knick statt schräg zu werden
  await page.keyboard.press('Escape');
  const from = await at(96, 120), to = await at(128, 120);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 4 }); await page.mouse.up();
  const ws = await page.evaluate(() => document.querySelector('schematic-app').editor.s.wires);
  check(ws.length === 2 && ws.every(w => w.a[0] === w.b[0] || w.a[1] === w.b[1]), `Leitung bleibt beim Ziehen rechtwinklig (${JSON.stringify(ws)})`);
  await page.keyboard.press('Control+d');
  const parts = await page.evaluate(() => document.querySelector('schematic-app').editor.s.parts.map(p => p.name));
  check(parts.length === 4 && parts.includes('R3'), `Strg+D dupliziert R1 als R3 (${parts.join(', ')})`);

  // Symbolübersicht: alle Bauteile in allen vier Lagen
  if (shots) {
    await page.evaluate(() => {
      const e = document.querySelector('schematic-app').editor, kinds = ['R', 'C', 'CP', 'L', 'D', 'ZD', 'LED', 'V', 'I', 'NPN', 'PNP', 'NMOS', 'PMOS', 'OPAMP', 'OPAMP5'];
      e.s.parts = kinds.map((kind, i) => ({ kind, name: kind, value: '', x: 64 + (i % 6) * 192, y: 64 + Math.floor(i / 6) * 224 }));
      e.s.flags = [{ x: 64, y: 512, name: '0' }, { x: 192, y: 512, name: 'out' }];
      e.s.notes = []; e.s.wires = [];
      e.fit();
    });
    await page.screenshot({ path: `${shots}/symbole.png` });
  }
} catch (e) {
  check(false, `Abbruch: ${e.message}`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
