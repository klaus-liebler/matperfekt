// Öffnet jede Datei aus examples/ in der gebauten Anwendung: Modelle simulieren, Skripte laufen, C#-Blöcke übersetzen.
// Voraussetzung: npm run build:dotnet && npm run build
import { readFileSync, readdirSync } from 'node:fs';
import { launch } from './browser.mjs';
import { preview } from 'vite';

const dir = new URL('../../examples/', import.meta.url);
// Alles, was die App als Beispiel kennt (src/project/example-files.ts), kommt in den Ordner, auch Zusatzdateien wie die
// EDS der CANopen-Beispiele; geöffnet und geprüft werden Modelle, Skripte, CAN-Messungen und Fahrzeugdiagnosen
const all = readdirSync(dir, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => !f.startsWith('html/') && /\.(json|cs|md|eds|dcf|mpsch|asc)$/.test(f)).sort()
  .map(f => [f, readFileSync(new URL(f, dir), 'utf8')]);
const files = all.filter(([f]) => /\.(cs|json)$/.test(f));
const server = await preview({ preview: { port: 4175, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1380, height: 820 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));

try {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('examples', { create: true });
  });
  await page.goto('http://localhost:4175/');
  // Ersatzordner im Browser-Speicher mit dem Inhalt von examples/
  await page.evaluate(async list => {
    const root = await window.showDirectoryPicker();
    for (const [path, text] of list) {
      const parts = path.split('/'), name = parts.pop();
      let d = root;
      for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    }
  }, all);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-file');
  check((await page.$$('.pe-file')).length === all.length, `Explorer zeigt alle ${all.length} Dateien`);
  // Dateinamen: volle Breite (Umbenennen/Löschen nur beim Zeigen darüber), Explorer am rechten Rand breiter ziehen
  const cut = () => page.$$eval('.pe-name', e => e.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent));
  const before = await cut(), s = await page.locator('.pe-split').boundingBox();
  await page.mouse.move(s.x + 3, s.y + 200); await page.mouse.down(); await page.mouse.move(s.x + 203, s.y + 200, { steps: 4 }); await page.mouse.up();
  const after = await cut(), width = await page.evaluate(() => localStorage.getItem('matperfekt.explorerWidth'));
  await page.hover('.pe-file >> nth=0');
  const act = await page.$eval('.pe-file .pe-act', e => getComputedStyle(e).display);
  check(!after.length && width === '410' && act === 'flex', `Explorer 200 px breiter gezogen: kein Name mehr gekürzt (vorher ${before.length}), Breite gemerkt (${width}), Knöpfe beim Zeigen`);
  await page.dblclick('.pe-split');

  const open = async path => {
    await page.dblclick(`.pe-file[data-file="${path}"] .pe-name`);
    await page.waitForFunction(f => document.querySelector('.dt.active > span')?.textContent === f, path.split('/').pop());
  };
  for (const [path, text] of files) {
    const problems = () => page.evaluate(() => window.mp.log().filter(e => e.level === 'error').map(e => e.text).join(' / '));
    if (path.endsWith('.mpm.json')) {
      if (path.includes('tank')) await page.evaluate(() => window.mp.command('u0 = 1.0; c1 = 0.5; c2 = 0.25;'));
      if (path.includes('praktikum')) await page.evaluate(() => window.mp.command('K_ps = 2.0; T_s = 1.0; K_pr = 1.0; T_n = 1.0; T_v = 0.1; T_step = 1.0; w_before = 0.0; w_after = 10.0;'));
      await open(path);
      // trigger: Stoppzeit inf, Trigger Start bei 1 s mit 0,5 s Vorlauf, Trigger Stop 1 s nach der fallenden Flanke bei 3 s
      const m = JSON.parse(text).model, n = path.includes('trigger') ? 351 : Math.round(m.stopTime / m.step) + 1;
      // Vektorsignale: je Element ein Kanal (vektorsignale: y mit drei Elementen und w)
      // Das erste Scope des Modells (window.mp.scope), egal wie es heißt
      const first = m.blocks.find(b => b.type === 'Scope')?.id;
      const channels = path.includes('vektorsignale') ? 4 : m.lines.filter(l => l.to.block === first).length;
      const ok = await page.waitForFunction(([n, inputs]) => { const s = window.mp.scope(); return s.t.length === n && s.s.length === inputs && s.s.flat().every(Number.isFinite); },
        [n, channels], { timeout: 60000 }).then(() => true, () => false);
      const range = await page.evaluate(() => window.mp.scope().s.map(v => `${Math.min(...v).toFixed(2)}…${Math.max(...v).toFixed(2)} → ${v.at(-1).toFixed(3)}`).join(', '));
      check(ok, `${path}: ${range}${ok ? '' : ' ' + await problems()}`);
      // To Workspace: jede Variable des Modells steht nach dem Lauf im Workspace
      const wanted = m.blocks.filter(b => b.type === 'ToWorkspace').map(b => b.params?.Variable ?? 'simout');
      if (wanted.length) {
        const has = await page.waitForFunction(w => { const v = window.mp.output().vars; return w.every(x => v.includes(x)); }, wanted, { timeout: 10000 }).then(() => true, () => false);
        check(has, `${path}: Workspace hat ${wanted.join(', ')}${has ? '' : ' (vorhanden: ' + (await page.evaluate(() => window.mp.output().vars)).join(', ') + ')'}`);
      }
      if (path.includes('vektorsignale')) {
        const v = await page.evaluate(() => ({ names: window.mp.scope().n.join(), vec: document.querySelectorAll('#diagram .line.vec').length,
          widths: [...document.querySelectorAll('#diagram .line .width')].map(t => t.textContent).join() }));
        // Breite 3: Regelfehler, Regler, Mux (zwei Leitungen: Scope und Rückführung) – der Sollwert bleibt skalar
        check(v.names === 'y[1],y[2],y[3],w' && v.vec === 4 && v.widths === '3,3,3,3', `Vektorsignale: Kanäle ${v.names}, ${v.vec} breite Leitungen (${v.widths})`);
      }
      if (path.includes('trigger')) {
        const s = await page.evaluate(() => ({ t0: window.mp.scope().t[0], t1: window.mp.scope().t.at(-1), status: document.querySelector('.shell-status').textContent }));
        check(Math.abs(s.t0 - 0.5) < 1e-9 && Math.abs(s.t1 - 4) < 1e-9 && /Trigger Start bei 1 s, Trigger Stop bei 4 s/.test(s.status), `Trigger: von ${s.t0} bis ${s.t1} s (${s.status.replace(/\s+/g, ' ')})`);
      }
      if (path.includes('schwebekoerper-mega')) {
        // Arduino Mega: Pins wie auf der Platine auf dem Block, im Eigenschaftenfenster mit Port und Timer
        const tag = id => page.evaluate(i => document.querySelector(`#diagram [data-block="${i}"]`)?.textContent.replace(/\s+/g, ' ').trim(), id);
        const [ai, pwm] = [await tag('Höhe'), await tag('Lüfter')];
        await page.click('#diagram [data-block="Lüfter"] .body');
        const sel = await page.waitForFunction(() => { const s = document.querySelector('.ma-props select.ma-pin'); return s && { text: s.selectedOptions[0]?.textContent, groups: [...s.querySelectorAll('optgroup')].map(g => g.label) }; }).then(h => h.jsonValue());
        check(/AI A0/.test(ai) && /PWM D5/.test(pwm) && sel.text === 'D5 · PE3 · Timer 3, 490 Hz' && sel.groups.length === 6 && sel.groups.includes('Timer 0 · Standard 977 Hz, fest (gleiche Frequenz)'),
          `Mega-Pins: Block „${ai}“, „${pwm}“; Auswahl ${sel.text}, ${sel.groups.length} Timer`);
        await page.keyboard.press('Escape');
      }
      if (path.includes('rgb-led')) {
        // Ohne Board zeigt der Block die Farbe am Ende: R, G, B aus den drei Sinus
        const led = await page.evaluate(() => { const c = document.querySelector('#diagram [data-block="LED"] .disp-lamp'); return { fill: c?.style.fill, title: c?.parentElement.querySelector('title')?.textContent }; });
        const [r, g, b] = [0, 2.0944, 4.1888].map(ph => Math.round(127.5 + 127.5 * Math.sin(2 * Math.PI * 0.25 * 60 + ph)));
        check(led.fill === `rgb(${r}, ${g}, ${b})` && led.title === `R ${r}, G ${g}, B ${b}`, `RGB-LED zeigt die Farbe im Block (${led.fill}, ${led.title})`);
      }
    } else if (path.endsWith('.diag.json')) {
      // Fahrzeugvorlagen der OBD-Diagnose: in die App eingebaut (src/can/diag-vehicle.ts), geprüft in e2e-obd
      check(!!JSON.parse(text), `${path} ist gültiges JSON`);
    } else if (path.endsWith('.mpcan.json')) {
      // CAN-Messung: öffnet die CAN-App, CANopen-Knoten finden ihre EDS im Ordner
      const before = (await problems()).length;
      await page.dblclick(`.pe-file[data-file="${path}"] .pe-name`);
      const ok = await page.waitForSelector('can-app .ca-channels', { timeout: 30000 }).then(() => true, () => false);
      await page.waitForTimeout(1000);
      const p = (await problems()).slice(before).replace(/^ \/ /, '');
      check(ok && !p, `${path} öffnet die CAN-App${p ? ': ' + p : ''}`);
    } else if (path.endsWith('.blocks.cs')) {
      await open(path);
      check(await page.evaluate(() => window.mp.compile()), `${path} übersetzt`);
    } else {
      // Auswerteskripte nennen ihr Modell im Kopf, sonst reicht irgendeins
      if (text.includes('CurrentModel()')) await open(text.match(/[\p{L}\w-]+\/[\w-]+\.mpm\.json/u)?.[0] ?? 'modelle/pid-regelkreis.mpm.json');
      await open(path);
      const ok = await page.evaluate(() => window.mp.runScript());
      const figs = await page.$$eval('script-app .sa-fig', e => e.length);
      check(ok && (figs > 0 || !text.includes('Plot(')), `${path} läuft, ${figs} Diagrammfenster${ok ? '' : ': ' + await problems()}`);
    }
    if (process.env.SHOTS) await page.waitForTimeout(300).then(() => page.screenshot({ path: `${process.env.SHOTS}/${path.replaceAll('/', '_')}.png` }));
  }
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
