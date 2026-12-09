// Simulationskern in C# im echten Browser: Jedes Beispielmodell (auch mit eigenen C#-Blöcken und Workspace-Variablen)
// rechnet im Worker durch, mit endlichen Werten und der richtigen Zahl Schritte. Dazu Rechenzeiten und die Frage, ob die
// Oberfläche während einer langen Rechnung flüssig bleibt. (Die Gleichheit mit dem früheren TypeScript-Simulator prüft
// dotnet/MatPerfekt.Tests/SimulationParityTests.cs gegen eingefrorene Läufe.)
// Voraussetzung: npm run build:dotnet && npm run build
import { readFileSync, readdirSync } from 'node:fs';
import { launch } from './browser.mjs';
import { preview } from 'vite';

const dir = new URL('../../examples/', import.meta.url);
const files = readdirSync(dir, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => /\.(cs|json)$/.test(f)).sort()
  .map(f => [f, readFileSync(new URL(f, dir), 'utf8')]);
const server = await preview({ preview: { port: 4179, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1380, height: 820 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));

/** Ergebnis plausibel? Liefert einen Text, was nicht stimmt, oder nichts */
function plausible(r, steps) {
  // Stoppzeit inf: Trigger Stop beendet den Lauf (Beispiel trigger: bei 4 s)
  if (steps === Infinity ? !(r.t.length > 1) : r.t.length !== steps + 1) return `${r.t.length} statt ${steps + 1} Schritte`;
  const all = [r.t, ...Object.values(r.scopes).flat(), ...Object.values(r.recorded)];
  if (all.some(y => y.length !== r.t.length)) return 'Signale verschieden lang';
  if (!Object.keys(r.scopes).length && !Object.keys(r.recorded).length) return 'kein Signal';
  const bad = all.findIndex(y => y.some(v => !Number.isFinite(v)));
  return bad >= 0 ? `nicht endliche Werte in Signal ${bad}` : undefined;
}

try {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('examples', { create: true });
  });
  await page.goto('http://localhost:4179/');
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
  }, files);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-file');
  const open = async path => {
    await page.dblclick(`.pe-file[data-file="${path}"] .pe-name`);
    await page.waitForFunction(f => document.querySelector('.dt.active > span')?.textContent === f, path.split('/').pop());
  };
  // Workspace-Variablen der Beispiele tank und praktikum-pid-pt1 (sonst aus ihren Skripten)
  await page.evaluate(() => window.mp.command('u0 = 1.0; c1 = 0.5; c2 = 0.25; K_ps = 2.0; T_s = 1.0; K_pr = 1.0; T_n = 1.0; T_v = 0.1; T_step = 1.0; w_before = 0.0; w_after = 10.0;'));
  const times = [];
  for (const [path] of files.filter(([p]) => p.endsWith('.mpm.json'))) {
    await open(path);
    // Bis die Parameter im Workspace berechnet und die C#-Blöcke übersetzt sind, rechnet der Editor einmal selbst
    await page.waitForFunction(() => window.mp.scope().t.length > 0, null, { timeout: 60000 });
    const r = await page.evaluate(async () => ({ steps: Math.round(window.mp.model.stopTime / window.mp.model.step), ...await window.mp.simulate(5) }));
    const problem = plausible(r, r.steps);
    check(!problem && Object.keys(r.probe ?? {}).length > 0, `${path}: ${r.t.length} Schritte in ${r.coreMs.toFixed(0)} ms${problem ? ` – ${problem}` : ''}`);
  }

  // Rechenzeiten: dasselbe Modell mit vielen Schritten, jeweils der beste von drei Läufen. Währenddessen zählt die Seite
  // ihre Bilder: Rechnet der Kern im Worker, bleibt die längste Pause zwischen zwei Bildern kurz.
  for (const [path, stop] of [['modelle/pid-regelkreis.mpm.json', 2000], ['schwebekörper/schwebekoerper.mpm.json', 2000], ['modelle/eigener-csharp-block.mpm.json', 200]]) {
    await open(path);
    await page.waitForFunction(() => window.mp.scope().t.length > 0, null, { timeout: 60000 });
    const r = await page.evaluate(async stop => {
      window.mp.model.stopTime = stop;
      let gap = 0, last = performance.now(), on = true;
      const frame = () => { const now = performance.now(); gap = Math.max(gap, now - last); last = now; if (on) requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      let b;
      for (let i = 0; i < 3; i++) { const r = await window.mp.simulate(); if (!b || r.ms < b.ms) b = r; }
      on = false;
      return { n: b.t.length, ms: b.ms, core: b.coreMs, gap };
    }, stop);
    times.push(`${path}: ${r.n} Schritte, ${r.ms.toFixed(0)} ms (davon Rechnen im Worker ${r.core.toFixed(0)} ms), längste Bildpause ${r.gap.toFixed(0)} ms`);
    check(r.n > 1 && r.gap < 250, `Rechenzeit ${path}`);
  }
  console.log('\nRechenzeiten (bester von drei Läufen):\n' + times.join('\n'));
} catch (e) {
  check(false, 'Ausnahme: ' + e.stack);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
