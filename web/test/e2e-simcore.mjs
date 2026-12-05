// Simulationskern in C# gegen den TypeScript-Simulator, im echten Browser: Jedes Beispielmodell (auch mit eigenen
// C#-Blöcken und Workspace-Variablen) rechnet in beiden Kernen gleich. Dazu der Zeitvergleich.
// Voraussetzung: npm run build:dotnet && npm run build
import { readFileSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const dir = new URL('../../examples/', import.meta.url);
const files = readdirSync(dir, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => /\.(cs|json)$/.test(f)).sort()
  .map(f => [f, readFileSync(new URL(f, dir), 'utf8')]);
const server = await preview({ preview: { port: 4179, strictPort: true } });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1380, height: 820 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));

/** Größte relative Abweichung zwischen den Ergebnissen beider Kerne, oder ein Text, was nicht zusammenpasst */
function compare(a, b) {
  let worst = 0;
  const same = (x, y, what) => {
    if (x.length !== y.length) throw new Error(`${what}: ${x.length} statt ${y.length} Werte`);
    for (let i = 0; i < x.length; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) { if (Number.isFinite(x[i]) !== Number.isFinite(y[i])) throw new Error(`${what}[${i}]: ${x[i]} / ${y[i]}`); continue; }
      worst = Math.max(worst, Math.abs(x[i] - y[i]) / Math.max(1, Math.abs(y[i])));
    }
  };
  same(a.t, b.t, 't');
  for (const k of Object.keys(b.scopes)) b.scopes[k].forEach((y, i) => same(a.scopes[k]?.[i] ?? [], y, `${k}[${i}]`));
  for (const k of Object.keys(b.recorded)) same(a.recorded[k] ?? [], b.recorded[k], k);
  if (JSON.stringify(Object.keys(a.scopes)) !== JSON.stringify(Object.keys(b.scopes))) throw new Error('andere Scopes');
  for (const k of Object.keys(b.probe ?? {})) same(a.probe[k], b.probe[k], `Schritt ${k}`);
  return worst;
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
  await page.evaluate(() => window.mp.command('u0 = 1.0; c1 = 0.5; c2 = 0.25;'));
  const times = [];
  for (const [path] of files.filter(([p]) => p.endsWith('.mpm.json'))) {
    await open(path);
    // Bis die Parameter im Workspace berechnet und die C#-Blöcke übersetzt sind, rechnet der Editor einmal selbst
    await page.waitForFunction(() => window.mp.scope().t.length > 0, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const ts = await window.mp.simulateWith('ts', 5), cs = await window.mp.simulateWith('cs', 5);
      return { ts, cs };
    });
    try {
      const worst = compare(r.cs, r.ts);
      check(worst < 1e-9, `${path}: ${r.ts.t.length} Schritte gleich (größte Abweichung ${worst.toExponential(1)})`);
    } catch (e) { check(false, `${path}: ${e.message}`); }
  }

  // Zeitvergleich: dasselbe Modell mit vielen Schritten, jeweils der beste von drei Läufen
  for (const [path, stop] of [['modelle/pid-regelkreis.mpm.json', 2000], ['modelle/schwebekoerper.mpm.json', 2000], ['modelle/eigener-csharp-block.mpm.json', 200]]) {
    await open(path);
    await page.waitForFunction(() => window.mp.scope().t.length > 0, null, { timeout: 60000 });
    const r = await page.evaluate(async stop => {
      window.mp.model.stopTime = stop;
      const best = async core => { let b; for (let i = 0; i < 3; i++) { const r = await window.mp.simulateWith(core); if (!b || r.ms < b.ms) b = r; } return b; };
      const ts = await best('ts'), cs = await best('cs');
      return { n: ts.t.length, ts: ts.ms, cs: cs.ms, core: cs.coreMs, same: ts.t.length === cs.t.length };
    }, stop);
    times.push(`${path}: ${r.n} Schritte, TypeScript ${r.ts.toFixed(0)} ms, C# ${r.cs.toFixed(0)} ms (davon Rechnen im Worker ${r.core.toFixed(0)} ms)`);
    check(r.same, `Zeitvergleich ${path}`);
  }
  console.log('\nZeitvergleich (bester von drei Läufen):\n' + times.join('\n'));
} catch (e) {
  check(false, 'Ausnahme: ' + e.stack);
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
