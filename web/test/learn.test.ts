// Lernsystem: Prüf-Engine, Kursformat, Markdown, eingebaute Kurse.
import { describe, expect, it } from 'vitest';
import { runCheck, runChecks, probe, type Check, type LearnContext } from '../src/learn/checks';
import { builtinCourses, parseCourse } from '../src/learn/course';
import { markdown } from '../src/learn/markdown';
import type { Model } from '../src/engine/model';
import type { Figure } from '../src/script/host';
import './core'; // Simulationskern ohne Worker

const b = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 0, params });
const l = (from: string, to: string, port = 0) => ({ from: { block: from, port: 0 }, to: { block: to, port } });
const loop: Model = { stopTime: 10, step: 0.01, blocks: [b('w', 'Step', { Zeit: 0, Endwert: 1, Anfangswert: 0 }), b('e', 'Sum', { Vorzeichen2: -1 }),
  b('PI', 'PID', { Kp: 2, Ki: 1 }), b('G', 'PT2', { K: 1, D: 0.3, w0: 2 }), b('s', 'Scope')],
  lines: [l('w', 'e'), l('e', 'PI'), l('PI', 'G'), l('G', 'e', 1), l('G', 's')] };

const figure: Figure = { title: '', rows: 2, cols: 1, axes: [
  { row: 0, col: 0, rowSpan: 1, colSpan: 1, title: 'Sprungantwort', xlabel: 't in s', ylabel: 'y', xlim: [null, null], ylim: [null, null], xscale: 'linear', series: [{ x: [0], y: [0], label: 'a' }, { x: [0], y: [0], label: 'b' }] },
  { row: 1, col: 0, rowSpan: 1, colSpan: 1, title: '', xlabel: '', ylabel: '', xlim: [null, null], ylim: [null, null], xscale: 'log', series: [] }] };

/** Workspace mit x = 3, v = [1 2 3], A (2×2); Ausdrücke kennen nur diese Fälle */
function ctx(m: Model = loop, source?: string): LearnContext {
  const values: Record<string, number[]> = { x: [3], v: [1, 2, 3], 'x * 2': [6], 'v.Length == 3': [1] };
  return {
    evaluate: async e => new Map(e.map(x => [x, values[x] ? { value: values[x], scalar: values[x].length === 1 } : { scalar: false, error: `Variable ${x} ist nicht definiert` }])),
    vars: () => [{ name: 'x', type: 'double', size: '1', value: '3' }, { name: 'v', type: 'double[]', size: '3', value: '[1 2 3]' }, { name: 'A', type: 'Matrix', size: '2×2', value: '…' }],
    output: () => ['>> x = 3', 'x = 3', 'Hallo Regelungstechnik'],
    figures: () => [figure],
    source: () => source,
    model: () => m,
    runnable: () => m,
  };
}
const one = (c: Check, x = ctx()) => runCheck(c, x);

describe('Prüfungen im Workspace', () => {
  it('Variable: vorhanden, Wert, Größe, Typ', async () => {
    expect((await one({ var: 'x', value: 3 })).ok).toBe(true);
    expect((await one({ var: 'v', value: [1, 2, 3], size: '3' })).ok).toBe(true);
    expect(await one({ var: 'x', value: 4 })).toEqual({ ok: false, text: 'x ist 3, erwartet 4' });
    expect(await one({ var: 'y' })).toEqual({ ok: false, text: 'Die Variable y gibt es noch nicht im Workspace' });
    expect(await one({ var: 'A', size: '3×3' })).toEqual({ ok: false, text: 'A hat die Größe 2×2, erwartet 3×3' });
    expect((await one({ var: 'x', type: 'int' })).text).toBe('x ist double, erwartet int');
  });
  it('Toleranz relativ zum Sollwert', async () => {
    expect((await one({ var: 'x', value: 3.0001, tol: 1e-3 })).ok).toBe(true);
    expect((await one({ var: 'x', value: 3.01, tol: 1e-3 })).ok).toBe(false);
  });
  it('C#-Ausdruck mit Wert, Grenzen und eigener Meldung', async () => {
    expect((await one({ expr: 'x * 2', value: 6 })).ok).toBe(true);
    expect((await one({ expr: 'v.Length == 3', value: 1 })).ok).toBe(true);
    expect((await one({ expr: 'x * 2', max: 5 })).text).toBe('x * 2 ergibt 6, erwartet höchstens 5');
    expect((await one({ expr: 'x * 2', min: 7, message: 'Zu klein' })).text).toBe('Zu klein');
    expect((await one({ expr: 'q' })).text).toBe('q: Variable q ist nicht definiert');
  });
  it('Command Window und Quelltext', async () => {
    expect((await one({ output: 'Hallo Regelungs' })).ok).toBe(true);
    expect((await one({ outputMatch: '^x = \\d$' })).ok).toBe(true);
    expect((await one({ output: 'Tschüss' })).text).toBe('Im Command Window fehlt „Tschüss“');
    expect((await one({ source: 'for\\s*\\(' }, ctx(loop, 'for (int i = 0; i < 3; i++) {}'))).ok).toBe(true);
    expect((await one({ source: 'for\\s*\\(', absent: true }, ctx(loop, 'for (;;) {}'))).ok).toBe(false);
    expect((await one({ source: 'x' })).text).toBe('Es ist kein Skript offen');
  });
  it('Diagramme: Teildiagramme, Kurven, Beschriftung, log-Achse', async () => {
    expect((await one({ figure: { subplots: 2, series: 2, title: 'sprung', xlabel: '*', xscale: 'log' } })).ok).toBe(true);
    expect((await one({ figure: { subplots: 3 } })).text).toBe('Kein Diagramm mit 3 Teildiagrammen');
    expect((await one({ figure: { ylabel: 'u' } })).text).toBe('Kein Diagramm mit y-Achse „u“');
    expect((await one({ figure: { xlabel: '*' } }, { ...ctx(), figures: () => [] })).text).toBe('Es gibt noch kein Diagramm');
  });
});

