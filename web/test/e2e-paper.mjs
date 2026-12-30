// App „LaTeX“ im echten Browser: Vorlagen-ZIP der AALE 2027 laden, Beispielpaper der Vorlage anlegen, mit pdfLaTeX (Siglum)
// übersetzen, PDF-Vorschau, im WYSIWYG tippen, BibTeX einfügen und zitieren, erneut übersetzen (Zitat aufgelöst), Ribbon „LaTeX“ ganz rechts.
// Voraussetzungen: npm run fetch:tex (TeX-Laufzeit unter public/tex/) und die Vorlage Latex_Template_2027.zip im Repo-Wurzelordner
// (ungetrackt, Lizenz ungeklärt; ohne sie wird der Test übersprungen). Mit --dev gegen den Vite-Entwicklungsserver (ohne Build).
// PAPER_SHOTS=<Ordner> legt Bildschirmfotos ab.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const zip = fileURLToPath(new URL('../../Latex_Template_2027.zip', import.meta.url));
if (!existsSync(fileURLToPath(new URL('../public/tex', import.meta.url)))) { console.log('– übersprungen: TeX-Laufzeit fehlt (npm run fetch:tex)'); process.exit(0); }
if (!existsSync(zip)) { console.log('– übersprungen: Latex_Template_2027.zip fehlt im Repo-Wurzelordner'); process.exit(0); }
const dev = process.argv.includes('--dev'), port = 4185, shots = process.env.PAPER_SHOTS;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${port}` });
const page = await context.newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.locator('.rb-tab', { hasText: name });
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });
const app = () => page.evaluate(() => { const a = document.querySelector('latex-app'), d = a.doc; return { text: d?.text, pdf: d?.pdf?.length ?? 0, pages: d?.pages, problems: d?.problems ?? [], checks: a.checks, busy: a.busy, mode: a.mode, log: d?.log ?? '' }; });
/** Schreibmarke ans Ende des ersten Absatzes, der so anfängt (DOM-Auswahl; ProseMirror übernimmt sie) */
const caretEnd = start => page.evaluate(t => {
  const p = [...document.querySelectorAll('.pp-doc > p')].find(x => x.textContent.startsWith(t));
  const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
  document.querySelector('.pp-doc').focus(); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
}, start);
const compiled = async (n = 0) => { await page.waitForFunction(k => { const a = document.querySelector('latex-app'); return !a.busy && (a.doc?.pdfAt ?? 0) > k; }, n, { timeout: 300_000 }); return app(); };

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('LaTeX-Test', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');

  // App „LaTeX“: neues Dokument, Vorlage per ZIP
  await tab('Apps').click();
  check(await cmd('LaTeX').isEnabled(), 'App „LaTeX“ im Reiter Apps');
  await cmd('LaTeX').click();
  await page.click('dialog[open] [role=option]:has-text("Neues Dokument aus Vorlage")');
  await page.click('dialog[open] button:text-is("Öffnen")');
  await page.waitForSelector('dialog[open] button:text-is("ZIP wählen …")');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('dialog[open] button:text-is("ZIP wählen …")')]);
  await chooser.setFiles(zip);
  await page.waitForSelector('dialog[open] input');
  check((await page.inputValue('dialog[open] input')) === 'Paper', 'Ordner vorgeschlagen: Paper');
  await page.click('dialog[open] button:text-is("Weiter")');
  await page.click('dialog[open] button:text-is("Beispiel der Vorlage")');
  await page.waitForSelector('dialog[open] >> text=LaTeX-Dokument angelegt');
  check((await page.textContent('dialog[open]')).includes('Platzhalter warn.pdf'), 'fehlendes Bild „warn“ der Vorlage: Platzhalter');
  check((await page.textContent('dialog[open]')).includes('aale.sty korrigiert'), 'Import meldet die Korrektur in aale.sty');
  await page.click('dialog[open] button:text-is("OK")');
  await page.waitForSelector('latex-app:not([hidden]) .pp-front');
  const files = await page.evaluate(async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('LaTeX-Test'); const d = await root.getDirectoryHandle('Paper'); const out = []; for await (const [n] of d.entries()) out.push(n); return out.sort(); });
  check(['aale.sty', 'logo.eps', 'logo.pdf', 'paper.tex', 'literatur.bib', 'paper.mppaper.json', 'warn.pdf', 'Logos_Lizenz'].every(f => files.includes(f)), `Dateien im Ordner: ${files.join(', ')}`);
  const tabs = await page.$$eval('.rb-tab', t => t.map(x => x.textContent.trim()));
  const activeTab = await page.evaluate(() => document.querySelector('.rb-tab[aria-selected="true"], .rb-tab.active, .rb-tab.on')?.textContent?.trim());
  check(tabs.join(' | ') === 'Start | Apps | Ansicht | Dokument | Formatierung' && activeTab === 'Dokument', `Reiter: ${tabs.join(' | ')}, gewählt: ${activeTab}`);
  check(await page.locator('.pp-raw').count() > 0 && await page.locator('.pp-math').count() > 0 && await page.locator('.pp-figure').count() > 0, 'WYSIWYG: LaTeX-Blöcke, Formeln und Bilder');
  const title = await page.inputValue('.pp-front-title textarea');
  check(title.length > 3, `Titelei als Formular (Titel „${title}“)`);
  if (shots) await page.screenshot({ path: `${shots}/latex-wysiwyg.png` });

  // TeX Live lädt beim Öffnen im Hintergrund: Fortschritt in Statusleiste und PDF-Ansicht, danach „bereit“
  const texText = () => page.evaluate(() => ({ bar: document.querySelector('.la-tex-status')?.textContent?.trim() ?? '', pdf: document.querySelector('.la-pdf .la-empty')?.textContent?.replace(/\s+/g, ' ').trim() ?? '', progress: !!document.querySelector('.la-pdf progress.la-tex-progress') }));
  await page.waitForFunction(() => /TeX Live wird geladen … [\d,]+ \/ [\d,]+ MB/.test(document.querySelector('.la-tex-status')?.textContent ?? ''), null, { timeout: 60_000 }).catch(() => {});
  const loading = await texText();
  check(/TeX Live wird geladen … [\d,]+ \/ [\d,]+ MB/.test(loading.bar) && loading.progress && loading.pdf.includes('TeX Live wird geladen'), `beim Öffnen lädt TeX Live mit Fortschritt: „${loading.bar}“`);
  await page.waitForFunction(() => (document.querySelector('.la-tex-status')?.textContent ?? '').includes('TeX Live bereit'), null, { timeout: 300_000 }).catch(() => {});
  const ready = await texText();
  check(ready.bar === 'TeX Live bereit' && ready.pdf.includes('TeX Live bereit (offline verfügbar)') && !ready.progress, `danach bereit: „${ready.pdf}“`);

  // Übersetzen
  await tab('Dokument').click();
  const t0 = Date.now();
  await cmd('Übersetzen').click();
  let s = await compiled();
  check(s.pdf > 10_000 && s.pages >= 1, `Beispielpaper übersetzt: ${s.pages} Seiten, ${Math.round(s.pdf / 1024)} KB in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check(!s.problems.some(p => p.severity === 'error'), `keine Fehler (${s.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')})`);

  // PDF-Vorschau
  await cmd('PDF-Vorschau').click();
  await page.waitForFunction(n => document.querySelectorAll('.la-pdf-page').length === n, s.pages, { timeout: 60_000 });
  check(true, `PDF-Vorschau zeigt ${s.pages} Seiten`);
  if (shots) await page.screenshot({ path: `${shots}/latex-pdf.png` });

  // Bearbeiten: Text tippen landet im Quelltext
  await cmd('Bearbeiten').click();
  await caretEnd('Lorem ipsum');
  await page.waitForTimeout(100);
  await page.keyboard.type(' Zusatz vom Test');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('Zusatz vom Test'), null, { timeout: 5000 });
  check(true, 'Tippen im WYSIWYG ändert paper.tex');

  // Literatur einfügen und zitieren
  await cmd('Literatur einfügen').click();
  await page.fill('dialog[open] textarea', '@article{test2026,\n  author = {Muster, Max},\n  title = {Ein Testartikel},\n  journal = {Testzeitschrift},\n  year = {2026}\n}\n');
  await page.click('dialog[open] button:text-is("Einfügen")');
  await caretEnd('Lorem ipsum');
  await tab('Formatierung').click();
  await cmd('Zitieren').click();
  await page.click('dialog[open] [role=option]:has-text("test2026")');
  await page.click('dialog[open] button:text-is("Zitieren")');
  await page.waitForSelector('.pp-cite:has-text("test2026")');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\cite{test2026}'), null, { timeout: 5000 });
  check(true, 'Zitat eingefügt: \\cite{test2026}');
  // Fett per Ribbon
  await caretEnd('Lorem ipsum');
  await page.keyboard.type(' ');
  await cmd('Fett').click();
  await page.keyboard.type('fett');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\textbf{fett}'), null, { timeout: 5000 })
    .catch(async e => { console.log((await app()).text.split('\n').filter(l => l.includes('fett') || l.includes('Zusatz')).join('\n')); throw e; });
  check(true, 'Fett aus dem Reiter Formatierung: \\textbf{fett}');

  const before = (await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt));
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled(before);
  // Das Beispiel der Vorlage führt die Literatur von Hand (thebibliography): die Prüfung meldet das fehlende \bibitem
  check(s.checks.some(p => p.message.includes('test2026') && p.message.includes('bibitem')), 'Prüfung: Zitat ohne \\bibitem im Beispiel gemeldet');
  check(s.checks.some(p => p.message.includes('aale.sty korrigiert')), 'Prüfung: Hinweis auf die korrigierte aale.sty');
  check(!s.problems.some(p => p.severity === 'error'), 'zweiter Lauf ohne Fehler');

  // Quelltext-Ansicht
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  check(await page.evaluate(() => document.querySelector('latex-app .la-monaco').textContent.includes('documentclass')), 'Quelltext zeigt paper.tex');

  // Gliederung im Explorer und Textstatistik (wie Overleaf)
  const ol = page.locator('project-explorer .pe-outline-list li');
  const titles = await ol.allTextContents();
  check(titles.length >= 2, `Gliederung unter dem Dateibaum: ${titles.join(' | ')}`);
  await ol.nth(1).click();
  const line = await page.evaluate(() => { const a = document.querySelector('latex-app'); return a.monaco.getModel().getLineContent(a.monaco.getPosition().lineNumber); });
  check(/\\(sub)*section/.test(line) && line.includes(titles[1].trim().split(' ')[0]), `Klick springt im Quelltext zum Abschnitt (${line.trim()})`);
  check(await page.locator('project-explorer .pe-outline-list li.current').textContent() === titles[1], 'aktueller Abschnitt hervorgehoben');
  await cmd('Bearbeiten').click();
  await ol.nth(0).click();
  check(await page.evaluate(() => { const a = document.querySelector('latex-app'); return a.editor.view.state.selection.$from.node(1)?.type.name; }) === 'heading', 'Klick springt in „Bearbeiten“ zur Überschrift');
  await cmd('PDF-Vorschau').click();
  await page.waitForFunction(() => document.querySelectorAll('latex-app .la-pdf-page').length > 1);
  await page.waitForTimeout(1500); // Seitentexte
  await ol.nth(titles.length - 1).click();
  check(await page.evaluate(() => document.querySelector('latex-app .la-pdf').scrollTop) > 100, 'Klick blättert in der PDF-Vorschau zum Abschnitt');
  const words = await page.evaluate(() => [...document.querySelectorAll('ui-status-bar span, .status-bar span, footer span')].map(x => x.textContent).find(t => / Wörter$/.test(t ?? '')));
  check(!!words, `Statusleiste: ${words}`);
  await tab('Formatierung').click();
  await cmd('Statistik').click();
  const stats = await page.locator('dialog.ui-dialog[open]').textContent();
  check(/Haupttext: \d+ Wörter/.test(stats) && /Seiten: \d/.test(stats) && /Bild- und Tabellenunterschriften/.test(stats), 'Dialog Textstatistik (Seiten genau, Wörter nach Teilen)');
  await page.keyboard.press('Escape');
  await tab('Dokument').click();
  await cmd('Quelltext').click();

  // Speichern
  await page.keyboard.press('Control+s');
  await page.waitForFunction(async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('LaTeX-Test'); const d = await root.getDirectoryHandle('Paper'); const t = await (await (await d.getFileHandle('paper.tex')).getFile()).text(); const b = await (await (await d.getFileHandle('literatur.bib')).getFile()).text(); return t.includes('\\cite{test2026}') && b.includes('@article{test2026'); }, null, { timeout: 10_000 });
  check(true, 'Strg+S speichert paper.tex und literatur.bib');

  // Gerüst mit BibTeX: neues Dokument, Literatur einfügen, zitieren, übersetzen → Zitat aufgelöst
  await tab('Apps').click();
  await cmd('LaTeX').click();
  await page.click('dialog[open] [role=option]:has-text("Neues Dokument aus Vorlage")');
  await page.click('dialog[open] button:text-is("Öffnen")');
  await page.waitForSelector('dialog[open] input');
  check((await page.inputValue('dialog[open] input')) === 'Paper 2', 'Vorlage aus dem Browser, zweiter Ordner: Paper 2');
  await page.click('dialog[open] button:text-is("Weiter")');
  await page.click('dialog[open] button:has-text("Gerüst")');
  await page.waitForSelector('dialog[open] >> text=aale.sty korrigiert');
  await page.click('dialog[open] button:text-is("OK")');
  await page.waitForFunction(() => document.querySelector('latex-app')?.doc?.file === 'Paper 2/paper.tex', null, { timeout: 10_000 });
  await tab('Dokument').click();
  await cmd('Literatur einfügen').click();
  await page.fill('dialog[open] textarea', '@book{lunze2020,\n  author = {Lunze, Jan},\n  title = {Regelungstechnik 1},\n  publisher = {Springer Vieweg},\n  year = {2020}\n}\n');
  await page.click('dialog[open] button:text-is("Einfügen")');
  await caretEnd('Hier beginnt');
  await tab('Formatierung').click();
  await cmd('Zitieren').click();
  await page.click('dialog[open] [role=option]:has-text("lunze2020")');
  await page.click('dialog[open] button:text-is("Zitieren")');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\cite{lunze2020}'), null, { timeout: 5000 });
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled();
  check(s.pdf > 5000 && !s.problems.some(p => p.severity === 'error'), `Gerüst übersetzt (${s.pages} Seite(n)) ${s.problems.map(p => p.message).join('; ')}`);
  check(!/Citation `lunze2020'.*undefined/.test(s.log) && !s.checks.some(p => p.message.includes('lunze2020')), 'BibTeX: Zitat lunze2020 aufgelöst');
  check(s.text.includes('\\bibliographystyle{gerunsrt}'), 'Gerüst mit Literaturstil gerunsrt (Vorgabe AALE, .bst aus tex/…/bst/)');
  // Literaturstil wechseln: IEEEtran (nicht im Bündel), übersetzen
  await tab('Formatierung').click();
  await cmd('Literaturstil').click();
  await page.click('dialog[open] [role=option]:has-text("IEEEtran")');
  await page.click('dialog[open] button:text-is("Übernehmen")');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\bibliographystyle{IEEEtran}'), null, { timeout: 5000 });
  const beforeBst = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled(beforeBst);
  check(!s.problems.some(p => p.severity === 'error') && !/Citation `lunze2020'.*undefined/.test(s.log), `Literaturstil IEEEtran übersetzt ${s.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')}`);

  // Tabelle (Klaus' Beispiel aus test/paper-table.test.ts): echte Tabelle in „Bearbeiten“, Zelle ändern, Zeile einfügen, übersetzen
  const table = String.raw`\begin{table}[htbp]
  \centering
  \caption{Vergleich der Ansätze zur heapfreien Speicherverwaltung}
  \label{tab:ansaetze}
  \begin{tabular}{p{0.21\linewidth}p{0.22\linewidth}p{0.51\linewidth}}
    \toprule
    \textbf{Ansatz} & \textbf{Norm} & \textbf{Bewertung} \\
    \midrule
    Statische Pools & IEC~61508-3 & \emph{empfohlen} für SIL~3, siehe Tab.~B.1~\cite{lunze2020} \\[2pt]
    Stack-Allokation & MISRA~C:2012 & Regel~21.3 verbietet \texttt{malloc} \\[2pt]
    Heap mit Prüfung & ISO~26262-6 & nur mit Nachweis der Fragmentierungsfreiheit (Tab.~B.1) \\
    \bottomrule
  \end{tabular}
