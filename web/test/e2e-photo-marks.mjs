// Ziffern über einem Foto im LaTeX-Editor (src/paper/photo-marks-view.ts): Voransicht, Ziffer und Pfeilspitze ziehen, Pfeiltasten,
// Rückgängig, hinzufügen, löschen; die Koordinaten stehen danach im Quelltext. Eigenes Testpaper mit gezeichnetem Bild.
// node test/e2e-photo-marks.mjs [--dev]; PHOTO_DIR=<Ordner mit .tex und bilder/> nimmt ein anderes Paper (nur Voransicht), SHOT=<png> Bildschirmfoto.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { launch } from './browser.mjs';
import { createServer, preview } from 'vite';

const TEX = String.raw`\documentclass{article}
\usepackage{graphicx,tikz}
\newcommand{\marke}[3]{%
  \if\relax\detokenize{#3}\relax\else\draw[->] (#2) -- (#3);\fi
  \node[circle, draw=black, fill=white, minimum size=3.6mm] at (#2) {#1};}
\begin{document}
Text davor.

\begin{figure}[htbp]
  \centering
  \begin{tikzpicture}
    \node[anchor=south west, inner sep=0] (foto) {\includegraphics[width=0.8\textwidth]{bilder/foto.png}};
    \begin{scope}[x={(foto.south east)}, y={(foto.north west)}]
      \marke{1}{0.35,0.68}{0.44,0.55}  % Roboter
      \marke{2}{0.70,0.30}{}           % Regal
    \end{scope}
  \end{tikzpicture}
  \caption{Anlage.}
  \label{fig:anlage}
\end{figure}

Text danach.
\end{document}
`;
const other = process.env.PHOTO_DIR;
const walk = (d, pre = '') => readdirSync(d).flatMap(f => (statSync(`${d}/${f}`).isDirectory() ? (f === 'bilder' ? walk(`${d}/${f}`, `${f}/`) : []) : /\.(tex|bib|sty|jpe?g|png)$/i.test(f) ? [[pre + f, readFileSync(`${d}/${f}`).toString('base64')]] : []));
const files = other ? walk(other) : [['test.tex', Buffer.from(TEX).toString('base64')]];
const name = files.find(([f]) => f.endsWith('.tex'))[0];