describe('Prüfungen am Modell', () => {
  it('Block nach Typ, Name oder Bibliotheksname, mit Parametern', async () => {
    expect((await one({ block: 'PT2', params: { D: 0.3, w0: 2 } })).ok).toBe(true);
    expect((await one({ block: 'PI', params: { Kp: 2 } })).ok).toBe(true);
    expect((await one({ block: 'Sprung' })).ok).toBe(true);
    expect((await one({ block: 'PT1' })).text).toBe('Im Modell fehlt ein Block PT1');
    expect((await one({ block: 'PT2', params: { K: 2 } })).text).toBe('G: K ist 1, erwartet 2');
    expect((await one({ block: 'PT2', count: 2 })).text).toBe('2 Blöcke PT2 (D, ω0) erwartet, im Modell sind 1');
    // nicht eingetragene Parameter haben den Standardwert
    expect((await one({ block: 'PID', params: { Kd: 0 } })).ok).toBe(true);
  });
  it('Leitungen und offene Eingänge', async () => {
    expect((await one({ line: { from: 'PT2', to: 'Sum', input: 2 } })).ok).toBe(true);
    expect((await one({ line: { from: 'Step', to: 'Sum', input: 2 } })).text).toBe('Es fehlt die Leitung von Sprung nach Summe (Eingang 2)');
    expect((await one({ connected: true })).ok).toBe(true);
    const open = { ...loop, lines: loop.lines.filter(x => x.to.port !== 1) };
    expect((await one({ connected: true }, ctx(open))).text).toBe('e: Eingang 2 ist nicht verbunden und rechnet mit 0');
  });
  it('Simulationseinstellungen', async () => {
    expect((await one({ setting: 'stopTime', value: 10 })).ok).toBe(true);
    expect((await one({ setting: 'solver', value: 'rk4' })).ok).toBe(true);
    expect((await one({ setting: 'step', value: 0.001 })).text).toBe('Schrittweite ist 0.01, erwartet 0.001');
  });
  it('Signal: Endwert, Wert zur Zeit, Überschwingen, auch am Scope', async () => {
    // PI-Regler: kein bleibender Fehler
    expect((await one({ signal: 'PT2', final: 1, tol: 0.01 })).ok).toBe(true);
    expect((await one({ signal: 'Scope', final: 1, tol: 0.01 })).ok).toBe(true);
    expect((await one({ signal: 'Step', at: 5, value: 1 })).ok).toBe(true);
    const r = await one({ signal: 'PT2', overshoot: { max: 5 } });
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/^Überschwingen \d+\.\d %, erlaubt sind höchstens 5 %$/);
    const { y } = await probe(loop, 'G'), os = 100 * (Math.max(...y) - y.at(-1)!) / y.at(-1)!;
    expect((await one({ signal: 'G', overshoot: { min: os - 1, max: os + 1 } })).ok).toBe(true);
    expect((await one({ signal: 'PT1', final: 1 })).text).toBe('Im Modell fehlt PT1');
  });
  it('Gerät: Modell lässt sich übersetzen', async () => {
    expect((await one({ device: true })).ok).toBe(true);
    expect((await one({ device: true }, ctx({ ...loop, step: 0.0003 }))).ok).toBe(false);
  });
  it('Board verbunden (freiwillige Aufgaben)', async () => {
    expect(await one({ board: true })).toEqual({ ok: false, text: 'Kein Board verbunden (Start → Gerät verbinden)' });
    expect(await one({ board: true }, { ...ctx(), board: () => 'ESP32-S3' })).toEqual({ ok: true, text: 'Verbunden mit ESP32-S3' });
  });
  it('mehrere Prüfungen der Reihe nach', async () => {
    const r = await runChecks([{ var: 'x' }, { block: 'PT1' }, { connected: true }], ctx());
    expect(r.map(x => x.ok)).toEqual([true, false, true]);
  });
});

