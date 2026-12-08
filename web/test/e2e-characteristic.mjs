// App „Kennlinie erstellen“ im echten Browser, ohne Board: Die Strecke ist simuliert (Block „Kennlinie“ als statische
// Kennlinie, dahinter PT2, zurück an den Eingang des Blocks „Kennlinie messen“). Doppelklick öffnet das Fenster,
// Start misst in Echtzeit (intelligenter Modus), Ergebnis als Block ins Modell; zweiter Lauf mit Grenze y_Max: u wird
// nicht weiter erhöht; Stopp mitten im Lauf: sicherer Stellwert, Echtzeit aus; Ribbon Apps ▸ Kennlinie erstellen.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const port = 4191;
const server = await preview({ preview: { port, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const soon = (f, arg, timeout = 10000) => page.waitForFunction(f, arg, { timeout }).then(() => true, () => false);
const tab = name => page.locator('.rb-tab', { hasText: name });
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });

// Statische Kennlinie der Strecke: y = 10 (1 − e^(−u/1500)), dahinter PT2 mit T1 = 0,3 s, T2 = 0,15 s
const K = u => 10 * (1 - Math.exp(-u / 1500)), X = [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000];
const model = {
  format: 'matperfekt-model', version: 1, name: 'strecke',
  model: { stopTime: 5, step: 0.01, solver: 'rk4', blocks: [
    { id: 'Kennlinie', type: 'CharacteristicSweep', x: 60, y: 60, params: { Startwert: 0, u_Start: 0, u_Ende: 4000, Schrittweite: 1000, Rueckweg: 0, T_Summe: 0.5, Mittelung: 0.3, y_Min: '', y_Max: '', Abstand: 0, Intelligent: 1 } },
    { id: 'Strecke', type: 'Lookup', x: 220, y: 60, params: { X, Y: X.map(K) } },
    { id: 'PT2', type: 'TransferFcn', x: 340, y: 60, params: { Zaehler: [1], Nenner: [0.045, 0.45, 1] } },
  ], lines: [
    { from: { block: 'Kennlinie', port: 0 }, to: { block: 'Strecke', port: 0 }, name: 'u' },
    { from: { block: 'Strecke', port: 0 }, to: { block: 'PT2', port: 0 } },
    { from: { block: 'PT2', port: 0 }, to: { block: 'Kennlinie', port: 0 }, name: 'y' }] },
  csharp: '',
};
const sweep = () => page.evaluate(() => { const s = document.querySelector('characteristic-window')?.sweep; return s && { state: s.state, message: s.message, notes: s.notes, points: s.points, learned: s.learned, maxU: Math.max(...s.trace.u) }; });
const live = () => page.evaluate(() => !!document.querySelector('model-app').live);

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Kennlinie', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async text => {
    const root = await window.showDirectoryPicker();
    const w = await (await root.getFileHandle('strecke.mpm.json', { create: true })).createWritable();
    await w.write(text); await w.close();
  }, JSON.stringify(model));
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-file[data-file="strecke.mpm.json"]');
  await page.dblclick('.pe-file[data-file="strecke.mpm.json"] .pe-name');
  await page.waitForSelector('[data-block="Kennlinie"]');

  // Doppelklick: Fenster auf, Eigenschaften zu
  await page.dblclick('[data-block="Kennlinie"] .body');
  await page.waitForSelector('characteristic-window');
  check(await soon(() => getComputedStyle(document.querySelector('.ma-props')).visibility === 'hidden'), 'Doppelklick öffnet „Kennlinie erstellen“ und schließt das Eigenschaftenfenster');
  const fields = await page.$$eval('characteristic-window [data-param]', l => l.map(x => x.dataset.param));
  check(['u_Start', 'u_Ende', 'Schrittweite', 'T_Summe', 'y_Min', 'y_Max', 'Intelligent', 'Startwert'].every(f => fields.includes(f)), `Einstellungen im Fenster (${fields.join(', ')})`);
  check(await page.isVisible('characteristic-window .cw-hw'), 'Hinweis „HW-Test ausstehend“');

  // 1. Lauf: ganze Kennlinie, intelligenter Modus
  const t0 = Date.now();
  await page.click('characteristic-window .cw-start');
  check(await soon(() => !!document.querySelector('model-app').live, null, 15000), 'Start lässt das Modell in Echtzeit laufen');
  check(await soon(() => document.querySelector('characteristic-window').sweep?.state === 'fertig', null, 90000), 'Messung fertig');
  const s1 = await sweep(), secs = (Date.now() - t0) / 1000;
  console.log(`  ${s1.points.length} Stufen in ${secs.toFixed(1)} s, gelernt: eingeschwungen nach ${s1.learned?.toFixed(2)} s`);
  check(s1.points.map(p => p.u).join() === '0,1000,2000,3000,4000', `Stufen 0 … 4000 (${s1.points.map(p => p.u).join(', ')})`);
  const err = Math.max(...s1.points.map(p => Math.abs(p.y - K(p.u))));
  check(err < 0.15, `Beharrungswerte stimmen mit der Kennlinie der Strecke (größter Fehler ${err.toFixed(3)})`);
  check(secs < 5 * 2.5 + 15, `Intelligenter Modus schneller als 5 · 5·T_Σ = 12,5 s plus Anlauf (${secs.toFixed(1)} s)`);
  check(await soon(() => !document.querySelector('model-app').live), 'Nach der Messung ist die Echtzeit aus (sicherer Stellwert, Ausgänge aus)');
  check((await page.$$('characteristic-window .cw-result tbody tr')).length === 5, 'Ergebnistabelle mit 5 Zeilen');
  const sizes = await page.$$eval('characteristic-window .cw-plot canvas', l => l.map(c => c.width));
  check(sizes.length === 2 && sizes.every(w => w > 100), 'Zwei Diagramme (Verlauf, Kennlinie)');

  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/kennlinie.png` });
  // Ergebnis als Block „Kennlinie“ (Lookup) ins Modell
  await page.click('characteristic-window button:text-is("Als Block „Kennlinie“")');
  const lookup = await page.evaluate(() => window.mp.model.blocks.filter(b => b.type === 'Lookup').at(-1));
  check(lookup.id !== 'Strecke' && lookup.params.X.join() === '0,1000,2000,3000,4000' && Math.abs(lookup.params.Y[2] - K(2000)) < 0.15, `Block „${lookup.id}“ mit den Messpunkten eingefügt`);
  check(await page.isEnabled('characteristic-window button:text-is("Umkehrkennlinie als Block")'), 'Umkehrkennlinie möglich (streng monoton)');

  // 2. Lauf: Grenze y_Max = 8 mit Abstand 0,2: u wird nicht weiter erhöht
  await page.fill('characteristic-window [data-param="y_Max"]', '8');
  await page.press('characteristic-window [data-param="y_Max"]', 'Tab');
  await page.fill('characteristic-window [data-param="Abstand"]', '0,2');
  await page.press('characteristic-window [data-param="Abstand"]', 'Tab');
  check(await page.evaluate(() => { const b = window.mp.model.blocks.find(x => x.id === 'Kennlinie'); return b.params.y_Max === '8' && b.params.Abstand === 0.2; }), 'Grenzen stehen im Block (y_Max = 8, Abstand 0,2)');
  await page.click('characteristic-window .cw-start');
  check(await soon(() => document.querySelector('characteristic-window').sweep?.state === 'fertig' && document.querySelector('characteristic-window').sweep.trace.t.length > 0 && !document.querySelector('characteristic-window').sweep.running, null, 60000), 'Lauf mit Grenze endet');
  const s2 = await sweep();
  check(s2.notes.some(n => /y_Max/.test(n)) && s2.maxU < 4000, `Grenze nahe: u nicht weiter erhöht (höchstes u = ${s2.maxU}; ${s2.notes.at(-1)})`);
  check(s2.points.every(p => p.y < 8), 'y blieb unter y_Max');

  // 3. Stopp mitten im Lauf
  await page.fill('characteristic-window [data-param="y_Max"]', '');
  await page.press('characteristic-window [data-param="y_Max"]', 'Tab');
  await page.click('characteristic-window .cw-start');
  await soon(() => (document.querySelector('characteristic-window').sweep?.trace.t.length ?? 0) > 50, null, 15000);
  await page.click('characteristic-window .cw-stop');
  const s3 = await sweep();
  check(s3.state === 'gestoppt' && !(await live()), `Stopp: ${s3.message}`);

  // Ribbon Apps ▸ Kennlinie erstellen öffnet das Fenster wieder
  await page.click('characteristic-window header button[title^="Schließen"]');
  check(!(await page.$('characteristic-window')), 'Fenster geschlossen');
  await tab('Apps').click();
  await cmd('Kennlinie erstellen').click();
  check(await soon(() => !!document.querySelector('characteristic-window')), 'Apps ▸ Kennlinie erstellen öffnet das Fenster zum Block im Modell');
  check((await sweep())?.state === 'gestoppt', 'Der letzte Lauf ist nach dem Wiederöffnen noch da');
} catch (e) {
  check(false, `Ausnahme: ${e.message}`);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
