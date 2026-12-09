// Modell in Echtzeit mit einem nachgebildeten USB-Gerät (docs/protocol.md).
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';

/** Mitgelieferte Fassung der ESP32-S3-Firmware: Das nachgebildete Gerät meldet sie, sonst verlangt die App ein Update */
const shipped = (() => { const d = 'public/firmware/esp32s3'; return JSON.parse(readFileSync(`${d}/${readdirSync(d)[0]}/manifest.json`, 'utf8')).firmware; })();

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
const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 20000 });
/** Bedingung wird bald wahr (mit dem C#-Kern kommen Ergebnisse aus dem Worker) */
const soon = (f, arg) => page.waitForFunction(f, arg, { timeout: 10000 }).then(() => true, () => false);
const status = () => page.textContent('.shell-status');

/** Pin 1 misst ein PT1-Glied, das an der PWM von Pin 2 hängt. */
function fakeUsb() {
  const dev = window.fake = { out: 0, writes: 0, y: 0, pins: [], gone: false };
  const queue = [];
  let wake, timer, tick = 0;
  const send = (type, bytes) => { queue.push(new Uint8Array([0xa5, type, bytes.length & 255, bytes.length >> 8, ...bytes])); wake?.(); };
  const u16 = v => [v & 255, v >> 8], u32 = v => [...new Uint8Array(new Uint32Array([v]).buffer)];
  const f32 = v => [...new Uint8Array(new Float32Array([v]).buffer)];
  const str = s => [s.length, ...new TextEncoder().encode(s)];
  const values = t => send(0x88, [...u32(t), 1, ...u16(Math.round(dev.y))]);
  const alternate = { interfaceClass: 0xff, endpoints: [{ direction: 'in', endpointNumber: 1 }, { direction: 'out', endpointNumber: 1 }] };
  const usb = {
    vendorId: 0x303a, productId: 0x8150, configuration: { interfaces: [{ interfaceNumber: 0, alternates: [alternate] }] },
    open: async () => {}, claimInterface: async () => {}, releaseInterface: async () => {}, close: async () => { dev.gone = true; dev.gen = (dev.gen ?? 0) + 1; wake?.(); },
    async transferIn() {
      const gen = dev.gen; // ein Leser der vorigen Verbindung darf keine Antworten der neuen abholen
      while (!queue.length && !dev.gone) await new Promise(r => (wake = r));
      if (dev.lag) await new Promise(r => setTimeout(r, dev.lag)); // langsames Gerät: Antworten kommen spät
      if (dev.gone || gen !== dev.gen || !queue.length) throw new Error('getrennt');
      return { data: new DataView(queue.shift().buffer) };
    },
    async transferOut(_, f) {
      const v = new DataView(f.buffer);
      const m = dev.model;
      if (f[1] === 1) send(0x81, [dev.version ?? 3, ...u32(m ? 100 : 1000), m ? 1 : 0, m ? 1 : 0, ...str('Testgeraet'), ...str(dev.firmware ?? window.shippedFirmware)]);
      if (f[1] === 2) {
        send(0x82, m ? [1, 0, ...str('y')] : [0]);
        send(0x83, m ? [1, 0, ...f32(m.value), ...f32(0), ...f32(10), ...str('Regler')] : [0]);
      }
      // Modell: ein Signal, das immer den Wert des ersten Parameters hat
      if (f[1] === 5 && m) { m.value = v.getFloat32(5, true); send(0x86, [f[4], ...f32(m.value)]); }
      if (f[1] === 10) {
        clearInterval(m?.timer);
        dev.model = undefined;
        if (v.getUint32(4, true)) { dev.image = f.slice(12); dev.model = { value: 1, tick: 0, seq: 0 }; }
        send(0x8a, [0, ...u32(0), ...u32(0), 0]);
      }
      if (f[1] === 11 && m) {
        dev.alive = (dev.alive ?? 0) + 1;
        if (m.timer) return;
        const state = () => send(0x8a, [1, ...u32(m.tick), ...u32(42), 0]);
        state();
        m.timer = setInterval(() => {
          if (dev.trouble) { clearInterval(m.timer); send(0x8a, [0, ...u32(m.tick), ...u32(42), ...str(dev.trouble)]); return; }
          send(0x85, [...u16(m.seq++), ...u32(m.tick), 1, 2, ...f32(m.value), ...f32(m.value)]);
          m.tick += 2;
          if (m.tick % 20 === 0) state();
        }, 20);
      }
      // ein Timer, Pins 1 bis 3 können alles
      if (f[1] === 6) send(0x87, [1, 8, ...u32(20), ...u32(19531), 3, 1, 15, 255, 2, 15, 255, 3, 15, 255]);
      if (f[1] === 7) {
        clearInterval(timer);
        dev.out = 0;
        dev.pins = Array.from({ length: f[8] }, (_, i) => [f[9 + 6 * i], f[10 + 6 * i], f[11 + 6 * i] | f[12 + 6 * i] << 8]);
        if (!f[8]) return;
        values(0);
        timer = setInterval(() => { dev.y += 0.1 * (dev.out - dev.y); values(tick += 10); }, 10);
      }
      // Aufzeichnen: Sägezahn mit 100 Werten je Periode
      const capture = (total, value) => { for (let o = 0; o < total; o += 240) send(0x89, [...u32(total), ...u32(o), ...Array.from({ length: Math.min(240, total - o) }, (_, i) => u16(value(o + i))).flat()]); };
      if (f[1] === 9 && f[12]) {
        const rate = v.getUint32(4, true), samples = v.getUint32(8, true) * f[12];
        dev.rate = rate;
        // Ringpuffer (Schalter nach den Pins): erst mit CAPTURE_END, dann die neuesten Werte, einer weniger als Platz
        if ((f[2] | f[3] << 8) === 10 + f[12] && f[13 + f[12]] & 1) dev.ring = samples - f[12];
        else capture(samples, i => i % 100);
      }
      if (f[1] === 12 && dev.ring) { capture(dev.ring, i => (i + 37) % 100); dev.ring = 0; }
      if (f[1] === 8) { dev.out = f[5] | f[6] << 8; dev.writes++; }
    },
  };
  Object.defineProperty(navigator, 'usb', { value: { requestDevice: async () => { dev.requests = (dev.requests ?? 0) + 1; if (dev.cancel) throw new DOMException('Keine Auswahl', 'NotFoundError'); dev.gone = false; queue.length = 0; return usb; }, getDevices: async () => [], addEventListener() {} } });
}