describe('Kursformat', () => {
  const files: Record<string, string> = { 'a.md': '# Text', 'start.cs': '// los' };
  const course = (lessons: unknown) => JSON.stringify({ id: 'k', title: 'Kurs', lessons });
  it('liest Lektionen, Markdown-Dateien und Startdateien', () => {
    const c = parseCourse(course([{ id: 'l1', title: 'Eins', text: 'a.md', start: { kind: 'script', from: 'start.cs' }, tasks: [{ id: 't', text: 'Tu was', checks: [{ var: 'x' }] }] }]), n => files[n], 'app');
    expect(c.lessons[0].text).toBe('# Text');
    expect(c.lessons[0].start).toEqual({ kind: 'script', content: '// los' });
  });
  it('meldet Fehler mit Ort', () => {
    expect(() => parseCourse('{', () => undefined, 'app')).toThrow(/kein gültiges JSON/);
    expect(() => parseCourse(course([]), () => undefined, 'app')).toThrow('k: "lessons" fehlt oder ist leer');
    expect(() => parseCourse(course([{ id: 'l', title: 'L', text: 'fehlt.md', tasks: [] }]), () => undefined, 'app')).toThrow('k, Lektion 1: Datei fehlt.md fehlt');
    expect(() => parseCourse(course([{ id: 'l', title: 'L', text: 'x', tasks: [{ id: 't', text: 'x', checks: [] }] }]), () => undefined, 'app')).toThrow('k, Lektion 1, Aufgabe 1: "checks" fehlt');
  });
});

describe('Markdown', () => {
  it('Überschriften, Listen, Code, Tabellen, Hinweise', () => {
    const h = markdown('# Titel\n\nText mit `x = 3` und **fett**.\n\n- a\n- b\n\n```cs\nvar x = 1 < 2;\n```\n\n| MATLAB | C# |\n|---|---|\n| `x(1)` | `x[0]` |\n\n> Achtung');
    expect(h).toContain('<h3>Titel</h3>');
    expect(h).toContain('<code>x = 3</code>');
    expect(h).toContain('<b>fett</b>');
    expect(h).toContain('<ul><li>a</li><li>b</li></ul>');
    expect(h).toContain('<pre><code class="lang-cs">var x = 1 &#60; 2;</code></pre>');
    expect(h).toContain('<td><code>x(1)</code></td>');
    expect(h).toContain('<blockquote><p>Achtung</p></blockquote>');
  });
  it('HTML im Text bleibt Text, Links nur http(s)', () => {
    expect(markdown('<script>alert(1)</script>')).not.toContain('<script>');
    expect(markdown('[x](javascript:alert(1))')).not.toContain('href');
    expect(markdown('[Doku](https://example.org)')).toContain('href="https://example.org"');
  });
});

describe('Eingebaute Kurse', () => {
  const courses = builtinCourses();
  it('lassen sich laden, IDs sind eindeutig, jede Aufgabe hat einen Hinweis, jede Pflichtaufgabe eine Lösung', () => {
    expect(courses.length).toBeGreaterThan(0);
    expect(new Set(courses.map(c => c.id)).size).toBe(courses.length);
    for (const c of courses) for (const l of c.lessons) for (const t of l.tasks) {
      expect(t.hint, `${c.id}/${l.id}/${t.id}: Hinweis`).toBeTruthy();
      if (!t.optional) expect(t.solution, `${c.id}/${l.id}/${t.id}: Lösung`).toBeTruthy();
    }
  });
  it('Modellösungen erfüllen die Modellprüfungen (ohne Workspace)', async () => {
    for (const c of courses) for (const l of c.lessons) for (const t of l.tasks) {
      if (!t.solution?.model || t.solution.script || t.solution.command) continue;
      const m = { stopTime: 10, step: 0.01, ...structuredClone(t.solution.model) } as Model;
      for (const blk of m.blocks) blk.params ??= {};
      const modelChecks = t.checks.filter(x => ['block', 'line', 'connected', 'setting', 'signal', 'device'].some(k => k in x));
      const r = await runChecks(modelChecks, ctx(m));
      expect(r.filter(x => !x.ok).map(x => x.text), `${c.id}/${l.id}/${t.id}`).toEqual([]);
    }
  });
});
