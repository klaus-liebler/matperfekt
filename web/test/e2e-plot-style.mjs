// Plot-Style (*.mpstyle.json) im echten Browser: Dialog „Stil“ im Scope mit Stilen aus Unterordnern, Vorschau, Abbrechen
// stellt zurück, Übernehmen speichert den Pfad im Modell, Export im Stil; Plotstyle("…") im Skript; Editor mit Formular,
// Vorschau und JSON-Ansicht; „Neu → Plot-Style“.
// Voraussetzung: npm run build:dotnet && npm run build
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4189, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const download = async click => {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  return { name: d.suggestedFilename(), text: Buffer.concat(chunks).toString('utf8') };
};
const example = name => readFileSync(new URL(`../../examples/stile/${name}.mpstyle.json`, import.meta.url), 'utf8');
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });

const model = {
  format: 'matperfekt-model', version: 1, name: 'pt1',
  model: { stopTime: 5, step: 0.01, solver: 'rk4', blocks: [
    { id: 'Step', type: 'Step', x: 40, y: 40, params: { Zeit: 0.5, Endwert: 1, Anfangswert: 0 } },
    { id: 'PT1', type: 'TransferFcn', x: 180, y: 40, params: { Zaehler: [1], Nenner: [1, 1] } },
    { id: 'Scope', type: 'Scope', x: 340, y: 40, params: { Eingaenge: 1 }, window: { open: true, x: 20, y: 120, w: 700, h: 420 } },
  ], lines: [{ from: { block: 'Step', port: 0 }, to: { block: 'PT1', port: 0 } }, { from: { block: 'PT1', port: 0 }, to: { block: 'Scope', port: 0 }, name: 'y' }] },
  csharp: '',
};
/** Farbe eines Pixels der Scope-Fläche (oben links, außerhalb der Achsen) */
const corner = () => page.evaluate(() => { const c = document.querySelector('scope-window canvas'); const d = c.getContext('2d').getImageData(3, 3, 1, 1).data; return `${d[0]},${d[1]},${d[2]}`; });

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Stile', { create: true }); });
  await page.goto('http://localhost:4189/');
  await page.evaluate(async files => {
    const root = await window.showDirectoryPicker();
    for (const [path, text] of Object.entries(files)) {
      let d = root;
      const parts = path.split('/');
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await w.write(text); await w.close();
    }
  }, {
    'pt1.mpm.json': JSON.stringify(model),
    'stile/bericht.mpstyle.json': example('bericht'),
    'vorlagen/dunkel/simulink-dunkel.mpstyle.json': example('simulink-dunkel'),
    'plot.cs': ['var t = Linspace(0, 5, 501);', 'Plotstyle("bericht");', 'Plot(t, t.Map(x => 1 - Math.Exp(-x)), "a");', 'Plot(t, t.Map(x => 1 - Math.Exp(-x / 2)), "b");', 'Title("Zwei");'].join('\n'),
  });
  await page.click('start-page .sp-main');
  const inTree = await page.waitForFunction(() => window.mp.project.files.includes('vorlagen/dunkel/simulink-dunkel.mpstyle.json'), null, { timeout: 10000 }).then(() => true, () => false);
  check(inTree, 'Stil im Unterordner steht in der Projektliste');

  // Scope: Dialog „Stil“
  await page.dblclick('.pe-file[data-file="pt1.mpm.json"] .pe-name');
  await page.waitForSelector('scope-window canvas');
  await page.evaluate(() => window.mp.run());
  await page.waitForFunction(() => document.querySelector('scope-window')?.data.t.length > 400, null, { timeout: 60000 });
  const before = await corner();
  const sw = page.locator('scope-window');
  await sw.locator('button:text-is("Stil")').click();
  await page.waitForSelector('dialog.style-dialog[open] li[data-path]');
  const listed = await page.$$eval('dialog.style-dialog li[data-path]', l => l.map(x => x.dataset.path).sort());
  check(listed.join() === 'stile/bericht.mpstyle.json,vorlagen/dunkel/simulink-dunkel.mpstyle.json', `Dialog listet alle Stile im Projekt, auch in Unterordnern (${listed.join(', ')})`);
  await page.fill('dialog.style-dialog input[type=search]', 'dunk');
  check(await page.locator('dialog.style-dialog li[data-path]').count() === 1, 'Suche filtert die Liste');
  await page.click('dialog.style-dialog li[data-path="vorlagen/dunkel/simulink-dunkel.mpstyle.json"]');
  await page.waitForTimeout(300);
  const dark = await corner();
  check(dark === '26,26,26', `Auswahl wirkt sofort im Scope (Hintergrund ${dark}, vorher ${before})`);
  // Abbrechen stellt den vorigen Zustand her
  await page.click('dialog.style-dialog button:text-is("Abbrechen")');
  await page.waitForFunction(() => !document.querySelector('dialog.style-dialog[open]'));
  await page.waitForTimeout(300);
  check(await corner() === before && !(await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Scope').window.style)), 'Abbrechen stellt den vorigen Stil her');
  // Übernehmen: Pfad im Modell, Export im Stil
  await sw.locator('button:text-is("Stil")').click();
  await page.click('dialog.style-dialog li[data-path="vorlagen/dunkel/simulink-dunkel.mpstyle.json"]');
  await page.click('dialog.style-dialog button:text-is("Übernehmen")');
  await page.waitForFunction(() => !document.querySelector('dialog.style-dialog[open]'));
  const saved = await page.evaluate(() => window.mp.model.blocks.find(b => b.id === 'Scope').window.style);
  check(saved === 'vorlagen/dunkel/simulink-dunkel.mpstyle.json', `Übernehmen speichert den Stil im Modell (window.style = ${saved})`);
  const svg = await download(() => sw.locator('button:text-is("SVG")').click());
  check(/<rect[^>]*fill="#1a1a1a"/i.test(svg.text), `SVG-Export im Stil (dunkler Hintergrund #1a1a1a): ${svg.name}`);

  // Skript: Plotstyle("bericht") – schwarze Linien, zweite gestrichelt
  await page.dblclick('.pe-file[data-file="plot.cs"] .pe-name');
  await page.waitForFunction(() => document.querySelector('.dt.active > span')?.textContent === 'plot.cs');
  const ran = await page.evaluate(() => window.mp.runScript());
  check(ran, `Skript mit Plotstyle("bericht") läuft${ran ? '' : ': ' + await page.evaluate(() => window.mp.log().filter(e => e.level === 'error').map(e => e.text).join(' / '))}`);
  await page.waitForSelector('script-figures .sa-fig canvas');
  const figStyle = await page.getAttribute('script-figures .sa-fig', 'data-style');
  const svg2 = await download(() => page.locator('script-figures .sa-fig-tools').first().locator('button:text-is("SVG")').click());
  const strokes = [...svg2.text.matchAll(/stroke="#000000"[^>]*stroke-dasharray="([^"]+)"/g)].map(m => m[1]);
  check(figStyle === 'stile/bericht.mpstyle.json' && strokes.length >= 1, `Skript-Diagramm im Stil ${figStyle}: schwarze Linien, gestrichelt (${strokes[0] ?? 'keine'})`);
  // Zeichenwerkzeuge im Stil „bericht“: Tangente, Waagrechte, Senkrechte dicht an zwei Kurven (Schnittpunkte nah beieinander)
  await page.evaluate(() => {
    const f = document.querySelector('script-figures');
    f.drawings.set(f.key(window.mp.figures()[0]), [[{ kind: 'tangent', series: 1, at: 0.5, from: 0.3, to: 0.7 }, { kind: 'hline', y: 1 }, { kind: 'vline', x: 0.12 }]]);
    f.requestUpdate();
  });
  await page.waitForTimeout(300);
  const svg3 = await download(() => page.locator('script-figures .sa-fig-tools').first().locator('button:text-is("SVG")').click());
  const violet = /#c026d3|192,38,211|#f472b6|244,114,182|#ea580c/i.test(svg3.text);
  // Kästchen hinter den Beschriftungen (weiß, Deckkraft 0,9 im Stil „bericht“) dürfen sich nicht überlappen
  const halos = [...svg3.text.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" fill="rgba\(255,255,255,0.9\)"/g)].map(m => m.slice(1, 5).map(Number));
  const overlap = halos.some((a, i) => halos.some((b, j) => j > i && a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]));
  const dashed = /stroke="#000000"[^>]*stroke-dasharray/.test(svg3.text);
  if (process.env.DEBUG_SVG) (await import('node:fs')).writeFileSync(process.env.DEBUG_SVG, svg3.text);
  check(!violet && halos.length >= 4 && !overlap && dashed && svg3.text.includes('Steigung'),
    `Zeichnungen im Stil „bericht“: Export ohne Violett und ohne Griffe, Tangente schwarz gestrichelt, ${halos.length} Beschriftungen ohne Überlappung`);
  // Im Plotfenster umgestellt: „Standard“ hebt den Stil des Skripts auf
  await page.locator('script-figures .sa-fig-tools').first().locator('button:text-is("Stil")').click();
  await page.click('dialog.style-dialog li:has-text("Standard")');
  await page.click('dialog.style-dialog button:text-is("Übernehmen")');
  await page.waitForFunction(() => !document.querySelector('dialog.style-dialog[open]'));
  check(await page.getAttribute('script-figures .sa-fig', 'data-style') === '', 'Im Plotfenster „Standard“ gewählt: ohne Stil');

  // Fehlerhafter Name: verständliche Meldung
  const bad = await page.evaluate(() => window.mp.runScript('Plotstyle("gibtsnicht"); Plot(new[] { 1.0, 2 });'));
  const err = await page.evaluate(() => window.mp.log().filter(e => e.level === 'error').map(e => e.text).join(' / '));
  const first = err.split(' / ').filter(e => /gibtsnicht/.test(e)).at(-1) ?? err;
  check(!bad && /Plotstyle/.test(first) && /gibtsnicht/.test(first), `Unbekannter Stil: Fehlermeldung (${first.slice(0, 200)})`);

  // Editor: Formular ändert den Text, Vorschau zeichnet, JSON-Ansicht mit Monaco
  await page.dblclick('.pe-file[data-file="stile/bericht.mpstyle.json"] .pe-name');
  await page.waitForSelector('style-app .sy-form');
  await page.fill('style-app [id="sy-lines.width"]', '3');
  await page.press('style-app [id="sy-lines.width"]', 'Tab');
  const text = await page.evaluate(() => window.mp.documents.active('plotstyle')?.text ?? '');
  const painted = await page.evaluate(() => { const c = document.querySelector('style-app .sy-preview canvas'); return c.width > 100 && [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].some(v => v < 200); });
  check(JSON.parse(text).lines?.width === 3 && painted, 'Formular: Linienbreite 3 steht im Text, Vorschau zeichnet');
  await cmd('JSON').click();
  await page.waitForSelector('style-app .sy-json .monaco-editor', { timeout: 30000 });
  check(await page.isVisible('style-app .sy-json .monaco-editor'), 'JSON-Ansicht mit Monaco');

  // Neu → Plot-Style
  await page.click('button[title="Neue Datei"]');
  await page.click('dialog[open] button:text-is("Plot-Style")');
  await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', 'stile/meiner.mpstyle.json');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await page.waitForSelector('.pe-file[data-file="stile/meiner.mpstyle.json"]', { timeout: 10000 }).catch(() => {});
  const created = await page.evaluate(() => window.mp.project.read('stile/meiner.mpstyle.json').catch(() => ''));
  check(created.includes('"$schema"') || created.includes('"name"'), 'Neu → Plot-Style legt eine Datei an und öffnet sie');
} catch (e) {
  check(false, e.stack ?? e.message);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