try {
  await page.addInitScript(f => { window.shippedFirmware = f; }, shipped);
  await page.addInitScript(fakeUsb);
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Hardware', { create: true }); });
  await page.goto('http://localhost:4177/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');
  await cmd('Modell').click();
  await page.fill('dialog[open] input', 'Regler');
  await page.click('dialog[open] button:text-is("Anlegen")');
  await until(() => document.querySelector('.rb-tab-active')?.textContent.trim() === 'Simulation');

  // Regler im Browser, Strecke im Gerät: Sollwert 3000 → PI → PWM an Pin 2, Istwert an Pin 1
  await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model;
    for (const [t, x, y] of [['Constant', 40, 40], ['AnalogIn', 40, 140], ['Sum', 200, 40], ['PID', 300, 40], ['PwmOut', 440, 40], ['Scope', 440, 140]]) e.addBlock(t, x, y);
    const id = t => m.blocks.find(b => b.type === t).id, set = (t, p) => Object.assign(m.blocks.find(b => b.type === t).params, p);
    set('Constant', { Wert: 3000 }); set('AnalogIn', { Pin: 1 }); set('PwmOut', { Pin: 2, Frequenz: 500 }); set('Sum', { Vorzeichen2: -1 }); set('PID', { Kp: 0.5, Ki: 2, Kd: 0 });
    m.stopTime = 60; m.step = 0.01;
    for (const [a, b, port] of [['Constant', 'Sum', 0], ['AnalogIn', 'Sum', 1], ['Sum', 'PID', 0], ['PID', 'PwmOut', 0], ['AnalogIn', 'Scope', 0]]) m.lines.push({ from: { block: id(a), port: 0 }, to: { block: id(b), port } });
    e.fit();
  });
  // Wertebereich im Eigenschaftenfenster
  await page.evaluate(() => window.mp.editor.select({ kind: 'block', id: window.mp.model.blocks.find(b => b.type === 'PwmOut').id }));
  await page.waitForSelector('.ma-range');
  check((await page.textContent('.ma-range')).includes('0 … 4095'), `PWM-Ausgang nennt den Wertebereich (${await page.textContent('.ma-range')})`);
  await page.evaluate(() => window.mp.editor.select(null));
  // Echtzeit mit Hardware-Blöcken ohne Verbindung: Geräteauswahl; abgebrochen läuft das Modell mit dem Testwert
  await page.evaluate(() => { window.fake.cancel = true; });
  await cmd('Echtzeit').click();
  await until(() => /Echtzeit: t = .*ohne Gerät/.test(document.querySelector('.shell-status').textContent));
  check(await page.evaluate(() => window.fake.writes === 0 && window.fake.requests === 1), 'Echtzeit ohne Gerät: erst die Geräteauswahl, abgebrochen läuft das Modell mit dem Testwert');
  await page.evaluate(() => { window.fake.cancel = false; });
  await cmd('Stopp').click();

  const tab = name => page.locator('.doc-tab, .dt-tab, [role=tab]', { hasText: name }).first();
  check(!(await page.isVisible('.tb')) && (await page.locator('.rb').boundingBox()).y === 0, 'Keine Titelzeile');
  const front = await page.evaluate(() => document.querySelector('.dt.active > span')?.textContent);
  await page.click('.shell-status .sb-ws');
  await until(() => getComputedStyle(document.querySelector('.sb-ws'), '::after').content.includes('Testgeraet'));
  check(await page.evaluate(f => document.querySelector('.dt.active > span')?.textContent === f && !document.querySelector('.dt[title="Monitor & Tune"]'), front),
    'Statusleiste: Klick auf die Verbindung verbindet nur (kein Tab „Gerät“, das Modell bleibt vorn), danach steht dort der Gerätename');
  check(await page.evaluate(() => !window.fake.writes && !window.fake.pins.length), 'Verbinden stellt nichts am Gerät');
  // IO-Monitor im Tab „Gerät“: Pins ohne Modell beobachten und schalten (Pin 1 misst das PT1-Glied an der PWM von Pin 2)
  await page.click('.shell-status .sb-ws');
  await page.waitForSelector('.mon-params .watch-pick');
  check(!/Nicht verbunden/.test(await page.textContent('.mon-params')) && /Pins \(3\)/.test(await page.textContent('.mon-params')), 'Gerät ohne Modell: IO-Monitor und Pinliste statt „Nicht verbunden“');
  for (const [pin, mode] of [['1', 'ai'], ['2', 'pwm']]) {
    await page.selectOption('.watch-pin', pin);
    await page.selectOption('.watch-mode', mode);
    await page.click('.watch-add');
  }
  await page.click('.watch-run');
  await until(() => JSON.stringify(window.fake.pins) === '[[1,3,0],[2,4,1000]]');
  await page.locator('.watch-row[data-pin="2"] input[type=range]').fill('2000');
  await until(() => Math.abs(window.fake.y - 2000) < 30);
  await until(() => /^19\d\d|^20\d\d/.test(document.querySelector('.watch-row[data-pin="1"] .watch-value')?.textContent ?? ''));
  check(await page.evaluate(() => window.fake.writes > 0), `IO-Monitor: PWM-Schieber stellt Pin 2, Pin 1 zeigt den Messwert (${await page.textContent('.watch-row[data-pin="1"] .watch-value')})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/io-monitor.png` });
  await page.click('.watch-run');
  await until(() => window.fake.pins.length === 0);
  check(true, 'IO-Monitor: Stopp gibt die Pins frei');

  await tab('Regler').click();
  await page.locator('.rb-tab', { hasText: 'Simulation' }).first().click();
  await cmd('Echtzeit').click();
  await until(() => Math.abs(window.fake.y - 3000) < 30 && window.fake.writes > 20);
  check((await status()).includes('verbunden mit Testgeraet') && await page.evaluate(() => JSON.stringify(window.fake.pins) === '[[1,3,0],[2,4,500]]'), 'Regler im Browser führt den Istwert des Geräts auf den Sollwert');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/echtzeit.png` });

  // Bedienelement im Betrieb: Slider, Eingabefeld und Tasten
  await cmd('Stopp').click();
  await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model;
    e.addBlock('VariableValue', 40, 260);
    Object.assign(m.blocks.at(-1).params, { Startwert: 1000, Min: 0, Max: 4000, Schrittweite: 100 });
    m.lines.find(l => l.from.block === 'Konstante').from.block = m.blocks.at(-1).id;
    e.fit(); window.mp.run();
  });
  await page.click('[data-block="VariableValue"] .lbl');
  for (const [i, key] of [[0, 'ArrowUp'], [1, 'ArrowDown']]) { await page.locator('.ma-param[readonly]').nth(i).focus(); await page.keyboard.press(key); }
  check(await page.evaluate(() => { const p = window.mp.model.blocks.at(-1).params; return p.TasteAuf === 'ArrowUp' && p.TasteAb === 'ArrowDown'; }), 'Tasten für Auf und Ab festlegen');
  await cmd('Echtzeit').click();
  await until(() => Math.abs(window.fake.y - 1000) < 30);
  await page.evaluate(() => document.activeElement.blur());
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  await until(() => Math.abs(window.fake.y - 1200) < 20);
  check((await page.inputValue('.knob input[type=text]')) === '1200', 'Variable Value: Tasten ändern den Wert um die Schrittweite');
  const r = await page.locator('.knob input[type=range]').boundingBox();
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height / 2); await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.6, r.y + r.height / 2, { steps: 5 });
  await page.mouse.move(r.x + r.width + 20, r.y + r.height / 2, { steps: 5 });
  const during = await page.inputValue('.knob input[type=text]');
  await page.mouse.up();
  check(during === '4000' && (await status()).includes('Echtzeit: t ='), 'Variable Value: Slider wirkt schon beim Ziehen, der Lauf geht weiter');
  await page.fill('.knob input[type=text]', '3000'); await page.keyboard.press('Enter');
  await until(() => Math.abs(window.fake.y - 3000) < 30);
  check(await page.evaluate(() => window.mp.model.blocks.at(-1).params.Startwert === 1000), 'Variable Value: Eingabefeld, der Startwert bleibt im Modell');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/knob.png` });
  await cmd('Stopp').click();
  await page.evaluate(() => { const m = window.mp.model; m.lines.find(l => l.from.block === 'VariableValue').from.block = 'Konstante'; window.mp.run(); });
  await cmd('Echtzeit').click();
  await until(() => Math.abs(window.fake.y - 3000) < 30);

  // Sollwert im Betrieb ändern
  await page.click('[data-block="Konstante"]');
  await page.fill('.ma-param', '2000');
  await page.waitForTimeout(400); // Tippen dauert länger als ein Bildaufbau
  await page.press('.ma-param', 'Tab');
  await until(() => Math.abs(window.fake.y - 2000) < 30);
  check((await status()).includes('Echtzeit: t ='), 'Parameter im Betrieb ändern, ohne neu zu starten');

  // Im Hintergrund läuft die Echtzeit weiter (Takt aus dem Worker), früher brach sie ab. Gedrosselt wird headless nicht,
  // darum hier nur: verdeckt melden, dann muss der Lauf weitergehen und die Zeit weiterlaufen
  const tNow = async () => Number((await status()).match(/Echtzeit: t = ([\d.]+)/)?.[1] ?? NaN);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  const t0 = await tNow(), w0 = await page.evaluate(() => window.fake.writes);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300);
  const t1 = await tNow(), w1 = await page.evaluate(() => window.fake.writes);
  check(t1 - t0 > 1.2 && w1 > w0, `Echtzeit läuft weiter, wenn MatPerfekt verdeckt ist (t ${t0} → ${t1} s)`);

  await cmd('Stopp').click();
  await until(() => !window.fake.pins.length);
  const n = await page.evaluate(() => window.fake.writes);
  await page.waitForTimeout(200);
  check(await page.evaluate(k => window.fake.writes === k && window.fake.out === 0, n), 'Stopp: Pins frei, Ausgang aus, danach wird nichts mehr gesendet');

  // Dieses Gerät kann nur eine PWM-Frequenz
  await page.evaluate(() => { window.mp.editor.addBlock('PwmOut', 440, 260); const m = window.mp.model; Object.assign(m.blocks.at(-1).params, { Pin: 3, Frequenz: 800 }); window.mp.run(); });
  check(await soon(() => document.querySelectorAll('.blk.bad').length === 2 && document.querySelector('.blk.bad title').textContent.includes('nur 1 verschiedene PWM-Frequenzen')), 'Zwei Frequenzen an einem Timer: beide Blöcke rot, mit Erklärung');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pwm.png` });
  await cmd('Echtzeit').click();
  await until(() => document.querySelector('.shell-status').textContent.includes('PWM-Frequenzen'));
  check(await page.evaluate(k => window.fake.writes === k, n), 'Mit Konflikt startet die Echtzeit nicht');
  await page.evaluate(() => { window.mp.editor.deleteSelected(); });
  check(!(await page.$('.blk.bad')), 'Ohne den zweiten Block ist alles wieder in Ordnung');

  // Buffered: das Gerät misst mit 10 kHz, danach rechnet das Modell mit den Werten
  // Ohne „Endzeit unbestimmt“: genau die Stoppzeit messen
  await page.evaluate(() => { const m = window.mp.model; m.step = 0.0001; m.stopTime = 0.5; m.untilStop = false; window.mp.run(); });
  await cmd('Aufzeichnen').click();
  await until(() => document.querySelector('.shell-status').textContent.includes('mit der Aufzeichnung vom Gerät'));
  check(await page.evaluate(() => { const s = window.mp.scope(); return window.fake.rate === 10000 && s.t.length === 5001 && s.s[0].every((y, k) => Math.abs(y - k % 100) < 1e-9); }), 'Aufzeichnen: 5001 Werte mit 10 kHz, alle am richtigen Platz');
  await cmd('Simulieren').click();
  check(await soon(() => window.mp.scope().s[0].every(y => y === 0)), 'Simulieren rechnet wieder ohne Aufzeichnung');
  // Stoppzeit inf: Ringpuffer im Gerät, bis Stopp; behalten wird „Speicher“
  await page.evaluate(() => { const m = window.mp.model; m.stopTime = Infinity; m.buffer = 0.05; window.mp.run(); });
  await cmd('Aufzeichnen').click();
  check(await soon(() => /Aufzeichnen: \d+ s, behalten werden die letzten 0.05 s/.test(document.querySelector('.shell-status').textContent)), 'Aufzeichnen mit Stoppzeit inf: misst weiter, bis Stopp');
  await page.waitForTimeout(300);
  await cmd('Stopp').click();
  await until(() => document.querySelector('.shell-status').textContent.includes('mit der Aufzeichnung vom Gerät'));
  check(await page.evaluate(() => { const s = window.mp.scope(); return s.t.length === 500 && Math.abs(s.t.at(-1) - 0.0499) < 1e-9 && s.s[0].every((y, k) => y === (k + 37) % 100); }),
    `Aufzeichnen im Ringpuffer: Stopp holt die neuesten 500 Werte, der älteste bei t = 0 (${await page.evaluate(() => window.mp.scope().t.length)})`);
  await page.evaluate(() => { const m = window.mp.model; m.step = 0.01; m.stopTime = 60; m.buffer = undefined; delete m.untilStop; window.mp.run(); });

  // Modell rechnet auf dem Gerät, der Browser bekommt nur "To Workspace"
  await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model;
    window.saved = structuredClone(m);
    m.blocks.length = m.lines.length = 0;
    e.addBlock('VariableValue', 40, 40); e.addBlock('ToWorkspace', 240, 40); e.addBlock('Scope', 240, 140);
    const [a, b, s] = m.blocks.map(b => b.id);
    m.lines.push({ from: { block: a, port: 0 }, to: { block: b, port: 0 } }, { from: { block: a, port: 0 }, to: { block: s, port: 0 } });
    e.fit(); window.mp.run();
  });
  await cmd('Auf Gerät').click();
  await until(() => /Auf dem Gerät: t = [1-9].*42 µs/.test(document.querySelector('.shell-status').textContent));
  check(await page.evaluate(() => { const s = window.mp.scope(); return s.t.length > 50 && s.t.every((t, k) => Math.abs(t - k * 0.01) < 1e-9) && s.s[0].every(y => y === 1) && window.fake.image.length > 20; }), 'Modell läuft auf dem Gerät, die Signale kommen live');
  await page.fill('.knob input[type=text]', '4'); await page.keyboard.press('Enter');
  await until(() => window.mp.scope().s[0].at(-1) === 4);
  check((await status()).includes('Auf dem Gerät') && await page.evaluate(() => window.fake.alive > 2), 'Variable Value wirkt sofort auf dem Gerät, der Browser meldet sich regelmäßig');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/auf-geraet.png` });
  await cmd('Stopp').click();
  await until(() => !window.fake.model);
  check(true, 'Stopp entfernt das Modell vom Gerät');
  check(await page.evaluate(() => window.mp.log().some(e => e.text === 'Rechenzeit je Schritt auf dem Gerät: höchstens 42 µs, 0.4 % der Schrittweite')),
    'Taskzeit: größte Rechenzeit je Schritt und Auslastung der Schrittweite (42 µs von 10 ms)');
  // Messwerte vom Gerät stehen nach dem Stopp im Workspace
  await until(() => window.mp.output().vars.includes('simout'));
  await page.evaluate(() => window.mp.command('Print($"{simout.Y[^1]} {simout.T.Length > 50}")'));
  check(await soon(() => window.mp.output().lines.includes('4 True')), 'Messwerte vom Gerät als Workspace-Variable simout (letzter Wert 4)');

  // Schalter (Toggle) statt Slider: Klick schaltet auf dem Gerät um
  await page.evaluate(() => {
    const e = window.mp.editor, m = window.mp.model;
    m.lines.length = 0; m.blocks.splice(0, 1);
    e.addBlock('Toggle', 40, 40);
    Object.assign(m.blocks.at(-1).params, { Ein: 5, Aus: -2, Taste: 't' });
    const a = m.blocks.at(-1).id, [b, s] = m.blocks.map(b => b.id);
    m.lines.push({ from: { block: a, port: 0 }, to: { block: b, port: 0 } }, { from: { block: a, port: 0 }, to: { block: s, port: 0 } });
    e.fit(); window.mp.run();
  });
  check(await soon(() => window.mp.scope().s[0].at(-1) === -2) && (await page.textContent('button.toggle')) === 'Aus', 'Schalter: in der Simulation „Aus“ (−2)');
  await cmd('Auf Gerät').click();
  // Das nachgebildete Gerät startet mit dem Wert 1 und übernimmt danach jeden Parameter
  await until(() => /Auf dem Gerät: t = [1-9]/.test(document.querySelector('.shell-status').textContent));
  await page.click('button.toggle');
  check(await soon(() => window.mp.scope().s[0].at(-1) === 5) && (await page.textContent('button.toggle')) === 'Ein' && (await status()).includes('Auf dem Gerät'), 'Schalter: Klick schaltet auf dem Gerät auf „Ein“ (5), ohne neuen Start');
  await page.keyboard.press('t');
  check(await soon(() => window.mp.scope().s[0].at(-1) === -2), 'Schalter: Taste „t“ schaltet zurück');
  await cmd('Stopp').click();
  await until(() => !window.fake.model);
  await cmd('Auf Gerät').click();
  await until(() => document.querySelector('.shell-status').textContent.includes('Auf dem Gerät: t'));
  await page.evaluate(() => { window.fake.trouble = 'zu langsam'; });
  await until(() => document.querySelector('.shell-status').textContent.includes('Gerät: zu langsam'));
  check(true, 'Fehler auf dem Gerät beendet den Lauf mit der Meldung');
  await page.evaluate(() => { window.mp.model.step = 0.003; window.mp.run(); });
  await cmd('Auf Gerät').click();
  await until(() => document.querySelector('.shell-status').textContent.includes('Schrittweite'));
  await page.evaluate(() => { Object.assign(window.mp.model, window.saved); window.mp.run(); });

  // PID: nur passende Parameter, I und D als Häkchen
  await page.evaluate(() => { window.saved = structuredClone(window.mp.model); const e = window.mp.editor; e.addBlock('PIDT1', 40, 340); e.addBlock('PID', 200, 340); e.addBlock('AdcSampling', 360, 340); e.fit(); });
  await page.click('[data-block="PIDT1Regler"]');
  const shown = () => page.$$eval('.ma-props label', l => l.map(x => x.textContent.trim().split(/\s/)[0]).join(' '));
  const before = await shown();
  await page.locator('.ma-props select').first().selectOption({ label: 'Ideal' });
  await page.locator('.ma-props select').last().selectOption('2');
  await page.locator('.ma-check').last().uncheck();
  const after = await shown();
  check(/Ki.*Kd.*T1/.test(before) && !/Tn|u_max/.test(before) && /Tn.*Tv.*u_min.*u_max/.test(after) && !/Ki/.test(after)
    && await page.evaluate(() => { const p = window.mp.model.blocks.find(b => b.type === 'PIDT1').params; return p.Struktur === 1 && p.AntiWindup === 2 && p.D_aktiv === 0; }), 'PID: Struktur, Anti-Windup und Häkchen in den Eigenschaften');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pid.png` });
  await page.evaluate(() => { Object.assign(window.mp.model, window.saved); window.mp.editor.select(null); window.mp.run(); });

  // Auf Gerät/Aufzeichnen ohne Verbindung: die Geräteauswahl kommt sofort; abgebrochen gibt es einen Hinweis, sonst geht es weiter
  await page.evaluate(() => document.querySelector('monitor-app').disconnect());
  await until(() => !getComputedStyle(document.querySelector('.sb-ws'), '::after').content.includes('Testgeraet'));
  const r0 = await page.evaluate(() => { window.fake.cancel = true; return window.fake.requests; });
  await cmd('Aufzeichnen').click();
  await until(() => document.querySelector('.shell-status').textContent.includes('Auswahl abgebrochen'));
  check(await page.evaluate(r => window.fake.requests === r + 1, r0), 'Aufzeichnen ohne Gerät öffnet die Geräteauswahl, Abbruch gibt einen Hinweis');
  const runs = () => page.evaluate(() => window.mp.log().filter(e => e.text.startsWith('Modell läuft auf Testgeraet')).length), n0 = await runs();
  // Antworten kommen spät (wie am echten Board nach dem Verbinden): früher hieß es dann fälschlich „Firmware kann noch keine Modelle“
  await page.evaluate(() => { window.fake.cancel = false; window.fake.lag = 150; });
  await cmd('Auf Gerät').click();
  await page.waitForFunction(n => window.mp.log().filter(e => e.text.startsWith('Modell läuft auf Testgeraet')).length > n, n0, { timeout: 30000 }).catch(() => {});
  check(await runs() === n0 + 1 && await page.evaluate(r => window.fake.requests === r + 2, r0), 'Auf Gerät ohne Gerät: verbinden, dann läuft das Modell gleich auf dem Gerät');
  await page.evaluate(() => { window.fake.lag = 0; });
  // Das Testgerät beendet den Lauf hier selbst bald („zu langsam“ aus dem Fehlertest oben); sonst Stopp
  await cmd('Stopp').click({ timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector('.rb-cmd.active') === null || !/Auf Gerät/.test(document.querySelector('.rb-cmd.active')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});

  // Echtzeit ohne Verbindung, Gerät antwortet spät: erst verbinden, dann auf die Pins warten (früher sofort „Firmware kennt noch keine Ein- und Ausgänge“)
  await page.evaluate(() => document.querySelector('monitor-app').disconnect());
  await until(() => !getComputedStyle(document.querySelector('.sb-ws'), '::after').content.includes('Testgeraet'));
  await page.evaluate(() => { window.fake.lag = 150; });
  const e1 = await page.evaluate(() => window.mp.log().filter(e => e.level === 'error').length);
  await cmd('Echtzeit').click();
  await page.waitForFunction(() => /Echtzeit: t = .*verbunden mit Testgeraet/.test(document.querySelector('.shell-status').textContent), null, { timeout: 20000 }).catch(() => {});
  const lateErr = await page.evaluate(n => window.mp.log().filter(e => e.level === 'error').slice(n).map(e => e.text).join(' / '), e1);
  check(/verbunden mit Testgeraet/.test(await status()) && !lateErr, `Echtzeit verbindet und wartet auf die Pins des Geräts (${lateErr || 'ohne Fehler'}; ${(await status()).replace(/\s+/g, ' ').slice(0, 160)})`);
  await page.evaluate(() => { window.fake.lag = 0; });
  await cmd('Stopp').click({ timeout: 3000 }).catch(() => {});

  // Gerät abgezogen
  await cmd('Echtzeit').click();
  await until(k => window.fake.writes > k + 5, n);
  await page.evaluate(() => { window.fake.gone = true; });
  await until(() => document.querySelector('.shell-status').textContent.includes('Verbindung zum Gerät verloren'));
  check(true, 'Gerät abgezogen: der Lauf endet mit einer Meldung');
} catch (e) {
  check(false, 'Ausnahme: ' + e.message);
  console.log(await status().catch(() => ''));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fehler.png` });
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
