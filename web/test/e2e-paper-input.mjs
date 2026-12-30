// LaTeX-Editor: \input-Bilder mit Vorschau, Legende unter der tabular, \glqq/\grqq als Zeichen; der Quelltext bleibt.
// node test/e2e-paper-input.mjs [--dev]; SHOT=<Ordner> legt Bildschirmfotos ab, PAPER_DIR=<Ordner mit .tex und Bildern> nimmt ein anderes Paper (nur Ansicht).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const table = readFileSync(new URL('./fixtures/aale-tabellen/fcu-6.tex', import.meta.url), 'utf8');
const TEX = String.raw`\documentclass{article}
\usepackage{graphicx,tikz,booktabs}
\title{Regler mit 400\,MHz}
\begin{document}
Die \glqq o\grqq{} im Namen, siehe Bild~\ref{fig:a}.

\input{fig_a}
\input{fig_b}

\input{werte2}

\begin{figure}[htbp]
  \centering
  \input{fig_b}
  \caption{Eigene Unterschrift bei 5\,V.}
  \label{fig:c}
\end{figure}

${table}

\begin{table}[htbp]
  \centering
  \caption{Vergleich (NUCLEO-H743ZI, 400\,MHz, Caches an; Takte: Mittel aus 1000 Läufen; alle Programme mit derselben Optimierung übersetzt und auf derselben Platine gemessen)}
  \label{tab:mhz}
  \begin{tabular}{ll}
    \toprule
    a & b \\
    \bottomrule
  \end{tabular}
\end{table}

Text danach.
\end{document}
`;
const fig = (c, l) => String.raw`\begin{figure}[htbp]\centering
\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}
\caption{${c}}\label{${l}}
\end{figure}
`;
const b64 = s => Buffer.from(s).toString('base64');
const other = process.env.PAPER_DIR, shot = process.env.SHOT;
const walk = (d, pre = '') => readdirSync(d).flatMap(f => (statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`, `${pre}${f}/`) : /\.(tex|bib|sty|jpe?g|png|pdf)$/i.test(f) ? [[pre + f, readFileSync(`${d}/${f}`).toString('base64')]] : []));
const files = other ? walk(other) : [['test.tex', b64(TEX)], ['fig_a.tex', b64(fig('Signalfluss mit $\\downarrow$.', 'fig:a'))], ['fig_b.tex', b64(fig('Versorgung.', 'fig:b'))], ['werte2.tex', b64('\\newcommand{\\Kp}{2}\n')]];
const name = other ? process.env.PAPER ?? 'AALE2027_FCU.tex' : 'test.tex';

const dev = process.argv.includes('--dev'), port = 4197;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const text = () => page.evaluate(() => { const a = document.querySelector('latex-app'); a.flush?.(); return a.doc.text; });
const snap = async (loc, f) => { if (shot) { await loc.scrollIntoViewIfNeeded(); await loc.screenshot({ path: `${shot}/${f}.png` }); } };

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Input-Test', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async ([fs, draw]) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Input-Test', { create: true });
    const write = async (path, data) => {
      const parts = path.split('/'), f = parts.pop();
      let d = root;
      for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(f, { create: true })).createWritable(); await w.write(data); await w.close();
    };
    for (const [n, b] of fs) await write(n, Uint8Array.from(atob(b), c => c.charCodeAt(0)));
    if (!draw) return;
    const c = new OffscreenCanvas(600, 200), g = c.getContext('2d');
    g.fillStyle = '#94a3b8'; g.fillRect(0, 0, 600, 200);
    await write('fig_a.png', await c.convertToBlob());
    await write('bilder/fig_b.png', await c.convertToBlob());
  }, [files, !other]);
  await page.click('start-page .sp-main');
  await page.waitForSelector(`project-explorer [data-file="${name}"]`, { timeout: 15_000 });
  await page.dblclick(`project-explorer [data-file="${name}"]`);
  await page.waitForSelector('latex-app:not([hidden]) .pp-table', { timeout: 30_000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.pp-input img')].filter(i => i.naturalWidth > 0).length >= 2, null, { timeout: 20_000 }).catch(() => {});
  const block = page.locator('.pp-raw.pp-has-inputs').first();
  check(await page.locator('.pp-input img').count() >= 2, `${await page.locator('.pp-input img').count()} Vorschaubilder aus \\input`);
  check(!await block.locator('textarea').isVisible(), 'Quelltext der \\input-Zeilen ist zugeklappt');
  check((await page.locator('.pp-glyph').allTextContents()).join('').startsWith('„“'), 'Anführungszeichen erscheinen als Zeichen');
  check(await page.locator('.pp-table-note').count() >= 1, `Legende: ${(await page.locator('.pp-table-note > div').first().innerText().catch(() => '')).slice(0, 90)}`);
  await snap(block, 'input');
  await snap(page.locator('.pp-table', { has: page.locator('.pp-table-note') }).first(), 'tabelle');
  await snap(page.locator('.pp-table-note').first(), 'legende');
  await snap(page.locator('p', { has: page.locator('.pp-glyph') }).first(), 'zeichen');

  if (!other) {
    check(await text() === TEX, 'Quelltext nach dem Öffnen zeichengenau gleich');
    check(await page.locator('.pp-figure').count() === 1 && await page.locator('.pp-figure img').evaluate(i => i.naturalWidth) === 600, 'figure mit \\input: Vorschau und eigene Unterschrift');
    check(await page.locator('.pp-raw:not(.pp-has-inputs) textarea').evaluateAll(t => t.some(x => x.value === '\\input{werte2}')), '\\input ohne Bild bleibt LaTeX-Block');
    await block.locator('button').click();
    check(await block.locator('textarea').isVisible(), 'LaTeX klappt den Quelltext auf');
    await block.locator('textarea').fill('\\input{fig_a}');
    await page.waitForFunction(() => document.querySelectorAll('.pp-input').length === 1);
    check(await block.locator('textarea').isVisible(), 'Beim Schreiben bleibt der Quelltext offen');
    await block.locator('textarea').fill('\\input{fig_a}\n\\input{fig_b}');
    // Kurze LaTeX-Texte (tex-field.ts): \\, als schmales Leerzeichen, mit Umbruch; Klick zeigt den LaTeX-Text
    const cap = page.locator('.pp-table-caption .pp-tex').last(), out = cap.locator('.pp-tex-out');
    check((await out.textContent()).includes('400\u202fMHz') && !(await out.textContent()).includes('\\'), `Tabellenunterschrift gesetzt: ${await out.textContent()}`);
    check(await out.evaluate(e => e.scrollWidth <= e.clientWidth && e.clientHeight > 2 * parseFloat(getComputedStyle(e).fontSize)), 'Lange Unterschrift bricht um und ist ganz zu sehen');
    check((await page.locator('.pp-figure-caption .pp-tex-out').first().textContent()).includes('5\u202fV'), 'Bildunterschrift gesetzt');
    check((await page.locator('.pp-front-title .pp-tex-out').textContent()) === 'Regler mit 400\u202fMHz', 'Titel gesetzt');
    await snap(page.locator('.pp-table').last(), 'unterschrift');
    await snap(page.locator('.pp-figure').first(), 'bild');
    await snap(page.locator('.pp-front').first(), 'titelei');
    await out.click();
    check((await cap.locator('textarea').inputValue()).includes('400\\,MHz') && await cap.locator('textarea').isVisible(), 'Klick zeigt den LaTeX-Text');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' mit 3\\,V');
    await snap(page.locator('.pp-table').last(), 'unterschrift-bearbeiten');
    await page.keyboard.press('Enter');
    check((await out.textContent()).endsWith('mit 3\u202fV') && await out.isVisible(), 'Enter schließt, Text wieder gesetzt');
    check((await text()).includes('400\\,MHz, Caches') && (await text()).includes('gemessen) mit 3\\,V}') && !(await text()).includes('\u202f'), 'Quelltext behält \\,');
    await page.locator('.pp-front-title .pp-tex-out').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' neu');
    await page.keyboard.press('Escape');
    check((await text()).includes('\\title{Regler mit 400\\,MHz neu}'), 'Titel bearbeitet, \\, bleibt');
    const note = page.locator('.pp-table-note');
    await note.locator('> div').click();
    await note.locator('textarea').press('End');
    await page.keyboard.type(' Neu');
    await page.keyboard.press('Escape');
    check(/ Neu$/.test(await note.locator('> div').innerText()) && !await note.locator('textarea').isVisible(), 'Legende bearbeitet, danach wieder gesetzt');
    const t = await text();
    check(t.includes('\\end{tabular}\n\n  \\vspace{2pt}\\raggedright\\footnotesize\\textsuperscript{a}\\,$\\downarrow$') && t.includes('größer ist besser. Neu\n\\end{table}'), 'Satzbefehle der Legende bleiben im Quelltext');
    await page.locator('p', { hasText: 'im Namen' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    check((await text()).includes('Die \\glqq o\\grqq{} im Namen'), 'Geänderter Absatz behält \\glqq und \\grqq{}');
  }
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
