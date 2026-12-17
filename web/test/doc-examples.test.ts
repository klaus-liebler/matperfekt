// Beispiele der Doku: Jeder Block ```csharp test in docs/*.md läuft hier, die Ausgabe (Print) muss dem folgenden Block
// ```text gleichen. Dieselben Beispiele zeigt der Editor als Hilfe (src/script/doc-examples.ts). Offenes Modell ist
// examples/modelle/pid-regelkreis.mpm.json, als Projektdateien gibt es messung.csv (MESSUNG) und die Plot-Stile aus examples/stile unter stile/. Neue Beispiele: Ausgabe als Block ```text mit „?“ hinschreiben, dann
// trägt `npm run test:docs:update` die tatsächliche Ausgabe ein (danach von Hand prüfen!).
import { exampleModels } from './example-models';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { docExamples, examplesFor, examplesMarkdown, parseExamples } from '../src/script/doc-examples';
import { linearizeIn, simulateIn } from '../src/engine/sim-core';
import { parse } from '../src/model-io';
import { runCanScript } from './can-script-run';
import { dn } from './core';

const regelkreis = () => parse(readFileSync(resolve(import.meta.dirname, '../../examples/modelle/pid-regelkreis.mpm.json'), 'utf8')).model;
/** Beispielmodelle als Projekt: Sim("tank"), Sim("maske-strecke") … */
const models = exampleModels();
const NL = '\n';
/** Liegt in den Beispielen als Projektdatei messung.csv vor (deutsches Excel: Semikolon, Dezimalkomma) */
const MESSUNG = 't in s;y in V\n0;0\n0,5;0,39\n1;0,63\n1,5;0,78\n2;0,86\n';
/** Mitgelieferte Plot-Stile als Projektdateien stile/….mpstyle.json (Plotstyle("bericht")) */
const stile = resolve(import.meta.dirname, '../../examples/stile');
const STILE = Object.fromEntries(readdirSync(stile).map(f => [`stile/${f}`, readFileSync(resolve(stile, f), 'utf8')]));
const tidy =(s: string) => s.split(NL).map(l => l.trimEnd()).join(NL).replace(/^\n+|\n+$/g, '');

describe('Beispiele zerlegen', () => {
  it('Block csharp test mit Ausgabe, andere Blöcke nicht', () => {
    const md = ['# A', '## Rechnen', '```csharp test', 'Print(Max(new[] { 1.0, 3 })); // Min(x)', 'var s = "Foo(1)";', '```', '', '```text', '3', '```',
      '```csharp', 'Print(1);', '```', '### Ohne Ausgabe', '```csharp test', 'Plot(Linspace(0, 1, 3), Linspace(0, 1, 3));', '```', ''].join(NL);
    const ex = parseExamples(md, 'a.md');
    expect(ex).toHaveLength(2);
    expect(ex[0]).toMatchObject({ file: 'a.md', line: 3, section: 'Rechnen', output: '3', calls: ['Print', 'Max'] });
    expect(ex[1]).toMatchObject({ line: 15, section: 'Ohne Ausgabe', calls: ['Plot', 'Linspace'] });
    expect(ex[1].output).toBeUndefined();
  });

  it('die Doku hat Beispiele, die Hilfe findet sie', () => {
    expect(docExamples().length).toBeGreaterThan(10);
    expect(examplesFor('Rlocfind').length).toBeGreaterThan(0);
    expect(examplesMarkdown('Rlocfind')).toMatch(/\*\*Beispiel\*\* \(script-api\.md/);
    expect(examplesMarkdown('GibtEsNicht')).toBeUndefined();
  });
});

const update = !!process.env.DOC_EXAMPLES_UPDATE, docs = resolve(import.meta.dirname, '../../docs');
const actual = new Map<string, Map<number, string>>();

/** Ausgaben eintragen: je Beispiel den Block ```text danach ersetzen */
function writeOutputs() {
  for (const [file, outs] of actual) {
    const path = resolve(docs, file), lines = readFileSync(path, 'utf8').replace(/\r\n?/g, NL).split(NL);
    for (const ex of parseExamples(lines.join(NL), file).filter(e => e.output !== undefined && outs.has(e.line)).reverse()) {
      let i = ex.line; while (!lines[i].startsWith('```')) i++;
      do i++; while (!lines[i].startsWith('```text'));
      let j = i + 1; while (!lines[j].startsWith('```')) j++;
      lines.splice(i + 1, j - i - 1, ...outs.get(ex.line)!.split(NL));
    }
    writeFileSync(path, lines.join(NL));
  }
}

describe('Beispiele der Doku laufen', async () => {
  const evaluate = await syncEvaluator();
  if (update) afterAll(writeOutputs);
  for (const ex of docExamples()) {
    it(`${ex.file}:${ex.line} ${ex.section}`, async () => {
      const printed: string[] = [];
      const io: HostIO = {
        simulate: m => simulateIn(dn, m), linearize: (m, spec) => linearizeIn(dn, m, spec), evaluate,
        print: s => printed.push(s), show: () => {}, current: regelkreis, ui: () => {},
        files: { 'messung.csv': MESSUNG, ...STILE }, writeFile: () => {}, models, paper: () => {},
      };
      if (ex.file === 'can-skripte.md') {
        // Beispiele an einer virtuellen Messung (test/can-script-run.ts); der Stopp beendet die Rückrufe
        const c = await runCanScript(`${ex.code}\nawait Can.Stop();`, { host: createScriptHost(io).host, confirm: true });
        expect(c.error).toBeUndefined();
        printed.push(...c.printed);
      } else {
        const r = await runCSharpScript(ex.code, createScriptHost(io).host);
        const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => `Zeile ${d.line}: ${d.message}`);
        expect(r.success, r.error ?? errors.join('; ')).toBe(true);
      }
      if (ex.output === undefined) return;
      const text = tidy(printed.join(NL));
      if (update) { if (!actual.has(ex.file)) actual.set(ex.file, new Map()); actual.get(ex.file)!.set(ex.line, text); return; }
      expect(text).toBe(tidy(ex.output));
    }, 120_000);
  }
});
