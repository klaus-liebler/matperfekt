// End-to-End-Test im echten Chromium: .NET-Laufzeit laden, C# mit Roslyn kompilieren, C#-Blöcke simulieren.
// Voraussetzung: npm run build:dotnet && npm run build
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4173, strictPort: true } });
const url = 'http://localhost:4173/';
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
let failed = false;
// Kein Schritt darf ewig hängen: lieber mit klarer Meldung scheitern
const within = (ms, what, p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what}: keine Antwort nach ${ms / 1000} s`)), ms))]);
const consoleLines = [];
page.on('console', m => consoleLines.push(`[${m.type()}] ${m.text()}`));
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };

try {
  await page.goto(url);
  await page.waitForFunction(() => window.mp);

  let t0 = Date.now();
  const ok = await page.evaluate(() => window.mp.compile());
  const firstMs = Date.now() - t0;
  check(ok, `Beispielcode kompiliert (inkl. Laden der .NET-Laufzeit: ${firstMs} ms)`);
  console.log('  Status:', (await page.textContent('.shell-status')).replace(/\s+/g, ' ').trim());

  const palette = await page.$$eval('.ma-item.cs', els => els.map(e => e.textContent));
  check(palette.includes('Sättigung') && palette.includes('PT2'), `C#-Blöcke in der Palette: ${palette.join(', ')}`);

  t0 = Date.now();
  await page.evaluate(() => window.mp.compile());
  console.log(`  Zweite Kompilierung: ${Date.now() - t0} ms`);

  const res = await page.evaluate(() => {
    const { model, editor, run, scope } = window.mp;
    model.blocks = [
      { id: 'Sine1', type: 'Sine', x: 20, y: 40, params: { Amplitude: 1, Frequenz_Hz: 1 } },
      { id: 'Sat2', type: 'cs:Saturation', x: 180, y: 40, params: { Min: -0.5, Max: 0.5 } },
      { id: 'Step3', type: 'Step', x: 20, y: 160, params: { Zeit: 1, Endwert: 1 } },
      { id: 'Pt24', type: 'cs:Pt2', x: 180, y: 160, params: { K: 2, D: 0.7, W0: 6.28 } },
      { id: 'Scope5', type: 'Scope', x: 360, y: 100, params: {} },
    ];
    model.lines = [
      { from: { block: 'Sine1', port: 0 }, to: { block: 'Sat2', port: 0 } },
      { from: { block: 'Sat2', port: 0 }, to: { block: 'Scope5', port: 0 } },
      { from: { block: 'Step3', port: 0 }, to: { block: 'Pt24', port: 0 } },
      { from: { block: 'Pt24', port: 0 }, to: { block: 'Scope5', port: 1 } },
    ];
    editor.render();
    const t0 = performance.now();
    run();
    const ms = performance.now() - t0;
    const s = scope();
    return { ms, status: window.mp.status(), n: s.t.length,
      satMax: Math.max(...s.s[0]), satMin: Math.min(...s.s[0]), pt2End: s.s[1][s.s[1].length - 1], pt2At1: s.s[1][100] };
  });
  console.log(`  Simulation: ${res.status} (gemessen ${res.ms.toFixed(0)} ms)`);
  check(res.n === 1001, `1001 Zeitschritte (${res.n})`);
  check(Math.abs(res.satMax - 0.5) < 1e-9 && Math.abs(res.satMin + 0.5) < 1e-9, `Sättigung begrenzt auf ±0,5 (${res.satMin} … ${res.satMax})`);
  check(Math.abs(res.pt2At1) < 1e-9, `PT2 vor dem Sprung in Ruhe (${res.pt2At1})`);
  check(Math.abs(res.pt2End - 2) < 1e-3, `PT2 läuft gegen K·1 = 2 (${res.pt2End.toFixed(5)})`);

  // Kompilierfehler: Diagnose mit Zeile
  const errOk = await page.evaluate(async () => {
    // Fehlerhaften Code kompilieren und Konsolenausgabe prüfen
    const before = window.mp.log().length;
    window.mp.setSource('[Block("X")] public class X : Block { public override void Output(double t) { int a = "x"; } }');
    const ok = await window.mp.compile();
    return { ok, out: window.mp.log().slice(before).map(e => e.text).join(' / '), status: window.mp.status() };
  });
  check(!errOk.ok && errOk.out.includes('CS0029') && errOk.out.includes('Zeile 1'), `Kompilierfehler wird gemeldet: ${errOk.status} / ${errOk.out.trim()}`);

  // C#-Skript: Beispielskript baut Modelle, simuliert, plottet und öffnet ein Modell im Diagramm
  await page.evaluate(() => { location.hash = '#/script'; });
  await page.waitForSelector('script-app .monaco-editor');
  t0 = Date.now();
  const scriptOk = await within(90000, 'Beispielskript', page.evaluate(() => window.mp.runScript()));
  const scriptMs = Date.now() - t0;
  const out = await page.textContent('.sa-out');
  const figs = await page.$$eval('.sa-fig', e => e.length);
  console.log(`  Skript (${scriptMs} ms):`, out.replace(/\s+/g, ' ').trim().slice(0, 400));
  check(scriptOk, 'Beispielskript läuft fehlerfrei');
  if (!scriptOk) console.log(await page.evaluate(() => window.mp.log().filter(e => e.source === 'Skript').map(e => e.text).join('\n')));
  check(/Kp = 2: Überschwingen -?[0-9.]+ %, y\(15 s\) = [0-9.]+/.test(out), 'Parameterstudie gibt für jedes Kp eine Zeile aus');
  check(figs === 2, `Zwei Diagrammfenster gezeichnet (${figs})`);
  const axesCount = await page.$$eval(".sa-fig canvas", e => e.length);
  check(axesCount === 4, `Vier Subplots (${axesCount})`);
  const shown = await page.evaluate(() => window.mp.model.blocks.map(b => b.type).join(','));
  check(shown === 'Step,Sum,PID,TransferFcn,Scope', `Show() öffnet das Modell im Diagramm (${shown})`);
  await page.evaluate(() => window.mp.undo());
  check(await page.evaluate(() => !window.mp.model.blocks.some(b => b.type === 'TransferFcn')), 'Rückgängig stellt das vorige Modell her');

  const rtErr = await within(60000, 'Skript mit Laufzeitfehler', page.evaluate(() => window.mp.runScript('var m = new Model();\nm.Add("Gibtsnicht");\nSimulate(m);')));
  const rtOut = await page.textContent('.sa-out');
  check(!rtErr && rtOut.includes('Unbekannter Blocktyp') && rtOut.includes('Zeile 3'), `Laufzeitfehler mit Zeile: ${rtOut.replace(/\s+/g, ' ').trim().slice(0, 200)}`);


  // Skript im Web Worker: Seite bleibt bedienbar, Stopp bricht eine Endlosschleife ab
  const pending = page.evaluate(() => window.mp.runScript('Print("los");\nwhile (true) { }'));
  await page.waitForFunction(() => document.querySelector('.sa-out')?.textContent.includes('los'), null, { timeout: 30000 });
  const responsive = await page.evaluate(() => new Promise(r => setTimeout(() => r(true), 50)));
  check(responsive, 'Seite reagiert während der Endlosschleife');
  await page.evaluate(() => window.mp.stopScript());
  const stopped = await within(30000, 'Stopp', pending);
  check(stopped === false && (await page.textContent('.sa-out')).includes('Abgebrochen'), 'Stopp bricht das Skript ab');
  const again = await within(90000, 'Lauf nach Stopp', page.evaluate(() => window.mp.runScript('Print(1 + 1);')));
  check(again && (await page.textContent('.sa-out')).includes('2'), 'Nach dem Abbruch läuft das nächste Skript (neue Laufzeit)');


  // Regelungstechnik (Control System Toolbox) im Browser: Beispielskript „Regelung“
  const control = await page.evaluate(async () => (await window.mp.samples()).control);
  t0 = Date.now();
  const ctrlOk = await within(90000, 'Regelungs-Beispiel', page.evaluate(src => window.mp.runScript(src), control));
  const ctrlMs = Date.now() - t0;
  const ctrlOut = await page.textContent('.sa-out');
  console.log(`  Regelung (${ctrlMs} ms):`, ctrlOut.replace(/\s+/g, ' ').trim().slice(0, 300));
  check(ctrlOk, 'Beispiel Regelung läuft fehlerfrei');
  check(/Gm = 2 \(6\.0206 dB\) bei Wcg = 1 rad\/s/.test(ctrlOut) && /Pm = 21\.38\d°/.test(ctrlOut), 'Margin wie in der MATLAB-Doku (Gm = 2, Pm = 21.4°)');
  const ctrlFigs = await page.$$eval('.sa-fig', e => e.length);
  check(ctrlFigs === 4, `Vier Fenster (${ctrlFigs})`);
  t0 = Date.now();
  await within(60000, 'Zweiter Lauf', page.evaluate(() => window.mp.runScript('var s = Tf("s"); Print(DcGain(Feedback(2 / (s + 1), 1)));')));
  const second = Date.now() - t0;
  check((await page.textContent('.sa-out')).includes('0.66667'), `Weiterer Lauf mit Control-Funktionen (${second} ms)`);

  // Projekt-Explorer: Datei anlegen, ändern, mit Strg+S speichern, lokalen Ordner öffnen
  const dialog = async (value, button) => {
    await page.waitForSelector('dialog[open]');
    if (value !== undefined) await page.fill('dialog[open] input', value);
    await page.click(`dialog[open] button:text-is("${button}")`);
  };
  const tree = () => page.$$eval('.pe-file', e => e.map(x => x.dataset.file));
  await page.evaluate(() => { location.hash = '#/script'; window.mp.editScript('Print(1);'); });
  await page.waitForSelector('project-explorer .pe-tree');
  await page.keyboard.press('Control+s');
  await dialog('Ordner/Test', 'Speichern');
  await page.waitForSelector('.pe-file[data-file="Ordner/Test.cs"]');
  await page.evaluate(() => window.mp.editScript('Print(2);'));
  await page.waitForFunction(() => document.querySelector('.pe-file')?.textContent.includes('*'));
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => !document.querySelector('.pe-file').textContent.includes('*'));
  check(await page.evaluate(() => window.mp.project.read('Ordner/Test.cs')) === 'Print(2);', 'Strg+S speichert das Skript in die Projektdatei');

  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForSelector('model-app:not([hidden])');
  await page.click('.rb-cmd:has-text("Speichern")');
  await dialog('Regler', 'Speichern');
  await page.waitForSelector('.pe-file[data-file="Regler.mpm.json"]');
  const blocksBefore = await page.evaluate(() => window.mp.model.blocks.length);
  await page.focus('.pe-file[data-file="Regler.mpm.json"]');
  await page.keyboard.press('F2');
  await dialog('Regler2.mpm.json', 'Umbenennen');
  await page.waitForSelector('.pe-file[data-file="Regler2.mpm.json"]');
  check((await tree()).join() === 'Ordner/Test.cs,Regler2.mpm.json', `Explorer zeigt die Projektdateien (${await tree()})`);
  await page.dblclick('.pe-file[data-file="Ordner/Test.cs"] .pe-name');
  await page.waitForSelector('script-app:not([hidden])');
  check(true, 'Doppelklick öffnet die Datei in ihrem Arbeitsbereich');

  await page.evaluate(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Lokal', { create: true });
  });
  await page.click('project-explorer button[title="Lokalen Ordner öffnen"]');
  await page.waitForFunction(() => document.querySelector('.pe-root')?.textContent === 'Lokal');
  check((await tree()).length === 0 && await page.evaluate(() => window.mp.source()) === 'Print(2);', 'Ordnerwechsel: offener Inhalt bleibt erhalten');
  await page.keyboard.press('Control+s');
  await dialog('Lokal', 'Speichern');
  await page.waitForSelector('.pe-file[data-file="Lokal.cs"]');
  await page.reload();
  await page.waitForSelector('.pe-file[data-file="Lokal.cs"]');
  check(true, 'Lokaler Ordner ist nach dem Neuladen wieder offen');
  await page.focus('.pe-file[data-file="Lokal.cs"]');
  await page.keyboard.press('Delete');
  await dialog(undefined, 'Löschen');
  await page.waitForFunction(() => !document.querySelector('.pe-file'));
  check(await page.evaluate(() => window.mp.model.blocks.length) === blocksBefore, 'Entf löscht nur die Datei, keinen Block');

  check(errors.length === 0, `Keine Fehler in der Browser-Konsole${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  console.log('Browser-Konsole (letzte 40 Zeilen):\n' + consoleLines.slice(-40).join('\n'));
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