\end{table}`;
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  await page.evaluate(t => { const d = document.querySelector('latex-app').doc; d.text = d.text.replace('\\usepackage{aale}', '\\usepackage{aale}\n\\usepackage{booktabs}').replace('\\section{Literatur}', t + '\n\n\\section{Literatur}'); }, table);
  await cmd('Bearbeiten').click();
  await page.waitForSelector('.pp-table tr');
  const shape = await page.$$eval('.pp-table', ts => ts.map(t => ({ rows: t.querySelectorAll('tr').length, cols: [...t.querySelectorAll('col')].map(c => c.style.width), caption: t.querySelector('.pp-table-caption textarea').value })));
  check(shape.length === 1 && shape[0].rows === 4 && shape[0].cols.join() === '21%,22%,51%', `Tabelle als echte Tabelle: ${JSON.stringify(shape)}`);
  await page.click('.pp-table tr:nth-child(3) td:nth-child(2)');
  await page.keyboard.press('End');
  await page.keyboard.type(' (2023)');
  await tab('Formatierung').click();
  await cmd('Zeile einfügen').click();
  await page.keyboard.type('Neu');
  await page.keyboard.press('Tab');
  await page.keyboard.type('—');
  await page.waitForFunction(() => /MISRA~C:2012 \(2023\)/.test(document.querySelector('latex-app').doc.text) && /\n    Neu & — & {2}\\\\\[2pt\]/.test(document.querySelector('latex-app').doc.text), null, { timeout: 5000 })
    .catch(async e => { console.log((await app()).text.split('\n').filter(l => /MISRA|Neu/.test(l)).join('\n')); throw e; });
  check(await page.locator('.pp-table tr').count() === 5, 'Zelle geändert, Zeile eingefügt (Tab springt in die nächste Zelle)');
  // Ausrichtung je Zelle (cellAlignDecorations): p{…} → pp-p; neue Spalte (l) ohne Klasse, nach dem Löschen wie vorher
  const aligns = () => page.$$eval('.pp-table tr', rs => rs.map(r => [...r.querySelectorAll('td')].map(td => td.className.replace(/\s+/g, ' ').trim()).join('|')));
  const a0 = await aligns();
  check(a0.length === 5 && a0.every(r => r === 'pp-p|pp-p|pp-p'), `Ausrichtung je Zelle: p-Spalten als Blocksatz ${JSON.stringify(a0[0])}`);
  await page.click('.pp-table tr:nth-child(2) td:nth-child(1)');
  await cmd('Spalte einfügen').click();
  await page.waitForFunction(() => document.querySelectorAll('.pp-table tr:nth-child(2) td').length === 4, null, { timeout: 5000 });
  const a1 = await aligns();
  check(a1.every(r => r === 'pp-p||pp-p|pp-p'), `Spalte eingefügt: Klassen nachgeführt ${JSON.stringify(a1[0])}`);
  await page.click('.pp-table tr:nth-child(2) td:nth-child(2)');
  await cmd('Spalte löschen').click();
  await page.waitForFunction(() => document.querySelectorAll('.pp-table tr:nth-child(2) td').length === 3, null, { timeout: 5000 });
  check((await aligns()).every(r => r === 'pp-p|pp-p|pp-p'), 'Spalte gelöscht: Klassen wie vorher');

  // Tabellen aus den AALE-Papern (test/fixtures/aale-tabellen): \small, >{\raggedright}p, Escapes – als echte Tabellen;
  // eine mit \multicolumn bleibt LaTeX-Block und nennt den Grund im Tooltip
  const aale = ['fcu-1', 'fcu-3'].map(f => readFileSync(fileURLToPath(new URL(`./fixtures/aale-tabellen/${f}.tex`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n'));
  const multi = '\\begin{table}[htbp]\n\\centering\n\\begin{tabular}{ll}\n\\multicolumn{2}{c}{Kopf} \\\\\na & b \\\\\n\\end{tabular}\n\\end{table}';
  const tablesBefore = await page.locator('.pp-table').count();
  await tab('Dokument').click();
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  await page.evaluate(ts => { const d = document.querySelector('latex-app').doc; d.text = d.text.replace('\\section{Literatur}', ts.join('\n\n') + '\n\n\\section{Literatur}'); }, [...aale, multi]);
  await cmd('Bearbeiten').click();
  await page.waitForFunction(n => document.querySelectorAll('.pp-table').length === n, tablesBefore + 2, { timeout: 5000 }).catch(() => {});
  const caps = await page.$$eval('.pp-table', ts => ts.map(t => ({ cap: t.querySelector('.pp-table-caption textarea').value, small: t.querySelector('table').classList.contains('pp-size-small'), rows: t.querySelectorAll('tr').length })));
  check(caps.some(c => c.cap.startsWith('Tests von rto5s') && c.small && c.rows === 10) && caps.some(c => c.cap.startsWith('rto5s im Vergleich') && c.rows === 18), `AALE-Tabellen (\\small, raggedright) als echte Tabellen: ${JSON.stringify(caps.map(c => [c.cap.slice(0, 20), c.small, c.rows]))}`);
  const why = await page.evaluate(() => [...document.querySelectorAll('.pp-raw')].find(b => b.querySelector('textarea')?.value.includes('multicolumn'))?.title ?? null);
  check(why === 'Als LaTeX-Block, weil: \\multicolumn wird nicht unterstützt', `LaTeX-Block nennt den Grund: ${why}`);
  // wieder heraus: die folgenden Schritte erwarten die Tabelle von oben allein
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  await page.evaluate(ts => { const d = document.querySelector('latex-app').doc; d.text = d.text.replace(ts.join('\n\n') + '\n\n', ''); }, [...aale, multi]);
  await cmd('Bearbeiten').click();
  await page.waitForFunction(n => document.querySelectorAll('.pp-table').length === n, tablesBefore, { timeout: 5000 }).catch(() => {});
  const before2 = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled(before2);
  check(!s.problems.some(p => p.severity === 'error'), `Tabelle mit booktabs übersetzt (${s.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')})`);
  if (shots) await page.screenshot({ path: `${shots}/latex-tabelle.png` });
  if (shots) { await cmd('PDF-Vorschau').click(); await page.waitForSelector('.la-pdf-page'); await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/latex-geruest-pdf.png` }); }

  // Deutsche Silbentrennung: Format mit hyph-de-1996 (scripts/tex-format.mjs); aale.sty lädt babel mit ngerman
  check(!/No hyphenation patterns were preloaded for\s+the language `German'/.test(s.log), 'Format bringt deutsche Trennmuster mit');
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  await page.evaluate(() => { const d = document.querySelector('latex-app').doc; d.text = d.text.replace('\\section{Literatur}', '\\showhyphens{Regelungstechnik Silbentrennung Zustandsraumdarstellung}\n\n\\section{Literatur}'); });
  const beforeHy = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled(beforeHy);
  const hy = s.log.replace(/\r?\n/g, '').match(/\[\] \S+ (Re-ge-lungs-tech-nik) (Sil-ben-tren-nung) (Zu-stands-raum-dar-stel-lung)/);
  check(!!hy, `\\showhyphens trennt deutsch: ${hy ? hy.slice(1).join(' ') : s.log.split('\n').filter(l => /Regel|Re-ge/.test(l)).join(' | ')}`);
  await page.evaluate(() => { const d = document.querySelector('latex-app').doc; d.text = d.text.replace(/\\showhyphens\{[^}]*\}\n\n/, ''); });

  // MatPerfekt-Grafiken (E1): Blockschaltbild, Schaltplan und Diagramm aus einem Skript als PDF, verknüpft, aktualisieren
  const ex = f => readFileSync(fileURLToPath(new URL(`../../examples/${f}`, import.meta.url)), 'utf8');
  const plot = t => `var t = new[] { 0.0, 1, 2, 3 };\nPlot(t, new[] { 0.0, 0.6, 0.85, 0.95 }, "y");\nTitle("${t}"); Xlabel("t in s"); Ylabel("Höhe h in cm");\n`;
  const put = (files) => page.evaluate(async fs => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('LaTeX-Test');
    for (const [name, text] of fs) { const w = await (await root.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); }
  }, files);
  const opfs = name => page.evaluate(async n => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('LaTeX-Test'); const parts = n.split('/');
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
    return [...new Uint8Array(await (await (await dir.getFileHandle(parts.at(-1))).getFile()).arrayBuffer())];
  }, name);
  await put([['regelkreis.mpm.json', ex('modelle/pid-regelkreis.mpm.json')], ['teiler.mpsch', ex('schaltungen/01-spannungsteiler.mpsch')], ['sprung.cs', plot('Sprungantwort')]]);
  await page.click('project-explorer button[title="Aktualisieren"]');
  await page.waitForSelector('project-explorer :text("sprung.cs")', { state: 'attached' });
  await cmd('Bearbeiten').click();
  await caretEnd('');
  for (const f of ['regelkreis.mpm.json', 'teiler.mpsch', 'sprung.cs']) {
    await tab('Formatierung').click();
    await cmd('MatPerfekt-Grafik').click();
    await page.click(`dialog[open] [role=option]:has-text("${f}")`);
    await page.click('dialog[open] button:text-is("Weiter")');
    const pdf = `bilder/${f.replace(/\..*$/, '')}${f.endsWith('.cs') ? '-fig1' : ''}.pdf`;
    await page.waitForFunction(p => document.querySelector('latex-app').doc.text.includes(`{${p}}`), pdf, { timeout: 120_000 });
    const bytes = await opfs(`Paper 2/${pdf}`);
    check(String.fromCharCode(...bytes.slice(0, 8)) === '%PDF-1.4' && bytes.length > 800, `${f} → ${pdf} (${bytes.length} Bytes, Vektor-PDF)`);
    if (shots) { await page.evaluate(p => [...document.querySelectorAll('.pp-figure')].find(f => [...f.querySelectorAll('input')].some(i => i.value === p))?.querySelector('img').setAttribute('data-shot', p), pdf); const img = page.locator(`img[data-shot="${pdf}"]`); await img.evaluate(i => i.complete && i.naturalWidth ? 0 : new Promise(r => i.addEventListener('load', r, { once: true }))); await img.screenshot({ path: `${shots}/grafik-${f.replace(/\..*$/, '')}.png` }); }
  }
  const meta = JSON.parse(String.fromCharCode(...await opfs('Paper 2/paper.mppaper.json')));
  check(meta.graphics?.length === 3 && meta.graphics[2].source.kind === 'figure', `Verknüpfungen in paper.mppaper.json: ${meta.graphics?.map(g => g.source.kind).join(', ')}`);
  const fig1 = await opfs('Paper 2/bilder/sprung-fig1.pdf');
  await put([['sprung.cs', plot('Neuer Titel mit längerem Text')]]);
  await cmd('Aktualisieren').click();
  let fig2 = fig1;
  for (let i = 0; i < 100 && fig2.length === fig1.length; i++) { await page.waitForTimeout(300); fig2 = await opfs('Paper 2/bilder/sprung-fig1.pdf'); }
  check(fig2.length !== fig1.length, `Grafiken aktualisieren: Skript lief noch einmal (${fig1.length} → ${fig2.length} Bytes)`);
  const before3 = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled(before3);
  check(!s.problems.some(p => p.severity === 'error'), `Paper mit drei MatPerfekt-Grafiken übersetzt (${s.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')})`);
  if (shots) { await cmd('PDF-Vorschau').click(); await page.waitForSelector('.la-pdf-page'); await page.waitForTimeout(800); await page.screenshot({ path: `${shots}/latex-grafiken.png` }); }

  // Skript → Paper: Paper.Value, Paper.Table, Paper.Figure (Api/Paper.cs), Marke mit Wert, „Aktualisieren“
  const auswertung = kp => `var G = Tf([2], [1, 0.8, 1]);\nPaper.Value("Kp", ${kp}, "%.1f");\nPaper.Value("Gs", Latex(G));\n` +
    `Paper.Table("pole", new Matrix(new double[,] { { -0.4, 0.92 }, { -0.4, -0.92 } }), new[] { "Re", "Im" }, "Pole der Strecke");\nStep(G); Title("Sprung");\nPaper.Figure("sprungantwort");\n`;
  const text = async name => String.fromCharCode(...await opfs(name).catch(() => []));
  const until = async (name, test) => { for (let i = 0; i < 400; i++) { const t = new TextDecoder().decode(new Uint8Array(await opfs(name).catch(() => []))); if (test(t)) return t; await page.waitForTimeout(300); } throw new Error(`${name}: Zustand nicht erreicht`); };
  await put([['auswertung.cs', auswertung('1.8')]]);
  await page.click('project-explorer button[title="Aktualisieren"]');
  await page.dblclick('project-explorer :text-is("auswertung.cs")');
  await page.waitForSelector('doc-tabs .dt.active[title$="auswertung.cs"]');
  await page.keyboard.press('F5');
  const werte = await until('Paper 2/werte.tex', t => t.includes('\\Kp'));
  check(werte.includes('\\newcommand{\\Kp}{1{,}8} % auswertung.cs') && werte.includes('\\newcommand{\\Gs}{\\frac{2}{s^{2}+0{,}8\\,s+1}}'), 'Paper.Value schreibt werte.tex (Dezimalkomma, Latex(G))');
  check((await text('Paper 2/tabellen/pole.tex')).includes('\\label{tab:pole}') && (await text('Paper 2/bilder/sprungantwort.pdf')).startsWith('%PDF'), 'Paper.Table → tabellen/pole.tex, Paper.Figure → bilder/sprungantwort.pdf');
  await page.click('doc-tabs .dt[title$="Paper 2/paper.tex"]');
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  const s2 = await app();
  check(s2.text.includes('\\input{werte}') && JSON.parse(await text('Paper 2/paper.mppaper.json')).scripts?.includes('auswertung.cs'), 'paper.tex bindet werte.tex ein, Skript im Paper vermerkt');
  await page.evaluate(() => { const d = document.querySelector('latex-app').doc; d.text = d.text.replace('\\section{Literatur}', 'Verstärkung $K_p = \\Kp$, Strecke $G(s) = \\Gs$, Tabelle~\\ref{tab:pole}.\n\n\\input{tabellen/pole}\n\n\\section{Literatur}'); });
  await cmd('Bearbeiten').click();
  await caretEnd('');
  await tab('Formatierung').click();
  await cmd('Wert').click();
  await page.click('dialog[open] [role=option]:has-text("Kp")');
  await page.click('dialog[open] button:text-is("Einfügen")');
  await page.waitForSelector('.pp-value');
  const kpText = await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\Kp{}'), null, { timeout: 5000 }).then(() => true, () => false);
  check(await page.textContent('.pp-value') === '1,8' && kpText, 'LaTeX ▸ Wert setzt \\Kp{} ein, „Bearbeiten“ zeigt 1,8');
  const katexOk = await page.evaluate(() => [...document.querySelectorAll('.pp-math_inline')].some(m => m.textContent.includes('1,8') && !m.classList.contains('pp-math-error')));
  check(katexOk, 'Formel $K_p = \\Kp$ zeigt den Wert');
  await put([['auswertung.cs', auswertung('2.4')]]);
  await cmd('Aktualisieren').click();
  await page.waitForFunction(() => document.querySelector('.pp-value')?.textContent === '2,4', null, { timeout: 120_000 });
  check(true, 'Aktualisieren: Skript lief noch einmal, Marke zeigt 2,4');
  // Wertliste: aktuell nach dem Lauf, „veraltet“ nach einer Änderung am Skript, wieder aktuell nach „Aktualisieren“
  await cmd('Wertliste').click();
  await page.waitForSelector('latex-app .la-values tr[data-value="Kp"].la-v-ok', { timeout: 10_000 });
  const vl = await page.$$eval('latex-app .la-values tbody tr', rs => rs.map(r => [...r.children].map(c => c.textContent.trim()).join('|')));
  check(vl.some(r => r.startsWith('\\Kp|2,4|auswertung.cs|') && r.endsWith('|2×')) && vl.some(r => r.startsWith('\\Gs|')), `Wertliste: Wert, Quelle, Stand, Verwendung ${JSON.stringify(vl[0])}`);
  await put([['auswertung.cs', auswertung('2.4') + '// geändert\n']]);
  await page.waitForSelector('latex-app .la-values tr[data-value="Kp"].la-v-stale', { timeout: 15_000 }).then(() => check(true, 'Wertliste: Skript geändert → „veraltet“'), () => check(false, 'Wertliste: Skript geändert → „veraltet“'));
  await page.click('latex-app .la-values-head button:text-is("Aktualisieren")');
  await page.waitForSelector('latex-app .la-values tr[data-value="Kp"].la-v-ok', { timeout: 120_000 }).then(() => check(true, 'Wertliste: nach „Aktualisieren“ wieder aktuell'), () => check(false, 'Wertliste: nach „Aktualisieren“ wieder aktuell'));
  await cmd('Wertliste').click();
  const before4 = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await tab('Dokument').click();
  await cmd('Übersetzen').click();
  s = await compiled(before4);
  check(!s.problems.some(p => p.severity === 'error') && s.log.includes('tabellen/pole.tex') && s.log.includes('werte.tex'), `Paper mit Werten und Tabelle übersetzt (${s.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')})`);
  if (shots) { await cmd('PDF-Vorschau').click(); await page.waitForSelector('.la-pdf-page'); await page.waitForTimeout(800); await page.screenshot({ path: `${shots}/latex-werte.png` }); }

  // Änderungen von außen (project/watch.ts): paper.tex, literatur.bib und ein neues Bild ändert ein anderes Programm
  await cmd('Bearbeiten').click();
  await page.click('.pp-doc');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => !document.querySelector('latex-app').doc.dirty, null, { timeout: 10_000 });
  await page.waitForTimeout(2500); // Wächter kennt den gespeicherten Stand
  const outside = (files) => page.evaluate(async fs => {
    for (const [name, text] of fs) {
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('LaTeX-Test'); const parts = name.split('/');
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const w = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable(); await w.write(text); await w.close();
    }
  }, files);
  const utf8 = async name => new TextDecoder().decode(new Uint8Array(await opfs(name)));
  const texNow = await utf8('Paper 2/paper.tex'), bibNow = await utf8('Paper 2/literatur.bib');
  const beforeExt = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await outside([['Paper 2/paper.tex', texNow.replace('\\section{Einleitung}', '\\section{Einleitung}\n\nDieser Satz kam von außen.')],
    ['Paper 2/literatur.bib', bibNow + '\n@misc{aussen2026,\n  title = {Von außen},\n  year = {2026}\n}\n'], ['Paper 2/bilder/von-aussen.png', 'x']]);
  await page.waitForFunction(() => document.querySelector('.pp-doc')?.textContent.includes('Dieser Satz kam von außen.'), null, { timeout: 10_000 });
  s = await app();
  check(s.text.includes('Dieser Satz kam von außen.') && !(await page.evaluate(() => document.querySelector('latex-app').doc.dirty)), 'paper.tex von außen geändert: „Bearbeiten“ zeigt den neuen Text, gilt als gespeichert');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.bib?.text.includes('aussen2026'), null, { timeout: 10_000 });
  check(true, 'literatur.bib von außen geändert: neu geladen');
  await page.waitForSelector('project-explorer [data-file="Paper 2/bilder/von-aussen.png"]', { state: 'attached', timeout: 10_000 });
  check(true, 'neues Bild von außen erscheint in der Dateiliste');
  s = await compiled(beforeExt);
  // Autovervollständigung im Quelltext: \cite{ bietet die Literatur an
  await cmd('Quelltext').click();
  await page.waitForSelector('latex-app .la-monaco .monaco-editor');
  await page.evaluate(() => { const a = document.querySelector('latex-app'); const m = a.monaco.getModel(); const l = m.getLineCount(); a.monaco.setPosition({ lineNumber: l, column: m.getLineMaxColumn(l) }); a.monaco.focus(); });
  await page.keyboard.press('Enter');
  await page.keyboard.type('\\cite{au');
  await page.waitForSelector('latex-app .suggest-widget .monaco-list-row', { timeout: 5000 });
  const sug = await page.locator('latex-app .suggest-widget .monaco-list-row').allTextContents();
  check(sug.some(t => t.includes('aussen2026')), `Autovervollständigung \\cite{: ${sug.join(' | ').slice(0, 120)}`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\cite{aussen2026'), null, { timeout: 3000 });
  check(true, 'Vorschlag übernommen: \\cite{aussen2026');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  // Tastenkürzel im Quelltext: Strg+B legt \textbf{} um die Auswahl
  await page.keyboard.type('fettwort');
  await page.evaluate(() => { const e = document.querySelector('latex-app').monaco; const p = e.getPosition(); e.setSelection({ startLineNumber: p.lineNumber, startColumn: p.column - 8, endLineNumber: p.lineNumber, endColumn: p.column }); });
  await page.keyboard.press('Control+b');
  { const t = await page.evaluate(() => document.querySelector('latex-app').doc.text); const i = t.indexOf('fettwort'); check(t.includes('\\textbf{fettwort}'), `Strg+B im Quelltext: \\textbf{fettwort} ${JSON.stringify(t.slice(i - 30, i + 20))}`); }
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  const beforeKey = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt);
  await page.keyboard.press('Control+Enter');
  await compiled(beforeKey);
  check(true, 'Strg+Enter übersetzt');

  // SyncTeX: Strg+Umschalt+F zeigt die Zeile im PDF, Doppelklick dort springt zurück in den Quelltext
  const syncLine = await page.evaluate(() => {
    const a = document.querySelector('latex-app'), lines = a.doc.text.split('\n');
    const l = lines.findIndex(x => x.startsWith('\\section{')) + 1;
    a.monaco.setPosition({ lineNumber: l, column: 3 }); a.monaco.focus(); return l;
  });
  await page.keyboard.press('Control+Shift+f');
  const mark = page.locator('latex-app .la-sync-mark');
  await mark.waitFor({ timeout: 10_000 });
  const box = await mark.boundingBox(), pane = await page.locator('latex-app .la-pdf').boundingBox();
  check(box && pane && box.y > pane.y && box.y < pane.y + pane.height, `Strg+Umschalt+F: Zeile ${syncLine} im PDF markiert und sichtbar`);
  await page.mouse.dblclick(box.x + 120, box.y + box.height / 2 + 4);
  await page.waitForFunction(() => document.querySelector('latex-app .la-monaco')?.offsetParent, null, { timeout: 5000 });
  const back = await page.evaluate(() => document.querySelector('latex-app').monaco.getPosition().lineNumber);
  check(Math.abs(back - syncLine) <= 1, `Doppelklick ins PDF: zurück in Zeile ${back} (erwartet ${syncLine})`);

  // Workspace ▸ Rechtsklick ▸ „Ins Paper …“: Wert mit Einheit und Tabelle, an der Schreibmarke im Quelltext
  await page.evaluate(() => { const a = document.querySelector('latex-app'); const m = a.monaco.getModel(); const l = m.getLineCount(); a.monaco.setPosition({ lineNumber: l, column: m.getLineMaxColumn(l) }); });
  await page.evaluate(() => window.mp.command('var Tsoll = 2.5; var Pole = new Matrix(new double[,] { { 1, 2 }, { 3, 4 } });'));
  if (!await page.locator('output-panel .ws').isVisible().catch(() => false)) await page.click('.op-bar [data-tab=out]');
  await page.waitForSelector('output-panel tr[data-var="Pole"]', { timeout: 60_000 });
  await page.locator('output-panel tr[data-var="Tsoll"]').click({ button: 'right' });
  await page.click('.ws-menu button:text-is("Ins Paper …")');
  await page.waitForSelector('dialog.ins-paper-dialog');
  check(await page.inputValue('dialog.ins-paper-dialog input[name=name]') === 'Tsoll', 'Ins Paper: Dialog schlägt den Makronamen vor');
  await page.fill('dialog.ins-paper-dialog input[name=unit]', 's');
  await page.click('dialog.ins-paper-dialog button:text-is("Einfügen")');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\Tsoll{}'), null, { timeout: 30_000 }).catch(() => {});
  const ins = await page.evaluate(() => ({ text: document.querySelector('latex-app').doc.text, out: document.querySelector('output-panel').textContent }));
  const werteIns = await utf8('Paper 2/werte.tex').catch(() => '');
  check(ins.out.includes('Paper.Value("Tsoll", Tsoll, null, "s");') && werteIns.includes('\\newcommand{\\Tsoll}{2{,}5\\,\\textnormal{s}}') && ins.text.includes('\\Tsoll{}'),
    `Ins Paper: Befehl im Command Window, werte.tex, \\Tsoll{} an der Schreibmarke ${werteIns.split('\n').find(l => l.includes('Tsoll')) ?? ''}`);
  await page.locator('output-panel tr[data-var="Pole"]').click({ button: 'right' });
  await page.click('.ws-menu button:text-is("Ins Paper …")');
  await page.waitForSelector('dialog.ins-paper-dialog');
  check(await page.inputValue('dialog.ins-paper-dialog select[name=kind]') === 'table' && await page.locator('dialog.ins-paper-dialog input[name=unit]').isHidden(), 'Ins Paper: Matrix zuerst als Tabelle, ohne Einheit');
  await page.fill('dialog.ins-paper-dialog input[name=caption]', 'Pole');
  await page.click('dialog.ins-paper-dialog button:text-is("Einfügen")');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\input{tabellen/Pole}'), null, { timeout: 30_000 }).catch(() => {});
  const tabTex = await utf8('Paper 2/tabellen/Pole.tex').catch(() => '');
  check(tabTex.includes('\\caption{Pole}') && (await page.evaluate(() => document.querySelector('latex-app').doc.text)).includes('\\input{tabellen/Pole}'), 'Ins Paper: Tabelle tabellen/Pole.tex, \\input an der Schreibmarke');
  // Kommentare (todonotes, paper/todo.ts): Strg+Umschalt+X fragt den Namen, Sprechblase am Rand, abhaken, PDF mit/ohne, Liste, löschen
  await page.evaluate(() => localStorage.removeItem('matperfekt.autor'));
  await tab('Dokument').click();
  await cmd('Bearbeiten').click();
  // Schreibmarke ans Ende des ersten Absatzes mit Text (der Text hat sich oben „von außen“ geändert)
  await caretEnd((await page.$$eval('.pp-doc > p', ps => ps.map(p => p.textContent).find(t => t.trim().length > 10))).slice(0, 8));
  await page.keyboard.press('Control+Shift+x');
  await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', 'Klaus Test');
  await page.click('dialog[open] button:text-is("Übernehmen")');
  await page.waitForFunction(() => document.activeElement?.classList.contains('pp-bubble-text'), null, { timeout: 5000 });
  await page.keyboard.type('Quelle ergänzen');
  await page.waitForFunction(() => /\\todo\[author=\{Klaus Test, \d\d\.\d\d\.\d{4}\}\]\{Quelle ergänzen\}/.test(document.querySelector('latex-app').doc.text), null, { timeout: 5000 });
  { const t = await page.evaluate(() => document.querySelector('latex-app').doc.text);
    check(t.includes('\\usepackage[textsize=tiny]{todonotes}') && t.includes('\\setlength{\\marginparwidth}{16mm}') && t.indexOf('todonotes') < t.indexOf('\\begin{document}'), 'Kommentar angelegt: \\todo[author={Klaus Test, Datum}]{…}, todonotes mit Randbreite für AALE in der Präambel'); }
  const geo = await page.evaluate(() => { const b = document.querySelector('.pp-bubble').getBoundingClientRect(), sh = document.querySelector('.la-sheet').getBoundingClientRect(), m = document.querySelector('.pp-todo').getBoundingClientRect(); return { left: b.left - sh.right, dy: Math.abs(b.top - m.top), who: document.querySelector('.pp-bubble-who').textContent }; });
  check(geo.left > 0 && geo.dy < 30 && geo.who.startsWith('Klaus Test · '), `Sprechblase rechts neben dem Blatt auf Höhe der Marke (${JSON.stringify(geo)})`);
  if (shots) await page.screenshot({ path: `${shots}/latex-kommentar.png` });
  await page.waitForFunction(() => document.querySelector('.la-bar .la-todo')?.textContent === '1 offener Kommentar', null, { timeout: 5000 });
  check(true, 'Leiste: 1 offener Kommentar');
  const pdfText = () => page.evaluate(() => document.querySelector('latex-app').pageTexts.join(' '));
  let sc, beforeTodo = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt ?? 0);
  await cmd('Übersetzen').click();
  sc = await compiled(beforeTodo);
  check(!sc.problems.some(p => p.severity === 'error') && /todonotes\.sty/.test(sc.log) && sc.checks.some(p => p.message.startsWith('1 offener Kommentar')), `mit todonotes übersetzt, Prüfung meldet den offenen Kommentar ${sc.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')}`);
  await cmd('PDF-Vorschau').click();
  await page.waitForFunction(() => document.querySelector('latex-app').pageTexts.join(' ').includes('quelleergänzen'), null, { timeout: 30_000 }).catch(() => {});
  { const t = await pdfText(), i = t.indexOf('quelle'); check(t.includes('quelleergänzen'), `Kommentar steht im PDF ${t.includes('quelleergänzen') ? '' : JSON.stringify(t.slice(Math.max(0, i - 40), i + 60))}`); }
  await cmd('Bearbeiten').click();
  await page.click('.pp-bubble .pp-bubble-done input');
  await page.waitForFunction(() => /\\todo\[author=\{Klaus Test, [\d.]+\},color=green!20\]\{Quelle ergänzen\}/.test(document.querySelector('latex-app').doc.text), null, { timeout: 5000 });
  check(await page.locator('.pp-bubble.pp-done').count() === 1 && await page.locator('.la-bar .la-todo').count() === 0, 'abgehakt: color=green!20, Blase erledigt, keine offenen Kommentare');
  beforeTodo = await page.evaluate(() => document.querySelector('latex-app').doc.pdfAt ?? 0);
  await cmd('Kommentare im PDF').click();
  sc = await compiled(beforeTodo);
  check(sc.text.includes('\\usepackage[disable,textsize=tiny]{todonotes}') && !sc.problems.some(p => p.severity === 'error'), 'PDF ohne Kommentare: todonotes mit Option disable');
  await cmd('PDF-Vorschau').click();
  await page.waitForFunction(() => !document.querySelector('latex-app').pageTexts.join(' ').includes('quelleergänzen'), null, { timeout: 30_000 }).catch(() => {});
  check(!(await pdfText()).includes('quelleergänzen'), 'Kommentar fehlt im PDF');
  await cmd('Bearbeiten').click();
  await cmd('Kommentare im PDF').click();
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('\\usepackage[textsize=tiny]{todonotes}'), null, { timeout: 5000 });
  check(true, 'wieder im PDF: Option disable entfernt');
  await page.locator('.rb-cmd', { has: page.locator('.rb-label', { hasText: /^Alle Kommentare/ }) }).click();
  await page.waitForSelector('dialog[open] [role=option]');
  check((await page.textContent('dialog[open]')).includes('Quelle ergänzen') && (await page.textContent('dialog[open]')).includes('Erledigt'), 'Liste aller Kommentare mit Status');
  await page.click('dialog[open] [role=option]:has-text("Quelle ergänzen")');
  await page.click('dialog[open] button:text-is("Hinspringen")');
  await page.waitForFunction(() => document.activeElement?.classList.contains('pp-bubble-text'), null, { timeout: 5000 });
  check(true, 'Sprung aus der Liste: Sprechblase bearbeitbar');
  await page.click('.pp-bubble .pp-bubble-del');
  await page.waitForFunction(() => !document.querySelector('latex-app').doc.text.includes('\\todo'), null, { timeout: 5000 });
  check(await page.locator('.pp-bubble').count() === 0, 'Kommentar gelöscht');
  // Zwischenablage (paper/clipboard.ts): echte Zwischenablage des Browsers, Kopieren/Einfügen in „Bearbeiten“ verlustfrei,
  // text/plain ist LaTeX (Einfügen im Quelltext), Ausschneiden ist ein Rückgängig-Schritt, Word-HTML und Bilder einfügen
  const CLIP = String.raw`\section{Zwischenablage}\label{sec:clip}

Clip \textbf{fett}, \emph{kursiv}, \underline{unter}, \texttt{code}, H\textsubscript{2}O, $x^2$, Gleichung~\eqref{eq:clip}, Zitat~\cite{test2026},
Hinweis\todo[author={Klaus Test, 17.12.2026},color=green!20]{Clip-Kommentar} und \LaTeX{}.

\begin{equation}\label{eq:clip}
  y = k x
\end{equation}

\begin{figure}[htbp]
  \centering
  \includegraphics[width=0.5\linewidth]{bilder/clip}
  \caption{Clip-Bild}
  \label{fig:clip}
\end{figure}

\begin{table}[htbp]
  \centering
  \small
  \caption{Clip-Tabelle}
  \label{tab:clip}
  \begin{tabular}{l|r}
    \textbf{A} & $b$ \\
    1 & 2 \\
  \end{tabular}
\end{table}

% Clip-Notiz

Clip-Ende.`;
  const docText = () => page.evaluate(() => document.querySelector('latex-app').doc.text);
  const count = (t, x) => t.split(x).length - 1;
  await cmd('Quelltext').click();
  await page.evaluate(clip => { const m = document.querySelector('latex-app').monaco, model = m.getModel(), line = model.findMatches('\\end{document}', false, false, true, null, false)[0].range.startLineNumber;
    m.executeEdits('e2e', [{ range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 }, text: clip + '\n\n' }]); }, CLIP);
  await page.waitForFunction(c => document.querySelector('latex-app').doc.text.includes(c), CLIP, { timeout: 5000 });
  await cmd('Bearbeiten').click();
  await page.waitForSelector('.pp-doc h2:has-text("Zwischenablage")');
  /** DOM-Auswahl von der Überschrift „Zwischenablage“ bis zum Ende von „Clip-Ende.“ (wie mit der Maus) */
  const selectClip = () => page.evaluate(() => {
    const h = [...document.querySelectorAll('.pp-doc > h2')].find(x => x.textContent.startsWith('Zwischenablage'));
    const ends = [...document.querySelectorAll('.pp-doc > p')].filter(x => x.textContent === 'Clip-Ende.');
    const r = document.createRange(); r.setStart(h, 0); r.setEnd(ends[0], ends[0].childNodes.length);
    document.querySelector('.pp-doc').focus(); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  });
  const clipboard = () => page.evaluate(async () => { const out = {}; for (const it of await navigator.clipboard.read()) for (const t of it.types) out[t] = await (await it.getType(t)).text(); return out; });
  await selectClip();
  await page.keyboard.press('Control+c');
  const cb = await clipboard();
  check(cb['text/plain'] === CLIP, `Kopieren: text/plain ist der LaTeX-Quelltext ${cb['text/plain'] === CLIP ? '' : JSON.stringify(cb['text/plain']?.slice(0, 300))}`);
  check(/data-pp="figure"/.test(cb['text/html'] ?? '') && /data-pp="todo"/.test(cb['text/html'] ?? '') && /<table/.test(cb['text/html'] ?? ''), 'Kopieren: text/html mit Abbildung, Kommentar, Tabelle');
  const beforeClip = await docText();
  await caretEnd('Clip-Ende.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await page.waitForFunction(c => document.querySelector('latex-app').doc.text.split(c).length - 1 === 2, CLIP, { timeout: 5000 }).catch(() => {});
  { const t = await docText(); check(count(t, CLIP) === 2, `Einfügen in „Bearbeiten“: Überschrift, Formatierung, Formeln, Zitat, Verweis, Kommentar, Gleichung, Abbildung, Tabelle (\\small), Kommentarzeile – LaTeX zeichengleich (${count(t, CLIP)}×) ${count(t, CLIP) === 2 ? '' : JSON.stringify(t.slice(t.lastIndexOf('Clip-Ende.') - 50))}`); }
  check(await page.locator('.pp-bubble').count() === 2, 'eingefügter Kommentar hat seine Sprechblase');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  await page.waitForFunction(b => document.querySelector('latex-app').doc.text === b, beforeClip, { timeout: 5000 }).catch(() => {});
  check(await docText() === beforeClip, 'Rückgängig nimmt das Einfügen zurück');
  // Ausschneiden: ein Schritt, rückgängig bringt alles zurück
  await selectClip();
  await page.keyboard.press('Control+x');
  await page.waitForFunction(() => !document.querySelector('latex-app').doc.text.includes('Clip-Kommentar'), null, { timeout: 5000 }).catch(() => {});
  check(!(await docText()).includes('bilder/clip'), 'Ausschneiden entfernt den Bereich');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(b => document.querySelector('latex-app').doc.text === b, beforeClip, { timeout: 5000 }).catch(() => {});
  check(await docText() === beforeClip, 'Ausschneiden ist ein Rückgängig-Schritt');
  // Einfügen im Quelltext: das LaTeX aus der Zwischenablage
  await cmd('Quelltext').click();
  await page.evaluate(() => { const m = document.querySelector('latex-app').monaco, line = m.getModel().findMatches('\\end{document}', false, false, true, null, false)[0].range.startLineNumber; m.setPosition({ lineNumber: line, column: 1 }); m.focus(); });
  await page.keyboard.press('Control+v');
  await page.waitForFunction(c => document.querySelector('latex-app').doc.text.split(c).length - 1 === 2, CLIP, { timeout: 5000 }).catch(() => {});
  check(count(await docText(), CLIP) === 2, 'Einfügen im Quelltext ergibt das LaTeX');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(b => document.querySelector('latex-app').doc.text === b, beforeClip, { timeout: 5000 }).catch(() => {});
  // Word-HTML und LaTeX-Text von außen
  await cmd('Bearbeiten').click();
  await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob(['<p>Aus Word: <b>fett</b> und <i>schräg</i></p><ul><li>Punkt</li></ul>'], { type: 'text/html' }), 'text/plain': new Blob(['Aus Word: fett und schräg'], { type: 'text/plain' }) })]));
  await caretEnd('Clip-Ende.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('Aus Word: \\textbf{fett} und \\emph{schräg}'), null, { timeout: 5000 }).catch(() => {});
  { const t = await docText(); check(t.includes('Aus Word: \\textbf{fett} und \\emph{schräg}') && /\\begin\{itemize\}\s*\\item Punkt/.test(t), 'HTML aus Word: fett, kursiv, Liste'); }
  await page.evaluate(() => navigator.clipboard.writeText('Aus Overleaf: \\textbf{dick} mit $a_1$'));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await page.waitForFunction(() => document.querySelector('latex-app').doc.text.includes('Aus Overleaf: \\textbf{dick} mit $a_1$'), null, { timeout: 5000 }).catch(() => {});
  check((await docText()).includes('Aus Overleaf: \\textbf{dick} mit $a_1$'), 'LaTeX-Text von außen: durch den Parser (fett, Formel)');
  // Bild aus der Zwischenablage → bilder/, Abbildung an der Schreibmarke
  await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 8; c.getContext('2d').fillRect(0, 0, 4, 4);
    const png = await new Promise(r => c.toBlob(r, 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); });
  const figs = count(await docText(), '\\includegraphics');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await page.waitForFunction(n => document.querySelector('latex-app').doc.text.split('\\includegraphics').length - 1 > n, figs, { timeout: 10_000 }).catch(() => {});
  { const t = await docText(), m = /\\includegraphics(\[[^\]]*\])?\{(bilder\/[^}]+)\}/g, all = [...t.matchAll(m)].map(x => x[2]); check(all.length > figs && all.some(f => !/clip|aufbau/.test(f)), `Bild aus der Zwischenablage als Abbildung in bilder/ (${all.join(', ')})`); }
  // Zweites Fenster: Laufzeit schon im Browser → sofort „bereit“, ohne Laden
  if (dev) {
    const page2 = await context.newPage();
    await page2.goto(`http://localhost:${port}/`);
    const st = await page2.evaluate(async () => { const m = await import('/src/paper/tex-engine.ts'); const cached = await m.texCached(); await new Promise(r => setTimeout(r, 50)); return { cached, state: m.texStatus().state }; });
    check(st.cached && st.state === 'ready', `TeX Live im Cache: sofort bereit (${JSON.stringify(st)})`);
    await page2.close();
  }
  check(!s.problems.some(p => p.severity === 'error') && s.text.includes('von außen'), `nach der Änderung von außen neu übersetzt ${s.problems.filter(p => p.severity === 'error').map(p => p.message).join('; ')}`);
} catch (e) {
  check(false, e.message);
  if (shots) await page.screenshot({ path: `${shots}/latex-fehler.png` }).catch(() => {});
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
