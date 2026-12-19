// Lernsystem im echten Browser: Jede Lektion jedes eingebauten Kurses wird mit der Musterlösung gelöst,
// danach müssen alle Prüfungen grün sein. Ein Kurs allein: node test/e2e-learn.mjs <kurs-id>
// Voraussetzung: npm run build:dotnet && npm run build
import { launch } from './browser.mjs';
import { preview } from 'vite';

const only = process.argv[2];
const server = await preview({ preview: { port: 4178, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
page.on('pageerror', e => check(false, `Fehler auf der Seite: ${e.message}`));
const tab = name => page.locator('.rb-tab', { hasText: name });
const cmd = name => page.locator('.rb-cmd', { has: page.locator(`.rb-label:text-is("${name}")`) });

try {
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Lernen', { create: true }); });
  await page.goto('http://localhost:4178/');
  await page.click('start-page .sp-main');
  await page.waitForSelector('.pe-root');

  // Bedienung: App „Lernen“ im Reiter Apps (kein eigener Reiter mehr), Kursübersicht, Kurs, Lektion
  check(await tab('Lernen').count() === 0, 'kein eigener Reiter „Lernen“');
  await tab('Apps').click();
  await cmd('Lernen').click();
  const items = await page.locator('dialog.ui-dialog[open] .ui-dialog-list-item').allTextContents();
  check(['Kursübersicht', 'Regelungstechnik-Labor', 'Automatisierungstechnik-Labor', 'Lernpanel', 'Kurse neu laden', 'Fortschritt exportieren', 'Fortschritt importieren'].every(x => items.some(i => i.includes(x))) && items.some(i => / %$/.test(i.trim())),
    `App „Lernen“ bietet alle Lerninhalte (${items.length} Einträge)`);
  await page.locator('dialog.ui-dialog[open] .ui-dialog-list-item', { hasText: 'Kursübersicht' }).dblclick();
  await page.waitForSelector('learn-panel:not([hidden]) .lp-course');
  const ids = await page.$$eval('.lp-course', e => e.map(x => x.dataset.course));
  check(ids.length >= 1, `Kursübersicht zeigt ${ids.length} Kurse`);
  check(await page.$eval('.lp-body', b => b.scrollWidth <= b.clientWidth), 'Lernpanel scrollt nicht quer');
  const first = only ?? ids[0];
  await page.click(`.lp-course[data-course="${first}"] button`);
  await page.click('.lp-lessons li:first-child button');
  await page.waitForSelector('.lp-task');
  // Erste Aufgabe ungelöst prüfen: rote Meldung, dann Hinweis und Lösung über die Knöpfe
  await page.click('.lp-task:first-of-type .lp-check');
  await page.waitForSelector('.lp-task:first-of-type .lp-results li');
  check(await page.$$eval('.lp-task:first-of-type .lp-results .fail', e => e.length) > 0, 'Ungelöste Aufgabe: Prüfen meldet, was fehlt');
  await page.click('.lp-task:first-of-type button:text-is("Hinweis")');
  check(await page.isVisible('.lp-task:first-of-type .lp-hint'), 'Hinweis erscheint');
  await page.click('.lp-task:first-of-type button:text-is("Lösung zeigen")');
  await page.click('.lp-task:first-of-type button:text-is("Lösung übernehmen und ausführen")');
  // Die Lösung läuft im Hintergrund (beim ersten Mal lädt .NET): Prüfen, bis es passt
  let solved = false;
  for (let i = 0; i < 120 && !solved; i++) {
    await page.waitForFunction(() => !document.querySelector('.lp-task:first-of-type .lp-check')?.disabled);
    await page.click('.lp-task:first-of-type .lp-check');
    await page.waitForFunction(() => !document.querySelector('.lp-task:first-of-type .lp-check')?.disabled);
    solved = await page.isVisible('.lp-task:first-of-type .lp-ok');
    if (!solved) await page.waitForTimeout(500);
  }
  check(solved, 'Mit der Musterlösung ist die Aufgabe gelöst');

  // C#-Codeblöcke im Lektionstext wie im Editor eingefärbt (Lektion „Skript“ des C#-Kurses)
  if (!only || only === 'csharp-umstieg') {
    await page.click('.lp-nav button:text-is("Alle Kurse")');
    await page.click('.lp-course[data-course="csharp-umstieg"] button');
    await page.click('.lp-lessons li:nth-child(2) button');
    await page.waitForSelector('.lp-md pre code.lang-cs span[style]', { timeout: 30000 }).catch(() => {});
    const spans = await page.$$eval('.lp-md pre code.lang-cs span[style]', s => s.map(x => `${x.style.color}:${x.textContent}`));
    check(spans.some(s => s.startsWith('rgb(0, 0, 255):double')) && spans.some(s => s.startsWith('rgb(0, 128, 0):// Kommazahl')),
      `Lernpfad: C#-Code eingefärbt (${spans.slice(0, 3).join(', ')})`);
  }

  // Alle Kurse: jede Aufgabe mit der Musterlösung
  const courses = await page.evaluate(() => window.mp.learn.courses.filter(c => c.source === 'app').map(c => ({ id: c.id, title: c.title, lessons: c.lessons.map(l => ({ id: l.id, title: l.title, tasks: l.tasks.map(t => t.id) })) })));
  for (const c of courses.filter(c => !only || c.id === only)) {
    console.log(`── ${c.title}`);
    for (const l of c.lessons) {
      const problems = await page.evaluate(async ({ cid, lid }) => {
        const learn = window.mp.learn, course = learn.courses.find(x => x.id === cid), lesson = course.lessons.find(x => x.id === lid);
        await learn.begin(course, lesson);
        const out = [];
        for (const t of lesson.tasks) {
          // Freiwillige Aufgaben am Board: ohne Board muss Prüfen sagen, dass keins verbunden ist
          if (t.optional && t.checks.some(c => 'board' in c)) {
            if (await learn.check(t) || !learn.task(t).results.some(r => r.text.startsWith('Kein Board'))) out.push(`${t.id}: ohne Board nicht als fehlend gemeldet`);
            continue;
          }
          try { await learn.apply(t); } catch (e) { out.push(`${t.id}: Lösung übernehmen: ${e.message}`); continue; }
          // Modell: Parameter werden im Workspace berechnet, das dauert einen Moment
          let ok = false;
          for (let i = 0; i < 40 && !ok; i++) { ok = await learn.check(t); if (!ok) await new Promise(r => setTimeout(r, 250)); }
          if (!ok) out.push(`${t.id}: ${learn.task(t).results.filter(r => !r.ok).map(r => r.text).join('; ')}`);
        }
        return out;
      }, { cid: c.id, lid: l.id });
      check(!problems.length, `${l.title}${problems.length ? ': ' + problems.join(' | ') : ''}`);
    }
    const share = await page.evaluate(async id => { const l = window.mp.learn; l.pick(l.courses.find(c => c.id === id)); await document.querySelector('learn-panel').updateComplete; return document.querySelector('.lp-lessons') && [...document.querySelectorAll('.lp-lessons li')].every(li => li.classList.contains('done')); }, c.id);
    check(share, `${c.title}: alle Lektionen als erledigt markiert`);
  }
  // Fortschritt bleibt nach dem Neuladen erhalten
  const before = await page.evaluate(() => localStorage.getItem('matperfekt.lernen'));
  await page.reload();
  await page.waitForFunction(() => window.mp?.learn?.courses.length > 0);
  check(await page.evaluate(() => localStorage.getItem('matperfekt.lernen')) === before && before.length > 20, 'Fortschritt bleibt nach dem Neuladen erhalten');
} catch (e) {
  check(false, e.stack ?? e.message);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
