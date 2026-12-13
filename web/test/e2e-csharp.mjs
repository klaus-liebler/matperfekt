// End-to-End-Test im echten Chromium: .NET-Laufzeit laden, C# mit Roslyn kompilieren, C#-Blöcke simulieren.
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';
import { readFileSync } from 'node:fs';

const server = await preview({ preview: { port: 4173, strictPort: true } });
const url = 'http://localhost:4173/';
const browser = await launch();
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

// Statt des Ordnerdialogs: ein Ordner im Browser-Speicher. test.prompt: der Browser will erst wieder gefragt werden.
await page.addInitScript(() => {
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Regelung', { create: true });
  FileSystemHandle.prototype.queryPermission = async () => (localStorage.getItem('test.prompt') ? 'prompt' : 'granted');
  FileSystemHandle.prototype.requestPermission = async () => 'granted';
});
const dialog = async (value, button) => {
  await page.waitForSelector('dialog[open]');
  if (value !== undefined) await page.fill('dialog[open] input', value);
  await page.click(`dialog[open] button:text-is("${button}")`);
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
};
const ribbon = () => page.$$eval('.rb-tab', e => e.map(x => x.textContent.trim()).join());
const menu = name => page.click(`.rb-tab:text-is("${name}")`);
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const tabs = () => page.$$eval('.dt > span', e => e.map(x => x.textContent));
const tab = name => page.locator('.dt', { has: page.locator(`span:text-is("${name}")`) });
/** Legt über das Menü Start eine Datei an und wartet auf ihren Tab. */
const create = async (command, name, file) => {
  if (['Regelkreis', 'Simulation', 'Regelung', 'Beispielblöcke'].includes(command)) await page.evaluate(n => void window.mp.example(n), command);   // eingebautes Beispiel
  else { await menu('Start'); await cmd(command).click(); }
  await dialog(name, 'Anlegen');
  await page.waitForFunction(f => document.querySelector('.dt.active > span')?.textContent === f, file);
};