const dev = process.argv.includes('--dev'), port = 4193;
const server = dev ? await createServer({ server: { port, strictPort: true }, logLevel: 'error' }) : await preview({ preview: { port, strictPort: true } });
if (dev) await server.listen();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tex = () => page.evaluate(() => [...document.querySelectorAll('.pp-raw.pp-has-photo > textarea')].map(t => t.value).join('\n'));
const line = async re => (await tex()).split('\n').find(l => re.test(l) && !/^\s*%/.test(l))?.trim();

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Foto-Test', { create: true }); });
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async ([fs, draw]) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Foto-Test', { create: true });
    const write = async (path, data) => {
      const parts = path.split('/'), f = parts.pop();
      let d = root;
      for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(f, { create: true })).createWritable(); await w.write(data); await w.close();
    };
    for (const [n, b64] of fs) await write(n, Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    if (!draw) return;
    const c = new OffscreenCanvas(800, 500), g = c.getContext('2d');
    g.fillStyle = '#94a3b8'; g.fillRect(0, 0, 800, 500); g.fillStyle = '#475569'; g.fillRect(300, 200, 120, 150);
    await write('bilder/foto.png', await c.convertToBlob());
  }, [files, !other]);
  await page.click('start-page .sp-main');
  await page.waitForSelector(`project-explorer [data-file="${name}"]`, { timeout: 15_000 });
  await page.dblclick(`project-explorer [data-file="${name}"]`);
  await page.waitForSelector('latex-app:not([hidden]) .pp-photo-svg .pp-mark', { timeout: 60_000 });
  await page.locator('.pp-photo').scrollIntoViewIfNeeded();
  check(await page.locator('.pp-raw > .pp-code').first().isVisible() === false || !!other, 'Quelltext der Abbildung ist zugeklappt');
  const n = await page.locator('.pp-mark').count();
  check(n === (other ? n : 2) && n > 0, `Voransicht: ${n} Ziffern, ${await page.locator('.pp-target').count()} Pfeile`);
  if (process.env.SHOT) { await page.locator('.pp-mark').first().click(); await page.locator('.pp-raw.pp-has-photo').screenshot({ path: process.env.SHOT }); }

  if (!other) {
    const box = await page.locator('.pp-photo-svg').boundingBox();
    const px = (x, y) => [box.x + x * box.width, box.y + (1 - y) * box.height];
    const drag = async (a, b) => { await page.mouse.move(...px(...a)); await page.mouse.down(); await page.mouse.move(...px(...b), { steps: 5 }); await page.mouse.up(); };
    const near = (l, part, x, y) => { const m = /\{([\d.]+),([\d.]+)\}\{(?:([\d.]+),([\d.]+))?\}/.exec(l); const [a, b] = part === 'pos' ? [m[1], m[2]] : [m[3], m[4]]; return Math.abs(a - x) < 0.005 && Math.abs(b - y) < 0.005; };
    const first = await tex();
    await drag([0.35, 0.68], [0.2, 0.8]);
    let l = await line(/Roboter/);
    check(near(l, 'pos', 0.2, 0.8) && near(l, 'target', 0.44, 0.55), `Ziffer gezogen: ${l}`);
    await drag([0.44, 0.55], [0.6, 0.4]);
    l = await line(/Roboter/);
    check(near(l, 'pos', 0.2, 0.8) && near(l, 'target', 0.6, 0.4), `Pfeilspitze gezogen: ${l}`);
    await page.keyboard.press('ArrowRight');
    check(near(await line(/Roboter/), 'target', 0.602, 0.4) && await line(/Roboter/) !== l, `Pfeiltaste: ${await line(/Roboter/)}`);
    await page.keyboard.type('x');
    check(await page.locator('.pp-mark').count() === 2, 'Buchstaben ersetzen die Abbildung nicht');
    for (let k = 0; k < 5 && await tex() !== first; k++) await page.keyboard.press('Control+z');
    check(await tex() === first, 'Strg+Z stellt den Text zeichengenau wieder her');

    await page.locator('.pp-mark').nth(1).click();
    await page.click('.pp-photo-bar button:text-is("Pfeil")');
    check(await page.locator('.pp-target').count() === 2, `Pfeil an: ${await line(/Regal/)}`);
    await page.click('.pp-photo-bar button:text-is("+ Ziffer")');
    await page.keyboard.type('Neuer Teil');
    check(/^\\marke\{3\}\{0\.50,0\.50\}\{0\.58,0\.42\} % Neuer Teil$/.test(await line(/Neuer/)), `Ziffer hinzugefügt: ${await line(/Neuer/)}`);
    await page.locator('.pp-mark').nth(2).click();
    await page.keyboard.press('Delete');
    check(await page.locator('.pp-mark').count() === 2 && !/Neuer/.test(await tex()), 'Entf löscht die Ziffer');

    await page.click('.pp-photo-bar button:text-is("LaTeX")');
    const ta = page.locator('.pp-raw.pp-has-photo > textarea');
    check(await ta.isVisible(), 'LaTeX klappt den Quelltext auf');
    await ta.fill((await ta.inputValue()).replace('{0.35,0.68}', '{0.10,0.10}'));
    const c = await page.locator('.pp-mark .pp-disc').first().evaluate(e => e.cx.baseVal.value / e.ownerSVGElement.viewBox.baseVal.width);
    check(Math.abs(c - 0.1) < 1e-3, 'Eingabe im Quelltext erscheint sofort im Bild');
    await ta.fill((await ta.inputValue()).replace('\\end{scope}', ''));
    check(await page.locator('.pp-raw:not(.pp-has-photo) > textarea').first().isVisible() && await page.locator('.pp-photo').isHidden(), 'Unlesbarer Text: nur Quelltext, weiter bearbeitbar');
  }
} catch (e) {
  check(false, e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
