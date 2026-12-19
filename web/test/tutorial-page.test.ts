// Aufgaben „Ausprobieren“ einer Tutorial-Seite: <ol class="aufgaben"> im HTML, Altform tasks im Manifest (docs/tutorial.md)
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { countAufgaben, pageHtml, parseTutorial } from '../src/tutorial/tutorial';

describe('Tutorial-Seite mit Aufgaben', () => {
  it('rahmt die Liste im HTML und setzt die Überschrift davor', () => {
    const h = pageHtml({ id: 'a', text: '<p>Text</p><ol class="aufgaben"><li>Eins</li></ol><p>Danach</p>' });
    expect(h).toBe('<p>Text</p><div class="tut-tasks"><h2>Ausprobieren</h2><ol class="aufgaben"><li>Eins</li></ol></div><p>Danach</p>');
  });
  it('erkennt die Klasse auch neben anderen Klassen', () => {
    expect(pageHtml({ id: 'a', text: '<ol start="2" class="x aufgaben y"><li>1</li></ol>' })).toContain('<h2>Ausprobieren</h2>');
    expect(pageHtml({ id: 'a', text: '<ol class="aufgabenliste"><li>1</li></ol>' })).not.toContain('Ausprobieren');
  });
  it('liest die Altform tasks', () => {
    expect(pageHtml({ id: 'a', text: '<p>T</p>', tasks: ['A', 'B'] }))
      .toBe('<p>T</p><div class="tut-tasks"><h2>Ausprobieren</h2><ol class="aufgaben"><li>A</li><li>B</li></ol></div>');
    expect(pageHtml({ id: 'a', text: '<p>T</p>', tasks: [] })).toBe('<p>T</p>');
  });
  it('bei HTML und tasks gewinnt das HTML', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const h = pageHtml({ id: 'a', text: '<ol class="aufgaben"><li>Neu</li></ol>', tasks: ['Alt'] });
    expect(h).toContain('Neu'); expect(h).not.toContain('Alt');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it('zählt die Listen', () => {
    expect(countAufgaben('<p/>')).toBe(0);
    expect(countAufgaben('<ol class="aufgaben"><li>1</li></ol><ol class="aufgaben"><li>2</li></ol>')).toBe(2);
  });
  it('parseTutorial nimmt Versuche ohne tasks', () => {
    const t = parseTutorial(JSON.stringify({ format: 'matperfekt-tutorial', version: 1, title: 'T', chapters: [{ title: 'K', experiments: [{ id: 'x', title: 'X', text: '<p/>', script: '' }] }] }));
    expect(t.chapters[0].experiments[0].tasks).toEqual([]);
  });
  it.each(['regelungstechnik', 'automatisierungstechnik'])('%s: jede Seite hat genau eine Aufgabenliste, das Manifest keine tasks mehr', name => {
    const dir = resolve(import.meta.dirname, '../tutorials', name);
    for (const f of readdirSync(dir).filter(f => f.endsWith('.html'))) expect(countAufgaben(readFileSync(join(dir, f), 'utf8')), f).toBe(1);
    const toc = JSON.parse(readFileSync(join(dir, 'tutorial.json'), 'utf8'));
    for (const c of toc.chapters) for (const x of c.experiments) expect(x.tasks, x.id).toBeUndefined();
  });
});