try {
  await page.goto(url);
  await page.waitForFunction(() => window.mp);
  await page.waitForSelector('start-page .sp-main');

  // Ohne Ordner: keine Dokumente, nichts anzulegen
  check((await tabs()).length === 0 && await ribbon() === 'Start,Hardware,Apps,Lernen,Ansicht', `Start ohne Dokumente: Start, Hardware, Apps, Lernen (${await ribbon()})`);
  check(await cmd('Modell').isDisabled() && await cmd('Speichern').isDisabled() && await cmd('Ordner öffnen').isEnabled(), 'Ohne Ordner lässt sich nichts anlegen');
  check(!(await page.isVisible('.rb-switcher')) && !(await page.isVisible('.tb-quick')), 'Kein Umschalter für Arbeitsbereiche');
  await page.click('start-page .sp-main');
  await page.waitForFunction(() => document.querySelector('.pe-root')?.textContent === 'Regelung');
  check((await tabs()).length === 0, 'Ordner geöffnet: noch immer kein Dokument ohne Datei');

  // Die Menüs folgen der geöffneten Datei
  await create('Regelkreis', undefined, 'Regelkreis.mpm.json');
  await page.waitForFunction(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation');
  check(await ribbon() === 'Start,Simulation,Modellieren,Format,Hardware,Apps,Lernen,Ansicht', `Modell offen: ${await ribbon()}`);
  await create('Beispielblöcke', undefined, 'Beispielblöcke.blocks.cs');
  await page.waitForFunction(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'C#');
  check(await ribbon() === 'Start,C#,Hardware,Apps,Lernen,Ansicht', `C#-Blöcke offen: ${await ribbon()}`);

  let t0 = Date.now();
  const ok = await page.evaluate(() => window.mp.compile());
  const firstMs = Date.now() - t0;
  check(ok, `Beispielcode kompiliert (inkl. Laden der .NET-Laufzeit: ${firstMs} ms)`);
  console.log('  Status:', (await page.textContent('.shell-status')).replace(/\s+/g, ' ').trim());

  const palette = await page.$$eval('.ma-item.cs span', els => els.map(e => e.textContent));
  check(palette.includes('Sättigung') && palette.includes('PT2'), `C#-Blöcke in der Palette: ${palette.join(', ')}`);

  t0 = Date.now();
  await page.evaluate(() => window.mp.compile());
  console.log(`  Zweite Kompilierung: ${Date.now() - t0} ms`);

  const res = await page.evaluate(async () => {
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
    await run(); // das Ergebnis kommt aus dem Worker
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
  // Die .NET-Laufzeit im Browser übersetzt die Blöcke auch für das Gerät (DeviceCode.cs)
  const image = await page.evaluate(() => window.mp.device());
  check(typeof image === 'number' && image > 100, `Modell mit C#-Blöcken als Gerätebild: ${image}`);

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
  await create('Simulation', undefined, 'Simulation.cs');
  await page.waitForFunction(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Editor');
  check(await ribbon() === 'Start,Editor,Live und Publizieren,Hardware,Apps,Lernen,Ansicht', `Skript offen: ${await ribbon()}`);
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
  check((await tabs()).includes('Skriptmodell *') && await page.isVisible('script-app'), 'Das Modell bekommt einen Tab, das Skript bleibt vorn');
  await page.evaluate(() => window.mp.undo());
  check(await page.evaluate(() => !window.mp.model.blocks.some(b => b.type === 'TransferFcn')), 'Rückgängig stellt das vorige Modell her');

  // Workspace-Explorer: Variablen nach dem Lauf, Doppelklick zeigt den ganzen Wert
  await page.evaluate(() => window.mp.command('clear'));
  await within(60000, 'Skript mit Variablen', page.evaluate(() => window.mp.runScript('Matrix A = [[1, 2], [3, 4]];\nvar G = 4 / (Tf("s") + 2);\nvar x = 0.0;\nfor (int i = 0; i < 10; i++) x += i;')));
  const vars = await page.$$eval('.ws tbody tr', rows => rows.map(r => [...r.cells].map(c => c.textContent).join('|')));
  check(vars.join(' ; ') === 'A|Matrix|2×2|[1 2; 3 4] ; G|Tf|1|(4) / (s + 2) ; x|double|1|45', `Workspace zeigt die Variablen (${vars.join(' ; ')})`);
  await page.dblclick('.ws tr[data-var="A"]');
  await page.waitForSelector('.ws-detail[open]');
  check(await page.$$eval('.ws-detail td', t => t.map(c => c.textContent).join()) === '1,2,3,4', 'Doppelklick öffnet die Detailansicht');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.ws-detail'));
  const loopMs = await page.evaluate(async () => { const t = performance.now(); await window.mp.runScript('var s = 0.0;\nfor (int i = 0; i < 5000000; i++) s += i;'); return performance.now() - t; });
  console.log(`  Schleife mit 5 Mio. Durchläufen: ${loopMs.toFixed(0)} ms`);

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
  const againOut = (await page.textContent('.sa-out')).replace(/\s+/g, ' ').trim();
  check(again && againOut.includes('2'), `Nach dem Abbruch läuft das nächste Skript (neue Laufzeit): ${again} ${againOut.slice(-200)}`);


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
  // Messlinien in Skript-Diagrammen: in jedem Teilbild, auch bei log. Achse (Bode: nur Min und Max)
  // nur „Messen“ (die Leiste hat auch Zeichnen, Export und Abdocken)
  const tools = page.locator('script-app .sa-fig-tool:text-is("Messen")');
  for (let i = 0; i < await tools.count(); i++) await tools.nth(i).click();
  const tables = await page.$$eval('script-app .sa-fig-measure table', ts => ts.map(t => ({
    head: t.querySelector('thead').textContent.replace(/\s+/g, ' ').trim(),
    filled: [...t.querySelectorAll('tbody td')].slice(1).some(td => td.textContent !== '–') })));
  const lin = tables.find(t => t.head.includes('Effektiv')), log = tables.find(t => t.head.includes('x₂/x₁'));
  check(tables.length >= 4 && lin?.filled && log?.filled && !log.head.includes('Mittel') && /Bereich \S+ … \S+/.test(lin.head),
    `Messen in Skript-Diagrammen: ${tables.length} Tabellen, linear und logarithmisch (${lin?.head} | ${log?.head})`);
  // Linie ziehen: der Wert an der Linie ändert sich
  const firstCanvas = page.locator("script-app .sa-fig canvas").first();
  await firstCanvas.scrollIntoViewIfNeeded();
  const box = await firstCanvas.boundingBox();
  const lineAt = () => page.$eval('script-app .sa-fig-measure table thead tr:nth-child(2) th:nth-child(2)', th => th.textContent);
  const lineBefore = await lineAt();
  // Layout: Knöpfe überdecken nichts im Diagramm; Tabelle nie breiter als ihr Platz, Spalten springen beim Ziehen nicht
  const layout = () => page.evaluate(() => {
    const r = e => e.getBoundingClientRect(), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const tools = [...document.querySelectorAll('script-app .sa-fig-tools')], inside = [...document.querySelectorAll('script-app .sa-fig canvas, script-app .sa-fig h4')];
    const t = document.querySelector('script-app .sa-fig-measure table');
    return { overlap: tools.some(x => inside.some(y => hit(r(x), r(y)))), overflow: [...document.querySelectorAll('script-app .sa-fig-measure')].some(m => m.scrollWidth > m.clientWidth + 1),
      cols: [...t.querySelectorAll('tbody tr:first-child td')].map(td => Math.round(r(td).left)).join() };
  });
  const l0 = await layout();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.15, box.y + box.height / 2, { steps: 3 }); await page.mouse.up();
  check(await lineAt() !== lineBefore, `Messlinie im Skript-Diagramm lässt sich ziehen (${lineBefore} → ${await lineAt()})`);
  const l1 = await layout();
  check(!l0.overlap && !l0.overflow && !l1.overflow && l0.cols === l1.cols && /^t = -?\d\.\d{4}|^t = \d{2}\.\d{3}|^t = \d+\.\d+e/.test(lineBefore), `Messen: Knöpfe über dem Diagramm, Tabelle ohne Überlauf, Spalten fest beim Ziehen, feste Stellen (${JSON.stringify(l0)} ${l1.cols} ${lineBefore})`);
  for (let i = 0; i < await tools.count(); i++) await tools.nth(i).click();
  check(!(await page.$('script-app .sa-fig-measure')), 'Messen aus: Tabellen verschwinden');
  t0 = Date.now();
  await within(60000, 'Zweiter Lauf', page.evaluate(() => window.mp.runScript('var s = Tf("s"); Print(DcGain(Feedback(2 / (s + 1), 1)));')));
  const second = Date.now() - t0;
  check((await page.textContent('.sa-out')).includes('0.66667'), `Weiterer Lauf mit Control-Funktionen (${second} ms)`);

  // Command Window: Befehle und Skripte teilen sich die Variablen
  const type = async text => {
    const n = await page.evaluate(() => document.querySelectorAll('.sa-out > div').length);
    await page.fill('.op-cmd textarea', text);
    await page.press('.op-cmd textarea', 'Enter');
    await page.waitForFunction(n => document.querySelectorAll('.sa-out > div').length > n && document.querySelector('.op-cmd label span').textContent === '>>', n, { timeout: 30000 });
    return page.$$eval('.sa-out > div', (e, n) => e.slice(n + 1).map(x => x.textContent).join('|'), n);
  };
  await page.evaluate(() => window.mp.command('clear'));
  // Matrizen und Vektoren schreibt man wie im Skript, nur ohne Typ
  check(await type('A = [[1, 2], [3, 4]];') === '' && /7\s+10.*15\s+22/s.test(await type('A * A')), 'Befehle: A = [[1, 2], [3, 4]] ist eine Matrix');
  check(await type('v = [1, 2, 3];') === '' && await type('Sum(v)') === 'ans = 6', 'Befehle: v = [1, 2, 3] ist ein Vektor');
  await type('clear A v');
  check(!(await type('who')).includes('A ') && await type('K = 3') === 'K = 3' && await type('K * 2') === 'ans = 6' && await type('K = K + 0.5;') === '', 'Befehle: Ergebnis ohne Semikolon, sonst still; clear entfernt mehrere Variablen');
  await page.evaluate(() => window.mp.runScript('var doppelt = 2 * K;'));
  check(await type('doppelt') === 'doppelt = 7', 'Skript und Command Window teilen sich die Variablen');
  check((await type('gibtsnicht + 1')).includes('gibtsnicht'), 'Fehler im Befehl wird gemeldet');
  await page.press('.op-cmd textarea', 'ArrowUp');
  await page.press('.op-cmd textarea', 'ArrowUp');
  check(await page.inputValue('.op-cmd textarea') === 'doppelt', 'Pfeil nach oben holt frühere Befehle');
  const whos = await type('whos');
  check(whos === 'ans      int|K        double|doppelt  double', `whos listet die Variablen (${whos})`);
  await type('clear K');
  const left = await page.$$eval('.ws tbody tr', r => r.map(x => x.dataset.var).join());
  check(left === 'ans,doppelt', `clear entfernt eine Variable (${left})`);
  await type('Plot(Linspace(0, 1, 5))');
  await type('Title("Aus dem Command Window")');
  check(await page.$$eval('script-app .sa-fig', e => e.length) === 1, 'Plot als Befehl ersetzt die Diagramme');
  await page.press('.op-cmd textarea', 'Control+l');
  check(!(await page.$('.sa-out > div:not(.info)')), 'Strg+L leert die Ausgabe');

  // Abschnitte: nur der mit der Schreibmarke läuft, die Zeilennummern stimmen
  await page.evaluate(() => window.mp.editScript('var a = 1;\nPrint("eins");\n//%% Zwei\nPrint("zwei " + (a + 1));\n//%% Drei\nthrow new Exception("drei");'));
  await page.click('script-app .monaco-editor .view-lines');
  await page.keyboard.press('Control+Home');
  const ran = async (keys, text) => {
    await page.keyboard.press(keys);
    await page.waitForFunction(t => document.querySelector('.sa-out').textContent.includes(t) && document.querySelector('.op-cmd label span').textContent === '>>', text, { timeout: 30000 });
  };
  await ran('Control+Shift+Enter', 'eins');
  check(!(await page.textContent('.sa-out')).includes('zwei'), 'Strg+Umschalt+Enter führt nur den ersten Abschnitt aus');
  await ran('Control+Enter', 'zwei 2');
  check(await page.$$eval('.sec-break', e => e.length) === 2, 'Abschnitt 2 kennt die Variable aus Abschnitt 1, Trennlinien sichtbar');
  await page.keyboard.press('Control+End');
  await ran('Control+Enter', 'Zeile 6: Exception: drei');
  check(true, 'Fehler im Abschnitt nennt die Zeile im Skript');

  // Statusleiste: Position und Code-Analyse
  const analysed = async kind => page.waitForSelector(`.sb-check.${kind}`, { timeout: 30000 });
  await page.evaluate(() => window.mp.editScript('Print(1);\nint x = "a";'));
  await analysed('error');
  await page.keyboard.press('Control+End');
  check((await page.textContent('.shell-status')).includes('Zeile 2, Spalte 13'), 'Statusleiste zeigt die Position, die Analyse den Fehler');

  // IntelliSense im Editor
  await page.evaluate(() => window.mp.editScript('var A = Eye(2);\n'));
  await page.click('script-app .monaco-editor .view-lines');
  await page.keyboard.press('Control+End');
  t0 = Date.now();
  await page.keyboard.type('A.');
  await page.waitForSelector('.suggest-widget.visible .monaco-list-row', { timeout: 30000 });
  console.log(`  Erste Vorschläge nach ${Date.now() - t0} ms`);
  await page.keyboard.type('Row');
  await page.waitForFunction(() => document.querySelector('.suggest-widget.visible .monaco-list-row.focused')?.textContent.includes('Rows'));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/intellisense.png` });
  await page.keyboard.press('Enter');
  check((await page.evaluate(() => window.mp.source())).endsWith('A.Rows'), 'Vorschläge nach dem Punkt, Enter übernimmt');
  await page.keyboard.type(';\nvar x = Linspace(');
  await page.waitForSelector('.parameter-hints-widget.visible', { timeout: 30000 });
  check((await page.textContent('.parameter-hints-widget')).includes('double a, double b, int n'), 'Signatur nach der Klammer');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.mp.editScript('Figure("x");'));
  await page.locator('script-app .view-line span span', { hasText: 'Figure' }).first().hover();
  await page.waitForFunction(() => document.querySelector('.monaco-hover:not(.hidden)')?.textContent.includes('Beginnt ein neues Diagrammfenster'), null, { timeout: 30000 });
  check(true, 'Hover zeigt Signatur und Beschreibung');

  // Command Window: Tab vervollständigt
  await page.click('.op-cmd textarea');
  await page.keyboard.type('Linsp');
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => document.querySelector('.op-cmd textarea').value === 'Linspace', null, { timeout: 30000 });
  await page.keyboard.type('(0, ');
  await page.waitForFunction(() => document.querySelector('.op-help b')?.textContent === 'double b', null, { timeout: 30000 });
  await page.fill('.op-cmd textarea', 'Li');
  await page.keyboard.press('Tab');
  await page.waitForSelector('.op-hints li[aria-selected=true]');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tab.png` });
  await page.keyboard.press('Escape');
  check(!(await page.$('.op-hints')), 'Command Window: Tab vervollständigt, Signatur in Klammern, Liste bei mehreren Treffern');
  await page.fill('.op-cmd textarea', '');

  // Run and Time: Zeit je Zeile
  await page.evaluate(() => window.mp.editScript('var s = 0.0;\nfor (int i = 0; i < 1000; i++)\n    s += i;\nPrint(s);'));
  await analysed('ok');
  await cmd('Run and Time').click();
  await page.waitForSelector('.op-time tbody tr');
  const rows = await page.$$eval('.op-time tbody tr', r => r.map(x => `${x.cells[0].textContent}:${x.cells[1].textContent}`).sort().join());
  check(rows === '1:1,2:1,3:1000,4:1', `Zeitprofil je Zeile (${rows})`);

  // Publish: Bericht als HTML im Projekt
  await page.evaluate(() => window.mp.editScript('var n = 5; // Punkte\nPlot(Linspace(0, 1, n));\n//%% Ergebnis\nPrint("fertig");'));
  await menu('Live und Publizieren');
  await cmd('Publish').click();
  await page.waitForFunction(() => document.querySelector('.sa-out')?.textContent.includes('Bericht gespeichert: html/Simulation.html') || document.querySelector('dialog[open]'), null, { timeout: 30000 });
  const html = await page.evaluate(() => window.mp.project.read('html/Simulation.html'));
  check(html.includes('<h2>Ergebnis</h2>') && html.includes('>fertig</pre>') && html.includes('<svg'), 'Publish speichert Code, Ausgabe und Diagramm (SVG) als HTML');
  // Code wie im Editor eingefärbt (helles Thema, Inline-Stil), ohne Dateien von außen
  const uncolored = ['#0000ff">var<', '#098658">5<', '#008000">// Punkte<', '#a31515">&#34;fertig&#34;<'].filter(c => !html.includes(`<span style="color:${c}`));
  check(!uncolored.length && !/<link|<script|(src|href)=["']?https?:/i.test(html), `Bericht: Code eingefärbt (Schlüsselwort, Zahl, Kommentar, Text), eigenständig${uncolored.length ? ' – fehlt: ' + uncolored.join(', ') : ''}`);
  // Der Bericht steht sofort im Dateibaum (Ordner html/), Doppelklick zeigt ihn in einem neuen Tab
  await page.waitForSelector('.pe-file[data-file="html/Simulation.html"]', { timeout: 5000 }).catch(() => {});
  const listed = await page.$('.pe-file[data-file="html/Simulation.html"]');
  let reportH2 = '';
  if (listed) {
    const [preview] = await Promise.all([page.context().waitForEvent('page'), page.dblclick('.pe-file[data-file="html/Simulation.html"] .pe-name')]);
    await preview.waitForFunction(() => document.querySelector('h2'), null, { timeout: 10000 }).catch(() => {});
    reportH2 = await preview.evaluate(() => document.querySelector('h2')?.textContent ?? '');
    await preview.close();
  }
  check(!!listed && reportH2 === 'Ergebnis', `Bericht html/Simulation.html steht nach Publish im Dateibaum, Doppelklick zeigt ihn im neuen Tab (Überschrift „${reportH2}“)`);
  // Von außen angelegte Dateien anderer Art (Bild im Unterordner, CSV): „Aktualisieren“ liest den ganzen Baum neu
  await page.evaluate(async () => {
    const d = await window.showDirectoryPicker(), sub = await d.getDirectoryHandle('bilder', { create: true });
    for (const [dir, name, text] of [[sub, 'kurve.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'], [d, 'werte.csv', '1;2']]) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close();
    }
  });
  await page.click('.pe-tools button[title="Aktualisieren"]');
  const others = await page.waitForFunction(() => ['bilder/kurve.svg', 'werte.csv'].every(f => document.querySelector(`.pe-file[data-file="${f}"]`)), null, { timeout: 5000 }).then(() => true, () => false);
  check(others, 'Aktualisieren zeigt auch Bilder im Unterordner und CSV-Dateien');

  // Workspace-Datei: „Speichern…“ über der Variablentabelle führt Save(...) aus, Doppelklick auf .mpws oder .mat zeigt
  // den Inhalt, fragt vor dem Ersetzen und führt Load(...) aus. .mat-Dateien selbst erzeugt (tests/matlab-vergleich/mat_fixtures.m)
  const idle = text => page.waitForFunction(t => document.querySelector('.sa-out').textContent.includes(t) && document.querySelector('.op-cmd label span').textContent === '>>', text, { timeout: 30000 });
  await page.evaluate(() => window.mp.command('clear'));
  await type('u = 4; w = [1, 2, 3];');
  await page.click('.ws-save');
  await dialog('versuch', 'Speichern');
  await idle('Save("versuch.mpws")');
  const saved = JSON.parse(await page.evaluate(() => window.mp.project.read('versuch.mpws')));
  const savedListed = await page.waitForSelector('.pe-file[data-file="versuch.mpws"]', { timeout: 5000 }).then(() => true, () => false);
  check(saved.format === 'MatPerfekt-Workspace' && saved.vars.map(v => v.name).join() === 'u,w' && savedListed, `„Speichern…“ schreibt versuch.mpws mit u und w (${saved.vars.map(v => v.name)})`);
  await type('u = 5;');
  await page.dblclick('.pe-file[data-file="versuch.mpws"] .pe-name');
  await page.waitForSelector('dialog[open]');
  const wsShown = await page.textContent('dialog[open]');
  check(wsShown.includes('w: Matrix, 1×3 = [1 2 3]') && wsShown.includes('wird ersetzt: u, w'), `Doppelklick zeigt Inhalt und gleichnamige Variablen (${wsShown.replace(/\s+/g, ' ').slice(0, 160)})`);
  await page.click('dialog[open] button:text-is("Alle laden und ersetzen")');
  await idle('Load("versuch.mpws")');
  check(await type('u') === 'u = 4', 'Laden ersetzt u durch den gespeicherten Wert');
  const mats = Object.fromEntries(['objekt-v7.mat', 'hdf5-v73.mat'].map(f => [f, readFileSync(new URL(`./fixtures/mat/${f}`, import.meta.url)).toString('base64')]));
  await page.evaluate(async mats => {
    const d = await window.showDirectoryPicker();
    for (const [name, b64] of Object.entries(mats)) {
      const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); await w.close();
    }
  }, mats);
  await page.click('.pe-tools button[title="Aktualisieren"]');
  await page.waitForSelector('.pe-file[data-file="objekt-v7.mat"]', { timeout: 5000 });
  await page.dblclick('.pe-file[data-file="objekt-v7.mat"] .pe-name');
  await page.waitForSelector('dialog[open]');
  const matShown = await page.textContent('dialog[open]');
  check(matShown.includes('u2: double[], 1×100') && matShown.includes('Nicht ladbar: dat'), `.mat: Vorschau mit u2, y2 und Hinweis auf das iddata-Objekt (${matShown.replace(/\s+/g, ' ').slice(0, 200)})`);
  await page.click('dialog[open] button:text-is("Laden")');
  await idle('Load("objekt-v7.mat")');
  check(await type('u2.Length') === 'ans = 100', 'Doppelklick lädt u2 aus der .mat-Datei');
  await page.evaluate(() => window.mp.command('clear'));
  await within(60000, 'Load im Skript', page.evaluate(() => window.mp.runScript('Load("objekt-v7.mat", "y2");\nPrint($"y2: {y2.Length} Werte");')));
  check((await page.textContent('.sa-out')).includes('y2: 100 Werte'), 'Load("….mat", "y2") im Skript: y2 gleich danach nutzbar');
  const v73 = await type('load hdf5-v73.mat');
  check(v73.includes('v7.3 (HDF5)'), `v7.3 wird mit Meldung abgelehnt (${v73})`);

  // Favoriten: Befehl als Schaltfläche
  await menu('Start');
  await cmd('Favorit anlegen').click();
  await page.waitForSelector('dialog[open]');
  await page.fill('dialog[open] input', 'Print(40 + 2)');
  await page.click('dialog[open] button:text-is("Weiter")');
  await page.waitForSelector('dialog[open] button:text-is("Anlegen")');
  await dialog('Antwort', 'Anlegen');
  await cmd('Antwort').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.sa-out > div')].some(e => e.textContent === '42'), null, { timeout: 30000 });
  check(true, 'Favorit führt seinen Befehl aus');
  check(await page.isVisible('.dt-new') && (await page.getAttribute('.dt.active', 'title')) === 'Skript: Regelung/Simulation.cs', 'Plus-Schaltfläche und Dateipfad an den Tabs');
  await menu('Editor');

  // F5 führt das Skript aus, Strg+S speichert es
  const tree = () => page.$$eval('.pe-file', e => e.map(x => x.dataset.file));
  await page.evaluate(() => window.mp.editScript('Print("per F5");'));
  await page.click('script-app .monaco-editor .view-lines');
  await page.keyboard.press('F5');
  await page.waitForFunction(() => document.querySelector('.sa-out')?.textContent.includes('per F5'), null, { timeout: 30000 });
  check(true, 'F5 führt das sichtbare Skript aus');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.querySelector('.dt.active > span').textContent === 'Simulation.cs');
  check(await page.evaluate(() => window.mp.project.read('Simulation.cs')) === 'Print("per F5");', 'Strg+S speichert das Skript in die Projektdatei');

  // Meldungen und Gerät
  await page.click('.op-bar [data-tab=log]');
  check((await page.textContent('.log-table')).includes('CS0029'), 'Meldungen stehen im Panel unten');
  await page.click('.op-bar [data-tab=log]');
  check(!(await page.$('.log-table')), 'Das Panel lässt sich einklappen');
  await page.evaluate(() => { navigator.usb.requestDevice = async () => { throw new DOMException('kein Gerät', 'NotFoundError'); }; });
  await menu('Hardware');
  check(await cmd('Verbinden').count() === 0 && await cmd('USB CDC verbinden').isVisible(), 'Hardware ohne Modell: WebUSB oder USB CDC verbinden');
  await cmd('WebUSB verbinden').click();
  await page.waitForFunction(() => window.mp.log().some(e => e.text.includes('nativen USB-Buchse')));
  check(!(await tabs()).includes('Gerät'), 'WebUSB verbinden öffnet keinen Tab; ohne Gerät kommt der Hinweis auf die native USB-Buchse');
  await cmd('Gerätemonitor').click();
  await page.waitForSelector('monitor-app:not([hidden])');
  await page.waitForFunction(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Hardware');
  check(await ribbon() === 'Start,Hardware,Apps,Lernen,Ansicht' && (await tabs()).includes('Gerät') && await cmd('CANable (candleLight)').isVisible() && await cmd('Gerätemonitor').isVisible(), 'Monitor & Tune ist ein eigener Tab; Hardware zeigt dazu die Gruppe CAN');
  await tab('Gerät').locator('button').click();
  check(!(await tabs()).includes('Gerät'), 'Gerät-Tab geschlossen');

  // Projekt-Explorer: umbenennen, öffnen, löschen
  await page.focus('.pe-file[data-file="Regelkreis.mpm.json"]');
  await page.keyboard.press('F2');
  await dialog('Ordner/Kreis.mpm.json', 'Umbenennen');
  await page.waitForSelector('.pe-file[data-file="Ordner/Kreis.mpm.json"]');
  await page.dblclick('.pe-file[data-file="Ordner/Kreis.mpm.json"] .pe-name');
  await page.waitForSelector('model-app:not([hidden])');
  check((await tabs()).some(n => n.startsWith('Kreis.mpm.json')), 'Doppelklick öffnet die umbenannte Datei');
  // Ordner wie im Explorer: Symbol geschlossen/offen statt Dreieck, Klick auf den Namen klappt um
  const folderIcon = () => page.$eval('.pe-tree summary', s => [getComputedStyle(s, '::before').backgroundImage, getComputedStyle(s).listStyleType, s.parentElement.open]);
  const [openIcon, marker, isOpen] = await folderIcon();
  await page.click('.pe-tree summary');
  const [closedIcon, , isClosed] = await folderIcon();
  check(isOpen && !isClosed && marker === 'none' && openIcon.includes('svg') && closedIcon.includes('svg') && openIcon !== closedIcon, 'Ordnersymbol offen/geschlossen statt Dreieck');
  await page.click('.pe-tree summary');
  const libIcon = await page.$eval('.ma-palette summary', s => getComputedStyle(s, '::before').backgroundImage);
  check(libIcon.includes('svg'), 'Kategorien der Bibliothek mit Ordnersymbol');
  await page.dblclick('.pe-tree summary:text-is("Ordner")');
  await page.waitForFunction(() => document.querySelector('.pe-root').textContent === 'Regelung›Ordner');
  check((await tree()).join() === 'Ordner/Kreis.mpm.json', 'Pfadleiste: Doppelklick auf einen Ordner zeigt nur dessen Dateien');
  await page.click('.pe-root button');
  await page.waitForSelector('.pe-file[data-file="Simulation.cs"]');
  const blocksBefore = await page.evaluate(() => window.mp.model.blocks.length);
  await page.focus('.pe-file[data-file="Beispielblöcke.blocks.cs"]');
  await page.keyboard.press('Delete');
  await dialog(undefined, 'Löschen');
  await page.waitForFunction(() => !document.querySelector('.pe-file[data-file="Beispielblöcke.blocks.cs"]'));
  check(blocksBefore > 0 && await page.evaluate(() => window.mp.model.blocks.length) === blocksBefore, 'Entf löscht nur die Datei, keinen Block');

  // Tabs: je eigener Inhalt und Rückgängig-Verlauf; ungespeicherte überstehen das Neuladen
  const ids = () => page.evaluate(() => window.mp.model.blocks.map(b => b.type).join());
  const add = type => page.evaluate(t => window.mp.editor.addBlock(t, 50, 50), type);
  await create('Modell', 'A', 'A.mpm.json');
  await add('Gain');
  await create('Modell', 'B', 'B.mpm.json');
  await add('Step'); await add('Scope');
  await page.waitForFunction(() => document.querySelector('.dt.active > span').textContent === 'B.mpm.json *');
  await tab('A.mpm.json *').click();
  const inFirst = await ids();
  await page.evaluate(() => window.mp.undo());
  await page.waitForFunction(() => document.querySelector('.dt.active > span').textContent === 'A.mpm.json');
  const undone = await ids();
  await page.evaluate(() => window.mp.redo());
  await tab('B.mpm.json *').click();
  check(inFirst === 'Gain' && undone === '' && await ids() === 'Step,Scope', 'Jeder Tab hat seinen eigenen Inhalt und Rückgängig-Verlauf');
  const before = (await tabs()).join();
  await page.reload();
  await page.waitForSelector('.dt.active');
  await page.waitForFunction(() => window.mp.model.blocks.length === 2);
  check((await tabs()).join() === before && await page.textContent('.dt.active > span') === 'B.mpm.json *', `Nach dem Neuladen sind Ordner und Tabs wieder da (${await tabs()})`);

  await page.evaluate(() => localStorage.setItem('test.prompt', '1'));
  await page.reload();
  await page.waitForSelector('start-page .sp-recent');
  check((await tabs()).length === 0 && (await page.textContent('start-page .sp-recent')).includes('Regelung'), 'Ohne Freigabe: kein Tab, aber „wieder öffnen“');
  await page.click('start-page .sp-recent');
  await page.waitForSelector('.dt.active');
  check((await tabs()).join() === before, 'Wieder geöffnet: alle Tabs zurück');

  await tab('B.mpm.json *').locator('button').click();
  await dialog(undefined, 'Abbrechen');
  check((await tabs()).includes('B.mpm.json *'), 'Schließen fragt nach, Abbrechen behält den Tab');
  await tab('B.mpm.json *').locator('button').click();
  await dialog(undefined, 'Verwerfen');
  await page.waitForFunction(() => ![...document.querySelectorAll('.dt > span')].some(e => e.textContent.startsWith('B.')));

  await menu('Start');
  await cmd('Ordner schließen').click();
  await dialog(undefined, 'Abbrechen');
  check((await tabs()).includes('A.mpm.json *'), 'Ordner schließen fragt bei ungespeicherten Tabs');
  await cmd('Ordner schließen').click();
  await dialog(undefined, 'Verwerfen');
  await page.waitForSelector('start-page:not([hidden]) .sp-main');
  check((await tabs()).length === 0 && await ribbon() === 'Start,Hardware,Apps,Lernen,Ansicht', 'Ordner geschlossen: keine Tabs, Start, Hardware, Apps, Lernen');
  await page.click('start-page .sp-recent');
  await page.waitForSelector('.pe-tree');
  await page.dblclick('.pe-file[data-file="A.mpm.json"] .pe-name');
  await tab('A.mpm.json').locator('button').click();
  await page.waitForSelector('start-page:not([hidden])');
  check((await tabs()).length === 0 && (await tree()).includes('A.mpm.json'), 'Letzter Tab geschlossen: es entsteht kein „Unbenannt“');

  check(errors.length === 0, `Keine Fehler in der Browser-Konsole${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  console.log('Browser-Konsole (letzte 40 Zeilen):\n' + consoleLines.slice(-40).join('\n'));
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
