// babel-Sprachpakete ohne Vorlagenprofil (tex-engine.ts, babelPackages): aale.sty setzt ngerman in die Klassenoptionen und lädt
// babel; ohne babel-german brach das FCU-Paper mit „Unknown option 'ngerman'“ ab (17.12.2026)
import { describe, expect, it } from 'vitest';
import { babelPackages, todoPackages } from '../src/paper/tex-engine';

const aale = '\\let\\old@classoptionslist\\@classoptionslist\n\\edef\\@classoptionslist{ngerman,\\old@classoptionslist}\n\\RequirePackage[T1]{fontenc}\n\\RequirePackage{babel}\n';
describe('babel-Sprachpakete', () => {
  it('ngerman aus den Klassenoptionen einer .sty (AALE)', () =>
    expect(babelPackages('\\documentclass[]{article}\n\\usepackage{aale}\n', { 'aale.sty': aale })).toEqual(['babel-german']));
  it('Optionen von babel, Klasse und PassOptionsToPackage', () => {
    expect(babelPackages('\\documentclass{article}\\usepackage[ngerman,english]{babel}', {})).toEqual(['babel-german', 'babel-english']);
    expect(babelPackages('\\documentclass[a4paper,french]{article}\\usepackage{babel}', {})).toEqual(['babel-french']);
    expect(babelPackages('\\PassOptionsToPackage{austrian}{babel}\\documentclass{scrartcl}', {})).toEqual(['babel-german']);
  });
  it('kein babel, keine Optionen: nichts; Wörter im Text zählen nicht', () => {
    expect(babelPackages('\\documentclass{article}\\begin{document}German english text\\end{document}', {})).toEqual([]);
    expect(babelPackages('\\documentclass{article}', { 'logo.sty': '\\RequirePackage{tikz}' })).toEqual([]);
  });
});

import { dedupeBib } from '../src/paper/compile';
describe('doppelte BibTeX-Einträge', () => {
  it('erster bleibt, Wiederholung fällt weg (wie BibTeX), Zeile gemeldet', () => {
    const bib = '@string{x = "y"}\n@misc{open62541,\n  title = {A}\n}\n\n@book{b, title={B}}\n@misc{Open62541,\n  title = {C}\n}\n@misc{c, title={D}}\n';
    const r = dedupeBib(bib);
    expect(r.repeated).toEqual([{ key: 'Open62541', line: 7 }]);
    expect(r.text).toBe('@string{x = "y"}\n@misc{open62541,\n  title = {A}\n}\n\n@book{b, title={B}}\n@misc{c, title={D}}\n');
    expect(dedupeBib('@misc{a,\n}\n').repeated).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { patchSiglumWorker } from '../src/paper/tex-engine';
describe('Siglum-Worker', () => {
  it('BibTeX mit Warnungen (Exitcode 1) bricht nicht mehr ab, Fehler (2) schon', () => {
    const src = readFileSync(new URL('../node_modules/@siglum/engine/src/worker.js', import.meta.url), 'utf8');
    const out = patchSiglumWorker(src);
    expect(out).toContain('if (bib.exit_code > 1) {');
    expect(out).not.toContain('if (bib.exit_code !== 0) {');
    expect(out.length).toBe(src.length - 2);
  });
});

describe('todonotes vorab (Kommentare, paper/todo.ts)', () => {
  it('mit und ohne Optionen, sonst nichts', () => {
    expect(todoPackages('\\usepackage[disable,textsize=tiny]{todonotes}')).toEqual(['todonotes', 'pgf', 'xcolor']);
    expect(todoPackages('\\usepackage{xcolor,todonotes}')).toEqual(['todonotes', 'pgf', 'xcolor']);
    expect(todoPackages('\\usepackage{aale}\n\\todo{x}')).toEqual([]);
  });
});
