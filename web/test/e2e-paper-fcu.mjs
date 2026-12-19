// Regressionstest (17.12.2026): ein vorhandenes AALE-Paper ohne paper.mppaper.json – factory_in_a_box/paper_aale2027/vollbeitrag/
// AALE2027_FCU.tex mit aale.sty – in einem frischen Browserprofil (leerer Cache) öffnen und übersetzen. aale.sty setzt ngerman in die
// Klassenoptionen und lädt babel; ohne Profil fehlte babel-german („Unknown option 'ngerman'“) und noto-serif.sty.
// Liest die Dateien aus dem Nachbar-Repo (nicht kopiert: aale.sty stammt aus der Vorlage, Lizenz ungeklärt); fehlt es, übersprungen.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const dir = process.env.FCU_DIR ?? 'C:/repos/factory_in_a_box/paper_aale2027/vollbeitrag';
if (!existsSync(`${dir}/AALE2027_FCU.tex`) || !existsSync(`${dir}/aale.sty`)) { console.log(`– übersprungen: ${dir}/AALE2027_FCU.tex fehlt`); process.exit(0); }
if (!existsSync(fileURLToPath(new URL('../public/tex', import.meta.url)))) { console.log('– übersprungen: TeX-Laufzeit fehlt (npm run fetch:tex)'); process.exit(0); }
const files = readdirSync(dir, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => statSync(`${dir}/${f}`).isFile() && !/\.(pdf|zip|md|html)$/i.test(f)).map(f => [f, readFileSync(`${dir}/${f}`).toString('base64')]);
const dev = process.argv.includes('--dev'), port = 4186;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); // frisches Profil: nichts im Cache
const page = await context.newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.locator('.rb-tab', { hasText: name });
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('FCU-Test', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async fs => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('FCU-Test', { create: true });
    for (const [path, b64] of fs) { const parts = path.split('/'), name = parts.pop(); let d = root; for (const x of parts) d = await d.getDirectoryHandle(x, { create: true }); const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); await w.close(); }
  }, files);
  await page.click('start-page .sp-main');
  await page.waitForSelector('project-explorer [data-file="AALE2027_FCU.tex"]', { timeout: 15_000 });
  await page.dblclick('project-explorer [data-file="AALE2027_FCU.tex"]');
  await page.waitForSelector('latex-app:not([hidden]) .pp-doc', { timeout: 60_000 });
  check(await page.evaluate(() => !document.querySelector('latex-app').doc.profile), 'Paper ohne paper.mppaper.json (kein Vorlagenprofil)');
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  await page.waitForFunction(() => { const a = document.querySelector('latex-app'); return !a.busy && ((a.doc?.pdfAt ?? 0) > 0 || (a.doc?.problems ?? []).some(p => p.severity === 'error')); }, null, { timeout: 400_000 });
  const s = await page.evaluate(() => { const d = document.querySelector('latex-app').doc; return { pdf: d.pdf?.length ?? 0, pages: d.pages, log: d.log, errors: d.problems.filter(p => p.severity === 'error').map(p => p.message) }; });
  check(!/Unknown option .ngerman/.test(s.log) && /babel-german\/ngerman\.ldf/.test(s.log), 'babel lädt ngerman.ldf (kein „Unknown option ngerman“)');
  check(!/noto-serif\.sty' not found/.test(s.log), 'noto-serif.sty gefunden');
  if (s.pdf <= 10_000 && process.env.FCU_LOG) console.log(s.log.slice(-3000));
  check(s.pdf > 10_000 && !s.errors.length, `FCU-Paper übersetzt: ${s.pages} Seiten, ${Math.round(s.pdf / 1024)} KB ${s.errors.slice(0, 3).join('; ')}`);
  // Statusleiste: „PDF fertig“ (grün) statt „Übersetzt“, das wie ein laufender Vorgang klang; ein zweiter Lauf wartet nicht auf TeX Live
  const mode = () => page.evaluate(() => { const m = document.querySelector('.shell-status .sb-mode'); return { text: m?.textContent ?? '', ok: !!m?.classList.contains('sb-mode-ok') }; });
  const done = await mode();
  check(done.text === 'PDF fertig' && done.ok, `Statusleiste nach dem Übersetzen: „${done.text}“`);
  await cmd('Übersetzen').click();
  const seen = new Set();
  for (const end = Date.now() + 120_000; Date.now() < end;) { const m = await mode(); seen.add(m.text); if (seen.size > 1 && m.ok) break; await page.waitForTimeout(50); }
  const texts = [...seen];
  check(texts.some(x => x.startsWith('Übersetze …')) && !texts.some(x => x.includes('wartet')) && (await mode()).text === 'PDF fertig', `zweiter Lauf: ${texts.join(' | ')}`);
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
